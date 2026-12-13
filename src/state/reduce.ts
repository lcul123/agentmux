import type { ActionArgs, ActionId } from '../actions';
import { drillById, drillStatus } from '../drills/logic';
import { feedKey, resolveAmbiguous } from '../keymap/engine';
import { BINDINGS } from '../keymap/bindings';
import { isWaiting } from '../status';
import { advance } from '../sim/advance';
import {
  approvalReply,
  broadcastReply,
  directiveReply,
  snippetIdFromAction,
  snippetReply,
  SNIPPET_TEXT,
} from '../sim/respond';
import { quoteTurn, registerBody } from '../sim/text';
import { buildDrill, buildFreeplay } from '../sim/world';
import type {
  ActionType,
  Agent,
  AppEvent,
  AppState,
  ComposeState,
  DirectiveTag,
  Repeatable,
  Turn,
  TurnDraft,
  UndoEntry,
  WorldSeed,
} from '../types';
import { completeCommand, parseCommand } from './command';
import {
  completionOf,
  roster,
  selectionIds,
  sessionSummary,
  visibleTurns,
} from './view';

export function emptyCompose(): ComposeState {
  return {
    text: '',
    cursor: 0,
    tag: 'PROMPT',
    quote: null,
    quoteTitle: null,
    jumpNextOnSend: false,
    broadcastTarget: null,
    pendingApprovalTurnId: null,
    acIndex: 0,
    acToken: '',
  };
}

class Edit {
  state: AppState;
  now: number;
  constructor(state: AppState, now: number) {
    this.now = now;
    this.state = { ...state, now };
  }
  take(): string {
    const id = `id${this.state.nextId}`;
    this.state = { ...this.state, nextId: this.state.nextId + 1 };
    return id;
  }
  set(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
  }
  msg(statusMessage: string): void {
    this.set({ statusMessage });
  }
}

function install(
  prev: Pick<AppState, 'notes' | 'commandHistory'>,
  seed: WorldSeed,
  practice: AppState['practice'],
  drillId: number | null,
  now: number,
  statusMessage: string,
): AppState {
  const agentTurns = seed.turns.filter((turn) => turn.agentId === seed.activeAgentId);
  const last = agentTurns[agentTurns.length - 1]?.id ?? null;
  return {
    mode: 'NORMAL',
    agents: seed.agents,
    turns: seed.turns,
    scheduled: seed.scheduled,
    activeAgentId: seed.activeAgentId,
    focusTurnId: seed.focusTurnId,
    tailFollow: seed.focusTurnId != null && seed.focusTurnId === last,
    selectAnchorId: null,
    selectHeadId: null,
    selectLinewise: false,
    compose: emptyCompose(),
    command: '',
    commandCursor: 0,
    commandHistory: prev.commandHistory,
    commandHistoryIndex: null,
    search: '',
    streamFilter: '',
    pendingKeys: [],
    pendingResolvable: false,
    resolvableLabel: null,
    showcmd: '',
    whichKey: null,
    drawerOpen: true,
    drawerTab: 'diff',
    registers: [],
    lastRepeatable: null,
    undoStack: [],
    pace: seed.pace,
    practice,
    drillId,
    drillCelebrated: false,
    drillOverlay: false,
    completedAt: null,
    cheatsheetOpen: false,
    drillPickerOpen: false,
    notes: prev.notes,
    notesFocused: false,
    notesArmed: false,
    keystrokes: [],
    actionLog: [],
    statusMessage,
    nextId: seed.nextId,
    startedAt: now,
    now,
    triageLatencies: [],
    copyRequest: null,
  };
}

export function createInitialState(now: number): AppState {
  return install(
    { notes: '', commandHistory: [] },
    buildFreeplay(now),
    'FREEPLAY',
    null,
    now,
    'freeplay · Space jumps to the next agent that needs you',
  );
}

export function createDrillState(id: number, now: number): AppState {
  const seed = buildDrill(id, now);
  const base = createInitialState(now);
  if (!seed) return { ...base, statusMessage: 'usage: :drill [1-5]' };
  const drill = drillById(id);
  return install(base, seed, 'DRILL', id, now, drill ? `drill ${id} · ${drill.title}` : `drill ${id}`);
}

function finish(state: AppState): AppState {
  if (state.practice !== 'DRILL' || state.drillId == null) return state;
  const status = drillStatus(state.drillId, state.actionLog);
  if (status.complete && !state.drillCelebrated) {
    return {
      ...state,
      drillCelebrated: true,
      drillOverlay: true,
      completedAt: state.now,
      statusMessage: 'drill complete',
    };
  }
  if (!status.complete && state.drillCelebrated) {
    return { ...state, drillCelebrated: false, drillOverlay: false, completedAt: null };
  }
  return state;
}

function clearChord(state: AppState, showcmd = ''): AppState {
  return {
    ...state,
    pendingKeys: [],
    pendingResolvable: false,
    resolvableLabel: null,
    whichKey: null,
    showcmd,
  };
}

function agentById(state: AppState, id: string): Agent | undefined {
  return state.agents.find((agent) => agent.id === id);
}

function activeAgent(state: AppState): Agent | undefined {
  return agentById(state, state.activeAgentId);
}

function focusedTurn(state: AppState): Turn | undefined {
  return state.turns.find((turn) => turn.id === state.focusTurnId);
}

function log(edit: Edit, entry: Omit<AppState['actionLog'][number], 'at'>): void {
  edit.set({ actionLog: [...edit.state.actionLog, { ...entry, at: edit.now }] });
}

function pushTurn(edit: Edit, agentId: string, draft: TurnDraft): string {
  const id = edit.take();
  edit.set({ turns: [...edit.state.turns, { ...draft, id, agentId, at: edit.now }] });
  return id;
}

interface Applied {
  turnIds: string[];
  scheduleIds: string[];
}

function applyReply(edit: Edit, agentId: string, reply: ReturnType<typeof directiveReply>, bump: boolean): Applied {
  const agent = agentById(edit.state, agentId);
  if (!agent) return { turnIds: [], scheduleIds: [] };
  const epoch = bump ? agent.epoch + 1 : agent.epoch;
  const turnIds: string[] = [];
  let turns = edit.state.turns;
  for (const draft of reply.turns) {
    const id = edit.take();
    turnIds.push(id);
    turns = [...turns, { ...draft, id, agentId, at: edit.now }];
  }
  const wasWaiting = isWaiting(agent.status);
  const nowWaiting = isWaiting(reply.status);
  let attentionSince = agent.attentionSince;
  let triage = edit.state.triageLatencies;
  if (wasWaiting && !nowWaiting && agent.attentionSince != null) {
    triage = [...triage, edit.now - agent.attentionSince];
    attentionSince = null;
  } else if (!wasWaiting && nowWaiting) {
    attentionSince = edit.now;
  } else if (!nowWaiting) {
    attentionSince = null;
  }
  const active = edit.state.activeAgentId === agentId;
  const agents = edit.state.agents.map((item) =>
    item.id === agentId
      ? {
          ...item,
          status: reply.status,
          activity: reply.activity,
          epoch,
          pendingQuestion: reply.pendingQuestion,
          attentionSince,
          unread: active ? 0 : item.unread + reply.turns.length,
        }
      : item,
  );
  let scheduled = edit.state.scheduled;
  const scheduleIds: string[] = [];
  if (bump && reply.followUps.length > 0) {
    let acc = 0;
    const extra = [];
    for (const step of reply.followUps) {
      acc += step.delayMs;
      const id = edit.take();
      scheduleIds.push(id);
      extra.push({
        id,
        agentId,
        createdAt: edit.now,
        delayMs: acc,
        epoch,
        sticky: false,
        fired: false,
        status: step.status,
        activity: step.activity,
        turn: step.turn,
      });
    }
    scheduled = [...scheduled, ...extra];
  }
  const focusTurnId = active && turnIds.length > 0 ? turnIds[turnIds.length - 1] ?? edit.state.focusTurnId : edit.state.focusTurnId;
  edit.set({
    turns,
    agents,
    scheduled,
    triageLatencies: triage,
    focusTurnId,
    tailFollow: active && turnIds.length > 0 ? true : edit.state.tailFollow,
  });
  return { turnIds, scheduleIds };
}

function blankUndo(edit: Edit, agent: Agent | undefined, kind: UndoEntry['kind'], label: string): UndoEntry {
  return {
    kind,
    label,
    agentId: agent?.id,
    prevStatus: agent?.status,
    prevActivity: agent?.activity,
    prevAttentionSince: agent?.attentionSince,
    prevEpoch: agent?.epoch,
    prevQuestion: agent?.pendingQuestion,
    prevArchived: agent?.archived,
    prevActiveAgentId: edit.state.activeAgentId,
    prevFocusTurnId: edit.state.focusTurnId,
    prevTailFollow: edit.state.tailFollow,
    prevDrawerOpen: edit.state.drawerOpen,
    prevDrawerTab: edit.state.drawerTab,
    addedTurnIds: [],
    addedScheduleIds: [],
    prevUnfiredIds: edit.state.scheduled.filter((event) => !event.fired).map((event) => event.id),
    logLength: edit.state.actionLog.length,
    triageLength: edit.state.triageLatencies.length,
  };
}

function pushUndo(edit: Edit, entry: UndoEntry): void {
  edit.set({ undoStack: [...edit.state.undoStack, entry] });
}

function focusAgent(edit: Edit, agentId: string): void {
  const turns = edit.state.turns.filter((turn) => turn.agentId === agentId);
  const approval = turns.find((turn) => turn.approval && !turn.approval.resolved);
  const question = [...turns].reverse().find((turn) => turn.kind === 'question' || turn.kind === 'error');
  const last = turns[turns.length - 1]?.id ?? null;
  const focus = approval?.id ?? question?.id ?? last;
  edit.set({
    activeAgentId: agentId,
    focusTurnId: focus,
    tailFollow: focus != null && focus === last,
    mode: edit.state.mode === 'SELECT' ? 'NORMAL' : edit.state.mode,
    selectAnchorId: null,
    selectHeadId: null,
    agents: edit.state.agents.map((agent) => (agent.id === agentId ? { ...agent, unread: 0 } : agent)),
  });
}

function moveFocus(edit: Edit, delta: number): void {
  const turns = visibleTurns(edit.state);
  if (turns.length === 0) return;
  let index = turns.findIndex((turn) => turn.id === edit.state.focusTurnId);
  if (index < 0) index = delta < 0 ? turns.length - 1 : 0;
  else index = Math.min(turns.length - 1, Math.max(0, index + delta));
  const next = turns[index];
  if (!next) return;
  edit.set({
    focusTurnId: next.id,
    tailFollow: next.id === turns[turns.length - 1]?.id,
  });
}

function jumpWaiting(edit: Edit, dir: 1 | -1): void {
  const agents = roster(edit.state);
  if (agents.length === 0) return;
  const start = Math.max(0, agents.findIndex((agent) => agent.id === edit.state.activeAgentId));
  for (let step = 1; step <= agents.length; step += 1) {
    const agent = agents[(start + dir * step + agents.length * 4) % agents.length];
    if (agent && agent.id !== edit.state.activeAgentId && isWaiting(agent.status)) {
      focusAgent(edit, agent.id);
      log(edit, { type: 'attention-jump', agentId: agent.id });
      edit.msg(`→ ${agent.slot} ${agent.name}`);
      return;
    }
  }
  edit.msg('no other agent waiting');
}

function neighbor(edit: Edit, dir: 1 | -1): void {
  const agents = roster(edit.state);
  const start = agents.findIndex((agent) => agent.id === edit.state.activeAgentId);
  if (start < 0 || agents.length === 0) return;
  const agent = agents[(start + dir + agents.length) % agents.length];
  if (!agent || agent.id === edit.state.activeAgentId) {
    edit.msg('no other agent');
    return;
  }
  focusAgent(edit, agent.id);
  edit.msg(`${agent.slot} ${agent.name}`);
}

function gotoSlot(edit: Edit, slot: number | undefined): void {
  if (slot == null) return;
  const agent = edit.state.agents.find((item) => item.slot === slot && !item.archived);
  if (!agent) {
    const archived = edit.state.agents.find((item) => item.slot === slot);
    edit.msg(archived ? `agent ${slot} is archived` : `no agent ${slot}`);
    return;
  }
  focusAgent(edit, agent.id);
  edit.msg(`${agent.slot} ${agent.name}`);
}

function resolveApproval(edit: Edit, turnId: string, resolved: 'approved' | 'rejected'): void {
  edit.set({
    turns: edit.state.turns.map((turn) =>
      turn.id === turnId && turn.approval ? { ...turn, approval: { ...turn.approval, resolved } } : turn,
    ),
  });
}

function approveTurn(edit: Edit, turn: Turn, opts: { quiet?: boolean; asRepeat?: boolean } = {}): boolean {
  if (!turn.approval || turn.approval.resolved) return false;
  const agent = agentById(edit.state, turn.agentId);
  if (!agent) return false;
  const undo = blankUndo(edit, agent, 'approve', `approve ${agent.name}`);
  undo.turnId = turn.id;
  resolveApproval(edit, turn.id, 'approved');
  const userId = pushTurn(edit, agent.id, {
    kind: 'directive',
    title: 'APPROVED',
    body: turn.approval.summary,
    from: 'user',
  });
  const applied = applyReply(edit, agent.id, approvalReply(agent, turn), true);
  undo.addedTurnIds = [userId, ...applied.turnIds];
  undo.addedScheduleIds = applied.scheduleIds;
  pushUndo(edit, undo);
  log(edit, {
    type: 'approve',
    agentId: agent.id,
    turnId: turn.id,
    risk: turn.approval.risk,
    liveIncoming: turn.liveIncoming,
  });
  if (opts.asRepeat) log(edit, { type: 'repeat', of: 'approve', agentId: agent.id });
  edit.set({ lastRepeatable: { type: 'approve' } });
  if (!opts.quiet) edit.msg(`approved ${agent.name} · ${turn.approval.summary}`);
  return true;
}

function approveFocused(edit: Edit, asRepeat = false): void {
  const turn = focusedTurn(edit.state);
  if (!turn?.approval || turn.approval.resolved) {
    edit.msg('nothing to approve here');
    return;
  }
  approveTurn(edit, turn, { asRepeat });
}

function approveAllLow(edit: Edit): void {
  const pending = edit.state.turns.filter(
    (turn) => turn.approval && !turn.approval.resolved && turn.approval.risk === 'low',
  );
  let count = 0;
  for (const turn of pending) {
    if (approveTurn(edit, turn, { quiet: true })) count += 1;
  }
  edit.msg(count ? `approved ${count} low-risk` : 'no low-risk approvals');
}

function openCompose(
  edit: Edit,
  patch: Partial<ComposeState> & Pick<ComposeState, 'tag'>,
): void {
  const text = patch.text ?? '';
  edit.set({
    mode: 'COMPOSE',
    compose: {
      ...emptyCompose(),
      ...patch,
      text,
      cursor: patch.cursor ?? text.length,
    },
  });
}

function logTag(tag: DirectiveTag): ActionType {
  switch (tag) {
    case 'STEER':
      return 'steer';
    case 'REJECT':
      return 'reject';
    case 'QUOTE':
      return 'quote';
    case 'PIPE':
      return 'pipe';
    case 'BROADCAST':
      return 'broadcast';
    default:
      return 'prompt';
  }
}

function sendDirective(
  edit: Edit,
  tag: DirectiveTag,
  text: string,
  quote: string | null,
  extras: {
    approvalTurnId?: string | null;
    jump?: boolean;
    asRepeat?: boolean;
    sourceAgentId?: string;
  } = {},
): void {
  const agent = activeAgent(edit.state);
  if (!agent) return;
  if (extras.approvalTurnId) resolveApproval(edit, extras.approvalTurnId, 'rejected');
  const payload = [text.trim(), quote?.trim()].filter((part) => part && part.length > 0).join('\n\n');
  const userId = pushTurn(edit, agent.id, {
    kind: 'directive',
    tag,
    title: tag,
    body: payload,
    from: 'user',
  });
  const reply = directiveReply(agent, tag, payload);
  const applied = applyReply(edit, agent.id, reply, true);
  const repeatable: Repeatable = { type: 'directive', tag, text: text.trim() || quote || '' };
  log(edit, {
    type: logTag(tag),
    agentId: agent.id,
    targetAgentId: tag === 'PIPE' ? agent.id : undefined,
    sourceAgentId: extras.sourceAgentId,
    text: text.trim(),
  });
  if (extras.asRepeat) log(edit, { type: 'repeat', of: 'directive', agentId: agent.id, text: text.trim() });
  edit.set({
    mode: 'NORMAL',
    compose: emptyCompose(),
    lastRepeatable: repeatable,
  });
  edit.msg(`sent [${tag}] → ${agent.name}`);
  void userId;
  void applied;
  if (extras.jump) jumpWaiting(edit, 1);
}

function sendCompose(edit: Edit): void {
  const compose = edit.state.compose;
  const text = compose.text.trim();
  if (compose.broadcastTarget) {
    if (!text) {
      edit.msg('empty broadcast');
      return;
    }
    sendBroadcast(edit, text, compose.broadcastTarget);
    edit.set({ mode: 'NORMAL', compose: emptyCompose() });
    return;
  }
  const needsText =
    compose.tag === 'REJECT' ||
    compose.tag === 'STEER' ||
    compose.tag === 'PROMPT' ||
    compose.tag === 'REPLY' ||
    compose.tag === 'PIPE';
  if (needsText && !text) {
    edit.msg('empty message');
    return;
  }
  if (!text && !compose.quote) {
    edit.msg('empty message');
    return;
  }
  sendDirective(edit, compose.tag, compose.text, compose.quote, {
    approvalTurnId: compose.tag === 'REJECT' ? compose.pendingApprovalTurnId : null,
    jump: compose.jumpNextOnSend,
    sourceAgentId: compose.tag === 'PIPE' ? edit.state.registers[0]?.agentId : undefined,
  });
}

function sendBroadcast(edit: Edit, text: string, target: 'all' | 'running'): void {
  const ids = roster(edit.state)
    .filter((agent) => target === 'all' || agent.status === 'RUNNING')
    .map((agent) => agent.id);
  if (ids.length === 0) {
    edit.msg('nobody to broadcast to');
    return;
  }
  const freeze = /freeze/i.test(text);
  for (const id of ids) {
    const agent = agentById(edit.state, id);
    if (!agent) continue;
    pushTurn(edit, id, {
      kind: 'directive',
      tag: 'BROADCAST',
      title: 'BROADCAST',
      body: text.trim(),
      from: 'user',
    });
    applyReply(edit, id, broadcastReply(agent, text), freeze);
  }
  log(edit, { type: 'broadcast', broadcastTarget: target, text: text.trim() });
  edit.msg(`broadcast → ${ids.length} ${target === 'running' ? 'running' : 'agents'}`);
}

function runSnippet(edit: Edit, id: ReturnType<typeof snippetIdFromAction>, asRepeat = false): void {
  if (!id) return;
  const agent = activeAgent(edit.state);
  if (!agent) return;
  const text = SNIPPET_TEXT[id];
  pushTurn(edit, agent.id, {
    kind: 'directive',
    tag: 'SNIPPET',
    title: id,
    body: text,
    from: 'user',
  });
  applyReply(edit, agent.id, snippetReply(agent, id), true);
  log(edit, { type: 'snippet', snippetId: id, agentId: agent.id, text });
  if (asRepeat) log(edit, { type: 'repeat', of: 'snippet', snippetId: id, agentId: agent.id });
  edit.set({ lastRepeatable: { type: 'snippet', id } });
  edit.msg(`snippet ${id} → ${agent.name}`);
}

function yankTurns(edit: Edit, turns: Turn[]): void {
  if (turns.length === 0) {
    edit.msg('nothing to yank');
    return;
  }
  const first = turns[0];
  if (!first) return;
  const agent = agentById(edit.state, first.agentId);
  if (!agent) return;
  const parts = turns.map((turn) => {
    const owner = agentById(edit.state, turn.agentId) ?? agent;
    return registerBody(owner, turn);
  });
  const label = parts.length === 1 ? parts[0]?.label ?? first.title : `${parts.length} turns`;
  const body = parts.map((part) => part.body).join('\n\n');
  const id = edit.take();
  edit.set({
    registers: [
      { id, agentId: agent.id, agentName: agent.name, label, body, at: edit.now },
      ...edit.state.registers,
    ].slice(0, 12),
  });
  log(edit, { type: 'yank', agentId: agent.id, turnId: first.id });
  edit.msg(`yanked ${label}`);
  if (edit.state.drawerTab === 'diff') edit.set({ drawerOpen: true, drawerTab: 'registers' });
}

function pipeSend(edit: Edit, asRepeat = false): void {
  const reg = edit.state.registers[0];
  const agent = activeAgent(edit.state);
  if (!reg) {
    edit.msg('register empty');
    return;
  }
  if (!agent) return;
  sendDirective(edit, 'PIPE', reg.body, null, { sourceAgentId: reg.agentId, asRepeat });
  edit.set({ lastRepeatable: { type: 'pipe' } });
  edit.msg(`piped ${reg.label} → ${agent.name}`);
}

function nextSlot(edit: Edit): number {
  return edit.state.agents.reduce((max, agent) => Math.max(max, agent.slot), 0) + 1;
}

function forkFrom(edit: Edit, turns: Turn[]): void {
  const parent = activeAgent(edit.state);
  if (!parent || turns.length === 0) {
    edit.msg('nothing to fork');
    return;
  }
  const slot = nextSlot(edit);
  let name = `${parent.name}-fork`;
  let n = 2;
  while (edit.state.agents.some((agent) => agent.name === name || agent.id === name)) {
    name = `${parent.name}-fork-${n}`;
    n += 1;
  }
  const id = `fork-${slot}`;
  const quote = turns
    .map((turn) => quoteTurn(agentById(edit.state, turn.agentId)?.name ?? parent.name, turn).body)
    .join('\n');
  const agent: Agent = {
    id,
    slot,
    name,
    role: `fork of ${parent.name}`,
    status: 'RUNNING',
    activity: `seeded from ${parent.name}`,
    unread: 0,
    archived: false,
    task: `review ${turns[0]?.title ?? parent.task}`,
    epoch: 0,
    pendingQuestion: null,
    attentionSince: null,
  };
  edit.set({ agents: [...edit.state.agents, agent] });
  pushTurn(edit, id, {
    kind: 'system',
    title: 'seed',
    body: `Forked from ${parent.name} with this context:\n${quote}`,
    from: 'system',
  });
  pushTurn(edit, id, {
    kind: 'reply',
    title: 'fork online',
    body: `Fork online. I have the parent context for “${turns[0]?.title ?? parent.task}” and I will continue as a separate worker.`,
    from: 'agent',
  });
  focusAgent(edit, id);
  log(edit, { type: 'fork', agentId: id, sourceAgentId: parent.id });
  edit.msg(`forked ${name} on ${slot}`);
}

function slug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 24);
}

function spawnAgent(edit: Edit, raw: string): void {
  const name = slug(raw);
  if (!name) {
    edit.msg('usage: :spawn <name>');
    return;
  }
  let unique = name;
  let n = 2;
  while (edit.state.agents.some((agent) => agent.name === unique || agent.id === unique)) {
    unique = `${name}-${n}`;
    n += 1;
  }
  const slot = nextSlot(edit);
  const agent: Agent = {
    id: unique,
    slot,
    name: unique,
    role: 'spawned',
    status: 'IDLE',
    activity: 'awaiting directive',
    unread: 0,
    archived: false,
    task: 'unspecified',
    epoch: 0,
    pendingQuestion: null,
    attentionSince: null,
  };
  edit.set({ agents: [...edit.state.agents, agent] });
  pushTurn(edit, unique, {
    kind: 'system',
    title: 'spawned',
    body: `${unique} is idle. Press i and give it a task.`,
    from: 'system',
  });
  focusAgent(edit, unique);
  edit.msg(`spawned ${unique} on ${slot} — i to task it`);
}

function stopAgent(edit: Edit): void {
  const agent = activeAgent(edit.state);
  if (!agent) return;
  if (agent.archived) return;
  const undo = blankUndo(edit, agent, 'stop', `stop ${agent.name}`);
  const id = pushTurn(edit, agent.id, {
    kind: 'system',
    title: 'STOPPED',
    body: 'Stopped by the operator.',
    from: 'system',
  });
  undo.addedTurnIds = [id];
  const agents = edit.state.agents.map((item) =>
    item.id === agent.id
      ? {
          ...item,
          status: 'IDLE' as const,
          activity: 'stopped by operator',
          epoch: item.epoch + 1,
          attentionSince: null,
        }
      : item,
  );
  edit.set({ agents });
  pushUndo(edit, undo);
  log(edit, { type: 'stop', agentId: agent.id });
  edit.msg(`stopped ${agent.name}`);
}

function archiveAgent(edit: Edit): void {
  const agent = activeAgent(edit.state);
  if (!agent) return;
  const undo = blankUndo(edit, agent, 'archive', `archive ${agent.name}`);
  undo.prevArchived = false;
  edit.set({
    agents: edit.state.agents.map((item) => (item.id === agent.id ? { ...item, archived: true } : item)),
  });
  const next = roster(edit.state)[0];
  if (next) focusAgent(edit, next.id);
  pushUndo(edit, undo);
  log(edit, { type: 'archive', agentId: agent.id });
  edit.msg(`archived ${agent.name}`);
}

function undo(edit: Edit): void {
  const entry = edit.state.undoStack[edit.state.undoStack.length - 1];
  if (!entry) {
    edit.msg('nothing to undo');
    return;
  }
  const scheduled = edit.state.scheduled
    .filter((event) => !entry.addedScheduleIds.includes(event.id))
    .map((event) => (entry.prevUnfiredIds.includes(event.id) ? { ...event, fired: false } : event));
  let turns = edit.state.turns.filter((turn) => !entry.addedTurnIds.includes(turn.id));
  if (entry.turnId) {
    turns = turns.map((turn) =>
      turn.id === entry.turnId && turn.approval
        ? { ...turn, approval: { ...turn.approval, resolved: undefined } }
        : turn,
    );
  }
  const agents = entry.agentId
    ? edit.state.agents.map((agent) =>
        agent.id === entry.agentId
          ? {
              ...agent,
              status: entry.prevStatus ?? agent.status,
              activity: entry.prevActivity ?? agent.activity,
              attentionSince:
                entry.prevAttentionSince === undefined ? agent.attentionSince : entry.prevAttentionSince,
              epoch: entry.prevEpoch ?? agent.epoch,
              pendingQuestion: entry.prevQuestion === undefined ? agent.pendingQuestion : entry.prevQuestion,
              archived: entry.prevArchived ?? agent.archived,
            }
          : agent,
      )
    : edit.state.agents;
  edit.set({
    undoStack: edit.state.undoStack.slice(0, -1),
    scheduled,
    turns,
    agents,
    actionLog: edit.state.actionLog.slice(0, entry.logLength),
    triageLatencies: edit.state.triageLatencies.slice(0, entry.triageLength),
    drawerOpen: entry.prevDrawerOpen ?? edit.state.drawerOpen,
    drawerTab: entry.prevDrawerTab ?? edit.state.drawerTab,
    activeAgentId: entry.prevActiveAgentId ?? edit.state.activeAgentId,
    focusTurnId: entry.prevFocusTurnId === undefined ? edit.state.focusTurnId : entry.prevFocusTurnId,
    tailFollow: entry.prevTailFollow ?? edit.state.tailFollow,
    statusMessage: `undo ${entry.label}`,
  });
}

function dismissDiff(edit: Edit): void {
  if (!edit.state.drawerOpen) {
    edit.msg('diff already closed');
    return;
  }
  const undo = blankUndo(edit, activeAgent(edit.state), 'dismiss', 'collapse diff');
  edit.set({ drawerOpen: false });
  pushUndo(edit, undo);
  edit.msg('diff collapsed');
}

function toggleDiff(edit: Edit): void {
  if (edit.state.drawerOpen && edit.state.drawerTab === 'diff') {
    dismissDiff(edit);
    return;
  }
  edit.set({ drawerOpen: true, drawerTab: 'diff' });
  edit.msg('diff');
}

function cycleDrawer(edit: Edit): void {
  const order: AppState['drawerTab'][] = ['diff', 'registers', 'metrics', 'notes'];
  if (!edit.state.drawerOpen) {
    edit.set({ drawerOpen: true, drawerTab: 'diff' });
    edit.msg('diff');
    return;
  }
  const index = order.indexOf(edit.state.drawerTab);
  if (index === order.length - 1) {
    edit.set({ drawerOpen: false });
    edit.msg('drawer closed');
    return;
  }
  const tab = order[index + 1] ?? 'diff';
  edit.set({ drawerTab: tab });
  edit.msg(tab);
}

function selectedTurns(edit: Edit): Turn[] {
  const ids = selectionIds(edit.state);
  const wanted = ids.length > 0 ? ids : edit.state.focusTurnId ? [edit.state.focusTurnId] : [];
  return wanted
    .map((id) => edit.state.turns.find((turn) => turn.id === id))
    .filter((turn): turn is Turn => Boolean(turn));
}

function repeat(edit: Edit): void {
  const last = edit.state.lastRepeatable;
  if (!last) {
    edit.msg('nothing to repeat');
    return;
  }
  if (last.type === 'approve') {
    approveFocused(edit, true);
    return;
  }
  if (last.type === 'snippet') {
    runSnippet(edit, last.id, true);
    return;
  }
  if (last.type === 'pipe') {
    pipeSend(edit, true);
    return;
  }
  const agent = activeAgent(edit.state);
  if (!agent) return;
  if (last.tag === 'REJECT') {
    const turn =
      edit.state.turns.find(
        (item) => item.agentId === agent.id && item.approval && !item.approval.resolved,
      ) ?? null;
    if (!turn) {
      edit.msg('nothing to reject');
      return;
    }
    sendDirective(edit, 'REJECT', last.text, quoteTurn(agent.name, turn).body, {
      approvalTurnId: turn.id,
      asRepeat: true,
    });
    return;
  }
  if (last.tag === 'QUOTE') {
    const turn = focusedTurn(edit.state);
    const quote = turn ? quoteTurn(agent.name, turn).body : null;
    sendDirective(edit, 'QUOTE', last.text, quote, { asRepeat: true });
    return;
  }
  sendDirective(edit, last.tag, last.text, null, { asRepeat: true });
}

function copySummary(edit: Edit): void {
  const text = sessionSummary(edit.state);
  edit.set({
    notes: edit.state.notes.trim() ? `${edit.state.notes.trim()}\n---\n${text}` : text,
    copyRequest: text,
    drawerOpen: true,
    drawerTab: 'notes',
  });
  edit.msg('summary copied');
}

function runCommand(edit: Edit, raw: string): void {
  const trimmed = raw.trim();
  const history = trimmed
    ? [...edit.state.commandHistory, trimmed].slice(-50)
    : edit.state.commandHistory;
  edit.set({
    commandHistory: history,
    commandHistoryIndex: null,
    mode: 'NORMAL',
    command: '',
    commandCursor: 0,
  });
  const parsed = parseCommand(trimmed);
  switch (parsed.type) {
    case 'empty':
      return;
    case 'error':
      edit.msg(parsed.message);
      return;
    case 'spawn':
      spawnAgent(edit, parsed.name);
      return;
    case 'broadcast':
      sendBroadcast(edit, parsed.text, 'all');
      return;
    case 'kill':
      stopAgent(edit);
      return;
    case 'pace':
      edit.set({ pace: parsed.pace });
      edit.msg(`pace ${parsed.pace === 'PAUSED' ? 'pause' : parsed.pace.toLowerCase()}`);
      return;
    case 'drill':
      if (parsed.id == null) {
        edit.set({ drillPickerOpen: true });
        edit.msg('drill 1-5');
        return;
      }
      startDrill(edit, parsed.id);
      return;
    case 'freeplay':
      edit.state = install(edit.state, buildFreeplay(edit.now), 'FREEPLAY', null, edit.now, 'freeplay');
      return;
    case 'reset':
      if (edit.state.practice === 'DRILL' && edit.state.drillId) startDrill(edit, edit.state.drillId);
      else edit.state = install(edit.state, buildFreeplay(edit.now), 'FREEPLAY', null, edit.now, 'reset');
      return;
    case 'help':
      edit.set({ cheatsheetOpen: true });
      return;
    case 'notes':
      edit.set({ drawerOpen: true, drawerTab: 'notes', notesArmed: true });
      edit.msg('notes');
      return;
    case 'summary':
      copySummary(edit);
      return;
    default: {
      const _never: never = parsed;
      edit.msg(String(_never));
    }
  }
}

function startDrill(edit: Edit, id: number): void {
  const seed = buildDrill(id, edit.now);
  if (!seed) {
    edit.msg('usage: :drill [1-5]');
    return;
  }
  const drill = drillById(id);
  edit.state = install(
    edit.state,
    seed,
    'DRILL',
    id,
    edit.now,
    drill ? `drill ${id} · ${drill.title}` : `drill ${id}`,
  );
}

function applyAction(edit: Edit, action: ActionId, args: ActionArgs | undefined): void {
  switch (action) {
    case 'motion.down':
      moveFocus(edit, 1);
      return;
    case 'motion.up':
      moveFocus(edit, -1);
      return;
    case 'motion.top': {
      const first = visibleTurns(edit.state)[0];
      if (first) edit.set({ focusTurnId: first.id, tailFollow: false });
      return;
    }
    case 'motion.bottom': {
      const turns = visibleTurns(edit.state);
      const last = turns[turns.length - 1];
      if (last) edit.set({ focusTurnId: last.id, tailFollow: true });
      return;
    }
    case 'agent.goto':
      gotoSlot(edit, args?.slot);
      return;
    case 'agent.prev':
      neighbor(edit, -1);
      return;
    case 'agent.next':
      neighbor(edit, 1);
      return;
    case 'agent.nextWaiting':
      jumpWaiting(edit, 1);
      return;
    case 'agent.prevWaiting':
      jumpWaiting(edit, -1);
      return;
    case 'drawer.cycle':
      cycleDrawer(edit);
      return;
    case 'search.open':
      edit.set({ mode: 'SEARCH', search: '', streamFilter: '' });
      edit.msg('search');
      return;
    case 'help.toggle':
      edit.set({ cheatsheetOpen: !edit.state.cheatsheetOpen });
      return;
    case 'approve.focused':
      approveFocused(edit);
      return;
    case 'approve.allLow':
      approveAllLow(edit);
      return;
    case 'reject.focused': {
      const turn = focusedTurn(edit.state);
      const agent = activeAgent(edit.state);
      if (!turn?.approval || turn.approval.resolved || !agent) {
        edit.msg('no proposal to reject — c to critique, i to answer');
        return;
      }
      const quote = quoteTurn(agent.name, turn);
      openCompose(edit, {
        tag: 'REJECT',
        quote: quote.body,
        quoteTitle: quote.title,
        pendingApprovalTurnId: turn.id,
      });
      edit.msg('reject');
      return;
    }
    case 'steer': {
      const agent = activeAgent(edit.state);
      if (!agent) return;
      openCompose(edit, {
        tag: 'STEER',
        quote: `> ${agent.name} · ${agent.status} · ${agent.activity}`,
        quoteTitle: agent.name,
      });
      edit.msg('steer');
      return;
    }
    case 'critique': {
      const turn = focusedTurn(edit.state);
      const agent = activeAgent(edit.state);
      if (!turn || !agent) {
        edit.msg('nothing to quote');
        return;
      }
      const quote = quoteTurn(agent.name, turn);
      openCompose(edit, { tag: 'QUOTE', quote: quote.body, quoteTitle: quote.title });
      edit.msg('critique');
      return;
    }
    case 'yank': {
      const turn = focusedTurn(edit.state);
      yankTurns(edit, turn ? [turn] : []);
      return;
    }
    case 'pipe.send':
      pipeSend(edit);
      return;
    case 'pipe.insert': {
      const reg = edit.state.registers[0];
      if (!reg) {
        edit.msg('register empty');
        return;
      }
      openCompose(edit, {
        tag: 'PIPE',
        text: 'note: ',
        quote: reg.body,
        quoteTitle: reg.label,
      });
      edit.msg('pipe into compose');
      return;
    }
    case 'fork.focused': {
      const turn = focusedTurn(edit.state);
      forkFrom(edit, turn ? [turn] : []);
      return;
    }
    case 'fork.fresh':
      edit.set({ mode: 'COMMAND', command: 'spawn ', commandCursor: 6, commandHistoryIndex: null });
      edit.msg(':spawn');
      return;
    case 'stop':
      stopAgent(edit);
      return;
    case 'archive':
      archiveAgent(edit);
      return;
    case 'broadcast.all':
      openCompose(edit, { tag: 'BROADCAST', broadcastTarget: 'all' });
      edit.msg('broadcast all');
      return;
    case 'broadcast.running':
      openCompose(edit, { tag: 'BROADCAST', broadcastTarget: 'running' });
      edit.msg('broadcast running');
      return;
    case 'diff.toggle':
      toggleDiff(edit);
      return;
    case 'diff.dismiss':
      dismissDiff(edit);
      return;
    case 'snippet.test':
    case 'snippet.simplify':
    case 'snippet.explain':
    case 'snippet.commit':
    case 'snippet.plan':
    case 'snippet.verify':
      runSnippet(edit, snippetIdFromAction(action));
      return;
    case 'repeat':
      repeat(edit);
      return;
    case 'undo':
      undo(edit);
      return;
    case 'compose.prompt':
      openCompose(edit, { tag: 'PROMPT' });
      edit.msg('compose');
      return;
    case 'compose.reply': {
      const turn = focusedTurn(edit.state);
      const agent = activeAgent(edit.state);
      if (!turn || !agent) {
        openCompose(edit, { tag: 'REPLY' });
        return;
      }
      const quote = quoteTurn(agent.name, turn);
      openCompose(edit, { tag: 'REPLY', quote: quote.body, quoteTitle: quote.title });
      edit.msg('reply');
      return;
    }
    case 'compose.next':
      openCompose(edit, { tag: 'PROMPT', jumpNextOnSend: true });
      edit.msg('compose → next waiting on send');
      return;
    case 'select.enter':
    case 'select.line': {
      const turn = focusedTurn(edit.state);
      if (!turn) {
        edit.msg('no turn to select');
        return;
      }
      const linewise = action === 'select.line';
      edit.set({
        mode: 'SELECT',
        selectAnchorId: turn.id,
        selectHeadId: turn.id,
        selectLinewise: linewise,
        drawerOpen: linewise ? true : edit.state.drawerOpen,
        drawerTab: linewise ? 'diff' : edit.state.drawerTab,
      });
      edit.msg(linewise ? 'line select' : 'select');
      return;
    }
    case 'select.cancel':
      edit.set({ mode: 'NORMAL', selectAnchorId: null, selectHeadId: null });
      edit.msg('selection cleared');
      return;
    case 'select.down':
    case 'select.up':
    case 'select.top':
    case 'select.bottom': {
      const turns = visibleTurns(edit.state);
      if (turns.length === 0) return;
      let index = turns.findIndex((turn) => turn.id === edit.state.selectHeadId);
      if (action === 'select.top') index = 0;
      else if (action === 'select.bottom') index = turns.length - 1;
      else if (index < 0) index = 0;
      else index = Math.min(turns.length - 1, Math.max(0, index + (action === 'select.down' ? 1 : -1)));
      const next = turns[index];
      if (!next) return;
      edit.set({ selectHeadId: next.id, focusTurnId: next.id, tailFollow: false });
      return;
    }
    case 'select.critique': {
      const turns = selectedTurns(edit);
      const agent = activeAgent(edit.state);
      if (!agent || turns.length === 0) {
        edit.msg('nothing selected');
        return;
      }
      const body = turns.map((turn) => quoteTurn(agent.name, turn).body).join('\n');
      openCompose(edit, { tag: 'QUOTE', quote: body, quoteTitle: `${turns.length} turns` });
      return;
    }
    case 'select.yank':
      yankTurns(edit, selectedTurns(edit));
      edit.set({ mode: 'NORMAL', selectAnchorId: null, selectHeadId: null });
      return;
    case 'select.fork':
      forkFrom(edit, selectedTurns(edit));
      return;
    case 'select.approve': {
      const turns = selectedTurns(edit).filter((turn) => turn.approval && !turn.approval.resolved);
      if (turns.length === 0) {
        edit.msg('nothing to approve in the selection');
        return;
      }
      for (const turn of turns) approveTurn(edit, turn, { quiet: true });
      edit.set({ mode: 'NORMAL', selectAnchorId: null, selectHeadId: null });
      edit.msg(`approved ${turns.length}`);
      return;
    }
    case 'command.open':
      edit.set({ mode: 'COMMAND', command: '', commandCursor: 0, commandHistoryIndex: null });
      return;
    case 'summary.copy':
      copySummary(edit);
      return;
    default: {
      const _never: never = action;
      edit.msg(`unhandled ${_never}`);
    }
  }
}

function insertAt(text: string, cursor: number, chunk: string): { text: string; cursor: number } {
  return {
    text: text.slice(0, cursor) + chunk + text.slice(cursor),
    cursor: cursor + chunk.length,
  };
}

function backspaceAt(text: string, cursor: number): { text: string; cursor: number } {
  if (cursor <= 0) return { text, cursor };
  return { text: text.slice(0, cursor - 1) + text.slice(cursor), cursor: cursor - 1 };
}

function deleteAt(text: string, cursor: number): { text: string; cursor: number } {
  if (cursor >= text.length) return { text, cursor };
  return { text: text.slice(0, cursor) + text.slice(cursor + 1), cursor };
}

function moveLine(text: string, cursor: number, dir: -1 | 1): number {
  if (dir < 0) {
    const lineStart = text.lastIndexOf('\n', Math.max(0, cursor - 1)) + 1;
    if (lineStart <= 0) return 0;
    const prevStart = text.lastIndexOf('\n', lineStart - 2) + 1;
    const col = cursor - lineStart;
    return Math.min(prevStart + col, lineStart - 1);
  }
  const lineStart = text.lastIndexOf('\n', Math.max(0, cursor - 1)) + 1;
  const lineEnd = text.indexOf('\n', cursor);
  if (lineEnd < 0) return text.length;
  const nextBreak = text.indexOf('\n', lineEnd + 1);
  const nextEnd = nextBreak < 0 ? text.length : nextBreak;
  return Math.min(lineEnd + 1 + (cursor - lineStart), nextEnd);
}

function acceptCompletion(edit: Edit): boolean {
  const completion = completionOf(edit.state);
  if (!completion) return false;
  const choice = `${completion.items[completion.index] ?? ''} `;
  const { text, cursor } = edit.state.compose;
  const next = text.slice(0, completion.start) + choice + text.slice(cursor);
  edit.set({
    compose: {
      ...edit.state.compose,
      text: next,
      cursor: completion.start + choice.length,
      acIndex: 0,
      acToken: '',
    },
  });
  return true;
}

function cycleCompletion(edit: Edit, dir: number): boolean {
  const completion = completionOf(edit.state);
  if (!completion) return false;
  const index = (completion.index + dir + completion.items.length) % completion.items.length;
  edit.set({
    compose: { ...edit.state.compose, acIndex: index, acToken: completion.token },
  });
  return true;
}

function handleComposeKey(edit: Edit, key: string): void {
  const compose = edit.state.compose;
  if (key === '<CR>') {
    sendCompose(edit);
    return;
  }
  if (key === '<S-CR>') {
    const next = insertAt(compose.text, compose.cursor, '\n');
    edit.set({ compose: { ...compose, ...next } });
    return;
  }
  if (key === '<BS>') {
    edit.set({ compose: { ...compose, ...backspaceAt(compose.text, compose.cursor) } });
    return;
  }
  if (key === '<Del>') {
    edit.set({ compose: { ...compose, ...deleteAt(compose.text, compose.cursor) } });
    return;
  }
  if (key === '<Left>') {
    edit.set({ compose: { ...compose, cursor: Math.max(0, compose.cursor - 1) } });
    return;
  }
  if (key === '<Right>') {
    edit.set({ compose: { ...compose, cursor: Math.min(compose.text.length, compose.cursor + 1) } });
    return;
  }
  if (key === '<Home>') {
    const lineStart = compose.text.lastIndexOf('\n', Math.max(0, compose.cursor - 1)) + 1;
    edit.set({ compose: { ...compose, cursor: lineStart } });
    return;
  }
  if (key === '<End>') {
    const lineEnd = compose.text.indexOf('\n', compose.cursor);
    edit.set({ compose: { ...compose, cursor: lineEnd < 0 ? compose.text.length : lineEnd } });
    return;
  }
  if (key === '<Up>' || key === '<C-p>') {
    if (!cycleCompletion(edit, -1)) {
      edit.set({ compose: { ...compose, cursor: moveLine(compose.text, compose.cursor, -1) } });
    }
    return;
  }
  if (key === '<Down>' || key === '<C-n>') {
    if (!cycleCompletion(edit, 1)) {
      edit.set({ compose: { ...compose, cursor: moveLine(compose.text, compose.cursor, 1) } });
    }
    return;
  }
  if (key === '<Tab>' || key === '<S-Tab>') {
    if (key === '<S-Tab>') cycleCompletion(edit, -1);
    else if (!acceptCompletion(edit)) cycleCompletion(edit, 1);
    return;
  }
  if (key === '<Space>' || key.length === 1) {
    const chunk = key === '<Space>' ? ' ' : key;
    edit.set({ compose: { ...compose, ...insertAt(compose.text, compose.cursor, chunk) } });
  }
}

function handleCommandKey(edit: Edit, key: string): void {
  const text = edit.state.command;
  const cursor = edit.state.commandCursor;
  if (key === '<CR>') {
    runCommand(edit, text);
    return;
  }
  if (key === '<BS>') {
    if (cursor === 0 && text === '') {
      edit.set({ mode: 'NORMAL' });
      return;
    }
    const next = backspaceAt(text, cursor);
    edit.set({ command: next.text, commandCursor: next.cursor, commandHistoryIndex: null });
    return;
  }
  if (key === '<Del>') {
    const next = deleteAt(text, cursor);
    edit.set({ command: next.text, commandCursor: next.cursor });
    return;
  }
  if (key === '<Left>') {
    edit.set({ commandCursor: Math.max(0, cursor - 1) });
    return;
  }
  if (key === '<Right>') {
    edit.set({ commandCursor: Math.min(text.length, cursor + 1) });
    return;
  }
  if (key === '<Home>') {
    edit.set({ commandCursor: 0 });
    return;
  }
  if (key === '<End>') {
    edit.set({ commandCursor: text.length });
    return;
  }
  if (key === '<Tab>') {
    const next = completeCommand(text);
    edit.set({ command: next, commandCursor: next.length });
    return;
  }
  if (key === '<Up>' || key === '<Down>') {
    const history = edit.state.commandHistory;
    if (history.length === 0) return;
    const current = edit.state.commandHistoryIndex;
    if (key === '<Up>') {
      const index = current == null ? history.length - 1 : Math.max(0, current - 1);
      const command = history[index] ?? '';
      edit.set({ command, commandCursor: command.length, commandHistoryIndex: index });
      return;
    }
    if (current == null) return;
    const index = current + 1;
    if (index >= history.length) {
      edit.set({ command: '', commandCursor: 0, commandHistoryIndex: null });
      return;
    }
    const command = history[index] ?? '';
    edit.set({ command, commandCursor: command.length, commandHistoryIndex: index });
    return;
  }
  if (key === '<Space>' || key.length === 1) {
    const next = insertAt(text, cursor, key === '<Space>' ? ' ' : key);
    edit.set({ command: next.text, commandCursor: next.cursor, commandHistoryIndex: null });
  }
}

function handleSearchKey(edit: Edit, key: string): void {
  if (key === '<CR>') {
    edit.set({ mode: 'NORMAL', streamFilter: edit.state.search });
    edit.msg(edit.state.search ? `filter /${edit.state.search}` : 'filter cleared');
    return;
  }
  if (key === '<BS>') {
    const next = backspaceAt(edit.state.search, edit.state.search.length);
    edit.set({ search: next.text, streamFilter: next.text });
    return;
  }
  if (key === '<Up>' || key === '<Down>') {
    moveFocus(edit, key === '<Down>' ? 1 : -1);
    return;
  }
  if (key === '<Space>' || key.length === 1) {
    const search = edit.state.search + (key === '<Space>' ? ' ' : key);
    edit.set({ search, streamFilter: search });
  }
}

function escapeTo(state: AppState): AppState {
  const cleared = {
    pendingKeys: [] as string[],
    pendingResolvable: false,
    resolvableLabel: null as string | null,
    whichKey: null,
    showcmd: '',
    notesFocused: false,
    notesArmed: false,
  };
  if (state.mode === 'COMPOSE') {
    return { ...state, ...cleared, mode: 'NORMAL', compose: emptyCompose(), statusMessage: 'compose canceled' };
  }
  if (state.mode === 'COMMAND') {
    return { ...state, ...cleared, mode: 'NORMAL', command: '', commandCursor: 0, statusMessage: '' };
  }
  if (state.mode === 'SEARCH') {
    return { ...state, ...cleared, mode: 'NORMAL', search: '', streamFilter: '', statusMessage: 'search cleared' };
  }
  if (state.mode === 'SELECT') {
    return {
      ...state,
      ...cleared,
      mode: 'NORMAL',
      selectAnchorId: null,
      selectHeadId: null,
      statusMessage: 'selection cleared',
    };
  }
  return {
    ...state,
    ...cleared,
    statusMessage: state.pendingKeys.length > 0 ? 'cleared' : state.statusMessage,
  };
}

export function handleKey(state: AppState, key: string, now: number): AppState {
  const recorded: AppState = {
    ...state,
    now,
    keystrokes: [...state.keystrokes, { key, mode: state.mode, at: now }].slice(-200),
  };
  if (recorded.notesFocused) {
    if (key === '<Esc>') return { ...recorded, notesFocused: false };
    return recorded;
  }
  if (recorded.cheatsheetOpen) {
    if (key === '<Esc>' || key === '?' || key === 'q') return { ...recorded, cheatsheetOpen: false };
    return recorded;
  }
  if (recorded.drillPickerOpen) {
    if (key === '<Esc>' || key === 'q') return { ...recorded, drillPickerOpen: false, statusMessage: 'drill canceled' };
    if (/^[1-5]$/.test(key)) {
      const edit = new Edit(recorded, now);
      startDrill(edit, Number(key));
      return finish(edit.state);
    }
    return recorded;
  }
  if (recorded.drillOverlay) {
    if (key === '<Esc>' || key === 'q' || key === '<CR>') {
      return { ...recorded, drillOverlay: false, statusMessage: 'drill complete' };
    }
    return recorded;
  }
  if (key === '<Esc>') return escapeTo(recorded);

  if (recorded.mode === 'COMPOSE') {
    const edit = new Edit(recorded, now);
    handleComposeKey(edit, key);
    return finish(edit.state);
  }
  if (recorded.mode === 'COMMAND') {
    const edit = new Edit(recorded, now);
    handleCommandKey(edit, key);
    return finish(edit.state);
  }
  if (recorded.mode === 'SEARCH') {
    const edit = new Edit(recorded, now);
    handleSearchKey(edit, key);
    return finish(edit.state);
  }

  const result = feedKey(BINDINGS, recorded.mode, recorded.pendingKeys, key);
  if (result.type === 'pending') {
    return {
      ...recorded,
      pendingKeys: result.pending,
      pendingResolvable: result.resolvable,
      resolvableLabel: result.resolvableLabel,
      whichKey: result.hints,
      showcmd: result.showcmd,
    };
  }
  if (result.type === 'unbound') {
    return {
      ...clearChord(recorded),
      statusMessage: result.message || recorded.statusMessage,
    };
  }
  const edit = new Edit(clearChord(recorded, result.showcmd), now);
  applyAction(edit, result.action, result.args);
  return finish(edit.state);
}

export function reducer(state: AppState, event: AppEvent): AppState {
  switch (event.type) {
    case 'KEY':
      return handleKey(state, event.key, event.now);
    case 'TICK':
      return advance(state, event.now);
    case 'RESOLVE_PENDING': {
      if (!state.pendingResolvable) return state.now === event.now ? state : { ...state, now: event.now };
      const resolved = resolveAmbiguous(BINDINGS, state.mode, state.pendingKeys);
      if (!resolved) return clearChord({ ...state, now: event.now });
      const edit = new Edit(clearChord({ ...state, now: event.now }, state.showcmd), event.now);
      applyAction(edit, resolved.action, resolved.args);
      return finish(edit.state);
    }
    case 'PASTE': {
      const text = event.text.replace(/\r\n/g, '\n');
      if (!text) return state;
      const edit = new Edit(state, event.now);
      if (state.mode === 'COMPOSE') {
        const next = insertAt(state.compose.text, state.compose.cursor, text);
        edit.set({ compose: { ...state.compose, ...next } });
      } else if (state.mode === 'COMMAND') {
        const flat = text.replace(/\n/g, ' ');
        const next = insertAt(state.command, state.commandCursor, flat);
        edit.set({ command: next.text, commandCursor: next.cursor });
      } else if (state.mode === 'SEARCH') {
        const flat = text.replace(/\n/g, ' ');
        const search = state.search + flat;
        edit.set({ search, streamFilter: search });
      }
      return edit.state;
    }
    case 'FOCUS_TURN': {
      const turn = state.turns.find((item) => item.id === event.turnId);
      if (!turn || turn.agentId !== state.activeAgentId) return state;
      if (state.mode === 'SELECT') {
        return { ...state, now: event.now, focusTurnId: turn.id, selectHeadId: turn.id, tailFollow: false };
      }
      return { ...state, now: event.now, focusTurnId: turn.id, tailFollow: false };
    }
    case 'NOTES':
      return { ...state, notes: event.text };
    case 'NOTES_FOCUS':
      return { ...state, notesFocused: event.focused };
    case 'NOTES_ARM_CONSUMED':
      return { ...state, notesArmed: false };
    case 'CONSUME_COPY':
      return {
        ...state,
        copyRequest: null,
        statusMessage: event.ok ? 'summary copied' : 'summary appended to notes',
      };
    case 'GOTO': {
      const agent = state.agents.find((item) => item.id === event.agentId && !item.archived);
      if (!agent) return state;
      const edit = new Edit(state, event.now);
      focusAgent(edit, agent.id);
      edit.msg(`${agent.slot} ${agent.name}`);
      return finish(edit.state);
    }
    case 'COMMAND': {
      const edit = new Edit(state, event.now);
      runCommand(edit, event.line);
      return finish(edit.state);
    }
    case 'DRAWER': {
      if (event.tab == null) {
        return { ...state, now: event.now, drawerOpen: !state.drawerOpen };
      }
      const closing = state.drawerOpen && state.drawerTab === event.tab;
      return {
        ...state,
        now: event.now,
        drawerOpen: !closing,
        drawerTab: event.tab,
      };
    }
    case 'PACE_CYCLE': {
      const order = ['SLOW', 'NORMAL', 'CHAOS', 'PAUSED'] as const;
      const index = order.indexOf(state.pace);
      const pace = order[(index + 1) % order.length] ?? 'NORMAL';
      return {
        ...state,
        now: event.now,
        pace,
        statusMessage: `pace ${pace === 'PAUSED' ? 'pause' : pace.toLowerCase()}`,
      };
    }
    default: {
      const _never: never = event;
      return _never;
    }
  }
}

export function tick(state: AppState, now: number): AppState {
  return reducer(state, { type: 'TICK', now });
}

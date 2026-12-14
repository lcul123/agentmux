import type { ActionArgs, ActionId } from '../actions';
import { drillById, drillStatus } from '../drills/logic';
import { BINDINGS } from '../keymap/bindings';
import { feedKey, resolveAmbiguous } from '../keymap/engine';
import { advance } from '../sim/advance';
import { decisionReply, directiveReply } from '../sim/respond';
import { phaseForAgent } from '../live/normalize';
import { isPlaceholder, planArchive, planBroadcast, planCancel, planCreate, planDecision, planSend } from '../live/plan';
import { applyGranted, effectivePlace, filterKnownRepos, mergeRepos, parseLaunchLine, repoLabel, reposFromAgents, resolveLaunch } from '../live/target';
import { applyStreamEvents, blocksFromTurns, branchHref, checkoutCommand, firstLine, flattenOutput, loadRuns } from '../live/transcript';
import { quoteTurn } from '../sim/text';
import { buildDrill, buildFreeplay } from '../sim/world';
import { nextAutonomy, nextPriority } from '../status';
import type {
  AgentNode,
  AppEvent,
  AppState,
  ComposeState,
  DecisionOption,
  DirectiveTag,
  Phase,
  Turn,
  UndoEntry,
  WorldSeed,
  Zoom,
  KnownRepo,
  LiveOp,
  OutputBlock,
  RepoGroup,
  SimSnapshot,
} from '../types';
import { completeCommand, parseCommand } from './command';
import {
  agentById,
  ancestorsOf,
  childrenOf,
  clampZoom,
  completionOf,
  constraintsOf,
  missionRoot,
  needsDecision,
  selectionIds,
  sessionSummary,
  subtreeIds,
  treeRows,
  visibleTurns,
} from './view';

export function emptyCompose(): ComposeState {
  return {
    text: '',
    cursor: 0,
    tag: 'DIRECT',
    quote: null,
    quoteTitle: null,
    jumpNextOnSend: false,
    broadcastTarget: null,
    pendingDecisionTurnId: null,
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
  prev: Pick<AppState, 'notes' | 'commandHistory' | 'liveConfigured' | 'defaultRepo' | 'knownRepos' | 'lastLaunch' | 'pinnedLaunch'>,
  seed: WorldSeed,
  practice: AppState['practice'],
  drillId: number | null,
  now: number,
  statusMessage: string,
): AppState {
  return {
    mode: 'NORMAL',
    agents: seed.agents,
    turns: seed.turns,
    pulse: seed.pulse,
    pulseIndex: Math.max(0, seed.pulse.length - 1),
    scheduled: seed.scheduled,
    activeAgentId: seed.activeAgentId,
    focusTurnId: seed.focusTurnId,
    selectAnchorId: null,
    selectHeadId: null,
    selectLinewise: false,
    zoom: seed.zoom ?? 1,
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
    drawerTab: 'pulse',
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
    nextBorn: seed.nextBorn,
    startedAt: now,
    now,
    decisionLatencies: [],
    copyRequest: null,
    fleetSource: 'SIM',
    liveConfigured: prev.liveConfigured,
    defaultRepo: prev.defaultRepo,
    setupGuide: false,
    pendingLive: null,
    simSnapshot: null,
    repoGroup: 'mission',
    knownRepos: prev.knownRepos ?? [],
    lastLaunch: prev.lastLaunch ?? null,
    pinnedLaunch: prev.pinnedLaunch ?? null,
    repoPicker: null,
    repoSetup: null,
    liveOutput: null,
    outputCursor: 0,
    outputFollow: true,
    outputExpanded: [],
    openRequest: null,
  };
}

export function createInitialState(now: number): AppState {
  return install(
    { notes: '', commandHistory: [], liveConfigured: null, defaultRepo: null, knownRepos: [], lastLaunch: null, pinnedLaunch: null },
    buildFreeplay(now),
    'FREEPLAY',
    null,
    now,
    'freeplay · Space jumps to the next decision',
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
  const status = drillStatus(state.drillId, state.actionLog, state);
  if (status.complete && !state.drillCelebrated) {
    return { ...state, drillCelebrated: true, drillOverlay: true, completedAt: state.now, statusMessage: 'drill complete' };
  }
  if (!status.complete && state.drillCelebrated) {
    return { ...state, drillCelebrated: false, drillOverlay: false, completedAt: null };
  }
  return state;
}

function clearChord(state: AppState, showcmd = ''): AppState {
  return { ...state, pendingKeys: [], pendingResolvable: false, resolvableLabel: null, whichKey: null, showcmd };
}

function log(edit: Edit, entry: Omit<AppState['actionLog'][number], 'at'>): void {
  edit.set({ actionLog: [...edit.state.actionLog, { ...entry, at: edit.now }] });
}

function queueLive(edit: Edit, planned: { label: string; requests: LiveOp['requests']; refreshAfter: boolean; replaceAgentId?: string } | { error: string }): void {
  if ('error' in planned) {
    edit.set({ mode: 'NORMAL', compose: emptyCompose(), statusMessage: planned.error });
    return;
  }
  if (edit.state.pendingLive) {
    edit.set({ mode: 'NORMAL', compose: emptyCompose(), statusMessage: 'live request already in flight' });
    return;
  }
  edit.set({
    mode: 'NORMAL',
    compose: emptyCompose(),
    pendingLive: {
      id: edit.take(),
      label: planned.label,
      requests: planned.requests,
      refreshAfter: planned.refreshAfter,
      replaceAgentId: planned.replaceAgentId,
    },
    statusMessage: `${planned.label}…`,
  });
}

function catalog(state: AppState): KnownRepo[] {
  return mergeRepos(state.knownRepos, reposFromAgents(state.agents));
}

function launchLive(edit: Edit, line: string, replaceAgentId?: string): void {
  const known = catalog(edit.state);
  const parsed = parseLaunchLine(line, known);
  if (!parsed.prompt) {
    edit.msg('usage: :mission [repo[@branch|#pr]] [+here] [+pr] <prompt>');
    return;
  }
  const focusedAgent = replaceAgentId ? agentById(edit.state, replaceAgentId) : active(edit);
  const place = effectivePlace(edit.state.agents, focusedAgent);
  const resolved = resolveLaunch({
    token: parsed.token,
    explicitNone: parsed.explicitNone,
    here: parsed.here,
    autoPr: parsed.autoPr,
    known,
    focused: place.repoUrl ? place : undefined,
    pinned: edit.state.pinnedLaunch,
    last: edit.state.lastLaunch,
    fallbackRepo: edit.state.defaultRepo,
  });
  if ('error' in resolved) {
    edit.msg(resolved.error);
    return;
  }
  const planned = planCreate({
    prompt: parsed.prompt,
    repoUrl: resolved.target.repoUrl,
    branch: resolved.target.branch,
    prUrl: resolved.target.prUrl,
    workOnCurrentBranch: resolved.target.workOnCurrentBranch,
    autoCreatePR: resolved.target.autoCreatePR,
    replaceAgentId,
  });
  edit.set({ lastLaunch: resolved.target.repoUrl ? resolved.target : edit.state.lastLaunch });
  queueLive(edit, planned);
}

function cycleGroup(edit: Edit): void {
  const order: RepoGroup[] = ['mission', 'repo', 'none'];
  const next = order[(order.indexOf(edit.state.repoGroup) + 1) % order.length] ?? 'mission';
  edit.set({ repoGroup: next });
  edit.msg(`group ${next}`);
}

function filteredRepos(state: AppState, query: string): KnownRepo[] {
  return filterKnownRepos(catalog(state), query);
}

function openRepoPicker(edit: Edit): void {
  const returnMode = edit.state.mode === 'COMMAND' || edit.state.mode === 'COMPOSE' ? edit.state.mode : 'NORMAL';
  edit.set({
    repoPicker: { query: '', index: 0, here: false, autoPr: false, returnMode },
    statusMessage: 'repo · type to filter · Enter selects · + PR · ! current branch',
  });
}

function acceptPicker(edit: Edit): void {
  const picker = edit.state.repoPicker;
  if (!picker) return;
  const options = filteredRepos(edit.state, picker.query);
  const chosen = options[Math.min(picker.index, Math.max(0, options.length - 1))];
  const suffix = picker.query.includes('@') ? picker.query.slice(picker.query.indexOf('@')) : picker.query.includes('#') ? picker.query.slice(picker.query.indexOf('#')) : '';
  let token = '';
  if (chosen) {
    const sameName = options.filter((repo) => repo.name.toLowerCase() === chosen.name.toLowerCase()).length;
    token = `${sameName > 1 ? `${chosen.owner}/${chosen.name}` : chosen.name}${suffix}`;
  } else if (picker.query.trim()) token = picker.query.trim();
  if (!token) {
    edit.msg('no repo selected');
    return;
  }
  const flags = `${picker.here ? ' +here' : ''}${picker.autoPr ? ' +pr' : ''}`;
  if (picker.returnMode === 'COMMAND') {
    const command = edit.state.command;
    const insert = `${token}${flags} `;
    const next = command.length === 0 || command.endsWith(' ') ? `${command}${insert}` : `${command} ${insert}`;
    edit.set({ repoPicker: null, mode: 'COMMAND', command: next, commandCursor: next.length, statusMessage: `target ${token}` });
    return;
  }
  const resolved = resolveLaunch({
    token,
    explicitNone: false,
    here: picker.here,
    autoPr: picker.autoPr,
    known: catalog(edit.state),
    pinned: null,
    last: null,
    fallbackRepo: null,
  });
  if ('error' in resolved) {
    edit.set({ repoPicker: null, mode: picker.returnMode, statusMessage: resolved.error });
    return;
  }
  edit.set({
    repoPicker: null,
    mode: picker.returnMode,
    pinnedLaunch: resolved.target,
    statusMessage: `pinned ${repoLabel(resolved.target)} · next launch uses it`,
  });
}

function handlePickerKey(edit: Edit, key: string): void {
  const picker = edit.state.repoPicker;
  if (!picker) return;
  if (key === '<Esc>') {
    edit.set({ repoPicker: null, mode: picker.returnMode, statusMessage: 'repo picker closed' });
    return;
  }
  if (key === '+') {
    edit.set({ repoPicker: { ...picker, autoPr: !picker.autoPr } });
    return;
  }
  if (key === '!') {
    edit.set({ repoPicker: { ...picker, here: !picker.here } });
    return;
  }
  const options = filteredRepos(edit.state, picker.query);
  if (key === '<C-n>' || key === '<Down>') {
    edit.set({ repoPicker: { ...picker, index: options.length ? (picker.index + 1) % options.length : 0 } });
    return;
  }
  if (key === '<C-p>' || key === '<Up>') {
    edit.set({ repoPicker: { ...picker, index: options.length ? (picker.index - 1 + options.length) % options.length : 0 } });
    return;
  }
  if (key === '<CR>') {
    acceptPicker(edit);
    return;
  }
  if (key === '<BS>') {
    edit.set({ repoPicker: { ...picker, query: picker.query.slice(0, -1), index: 0 } });
    return;
  }
  if (key === '<Space>' || key.length === 1) {
    edit.set({ repoPicker: { ...picker, query: picker.query + (key === '<Space>' ? ' ' : key), index: 0 } });
  }
}

function rememberSim(edit: Edit): void {
  if (edit.state.simSnapshot || edit.state.fleetSource === 'LIVE') return;
  const snap: SimSnapshot = {
    agents: edit.state.agents,
    turns: edit.state.turns,
    pulse: edit.state.pulse,
    scheduled: edit.state.scheduled,
    activeAgentId: edit.state.activeAgentId,
    focusTurnId: edit.state.focusTurnId,
    zoom: edit.state.zoom,
    pace: edit.state.pace,
    practice: edit.state.practice,
    drillId: edit.state.drillId,
    drillCelebrated: edit.state.drillCelebrated,
    drillOverlay: edit.state.drillOverlay,
    registers: edit.state.registers,
  };
  edit.set({ simSnapshot: snap });
}

function enterLive(edit: Edit): void {
  rememberSim(edit);
  const needsKey = edit.state.liveConfigured === false;
  edit.set({
    fleetSource: 'LIVE',
    practice: 'FREEPLAY',
    drillId: null,
    drillOverlay: false,
    drillCelebrated: false,
    setupGuide: needsKey,
  });
  queueLive(edit, {
    label: 'refresh fleet',
    requests: [
      { method: 'GET', path: '/api/live/fleet' },
      { method: 'GET', path: '/api/live/repos' },
    ],
    refreshAfter: false,
  });
  if (needsKey) edit.msg('live mode needs CURSOR_API_KEY — bridge events still sync');
}

function exitLive(edit: Edit): void {
  const snap = edit.state.simSnapshot;
  if (!snap) {
    edit.set({ fleetSource: 'SIM', setupGuide: false, pendingLive: null, statusMessage: 'sim' });
    return;
  }
  edit.set({
    fleetSource: 'SIM',
    setupGuide: false,
    pendingLive: null,
    agents: snap.agents,
    turns: snap.turns,
    pulse: snap.pulse,
    scheduled: snap.scheduled,
    activeAgentId: snap.activeAgentId,
    focusTurnId: snap.focusTurnId,
    zoom: snap.zoom,
    pace: snap.pace,
    practice: snap.practice,
    drillId: snap.drillId,
    drillCelebrated: snap.drillCelebrated,
    drillOverlay: snap.drillOverlay,
    registers: snap.registers,
    statusMessage: 'sim',
  });
}

function pushTurn(edit: Edit, agentId: string, draft: Omit<Turn, 'id' | 'agentId' | 'at'>): string {
  const id = edit.take();
  edit.set({ turns: [...edit.state.turns, { ...draft, id, agentId, at: edit.now }] });
  return id;
}

function pushPulse(edit: Edit, agentId: string, kind: AppState['pulse'][number]['kind'], text: string): void {
  const id = edit.take();
  const pulse = [...edit.state.pulse, { id, at: edit.now, agentId, kind, text }];
  edit.set({ pulse, pulseIndex: pulse.length - 1 });
}

function patchAgent(edit: Edit, id: string, patch: Partial<AgentNode>): void {
  edit.set({
    agents: edit.state.agents.map((agent) => (agent.id === id ? { ...agent, ...patch } : agent)),
  });
}

function reveal(edit: Edit, id: string): void {
  const ids = new Set(ancestorsOf(edit.state, id).map((agent) => agent.id));
  if (ids.size === 0) return;
  edit.set({
    agents: edit.state.agents.map((agent) => (ids.has(agent.id) ? { ...agent, folded: false } : agent)),
  });
}

function focusTurnFor(state: AppState, agentId: string): string | null {
  const turns = state.turns.filter((turn) => turn.agentId === agentId);
  const decision = turns.find((turn) => turn.decision && !turn.decision.resolved);
  if (decision) return decision.id;
  const visible = turns.filter((turn) => turn.level <= state.zoom);
  return visible[visible.length - 1]?.id ?? turns[turns.length - 1]?.id ?? null;
}

function focusAgent(edit: Edit, id: string): void {
  reveal(edit, id);
  edit.set({
    activeAgentId: id,
    focusTurnId: focusTurnFor(edit.state, id),
    mode: edit.state.mode === 'SELECT' ? 'NORMAL' : edit.state.mode,
    selectAnchorId: null,
    selectHeadId: null,
  });
}

function active(edit: Edit): AgentNode | undefined {
  return agentById(edit.state, edit.state.activeAgentId);
}

function focused(edit: Edit): Turn | undefined {
  return edit.state.turns.find((turn) => turn.id === edit.state.focusTurnId);
}

function snapshot(agent: AgentNode): UndoEntry['agentSnapshots'][number] {
  return {
    id: agent.id,
    phase: agent.phase,
    progress: agent.progress,
    intent: agent.intent,
    autonomy: agent.autonomy,
    priority: agent.priority,
    paused: agent.paused,
    archived: agent.archived,
    folded: agent.folded,
    ownConstraints: [...agent.ownConstraints],
    attentionSince: agent.attentionSince,
    epoch: agent.epoch,
  };
}

function blankUndo(edit: Edit, agents: AgentNode[], label: string): UndoEntry {
  return {
    label,
    addedTurnIds: [],
    addedScheduleIds: [],
    addedAgentIds: [],
    prevUnfiredIds: edit.state.scheduled.filter((event) => !event.fired).map((event) => event.id),
    logLength: edit.state.actionLog.length,
    latencyLength: edit.state.decisionLatencies.length,
    prevActiveAgentId: edit.state.activeAgentId,
    prevFocusTurnId: edit.state.focusTurnId,
    agentSnapshots: agents.map(snapshot),
  };
}

function pushUndo(edit: Edit, entry: UndoEntry): void {
  edit.set({ undoStack: [...edit.state.undoStack, entry].slice(-40) });
}

function livePane(state: AppState): boolean {
  return state.fleetSource === 'LIVE' && state.liveOutput?.agentId === state.activeAgentId;
}

function paneBlocks(state: AppState): OutputBlock[] {
  if (livePane(state) && state.liveOutput) return flattenOutput(state.liveOutput, state.zoom);
  return blocksFromTurns(visibleTurns(state), agentById(state, state.activeAgentId));
}

function paneCursor(state: AppState, blocks: OutputBlock[]): number {
  if (livePane(state)) return Math.max(0, Math.min(Math.max(blocks.length - 1, 0), state.outputCursor));
  const index = blocks.findIndex((block) => block.turnId && block.turnId === state.focusTurnId);
  return index < 0 ? 0 : index;
}

function moveStream(edit: Edit, delta: number): void {
  if (livePane(edit.state)) {
    const blocks = paneBlocks(edit.state);
    if (blocks.length === 0) return;
    const cursor = Math.max(0, Math.min(blocks.length - 1, paneCursor(edit.state, blocks) + delta));
    edit.set({ outputCursor: cursor, outputFollow: cursor >= blocks.length - 1, focusTurnId: blocks[cursor]?.turnId ?? edit.state.focusTurnId });
    return;
  }
  const turns = visibleTurns(edit.state);
  if (turns.length === 0) return;
  let index = turns.findIndex((turn) => turn.id === edit.state.focusTurnId);
  if (index < 0) index = delta < 0 ? turns.length - 1 : 0;
  else index = Math.min(turns.length - 1, Math.max(0, index + delta));
  const next = turns[index];
  if (next) edit.set({ focusTurnId: next.id });
}

function jumpRun(edit: Edit, dir: 1 | -1): void {
  const blocks = paneBlocks(edit.state);
  if (!livePane(edit.state) || blocks.length === 0) {
    edit.msg('no other run');
    return;
  }
  const ids: string[] = [];
  for (const block of blocks) if (!ids.includes(block.runId)) ids.push(block.runId);
  const cursor = paneCursor(edit.state, blocks);
  const current = blocks[cursor]?.runId;
  const index = Math.max(0, ids.indexOf(current ?? ''));
  const nextId = ids[index + dir];
  if (!nextId) {
    edit.msg(dir > 0 ? 'newest run' : 'oldest run');
    return;
  }
  const blockIndex = blocks.findIndex((block) => block.runId === nextId);
  edit.set({ outputCursor: Math.max(0, blockIndex), outputFollow: false });
  edit.msg(`run ${nextId}`);
}

function toggleFocusedTool(edit: Edit): boolean {
  const blocks = paneBlocks(edit.state);
  const block = blocks[paneCursor(edit.state, blocks)];
  if (block?.kind !== 'tool' || !block.tool) return false;
  const id = block.tool.callId;
  const open = edit.state.outputExpanded.includes(id);
  edit.set({ outputExpanded: open ? edit.state.outputExpanded.filter((item) => item !== id) : [...edit.state.outputExpanded, id] });
  edit.msg(open ? 'tool folded' : block.tool.summary);
  return true;
}

function announceResult(state: AppState, now: number): AppState {
  const output = state.liveOutput;
  const newest = output?.runs[0];
  const text = newest?.result?.text?.trim();
  if (!output || !newest || !text || output.announcedRunId === newest.id) return state;
  const line = firstLine(text);
  const branch = newest.result?.branches[0];
  const pr = newest.result?.branches.find((item) => item.prUrl)?.prUrl;
  const agents = state.agents.map((agent) => {
    if (agent.id !== output.agentId && agent.externalId !== output.agentId) return agent;
    const repoUrl = agent.repoUrl || (branch?.repoUrl ? (branch.repoUrl.startsWith('http') ? branch.repoUrl : `https://${branch.repoUrl}`) : undefined);
    return { ...agent, resultLine: line, branch: branch?.branch ?? agent.branch, prUrl: pr ?? agent.prUrl, repoUrl };
  });
  const pulse = [...state.pulse, { id: `pulse-result-${newest.id}`, at: now, agentId: output.agentId, kind: 'complete' as const, text: `✓ ${line}` }];
  return { ...state, agents, pulse, pulseIndex: pulse.length - 1, liveOutput: { ...output, announcedRunId: newest.id } };
}

function moveTree(edit: Edit, dir: 1 | -1): void {
  const rows = treeRows(edit.state);
  if (rows.length === 0) return;
  const index = rows.findIndex((row) => row.agent.id === edit.state.activeAgentId);
  const next = rows[(index < 0 ? 0 : index + dir + rows.length) % rows.length];
  if (!next || next.agent.id === edit.state.activeAgentId) {
    edit.msg('no other agent');
    return;
  }
  focusAgent(edit, next.agent.id);
  edit.msg(next.agent.name);
}

function jumpAttention(edit: Edit, dir: 1 | -1): void {
  const order = treeRows(edit.state, true);
  if (!order.some((row) => needsDecision(edit.state, row.agent))) {
    edit.msg('no decision waiting');
    return;
  }
  const start = order.findIndex((row) => row.agent.id === edit.state.activeAgentId);
  const begin = start < 0 ? 0 : start;
  for (let step = 1; step <= order.length; step += 1) {
    const row = order[(begin + dir * step + order.length * 4) % order.length];
    if (row && row.agent.id !== edit.state.activeAgentId && needsDecision(edit.state, row.agent)) {
      focusAgent(edit, row.agent.id);
      log(edit, { type: 'attention-jump', agentId: row.agent.id });
      edit.msg(`→ ${row.agent.name}`);
      return;
    }
  }
  edit.msg('no other decision');
}

function gotoMission(edit: Edit, slot: number | undefined): void {
  if (slot == null) return;
  const agent = edit.state.agents.find((item) => item.slot === slot && !item.archived);
  if (!agent) {
    edit.msg(edit.state.agents.some((item) => item.slot === slot) ? `mission ${slot} is archived` : `no mission ${slot}`);
    return;
  }
  focusAgent(edit, agent.id);
  edit.msg(`${agent.slot} ${agent.name}`);
}

function openDecision(turn: Turn | undefined): Turn | undefined {
  if (!turn?.decision || turn.decision.resolved) return undefined;
  return turn;
}

function recommendedOption(turn: Turn): DecisionOption | undefined {
  return turn.decision?.options.find((option) => option.recommended) ?? turn.decision?.options[0];
}

function resolveDecision(edit: Edit, turn: Turn, choice: { key: string; title: string; custom?: boolean }, asRepeat = false): void {
  const agent = agentById(edit.state, turn.agentId);
  if (!agent || !turn.decision || turn.decision.resolved) return;
  if (edit.state.fleetSource === 'LIVE') {
    queueLive(edit, planDecision(agent, choice.key, choice.title));
    return;
  }
  const undo = blankUndo(edit, [agent], `decide ${agent.name}`);
  undo.decisionTurnId = turn.id;
  edit.set({
    turns: edit.state.turns.map((item) =>
      item.id === turn.id && item.decision
        ? { ...item, decision: { ...item.decision, resolved: { key: choice.key, title: choice.title, custom: choice.custom } } }
        : item,
    ),
  });
  const phase: Phase = agent.phase === 'DECISION' || agent.phase === 'BLOCKED' ? 'EXECUTING' : agent.phase;
  const latency = agent.attentionSince != null ? edit.now - agent.attentionSince : null;
  patchAgent(edit, agent.id, {
    phase,
    intent: `pursuing · ${choice.title}`.slice(0, 72),
    progress: Math.min(96, agent.progress + 6),
    attentionSince: null,
    epoch: agent.epoch + 1,
  });
  if (latency != null) edit.set({ decisionLatencies: [...edit.state.decisionLatencies, latency] });
  const userId = pushTurn(edit, agent.id, {
    level: 1,
    kind: 'directive',
    tag: choice.custom ? 'DIRECTION' : 'DIRECT',
    title: choice.custom ? 'DIRECTION' : `OPTION ${choice.key}`,
    body: choice.title,
    from: 'user',
  });
  const reply = decisionReply(agent, choice.title, Boolean(choice.custom));
  const replyId = pushTurn(edit, agent.id, reply);
  undo.addedTurnIds = [userId, replyId];
  pushUndo(edit, undo);
  log(edit, {
    type: 'decide',
    agentId: agent.id,
    option: choice.key,
    text: choice.title,
    custom: Boolean(choice.custom),
    recommended: !choice.custom && recommendedOption(turn)?.key === choice.key,
    liveIncoming: turn.liveIncoming,
  });
  if (asRepeat) log(edit, { type: 'repeat', of: 'pick', agentId: agent.id, option: choice.key });
  edit.set({ lastRepeatable: { type: 'pick', key: choice.key }, focusTurnId: replyId });
  pushPulse(edit, agent.id, 'decision', `${agent.name} locked “${choice.title}”`);
  edit.msg(`${agent.name} · ${choice.title}`);
}

function pickRecommended(edit: Edit, asRepeat = false): void {
  const turn = openDecision(focused(edit));
  if (!turn) {
    edit.msg('no open decision on this card');
    return;
  }
  const option = recommendedOption(turn);
  if (!option) return;
  resolveDecision(edit, turn, option, asRepeat);
}

function pickKey(edit: Edit, key: string): boolean {
  const turn = openDecision(focused(edit));
  const option = turn?.decision?.options.find((item) => item.key === key);
  if (!turn || !option) return false;
  resolveDecision(edit, turn, option);
  return true;
}

function openCompose(edit: Edit, patch: Partial<ComposeState> & Pick<ComposeState, 'tag'>): void {
  const text = patch.text ?? '';
  edit.set({
    mode: 'COMPOSE',
    compose: { ...emptyCompose(), ...patch, text, cursor: patch.cursor ?? text.length },
  });
}

function sendDirective(
  edit: Edit,
  tag: DirectiveTag,
  text: string,
  quote: string | null,
  extras: { jump?: boolean; asRepeat?: boolean; sourceAgentId?: string; decisionTurnId?: string | null } = {},
): void {
  const agent = active(edit);
  if (!agent) return;
  if (edit.state.fleetSource === 'LIVE') {
    const directive = [text.trim(), quote?.trim()].filter(Boolean).join('\n\n');
    if (tag === 'DIRECTION') queueLive(edit, planDecision(agent, 'custom', text.trim() || 'custom direction'));
    else if (isPlaceholder(agent)) launchLive(edit, directive, agent.id);
    else queueLive(edit, planSend(agent, tag === 'STEER' ? 'steer' : 'direct', directive));
    return;
  }
  const payload = [text.trim(), quote?.trim()].filter((part) => part && part.length > 0).join('\n\n');
  if (tag === 'CONSTRAINT') {
    const line = text.trim();
    if (!line) {
      edit.msg('empty guardrail');
      return;
    }
    if (!agent.ownConstraints.includes(line)) patchAgent(edit, agent.id, { ownConstraints: [...agent.ownConstraints, line] });
  }
  if (extras.decisionTurnId) {
    const turn = edit.state.turns.find((item) => item.id === extras.decisionTurnId);
    if (turn?.decision && !turn.decision.resolved) {
      resolveDecision(edit, turn, { key: 'custom', title: text.trim(), custom: true });
      edit.set({ mode: 'NORMAL', compose: emptyCompose(), lastRepeatable: { type: 'directive', tag, text: text.trim() } });
      if (extras.jump) jumpAttention(edit, 1);
      return;
    }
  }
  pushTurn(edit, agent.id, { level: 1, kind: 'directive', tag, title: tag, body: payload, from: 'user' });
  const reply = directiveReply(agent, tag, payload);
  const replyId = pushTurn(edit, agent.id, reply.turns[0] ?? { level: 1, kind: 'signal', title: 'ack', body: payload, from: 'agent' });
  patchAgent(edit, agent.id, {
    phase: reply.phase ?? agent.phase,
    intent: reply.intent,
    progress: reply.progress ?? agent.progress,
    epoch: agent.epoch + 1,
  });
  const type =
    tag === 'STEER'
      ? 'steer'
      : tag === 'CONSTRAINT'
        ? 'constraint'
        : tag === 'CRITIQUE'
          ? 'critique'
          : tag === 'PIPE'
            ? 'pipe'
            : tag === 'BROADCAST'
              ? 'broadcast'
              : 'prompt';
  log(edit, {
    type,
    agentId: agent.id,
    targetAgentId: tag === 'PIPE' ? agent.id : undefined,
    sourceAgentId: extras.sourceAgentId,
    text: text.trim(),
  });
  if (extras.asRepeat) log(edit, { type: 'repeat', of: tag === 'PIPE' ? 'pipe' : 'directive', agentId: agent.id });
  const repeatable =
    tag === 'STEER'
      ? { type: 'steer' as const, text: text.trim() }
      : tag === 'CONSTRAINT'
        ? { type: 'constraint' as const, text: text.trim() }
        : tag === 'PIPE'
          ? { type: 'pipe' as const }
          : { type: 'directive' as const, tag, text: text.trim() };
  edit.set({ mode: 'NORMAL', compose: emptyCompose(), lastRepeatable: repeatable, focusTurnId: replyId });
  if (tag === 'STEER') pushPulse(edit, agent.id, 'steer', `${agent.name} steered: ${text.trim()}`);
  if (tag === 'CONSTRAINT') {
    const count = subtreeIds(edit.state, agent.id).length - 1;
    pushPulse(edit, agent.id, 'constraint', `${agent.name} guardrail propagated to ${count} sub-agent${count === 1 ? '' : 's'}`);
  }
  edit.msg(`sent [${tag}] → ${agent.name}`);
  if (extras.jump) jumpAttention(edit, 1);
}

function broadcast(edit: Edit, text: string, target: 'all' | 'subtree'): void {
  const trimmed = text.trim();
  if (edit.state.fleetSource === 'LIVE') {
    const root = target === 'all' ? null : missionRoot(edit.state, edit.state.activeAgentId);
    const ids = target === 'all'
      ? edit.state.agents.filter((agent) => !agent.parentId && !agent.archived).map((agent) => agent.id)
      : root
        ? subtreeIds(edit.state, root.id)
        : [];
    const nodes = ids.map((id) => agentById(edit.state, id)).filter((agent): agent is NonNullable<typeof agent> => Boolean(agent));
    queueLive(edit, planBroadcast(nodes, trimmed));
    return;
  }
  if (!trimmed) {
    edit.msg('empty broadcast');
    return;
  }
  const root = target === 'all' ? null : missionRoot(edit.state, edit.state.activeAgentId);
  const ids =
    target === 'all'
      ? edit.state.agents.filter((agent) => !agent.parentId && !agent.archived).map((agent) => agent.id)
      : root
        ? subtreeIds(edit.state, root.id)
        : [];
  if (ids.length === 0) {
    edit.msg('nobody to broadcast to');
    return;
  }
  for (const id of ids) {
    const agent = agentById(edit.state, id);
    if (!agent) continue;
    pushTurn(edit, id, { level: 1, kind: 'directive', tag: 'BROADCAST', title: 'BROADCAST', body: trimmed, from: 'user' });
    const reply = directiveReply(agent, 'BROADCAST', trimmed);
    pushTurn(edit, id, reply.turns[0] ?? { level: 1, kind: 'signal', title: 'ack', body: trimmed, from: 'agent' });
    patchAgent(edit, id, { intent: reply.intent });
  }
  log(edit, { type: 'broadcast', broadcastTarget: target, text: trimmed, agentId: root?.id });
  pushPulse(edit, root?.id ?? ids[0] ?? '', 'broadcast', `broadcast to ${ids.length} agent${ids.length === 1 ? '' : 's'}`);
  edit.msg(`broadcast → ${ids.length}`);
}

function sendCompose(edit: Edit): void {
  const compose = edit.state.compose;
  const text = compose.text.trim();
  if (compose.broadcastTarget) {
    broadcast(edit, compose.text, compose.broadcastTarget);
    edit.set({ mode: 'NORMAL', compose: emptyCompose() });
    return;
  }
  const needs = compose.tag === 'STEER' || compose.tag === 'DIRECT' || compose.tag === 'DIRECTION' || compose.tag === 'CONSTRAINT' || compose.tag === 'PIPE';
  if (needs && !text) {
    edit.msg('empty message');
    return;
  }
  if (!text && !compose.quote) {
    edit.msg('empty message');
    return;
  }
  sendDirective(edit, compose.tag, compose.text, compose.quote, {
    jump: compose.jumpNextOnSend,
    decisionTurnId: compose.tag === 'DIRECTION' ? compose.pendingDecisionTurnId : null,
    sourceAgentId: compose.tag === 'PIPE' ? edit.state.registers[0]?.agentId : undefined,
  });
}

function cycleAutonomy(edit: Edit): void {
  const agent = active(edit);
  if (!agent) return;
  const value = nextAutonomy(agent.autonomy);
  const affected = [agent, ...(!agent.parentId ? edit.state.agents.filter((item) => ancestorsOf(edit.state, item.id).some((parent) => parent.id === agent.id) && item.autonomy === agent.autonomy) : [])];
  const undo = blankUndo(edit, affected, `autonomy ${agent.name}`);
  for (const item of affected) patchAgent(edit, item.id, { autonomy: value });
  pushUndo(edit, undo);
  log(edit, { type: 'autonomy', agentId: agent.id, autonomy: value });
  edit.set({ lastRepeatable: { type: 'autonomy' } });
  edit.msg(`${agent.name} · ${value}`);
}

function togglePause(edit: Edit, id: string, asRepeat = false): void {
  const agent = agentById(edit.state, id);
  if (!agent) return;
  if (edit.state.fleetSource === 'LIVE') {
    queueLive(edit, planCancel(agent));
    return;
  }
  const paused = !agent.paused;
  const undo = blankUndo(edit, [agent], `${paused ? 'pause' : 'resume'} ${agent.name}`);
  patchAgent(edit, id, { paused, attentionSince: paused ? null : agent.attentionSince });
  pushUndo(edit, undo);
  log(edit, { type: 'pause', agentId: id, paused });
  if (asRepeat) log(edit, { type: 'repeat', of: 'pause', agentId: id });
  edit.set({ lastRepeatable: { type: 'pause' } });
  edit.msg(`${paused ? 'paused' : 'resumed'} ${agent.name}`);
}

function pauseSubtree(edit: Edit): void {
  const agent = active(edit);
  if (!agent) return;
  const ids = subtreeIds(edit.state, agent.id);
  const nodes = ids.map((id) => agentById(edit.state, id)).filter((item): item is AgentNode => Boolean(item));
  const pausing = nodes.some((item) => !item.paused);
  const undo = blankUndo(edit, nodes, `${pausing ? 'pause' : 'resume'} subtree`);
  for (const item of nodes) patchAgent(edit, item.id, { paused: pausing });
  pushUndo(edit, undo);
  log(edit, { type: 'pause', agentId: agent.id, paused: pausing, subtree: true });
  edit.msg(`${pausing ? 'paused' : 'resumed'} ${nodes.length} in ${agent.name}`);
}

function cyclePriority(edit: Edit): void {
  const agent = active(edit);
  if (!agent) return;
  const value = nextPriority(agent.priority);
  const undo = blankUndo(edit, [agent], `priority ${agent.name}`);
  patchAgent(edit, agent.id, { priority: value });
  pushUndo(edit, undo);
  log(edit, { type: 'priority', agentId: agent.id, priority: value });
  edit.msg(`${agent.name} · ${value}`);
}

function setFold(edit: Edit, folded: boolean): void {
  const agent = active(edit);
  if (!agent) return;
  if (childrenOf(edit.state, agent.id).length === 0 && folded) {
    edit.msg('no sub-agents');
    return;
  }
  patchAgent(edit, agent.id, { folded });
  log(edit, { type: 'fold', agentId: agent.id, folded });
  edit.msg(folded ? `folded ${agent.name}` : `expanded ${agent.name}`);
}

function setZoom(edit: Edit, level: Zoom): void {
  const agent = active(edit);
  edit.set({ zoom: level, focusTurnId: agent ? focusTurnFor({ ...edit.state, zoom: level }, agent.id) : edit.state.focusTurnId });
  log(edit, { type: 'zoom', level, agentId: agent?.id });
  edit.msg(level === 1 ? 'signal' : level === 2 ? 'reasoning' : 'trace');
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
  const label = turns.length === 1 ? first.title : `${turns.length} signals`;
  const body = turns
    .map((turn) => {
      const owner = agentById(edit.state, turn.agentId);
      return `${owner?.name ?? turn.agentId} · ${turn.title}\n${turn.body}`;
    })
    .join('\n\n');
  const id = edit.take();
  edit.set({
    registers: [{ id, agentId: agent.id, agentName: agent.name, label, body, at: edit.now }, ...edit.state.registers].slice(0, 12),
    drawerOpen: true,
    drawerTab: 'registers',
  });
  log(edit, { type: 'yank', agentId: agent.id });
  edit.msg(`yanked ${label}`);
}

function pipeSend(edit: Edit, asRepeat = false): void {
  const reg = edit.state.registers[0];
  const agent = active(edit);
  if (!reg) {
    edit.msg('register empty');
    return;
  }
  if (!agent) return;
  sendDirective(edit, 'PIPE', reg.body, null, { sourceAgentId: reg.agentId, asRepeat });
  edit.set({ lastRepeatable: { type: 'pipe' } });
  edit.msg(`piped ${reg.label} → ${agent.name}`);
}

function forkChild(edit: Edit, turns: Turn[]): void {
  const parent = active(edit);
  if (!parent) return;
  const born = edit.state.nextBorn;
  edit.set({ nextBorn: born + 1 });
  let name = `${parent.name}-delegate`;
  let n = 2;
  while (edit.state.agents.some((agent) => agent.id === name || agent.name === name)) {
    name = `${parent.name}-delegate-${n}`;
    n += 1;
  }
  const id = name;
  const quote = turns.map((turn) => quoteTurn(agentById(edit.state, turn.agentId)?.name ?? parent.name, turn).body).join('\n');
  const child: AgentNode = {
    id,
    slot: null,
    parentId: parent.id,
    name,
    goal: turns[0]?.title ?? `Delegated from ${parent.name}`,
    phase: 'PLANNING',
    progress: 5,
    intent: 'seeded from the focused signal',
    autonomy: parent.autonomy,
    priority: parent.priority,
    paused: false,
    archived: false,
    folded: false,
    ownConstraints: [],
    attentionSince: null,
    epoch: 0,
    born,
  };
  edit.set({ agents: [...edit.state.agents.map((agent) => (agent.id === parent.id ? { ...agent, folded: false, phase: agent.phase === 'PLANNING' ? 'DELEGATING' : agent.phase } : agent)), child] });
  pushTurn(edit, id, { level: 1, kind: 'system', title: 'seed', body: `Delegated by ${parent.name}.\n${quote || parent.goal}`, from: 'system' });
  pushTurn(edit, id, { level: 1, kind: 'signal', title: 'sub-agent online', body: `I own “${child.goal}” under ${parent.name}. I will escalate only at a real decision.`, from: 'agent' });
  focusAgent(edit, id);
  log(edit, { type: 'fork', agentId: id, sourceAgentId: parent.id });
  pushPulse(edit, id, 'spawn', `${parent.name} delegated ${name}`);
  edit.msg(`delegated ${name}`);
}

function spawnMission(edit: Edit, raw: string): void {
  const name = raw.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').slice(0, 28);
  if (!name) {
    edit.msg('usage: :mission <name>');
    return;
  }
  let unique = name;
  let n = 2;
  while (edit.state.agents.some((agent) => agent.id === unique || agent.name === unique)) {
    unique = `${name}-${n}`;
    n += 1;
  }
  const slot = edit.state.agents.reduce((max, agent) => Math.max(max, agent.slot ?? 0), 0) + 1;
  const child: AgentNode = {
    id: unique,
    slot,
    parentId: null,
    name: unique,
    goal: raw.trim(),
    phase: 'PLANNING',
    progress: 0,
    intent: 'awaiting direction',
    autonomy: 'COLLABORATIVE',
    priority: 'NORMAL',
    paused: false,
    archived: false,
    folded: false,
    ownConstraints: [],
    attentionSince: null,
    epoch: 0,
    born: edit.state.nextBorn,
  };
  edit.set({ nextBorn: edit.state.nextBorn + 1, agents: [...edit.state.agents, child] });
  pushTurn(edit, unique, { level: 1, kind: 'system', title: 'mission opened', body: `${unique} is a top-level mission. Direct it with i.`, from: 'system' });
  focusAgent(edit, unique);
  log(edit, { type: 'mission', agentId: unique });
  edit.msg(`mission ${slot} ${unique}`);
}

function archiveAgent(edit: Edit): void {
  const agent = active(edit);
  if (!agent) return;
  if (edit.state.fleetSource === 'LIVE') {
    queueLive(edit, planArchive(agent));
    return;
  }
  const ids = subtreeIds(edit.state, agent.id);
  const nodes = ids.map((id) => agentById(edit.state, id)).filter((item): item is AgentNode => Boolean(item));
  const undo = blankUndo(edit, nodes, `archive ${agent.name}`);
  edit.set({
    agents: edit.state.agents.map((item) => (ids.includes(item.id) ? { ...item, archived: true, paused: true } : item)),
  });
  const next = treeRows(edit.state)[0];
  if (next) focusAgent(edit, next.agent.id);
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
  let turns = edit.state.turns.filter((turn) => !entry.addedTurnIds.includes(turn.id));
  if (entry.decisionTurnId) {
    turns = turns.map((turn) =>
      turn.id === entry.decisionTurnId && turn.decision ? { ...turn, decision: { ...turn.decision, resolved: undefined } } : turn,
    );
  }
  const snapshots = new Map(entry.agentSnapshots.map((item) => [item.id, item]));
  const agents = edit.state.agents
    .filter((agent) => !entry.addedAgentIds.includes(agent.id))
    .map((agent) => {
      const prev = snapshots.get(agent.id);
      return prev ? { ...agent, ...prev, ownConstraints: [...prev.ownConstraints] } : agent;
    });
  edit.set({
    undoStack: edit.state.undoStack.slice(0, -1),
    turns,
    agents,
    scheduled: edit.state.scheduled
      .filter((event) => !entry.addedScheduleIds.includes(event.id))
      .map((event) => (entry.prevUnfiredIds.includes(event.id) ? { ...event, fired: false } : event)),
    actionLog: edit.state.actionLog.slice(0, entry.logLength),
    decisionLatencies: edit.state.decisionLatencies.slice(0, entry.latencyLength),
    activeAgentId: entry.prevActiveAgentId,
    focusTurnId: entry.prevFocusTurnId,
    statusMessage: `undo ${entry.label}`,
  });
}

function repeat(edit: Edit): void {
  const last = edit.state.lastRepeatable;
  if (!last) {
    edit.msg('nothing to repeat');
    return;
  }
  if (last.type === 'pick') {
    const turn = openDecision(focused(edit));
    const option = turn?.decision?.options.find((item) => item.key === last.key) ?? (turn ? recommendedOption(turn) : undefined);
    if (!turn || !option) {
      edit.msg('nothing to decide here');
      return;
    }
    resolveDecision(edit, turn, option, true);
    return;
  }
  if (last.type === 'steer') {
    sendDirective(edit, 'STEER', last.text, null, { asRepeat: true });
    return;
  }
  if (last.type === 'constraint') {
    sendDirective(edit, 'CONSTRAINT', last.text, null, { asRepeat: true });
    return;
  }
  if (last.type === 'pipe') {
    pipeSend(edit, true);
    return;
  }
  if (last.type === 'autonomy') {
    cycleAutonomy(edit);
    return;
  }
  if (last.type === 'pause') {
    const agent = active(edit);
    if (agent) togglePause(edit, agent.id, true);
    return;
  }
  sendDirective(edit, last.tag, last.text, null, { asRepeat: true });
}

function selectedTurns(edit: Edit): Turn[] {
  const ids = selectionIds(edit.state);
  const wanted = ids.length > 0 ? ids : edit.state.focusTurnId ? [edit.state.focusTurnId] : [];
  return wanted.map((id) => edit.state.turns.find((turn) => turn.id === id)).filter((turn): turn is Turn => Boolean(turn));
}

function jumpPulse(edit: Edit, dir: 1 | -1): void {
  if (edit.state.pulse.length === 0) {
    edit.msg('pulse is empty');
    return;
  }
  const index = Math.min(edit.state.pulse.length - 1, Math.max(0, edit.state.pulseIndex + dir));
  const event = edit.state.pulse[index];
  if (!event) return;
  edit.set({ pulseIndex: index, drawerOpen: true, drawerTab: 'pulse' });
  if (agentById(edit.state, event.agentId) && !agentById(edit.state, event.agentId)?.archived) focusAgent(edit, event.agentId);
  edit.msg(event.text);
}

function copySummary(edit: Edit): void {
  const text = sessionSummary(edit.state);
  edit.set({
    notes: edit.state.notes.trim() ? `${edit.state.notes.trim()}\n---\n${text}` : text,
    copyRequest: text,
    drawerOpen: true,
    drawerTab: 'telemetry',
  });
  edit.msg('summary copied');
}

function cycleDrawer(edit: Edit): void {
  const order: AppState['drawerTab'][] = ['pulse', 'registers', 'telemetry'];
  if (!edit.state.drawerOpen) {
    edit.set({ drawerOpen: true, drawerTab: 'pulse' });
    edit.msg('fleet pulse');
    return;
  }
  const index = order.indexOf(edit.state.drawerTab);
  if (index === order.length - 1) {
    edit.set({ drawerOpen: false });
    edit.msg('drawer closed');
    return;
  }
  const tab = order[index + 1] ?? 'pulse';
  edit.set({ drawerTab: tab });
  edit.msg(tab === 'pulse' ? 'fleet pulse' : tab);
}

function runCommand(edit: Edit, raw: string): void {
  const trimmed = raw.trim();
  edit.set({
    commandHistory: trimmed ? [...edit.state.commandHistory, trimmed].slice(-50) : edit.state.commandHistory,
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
    case 'mission':
      if (edit.state.fleetSource === 'LIVE') launchLive(edit, parsed.name);
      else spawnMission(edit, parsed.name);
      return;
    case 'spawn':
      if (edit.state.fleetSource === 'LIVE') launchLive(edit, parsed.prompt);
      else spawnMission(edit, parsed.prompt);
      return;
    case 'repos':
      if (edit.state.fleetSource !== 'LIVE') edit.msg('repos is a live-mode command · :mode live');
      else
        queueLive(edit, {
          label: parsed.refresh ? 'refresh repos' : 'repos',
          requests: [{ method: parsed.refresh ? 'POST' : 'GET', path: parsed.refresh ? '/api/live/repos/refresh' : '/api/live/repos' }],
          refreshAfter: false,
        });
      return;
    case 'repo-new':
      if (edit.state.fleetSource !== 'LIVE') edit.msg('repo new is a live-mode command · :mode live');
      else
        queueLive(edit, {
          label: `create ${parsed.name}`,
          requests: [{ method: 'POST', path: '/api/github/repos', body: { name: parsed.name, private: parsed.isPrivate, launch: parsed.launch } }],
          refreshAfter: false,
        });
      return;
    case 'group':
      if (parsed.group) {
        edit.set({ repoGroup: parsed.group });
        edit.msg(`group ${parsed.group}`);
      } else cycleGroup(edit);
      return;
    case 'mode':
      if (parsed.source === 'live') enterLive(edit);
      else exitLive(edit);
      return;
    case 'refresh':
      if (edit.state.fleetSource !== 'LIVE') edit.msg('refresh is a live-mode command · :mode live');
      else if (!edit.state.pendingLive) queueLive(edit, { label: 'refresh fleet', requests: [{ method: 'GET', path: '/api/live/fleet' }], refreshAfter: false });
      return;
    case 'broadcast':
      broadcast(edit, parsed.text, 'all');
      return;
    case 'pause': {
      const agent = active(edit);
      if (agent) togglePause(edit, agent.id);
      return;
    }
    case 'pace':
      edit.set({ pace: parsed.pace });
      edit.msg(`pace ${parsed.pace === 'PAUSED' ? 'pause' : parsed.pace.toLowerCase()}`);
      return;
    case 'zoom':
      setZoom(edit, parsed.level);
      return;
    case 'drill':
      if (edit.state.fleetSource === 'LIVE') exitLive(edit);
      if (parsed.id == null) {
        edit.set({ drillPickerOpen: true });
        edit.msg('drill 1-5');
        return;
      }
      startDrill(edit, parsed.id);
      return;
    case 'freeplay':
      if (edit.state.fleetSource === 'LIVE') exitLive(edit);
      edit.state = install(edit.state, buildFreeplay(edit.now), 'FREEPLAY', null, edit.now, 'freeplay');
      return;
    case 'reset':
      if (edit.state.fleetSource === 'LIVE') exitLive(edit);
      if (edit.state.practice === 'DRILL' && edit.state.drillId) startDrill(edit, edit.state.drillId);
      else edit.state = install(edit.state, buildFreeplay(edit.now), 'FREEPLAY', null, edit.now, 'reset');
      return;
    case 'help':
      edit.set({ cheatsheetOpen: true });
      return;
    case 'notes':
      edit.set({ drawerOpen: true, drawerTab: 'telemetry', notesArmed: true });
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

function openFocused(edit: Edit): void {
  const blocks = paneBlocks(edit.state);
  const block = blocks[paneCursor(edit.state, blocks)];
  const agent = active(edit);
  if (block?.kind === 'artifact' && block.artifactPath && agent?.externalId) {
    edit.set({ openRequest: `/api/live/agents/${encodeURIComponent(agent.externalId)}/artifacts/file?path=${encodeURIComponent(block.artifactPath)}` });
    edit.msg(block.artifactPath);
    return;
  }
  const result = block?.result ?? [...blocks].reverse().find((item) => item.result)?.result;
  const pr = result?.branches.find((item) => item.prUrl)?.prUrl;
  const branch = result?.branches[0];
  const href = pr || (branch ? branchHref(branch.repoUrl, branch.branch) : '') || agent?.prUrl || (agent?.repoUrl && agent.branch ? branchHref(agent.repoUrl, agent.branch) : '');
  if (!href) {
    edit.msg('nothing to open');
    return;
  }
  edit.set({ openRequest: href });
  edit.msg('opened');
}

function openDashboard(edit: Edit): void {
  const agent = active(edit);
  const href = agent?.dashboardUrl || (agent?.externalId ? `https://cursor.com/agents/${agent.externalId}` : '');
  if (!href) {
    edit.msg('no dashboard link');
    return;
  }
  edit.set({ openRequest: href });
  edit.msg('cursor.com');
}

function yankBranch(edit: Edit): void {
  const blocks = paneBlocks(edit.state);
  const block = blocks[paneCursor(edit.state, blocks)];
  const result = block?.result ?? [...blocks].reverse().find((item) => item.result)?.result;
  const branch = result?.branches.find((item) => item.branch)?.branch || active(edit)?.branch;
  if (!branch) {
    edit.msg('no branch to yank');
    return;
  }
  edit.set({ copyRequest: checkoutCommand(branch), statusMessage: `yanked checkout ${branch}` });
}

function startDrill(edit: Edit, id: number): void {
  const built = buildDrill(id, edit.now);
  if (!built) {
    edit.msg('usage: :drill [1-5]');
    return;
  }
  const drill = drillById(id);
  edit.state = install(edit.state, built, 'DRILL', id, edit.now, drill ? `drill ${id} · ${drill.title}` : `drill ${id}`);
}

function applyAction(edit: Edit, action: ActionId, args: ActionArgs | undefined): void {
  const agent = active(edit);
  const turn = focused(edit);
  switch (action) {
    case 'stream.down':
      moveStream(edit, 1);
      return;
    case 'stream.up':
      moveStream(edit, -1);
      return;
    case 'stream.top':
      if (livePane(edit.state)) {
        edit.set({ outputCursor: 0, outputFollow: false });
        return;
      }
      {
        const first = visibleTurns(edit.state)[0];
        if (first) edit.set({ focusTurnId: first.id });
      }
      return;
    case 'stream.bottom':
      if (livePane(edit.state)) {
        const last = Math.max(0, paneBlocks(edit.state).length - 1);
        edit.set({ outputCursor: last, outputFollow: true });
        return;
      }
      {
        const turns = visibleTurns(edit.state);
        const last = turns[turns.length - 1];
        if (last) edit.set({ focusTurnId: last.id });
      }
      return;
    case 'stream.pageDown':
      moveStream(edit, 8);
      return;
    case 'stream.pageUp':
      moveStream(edit, -8);
      return;
    case 'run.next':
      jumpRun(edit, 1);
      return;
    case 'run.prev':
      jumpRun(edit, -1);
      return;
    case 'tree.prev':
      moveTree(edit, -1);
      return;
    case 'tree.next':
      moveTree(edit, 1);
      return;
    case 'tree.parent': {
      if (!agent?.parentId) {
        edit.msg('already at a mission');
        return;
      }
      focusAgent(edit, agent.parentId);
      log(edit, { type: 'parent-jump', agentId: agent.parentId });
      edit.msg(agentById(edit.state, agent.parentId)?.name ?? 'parent');
      return;
    }
    case 'tree.child': {
      const child = agent ? childrenOf(edit.state, agent.id)[0] : undefined;
      if (!child) {
        edit.msg('no sub-agent');
        return;
      }
      if (agent) patchAgent(edit, agent.id, { folded: false });
      focusAgent(edit, child.id);
      log(edit, { type: 'child-jump', agentId: child.id });
      edit.msg(child.name);
      return;
    }
    case 'mission.goto':
      gotoMission(edit, args?.slot);
      return;
    case 'attention.next':
      jumpAttention(edit, 1);
      return;
    case 'attention.prev':
      jumpAttention(edit, -1);
      return;
    case 'pulse.next':
      jumpPulse(edit, 1);
      return;
    case 'pulse.prev':
      jumpPulse(edit, -1);
      return;
    case 'fold.toggle':
      if (toggleFocusedTool(edit)) return;
      if (agent) setFold(edit, !agent.folded);
      return;
    case 'fold.open':
      setFold(edit, false);
      return;
    case 'fold.close':
      setFold(edit, true);
      return;
    case 'zoom.out':
      setZoom(edit, clampZoom(edit.state.zoom - 1));
      return;
    case 'zoom.in':
      setZoom(edit, clampZoom(edit.state.zoom + 1));
      return;
    case 'zoom.set':
      setZoom(edit, args?.level ?? 1);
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
    case 'summary.copy':
      copySummary(edit);
      return;
    case 'compose.direct':
      openCompose(edit, { tag: 'DIRECT' });
      edit.msg('direct');
      return;
    case 'compose.reply': {
      if (turn && agent) {
        const quote = quoteTurn(agent.name, turn);
        openCompose(edit, { tag: 'REPLY', quote: quote.body, quoteTitle: quote.title });
      } else openCompose(edit, { tag: 'REPLY' });
      edit.msg('reply');
      return;
    }
    case 'compose.next':
      openCompose(edit, { tag: 'REPLY', jumpNextOnSend: true, ...(turn && agent ? { quote: quoteTurn(agent.name, turn).body, quoteTitle: turn.title } : {}) });
      edit.msg('reply, then next decision');
      return;
    case 'decision.recommended':
      if (toggleFocusedTool(edit)) return;
      pickRecommended(edit);
      return;
    case 'output.open':
      openFocused(edit);
      return;
    case 'output.dashboard':
      openDashboard(edit);
      return;
    case 'yank.branch':
      yankBranch(edit);
      return;
    case 'decision.reject': {
      if (!turn?.decision || turn.decision.resolved || !agent) {
        edit.msg('no open decision — i to direct, r to steer');
        return;
      }
      const quote = quoteTurn(agent.name, turn);
      openCompose(edit, { tag: 'DIRECTION', quote: quote.body, quoteTitle: quote.title, pendingDecisionTurnId: turn.id });
      edit.msg('your direction');
      return;
    }
    case 'steer':
      if (!agent) return;
      openCompose(edit, { tag: 'STEER', quote: `> ${agent.name} · ${agent.phase} · ${agent.intent}`, quoteTitle: agent.name });
      edit.msg('steer');
      return;
    case 'constraint.add':
      if (!agent) return;
      openCompose(edit, {
        tag: 'CONSTRAINT',
        quote: constraintsOf(edit.state, agent.id).map((item) => `> ${item}`).join('\n') || '> no guardrails yet',
        quoteTitle: agent.name,
      });
      edit.msg('guardrail');
      return;
    case 'autonomy.cycle':
      cycleAutonomy(edit);
      return;
    case 'pause.toggle':
      if (agent) togglePause(edit, agent.id);
      return;
    case 'pause.subtree':
      pauseSubtree(edit);
      return;
    case 'priority.cycle':
      cyclePriority(edit);
      return;
    case 'yank':
      yankTurns(edit, turn ? [turn] : []);
      return;
    case 'pipe.send':
      pipeSend(edit);
      return;
    case 'pipe.insert': {
      const reg = edit.state.registers[0];
      if (!reg) {
        edit.msg('register empty');
        return;
      }
      openCompose(edit, { tag: 'PIPE', text: 'note: ', quote: reg.body, quoteTitle: reg.label });
      edit.msg('pipe into compose');
      return;
    }
    case 'fork.child':
      forkChild(edit, turn ? [turn] : []);
      return;
    case 'fork.mission':
      if (edit.state.fleetSource === 'LIVE') {
        edit.set({ mode: 'COMMAND', command: 'spawn ', commandCursor: 6, commandHistoryIndex: null });
        edit.msg(':spawn');
        return;
      }
      edit.set({ mode: 'COMMAND', command: 'mission ', commandCursor: 8, commandHistoryIndex: null });
      edit.msg(':mission');
      return;
    case 'group.cycle':
      cycleGroup(edit);
      return;
    case 'repo.pick':
      openRepoPicker(edit);
      return;
    case 'fleet.refresh':
      if (edit.state.fleetSource !== 'LIVE') edit.msg('refresh is a live-mode command · :mode live');
      else if (!edit.state.pendingLive) queueLive(edit, { label: 'refresh fleet', requests: [{ method: 'GET', path: '/api/live/fleet' }], refreshAfter: false });
      return;
    case 'broadcast.all':
      openCompose(edit, { tag: 'BROADCAST', broadcastTarget: 'all' });
      edit.msg('broadcast missions');
      return;
    case 'broadcast.subtree':
      openCompose(edit, { tag: 'BROADCAST', broadcastTarget: 'subtree' });
      edit.msg('broadcast subtree');
      return;
    case 'critique':
      if (!turn || !agent) {
        edit.msg('nothing to quote');
        return;
      }
      openCompose(edit, { tag: 'CRITIQUE', quote: quoteTurn(agent.name, turn).body, quoteTitle: turn.title });
      edit.msg('critique');
      return;
    case 'archive':
      archiveAgent(edit);
      return;
    case 'repeat':
      repeat(edit);
      return;
    case 'undo':
      undo(edit);
      return;
    case 'select.enter':
    case 'select.line':
      if (!turn) {
        edit.msg('no signal to select');
        return;
      }
      edit.set({
        mode: 'SELECT',
        selectAnchorId: turn.id,
        selectHeadId: turn.id,
        selectLinewise: action === 'select.line',
      });
      edit.msg(action === 'select.line' ? 'line select' : 'select');
      return;
    case 'select.cancel':
      edit.set({ mode: 'NORMAL', selectAnchorId: null, selectHeadId: null });
      edit.msg('selection cleared');
      return;
    case 'select.down':
    case 'select.up': {
      const turns = visibleTurns(edit.state);
      let index = turns.findIndex((item) => item.id === edit.state.selectHeadId);
      if (index < 0) index = 0;
      else index = Math.min(turns.length - 1, Math.max(0, index + (action === 'select.down' ? 1 : -1)));
      const next = turns[index];
      if (next) edit.set({ selectHeadId: next.id, focusTurnId: next.id });
      return;
    }
    case 'select.critique': {
      const turns = selectedTurns(edit);
      if (!agent || turns.length === 0) return;
      openCompose(edit, { tag: 'CRITIQUE', quote: turns.map((item) => quoteTurn(agent.name, item).body).join('\n'), quoteTitle: `${turns.length} signals` });
      return;
    }
    case 'select.yank':
      yankTurns(edit, selectedTurns(edit));
      edit.set({ mode: 'NORMAL', selectAnchorId: null, selectHeadId: null });
      return;
    case 'select.fork':
      forkChild(edit, selectedTurns(edit));
      return;
    case 'command.open':
      edit.set({ mode: 'COMMAND', command: '', commandCursor: 0, commandHistoryIndex: null });
      return;
    default: {
      const _never: never = action;
      edit.msg(`unhandled ${_never}`);
    }
  }
}

function insertAt(text: string, cursor: number, chunk: string): { text: string; cursor: number } {
  return { text: text.slice(0, cursor) + chunk + text.slice(cursor), cursor: cursor + chunk.length };
}
function backspaceAt(text: string, cursor: number): { text: string; cursor: number } {
  if (cursor <= 0) return { text, cursor };
  return { text: text.slice(0, cursor - 1) + text.slice(cursor), cursor: cursor - 1 };
}
function deleteAt(text: string, cursor: number): { text: string; cursor: number } {
  if (cursor >= text.length) return { text, cursor };
  return { text: text.slice(0, cursor) + text.slice(cursor + 1), cursor };
}

function acceptCompletion(edit: Edit): boolean {
  const completion = completionOf(edit.state);
  if (!completion) return false;
  const choice = `${completion.items[completion.index] ?? ''} `;
  const { text, cursor } = edit.state.compose;
  edit.set({
    compose: {
      ...edit.state.compose,
      text: text.slice(0, completion.start) + choice + text.slice(cursor),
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
  edit.set({
    compose: {
      ...edit.state.compose,
      acIndex: (completion.index + dir + completion.items.length) % completion.items.length,
      acToken: completion.token,
    },
  });
  return true;
}

function handleComposeKey(edit: Edit, key: string): void {
  const compose = edit.state.compose;
  if (key === '<C-r>') return openRepoPicker(edit);
  if (key === '<CR>') return sendCompose(edit);
  if (key === '<S-CR>') return edit.set({ compose: { ...compose, ...insertAt(compose.text, compose.cursor, '\n') } });
  if (key === '<BS>') return edit.set({ compose: { ...compose, ...backspaceAt(compose.text, compose.cursor) } });
  if (key === '<Del>') return edit.set({ compose: { ...compose, ...deleteAt(compose.text, compose.cursor) } });
  if (key === '<Left>') return edit.set({ compose: { ...compose, cursor: Math.max(0, compose.cursor - 1) } });
  if (key === '<Right>') return edit.set({ compose: { ...compose, cursor: Math.min(compose.text.length, compose.cursor + 1) } });
  if (key === '<Tab>') {
    if (!acceptCompletion(edit)) cycleCompletion(edit, 1);
    return;
  }
  if (key === '<S-Tab>' || key === '<C-p>') return void cycleCompletion(edit, -1);
  if (key === '<C-n>') return void cycleCompletion(edit, 1);
  if (key === '<Space>' || key.length === 1) {
    edit.set({ compose: { ...compose, ...insertAt(compose.text, compose.cursor, key === '<Space>' ? ' ' : key) } });
  }
}

function handleCommandKey(edit: Edit, key: string): void {
  const text = edit.state.command;
  const cursor = edit.state.commandCursor;
  if (key === '<C-r>') return openRepoPicker(edit);
  if (key === '<CR>') return runCommand(edit, text);
  if (key === '<BS>') {
    if (cursor === 0 && text === '') return edit.set({ mode: 'NORMAL' });
    const next = backspaceAt(text, cursor);
    edit.set({ command: next.text, commandCursor: next.cursor, commandHistoryIndex: null });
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
    if (current + 1 >= history.length) return edit.set({ command: '', commandCursor: 0, commandHistoryIndex: null });
    const command = history[current + 1] ?? '';
    edit.set({ command, commandCursor: command.length, commandHistoryIndex: current + 1 });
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
    const next = edit.state.search.slice(0, -1);
    edit.set({ search: next, streamFilter: next });
    return;
  }
  if (key === '<Up>' || key === '<Down>') return moveStream(edit, key === '<Down>' ? 1 : -1);
  if (key === '<Space>' || key.length === 1) {
    const search = edit.state.search + (key === '<Space>' ? ' ' : key);
    edit.set({ search, streamFilter: search });
  }
}

function escapeTo(state: AppState): AppState {
  const cleared = { pendingKeys: [] as string[], pendingResolvable: false, resolvableLabel: null, whichKey: null, showcmd: '', notesFocused: false, notesArmed: false, setupGuide: false, repoSetup: null };
  if (state.mode === 'COMPOSE') return { ...state, ...cleared, mode: 'NORMAL', compose: emptyCompose(), statusMessage: 'compose canceled' };
  if (state.mode === 'COMMAND') return { ...state, ...cleared, mode: 'NORMAL', command: '', commandCursor: 0, statusMessage: '' };
  if (state.mode === 'SEARCH') return { ...state, ...cleared, mode: 'NORMAL', search: '', streamFilter: '', statusMessage: 'search cleared' };
  if (state.mode === 'SELECT') return { ...state, ...cleared, mode: 'NORMAL', selectAnchorId: null, selectHeadId: null, statusMessage: 'selection cleared' };
  return { ...state, ...cleared, statusMessage: state.pendingKeys.length > 0 ? 'cleared' : state.statusMessage };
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
  if (recorded.repoPicker) {
    const edit = new Edit(recorded, now);
    handlePickerKey(edit, key);
    return finish(edit.state);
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
    if (key === '<Esc>' || key === 'q' || key === '<CR>') return { ...recorded, drillOverlay: false, statusMessage: 'drill complete' };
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
  if (recorded.mode === 'NORMAL' && recorded.pendingKeys.length === 0 && (key === '1' || key === '2' || key === '3')) {
    const edit = new Edit(recorded, now);
    if (pickKey(edit, key)) return finish(edit.state);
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
  if (result.type === 'unbound') return { ...clearChord(recorded), statusMessage: result.message || recorded.statusMessage };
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
        const next = insertAt(state.command, state.commandCursor, text.replace(/\n/g, ' '));
        edit.set({ command: next.text, commandCursor: next.cursor });
      } else if (state.mode === 'SEARCH') {
        const search = state.search + text.replace(/\n/g, ' ');
        edit.set({ search, streamFilter: search });
      }
      return edit.state;
    }
    case 'FOCUS_TURN': {
      const turn = state.turns.find((item) => item.id === event.turnId && item.agentId === state.activeAgentId);
      if (!turn) return state;
      if (state.mode === 'SELECT') return { ...state, now: event.now, focusTurnId: turn.id, selectHeadId: turn.id };
      return { ...state, now: event.now, focusTurnId: turn.id };
    }
    case 'GOTO': {
      const agent = state.agents.find((item) => item.id === event.agentId && !item.archived);
      if (!agent) return state;
      const edit = new Edit(state, event.now);
      focusAgent(edit, agent.id);
      edit.msg(agent.name);
      return finish(edit.state);
    }
    case 'NOTES':
      return { ...state, notes: event.text };
    case 'NOTES_FOCUS':
      return { ...state, notesFocused: event.focused };
    case 'NOTES_ARM_CONSUMED':
      return { ...state, notesArmed: false };
    case 'CONSUME_COPY':
      return { ...state, copyRequest: null, statusMessage: event.ok ? 'summary copied' : 'summary appended to notes' };
    case 'PACE_CYCLE': {
      const order = ['SLOW', 'NORMAL', 'CHAOS', 'PAUSED'] as const;
      const pace = order[(order.indexOf(state.pace) + 1) % order.length] ?? 'NORMAL';
      return { ...state, now: event.now, pace, statusMessage: `pace ${pace === 'PAUSED' ? 'pause' : pace.toLowerCase()}` };
    }
    case 'COMMAND': {
      const edit = new Edit(state, event.now);
      runCommand(edit, event.line);
      return finish(edit.state);
    }
    case 'DRAWER':
      if (event.tab == null) return { ...state, now: event.now, drawerOpen: !state.drawerOpen };
      return {
        ...state,
        now: event.now,
        drawerOpen: !(state.drawerOpen && state.drawerTab === event.tab),
        drawerTab: event.tab,
      };
    case 'HEALTH':
      return { ...state, liveConfigured: event.configured, defaultRepo: event.defaultRepo };
    case 'APPLY_FLEET': {
      const still = event.agents.some((agent) => agent.id === state.activeAgentId);
      const activeAgentId = still ? state.activeAgentId : event.agents[0]?.id ?? state.activeAgentId;
      const focusTurnId = event.turns.find((turn) => turn.agentId === activeAgentId && turn.level <= state.zoom)?.id ?? null;
      return {
        ...state,
        now: event.now,
        fleetSource: 'LIVE',
        agents: event.agents.map((agent) => {
          const prev = state.agents.find((item) => item.id === agent.id);
          return prev?.resultLine && !agent.resultLine ? { ...agent, resultLine: prev.resultLine, branch: agent.branch || prev.branch, prUrl: agent.prUrl || prev.prUrl } : agent;
        }),
        turns: event.turns,
        pulse: event.pulse,
        pulseIndex: Math.max(0, event.pulse.length - 1),
        activeAgentId,
        focusTurnId,
        knownRepos: mergeRepos(state.knownRepos, reposFromAgents(event.agents)),
        statusMessage: event.message ?? state.statusMessage,
      };
    }
    case 'OUTPUT_LOAD': {
      if (state.activeAgentId !== event.agentId) return state;
      const cached = event.cached ?? (state.liveOutput?.agentId === event.agentId ? state.liveOutput : null);
      const output = loadRuns(event.agentId, event.runs, event.artifacts, cached);
      const blocks = flattenOutput(output, state.zoom);
      const same = state.liveOutput?.agentId === event.agentId;
      const outputCursor = same && !state.outputFollow ? state.outputCursor : Math.max(0, blocks.length - 1);
      return announceResult({ ...state, now: event.now, liveOutput: output, outputCursor, outputFollow: same ? state.outputFollow : true }, event.now);
    }
    case 'OUTPUT_EVENTS': {
      if (!state.liveOutput || state.liveOutput.agentId !== event.agentId) return state;
      const output = applyStreamEvents(state.liveOutput, event.events, event.runId);
      const blocks = flattenOutput(output, state.zoom);
      const outputCursor = state.outputFollow ? Math.max(0, blocks.length - 1) : state.outputCursor;
      return announceResult({ ...state, now: event.now, liveOutput: output, outputCursor }, event.now);
    }
    case 'OUTPUT_EXPIRED': {
      if (!state.liveOutput || state.liveOutput.agentId !== event.agentId) return state;
      return { ...state, now: event.now, liveOutput: { ...state.liveOutput, expired: true }, statusMessage: 'stream expired · showing the run result' };
    }
    case 'CONSUME_OPEN':
      return { ...state, openRequest: null };
    case 'LIVE_DONE': {
      if (state.pendingLive?.id !== event.id) return state;
      const replaceId = state.pendingLive.replaceAgentId;
      let next: AppState = { ...state, now: event.now, pendingLive: null, statusMessage: event.message };
      if (event.repositories) {
        next = {
          ...next,
          knownRepos: event.replaceGranted ? applyGranted(next.knownRepos, event.repositories) : mergeRepos(next.knownRepos, event.repositories),
        };
      }
      if (event.repoSetup) next = { ...next, repoSetup: event.repoSetup };
      if (event.created) next = { ...next, knownRepos: mergeRepos(next.knownRepos, [{ ...event.created, granted: false }]) };
      if (event.ok && event.launched && replaceId) next = bindLaunch(next, replaceId, event.launched);
      if (event.ok && event.created && event.launchAfter) {
        const edit = new Edit(next, event.now);
        launchLive(edit, `${event.created.name}@main ${event.launchAfter}`);
        return finish(edit.state);
      }
      return next;
    }
    default: {
      const _never: never = event;
      return _never;
    }
  }
}

function bindLaunch(
  state: AppState,
  replaceId: string,
  launched: { id: string; name?: string; status?: string; latestRunId?: string | null; url?: string },
): AppState {
  if (!state.agents.some((agent) => agent.id === replaceId)) return state;
  const phase = phaseForAgent(launched.status);
  return {
    ...state,
    activeAgentId: state.activeAgentId === replaceId ? launched.id : state.activeAgentId,
    focusTurnId: state.focusTurnId,
    agents: state.agents.map((agent) =>
      agent.id === replaceId
        ? {
            ...agent,
            id: launched.id,
            name: launched.name?.trim() || agent.name,
            origin: 'agent',
            externalId: launched.id,
            latestRunId: launched.latestRunId ?? null,
            dashboardUrl: launched.url,
            repoUrl: agent.repoUrl || state.lastLaunch?.repoUrl || undefined,
            branch: agent.branch || state.lastLaunch?.branch,
            prUrl: agent.prUrl || state.lastLaunch?.prUrl,
            workOnCurrentBranch: agent.workOnCurrentBranch || state.lastLaunch?.workOnCurrentBranch,
            apiStatus: launched.status,
            phase,
            intent: phase === 'EXECUTING' ? 'run in progress' : 'launch accepted',
            progress: phase === 'EXECUTING' ? 55 : agent.progress,
          }
        : agent,
    ),
    turns: state.turns.map((turn) => (turn.agentId === replaceId ? { ...turn, agentId: launched.id } : turn)),
  };
}

export function tick(state: AppState, now: number): AppState {
  return reducer(state, { type: 'TICK', now });
}

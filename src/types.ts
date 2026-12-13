import type { ActionId } from './actions';

export type Mode = 'NORMAL' | 'COMPOSE' | 'SELECT' | 'COMMAND' | 'SEARCH';

export type AgentStatus =
  | 'NEEDS_INPUT'
  | 'APPROVAL'
  | 'RUNNING'
  | 'ERROR'
  | 'DONE'
  | 'IDLE';

export type Pace = 'SLOW' | 'NORMAL' | 'CHAOS' | 'PAUSED';

export type DrawerTab = 'diff' | 'registers' | 'metrics' | 'notes';

export type DirectiveTag =
  | 'PROMPT'
  | 'REPLY'
  | 'STEER'
  | 'REJECT'
  | 'PIPE'
  | 'BROADCAST'
  | 'QUOTE'
  | 'SNIPPET';

export type TurnKind =
  | 'status'
  | 'question'
  | 'diff'
  | 'approval'
  | 'test'
  | 'directive'
  | 'reply'
  | 'error'
  | 'system';

export type Risk = 'low' | 'high';

export type SnippetId =
  | 'test'
  | 'simplify'
  | 'explain'
  | 'commit'
  | 'plan'
  | 'verify';

export interface DiffLine {
  type: 'ctx' | 'add' | 'del';
  text: string;
}

export interface DiffHunk {
  file: string;
  header: string;
  lines: DiffLine[];
}

export interface Approval {
  risk: Risk;
  summary: string;
  resolved?: 'approved' | 'rejected';
}

export interface TestResult {
  name: string;
  passed: number;
  failed: number;
  detail: string;
}

export interface Turn {
  id: string;
  agentId: string;
  kind: TurnKind;
  title: string;
  body: string;
  tag?: DirectiveTag;
  diff?: DiffHunk;
  approval?: Approval;
  test?: TestResult;
  from: 'agent' | 'user' | 'system';
  at: number;
  liveIncoming?: boolean;
}

export type TurnDraft = Omit<Turn, 'id' | 'agentId' | 'at'>;

export interface FollowUp {
  delayMs: number;
  status?: AgentStatus;
  activity?: string;
  turn?: TurnDraft;
}

export interface Agent {
  id: string;
  slot: number;
  name: string;
  role: string;
  status: AgentStatus;
  activity: string;
  unread: number;
  archived: boolean;
  task: string;
  epoch: number;
  pendingQuestion: string | null;
  attentionSince: number | null;
}

export interface ScheduledEvent {
  id: string;
  agentId: string;
  createdAt: number;
  delayMs: number;
  epoch: number;
  sticky: boolean;
  fired: boolean;
  status?: AgentStatus;
  activity?: string;
  turn?: TurnDraft;
}

export interface RegisterItem {
  id: string;
  agentId: string;
  agentName: string;
  label: string;
  body: string;
  at: number;
}

export type Repeatable =
  | { type: 'approve' }
  | { type: 'snippet'; id: SnippetId }
  | { type: 'directive'; tag: DirectiveTag; text: string }
  | { type: 'pipe' };

export type ActionType =
  | 'approve'
  | 'reject'
  | 'steer'
  | 'snippet'
  | 'repeat'
  | 'yank'
  | 'pipe'
  | 'fork'
  | 'broadcast'
  | 'stop'
  | 'archive'
  | 'attention-jump'
  | 'prompt'
  | 'quote'
  | 'undo';

export interface ActionLogEntry {
  type: ActionType;
  at: number;
  agentId?: string;
  targetAgentId?: string;
  sourceAgentId?: string;
  snippetId?: SnippetId;
  text?: string;
  turnId?: string;
  risk?: Risk;
  liveIncoming?: boolean;
  broadcastTarget?: 'all' | 'running';
  of?: Repeatable['type'];
}

export interface UndoEntry {
  kind: 'approve' | 'stop' | 'archive' | 'dismiss';
  label: string;
  agentId?: string;
  turnId?: string;
  prevStatus?: AgentStatus;
  prevActivity?: string;
  prevAttentionSince?: number | null;
  prevEpoch?: number;
  prevQuestion?: string | null;
  prevArchived?: boolean;
  prevActiveAgentId?: string;
  prevFocusTurnId?: string | null;
  prevTailFollow?: boolean;
  prevDrawerOpen?: boolean;
  prevDrawerTab?: DrawerTab;
  addedTurnIds: string[];
  addedScheduleIds: string[];
  prevUnfiredIds: string[];
  logLength: number;
  triageLength: number;
}

export interface Keystroke {
  key: string;
  mode: Mode;
  at: number;
}

export interface ComposeState {
  text: string;
  cursor: number;
  tag: DirectiveTag;
  quote: string | null;
  quoteTitle: string | null;
  jumpNextOnSend: boolean;
  broadcastTarget: 'all' | 'running' | null;
  pendingApprovalTurnId: string | null;
  acIndex: number;
  acToken: string;
}

export interface WhichHint {
  key: string;
  label: string;
}

export interface AppState {
  mode: Mode;
  agents: Agent[];
  turns: Turn[];
  scheduled: ScheduledEvent[];
  activeAgentId: string;
  focusTurnId: string | null;
  tailFollow: boolean;
  selectAnchorId: string | null;
  selectHeadId: string | null;
  selectLinewise: boolean;
  compose: ComposeState;
  command: string;
  commandCursor: number;
  commandHistory: string[];
  commandHistoryIndex: number | null;
  search: string;
  streamFilter: string;
  pendingKeys: string[];
  pendingResolvable: boolean;
  resolvableLabel: string | null;
  showcmd: string;
  whichKey: WhichHint[] | null;
  drawerOpen: boolean;
  drawerTab: DrawerTab;
  registers: RegisterItem[];
  lastRepeatable: Repeatable | null;
  undoStack: UndoEntry[];
  pace: Pace;
  practice: 'FREEPLAY' | 'DRILL';
  drillId: number | null;
  drillCelebrated: boolean;
  drillOverlay: boolean;
  completedAt: number | null;
  cheatsheetOpen: boolean;
  drillPickerOpen: boolean;
  notes: string;
  notesFocused: boolean;
  notesArmed: boolean;
  keystrokes: Keystroke[];
  actionLog: ActionLogEntry[];
  statusMessage: string;
  nextId: number;
  startedAt: number;
  now: number;
  triageLatencies: number[];
  copyRequest: string | null;
}

export interface WorldSeed {
  agents: Agent[];
  turns: Turn[];
  scheduled: ScheduledEvent[];
  activeAgentId: string;
  focusTurnId: string | null;
  nextId: number;
  pace: Pace;
}

export type AppEvent =
  | { type: 'KEY'; key: string; now: number }
  | { type: 'TICK'; now: number }
  | { type: 'RESOLVE_PENDING'; now: number }
  | { type: 'PASTE'; text: string; now: number }
  | { type: 'FOCUS_TURN'; turnId: string; now: number }
  | { type: 'NOTES'; text: string }
  | { type: 'NOTES_FOCUS'; focused: boolean }
  | { type: 'NOTES_ARM_CONSUMED' }
  | { type: 'CONSUME_COPY'; ok: boolean }
  | { type: 'PACE_CYCLE'; now: number }
  | { type: 'COMMAND'; line: string; now: number }
  | { type: 'DRAWER'; tab: DrawerTab | null; now: number }
  | { type: 'GOTO'; agentId: string; now: number };

export type HelpGroup =
  | 'Motions'
  | 'Agents'
  | 'Verbs'
  | 'Snippets'
  | 'Modes'
  | 'Select'
  | 'Meta';

export interface Binding {
  keys: string[];
  action: ActionId;
  label: string;
  modes: Mode[];
  group: HelpGroup;
  args?: { slot?: number };
  detail?: string;
}

import type { ActionArgs, ActionId } from './actions';

export type Mode = 'NORMAL' | 'COMPOSE' | 'SELECT' | 'COMMAND' | 'SEARCH';

export type Phase =
  | 'PLANNING'
  | 'DELEGATING'
  | 'EXECUTING'
  | 'VERIFYING'
  | 'DECISION'
  | 'BLOCKED'
  | 'COMPLETE';

export type Autonomy = 'AUTONOMOUS' | 'CHECKPOINT' | 'COLLABORATIVE';

export type Priority = 'HIGH' | 'NORMAL' | 'BACKGROUND';

export type Zoom = 1 | 2 | 3;

export type Pace = 'SLOW' | 'NORMAL' | 'CHAOS' | 'PAUSED';

export type DrawerTab = 'pulse' | 'registers' | 'telemetry';

export type DirectiveTag =
  | 'DIRECT'
  | 'REPLY'
  | 'STEER'
  | 'DIRECTION'
  | 'CONSTRAINT'
  | 'CRITIQUE'
  | 'PIPE'
  | 'BROADCAST';

export type TurnKind = 'signal' | 'plan' | 'trace' | 'decision' | 'directive' | 'spawn' | 'system';

export interface DecisionOption {
  key: '1' | '2' | '3';
  title: string;
  detail: string;
  recommended?: boolean;
}

export interface Decision {
  prompt: string;
  options: DecisionOption[];
  resolved?: { key: string; title: string; custom?: boolean };
}

export interface Turn {
  id: string;
  agentId: string;
  level: Zoom;
  kind: TurnKind;
  title: string;
  body: string;
  from: 'agent' | 'user' | 'system';
  at: number;
  tag?: DirectiveTag;
  decision?: Decision;
  liveIncoming?: boolean;
}

export type TurnDraft = Omit<Turn, 'id' | 'agentId' | 'at'>;

export interface AgentNode {
  id: string;
  slot: number | null;
  parentId: string | null;
  name: string;
  goal: string;
  phase: Phase;
  progress: number;
  intent: string;
  autonomy: Autonomy;
  priority: Priority;
  paused: boolean;
  archived: boolean;
  folded: boolean;
  ownConstraints: string[];
  attentionSince: number | null;
  epoch: number;
  born: number;
  origin?: 'sim' | 'agent' | 'project' | 'bridge';
  externalId?: string;
  latestRunId?: string | null;
  dashboardUrl?: string;
  repoUrl?: string;
  branch?: string;
  prUrl?: string;
  workOnCurrentBranch?: boolean;
  apiStatus?: string;
  resultLine?: string;
}

export interface GitBranchRef {
  repoUrl: string;
  branch?: string;
  prUrl?: string;
}

export interface ResultCard {
  runId: string;
  status: string;
  text: string;
  durationMs?: number;
  branches: GitBranchRef[];
}

export interface ArtifactItem {
  path: string;
  sizeBytes?: number;
  updatedAt?: string;
}

export interface ToolView {
  callId: string;
  name: string;
  status: 'running' | 'completed';
  summary: string;
  args?: unknown;
  result?: unknown;
  truncated?: { args?: true; result?: true };
}

export interface OutputBlock {
  id: string;
  runId: string;
  kind: 'assistant' | 'tool' | 'status' | 'thinking' | 'decision' | 'result' | 'artifact';
  text: string;
  turnId?: string;
  tool?: ToolView;
  result?: ResultCard;
  artifactPath?: string;
}

export interface OutputRun {
  id: string;
  status: string;
  createdAt?: string;
  durationMs?: number;
  blocks: OutputBlock[];
  result?: ResultCard;
}

export interface LiveOutput {
  agentId: string;
  runs: OutputRun[];
  artifacts: ArtifactItem[];
  lastEventId?: string;
  expired: boolean;
  announcedRunId?: string;
}

export interface KnownRepo {
  owner: string;
  name: string;
  repository: string;
  granted: boolean;
}

export interface LaunchTarget {
  repoUrl: string | null;
  branch?: string;
  prUrl?: string;
  workOnCurrentBranch?: boolean;
  autoCreatePR?: boolean;
  source: 'inline' | 'pinned' | 'focused' | 'last' | 'default' | 'none';
}

export type RepoGroup = 'mission' | 'repo' | 'none';

export interface RepoPicker {
  query: string;
  index: number;
  here: boolean;
  autoPr: boolean;
  returnMode: Mode;
}

export interface SpawnSpec {
  id: string;
  name: string;
  goal: string;
  intent: string;
  phase: Phase;
  progress: number;
  autonomy?: Autonomy;
  priority?: Priority;
}

export interface PulseEvent {
  id: string;
  at: number;
  agentId: string;
  kind: 'spawn' | 'complete' | 'invariant' | 'escalation' | 'constraint' | 'decision' | 'steer' | 'broadcast';
  text: string;
}

export interface ScheduledEvent {
  id: string;
  agentId: string;
  createdAt: number;
  delayMs: number;
  epoch: number;
  sticky: boolean;
  fired: boolean;
  phase?: Phase;
  progress?: number;
  intent?: string;
  turn?: TurnDraft;
  spawn?: SpawnSpec;
  pulse?: { kind: PulseEvent['kind']; text: string };
  parentProgress?: number;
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
  | { type: 'pick'; key: string }
  | { type: 'steer'; text: string }
  | { type: 'constraint'; text: string }
  | { type: 'directive'; tag: DirectiveTag; text: string }
  | { type: 'pipe' }
  | { type: 'autonomy' }
  | { type: 'pause' };

export type ActionType =
  | 'decide'
  | 'steer'
  | 'constraint'
  | 'autonomy'
  | 'pause'
  | 'priority'
  | 'yank'
  | 'pipe'
  | 'fork'
  | 'mission'
  | 'broadcast'
  | 'zoom'
  | 'fold'
  | 'attention-jump'
  | 'parent-jump'
  | 'child-jump'
  | 'prompt'
  | 'critique'
  | 'archive'
  | 'repeat'
  | 'undo';

export interface ActionLogEntry {
  type: ActionType;
  at: number;
  agentId?: string;
  targetAgentId?: string;
  sourceAgentId?: string;
  text?: string;
  option?: string;
  recommended?: boolean;
  liveIncoming?: boolean;
  custom?: boolean;
  autonomy?: Autonomy;
  priority?: Priority;
  paused?: boolean;
  subtree?: boolean;
  level?: Zoom;
  folded?: boolean;
  broadcastTarget?: 'all' | 'subtree';
  of?: Repeatable['type'];
}

export interface UndoEntry {
  label: string;
  addedTurnIds: string[];
  addedScheduleIds: string[];
  addedAgentIds: string[];
  prevUnfiredIds: string[];
  logLength: number;
  latencyLength: number;
  prevActiveAgentId: string;
  prevFocusTurnId: string | null;
  agentSnapshots: {
    id: string;
    phase: Phase;
    progress: number;
    intent: string;
    autonomy: Autonomy;
    priority: Priority;
    paused: boolean;
    archived: boolean;
    folded: boolean;
    ownConstraints: string[];
    attentionSince: number | null;
    epoch: number;
  }[];
  decisionTurnId?: string;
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
  broadcastTarget: 'all' | 'subtree' | null;
  pendingDecisionTurnId: string | null;
  acIndex: number;
  acToken: string;
}

export interface WhichHint {
  key: string;
  label: string;
}

export type HelpGroup =
  | 'Motions'
  | 'Fleet'
  | 'Decisions'
  | 'Direct'
  | 'Zoom'
  | 'Modes'
  | 'Select'
  | 'Meta';

export interface Binding {
  keys: string[];
  action: ActionId;
  label: string;
  modes: Mode[];
  group: HelpGroup;
  args?: ActionArgs;
  detail?: string;
}

export interface AppState {
  mode: Mode;
  agents: AgentNode[];
  turns: Turn[];
  pulse: PulseEvent[];
  pulseIndex: number;
  scheduled: ScheduledEvent[];
  activeAgentId: string;
  focusTurnId: string | null;
  selectAnchorId: string | null;
  selectHeadId: string | null;
  selectLinewise: boolean;
  zoom: Zoom;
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
  nextBorn: number;
  startedAt: number;
  now: number;
  decisionLatencies: number[];
  copyRequest: string | null;
  fleetSource: 'SIM' | 'LIVE';
  liveConfigured: boolean | null;
  defaultRepo: string | null;
  setupGuide: boolean;
  pendingLive: LiveOp | null;
  simSnapshot: SimSnapshot | null;
  repoGroup: RepoGroup;
  knownRepos: KnownRepo[];
  lastLaunch: LaunchTarget | null;
  pinnedLaunch: LaunchTarget | null;
  repoPicker: RepoPicker | null;
  repoSetup: string | null;
  liveOutput: LiveOutput | null;
  outputCursor: number;
  outputFollow: boolean;
  outputExpanded: string[];
  openRequest: string | null;
}

export interface LiveRequest {
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
}

export interface LiveOp {
  id: string;
  label: string;
  requests: LiveRequest[];
  refreshAfter: boolean;
  replaceAgentId?: string;
}

export interface SimSnapshot {
  agents: AgentNode[];
  turns: Turn[];
  pulse: PulseEvent[];
  scheduled: ScheduledEvent[];
  activeAgentId: string;
  focusTurnId: string | null;
  zoom: Zoom;
  pace: Pace;
  practice: 'FREEPLAY' | 'DRILL';
  drillId: number | null;
  drillCelebrated: boolean;
  drillOverlay: boolean;
  registers: RegisterItem[];
}

export interface WorldSeed {
  agents: AgentNode[];
  turns: Turn[];
  pulse: PulseEvent[];
  scheduled: ScheduledEvent[];
  activeAgentId: string;
  focusTurnId: string | null;
  nextId: number;
  nextBorn: number;
  pace: Pace;
  zoom?: Zoom;
}

export type AppEvent =
  | { type: 'KEY'; key: string; now: number }
  | { type: 'TICK'; now: number }
  | { type: 'RESOLVE_PENDING'; now: number }
  | { type: 'PASTE'; text: string; now: number }
  | { type: 'FOCUS_TURN'; turnId: string; now: number }
  | { type: 'GOTO'; agentId: string; now: number }
  | { type: 'NOTES'; text: string }
  | { type: 'NOTES_FOCUS'; focused: boolean }
  | { type: 'NOTES_ARM_CONSUMED' }
  | { type: 'CONSUME_COPY'; ok: boolean }
  | { type: 'PACE_CYCLE'; now: number }
  | { type: 'COMMAND'; line: string; now: number }
  | { type: 'DRAWER'; tab: DrawerTab | null; now: number }
  | { type: 'HEALTH'; configured: boolean; defaultRepo: string | null }
  | { type: 'APPLY_FLEET'; agents: AgentNode[]; turns: Turn[]; pulse: PulseEvent[]; now: number; message?: string }
  | {
      type: 'LIVE_DONE';
      id: string;
      ok: boolean;
      message: string;
      now: number;
      launched?: { replaceId: string; id: string; name?: string; status?: string; latestRunId?: string | null; url?: string };
      repositories?: KnownRepo[];
      replaceGranted?: boolean;
      repoSetup?: string | null;
      created?: KnownRepo | null;
      launchAfter?: string | null;
    }
  | { type: 'OUTPUT_LOAD'; agentId: string; runs: import('./live/types').CursorRun[]; artifacts: ArtifactItem[]; cached: LiveOutput | null; now: number }
  | { type: 'OUTPUT_EVENTS'; agentId: string; runId?: string; events: import('./live/sse').StreamEvent[]; now: number }
  | { type: 'OUTPUT_EXPIRED'; agentId: string; now: number }
  | { type: 'CONSUME_OPEN' };

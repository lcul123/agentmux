import type { ActionLogEntry, ActionType, Agent, AppState, Turn } from '../types';
import { isWaiting } from '../status';

export const CONTEXT_FILES = [
  'auth.ts',
  'session.ts',
  'middleware.ts',
  'schema.sql',
  'migrations/004_sessions.sql',
  'api.spec.ts',
  'session.refresh.spec.ts',
  'Button.tsx',
  'MessageList.tsx',
  'types.ts',
];

export const CONTEXT_CMDS = ['test', 'lint', 'typecheck', 'fmt', 'commit'];

const SAVINGS: Partial<Record<ActionType, number>> = {
  approve: 22,
  reject: 16,
  steer: 14,
  snippet: 54,
  repeat: 46,
  yank: 12,
  pipe: 38,
  fork: 30,
  broadcast: 34,
  'attention-jump': 11,
  prompt: 8,
  quote: 20,
  stop: 8,
};

export function roster(state: AppState): Agent[] {
  return state.agents.filter((agent) => !agent.archived).sort((a, b) => a.slot - b.slot);
}

export function waitingAgents(state: AppState): Agent[] {
  return roster(state).filter((agent) => isWaiting(agent.status));
}

export function activeFilter(state: AppState): string {
  return state.mode === 'SEARCH' ? state.search : state.streamFilter;
}

export function visibleTurns(state: AppState): Turn[] {
  const filter = activeFilter(state).trim().toLowerCase();
  return state.turns.filter((turn) => {
    if (turn.agentId !== state.activeAgentId) return false;
    if (!filter) return true;
    const blob = `${turn.title}\n${turn.body}\n${turn.tag ?? ''}\n${turn.diff?.file ?? ''}`.toLowerCase();
    return blob.includes(filter);
  });
}

export function selectionIds(state: AppState): string[] {
  if (state.mode !== 'SELECT' || !state.selectAnchorId || !state.selectHeadId) return [];
  const turns = visibleTurns(state);
  const a = turns.findIndex((turn) => turn.id === state.selectAnchorId);
  const b = turns.findIndex((turn) => turn.id === state.selectHeadId);
  if (a < 0 || b < 0) return [];
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return turns.slice(lo, hi + 1).map((turn) => turn.id);
}

export function tokenAt(text: string, cursor: number): { start: number; token: string } | null {
  const left = text.slice(0, cursor);
  const match = left.match(/(^|\s)([@#!][^\s]*)$/);
  const token = match?.[2];
  if (!token) return null;
  return { start: cursor - token.length, token };
}

export function suggestions(token: string, agents: readonly Agent[]): string[] {
  const query = token.slice(1).toLowerCase();
  if (token.startsWith('@')) {
    return CONTEXT_FILES.filter((file) => file.toLowerCase().includes(query)).map((file) => `@${file}`);
  }
  if (token.startsWith('#')) {
    return agents
      .filter((agent) => !agent.archived && agent.name.toLowerCase().includes(query))
      .map((agent) => `#${agent.name}`);
  }
  if (token.startsWith('!')) {
    return CONTEXT_CMDS.filter((cmd) => cmd.includes(query)).map((cmd) => `!${cmd}`);
  }
  return [];
}

export interface Completion {
  start: number;
  items: string[];
  index: number;
  token: string;
}

export function completionOf(state: AppState): Completion | null {
  if (state.mode !== 'COMPOSE') return null;
  const token = tokenAt(state.compose.text, state.compose.cursor);
  if (!token) return null;
  const items = suggestions(token.token, state.agents).slice(0, 8);
  if (!items.length) return null;
  const index =
    state.compose.acToken === token.token ? state.compose.acIndex % items.length : 0;
  return { start: token.start, items, index, token: token.token };
}

export interface Metrics {
  elapsedMs: number;
  chords: number;
  perMin: number;
  avgTriage: number | null;
  saved: number;
  keystrokes: number;
  waiting: number;
}

export function metrics(state: AppState): Metrics {
  const elapsedMs = Math.max(0, state.now - state.startedAt);
  const chords = state.actionLog.filter((entry) => entry.type !== 'undo').length;
  const perMin = elapsedMs < 400 ? 0 : chords / (elapsedMs / 60000);
  const avgTriage = state.triageLatencies.length
    ? state.triageLatencies.reduce((sum, value) => sum + value, 0) / state.triageLatencies.length
    : null;
  const saved = state.actionLog.reduce((sum, entry) => sum + (SAVINGS[entry.type] ?? 0), 0);
  return {
    elapsedMs,
    chords,
    perMin,
    avgTriage,
    saved,
    keystrokes: state.keystrokes.length,
    waiting: waitingAgents(state).length,
  };
}

export function sessionSummary(state: AppState): string {
  const stats = metrics(state);
  const counts = new Map<string, number>();
  for (const entry of state.actionLog) {
    const key =
      entry.type === 'snippet' && entry.snippetId ? `snippet ${entry.snippetId}` : entry.type;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, count]) => `${name}×${count}`)
    .join(', ');
  const lines = [
    'agentmux session',
    `practice: ${state.practice}${state.drillId ? ` drill ${state.drillId}` : ''}`,
    `pace: ${state.pace}`,
    `keystrokes: ${stats.keystrokes}`,
    `chords: ${stats.chords}  (${stats.perMin.toFixed(1)}/min)`,
    `estimated keystrokes saved: ${stats.saved}`,
    `avg triage: ${stats.avgTriage == null ? '—' : formatMs(stats.avgTriage)}`,
    `top commands: ${top || '—'}`,
    `notes: ${state.notes.trim() || '(none)'}`,
  ];
  return lines.join('\n');
}

export function formatMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function countOf(log: readonly ActionLogEntry[], type: ActionLogEntry['type']): number {
  return log.filter((entry) => entry.type === type).length;
}

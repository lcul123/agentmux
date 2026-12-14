import { collisionIds, effectivePlace, shortRepo } from '../live/target';
import type { ActionType, AgentNode, AppState, Turn, Zoom } from '../types';

export const CONSTRAINT_CATALOG = [
  'No breaking API changes',
  'Keep p99 < 40ms',
  'No data loss on replay',
  'Ship behind a flag',
  'No read outage',
  'Budget +200ms p99',
];

export function agentById(state: AppState, id: string | null | undefined): AgentNode | undefined {
  if (!id) return undefined;
  return state.agents.find((agent) => agent.id === id);
}

export function childrenOf(state: AppState, id: string): AgentNode[] {
  return state.agents
    .filter((agent) => agent.parentId === id && !agent.archived)
    .sort((a, b) => a.born - b.born);
}

export function ancestorsOf(state: AppState, id: string): AgentNode[] {
  const chain: AgentNode[] = [];
  let current = agentById(state, id);
  while (current?.parentId) {
    const parent = agentById(state, current.parentId);
    if (!parent) break;
    chain.unshift(parent);
    current = parent;
  }
  return chain;
}

export function missionRoot(state: AppState, id: string): AgentNode | undefined {
  let current = agentById(state, id);
  while (current?.parentId) current = agentById(state, current.parentId);
  return current;
}

export function subtreeIds(state: AppState, id: string): string[] {
  const ids = [id];
  for (const child of childrenOf(state, id)) ids.push(...subtreeIds(state, child.id));
  return ids;
}

export function constraintsOf(state: AppState, id: string): string[] {
  const own = agentById(state, id)?.ownConstraints ?? [];
  const inherited = ancestorsOf(state, id).flatMap((agent) => agent.ownConstraints);
  return [...inherited, ...own];
}

export function needsDecision(state: AppState, agent: AgentNode): boolean {
  if (agent.archived || agent.paused) return false;
  if (agent.phase === 'BLOCKED') return true;
  return state.turns.some((turn) => turn.agentId === agent.id && turn.decision && !turn.decision.resolved);
}

export interface TreeRow {
  agent: AgentNode;
  depth: number;
  hasKids: boolean;
  guide: string;
  progressLabel: string;
  groupLabel?: string;
  collision?: boolean;
}

function walk(
  state: AppState,
  node: AgentNode,
  depth: number,
  ancestorLast: boolean[],
  rows: TreeRow[],
  ignoreFold: boolean,
): void {
  const kids = childrenOf(state, node.id);
  const done = kids.filter((child) => child.phase === 'COMPLETE').length;
  rows.push({
    agent: node,
    depth,
    hasKids: kids.length > 0,
    guide: depth === 0 ? '' : guideFor(ancestorLast),
    progressLabel: kids.length > 0 ? `${node.progress}% · ${done}/${kids.length}` : `${node.progress}%`,
    collision: collisionIds(state.agents).has(node.id),
  });
  if (!ignoreFold && node.folded) return;
  kids.forEach((child, index) => {
    walk(state, child, depth + 1, [...ancestorLast, index === kids.length - 1], rows, ignoreFold);
  });
}

function guideFor(flags: boolean[]): string {
  if (flags.length === 0) return '';
  let guide = '';
  for (let i = 0; i < flags.length - 1; i += 1) guide += flags[i] ? '   ' : '│  ';
  guide += flags[flags.length - 1] ? '└─ ' : '├─ ';
  return guide;
}

function groupedRows(state: AppState): TreeRow[] {
  const hits = collisionIds(state.agents);
  const decorated = state.agents
    .filter((agent) => !agent.archived)
    .map((agent) => {
      const place = effectivePlace(state.agents, agent);
      const repo = shortRepo(place.repoUrl) || '(no repo)';
      const branch = place.prUrl ? 'pr' : place.branch || 'default';
      return { agent, repo, branch };
    })
    .sort((a, b) => a.repo.localeCompare(b.repo) || a.branch.localeCompare(b.branch) || (a.agent.slot ?? 99) - (b.agent.slot ?? 99) || a.agent.born - b.agent.born);
  let last = '';
  return decorated.map((row) => {
    const label = `${row.repo} · ${row.branch}`;
    const groupLabel = label === last ? undefined : label;
    last = label;
    const kids = childrenOf(state, row.agent.id);
    const done = kids.filter((child) => child.phase === 'COMPLETE').length;
    return {
      agent: row.agent,
      depth: 0,
      hasKids: false,
      guide: '',
      progressLabel: kids.length > 0 ? `${row.agent.progress}% · ${done}/${kids.length}` : `${row.agent.progress}%`,
      groupLabel,
      collision: hits.has(row.agent.id),
    };
  });
}

function flatRows(state: AppState): TreeRow[] {
  const hits = collisionIds(state.agents);
  return state.agents
    .filter((agent) => !agent.archived)
    .sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99) || a.born - b.born)
    .map((agent) => {
      const kids = childrenOf(state, agent.id);
      const done = kids.filter((child) => child.phase === 'COMPLETE').length;
      return {
        agent,
        depth: 0,
        hasKids: false,
        guide: '',
        progressLabel: kids.length > 0 ? `${agent.progress}% · ${done}/${kids.length}` : `${agent.progress}%`,
        collision: hits.has(agent.id),
      };
    });
}

export function treeRows(state: AppState, ignoreFold = false): TreeRow[] {
  if (!ignoreFold && state.repoGroup === 'repo') return groupedRows(state);
  if (!ignoreFold && state.repoGroup === 'none') return flatRows(state);
  const roots = state.agents
    .filter((agent) => !agent.parentId && !agent.archived)
    .sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99) || a.born - b.born);
  const rows: TreeRow[] = [];
  roots.forEach((root, index) => walk(state, root, 0, [index === roots.length - 1], rows, ignoreFold));
  return rows;
}

export function breadcrumb(state: AppState, id: string): string {
  const names = [...ancestorsOf(state, id).map((agent) => agent.name)];
  const self = agentById(state, id);
  if (self) names.push(self.name);
  return names.join(' › ');
}

export function activeFilter(state: AppState): string {
  return state.mode === 'SEARCH' ? state.search : state.streamFilter;
}

export function visibleTurns(state: AppState): Turn[] {
  const filter = activeFilter(state).trim().toLowerCase();
  return state.turns.filter((turn) => {
    if (turn.agentId !== state.activeAgentId) return false;
    if (turn.level > state.zoom) return false;
    if (!filter) return true;
    return `${turn.title}\n${turn.body}\n${turn.tag ?? ''}`.toLowerCase().includes(filter);
  });
}

export function hiddenByZoom(state: AppState): number {
  return state.turns.filter((turn) => turn.agentId === state.activeAgentId && turn.level > state.zoom).length;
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
  const match = left.match(/(^|\s)([@#^][^\s]*)$/);
  const token = match?.[2];
  if (!token) return null;
  return { start: cursor - token.length, token };
}

export function suggestions(token: string, state: AppState): string[] {
  const query = token.slice(1).toLowerCase();
  if (token.startsWith('@')) {
    return state.agents
      .filter((agent) => !agent.archived && agent.name.toLowerCase().includes(query))
      .map((agent) => `@${agent.name}`)
      .slice(0, 8);
  }
  if (token.startsWith('#')) {
    return state.agents
      .filter((agent) => !agent.parentId && !agent.archived && agent.name.toLowerCase().includes(query))
      .map((agent) => `#${agent.name}`)
      .slice(0, 8);
  }
  if (token.startsWith('^')) {
    const live = state.agents.flatMap((agent) => agent.ownConstraints);
    const pool = [...new Set([...CONSTRAINT_CATALOG, ...live])];
    return pool
      .filter((item) => item.toLowerCase().includes(query))
      .map((item) => `^${item.replace(/\s+/g, '-')}`)
      .slice(0, 8);
  }
  return [];
}

export function completionOf(state: AppState): { start: number; items: string[]; index: number; token: string } | null {
  if (state.mode !== 'COMPOSE') return null;
  const token = tokenAt(state.compose.text, state.compose.cursor);
  if (!token) return null;
  const items = suggestions(token.token, state);
  if (items.length === 0) return null;
  const index = state.compose.acToken === token.token ? state.compose.acIndex % items.length : 0;
  return { start: token.start, items, index, token: token.token };
}

const SAVINGS: Partial<Record<ActionType, number>> = {
  decide: 28,
  steer: 16,
  constraint: 22,
  autonomy: 10,
  pause: 8,
  yank: 12,
  pipe: 36,
  fork: 30,
  mission: 24,
  broadcast: 32,
  'attention-jump': 12,
  'parent-jump': 8,
  'child-jump': 8,
  zoom: 6,
  critique: 14,
  prompt: 8,
};

export function metrics(state: AppState) {
  const elapsedMs = Math.max(0, state.now - state.startedAt);
  const chords = state.actionLog.filter((entry) => entry.type !== 'undo').length;
  const perMin = elapsedMs < 400 ? 0 : chords / (elapsedMs / 60000);
  const avgDecision = state.decisionLatencies.length
    ? state.decisionLatencies.reduce((sum, value) => sum + value, 0) / state.decisionLatencies.length
    : null;
  const saved = state.actionLog.reduce((sum, entry) => sum + (SAVINGS[entry.type] ?? 0), 0);
  const decisions = state.actionLog.filter((entry) => entry.type === 'decide').length;
  const zooms = state.actionLog.filter((entry) => entry.type === 'zoom').length;
  return {
    elapsedMs,
    chords,
    perMin,
    avgDecision,
    saved,
    keystrokes: state.keystrokes.length,
    decisions,
    zooms,
    waiting: state.agents.filter((agent) => needsDecision(state, agent)).length,
  };
}

export function formatMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${(total % 60).toString().padStart(2, '0')}`;
}

export function sessionSummary(state: AppState): string {
  const stats = metrics(state);
  return [
    'agentmux session',
    `practice: ${state.practice}${state.drillId ? ` drill ${state.drillId}` : ''}`,
    `zoom: ${state.zoom}`,
    `pace: ${state.pace}`,
    `keystrokes: ${stats.keystrokes}`,
    `chords: ${stats.chords} (${stats.perMin.toFixed(1)}/min)`,
    `decisions: ${stats.decisions}`,
    `avg decision: ${stats.avgDecision == null ? '—' : formatMs(stats.avgDecision)}`,
    `zoom changes: ${stats.zooms}`,
    `estimated keystrokes saved: ${stats.saved}`,
    `notes: ${state.notes.trim() || '(none)'}`,
  ].join('\n');
}

export function clampZoom(level: number): Zoom {
  if (level <= 1) return 1;
  if (level >= 3) return 3;
  return 2;
}

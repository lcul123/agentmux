import type { ActionLogEntry } from '../types';

export interface DrillObjective {
  id: string;
  label: string;
}

export interface DrillDef {
  id: number;
  title: string;
  brief: string;
  objectives: DrillObjective[];
}

export const DRILLS: DrillDef[] = [
  {
    id: 1,
    title: 'Triage Blitz',
    brief:
      'Three low-risk approvals and one high-risk migration are waiting. Jump with Space, Tab, or ]n. Approve the safe ones with yy (or ya for every low-risk card). Reject the legacy_session drop with n, explain why, and press Enter.',
    objectives: [
      { id: 'jump', label: 'Jump to a waiting agent with Space, Tab, or ]n' },
      { id: 'approve3', label: 'Approve the 3 low-risk cards' },
      { id: 'reject-risk', label: 'Reject the high-risk db-migration drop' },
    ],
  },
  {
    id: 2,
    title: 'Mid-Flight Steer & Snippets',
    brief:
      'auth-refactor is rewriting the store for the third time. Press r, tell it to stop, and send. Then st to run the suite. Move to api-tests with 2 and press . before any other action so the snippet repeats there.',
    objectives: [
      { id: 'steer-auth', label: 'Steer auth-refactor and send it' },
      { id: 'snippet-test', label: 'Fire st (run the full test suite)' },
      { id: 'repeat-test', label: 'Repeat that snippet on a second agent with .' },
    ],
  },
  {
    id: 3,
    title: 'Cross-Agent Piping',
    brief:
      'The schema hunk is focused on db-migration. Yank it with Y, jump to api-tests with 2, and pipe it with pp.',
    objectives: [
      { id: 'yank-schema', label: 'Yank the schema change from db-migration' },
      { id: 'pipe-api', label: 'Pipe that register into api-tests with pp' },
    ],
  },
  {
    id: 4,
    title: 'Fork & Broadcast',
    brief:
      'A diff hunk is focused. Fork a reviewer with ff, then ba and send a broadcast that includes the word “freeze”.',
    objectives: [
      { id: 'fork', label: 'Fork a sub-agent from the focused hunk' },
      { id: 'broadcast-freeze', label: 'Broadcast a freeze directive to every agent' },
    ],
  },
  {
    id: 5,
    title: 'Full Flow',
    brief:
      'The queue is live. Jump to something waiting, approve at least one card, steer or fire a snippet, and approve the incoming flake on api-tests when it lands. Your time, keystrokes, and chords/min are on the clock.',
    objectives: [
      { id: 'd5-jump', label: 'Jump to an agent that needs attention' },
      { id: 'd5-approve', label: 'Approve at least one card' },
      { id: 'd5-verb', label: 'Steer an agent or fire a snippet' },
      { id: 'd5-live', label: 'Approve the live incoming flake' },
    ],
  },
];

function has(log: readonly ActionLogEntry[], type: ActionLogEntry['type']): boolean {
  return log.some((entry) => entry.type === type);
}

export function objectiveMet(id: string, log: readonly ActionLogEntry[]): boolean {
  switch (id) {
    case 'jump':
    case 'd5-jump':
      return has(log, 'attention-jump');
    case 'approve3':
      return log.filter((entry) => entry.type === 'approve' && entry.risk === 'low').length >= 3;
    case 'reject-risk':
      return log.some((entry) => entry.type === 'reject' && entry.agentId === 'db-migration');
    case 'steer-auth':
      return log.some((entry) => entry.type === 'steer' && entry.agentId === 'auth-refactor');
    case 'snippet-test':
      return log.some((entry) => entry.type === 'snippet' && entry.snippetId === 'test');
    case 'repeat-test': {
      const hosts = new Set(
        log.filter((entry) => entry.type === 'snippet' && entry.snippetId === 'test').map((entry) => entry.agentId),
      );
      return log.some(
        (entry) =>
          entry.type === 'repeat' &&
          entry.snippetId === 'test' &&
          entry.agentId !== undefined &&
          [...hosts].some((host) => host !== entry.agentId),
      );
    }
    case 'yank-schema':
      return log.some((entry) => entry.type === 'yank' && entry.agentId === 'db-migration');
    case 'pipe-api':
      return log.some(
        (entry) =>
          entry.type === 'pipe' &&
          entry.targetAgentId === 'api-tests' &&
          entry.sourceAgentId === 'db-migration',
      );
    case 'fork':
      return has(log, 'fork');
    case 'broadcast-freeze':
      return log.some(
        (entry) =>
          entry.type === 'broadcast' &&
          entry.broadcastTarget === 'all' &&
          /freeze/i.test(entry.text ?? ''),
      );
    case 'd5-approve':
      return has(log, 'approve');
    case 'd5-verb':
      return log.some((entry) => entry.type === 'steer' || entry.type === 'snippet');
    case 'd5-live':
      return log.some((entry) => entry.type === 'approve' && entry.liveIncoming);
    default:
      return false;
  }
}

export function drillStatus(drillId: number, log: readonly ActionLogEntry[]) {
  const drill = DRILLS.find((item) => item.id === drillId);
  if (!drill) return { objectives: [], complete: false };
  const objectives = drill.objectives.map((objective) => ({
    ...objective,
    met: objectiveMet(objective.id, log),
  }));
  return { objectives, complete: objectives.every((objective) => objective.met) };
}

export function drillById(id: number): DrillDef | undefined {
  return DRILLS.find((drill) => drill.id === id);
}

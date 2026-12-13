import type { ActionLogEntry } from '../types';
import { constraintsOf } from '../state/view';
import type { AppState } from '../types';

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
    title: 'Decision Triage',
    brief:
      'Three architectural calls are open, one of them inside a folded mission. Space or Tab jumps to the next one and opens its parent. Pick with 1/2/3 or yd. Reject one card with n and send your own direction.',
    objectives: [
      { id: 'jump', label: 'Jump to a decision with Space, Tab, or ]n' },
      { id: 'picks', label: 'Resolve 2 decisions by choosing an option' },
      { id: 'custom', label: 'Reject one card with n and send your own direction' },
    ],
  },
  {
    id: 2,
    title: 'Sub-Agent Tree & Signal Zoom',
    brief:
      'payments-v2 is folded. zo to expand, gc to enter the tree, move to stripe-replay-fuzzer, zr to read its plan, r to steer the 30-day assumption, then gp back to the mission.',
    objectives: [
      { id: 'expand', label: 'Expand payments-v2' },
      { id: 'child', label: 'Jump to a child with gc' },
      { id: 'zoom', label: 'Zoom into reasoning on the fuzzer' },
      { id: 'steer', label: 'Steer stripe-replay-fuzzer' },
      { id: 'parent', label: 'Jump back to payments-v2 with gp' },
    ],
  },
  {
    id: 3,
    title: 'Guardrails & Autonomy',
    brief:
      'payments-v2 is moving with no extra guardrail. ga and send “No breaking API changes” so every sub-agent inherits it. ma to change autonomy. Then pause migration-dry-run with mp.',
    objectives: [
      { id: 'guard', label: 'Add a guardrail that reaches the sub-agents' },
      { id: 'auto', label: 'Cycle autonomy on the mission' },
      { id: 'pause', label: 'Pause the background dry-run' },
    ],
  },
  {
    id: 4,
    title: 'Cross-Mission Context Routing',
    brief:
      'The API contract is focused on payments-v2. Y to yank it, 4 to open zero-downtime-migration, pp to pipe it, then bs and send a scope update to that mission and its sub-agents.',
    objectives: [
      { id: 'yank', label: 'Yank the contract from payments-v2' },
      { id: 'pipe', label: 'Pipe it into zero-downtime-migration' },
      { id: 'broadcast', label: 'Broadcast a scope update to the migration subtree' },
    ],
  },
  {
    id: 5,
    title: 'Fleet Orchestration Flow',
    brief:
      'The fleet is live. Resolve the open replay decision, then catch the eval-gate escalation when it lands. Space finds it. Your decision latency and chords/min stay on the clock.',
    objectives: [
      { id: 'd5-decide', label: 'Resolve at least one decision' },
      { id: 'd5-jump', label: 'Jump to an escalation' },
      { id: 'd5-live', label: 'Resolve the live eval-gate escalation' },
    ],
  },
];

export function objectiveMet(id: string, log: readonly ActionLogEntry[], state?: AppState): boolean {
  switch (id) {
    case 'jump':
    case 'd5-jump':
      return log.some((entry) => entry.type === 'attention-jump');
    case 'picks':
      return log.filter((entry) => entry.type === 'decide' && !entry.custom).length >= 2;
    case 'custom':
      return log.some((entry) => entry.type === 'decide' && entry.custom);
    case 'expand':
      return log.some((entry) => entry.type === 'fold' && entry.agentId === 'payments-v2' && entry.folded === false);
    case 'child':
      return log.some((entry) => entry.type === 'child-jump');
    case 'zoom':
      return log.some(
        (entry) => entry.type === 'zoom' && (entry.level ?? 1) >= 2 && entry.agentId === 'stripe-replay-fuzzer',
      );
    case 'steer':
      return log.some((entry) => entry.type === 'steer' && entry.agentId === 'stripe-replay-fuzzer');
    case 'parent':
      return log.some((entry) => entry.type === 'parent-jump' && entry.agentId === 'payments-v2');
    case 'guard':
      return state
        ? constraintsOf(state, 'idempotency-prover').some((item) => /no breaking api changes/i.test(item)) &&
            constraintsOf(state, 'migration-dry-run').some((item) => /no breaking api changes/i.test(item))
        : log.some((entry) => entry.type === 'constraint' && entry.agentId === 'payments-v2');
    case 'auto':
      return log.some((entry) => entry.type === 'autonomy' && entry.agentId === 'payments-v2');
    case 'pause':
      return log.some((entry) => entry.type === 'pause' && entry.agentId === 'migration-dry-run' && entry.paused);
    case 'yank':
      return log.some((entry) => entry.type === 'yank' && entry.agentId === 'payments-v2');
    case 'pipe':
      return log.some(
        (entry) =>
          entry.type === 'pipe' &&
          entry.sourceAgentId === 'payments-v2' &&
          entry.targetAgentId === 'zero-downtime-migration',
      );
    case 'broadcast':
      return log.some(
        (entry) => entry.type === 'broadcast' && entry.broadcastTarget === 'subtree' && (entry.text ?? '').trim().length > 0,
      );
    case 'd5-decide':
      return log.some((entry) => entry.type === 'decide');
    case 'd5-live':
      return log.some((entry) => entry.type === 'decide' && entry.liveIncoming);
    default:
      return false;
  }
}

export function drillStatus(drillId: number, log: readonly ActionLogEntry[], state?: AppState) {
  const drill = DRILLS.find((item) => item.id === drillId);
  if (!drill) return { objectives: [], complete: false };
  const objectives = drill.objectives.map((objective) => ({
    ...objective,
    met: objectiveMet(objective.id, log, state),
  }));
  return { objectives, complete: objectives.every((objective) => objective.met) };
}

export function drillById(id: number): DrillDef | undefined {
  return DRILLS.find((drill) => drill.id === id);
}

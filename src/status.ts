import type { Autonomy, Pace, Phase, Priority } from './types';

export const PHASE_LABEL: Record<Phase, string> = {
  PLANNING: 'PLANNING',
  DELEGATING: 'DELEGATING',
  EXECUTING: 'EXECUTING',
  VERIFYING: 'VERIFYING',
  DECISION: 'DECISION',
  BLOCKED: 'BLOCKED',
  COMPLETE: 'COMPLETE',
};

export const AUTONOMY_ORDER: Autonomy[] = ['AUTONOMOUS', 'CHECKPOINT', 'COLLABORATIVE'];

export const PRIORITY_ORDER: Priority[] = ['HIGH', 'NORMAL', 'BACKGROUND'];

export function nextAutonomy(value: Autonomy): Autonomy {
  const index = AUTONOMY_ORDER.indexOf(value);
  return AUTONOMY_ORDER[(index + 1) % AUTONOMY_ORDER.length] ?? 'AUTONOMOUS';
}

export function nextPriority(value: Priority): Priority {
  const index = PRIORITY_ORDER.indexOf(value);
  return PRIORITY_ORDER[(index + 1) % PRIORITY_ORDER.length] ?? 'NORMAL';
}

export const PACE_SCALE: Record<Exclude<Pace, 'PAUSED'>, number> = {
  SLOW: 2.6,
  NORMAL: 1,
  CHAOS: 0.32,
};

export const PACE_ORDER: Pace[] = ['SLOW', 'NORMAL', 'CHAOS', 'PAUSED'];

export const ZOOM_LABEL = {
  1: 'SIGNAL',
  2: 'REASONING',
  3: 'TRACE',
} as const;

import type { AgentStatus, Pace } from './types';

export function isWaiting(status: AgentStatus): boolean {
  return status === 'APPROVAL' || status === 'NEEDS_INPUT' || status === 'ERROR';
}

export const STATUS_LABEL: Record<AgentStatus, string> = {
  NEEDS_INPUT: 'NEEDS INPUT',
  APPROVAL: 'APPROVAL',
  RUNNING: 'RUNNING',
  ERROR: 'ERROR',
  DONE: 'DONE',
  IDLE: 'IDLE',
};

export const PACE_SCALE: Record<Exclude<Pace, 'PAUSED'>, number> = {
  SLOW: 2.6,
  NORMAL: 1,
  CHAOS: 0.32,
};

export const PACE_ORDER: Pace[] = ['SLOW', 'NORMAL', 'CHAOS', 'PAUSED'];

export function nextPace(pace: Pace): Pace {
  const i = PACE_ORDER.indexOf(pace);
  return PACE_ORDER[(i + 1) % PACE_ORDER.length] ?? 'NORMAL';
}

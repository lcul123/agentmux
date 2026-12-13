import { describe, expect, it } from 'vitest';
import { constraintsOf, treeRows, visibleTurns } from '../state/view';
import { createInitialState, handleKey, tick } from '../state/reduce';
import { directiveReply } from './respond';
import type { AgentNode } from '../types';

function typeLine(state: ReturnType<typeof createInitialState>, text: string, now: number) {
  let next = state;
  let t = now;
  for (const char of text) {
    next = handleKey(next, char === ' ' ? '<Space>' : char, t);
    t += 1;
  }
  return next;
}

function command(state: ReturnType<typeof createInitialState>, line: string) {
  return handleKey(typeLine(handleKey(state, ':', 1), line, 2), '<CR>', 40);
}

describe('agent replies', () => {
  const agent = {
    id: 'payments-v2',
    name: 'payments-v2',
    goal: 'idempotent writes',
    phase: 'EXECUTING',
    progress: 40,
    intent: 'working',
  } as AgentNode;

  it('steers without pretending to restart the mission', () => {
    const reply = directiveReply(agent, 'STEER', 'stop assuming a 30-day retry window @stripe-replay-fuzzer');
    expect(reply.intent).toContain('30-day');
    expect(reply.turns[0]?.body).toContain('not restarting');
    expect(reply.turns[0]?.body).toContain('@stripe-replay-fuzzer');
  });

  it('names a guardrail as binding on sub-agents', () => {
    const reply = directiveReply(agent, 'CONSTRAINT', 'No breaking API changes');
    expect(reply.turns[0]?.body).toContain('every sub-agent');
    expect(reply.turns[0]?.body).toContain('No breaking API changes');
  });
});

describe('fleet clock', () => {
  it('spawns a sub-agent on its own, sooner in chaos, and not while paused', () => {
    const idle = tick(createInitialState(0), 2000);
    expect(idle.agents.some((agent) => agent.id === 'migration-dry-run')).toBe(false);
    const chaos = tick(command(createInitialState(0), 'pace chaos'), 2000);
    expect(chaos.agents.some((agent) => agent.id === 'migration-dry-run')).toBe(true);
    const paused = tick(command(createInitialState(0), 'pace pause'), 50_000);
    expect(paused.agents.some((agent) => agent.id === 'migration-dry-run')).toBe(false);
  });

  it('drops a mission’s queued spawn when that mission is steered', () => {
    let state = createInitialState(0);
    state = handleKey(state, 'r', 10);
    state = typeLine(state, 'hold the backfill', 20);
    state = handleKey(state, '<CR>', 40);
    state = tick(state, 50_000);
    expect(state.agents.some((agent) => agent.id === 'migration-dry-run')).toBe(false);
    expect(state.turns.some((turn) => turn.body.includes('hold the backfill'))).toBe(true);
  });
});

describe('signal zoom and tree', () => {
  it('hides trace until zoom 3 and folds sub-agents away', () => {
    let state = createInitialState(0);
    state = handleKey(state, '1', 1);
    const hidden = visibleTurns(state).some((turn) => turn.level === 3);
    expect(hidden).toBe(false);
    state = press(state, 'gc', 2);
    expect(state.activeAgentId).toBe('idempotency-prover');
    state = press(state, 'z3', 5);
    expect(state.zoom).toBe(3);
    expect(visibleTurns(state).some((turn) => turn.kind === 'trace')).toBe(true);
    state = press(state, 'gp', 8);
    state = press(state, 'zc', 10);
    expect(treeRows(state).some((row) => row.agent.id === 'idempotency-prover')).toBe(false);
    expect(constraintsOf(state, 'stripe-replay-fuzzer')).toContain('Keep p99 < 40ms');
  });
});

function press(state: ReturnType<typeof createInitialState>, keys: string, now: number) {
  let next = state;
  let t = now;
  for (const key of keys) {
    next = handleKey(next, key, t);
    t += 1;
  }
  return next;
}

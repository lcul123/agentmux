import { describe, expect, it } from 'vitest';
import { createDrillState, handleKey, tick } from '../state/reduce';
import { treeRows } from '../state/view';
import { drillStatus } from './logic';

function press(state: ReturnType<typeof createDrillState>, keys: string, now: number) {
  let next = state;
  let t = now;
  for (const key of keys) {
    next = handleKey(next, key, t);
    t += 1;
  }
  return next;
}

function typeInto(state: ReturnType<typeof createDrillState>, text: string, now: number) {
  let next = state;
  let t = now;
  for (const char of text) {
    next = handleKey(next, char === ' ' ? '<Space>' : char, t);
    t += 1;
  }
  return next;
}

describe('v2 drills', () => {
  it('triages decisions with a jump, two picks, and one custom direction', () => {
    let state = createDrillState(1, 0);
    expect(drillStatus(1, state.actionLog, state).complete).toBe(false);
    state = handleKey(state, '<Space>', 10);
    expect(state.activeAgentId).toBe('realtime-collab');
    state = handleKey(state, '1', 20);
    state = handleKey(state, '<Space>', 30);
    expect(state.activeAgentId).toBe('eval-harness');
    expect(treeRows(state).some((row) => row.agent.id === 'eval-harness')).toBe(true);
    state = handleKey(state, 'n', 40);
    state = typeInto(state, 'ship the audit log and keep the CRDT off the bundle', 50);
    state = handleKey(state, '<CR>', 90);
    state = handleKey(state, '<Space>', 100);
    expect(state.activeAgentId).toBe('payments-v2');
    state = press(state, 'yd', 110);
    expect(state.drillCelebrated).toBe(true);
  });

  it('expands a mission, zooms into a drifting sub-agent, steers it, and returns', () => {
    let state = createDrillState(2, 0);
    expect(treeRows(state).some((row) => row.agent.id === 'stripe-replay-fuzzer')).toBe(false);
    state = press(state, 'zo', 10);
    state = press(state, 'gc', 20);
    state = handleKey(state, 'L', 30);
    expect(state.activeAgentId).toBe('stripe-replay-fuzzer');
    state = press(state, 'zr', 40);
    expect(state.zoom).toBe(2);
    expect(state.turns.some((turn) => turn.title === 'drifting assumption' && turn.level === 2)).toBe(true);
    state = handleKey(state, 'r', 50);
    state = typeInto(state, 'use the documented 3 day window', 60);
    state = handleKey(state, '<CR>', 90);
    state = press(state, 'gp', 100);
    expect(state.activeAgentId).toBe('payments-v2');
    expect(state.drillCelebrated).toBe(true);
  });

  it('propagates a guardrail, changes autonomy, and pauses a background branch', () => {
    let state = createDrillState(3, 0);
    state = press(state, 'ga', 10);
    state = typeInto(state, 'No breaking API changes', 20);
    state = handleKey(state, '<CR>', 50);
    state = press(state, 'ma', 60);
    expect(state.agents.find((agent) => agent.id === 'payments-v2')?.autonomy).toBe('CHECKPOINT');
    expect(state.agents.find((agent) => agent.id === 'idempotency-prover')?.autonomy).toBe('CHECKPOINT');
    state = press(state, 'gc', 70);
    state = handleKey(state, 'L', 80);
    expect(state.activeAgentId).toBe('migration-dry-run');
    state = press(state, 'mp', 90);
    expect(state.agents.find((agent) => agent.id === 'migration-dry-run')?.paused).toBe(true);
    expect(state.drillCelebrated).toBe(true);
  });

  it('yanks a contract, pipes it, and broadcasts to the subtree', () => {
    let state = createDrillState(4, 0);
    state = handleKey(state, 'Y', 10);
    expect(state.registers[0]?.agentId).toBe('payments-v2');
    state = handleKey(state, '4', 20);
    expect(state.activeAgentId).toBe('zero-downtime-migration');
    state = press(state, 'pp', 30);
    state = press(state, 'bs', 40);
    state = typeInto(state, 'scope: idempotency keys are mandatory on writes', 50);
    state = handleKey(state, '<CR>', 90);
    expect(state.turns.some((turn) => turn.agentId === 'dual-write-shadow' && turn.tag === 'BROADCAST')).toBe(true);
    expect(state.drillCelebrated).toBe(true);
  });

  it('resolves a live escalation under a moving fleet', () => {
    let state = createDrillState(5, 0);
    state = handleKey(state, '1', 10);
    state = tick(state, 8000);
    expect(state.turns.some((turn) => turn.liveIncoming)).toBe(true);
    expect(state.agents.some((agent) => agent.id === 'presence-fanout')).toBe(true);
    state = handleKey(state, '<Space>', 8100);
    expect(state.activeAgentId).toBe('search-relevance');
    state = handleKey(state, '2', 8200);
    expect(state.drillCelebrated).toBe(true);
    expect(state.completedAt).not.toBeNull();
  });
});

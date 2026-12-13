import { describe, expect, it } from 'vitest';
import type { ActionLogEntry } from '../types';
import { createDrillState, handleKey, tick } from '../state/reduce';
import { drillStatus, objectiveMet } from './logic';

function entry(partial: Omit<ActionLogEntry, 'at'> & { at?: number }): ActionLogEntry {
  return { at: partial.at ?? 1, ...partial };
}

describe('drill completion', () => {
  it('requires a real attention jump, three low approvals, and the risky rejection', () => {
    expect(objectiveMet('approve3', [entry({ type: 'approve', risk: 'high' })])).toBe(false);
    expect(
      objectiveMet('approve3', [
        entry({ type: 'approve', risk: 'low' }),
        entry({ type: 'approve', risk: 'low' }),
        entry({ type: 'approve', risk: 'low' }),
      ]),
    ).toBe(true);
    expect(objectiveMet('reject-risk', [entry({ type: 'reject', agentId: 'auth-refactor' })])).toBe(false);
    expect(objectiveMet('reject-risk', [entry({ type: 'reject', agentId: 'db-migration' })])).toBe(true);
    const status = drillStatus(1, [
      entry({ type: 'attention-jump' }),
      entry({ type: 'approve', risk: 'low' }),
      entry({ type: 'approve', risk: 'low' }),
      entry({ type: 'approve', risk: 'low' }),
      entry({ type: 'reject', agentId: 'db-migration' }),
    ]);
    expect(status.complete).toBe(true);
  });

  it('does not count a snippet repeated on the same agent', () => {
    const same = [
      entry({ type: 'snippet', snippetId: 'test', agentId: 'auth-refactor' }),
      entry({ type: 'repeat', snippetId: 'test', agentId: 'auth-refactor' }),
    ];
    expect(objectiveMet('repeat-test', same)).toBe(false);
    const other = [
      ...same,
      entry({ type: 'repeat', snippetId: 'test', agentId: 'api-tests' }),
    ];
    expect(objectiveMet('repeat-test', other)).toBe(true);
  });

  it('checks piping, forking, and the freeze broadcast from the log alone', () => {
    expect(
      objectiveMet('pipe-api', [
        entry({ type: 'pipe', targetAgentId: 'api-tests', sourceAgentId: 'ui-perf' }),
      ]),
    ).toBe(false);
    expect(
      drillStatus(3, [
        entry({ type: 'yank', agentId: 'db-migration' }),
        entry({ type: 'pipe', targetAgentId: 'api-tests', sourceAgentId: 'db-migration' }),
      ]).complete,
    ).toBe(true);
    expect(
      drillStatus(4, [
        entry({ type: 'fork' }),
        entry({ type: 'broadcast', broadcastTarget: 'all', text: 'feature freeze now' }),
      ]).complete,
    ).toBe(true);
    expect(
      drillStatus(4, [
        entry({ type: 'fork' }),
        entry({ type: 'broadcast', broadcastTarget: 'running', text: 'feature freeze now' }),
      ]).complete,
    ).toBe(false);
  });
});

describe('drill playthroughs', () => {
  it('clears triage blitz with Space, ya, and a rejection', () => {
    let state = createDrillState(1, 0);
    expect(drillStatus(1, state.actionLog).complete).toBe(false);
    state = handleKey(state, '<Space>', 10);
    state = press(state, 'ya', 20);
    state = handleKey(state, '<Space>', 30);
    expect(state.activeAgentId).toBe('db-migration');
    state = handleKey(state, 'n', 40);
    expect(state.mode).toBe('COMPOSE');
    expect(state.compose.tag).toBe('REJECT');
    state = typeInto(state, 'drops a live column', 50);
    state = handleKey(state, '<CR>', 80);
    expect(state.drillCelebrated).toBe(true);
    expect(state.agents.find((agent) => agent.id === 'db-migration')?.status).not.toBe('APPROVAL');
    expect(
      state.agents.filter((agent) => agent.status === 'APPROVAL' && agent.id !== 'db-migration'),
    ).toHaveLength(0);
  });

  it('steers, fires st, and repeats it on the second agent', () => {
    let state = createDrillState(2, 0);
    state = handleKey(state, 'r', 10);
    state = typeInto(state, 'stop the rewrite', 20);
    state = handleKey(state, '<CR>', 40);
    expect(state.turns.some((turn) => turn.body.includes('stop the rewrite'))).toBe(true);
    state = press(state, 'st', 50);
    state = handleKey(state, '2', 70);
    state = handleKey(state, '.', 80);
    expect(state.drillCelebrated).toBe(true);
    expect(state.actionLog.filter((item) => item.type === 'snippet' && item.snippetId === 'test')).toHaveLength(2);
  });

  it('yanks the schema hunk and pipes it to api-tests', () => {
    let state = createDrillState(3, 0);
    expect(state.activeAgentId).toBe('db-migration');
    state = handleKey(state, 'Y', 10);
    expect(state.registers[0]?.agentId).toBe('db-migration');
    state = handleKey(state, '2', 20);
    expect(state.activeAgentId).toBe('api-tests');
    state = press(state, 'pp', 30);
    expect(state.drillCelebrated).toBe(true);
    expect(state.turns.some((turn) => turn.agentId === 'api-tests' && turn.tag === 'PIPE')).toBe(true);
  });

  it('forks a reviewer and broadcasts a freeze', () => {
    let state = createDrillState(4, 0);
    const before = state.agents.length;
    state = press(state, 'ff', 10);
    expect(state.agents.length).toBe(before + 1);
    state = press(state, 'ba', 20);
    expect(state.mode).toBe('COMPOSE');
    expect(state.compose.broadcastTarget).toBe('all');
    state = typeInto(state, 'feature freeze now', 30);
    state = handleKey(state, '<CR>', 60);
    expect(state.drillCelebrated).toBe(true);
    expect(state.agents.every((agent) => agent.status === 'IDLE')).toBe(true);
  });

  it('finishes the live full-flow drill', () => {
    let state = createDrillState(5, 0);
    state = handleKey(state, '<Space>', 10);
    state = handleKey(state, '1', 20);
    state = press(state, 'yy', 30);
    state = press(state, 'st', 40);
    state = tick(state, 8000);
    expect(state.turns.some((turn) => turn.liveIncoming)).toBe(true);
    state = handleKey(state, '2', 8100);
    state = press(state, 'yy', 8200);
    expect(state.drillCelebrated).toBe(true);
    expect(state.completedAt).toBe(8201);
  });
});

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

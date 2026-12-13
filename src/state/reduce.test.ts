import { describe, expect, it } from 'vitest';
import { parseCommand } from './command';
import { completionOf } from './view';
import { createInitialState, handleKey, reducer } from './reduce';

function press(state: ReturnType<typeof createInitialState>, keys: string, now: number) {
  let next = state;
  let t = now;
  for (const key of keys) {
    next = handleKey(next, key, t);
    t += 1;
  }
  return next;
}

function typeInto(state: ReturnType<typeof createInitialState>, text: string, now: number) {
  let next = state;
  let t = now;
  for (const char of text) {
    next = handleKey(next, char === ' ' ? '<Space>' : char, t);
    t += 1;
  }
  return next;
}

describe('orchestration state', () => {
  it('picks a recommended decision with yd and undoes it', () => {
    let state = createInitialState(0);
    state = handleKey(state, '2', 1);
    expect(state.activeAgentId).toBe('realtime-collab');
    const open = state.turns.find((turn) => turn.agentId === 'realtime-collab' && turn.decision && !turn.decision.resolved);
    expect(state.focusTurnId).toBe(open?.id);
    state = press(state, 'yd', 10);
    expect(state.agents.find((agent) => agent.id === 'realtime-collab')?.phase).toBe('EXECUTING');
    expect(state.turns.find((turn) => turn.id === open?.id)?.decision?.resolved?.title).toMatch(/Last-write-wins/);
    state = handleKey(state, 'u', 20);
    expect(state.turns.find((turn) => turn.id === open?.id)?.decision?.resolved).toBeUndefined();
    expect(state.agents.find((agent) => agent.id === 'realtime-collab')?.phase).toBe('DECISION');
  });

  it('rejects the menu with n and only locks a direction on send', () => {
    let state = handleKey(createInitialState(0), '2', 1);
    state = handleKey(state, 'n', 2);
    expect(state.mode).toBe('COMPOSE');
    expect(state.compose.tag).toBe('DIRECTION');
    state = handleKey(state, '<Esc>', 3);
    expect(state.turns.some((turn) => turn.agentId === 'realtime-collab' && turn.decision && !turn.decision.resolved)).toBe(true);
    state = handleKey(state, 'n', 4);
    state = typeInto(state, 'per-field CRDT behind a flag', 5);
    state = handleKey(state, '<CR>', 40);
    expect(state.actionLog.some((entry) => entry.type === 'decide' && entry.custom)).toBe(true);
  });

  it('completes #mission tokens and opens a mission from the command line', () => {
    let state = handleKey(createInitialState(0), 'i', 1);
    state = typeInto(state, '#pay', 2);
    expect(completionOf(state)?.items).toContain('#payments-v2');
    state = handleKey(state, '<Tab>', 8);
    expect(state.compose.text.startsWith('#payments-v2')).toBe(true);
    state = handleKey(state, '<Esc>', 9);
    state = handleKey(typeInto(handleKey(state, ':', 10), 'mission checkout rebuild', 11), '<CR>', 40);
    expect(state.agents.some((agent) => agent.name === 'checkout-rebuild' && agent.slot === 5)).toBe(true);
    expect(parseCommand('zoom 2')).toEqual({ type: 'zoom', level: 2 });
    expect(parseCommand('pace chaos')).toEqual({ type: 'pace', pace: 'CHAOS' });
  });

  it('asks for a key when live mode is not configured and can return to the sim', () => {
    let state = reducer(createInitialState(0), { type: 'HEALTH', configured: false, defaultRepo: null });
    state = handleKey(state, ':', 1);
    state = typeInto(state, 'mode live', 2);
    state = handleKey(state, '<CR>', 20);
    expect(state.fleetSource).toBe('LIVE');
    expect(state.setupGuide).toBe(true);
    expect(state.pendingLive?.requests[0]?.path).toBe('/api/live/fleet');
    state = reducer(state, { type: 'LIVE_DONE', id: state.pendingLive?.id ?? '', ok: true, message: 'refresh fleet ok', now: 30 });
    state = handleKey(state, ':', 40);
    state = typeInto(state, 'mode sim', 41);
    state = handleKey(state, '<CR>', 60);
    expect(state.fleetSource).toBe('SIM');
    expect(state.agents.some((agent) => agent.id === 'payments-v2')).toBe(true);
  });

  it('cycles the drawer from a resolved z chord', () => {
    let state = createInitialState(0);
    expect(state.drawerTab).toBe('pulse');
    state = handleKey(state, 'z', 1);
    expect(state.pendingKeys).toEqual(['z']);
    state = reducer(state, { type: 'RESOLVE_PENDING', now: 2 });
    expect(state.drawerTab).toBe('registers');
  });
});

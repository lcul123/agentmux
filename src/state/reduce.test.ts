import { describe, expect, it } from 'vitest';
import { completionOf } from './view';
import { parseCommand } from './command';
import { createInitialState, handleKey, reducer } from './reduce';

describe('modal state', () => {
  it('approves the focused card, then undoes it', () => {
    let state = createInitialState(0);
    const approval = state.turns.find(
      (turn) => turn.agentId === 'auth-refactor' && turn.approval && !turn.approval.resolved,
    );
    expect(state.focusTurnId).toBe(approval?.id);
    state = press(state, 'yy', 10);
    expect(state.agents.find((agent) => agent.id === 'auth-refactor')?.status).toBe('RUNNING');
    expect(state.turns.some((turn) => turn.title === 'approved')).toBe(true);
    state = handleKey(state, 'u', 30);
    const restored = state.turns.find((turn) => turn.id === approval?.id);
    expect(restored?.approval?.resolved).toBeUndefined();
    expect(state.agents.find((agent) => agent.id === 'auth-refactor')?.status).toBe('APPROVAL');
    expect(state.turns.some((turn) => turn.title === 'approved')).toBe(false);
  });

  it('rejects into compose and only resolves the card when the reason is sent', () => {
    let state = createInitialState(0);
    state = handleKey(state, 'n', 10);
    expect(state.mode).toBe('COMPOSE');
    expect(state.compose.tag).toBe('REJECT');
    state = handleKey(state, '<Esc>', 20);
    expect(state.mode).toBe('NORMAL');
    expect(
      state.turns.some((turn) => turn.agentId === 'auth-refactor' && turn.approval && !turn.approval.resolved),
    ).toBe(true);
    state = handleKey(state, 'n', 30);
    state = typeInto(state, 'too broad', 40);
    state = handleKey(state, '<CR>', 60);
    expect(state.mode).toBe('NORMAL');
    expect(state.actionLog.some((entry) => entry.type === 'reject')).toBe(true);
    expect(state.turns.some((turn) => turn.body.includes('too broad'))).toBe(true);
  });

  it('clears a pending chord on escape and opens compose with i', () => {
    let state = handleKey(createInitialState(0), 'y', 1);
    expect(state.pendingKeys).toEqual(['y']);
    expect(state.whichKey?.length).toBeGreaterThan(0);
    state = handleKey(state, '<Esc>', 2);
    expect(state.pendingKeys).toEqual([]);
    expect(state.mode).toBe('NORMAL');
    state = handleKey(state, 'i', 3);
    expect(state.mode).toBe('COMPOSE');
    expect(state.compose.tag).toBe('PROMPT');
    state = typeInto(state, 'ship @auth.ts', 4);
    state = handleKey(state, '<CR>', 20);
    expect(state.turns.some((turn) => turn.body.includes('Opening @auth.ts'))).toBe(true);
  });

  it('jumps with o after send and stops a running agent', () => {
    let state = createInitialState(0);
    state = handleKey(state, 'o', 5);
    state = typeInto(state, 'expiry only', 6);
    state = handleKey(state, '<CR>', 20);
    expect(state.mode).toBe('NORMAL');
    expect(state.activeAgentId).not.toBe('auth-refactor');
    expect(state.actionLog.some((entry) => entry.type === 'attention-jump')).toBe(true);
    state = handleKey(state, '2', 30);
    expect(state.agents.find((agent) => agent.id === 'api-tests')?.status).toBe('RUNNING');
    state = handleKey(state, 'x', 40);
    expect(state.agents.find((agent) => agent.id === 'api-tests')?.status).toBe('IDLE');
    state = handleKey(state, 'u', 50);
    expect(state.agents.find((agent) => agent.id === 'api-tests')?.status).toBe('RUNNING');
  });

  it('toggles the diff drawer on the ambiguous d chord', () => {
    let state = createInitialState(0);
    expect(state.drawerOpen).toBe(true);
    state = handleKey(state, 'd', 1);
    state = reducer(state, { type: 'RESOLVE_PENDING', now: 2 });
    expect(state.drawerOpen).toBe(false);
    state = handleKey(state, 'u', 3);
    expect(state.drawerOpen).toBe(true);
    state = press(state, 'dd', 4);
    expect(state.drawerOpen).toBe(false);
  });

  it('completes @file tokens and parses commands', () => {
    let state = handleKey(createInitialState(0), 'i', 1);
    state = typeInto(state, '@au', 2);
    const completion = completionOf(state);
    expect(completion?.items).toContain('@auth.ts');
    state = handleKey(state, '<Tab>', 8);
    expect(state.compose.text.startsWith('@auth.ts')).toBe(true);
    expect(parseCommand('pace chaos')).toEqual({ type: 'pace', pace: 'CHAOS' });
    expect(parseCommand('drill 3')).toEqual({ type: 'drill', id: 3 });
    expect(parseCommand('drill 9').type).toBe('error');
    expect(parseCommand('nope').type).toBe('error');
    state = handleKey(state, '<Esc>', 9);
    state = typeCommand(state, 'spawn Reviewer Bot');
    expect(state.agents.some((agent) => agent.name === 'reviewer-bot')).toBe(true);
    expect(state.activeAgentId).toBe('reviewer-bot');
  });

  it('yanks, repeats a snippet, and searches the stream', () => {
    let state = createInitialState(0);
    state = handleKey(state, 'Y', 1);
    expect(state.registers).toHaveLength(1);
    state = press(state, 'st', 2);
    const first = state.lastRepeatable;
    expect(first).toEqual({ type: 'snippet', id: 'test' });
    state = handleKey(state, '2', 10);
    state = handleKey(state, '.', 11);
    expect(state.actionLog.filter((entry) => entry.type === 'repeat')).toHaveLength(1);
    expect(state.turns.filter((turn) => turn.tag === 'SNIPPET').length).toBeGreaterThanOrEqual(2);
    state = handleKey(state, '/', 20);
    state = typeInto(state, 'expiry', 21);
    state = handleKey(state, '<CR>', 30);
    expect(state.mode).toBe('NORMAL');
    expect(state.streamFilter).toBe('expiry');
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

function typeInto(state: ReturnType<typeof createInitialState>, text: string, now: number) {
  let next = state;
  let t = now;
  for (const char of text) {
    next = handleKey(next, char === ' ' ? '<Space>' : char, t);
    t += 1;
  }
  return next;
}

function typeCommand(state: ReturnType<typeof createInitialState>, line: string) {
  return handleKey(typeInto(handleKey(state, ':', 1), line, 2), '<CR>', 40);
}

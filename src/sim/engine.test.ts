import { describe, expect, it } from 'vitest';
import type { Agent } from '../types';
import { createInitialState, handleKey, tick } from '../state/reduce';
import { approvalReply, broadcastReply, directiveReply, snippetReply } from './respond';

function agent(partial: Partial<Agent> & Pick<Agent, 'id' | 'name' | 'status' | 'task'>): Agent {
  return {
    slot: 1,
    role: 'test',
    activity: 'idle',
    unread: 0,
    archived: false,
    epoch: 0,
    pendingQuestion: null,
    attentionSince: null,
    ...partial,
  };
}

describe('simulation replies', () => {
  it('quotes tokens and the pending question when answering', () => {
    const ui = agent({
      id: 'ui-perf',
      name: 'ui-perf',
      status: 'NEEDS_INPUT',
      task: 'virtualize the agent stream',
      pendingQuestion: 'Should session refresh tokens rotate on every request or only on expiry?',
    });
    const reply = directiveReply(ui, 'PROMPT', 'only on expiry — see @auth.ts and #api-tests !test');
    expect(reply.status).toBe('RUNNING');
    expect(reply.pendingQuestion).toBeNull();
    const body = reply.turns[0]?.body ?? '';
    expect(body).toContain('only on expiry');
    expect(body).toContain('@auth.ts');
    expect(body).toContain('#api-tests');
    expect(body).toContain('!test');
    expect(body).toContain('rotate on every request or only on expiry');
  });

  it('pivots a running agent on a steer and revises after a rejection', () => {
    const auth = agent({
      id: 'auth-refactor',
      name: 'auth-refactor',
      status: 'RUNNING',
      task: 'refresh-token rotation',
    });
    const steer = directiveReply(auth, 'STEER', 'stop rewriting the store');
    expect(steer.status).toBe('RUNNING');
    expect(steer.activity).toContain('stop rewriting');
    expect(steer.turns[0]?.body).toContain('stop rewriting the store');
    const reject = directiveReply(auth, 'REJECT', 'that drops a live column');
    expect(reject.turns[0]?.body).toContain('Rejection noted');
    expect(reject.turns[0]?.body).toContain('live column');
    expect(reject.status).toBe('RUNNING');
  });

  it('turns snippets and approvals into the next concrete state', () => {
    const api = agent({ id: 'api-tests', name: 'api-tests', status: 'RUNNING', task: 'coverage' });
    const suite = snippetReply(api, 'test');
    expect(suite.status).toBe('APPROVAL');
    expect(suite.turns.some((turn) => turn.body.includes('full test suite'))).toBe(true);
    expect(suite.turns.some((turn) => turn.approval?.risk === 'low')).toBe(true);
    const plan = snippetReply(api, 'plan');
    expect(plan.status).toBe('NEEDS_INPUT');
    expect(plan.turns[0]?.body).toContain('1. Pin the invariant');
    const approved = approvalReply(api, {
      id: 't',
      agentId: api.id,
      kind: 'approval',
      title: 'hunk',
      body: 'body',
      from: 'agent',
      at: 0,
      approval: { risk: 'high', summary: 'drop users.legacy_session' },
      diff: { file: 'migrations/004_sessions.sql', header: '@@', lines: [] },
    });
    expect(approved.turns[0]?.body).toContain('high-risk');
    expect(approved.status).toBe('RUNNING');
  });

  it('freezes every agent that hears a freeze broadcast', () => {
    const running = agent({ id: 'api-tests', name: 'api-tests', status: 'RUNNING', task: 'coverage' });
    const frozen = broadcastReply(running, 'feature freeze — no new edits');
    expect(frozen.status).toBe('IDLE');
    expect(frozen.activity).toContain('frozen');
    const ack = broadcastReply(running, 'use the expiry rule');
    expect(ack.status).toBe('RUNNING');
  });
});

describe('simulation clock', () => {
  it('emits a scripted beat in normal pace and sooner in chaos', () => {
    const slow = tick(createInitialState(0), 2000);
    expect(slow.turns.some((turn) => turn.title === 'expiry fixture compiled')).toBe(false);
    const chaos = handleKey(createInitialState(0), ':', 1);
    const typed = handleKey(typeLine(chaos, 'pace chaos', 2), '<CR>', 30);
    const fired = tick(typed, 2000);
    expect(fired.pace).toBe('CHAOS');
    expect(fired.turns.some((turn) => turn.title === 'expiry fixture compiled')).toBe(true);
  });

  it('does not advance while paused', () => {
    let state = typeCommand(createInitialState(0), 'pace pause');
    const before = state.turns.length;
    state = tick(state, 50_000);
    expect(state.pace).toBe('PAUSED');
    expect(state.turns).toHaveLength(before);
  });

  it('cancels ambient beats when the agent is steered', () => {
    let state = createInitialState(0);
    state = handleKey(state, '2', 10);
    state = handleKey(state, 'r', 20);
    state = typeLine(state, 'stop expanding fixtures', 30);
    state = handleKey(state, '<CR>', 40);
    state = tick(state, 50_000);
    expect(state.turns.some((turn) => turn.title === 'expiry fixture compiled')).toBe(false);
    expect(state.turns.some((turn) => turn.body.includes('stop expanding fixtures'))).toBe(true);
    expect(state.agents.find((agent) => agent.id === 'api-tests')?.status).toBe('RUNNING');
  });
});

function typeLine(state: ReturnType<typeof createInitialState>, text: string, now: number) {
  let next = state;
  let t = now;
  for (const char of text) {
    next = handleKey(next, char === ' ' ? '<Space>' : char, t);
    t += 1;
  }
  return next;
}

function typeCommand(state: ReturnType<typeof createInitialState>, line: string) {
  return handleKey(typeLine(handleKey(state, ':', 1), line, 2), '<CR>', 50);
}

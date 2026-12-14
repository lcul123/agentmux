import { describe, expect, it } from 'vitest';
import { collisionIds } from '../live/target';
import { parseCommand } from './command';
import { completionOf, treeRows } from './view';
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

function command(state: ReturnType<typeof createInitialState>, line: string) {
  return handleKey(typeInto(handleKey(state, ':', 1), line, 2), '<CR>', 30);
}

function liveFleet() {
  let state = reducer(createInitialState(0), { type: 'HEALTH', configured: true, defaultRepo: 'https://github.com/lcul123/agentmux' });
  state = command(state, 'mode live');
  return reducer(state, {
    type: 'LIVE_DONE',
    id: state.pendingLive?.id ?? '',
    ok: true,
    message: 'refresh fleet ok',
    now: 40,
  });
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

  it('launches a cloud agent from :mission and :spawn instead of a local node', () => {
    let state = liveFleet();
    const before = state.agents.map((agent) => agent.id);
    state = command(state, 'mission set up a simple browser tic tac toe game');
    expect(state.agents.map((agent) => agent.id)).toEqual(before);
    expect(state.pendingLive?.requests[0]).toEqual({
      method: 'POST',
      path: '/api/live/agents',
      body: { prompt: 'set up a simple browser tic tac toe game', repo: 'https://github.com/lcul123/haul-tix', branch: 'main' },
    });
    expect(state.pendingLive?.label).toContain('lcul123/haul-tix');
    state = reducer(state, { type: 'LIVE_DONE', id: state.pendingLive?.id ?? '', ok: false, message: 'live 400 validation_error repos url required', now: 50 });
    expect(state.statusMessage).toBe('live 400 validation_error repos url required');
    expect(state.agents.map((agent) => agent.id)).toEqual(before);
    state = command(state, 'spawn add a scoreboard');
    expect(state.pendingLive?.label).toContain('launch cloud agent');
    expect(state.agents.some((agent) => agent.name.includes('scoreboard'))).toBe(false);
  });

  it('turns the first direction on a placeholder into the launch prompt', () => {
    let state = liveFleet();
    state = {
      ...state,
      defaultRepo: null,
      pendingLive: null,
      activeAgentId: 'local-mission',
      focusTurnId: 'local-turn',
      agents: [
        ...state.agents,
        {
          id: 'local-mission',
          slot: 10,
          parentId: null,
          name: 'set-up-a-simple-browser-tic-',
          goal: 'set up a simple browser tic tac toe game',
          phase: 'PLANNING',
          progress: 0,
          intent: 'awaiting direction',
          autonomy: 'COLLABORATIVE',
          priority: 'NORMAL',
          paused: false,
          archived: false,
          folded: false,
          ownConstraints: [],
          attentionSince: null,
          epoch: 0,
          born: 99,
        },
      ],
      turns: [
        ...state.turns,
        {
          id: 'local-turn',
          agentId: 'local-mission',
          level: 1,
          kind: 'system',
          title: 'mission opened',
          body: 'set-up-a-simple-browser-tic- is a top-level mission. Direct it with i.',
          from: 'system',
          at: 1,
        },
      ],
    };
    state = handleKey(state, 'i', 10);
    state = typeInto(state, 'set up a simple browser tic tac toe game', 11);
    state = handleKey(state, '<CR>', 80);
    expect(state.pendingLive?.replaceAgentId).toBe('local-mission');
    expect(state.pendingLive?.requests[0]?.body).toEqual({ prompt: 'set up a simple browser tic tac toe game' });
    state = reducer(state, {
      type: 'LIVE_DONE',
      id: state.pendingLive?.id ?? '',
      ok: true,
      message: 'launch cloud agent ok',
      now: 90,
      launched: { replaceId: 'local-mission', id: 'bc-tic', name: 'Tic tac toe', status: 'ACTIVE', latestRunId: 'run-tic' },
    });
    expect(state.agents.some((agent) => agent.id === 'local-mission')).toBe(false);
    expect(state.agents.find((agent) => agent.id === 'bc-tic')).toMatchObject({ origin: 'agent', externalId: 'bc-tic', latestRunId: 'run-tic', phase: 'EXECUTING' });
    expect(state.activeAgentId).toBe('bc-tic');
  });

  it('resolves an inline repo, blocks one the Cursor app cannot access, and honors none', () => {
    let state = liveFleet();
    state = {
      ...state,
      pendingLive: null,
      knownRepos: [{ owner: 'lcul123', name: 'haul-tix', repository: 'https://github.com/lcul123/haul-tix', granted: true }],
    };
    state = command(state, 'mission haul-tix@feature/login +pr add rate limiting');
    expect(state.pendingLive?.requests[0]?.body).toEqual({
      prompt: 'add rate limiting',
      repo: 'https://github.com/lcul123/haul-tix',
      branch: 'feature/login',
      autoCreatePR: true,
    });
    state = reducer(state, { type: 'LIVE_DONE', id: state.pendingLive?.id ?? '', ok: true, message: 'ok', now: 60 });
    state = command(state, 'mission lcul123/agentmux fix the tic tac toe AI');
    expect(state.pendingLive).toBeNull();
    expect(state.statusMessage).toContain('https://github.com/settings/installations');
    state = command(state, 'mission none build a tic tac toe game');
    expect(state.pendingLive?.requests[0]?.body).toEqual({ prompt: 'build a tic tac toe game' });
  });

  it('groups the fleet by repo and flags a same-branch collision', () => {
    let state = command(createInitialState(0), 'group repo');
    expect(state.repoGroup).toBe('repo');
    const rows = treeRows(state);
    const labels = rows.map((row) => row.groupLabel).filter(Boolean);
    expect(labels[0]).toContain('agentmux');
    expect(labels.some((label) => label?.includes('haul-tix') && label.includes('main'))).toBe(true);
    expect(labels.some((label) => label?.includes('feature/presence'))).toBe(true);
    expect(collisionIds(state.agents)).toEqual(new Set(['payments-v2', 'stripe-replay-fuzzer']));
    expect(rows.find((row) => row.agent.id === 'payments-v2')?.collision).toBe(true);
  });

  it('queues :repo new and shows the token guide from the server response', () => {
    let state = command(liveFleet(), 'repo new tic-tac-toe --private --launch set up a simple browser tic tac toe game');
    expect(state.pendingLive?.requests[0]).toEqual({
      method: 'POST',
      path: '/api/github/repos',
      body: { name: 'tic-tac-toe', private: true, launch: 'set up a simple browser tic tac toe game' },
    });
    state = reducer(state, {
      type: 'LIVE_DONE',
      id: state.pendingLive?.id ?? '',
      ok: true,
      message: 'GITHUB_TOKEN is not set · see the guide',
      now: 70,
      repoSetup: 'GITHUB_TOKEN is not set. Create a classic personal access token with the repo scope.',
    });
    expect(state.repoSetup).toContain('GITHUB_TOKEN is not set');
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

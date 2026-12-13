import { isWaiting } from '../status';
import type { Agent, AgentStatus, Turn, TurnDraft, WorldSeed } from '../types';
import { AUTH_DIFF, DROP_DIFF, LIST_DIFF, SCHEMA_DIFF, TEST_DIFF } from './diffs';
import { T } from './text';

interface Bag {
  id: () => string;
  nextId: () => number;
  turns: Turn[];
  add: (agentId: string, draft: TurnDraft, at: number) => Turn;
}

function bag(): Bag {
  let n = 1;
  const turns: Turn[] = [];
  return {
    id: () => `id${n++}`,
    nextId: () => n,
    turns,
    add: (agentId, draft, at) => {
      const turn: Turn = { ...draft, id: `id${n++}`, agentId, at };
      turns.push(turn);
      return turn;
    },
  };
}

function makeAgent(
  partial: Pick<Agent, 'id' | 'slot' | 'name' | 'role' | 'status' | 'activity' | 'task'> &
    Partial<Agent>,
  now: number,
  active: boolean,
): Agent {
  const waiting = isWaiting(partial.status);
  return {
    unread: waiting && !active ? 1 : 0,
    archived: false,
    epoch: 0,
    pendingQuestion: null,
    attentionSince: waiting ? now : null,
    ...partial,
  };
}

function seed(
  agents: Agent[],
  b: Bag,
  activeAgentId: string,
  focusTurnId: string | null,
  pace: WorldSeed['pace'],
): WorldSeed {
  return {
    agents,
    turns: b.turns,
    scheduled: [],
    activeAgentId,
    focusTurnId,
    nextId: b.nextId(),
    pace,
  };
}

export function buildFreeplay(now: number): WorldSeed {
  const b = bag();
  const t0 = now - 50_000;

  const auth = makeAgent(
    {
      id: 'auth-refactor',
      slot: 1,
      name: 'auth-refactor',
      role: 'session tokens',
      status: 'APPROVAL',
      activity: 'awaiting approval · rotate every request',
      task: 'refresh-token rotation',
    },
    now,
    true,
  );
  b.add(
    auth.id,
    T({
      kind: 'status',
      title: 'branch',
      body: 'Checked out refresh-rotation. The helper currently rotates only after expiry.',
    }),
    t0,
  );
  b.add(
    auth.id,
    T({
      kind: 'status',
      title: 'reading auth.ts',
      body: 'issue() is the only writer of the refresh token. Callers assume the token is stable until expiry.',
    }),
    t0 + 4000,
  );
  const authApproval = b.add(
    auth.id,
    T({
      kind: 'approval',
      title: 'rotate on every request',
      body: 'I rewrote rotate() so every authenticated request mints a new refresh token. Approving this changes the contract api-tests is coding against.',
      diff: AUTH_DIFF,
      approval: { risk: 'low', summary: 'rotate refresh tokens on every authenticated request' },
    }),
    t0 + 8000,
  );

  const api = makeAgent(
    {
      id: 'api-tests',
      slot: 2,
      name: 'api-tests',
      role: 'integration tests',
      status: 'RUNNING',
      activity: 'writing the expiry assertion',
      task: 'session refresh coverage',
    },
    now,
    false,
  );
  b.add(
    api.id,
    T({
      kind: 'status',
      title: 'spec scaffold',
      body: 'Added session.refresh.spec.ts. Covering expiry, reuse, and a revoked session.',
    }),
    t0 + 2000,
  );
  b.add(
    api.id,
    T({
      kind: 'test',
      title: 'focused file',
      body: 'session.refresh.spec.ts  6 passed, 0 failed. The suite does not yet pin “rotate only on expiry”.',
      test: { name: 'session.refresh.spec.ts', passed: 6, failed: 0, detail: 'scaffold green' },
    }),
    t0 + 7000,
  );

  const ui = makeAgent(
    {
      id: 'ui-perf',
      slot: 3,
      name: 'ui-perf',
      role: 'stream rendering',
      status: 'NEEDS_INPUT',
      activity: 'blocked on the rotation rule',
      task: 'virtualize the agent stream',
      pendingQuestion:
        'Should session refresh tokens rotate on every request or only on expiry?',
    },
    now,
    false,
  );
  b.add(
    ui.id,
    T({
      kind: 'status',
      title: 'profile',
      body: 'The stream re-renders every token churn. Virtualizing the list is pointless if auth rotates on each request.',
    }),
    t0 + 3000,
  );
  b.add(
    ui.id,
    T({
      kind: 'question',
      title: 'rotation rule',
      body: 'Should session refresh tokens rotate on every request or only on expiry? auth-refactor’s diff assumes every request, and that will thrash the list.',
    }),
    t0 + 9000,
  );

  const db = makeAgent(
    {
      id: 'db-migration',
      slot: 4,
      name: 'db-migration',
      role: 'schema',
      status: 'ERROR',
      activity: 'migration 004 failed on legacy_session',
      task: 'sessions.refresh_expires_at',
    },
    now,
    false,
  );
  b.add(
    db.id,
    T({
      kind: 'error',
      title: 'migration 004 failed',
      body: 'ERROR: update or delete on table "users" violates check constraint "sessions_legacy_session_fkey"\nThe new column is in place. The destructive follow-up is not.',
    }),
    t0 + 5000,
  );
  b.add(
    db.id,
    T({
      kind: 'approval',
      title: 'drop legacy_session',
      body: 'Proposed fix drops users.legacy_session so the constraint goes away. Readers in production still select that column.',
      diff: DROP_DIFF,
      approval: { risk: 'high', summary: 'drop users.legacy_session in this migration' },
    }),
    t0 + 10000,
  );

  const pr = makeAgent(
    {
      id: 'pr-reviewer',
      slot: 5,
      name: 'pr-reviewer',
      role: 'review',
      status: 'DONE',
      activity: 'review posted · waiting for the rotation call',
      task: 'PR summary',
    },
    now,
    false,
  );
  b.add(
    pr.id,
    T({
      kind: 'reply',
      title: 'review',
      body: 'Not ready to merge. The rotation rule is undecided, migration 004 is red, and the new spec does not lock the invariant. I am done until the decision lands.',
    }),
    t0 + 11000,
  );

  const world = seed([auth, api, ui, db, pr], b, auth.id, authApproval.id, 'NORMAL');
  const sched = b.id.bind(b);
  world.scheduled = [
    {
      id: sched(),
      agentId: api.id,
      createdAt: now,
      delayMs: 4500,
      epoch: 0,
      sticky: false,
      fired: false,
      activity: 'compiling expiry fixtures',
      turn: T({
        kind: 'status',
        title: 'expiry fixture compiled',
        body: 'Wrote the arrange step for an unexpired session. Assertion comes next.',
      }),
    },
    {
      id: sched(),
      agentId: api.id,
      createdAt: now,
      delayMs: 9500,
      epoch: 0,
      sticky: false,
      fired: false,
      activity: 'awaiting approval · expiry assertion',
      status: 'APPROVAL',
      turn: T({
        kind: 'approval',
        title: 'pin expiry-only rotation',
        body: 'This spec fails if rotate() mints a token before expiry. It will go red against the current auth diff.',
        diff: TEST_DIFF,
        approval: { risk: 'low', summary: 'add the expiry-only assertion to session.refresh.spec.ts' },
      }),
    },
  ];
  world.nextId = b.nextId();
  return world;
}

function approvalAgent(
  id: string,
  slot: number,
  name: string,
  role: string,
  task: string,
  summary: string,
  fileTitle: string,
  body: string,
  diff: TurnDraft['diff'],
  risk: 'low' | 'high',
  status: AgentStatus,
  activity: string,
  now: number,
  active: boolean,
  b: Bag,
): { agent: Agent; turn: Turn } {
  const agent = makeAgent(
    { id, slot, name, role, status, activity, task },
    now,
    active,
  );
  const turn = b.add(
    id,
    T({
      kind: 'approval',
      title: fileTitle,
      body,
      diff,
      approval: { risk, summary },
    }),
    now - 1000,
  );
  return { agent, turn };
}

export function buildDrill(drillId: number, now: number): WorldSeed | null {
  const b = bag();
  if (drillId === 1) {
    const a1 = approvalAgent(
      'auth-refactor',
      1,
      'auth-refactor',
      'session tokens',
      'refresh-token rotation',
      'rotate refresh tokens on every authenticated request',
      'rotate on every request',
      'Low-risk helper change. Safe to approve.',
      AUTH_DIFF,
      'low',
      'APPROVAL',
      'awaiting approval · refresh helper',
      now,
      true,
      b,
    );
    const a2 = approvalAgent(
      'api-tests',
      2,
      'api-tests',
      'integration tests',
      'session refresh coverage',
      'add supertest coverage for /session',
      'cover /session',
      'Low-risk test-only diff.',
      TEST_DIFF,
      'low',
      'APPROVAL',
      'awaiting approval · /session coverage',
      now,
      false,
      b,
    );
    const a3 = approvalAgent(
      'ui-perf',
      3,
      'ui-perf',
      'stream rendering',
      'virtualize the agent stream',
      'virtualize the message list',
      'virtualize the list',
      'Low-risk render change. No contract impact.',
      LIST_DIFF,
      'low',
      'APPROVAL',
      'awaiting approval · virtualize list',
      now,
      false,
      b,
    );
    const a4 = approvalAgent(
      'db-migration',
      4,
      'db-migration',
      'schema',
      'sessions.refresh_expires_at',
      'drop users.legacy_session in this migration',
      'drop legacy_session',
      'HIGH risk. Production readers still select users.legacy_session. Reject this one.',
      DROP_DIFF,
      'high',
      'APPROVAL',
      'awaiting approval · drop legacy_session',
      now,
      false,
      b,
    );
    const idle = makeAgent(
      {
        id: 'pr-reviewer',
        slot: 5,
        name: 'pr-reviewer',
        role: 'review',
        status: 'IDLE',
        activity: 'standing by',
        task: 'PR summary',
      },
      now,
      false,
    );
    b.add(idle.id, T({ kind: 'status', title: 'idle', body: 'Nothing to review until the queue is clear.' }), now - 1000);
    return seed(
      [a1.agent, a2.agent, a3.agent, a4.agent, idle],
      b,
      a1.agent.id,
      a1.turn.id,
      'PAUSED',
    );
  }

  if (drillId === 2) {
    const auth = makeAgent(
      {
        id: 'auth-refactor',
        slot: 1,
        name: 'auth-refactor',
        role: 'session tokens',
        status: 'RUNNING',
        activity: 'spiraling: third rewrite of the session store',
        task: 'refresh-token rotation',
      },
      now,
      true,
    );
    b.add(
      auth.id,
      T({
        kind: 'status',
        title: 'rewrite 3',
        body: 'I threw out the helper again and started a SessionStore class. This is the third rewrite. The spec is still red.',
      }),
      now - 2000,
    );
    const api = makeAgent(
      {
        id: 'api-tests',
        slot: 2,
        name: 'api-tests',
        role: 'integration tests',
        status: 'RUNNING',
        activity: 'writing integration tests',
        task: 'session refresh coverage',
      },
      now,
      false,
    );
    b.add(
      api.id,
      T({
        kind: 'status',
        title: 'tests in flight',
        body: 'Adding cases. I have not run the full suite yet.',
      }),
      now - 2000,
    );
    const rest = [
      makeAgent(
        {
          id: 'ui-perf',
          slot: 3,
          name: 'ui-perf',
          role: 'stream rendering',
          status: 'IDLE',
          activity: 'idle',
          task: 'virtualize the agent stream',
        },
        now,
        false,
      ),
      makeAgent(
        {
          id: 'db-migration',
          slot: 4,
          name: 'db-migration',
          role: 'schema',
          status: 'IDLE',
          activity: 'idle',
          task: 'sessions.refresh_expires_at',
        },
        now,
        false,
      ),
      makeAgent(
        {
          id: 'pr-reviewer',
          slot: 5,
          name: 'pr-reviewer',
          role: 'review',
          status: 'IDLE',
          activity: 'idle',
          task: 'PR summary',
        },
        now,
        false,
      ),
    ];
    const focus = b.turns.find((turn) => turn.agentId === auth.id)?.id ?? null;
    return seed([auth, api, ...rest], b, auth.id, focus, 'PAUSED');
  }

  if (drillId === 3) {
    const db = makeAgent(
      {
        id: 'db-migration',
        slot: 4,
        name: 'db-migration',
        role: 'schema',
        status: 'RUNNING',
        activity: 'published schema.sql',
        task: 'sessions.refresh_expires_at',
      },
      now,
      true,
    );
    const schema = b.add(
      db.id,
      T({
        kind: 'diff',
        title: 'schema change',
        body: 'sessions.refresh_expires_at is now timestamptz. legacy_session is leaving the table definition. api-tests needs this hunk.',
        diff: SCHEMA_DIFF,
      }),
      now - 1000,
    );
    const api = makeAgent(
      {
        id: 'api-tests',
        slot: 2,
        name: 'api-tests',
        role: 'integration tests',
        status: 'IDLE',
        activity: 'waiting for the schema',
        task: 'session refresh coverage',
      },
      now,
      false,
    );
    b.add(
      api.id,
      T({
        kind: 'status',
        title: 'blocked',
        body: 'I am guessing at column types until someone pipes the schema hunk.',
      }),
      now - 1000,
    );
    const others = [
      makeAgent(
        {
          id: 'auth-refactor',
          slot: 1,
          name: 'auth-refactor',
          role: 'session tokens',
          status: 'IDLE',
          activity: 'idle',
          task: 'refresh-token rotation',
        },
        now,
        false,
      ),
      makeAgent(
        {
          id: 'ui-perf',
          slot: 3,
          name: 'ui-perf',
          role: 'stream rendering',
          status: 'IDLE',
          activity: 'idle',
          task: 'virtualize the agent stream',
        },
        now,
        false,
      ),
      makeAgent(
        {
          id: 'pr-reviewer',
          slot: 5,
          name: 'pr-reviewer',
          role: 'review',
          status: 'IDLE',
          activity: 'idle',
          task: 'PR summary',
        },
        now,
        false,
      ),
    ];
    return seed([others[0]!, api, others[1]!, db, others[2]!], b, db.id, schema.id, 'PAUSED');
  }

  if (drillId === 4) {
    const auth = makeAgent(
      {
        id: 'auth-refactor',
        slot: 1,
        name: 'auth-refactor',
        role: 'session tokens',
        status: 'RUNNING',
        activity: 'holding a diff for review',
        task: 'refresh-token rotation',
      },
      now,
      true,
    );
    const diff = b.add(
      auth.id,
      T({
        kind: 'diff',
        title: 'rotation hunk',
        body: 'This hunk is the one to fork a reviewer from.',
        diff: AUTH_DIFF,
      }),
      now - 1000,
    );
    const api = makeAgent(
      {
        id: 'api-tests',
        slot: 2,
        name: 'api-tests',
        role: 'integration tests',
        status: 'RUNNING',
        activity: 'writing tests',
        task: 'session refresh coverage',
      },
      now,
      false,
    );
    b.add(api.id, T({ kind: 'status', title: 'in progress', body: 'Still editing specs.' }), now - 1000);
    const ui = makeAgent(
      {
        id: 'ui-perf',
        slot: 3,
        name: 'ui-perf',
        role: 'stream rendering',
        status: 'RUNNING',
        activity: 'profiling renders',
        task: 'virtualize the agent stream',
      },
      now,
      false,
    );
    b.add(ui.id, T({ kind: 'status', title: 'profiling', body: 'Measuring list updates.' }), now - 1000);
    return seed([auth, api, ui], b, auth.id, diff.id, 'PAUSED');
  }

  if (drillId === 5) {
    const auth = approvalAgent(
      'auth-refactor',
      1,
      'auth-refactor',
      'session tokens',
      'refresh-token rotation',
      'rotate refresh tokens on every authenticated request',
      'rotate on every request',
      'Live queue. This approval was already waiting when the drill started.',
      AUTH_DIFF,
      'low',
      'APPROVAL',
      'awaiting approval · refresh helper',
      now,
      true,
      b,
    );
    const api = makeAgent(
      {
        id: 'api-tests',
        slot: 2,
        name: 'api-tests',
        role: 'integration tests',
        status: 'RUNNING',
        activity: 'about to surface a flaky spec',
        task: 'session refresh coverage',
      },
      now,
      false,
    );
    b.add(
      api.id,
      T({
        kind: 'status',
        title: 'running',
        body: 'The suite is noisy. A flake is about to land in your queue.',
      }),
      now - 1000,
    );
    const ui = makeAgent(
      {
        id: 'ui-perf',
        slot: 3,
        name: 'ui-perf',
        role: 'stream rendering',
        status: 'NEEDS_INPUT',
        activity: 'needs a call on list virtualization',
        task: 'virtualize the agent stream',
        pendingQuestion: 'Virtualize the stream before or after the token rule is settled?',
      },
      now,
      false,
    );
    b.add(
      ui.id,
      T({
        kind: 'question',
        title: 'when to virtualize',
        body: 'Virtualize the stream before or after the token rule is settled?',
      }),
      now - 1000,
    );
    const db = makeAgent(
      {
        id: 'db-migration',
        slot: 4,
        name: 'db-migration',
        role: 'schema',
        status: 'ERROR',
        activity: 'migration 004 failed',
        task: 'sessions.refresh_expires_at',
      },
      now,
      false,
    );
    b.add(
      db.id,
      T({
        kind: 'error',
        title: 'migration 004 failed',
        body: 'Constraint sessions_legacy_session_fkey blocked the migration.',
      }),
      now - 1000,
    );
    const pr = makeAgent(
      {
        id: 'pr-reviewer',
        slot: 5,
        name: 'pr-reviewer',
        role: 'review',
        status: 'IDLE',
        activity: 'standing by',
        task: 'PR summary',
      },
      now,
      false,
    );
    const world = seed([auth.agent, api, ui, db, pr], b, auth.agent.id, auth.turn.id, 'NORMAL');
    world.scheduled = [
      {
        id: b.id(),
        agentId: api.id,
        createdAt: now,
        delayMs: 7000,
        epoch: 0,
        sticky: true,
        fired: false,
        status: 'APPROVAL',
        activity: 'awaiting approval · live flake fix',
        turn: T({
          kind: 'approval',
          title: 'retry the flaky session spec',
          body: 'A live failure just came in. The refresh spec flakes under load. This retries it once.',
          diff: TEST_DIFF,
          approval: { risk: 'low', summary: 'retry the flaky session refresh spec' },
          liveIncoming: true,
        }),
      },
    ];
    world.nextId = b.nextId();
    return world;
  }

  return null;
}

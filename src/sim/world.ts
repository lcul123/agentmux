import type {
  AgentNode,
  Autonomy,
  Decision,
  Phase,
  Priority,
  Turn,
  TurnDraft,
  WorldSeed,
  Zoom,
} from '../types';
import { T } from './text';

interface Bag {
  n: number;
  born: number;
  id: () => string;
  turns: Turn[];
  pulse: WorldSeed['pulse'];
  add: (agentId: string, draft: TurnDraft, at: number) => Turn;
}

function bag(): Bag {
  const turns: Turn[] = [];
  const pulse: WorldSeed['pulse'] = [];
  const state = { n: 1, born: 1 };
  return {
    get n() {
      return state.n;
    },
    get born() {
      return state.born;
    },
    id: () => `id${state.n++}`,
    turns,
    pulse,
    add: (agentId, draft, at) => {
      const turn: Turn = { ...draft, id: `id${state.n++}`, agentId, at };
      turns.push(turn);
      return turn;
    },
  };
}

function node(
  _b: Bag,
  fields: {
    id: string;
    name: string;
    goal: string;
    phase: Phase;
    progress: number;
    intent: string;
    slot?: number | null;
    parentId?: string | null;
    autonomy?: Autonomy;
    priority?: Priority;
    folded?: boolean;
    ownConstraints?: string[];
    attentionSince?: number | null;
    repoUrl?: string;
    branch?: string;
    prUrl?: string;
    workOnCurrentBranch?: boolean;
  },
  born: number,
): AgentNode {
  return {
    slot: fields.slot ?? null,
    parentId: fields.parentId ?? null,
    autonomy: fields.autonomy ?? 'AUTONOMOUS',
    priority: fields.priority ?? 'NORMAL',
    paused: false,
    archived: false,
    folded: fields.folded ?? false,
    ownConstraints: fields.ownConstraints ?? [],
    attentionSince: fields.attentionSince ?? null,
    epoch: 0,
    born,
    id: fields.id,
    name: fields.name,
    goal: fields.goal,
    phase: fields.phase,
    progress: fields.progress,
    intent: fields.intent,
    origin: 'sim',
    repoUrl: fields.repoUrl,
    branch: fields.branch,
    prUrl: fields.prUrl,
    workOnCurrentBranch: fields.workOnCurrentBranch,
  };
}

function decision(prompt: string, options: Decision['options']): TurnDraft {
  return T({
    level: 1,
    kind: 'decision',
    title: options.find((option) => option.recommended)?.title ?? options[0]?.title ?? 'decision',
    body: options.map((option) => `${option.key}. ${option.title} — ${option.detail}`).join('\n'),
    decision: { prompt, options },
  });
}

const OFFLINE: Decision['options'] = [
  {
    key: '1',
    title: 'CRDT per-field merge',
    detail: 'Zero data loss. Adds about 180KB to the client bundle.',
  },
  {
    key: '2',
    title: 'Last-write-wins with an audit log',
    detail: 'Ships today. Edge cases need a manual repair UI.',
    recommended: true,
  },
];

const WEBHOOK: Decision['options'] = [
  {
    key: '1',
    title: 'Store idempotency keys for 30 days',
    detail: 'Exact replay across finance’s window. Higher storage.',
    recommended: true,
  },
  {
    key: '2',
    title: 'At-least-once with consumer dedupe',
    detail: 'Less state. Duplicates remain possible.',
  },
  {
    key: '3',
    title: 'Hybrid: 3-day auto replay plus an export',
    detail: 'Matches Stripe’s retry window and gives finance a back door.',
  },
];

const EVAL_GATE: Decision['options'] = [
  {
    key: '1',
    title: 'Block deploy above 1% nDCG regression',
    detail: 'Safer ranker. Slower iteration.',
    recommended: true,
  },
  {
    key: '2',
    title: 'Warn only, digest daily',
    detail: 'The ranker ships this week. Regressions can linger.',
  },
];

function seed(
  b: Bag,
  agents: AgentNode[],
  active: string,
  focus: string | null,
  pace: WorldSeed['pace'],
  born: number,
  zoom?: Zoom,
): WorldSeed {
  return {
    agents,
    turns: b.turns,
    pulse: b.pulse,
    scheduled: [],
    activeAgentId: active,
    focusTurnId: focus,
    nextId: b.n,
    nextBorn: born,
    pace,
    zoom,
  };
}

function note(b: Bag, agentId: string, kind: WorldSeed['pulse'][number]['kind'], text: string, at: number) {
  b.pulse.push({ id: b.id(), at, agentId, kind, text });
}

export function buildFreeplay(now: number): WorldSeed {
  const b = bag();
  let born = 1;
  const nb = () => born++;
  const t = now - 40_000;

  const payments = node(
    b,
    {
      id: 'payments-v2',
      slot: 1,
      name: 'payments-v2',
      goal: 'Ship payments v2 with idempotent writes and safe webhook replay.',
      phase: 'EXECUTING',
      progress: 54,
      intent: 'proving idempotency before widening the replay window',
      autonomy: 'AUTONOMOUS',
      priority: 'HIGH',
      ownConstraints: ['No breaking API changes', 'Keep p99 < 40ms'],
      repoUrl: 'https://github.com/lcul123/haul-tix',
      branch: 'main',
      workOnCurrentBranch: true,
    },
    nb(),
  );
  const prover = node(
    b,
    {
      id: 'idempotency-prover',
      parentId: payments.id,
      name: 'idempotency-prover',
      goal: 'Prove write endpoints are idempotent under retry.',
      phase: 'VERIFYING',
      progress: 80,
      intent: 'checking the charge and refund paths',
      autonomy: 'AUTONOMOUS',
    },
    nb(),
  );
  const fuzzer = node(
    b,
    {
      id: 'stripe-replay-fuzzer',
      parentId: payments.id,
      name: 'stripe-replay-fuzzer',
      goal: 'Find webhook replay edge cases before the window changes.',
      phase: 'EXECUTING',
      progress: 45,
      intent: 'stress-testing webhook replay edge cases',
      autonomy: 'AUTONOMOUS',
      repoUrl: 'https://github.com/lcul123/haul-tix',
      branch: 'main',
      workOnCurrentBranch: true,
    },
    nb(),
  );

  b.add(payments.id, T({ level: 1, kind: 'signal', title: 'mission', body: 'Own the outcome: idempotent writes, no broken clients, p99 stays under 40ms. Sub-agents run the proof and the replay fuzz; I integrate what they verify.' }), t);
  b.add(payments.id, T({ level: 1, kind: 'spawn', title: 'delegation', body: 'Spawned idempotency-prover and stripe-replay-fuzzer. I keep the API contract and the latency budget; they own the proof and the edge cases.' }), t + 2000);
  b.add(payments.id, T({ level: 2, kind: 'plan', title: 'plan', body: '1. Lock the idempotency contract.\n2. Let the fuzzer attack Stripe’s 3-day retry window.\n3. Escalate only if finance’s 30-day ask cannot fit the latency budget.\nAssumption: sub-agents will not widen the public API.' }), t + 3000);
  b.add(prover.id, T({ level: 1, kind: 'signal', title: 'confidence', body: 'Charge and refund retries return the original result. 4 of 5 invariants hold. The open one is partial capture.' }), t + 5000);
  b.add(prover.id, T({ level: 3, kind: 'trace', title: 'trace', body: 'tool replay.write fixture=retry-same-key\nresult identical body, identical id\nfiles touched: payments/charge.ts payments/refund.ts\ninvariant idem-1 pass · idem-2 pass · idem-3 pass · idem-4 pass · idem-5 open' }), t + 6000);
  b.add(fuzzer.id, T({ level: 2, kind: 'plan', title: 'drifting assumption', body: 'Assumption: Stripe retries webhooks for 30 days. Their docs say 3 days. I am generating fixtures for a 30-day window anyway, which will not match production replay.' }), t + 7000);
  b.add(fuzzer.id, T({ level: 3, kind: 'trace', title: 'trace', body: 'tool fuzz.webhook cases=480\nfiles touched: payments/webhook.ts fixtures/replay.json\n3-day window: 0 failures\n30-day synthetic window: 17 failures, all after day 4' }), t + 8000);

  const collab = node(
    b,
    {
      id: 'realtime-collab',
      slot: 2,
      name: 'realtime-collab',
      goal: 'Offline edits converge without silent data loss.',
      phase: 'DECISION',
      progress: 40,
      intent: 'waiting on the conflict-resolution direction',
      autonomy: 'CHECKPOINT',
      attentionSince: now,
      repoUrl: 'https://github.com/lcul123/haul-tix',
      branch: 'feature/presence',
    },
    nb(),
  );
  const crdt = node(
    b,
    {
      id: 'crdt-evaluator',
      parentId: collab.id,
      name: 'crdt-evaluator',
      goal: 'Measure bundle cost and data-loss of a per-field CRDT.',
      phase: 'COMPLETE',
      progress: 100,
      intent: 'result folded back: +180KB, zero loss on the corpus',
    },
    nb(),
  );
  b.add(collab.id, T({ level: 1, kind: 'signal', title: 'mission', body: 'Two engineers’ offline edits have to converge. I spawned crdt-evaluator to price the zero-loss path. The result is in. This is a product call, not a diff.' }), t + 1000);
  b.add(crdt.id, T({ level: 1, kind: 'signal', title: 'result', body: 'Per-field CRDT merges the corpus with zero loss. Gzipped client cost is about 180KB. Last-write-wins is free and loses concurrent field edits.' }), t + 4000);
  const collabDecision = b.add(
    collab.id,
    {
      ...decision('Which direction for offline conflict resolution?', OFFLINE),
      body: 'Two viable paths for offline conflict resolution. crdt-evaluator already priced them: zero data loss costs about 180KB, and last-write-wins ships today with a repair UI. This is a product call, not a diff.',
    },
    t + 9000,
  );

  const search = node(
    b,
    {
      id: 'search-relevance',
      slot: 3,
      name: 'search-relevance',
      goal: 'Raise nDCG without shipping a silent regression.',
      phase: 'PLANNING',
      progress: 18,
      intent: 'deciding which sub-agents to spawn',
      autonomy: 'COLLABORATIVE',
      priority: 'NORMAL',
      repoUrl: 'https://github.com/lcul123/agentmux',
      branch: 'main',
    },
    nb(),
  );
  b.add(search.id, T({ level: 1, kind: 'signal', title: 'mission', body: 'The ranker can move, but a quiet nDCG drop is worse than waiting. I have not delegated yet. Next spawn is an embedding refresh and an eval harness.' }), t + 1500);
  b.add(search.id, T({ level: 2, kind: 'plan', title: 'plan', body: '1. Refresh embeddings on the catalog delta only.\n2. Spawn an eval harness that can block or warn.\n3. Escalate the gate before the first production promote.' }), t + 2500);

  const migration = node(
    b,
    {
      id: 'zero-downtime-migration',
      slot: 4,
      name: 'zero-downtime-migration',
      goal: 'Move sessions to the new schema with no read outage.',
      phase: 'DELEGATING',
      progress: 30,
      intent: 'shadow-writing before any cutover',
      autonomy: 'AUTONOMOUS',
      priority: 'BACKGROUND',
      ownConstraints: ['No read outage'],
      repoUrl: 'https://github.com/lcul123/haul-tix',
      branch: 'feature/sessions',
    },
    nb(),
  );
  const shadow = node(
    b,
    {
      id: 'dual-write-shadow',
      parentId: migration.id,
      name: 'dual-write-shadow',
      goal: 'Compare old and new session rows in shadow mode.',
      phase: 'EXECUTING',
      progress: 22,
      intent: 'comparing shadow rows, not cutting over',
      priority: 'BACKGROUND',
    },
    nb(),
  );
  b.add(migration.id, T({ level: 1, kind: 'signal', title: 'mission', body: 'Cutover is not the work. Shadow parity is. dual-write-shadow owns the comparison. I will not schedule a rehearsal until parity holds.' }), t + 1800);
  b.add(migration.id, T({ level: 1, kind: 'signal', title: 'contract dependency', body: 'API contract in force: idempotency keys are required on all write endpoints. payments-v2 owns that contract. I am treating it as an input, not inventing a second one.' }), t + 3200);
  b.add(shadow.id, T({ level: 1, kind: 'signal', title: 'shadow', body: 'Dual-write is on for sessions. Mismatch rate is 0.4%, all in refresh-expiry encoding. No cutover proposed.' }), t + 6000);

  note(b, payments.id, 'spawn', 'payments-v2 spawned idempotency-prover and stripe-replay-fuzzer', t + 2000);
  note(b, crdt.id, 'complete', 'crdt-evaluator folded +180KB / zero-loss back into realtime-collab', t + 4000);
  note(b, collab.id, 'escalation', 'realtime-collab escalated offline conflict resolution', t + 9000);

  const world = seed(b, [payments, prover, fuzzer, collab, crdt, search, migration, shadow], payments.id, collabDecision.id, 'NORMAL', born, 1);
  // Focus the decision so the first screen shows a real call, but land the fleet on payments
  // so the tree’s first mission is the one a new session inspects. The decision is one Space away.
  world.activeAgentId = payments.id;
  world.focusTurnId = b.turns.find((turn) => turn.agentId === payments.id && turn.level === 1)?.id ?? null;
  world.scheduled = [
    {
      id: b.id(),
      agentId: payments.id,
      createdAt: now,
      delayMs: 6000,
      epoch: 0,
      sticky: false,
      fired: false,
      intent: 'delegated a dry-run of the key migration',
      spawn: {
        id: 'migration-dry-run',
        name: 'migration-dry-run',
        goal: 'Dry-run the idempotency-key column backfill.',
        intent: 'rehearsing the backfill, not writing production',
        phase: 'EXECUTING',
        progress: 10,
      },
      turn: T({
        level: 1,
        kind: 'spawn',
        title: 'spawned migration-dry-run',
        body: 'The prover is far enough along. I spawned migration-dry-run to rehearse the key backfill without touching production.',
      }),
      pulse: { kind: 'spawn', text: 'payments-v2 spawned migration-dry-run' },
    },
    {
      id: b.id(),
      agentId: search.id,
      createdAt: now,
      delayMs: 9000,
      epoch: 0,
      sticky: false,
      fired: false,
      phase: 'DELEGATING',
      progress: 28,
      intent: 'eval harness is measuring the candidate ranker',
      spawn: {
        id: 'eval-harness',
        name: 'eval-harness',
        goal: 'Gate ranker promotions on nDCG.',
        intent: 'scoring the candidate against the frozen corpus',
        phase: 'EXECUTING',
        progress: 15,
      },
      turn: T({
        level: 1,
        kind: 'spawn',
        title: 'spawned eval-harness',
        body: 'Delegated the gate. I still need a human call on whether a regression blocks deploy.',
      }),
      pulse: { kind: 'spawn', text: 'search-relevance spawned eval-harness' },
    },
  ];
  world.nextId = b.n;
  return world;
}

function mission(
  b: Bag,
  born: number,
  fields: Parameters<typeof node>[1],
): AgentNode {
  return node(b, fields, born);
}

export function buildDrill(drillId: number, now: number): WorldSeed | null {
  const b = bag();
  let born = 1;
  const nb = () => born++;

  if (drillId === 1) {
    const payments = mission(b, nb(), {
      id: 'payments-v2',
      slot: 1,
      name: 'payments-v2',
      goal: 'Choose how long webhook replay must be exact.',
      phase: 'DECISION',
      progress: 50,
      intent: 'waiting on the replay-window call',
      attentionSince: now,
      ownConstraints: ['No breaking API changes'],
    });
    const pay = b.add(payments.id, { ...decision('How should webhook replay work?', WEBHOOK), body: 'Finance wants 30 days of replay. Stripe retries for 3. The choice is durability versus how much state we keep.' }, now - 1000);

    const collab = mission(b, nb(), {
      id: 'realtime-collab',
      slot: 2,
      name: 'realtime-collab',
      goal: 'Offline edits converge without silent data loss.',
      phase: 'DECISION',
      progress: 40,
      intent: 'waiting on the conflict-resolution direction',
      autonomy: 'CHECKPOINT',
      attentionSince: now,
    });
    b.add(collab.id, { ...decision('Which direction for offline conflict resolution?', OFFLINE), body: 'Two viable paths for offline conflict resolution. Zero data loss costs bundle weight. Shipping today needs a repair UI.' }, now - 1000);

    const search = mission(b, nb(), {
      id: 'search-relevance',
      slot: 3,
      name: 'search-relevance',
      goal: 'Raise nDCG without a silent regression.',
      phase: 'DELEGATING',
      progress: 35,
      intent: 'eval-harness is blocked on the gate',
      folded: true,
    });
    const harness = mission(b, nb(), {
      id: 'eval-harness',
      parentId: search.id,
      name: 'eval-harness',
      goal: 'Gate ranker promotions on nDCG.',
      phase: 'DECISION',
      progress: 60,
      intent: 'waiting on whether the gate blocks deploy',
      attentionSince: now,
    });
    b.add(harness.id, decision('Should an nDCG regression block deploy?', EVAL_GATE), now - 1000);

    const migration = mission(b, nb(), {
      id: 'zero-downtime-migration',
      slot: 4,
      name: 'zero-downtime-migration',
      goal: 'Shadow parity before any cutover.',
      phase: 'EXECUTING',
      progress: 30,
      intent: 'shadow-writing, no decision open',
      priority: 'BACKGROUND',
    });
    b.add(migration.id, T({ level: 1, kind: 'signal', title: 'shadow', body: 'No escalation. Parity work continues.' }), now - 1000);

    return seed(b, [payments, collab, search, harness, migration], payments.id, pay.id, 'PAUSED', born, 1);
  }

  if (drillId === 2) {
    const payments = mission(b, nb(), {
      id: 'payments-v2',
      slot: 1,
      name: 'payments-v2',
      goal: 'Ship payments v2 with idempotent writes and safe webhook replay.',
      phase: 'EXECUTING',
      progress: 54,
      intent: 'integrating sub-agent results',
      folded: true,
      ownConstraints: ['Keep p99 < 40ms'],
    });
    const prover = mission(b, nb(), {
      id: 'idempotency-prover',
      parentId: payments.id,
      name: 'idempotency-prover',
      goal: 'Prove write endpoints are idempotent under retry.',
      phase: 'VERIFYING',
      progress: 80,
      intent: 'checking charge and refund retries',
    });
    const fuzzer = mission(b, nb(), {
      id: 'stripe-replay-fuzzer',
      parentId: payments.id,
      name: 'stripe-replay-fuzzer',
      goal: 'Find webhook replay edge cases.',
      phase: 'EXECUTING',
      progress: 45,
      intent: 'stress-testing a 30-day replay window',
    });
    b.add(payments.id, T({ level: 1, kind: 'signal', title: 'delegation', body: 'Two sub-agents are in flight. Expand the tree to see them. The fuzzer’s plan is one zoom deeper than this signal.' }), now - 1000);
    b.add(prover.id, T({ level: 1, kind: 'signal', title: 'confidence', body: 'Retries match. Nothing here needs a steer.' }), now - 1000);
    b.add(fuzzer.id, T({ level: 1, kind: 'signal', title: 'fuzzing', body: 'Running replay cases. The plan underneath this signal is where the assumption lives.' }), now - 1000);
    b.add(fuzzer.id, T({ level: 2, kind: 'plan', title: 'drifting assumption', body: 'Assumption: Stripe retries webhooks for 30 days. Their docs say 3 days. I am generating fixtures for a 30-day window anyway, which will not match production replay.' }), now - 900);
    const focus = b.turns.find((turn) => turn.agentId === payments.id)?.id ?? null;
    return seed(b, [payments, prover, fuzzer], payments.id, focus, 'PAUSED', born, 1);
  }

  if (drillId === 3) {
    const payments = mission(b, nb(), {
      id: 'payments-v2',
      slot: 1,
      name: 'payments-v2',
      goal: 'Ship payments v2 without breaking clients.',
      phase: 'EXECUTING',
      progress: 48,
      intent: 'delegating freely — no extra guardrail yet',
      autonomy: 'AUTONOMOUS',
    });
    const prover = mission(b, nb(), {
      id: 'idempotency-prover',
      parentId: payments.id,
      name: 'idempotency-prover',
      goal: 'Prove idempotency.',
      phase: 'VERIFYING',
      progress: 70,
      intent: 'verifying retries',
    });
    const dry = mission(b, nb(), {
      id: 'migration-dry-run',
      parentId: payments.id,
      name: 'migration-dry-run',
      goal: 'Rehearse the key backfill.',
      phase: 'EXECUTING',
      progress: 20,
      intent: 'low-priority backfill rehearsal',
      priority: 'BACKGROUND',
    });
    b.add(payments.id, T({ level: 1, kind: 'signal', title: 'open mission', body: 'Sub-agents are moving. Nothing stops them from widening the API. Add a guardrail on this mission, then pause the background dry-run.' }), now - 1000);
    b.add(prover.id, T({ level: 1, kind: 'signal', title: 'verifying', body: 'Still on the proof.' }), now - 1000);
    b.add(dry.id, T({ level: 1, kind: 'signal', title: 'rehearsal', body: 'Background rehearsal. Safe to pause.' }), now - 1000);
    const focus = b.turns.find((turn) => turn.agentId === payments.id)?.id ?? null;
    return seed(b, [payments, prover, dry], payments.id, focus, 'PAUSED', born, 1);
  }

  if (drillId === 4) {
    const payments = mission(b, nb(), {
      id: 'payments-v2',
      slot: 1,
      name: 'payments-v2',
      goal: 'Own the write contract.',
      phase: 'EXECUTING',
      progress: 60,
      intent: 'contract is settled inside this mission',
    });
    const contract = b.add(payments.id, T({ level: 1, kind: 'signal', title: 'API contract', body: 'API contract: idempotency keys are required on all write endpoints. Dependent missions must not invent a second contract.' }), now - 1000);
    const migration = mission(b, nb(), {
      id: 'zero-downtime-migration',
      slot: 4,
      name: 'zero-downtime-migration',
      goal: 'Move sessions without a second write contract.',
      phase: 'DELEGATING',
      progress: 25,
      intent: 'still guessing at the write contract',
    });
    const shadow = mission(b, nb(), {
      id: 'dual-write-shadow',
      parentId: migration.id,
      name: 'dual-write-shadow',
      goal: 'Shadow-compare session rows.',
      phase: 'EXECUTING',
      progress: 15,
      intent: 'comparing rows without a contract',
    });
    b.add(migration.id, T({ level: 1, kind: 'signal', title: 'blocked on contract', body: 'I do not yet have the payments write contract. Piping it in would stop me inventing one.' }), now - 1000);
    b.add(shadow.id, T({ level: 1, kind: 'signal', title: 'shadow', body: 'Waiting on the parent mission for the contract.' }), now - 1000);
    const search = mission(b, nb(), {
      id: 'search-relevance',
      slot: 3,
      name: 'search-relevance',
      goal: 'Unrelated ranker work.',
      phase: 'PLANNING',
      progress: 10,
      intent: 'not in this routing',
    });
    return seed(b, [payments, migration, shadow, search], payments.id, contract.id, 'PAUSED', born, 1);
  }

  if (drillId === 5) {
    const payments = mission(b, nb(), {
      id: 'payments-v2',
      slot: 1,
      name: 'payments-v2',
      goal: 'Choose the webhook replay policy.',
      phase: 'DECISION',
      progress: 50,
      intent: 'waiting on the replay-window call',
      attentionSince: now,
    });
    const pay = b.add(payments.id, decision('How should webhook replay work?', WEBHOOK), now - 1000);
    const collab = mission(b, nb(), {
      id: 'realtime-collab',
      slot: 2,
      name: 'realtime-collab',
      goal: 'Keep offline edits converging.',
      phase: 'EXECUTING',
      progress: 55,
      intent: 'implementing the path already chosen earlier',
    });
    b.add(collab.id, T({ level: 1, kind: 'signal', title: 'in flight', body: 'No open decision. A sub-agent may appear as the fleet keeps moving.' }), now - 1000);
    const search = mission(b, nb(), {
      id: 'search-relevance',
      slot: 3,
      name: 'search-relevance',
      goal: 'Promote a ranker without a silent regression.',
      phase: 'EXECUTING',
      progress: 33,
      intent: 'about to escalate the eval gate',
    });
    b.add(search.id, T({ level: 1, kind: 'signal', title: 'measuring', body: 'The harness is scoring. An escalation is coming; it is not here yet.' }), now - 1000);
    const migration = mission(b, nb(), {
      id: 'zero-downtime-migration',
      slot: 4,
      name: 'zero-downtime-migration',
      goal: 'Hold the shadow run.',
      phase: 'EXECUTING',
      progress: 20,
      intent: 'shadow only',
      priority: 'BACKGROUND',
    });
    const world = seed(b, [payments, collab, search, migration], payments.id, pay.id, 'NORMAL', born, 1);
    world.scheduled = [
      {
        id: b.id(),
        agentId: collab.id,
        createdAt: now,
        delayMs: 5000,
        epoch: 0,
        sticky: true,
        fired: false,
        spawn: {
          id: 'presence-fanout',
          name: 'presence-fanout',
          goal: 'Fan presence without blocking the editor.',
          intent: 'measuring fanout cost',
          phase: 'EXECUTING',
          progress: 12,
        },
        turn: T({
          level: 1,
          kind: 'spawn',
          title: 'spawned presence-fanout',
          body: 'Delegated presence fanout. It does not need you.',
        }),
        pulse: { kind: 'spawn', text: 'realtime-collab spawned presence-fanout' },
      },
      {
        id: b.id(),
        agentId: search.id,
        createdAt: now,
        delayMs: 7000,
        epoch: 0,
        sticky: true,
        fired: false,
        phase: 'DECISION',
        progress: 40,
        intent: 'needs a call on the eval gate',
        turn: {
          ...decision('A live escalation: should nDCG regression block deploy?', EVAL_GATE),
          title: 'live eval gate',
          liveIncoming: true,
        },
        pulse: { kind: 'escalation', text: 'search-relevance escalated the eval gate' },
      },
    ];
    world.nextId = b.n;
    return world;
  }

  return null;
}

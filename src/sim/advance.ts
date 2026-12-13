import { PACE_SCALE } from '../status';
import type { AgentNode, AppState, ScheduledEvent } from '../types';

function markFired(state: AppState, id: string): AppState {
  return {
    ...state,
    scheduled: state.scheduled.map((event) => (event.id === id ? { ...event, fired: true } : event)),
  };
}

function fire(state: AppState, event: ScheduledEvent, now: number): AppState {
  const agent = state.agents.find((item) => item.id === event.agentId);
  if (!agent || agent.archived || (!event.sticky && agent.epoch !== event.epoch)) {
    return markFired(state, event.id);
  }

  let nextId = state.nextId;
  let nextBorn = state.nextBorn;
  const take = () => `id${nextId++}`;
  let turns = state.turns;
  let agents = state.agents;
  let pulse = state.pulse;

  if (event.turn) {
    const id = take();
    turns = [...turns, { ...event.turn, id, agentId: agent.id, at: now }];
  }

  if (event.spawn && !agents.some((item) => item.id === event.spawn?.id)) {
    const child: AgentNode = {
      id: event.spawn.id,
      slot: null,
      parentId: agent.id,
      name: event.spawn.name,
      goal: event.spawn.goal,
      phase: event.spawn.phase,
      progress: event.spawn.progress,
      intent: event.spawn.intent,
      autonomy: event.spawn.autonomy ?? agent.autonomy,
      priority: event.spawn.priority ?? agent.priority,
      paused: false,
      archived: false,
      folded: false,
      ownConstraints: [],
      attentionSince: null,
      epoch: 0,
      born: nextBorn++,
    };
    agents = agents.map((item) => (item.id === agent.id ? { ...item, folded: false } : item)).concat(child);
    const childTurn = take();
    turns = [
      ...turns,
      {
        id: childTurn,
        agentId: child.id,
        level: 1,
        kind: 'signal',
        title: 'online',
        body: `${child.name} is online under ${agent.name}. Goal: ${child.goal}`,
        from: 'agent',
        at: now,
      },
    ];
  }

  const phase = event.phase ?? agent.phase;
  const attentionSince = phase === 'DECISION' && agent.phase !== 'DECISION' ? now : agent.attentionSince;
  agents = agents.map((item) =>
    item.id === agent.id
      ? {
          ...item,
          phase,
          progress: event.parentProgress ?? event.progress ?? item.progress,
          intent: event.intent ?? item.intent,
          attentionSince,
        }
      : item,
  );

  if (event.pulse) {
    pulse = [...pulse, { id: take(), at: now, agentId: agent.id, kind: event.pulse.kind, text: event.pulse.text }];
  }

  return markFired({ ...state, agents, turns, pulse, nextId, nextBorn }, event.id);
}

export function advance(state: AppState, now: number): AppState {
  if (state.pace === 'PAUSED') {
    return state.now === now ? state : { ...state, now };
  }
  const scale = PACE_SCALE[state.pace];
  const due = state.scheduled
    .filter((event) => !event.fired)
    .map((event) => ({ event, due: event.createdAt + event.delayMs * scale }))
    .filter((item) => item.due <= now)
    .sort((a, b) => a.due - b.due || a.event.id.localeCompare(b.event.id));
  if (due.length === 0) return state.now === now ? state : { ...state, now };
  let next = state;
  for (const item of due) next = fire(next, item.event, now);
  return { ...next, now };
}

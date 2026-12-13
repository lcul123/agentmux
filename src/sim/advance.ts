import { isWaiting, PACE_SCALE } from '../status';
import type { Agent, AppState, ScheduledEvent } from '../types';

function markFired(state: AppState, id: string): AppState {
  return {
    ...state,
    scheduled: state.scheduled.map((event) => (event.id === id ? { ...event, fired: true } : event)),
  };
}

function withUnread(agent: Agent, active: boolean): Agent {
  if (active) return agent;
  return { ...agent, unread: agent.unread + 1 };
}

function fire(state: AppState, event: ScheduledEvent, now: number): AppState {
  const agent = state.agents.find((item) => item.id === event.agentId);
  if (!agent || agent.archived || (!event.sticky && agent.epoch !== event.epoch)) {
    return markFired(state, event.id);
  }

  let nextId = state.nextId;
  let turns = state.turns;
  let focusTurnId = state.focusTurnId;
  let addedId: string | null = null;
  if (event.turn) {
    addedId = `id${nextId++}`;
    turns = [
      ...turns,
      { ...event.turn, id: addedId, agentId: agent.id, at: now },
    ];
    const active = state.activeAgentId === agent.id;
    if (active && state.tailFollow && state.mode === 'NORMAL') focusTurnId = addedId;
  }

  const status = event.status ?? agent.status;
  const becameWaiting = isWaiting(status) && !isWaiting(agent.status);
  const leftWaiting = !isWaiting(status) && isWaiting(agent.status);
  const attentionSince = becameWaiting ? now : leftWaiting ? null : agent.attentionSince;

  const agents = state.agents.map((item) => {
    if (item.id !== agent.id) return item;
    const patched: Agent = {
      ...item,
      status,
      activity: event.activity ?? item.activity,
      attentionSince,
    };
    return event.turn ? withUnread(patched, state.activeAgentId === agent.id) : patched;
  });

  return markFired(
    {
      ...state,
      agents,
      turns,
      focusTurnId,
      nextId,
      statusMessage:
        state.mode === 'NORMAL' && state.activeAgentId !== agent.id && event.turn
          ? `${agent.name} updated`
          : state.statusMessage,
    },
    event.id,
  );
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

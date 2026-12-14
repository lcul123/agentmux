import type { AgentNode, LiveRequest } from '../types';

export interface PlannedSend {
  label: string;
  requests: LiveRequest[];
  refreshAfter: boolean;
  replaceAgentId?: string;
}

const ACTIVE = new Set(['ACTIVE', 'CREATING', 'RUNNING', 'WAITING_FOR_BACKGROUND_WORK']);

export function agentIsActive(agent: AgentNode): boolean {
  return ACTIVE.has(agent.apiStatus ?? '') || agent.phase === 'EXECUTING' || agent.phase === 'DELEGATING';
}

/** Map a keyboard send onto proxy requests. Cursor paths are built in the server from these bodies. */
export function planSend(agent: AgentNode, kind: 'direct' | 'steer' | 'broadcast', text: string): PlannedSend | { error: string } {
  const trimmed = text.trim();
  if (!trimmed) return { error: 'empty message' };
  if (agent.origin === 'bridge') {
    return {
      label: `bridge ${kind} → ${agent.name}`,
      refreshAfter: true,
      requests: [{ method: 'POST', path: `/api/bridge/bots/${encodeURIComponent(agent.externalId ?? agent.id)}/directive`, body: { action: kind, text: trimmed } }],
    };
  }
  if (agent.origin === 'project') {
    return {
      label: `project chat → ${agent.name}`,
      refreshAfter: true,
      requests: [{ method: 'POST', path: `/api/live/projects/${encodeURIComponent(agent.externalId ?? agent.id)}/chat`, body: { text: trimmed } }],
    };
  }
  if (agent.origin !== 'agent' || !agent.externalId) return { error: `${agent.name} is not a live agent` };
  const steer = kind === 'steer' || (kind === 'direct' && agentIsActive(agent));
  return {
    label: steer ? `steer → ${agent.name}` : `follow-up → ${agent.name}`,
    refreshAfter: true,
    requests: [
      {
        method: 'POST',
        path: `/api/live/agents/${encodeURIComponent(agent.externalId)}/runs`,
        body: steer ? { text: trimmed, delivery: 'steer' } : { text: trimmed },
      },
    ],
  };
}

export function planDecision(agent: AgentNode, optionKey: string, title: string): PlannedSend | { error: string } {
  const text = `Decision ${optionKey}: ${title}`;
  if (agent.origin === 'bridge') {
    return {
      label: `bridge decision → ${agent.name}`,
      refreshAfter: true,
      requests: [
        {
          method: 'POST',
          path: `/api/bridge/bots/${encodeURIComponent(agent.externalId ?? agent.id)}/directive`,
          body: { action: 'decide', text, option: optionKey },
        },
      ],
    };
  }
  return planSend(agent, 'direct', text);
}

export function planCancel(agent: AgentNode): PlannedSend | { error: string } {
  if (agent.origin === 'bridge') {
    return planSend(agent, 'steer', 'Pause. Stop the current turn and wait.');
  }
  if (agent.origin !== 'agent' || !agent.externalId) return { error: `${agent.name} has no Cloud Agent run to cancel` };
  if (!agent.latestRunId) return { error: `${agent.name} has no latestRunId to cancel` };
  return {
    label: `cancel → ${agent.name}`,
    refreshAfter: true,
    requests: [{ method: 'POST', path: `/api/live/agents/${encodeURIComponent(agent.externalId)}/cancel`, body: { runId: agent.latestRunId } }],
  };
}

export function planArchive(agent: AgentNode): PlannedSend | { error: string } {
  if (agent.origin === 'project') return { error: 'archive the project from the dashboard; X archives a Cloud Agent' };
  if (agent.origin === 'bridge') return planSend(agent, 'direct', 'Archive this bot session.');
  if (agent.origin !== 'agent' || !agent.externalId) return { error: `${agent.name} is not a Cloud Agent` };
  return {
    label: `archive → ${agent.name}`,
    refreshAfter: true,
    requests: [{ method: 'POST', path: `/api/live/agents/${encodeURIComponent(agent.externalId)}/archive` }],
  };
}

export function isPlaceholder(agent: AgentNode): boolean {
  return agent.origin !== 'agent' && agent.origin !== 'project' && agent.origin !== 'bridge';
}

export function planCreate(prompt: string, repo: string | null, replaceAgentId?: string): PlannedSend | { error: string } {
  const text = prompt.trim();
  if (!text) return { error: 'usage: :spawn <prompt>' };
  const body: { prompt: string; repo?: string } = { prompt: text };
  if (repo) body.repo = repo;
  return {
    label: 'launch cloud agent',
    refreshAfter: true,
    replaceAgentId,
    requests: [{ method: 'POST', path: '/api/live/agents', body }],
  };
}

export function planBroadcast(targets: AgentNode[], text: string): PlannedSend | { error: string } {
  const requests: LiveRequest[] = [];
  for (const agent of targets) {
    const planned = planSend(agent, 'direct', text);
    if ('error' in planned) continue;
    requests.push(...planned.requests);
  }
  if (requests.length === 0) return { error: 'no live agents to broadcast to' };
  return { label: `broadcast → ${requests.length}`, refreshAfter: true, requests };
}

/** Cursor API request bodies, matching the v1 reference exactly. */
export function cursorFollowUpBody(text: string, steer: boolean): { prompt: { text: string }; delivery?: 'steer' } {
  return steer ? { prompt: { text }, delivery: 'steer' } : { prompt: { text } };
}

export function cursorCreateBody(prompt: string, repo?: string, name?: string): Record<string, unknown> {
  const body: Record<string, unknown> = { prompt: { text: prompt } };
  if (name) body.name = name.slice(0, 100);
  if (repo) body.repos = [{ url: repo, startingRef: 'main' }];
  return body;
}

export function cursorProjectChatBody(text: string): { prompt: { text: string }; conversationKey: string } {
  return { prompt: { text }, conversationKey: 'agentmux' };
}

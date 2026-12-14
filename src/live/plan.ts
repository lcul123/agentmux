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

export function planCreate(spec: {
  prompt: string;
  repoUrl?: string | null;
  branch?: string;
  prUrl?: string;
  workOnCurrentBranch?: boolean;
  autoCreatePR?: boolean;
  replaceAgentId?: string;
}): PlannedSend | { error: string } {
  const text = spec.prompt.trim();
  if (!text) return { error: 'usage: :mission [repo[@branch|#pr]] [+here] [+pr] <prompt>' };
  const body: Record<string, unknown> = { prompt: text };
  if (spec.repoUrl) {
    body.repo = spec.repoUrl;
    if (spec.branch) body.branch = spec.branch;
    if (spec.prUrl) body.prUrl = spec.prUrl;
    if (spec.workOnCurrentBranch) body.workOnCurrentBranch = true;
    if (spec.autoCreatePR) body.autoCreatePR = true;
  }
  const where = spec.repoUrl ? spec.repoUrl.replace(/^https?:\/\/github\.com\//, '') : 'no repo';
  return {
    label: `launch cloud agent · ${where}`,
    refreshAfter: true,
    replaceAgentId: spec.replaceAgentId,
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

export function cursorCreateBody(input: {
  prompt: string;
  repo?: string;
  branch?: string;
  prUrl?: string;
  workOnCurrentBranch?: boolean;
  autoCreatePR?: boolean;
  name?: string;
}): Record<string, unknown> {
  const body: Record<string, unknown> = { prompt: { text: input.prompt } };
  if (input.name) body.name = input.name.slice(0, 100);
  if (input.repo) {
    const repo: Record<string, unknown> = { url: input.repo };
    if (input.prUrl) repo.prUrl = input.prUrl;
    else if (input.branch) repo.startingRef = input.branch;
    body.repos = [repo];
    if (input.workOnCurrentBranch) body.workOnCurrentBranch = true;
    if (input.autoCreatePR) body.autoCreatePR = true;
  }
  return body;
}

export function cursorProjectChatBody(text: string): { prompt: { text: string }; conversationKey: string } {
  return { prompt: { text }, conversationKey: 'agentmux' };
}

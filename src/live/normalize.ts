import type { AgentNode, Phase, PulseEvent, Turn, Zoom } from '../types';
import type { BridgeBotRecord, CursorAgent, CursorConversationMessage, CursorProject, CursorRun } from './types';

export interface FleetSources {
  projects: CursorProject[];
  projectAgents: { projectId: string; agents: CursorAgent[] }[];
  agents: CursorAgent[];
  bots: BridgeBotRecord[];
  now: number;
}

export interface NormalizedFleet {
  agents: AgentNode[];
  turns: Turn[];
  pulse: PulseEvent[];
}

const ACTIVE_RUN = new Set(['CREATING', 'RUNNING', 'WAITING_FOR_BACKGROUND_WORK']);

export function phaseForAgent(status: string | undefined, runStatus?: string): Phase {
  if (runStatus && ACTIVE_RUN.has(runStatus)) return 'EXECUTING';
  if (runStatus === 'ERROR') return 'BLOCKED';
  if (runStatus === 'FINISHED') return 'COMPLETE';
  if (runStatus === 'CANCELLED' || runStatus === 'EXPIRED') return 'PLANNING';
  if (status === 'ACTIVE') return 'EXECUTING';
  if (status === 'ARCHIVED') return 'COMPLETE';
  return 'PLANNING';
}

export function progressFor(phase: Phase, explicit?: number): number {
  if (typeof explicit === 'number' && Number.isFinite(explicit)) return Math.max(0, Math.min(100, Math.round(explicit)));
  if (phase === 'COMPLETE') return 100;
  if (phase === 'EXECUTING') return 55;
  if (phase === 'BLOCKED') return 40;
  if (phase === 'VERIFYING') return 80;
  return 10;
}

function locate(agent: CursorAgent): { repoUrl?: string; branch?: string; prUrl?: string } {
  const repo = agent.repos?.find((item) => item.url);
  const git = agent.git?.branches?.find((item) => item.repoUrl || item.branch || item.prUrl);
  const gitUrl = git?.repoUrl ? (git.repoUrl.startsWith('http') ? git.repoUrl : `https://${git.repoUrl}`) : undefined;
  return {
    repoUrl: repo?.url || gitUrl,
    branch: git?.branch || (repo?.prUrl ? undefined : repo?.startingRef),
    prUrl: git?.prUrl || repo?.prUrl,
  };
}

function baseNode(partial: Pick<AgentNode, 'id' | 'name' | 'goal' | 'phase' | 'intent' | 'born'> & Partial<AgentNode>): AgentNode {
  return {
    slot: null,
    parentId: null,
    progress: progressFor(partial.phase),
    autonomy: 'AUTONOMOUS',
    priority: 'NORMAL',
    paused: false,
    archived: false,
    folded: false,
    ownConstraints: [],
    attentionSince: null,
    epoch: 0,
    ...partial,
  };
}

let turnSeq = 0;
function turn(agentId: string, level: Zoom, kind: Turn['kind'], title: string, body: string, at: number): Turn {
  turnSeq += 1;
  return { id: `live-${agentId}-${level}-${turnSeq}`, agentId, level, kind, title, body, from: 'agent', at };
}

export function normalizeFleet(sources: FleetSources): NormalizedFleet {
  turnSeq = 0;
  const childIds = new Set<string>();
  const projectIds = new Set(sources.projects.map((project) => project.id));
  const coordinatorIds = new Set(
    sources.projects.map((project) => project.coordinatorAgentId).filter((id): id is string => Boolean(id)),
  );
  for (const group of sources.projectAgents) {
    for (const agent of group.agents) {
      if (agent.id !== group.projectId && !coordinatorIds.has(agent.id)) childIds.add(agent.id);
    }
  }

  const agents: AgentNode[] = [];
  const turns: Turn[] = [];
  const pulse: PulseEvent[] = [];
  let born = 1;
  let slot = 1;

  for (const project of sources.projects) {
    if (project.status === 'ARCHIVED') continue;
    const id = project.id;
    const name = project.name?.trim() || id;
    const node = baseNode({
      id,
      name,
      goal: `Project coordinator ${name}`,
      phase: project.status === 'ACTIVE' ? 'DELEGATING' : 'PLANNING',
      intent: 'coordinator · child agents report here',
      born: born++,
      slot: slot <= 9 ? slot++ : null,
      origin: 'project',
      externalId: id,
      dashboardUrl: project.url,
      apiStatus: project.status,
    });
    agents.push(node);
    turns.push(
      turn(id, 1, 'signal', 'project', `${name} is a Project. Direct it to message the coordinator. Child agents are the work it delegated.`, sources.now),
    );
    if (project.url) {
      turns.push(turn(id, 3, 'trace', 'record', JSON.stringify({ id: project.id, status: project.status, coordinatorAgentId: project.coordinatorAgentId, url: project.url }, null, 2), sources.now));
    }
    pulse.push({ id: `pulse-${id}`, at: sources.now, agentId: id, kind: 'spawn', text: `project ${name}` });
  }

  const childrenByProject = new Map<string, CursorAgent[]>();
  for (const group of sources.projectAgents) childrenByProject.set(group.projectId, group.agents);

  for (const project of sources.projects) {
    if (project.status === 'ARCHIVED') continue;
    for (const agent of childrenByProject.get(project.id) ?? []) {
      if (agent.id === project.id || agent.id === project.coordinatorAgentId) continue;
      agents.push(cloudAgentNode(agent, project.id, null, born++));
      turns.push(...cloudAgentTurns(agent, [], sources.now));
    }
  }

  for (const agent of sources.agents) {
    if (childIds.has(agent.id) || projectIds.has(agent.id) || coordinatorIds.has(agent.id)) continue;
    if (agent.status === 'ARCHIVED') continue;
    agents.push(cloudAgentNode(agent, null, slot <= 9 ? slot++ : null, born++));
    turns.push(...cloudAgentTurns(agent, [], sources.now));
  }

  for (const bot of sources.bots) {
    const id = bot.id.startsWith('bridge:') ? bot.id : `bridge:${bot.id}`;
    const parentId = bot.parentId ? (agents.some((agent) => agent.id === bot.parentId) ? bot.parentId : `bridge:${bot.parentId}`) : null;
    const phase = bridgePhase(bot.phase);
    agents.push(
      baseNode({
        id,
        parentId,
        name: bot.name,
        goal: bot.summary || bot.name,
        phase,
        intent: bot.signal || bot.summary || bot.phase,
        born: born++,
        slot: parentId || slot > 9 ? null : slot++,
        origin: 'bridge',
        externalId: bot.id,
        progress: progressFor(phase, bot.progress),
        attentionSince: bot.decision ? sources.now : null,
        apiStatus: bot.phase,
      }),
    );
    turns.push(turn(id, 1, 'signal', 'bridge', bot.summary || bot.signal || bot.name, sources.now));
    if (bot.signal) turns.push(turn(id, 2, 'plan', 'signal', bot.signal, sources.now));
    if (bot.decision) {
      turns.push({
        id: `live-${id}-decision`,
        agentId: id,
        level: 1,
        kind: 'decision',
        title: bot.decision.prompt,
        body: bot.decision.prompt,
        from: 'agent',
        at: sources.now,
        decision: {
          prompt: bot.decision.prompt,
          options: bot.decision.options.map((option) => ({
            key: option.key,
            title: option.title,
            detail: option.detail ?? '',
            recommended: option.recommended,
          })),
        },
      });
    }
    pulse.push({ id: `pulse-${id}`, at: bot.updatedAt || sources.now, agentId: id, kind: 'escalation', text: `${bot.name}: ${bot.summary || bot.signal || bot.phase}` });
  }

  return { agents, turns, pulse };
}

function cloudAgentNode(agent: CursorAgent, parentId: string | null, slot: number | null, born: number): AgentNode {
  const phase = phaseForAgent(agent.status);
  const place = locate(agent);
  return baseNode({
    id: agent.id,
    parentId,
    slot,
    name: agent.name?.trim() || agent.id,
    goal: place.repoUrl ? `Work in ${place.repoUrl}` : 'Cloud agent',
    phase,
    intent: agent.status === 'ACTIVE' ? 'run in progress' : agent.status === 'IDLE' ? 'idle · follow-ups accepted' : (agent.status ?? 'cloud agent'),
    born,
    origin: 'agent',
    externalId: agent.id,
    latestRunId: agent.latestRunId ?? null,
    dashboardUrl: agent.url,
    repoUrl: place.repoUrl,
    branch: place.branch,
    prUrl: place.prUrl,
    workOnCurrentBranch: agent.workOnCurrentBranch,
    apiStatus: agent.status,
    archived: agent.status === 'ARCHIVED',
  });
}

export function cloudAgentTurns(agent: CursorAgent, runs: CursorRun[], now: number, messages: CursorConversationMessage[] = []): Turn[] {
  const latest = runs.find((run) => run.id === agent.latestRunId) ?? runs[0];
  const phase = phaseForAgent(agent.status, latest?.status);
  const pr = latest?.git?.branches?.find((branch) => branch.prUrl);
  const branch = latest?.git?.branches?.[0];
  const summary = [
    `${agent.name ?? agent.id} · ${agent.status ?? 'UNKNOWN'}${latest ? ` · run ${latest.status}` : ''}`,
    latest?.result ? latest.result : 'No terminal result on the latest run yet.',
    branch ? `branch ${branch.branch ?? '—'} · ${branch.repoUrl ?? ''}` : '',
    pr?.prUrl ? `PR ${pr.prUrl}` : '',
    agent.url ? agent.url : '',
  ]
    .filter(Boolean)
    .join('\n');
  const turns: Turn[] = [turn(agent.id, 1, 'signal', 'latest run', summary, now)];
  for (const run of runs) {
    turns.push(
      turn(
        agent.id,
        2,
        'plan',
        `run ${run.status ?? ''}`.trim(),
        [`id ${run.id}`, run.result ?? 'Run has no terminal result yet.', run.durationMs ? `${run.durationMs}ms` : ''].filter(Boolean).join('\n'),
        Date.parse(run.createdAt ?? '') || now,
      ),
    );
  }
  for (const message of messages) {
    turns.push(
      turn(
        agent.id,
        2,
        message.type === 'user_message' ? 'directive' : 'plan',
        message.type ?? 'message',
        message.text ?? '',
        now,
      ),
    );
  }
  turns.push(
    turn(
      agent.id,
      3,
      'trace',
      'api record',
      JSON.stringify({ agent: { id: agent.id, status: agent.status, latestRunId: agent.latestRunId, url: agent.url, repos: agent.repos }, runs }, null, 2),
      now,
    ),
  );
  void phase;
  return turns;
}

function bridgePhase(phase: string | undefined): Phase {
  const value = (phase ?? '').toUpperCase();
  if (value === 'PLANNING' || value === 'DELEGATING' || value === 'EXECUTING' || value === 'VERIFYING' || value === 'DECISION' || value === 'BLOCKED' || value === 'COMPLETE') {
    return value;
  }
  if (value === 'ACTIVE' || value === 'RUNNING') return 'EXECUTING';
  if (value === 'IDLE' || value === 'FINISHED') return 'COMPLETE';
  if (value === 'ERROR') return 'BLOCKED';
  return 'EXECUTING';
}

export function formatCursorError(status: number, body: unknown): string {
  if (body && typeof body === 'object' && 'error' in body) {
    const error = (body as { error?: { code?: string; message?: string } }).error;
    if (error && (error.code || error.message)) return `live ${status} ${error.code ?? ''} ${error.message ?? ''}`.replace(/\s+/g, ' ').trim();
  }
  if (typeof body === 'string' && body.trim()) return `live ${status} ${body.trim().slice(0, 240)}`;
  return `live ${status}`;
}

import { describe, expect, it } from 'vitest';
import { formatCursorError, normalizeFleet, phaseForAgent } from './normalize';
import type { CursorAgent, CursorProject } from './types';

const project: CursorProject = {
  id: 'bc-00000000-0000-0000-0000-000000000001',
  name: 'Payments migration',
  status: 'ACTIVE',
  coordinatorAgentId: 'bc-00000000-0000-0000-0000-000000000001',
  url: 'https://cursor.com/agents/bc-00000000-0000-0000-0000-000000000001',
  createdAt: '2026-04-13T18:30:00.000Z',
  updatedAt: '2026-04-13T18:45:00.000Z',
};

const child: CursorAgent = {
  id: 'bc-00000000-0000-0000-0000-000000000002',
  name: 'Move refunds to the new payments client',
  status: 'ACTIVE',
  latestRunId: 'run-00000000-0000-0000-0000-000000000002',
  url: 'https://cursor.com/agents/bc-00000000-0000-0000-0000-000000000002',
  repos: [{ url: 'https://github.com/your-org/your-repo', startingRef: 'main' }],
};

const standalone: CursorAgent = {
  id: 'bc-00000000-0000-0000-0000-000000000009',
  name: 'Add README with setup instructions',
  status: 'IDLE',
  latestRunId: 'run-00000000-0000-0000-0000-000000000001',
  url: 'https://cursor.com/agents/bc-00000000-0000-0000-0000-000000000009',
};

describe('fleet normalization', () => {
  it('nests project agents under the project and keeps standalone agents at the root', () => {
    const fleet = normalizeFleet({
      projects: [project],
      projectAgents: [{ projectId: project.id, agents: [child, { ...project, id: project.id, status: 'ACTIVE' }] }],
      agents: [child, standalone, { id: project.id, name: project.name, status: 'ACTIVE' }],
      bots: [],
      now: 10,
    });
    const rootIds = fleet.agents.filter((agent) => !agent.parentId).map((agent) => agent.id);
    expect(rootIds).toEqual([project.id, standalone.id]);
    const nested = fleet.agents.find((agent) => agent.id === child.id);
    expect(nested?.parentId).toBe(project.id);
    expect(nested?.origin).toBe('agent');
    expect(nested?.phase).toBe('EXECUTING');
    expect(fleet.agents.find((agent) => agent.id === standalone.id)?.phase).toBe('PLANNING');
    expect(fleet.turns.some((turn) => turn.agentId === child.id && turn.level === 1)).toBe(true);
    expect(fleet.turns.some((turn) => turn.agentId === child.id && turn.level === 3)).toBe(true);
  });

  it('maps run status and cursor errors without inventing a second schema', () => {
    expect(phaseForAgent('IDLE', 'RUNNING')).toBe('EXECUTING');
    expect(phaseForAgent('ACTIVE', 'ERROR')).toBe('BLOCKED');
    expect(phaseForAgent('IDLE', 'FINISHED')).toBe('COMPLETE');
    expect(formatCursorError(409, { error: { code: 'agent_busy', message: 'another run is active' } })).toBe(
      'live 409 agent_busy another run is active',
    );
  });

  it('merges a bridged bot as its own tree node', () => {
    const fleet = normalizeFleet({
      projects: [],
      projectAgents: [],
      agents: [],
      bots: [
        {
          id: 'review-bot',
          name: 'review-bot',
          phase: 'DECISION',
          progress: 40,
          summary: 'Need a call on the rollout',
          signal: 'two release paths',
          updatedAt: 5,
          decision: { prompt: 'Which rollout?', options: [{ key: '1', title: 'Flag', detail: 'safe' }] },
        },
      ],
      now: 10,
    });
    const bot = fleet.agents.find((agent) => agent.id === 'bridge:review-bot');
    expect(bot?.origin).toBe('bridge');
    expect(bot?.phase).toBe('DECISION');
    expect(fleet.turns.some((turn) => turn.agentId === bot?.id && turn.decision?.prompt === 'Which rollout?')).toBe(true);
  });
});

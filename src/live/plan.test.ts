import { describe, expect, it } from 'vitest';
import type { AgentNode } from '../types';
import { cursorCreateBody, cursorFollowUpBody, cursorProjectChatBody, planCancel, planCreate, planSend } from './plan';

function node(partial: Partial<AgentNode> & Pick<AgentNode, 'id' | 'origin'>): AgentNode {
  return {
    slot: null,
    parentId: null,
    name: partial.id,
    goal: 'goal',
    phase: 'EXECUTING',
    progress: 10,
    intent: 'working',
    autonomy: 'AUTONOMOUS',
    priority: 'NORMAL',
    paused: false,
    archived: false,
    folded: false,
    ownConstraints: [],
    attentionSince: null,
    epoch: 0,
    born: 1,
    ...partial,
  };
}

describe('live dispatch', () => {
  it('steers an active cloud agent with the v1 delivery field and follows up when idle', () => {
    const active = node({ id: 'bc-1', origin: 'agent', externalId: 'bc-1', apiStatus: 'ACTIVE', phase: 'EXECUTING' });
    const steer = planSend(active, 'steer', 'Also cover the error path');
    expect(steer).toMatchObject({
      requests: [{ method: 'POST', path: '/api/live/agents/bc-1/runs', body: { text: 'Also cover the error path', delivery: 'steer' } }],
    });
    const idle = node({ id: 'bc-2', origin: 'agent', externalId: 'bc-2', apiStatus: 'IDLE', phase: 'PLANNING' });
    const follow = planSend(idle, 'direct', 'Also add troubleshooting steps');
    expect(follow).toMatchObject({
      requests: [{ method: 'POST', path: '/api/live/agents/bc-2/runs', body: { text: 'Also add troubleshooting steps' } }],
    });
    expect(cursorFollowUpBody('Also cover the error path', true)).toEqual({
      prompt: { text: 'Also cover the error path' },
      delivery: 'steer',
    });
    expect(cursorFollowUpBody('Also add troubleshooting steps', false)).toEqual({
      prompt: { text: 'Also add troubleshooting steps' },
    });
  });

  it('messages a project chat and refuses to cancel without a run id', () => {
    const project = node({ id: 'bc-p', origin: 'project', externalId: 'bc-p', phase: 'DELEGATING' });
    expect(planSend(project, 'direct', 'Triage the checkout bugs')).toMatchObject({
      requests: [{ method: 'POST', path: '/api/live/projects/bc-p/chat', body: { text: 'Triage the checkout bugs' } }],
    });
    expect(cursorProjectChatBody('Triage the checkout bugs')).toEqual({
      prompt: { text: 'Triage the checkout bugs' },
      conversationKey: 'agentmux',
    });
    const missing = node({ id: 'bc-3', origin: 'agent', externalId: 'bc-3', latestRunId: null });
    expect(planCancel(missing)).toEqual({ error: 'bc-3 has no latestRunId to cancel' });
  });

  it('builds the create-agent body with the documented prompt and repos shape', () => {
    expect(cursorCreateBody({ prompt: 'Add a README', repo: 'https://github.com/lcul123/agentmux', name: 'readme', branch: 'main' })).toEqual({
      prompt: { text: 'Add a README' },
      name: 'readme',
      repos: [{ url: 'https://github.com/lcul123/agentmux', startingRef: 'main' }],
    });
    expect(
      cursorCreateBody({
        prompt: 'Review it',
        repo: 'https://github.com/lcul123/haul-tix',
        prUrl: 'https://github.com/lcul123/haul-tix/pull/482',
        workOnCurrentBranch: true,
        autoCreatePR: true,
      }),
    ).toEqual({
      prompt: { text: 'Review it' },
      repos: [{ url: 'https://github.com/lcul123/haul-tix', prUrl: 'https://github.com/lcul123/haul-tix/pull/482' }],
      workOnCurrentBranch: true,
      autoCreatePR: true,
    });
    expect(planCreate({ prompt: 'Add a README', repoUrl: 'https://github.com/lcul123/agentmux' })).toMatchObject({
      requests: [{ method: 'POST', path: '/api/live/agents', body: { prompt: 'Add a README', repo: 'https://github.com/lcul123/agentmux' } }],
    });
  });
});

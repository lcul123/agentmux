import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fetchArtifact, isArtifactPath } from './artifacts';
import { createBridgeStore } from './bridgeStore';
import { basicAuthHeader } from './cursorApi';
import { handleApi } from './handle';
import type { LiveEnv } from './cursorApi';

const env: LiveEnv = {
  apiKey: 'test-key',
  apiBase: 'https://api.cursor.com',
  defaultRepo: 'https://github.com/lcul123/agentmux',
  bridgeSecret: 'bridge-secret',
  githubToken: null,
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('live proxy', () => {
  it('never returns the API key from health', async () => {
    const bridge = createBridgeStore(path.join(os.tmpdir(), `agentmux-bridge-${Date.now()}-health.json`));
    const result = await handleApi('GET', '/api/live/health', undefined, { env, bridge });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      configured: true,
      apiBase: 'https://api.cursor.com',
      defaultRepo: 'https://github.com/lcul123/agentmux',
      bridgeEnabled: true,
      githubConfigured: false,
    });
    expect(JSON.stringify(result.body)).not.toContain('test-key');
    expect(basicAuthHeader('test-key')).toBe(`Basic ${Buffer.from('test-key:').toString('base64')}`);
  });

  it('lists projects and their agents, then posts a steer with the v1 body', async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : undefined });
      if (url.includes('/v1/projects?')) {
        return jsonResponse(200, { items: [{ id: 'bc-p', name: 'Payments migration', status: 'ACTIVE', coordinatorAgentId: 'bc-p' }] });
      }
      if (url.includes('/v1/projects/bc-p/agents')) {
        return jsonResponse(200, { items: [{ id: 'bc-child', name: 'refunds', status: 'ACTIVE', latestRunId: 'run-2' }] });
      }
      if (url.includes('/v1/agents?')) return jsonResponse(200, { items: [{ id: 'bc-solo', name: 'readme', status: 'IDLE', latestRunId: 'run-1' }] });
      if (url.endsWith('/v1/agents/bc-child/runs') && init?.method === 'POST') {
        return jsonResponse(202, { delivery: 'steered', runId: 'run-2' });
      }
      if (url.includes('/v1/agents/bc-child/runs/run-2/cancel')) return jsonResponse(200, { id: 'run-2' });
      return jsonResponse(404, { error: { code: 'not_found', message: url } });
    };
    const bridge = createBridgeStore(path.join(os.tmpdir(), `agentmux-bridge-${Date.now()}-fleet.json`));
    const fleet = await handleApi('GET', '/api/live/fleet', undefined, { env, bridge, fetchImpl });
    expect(fleet.status).toBe(200);
    const body = fleet.body as { agents: { id: string; parentId: string | null }[] };
    expect(body.agents.find((agent) => agent.id === 'bc-child')?.parentId).toBe('bc-p');
    expect(body.agents.some((agent) => agent.id === 'bc-solo' && agent.parentId === null)).toBe(true);
    expect(calls.some((call) => call.url.startsWith('https://api.cursor.com/v1/projects?'))).toBe(true);
    expect(calls.some((call) => call.url.includes('/v1/projects/bc-p/agents?'))).toBe(true);

    const steer = await handleApi('POST', '/api/live/agents/bc-child/runs', { text: 'Also cover the error path', delivery: 'steer' }, { env, bridge, fetchImpl });
    expect(steer.status).toBe(202);
    const posted = calls.find((call) => call.method === 'POST' && call.url.endsWith('/v1/agents/bc-child/runs'));
    expect(JSON.parse(posted?.body ?? '{}')).toEqual({ prompt: { text: 'Also cover the error path' }, delivery: 'steer' });

    const cancel = await handleApi('POST', '/api/live/agents/bc-child/cancel', { runId: 'run-2' }, { env, bridge, fetchImpl });
    expect(cancel.status).toBe(200);
    expect(calls.some((call) => call.url.endsWith('/v1/agents/bc-child/runs/run-2/cancel'))).toBe(true);
  });

  it('surfaces cursor error bodies and requires the bridge secret', async () => {
    const fetchImpl: typeof fetch = async () => jsonResponse(409, { error: { code: 'agent_busy', message: 'another run is active' } });
    const bridge = createBridgeStore(path.join(os.tmpdir(), `agentmux-bridge-${Date.now()}-err.json`));
    const denied = await handleApi('POST', '/api/bridge/events', { botId: 'review-bot' }, { env, bridge, fetchImpl });
    expect(denied.status).toBe(401);
    const accepted = await handleApi(
      'POST',
      '/api/bridge/events',
      { botId: 'review-bot', botName: 'review-bot', phase: 'DECISION', summary: 'Need a call' },
      { env, bridge, fetchImpl },
      'Bearer bridge-secret',
    );
    expect(accepted.status).toBe(202);
    expect(bridge.get('review-bot')?.summary).toBe('Need a call');
    const createCalls: { url: string; body?: string }[] = [];
    const created = await handleApi('POST', '/api/live/agents', { prompt: 'set up a simple browser tic tac toe game' }, {
      env: { ...env, defaultRepo: null },
      bridge,
      fetchImpl: async (input, init) => {
        createCalls.push({ url: String(input), body: typeof init?.body === 'string' ? init.body : undefined });
        return jsonResponse(200, { agent: { id: 'bc-tic', name: 'Tic tac toe', status: 'ACTIVE', latestRunId: 'run-tic' }, run: { id: 'run-tic', status: 'CREATING' } });
      },
    });
    expect(created.status).toBe(200);
    const createCall = createCalls.find((call) => call.url.endsWith('/v1/agents'));
    expect(JSON.parse(createCall?.body ?? '{}')).toEqual({ prompt: { text: 'set up a simple browser tic tac toe game' } });
    const busy = await handleApi('POST', '/api/live/agents/bc-1/runs', { text: 'hello' }, { env, bridge, fetchImpl });
    expect(busy.status).toBe(409);
    expect(JSON.stringify(busy.body)).toContain('agent_busy');
  });

  it('does not attach AGENTMUX_DEFAULT_REPO when the launch names no repo', async () => {
    const calls: { body?: string }[] = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      calls.push({ body: typeof init?.body === 'string' ? init.body : undefined });
      return jsonResponse(200, { agent: { id: 'bc-1', status: 'ACTIVE' }, run: { id: 'run-1', status: 'CREATING' } });
    };
    const bridge = createBridgeStore(path.join(os.tmpdir(), `agentmux-bridge-${Date.now()}-norepo.json`));
    const created = await handleApi('POST', '/api/live/agents', { prompt: 'no repo please' }, { env, bridge, fetchImpl });
    expect(created.status).toBe(200);
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({ prompt: { text: 'no repo please' } });
    const branched = await handleApi(
      'POST',
      '/api/live/agents',
      {
        prompt: 'add rate limiting',
        repo: 'https://github.com/lcul123/haul-tix',
        branch: 'feature/login',
        workOnCurrentBranch: true,
        autoCreatePR: true,
      },
      { env, bridge, fetchImpl },
    );
    expect(branched.status).toBe(200);
    expect(JSON.parse(calls[1]?.body ?? '{}')).toEqual({
      prompt: { text: 'add rate limiting' },
      repos: [{ url: 'https://github.com/lcul123/haul-tix', startingRef: 'feature/login' }],
      workOnCurrentBranch: true,
      autoCreatePR: true,
    });
  });

  it('caches GET /v0/repositories and refuses a refresh inside the rate limit', async () => {
    const file = path.join(os.tmpdir(), `agentmux-repos-${Date.now()}.json`);
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      calls.push(String(input));
      return jsonResponse(200, {
        repositories: [{ owner: 'lcul123', name: 'haul-tix', repository: 'https://github.com/lcul123/haul-tix' }],
      });
    };
    const bridge = createBridgeStore(path.join(os.tmpdir(), `agentmux-bridge-${Date.now()}-repos.json`));
    const first = await handleApi('POST', '/api/live/repos/refresh', undefined, { env, bridge, fetchImpl, repoCacheFile: file, now: 1_000_000 });
    expect(first.status).toBe(200);
    expect(calls.some((url) => url.endsWith('/v0/repositories'))).toBe(true);
    const again = await handleApi('POST', '/api/live/repos/refresh', undefined, { env, bridge, fetchImpl, repoCacheFile: file, now: 1_001_000 });
    expect(again.status).toBe(429);
    expect(JSON.stringify(again.body)).toContain('5 repository lists');
    expect(calls.filter((url) => url.endsWith('/v0/repositories'))).toHaveLength(1);
    const cached = await handleApi('GET', '/api/live/repos', undefined, { env, bridge, fetchImpl, repoCacheFile: file });
    expect(JSON.stringify(cached.body)).toContain('haul-tix');
  });

  it('shows the GitHub token guide and creates a repo without calling the installations API', async () => {
    const bridge = createBridgeStore(path.join(os.tmpdir(), `agentmux-bridge-${Date.now()}-gh.json`));
    const guide = await handleApi('POST', '/api/github/repos', { name: 'tic-tac-toe', private: true }, { env, bridge, fetchImpl: async () => { throw new Error('github should not be called'); } });
    expect(guide.status).toBe(200);
    expect(JSON.stringify(guide.body)).toContain('GITHUB_TOKEN is not set');
    expect(JSON.stringify(guide.body)).toContain('settings/installations');

    const calls: { url: string; body?: string }[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), body: typeof init?.body === 'string' ? init.body : undefined });
      return jsonResponse(201, { id: 9, name: 'tic-tac-toe', full_name: 'lcul123/tic-tac-toe', html_url: 'https://github.com/lcul123/tic-tac-toe', owner: { login: 'lcul123' } });
    };
    const file = path.join(os.tmpdir(), `agentmux-repos-${Date.now()}-new.json`);
    const created = await handleApi('POST', '/api/github/repos', { name: 'tic-tac-toe', private: true }, { env: { ...env, githubToken: 'gh-token' }, bridge, fetchImpl, repoCacheFile: file });
    expect(created.status).toBe(201);
    expect(JSON.parse(calls[0]?.body ?? '{}')).toMatchObject({ name: 'tic-tac-toe', private: true, auto_init: true });
    expect(calls.some((call) => call.url.includes('/installations'))).toBe(false);
    expect(JSON.stringify(created.body)).toContain('https://github.com/lcul123/tic-tac-toe');
    expect(JSON.stringify(created.body)).toContain('All repositories');
  });

  it('loads a run dossier and proxies artifact bytes without returning the presigned URL', async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/runs?')) {
        return jsonResponse(200, { items: [{ id: 'run-tic', agentId: 'bc-tic', status: 'FINISHED', createdAt: '2026-04-13T18:30:00.000Z' }] });
      }
      if (url.endsWith('/runs/run-tic')) {
        return jsonResponse(200, {
          id: 'run-tic',
          status: 'FINISHED',
          durationMs: 12357,
          result: 'Built a browser tic-tac-toe game.',
          git: { branches: [{ repoUrl: 'github.com/lcul123/tic-tac-toe', branch: 'cursor/tic-tac-toe-ae43', prUrl: 'https://github.com/lcul123/tic-tac-toe/pull/1' }] },
        });
      }
      if (url.endsWith('/artifacts')) return jsonResponse(200, { items: [{ path: 'artifacts/board.png', sizeBytes: 12, updatedAt: '2026-04-13T18:45:00.000Z' }] });
      if (url.includes('/artifacts/download')) return jsonResponse(200, { url: 'https://cloud-agent-artifacts.s3.us-east-1.amazonaws.com/board.png?sig=secret', expiresAt: '2026-04-13T19:00:00.000Z' });
      if (url.includes('cloud-agent-artifacts')) return new Response(Uint8Array.from([1, 2, 3, 4]), { status: 200, headers: { 'Content-Type': 'image/png' } });
      return jsonResponse(404, { error: { code: 'not_found', message: url } });
    };
    const bridge = createBridgeStore(path.join(os.tmpdir(), `agentmux-bridge-${Date.now()}-dossier.json`));
    const dossier = await handleApi('GET', '/api/live/agents/bc-tic/dossier', undefined, { env, bridge, fetchImpl });
    expect(dossier.status).toBe(200);
    expect(JSON.stringify(dossier.body)).toContain('Built a browser tic-tac-toe game.');
    expect(JSON.stringify(dossier.body)).toContain('artifacts/board.png');
    expect(JSON.stringify(dossier.body)).not.toContain('sig=secret');
    expect(isArtifactPath('../secrets')).toBe(false);
    expect(isArtifactPath('artifacts/../secrets')).toBe(false);
    const proxied = await fetchArtifact(env, 'bc-tic', 'artifacts/board.png', fetchImpl);
    expect(proxied.ok).toBe(true);
    if (proxied.ok) {
      expect(proxied.file.contentType).toBe('image/png');
      expect(Array.from(proxied.file.bytes)).toEqual([1, 2, 3, 4]);
      expect(JSON.stringify(proxied.file)).not.toContain('sig=secret');
    }
    const rejected = await fetchArtifact(env, 'bc-tic', 'artifacts/../secrets', fetchImpl);
    expect(rejected.ok).toBe(false);
    expect(calls.some((url) => url.includes('/v1/agents/bc-tic/runs/run-tic'))).toBe(true);
  });
});

describe('bridge store', () => {
  it('persists a bot and nests sub-agents from an event', () => {
    const file = path.join(os.tmpdir(), `agentmux-bridge-${Date.now()}.json`);
    const store = createBridgeStore(file);
    store.register({ id: 'review-bot', name: 'review-bot', webhookUrl: 'https://example.com/hook', secret: 's' });
    store.ingest({
      botId: 'review-bot',
      botName: 'review-bot',
      phase: 'DELEGATING',
      summary: 'splitting the review',
      subAgents: [{ botId: 'style', botName: 'style', phase: 'EXECUTING', summary: 'reading the diff' }],
    });
    const reloaded = createBridgeStore(file);
    expect(reloaded.get('review-bot')?.webhookUrl).toBe('https://example.com/hook');
    expect(reloaded.get('style')?.parentId).toBe('review-bot');
    fs.unlinkSync(file);
  });
});

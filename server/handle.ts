import { cloudAgentTurns, formatCursorError, normalizeFleet } from '../src/live/normalize';
import { parseRepositoryList, refreshGate } from '../src/live/target';
import type { CursorAgent, CursorProject, CursorRun, BridgeEvent } from '../src/live/types';
import type { BridgeStore } from './bridgeStore';
import { createGithubRepo, REPO_SETUP_GUIDE } from './github';
import { defaultRepoCacheFile, readRepoCache, rememberRefresh, writeRepoCache } from './repoCache';
import {
  createAgentPayload,
  cursorRequest,
  errorMessage,
  followUpPayload,
  projectChatPayload,
  readLiveEnv,
  type LiveEnv,
} from './cursorApi';

export interface ApiResult {
  status: number;
  body: unknown;
  stream?: { path: string };
}

export interface ApiDeps {
  env: LiveEnv;
  bridge: BridgeStore;
  fetchImpl?: typeof fetch;
  repoCacheFile?: string;
  now?: number;
}

const detailMemo = new Map<string, { at: number; fields: Partial<CursorAgent> }>();

async function fillRepoDetails(env: LiveEnv, agents: CursorAgent[], fetchImpl: typeof fetch, now: number): Promise<void> {
  const need = agents.filter((agent) => agent.id && !agent.repos?.some((repo) => repo.url)).slice(0, 6);
  await Promise.all(
    need.map(async (agent) => {
      const cached = detailMemo.get(agent.id);
      if (cached && now - cached.at < 60_000) {
        Object.assign(agent, cached.fields);
        return;
      }
      const result = await cursorRequest(env, `/v1/agents/${encodeURIComponent(agent.id)}`, {}, fetchImpl);
      if (result.status >= 400 || !result.body || typeof result.body !== 'object') return;
      const full = result.body as CursorAgent;
      const fields: Partial<CursorAgent> = {
        repos: full.repos,
        workOnCurrentBranch: full.workOnCurrentBranch,
        autoCreatePR: full.autoCreatePR,
        git: full.git,
      };
      detailMemo.set(agent.id, { at: now, fields });
      Object.assign(agent, fields);
    }),
  );
}

async function listItems<T>(env: LiveEnv, path: string, fetchImpl: typeof fetch, extra?: Record<string, string>): Promise<{ items: T[]; error?: string }> {
  const items: T[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 4; page += 1) {
    const query = new URLSearchParams({ limit: '50', ...extra });
    if (cursor) query.set('cursor', cursor);
    const result = await cursorRequest(env, `${path}?${query.toString()}`, {}, fetchImpl);
    if (result.status >= 400) return { items, error: errorMessage(result.status, result.body) };
    const body = (result.body ?? {}) as { items?: T[]; nextCursor?: string };
    items.push(...(body.items ?? []));
    if (!body.nextCursor) break;
    cursor = body.nextCursor;
  }
  return { items };
}

export async function handleApi(method: string, pathname: string, body: unknown, deps: ApiDeps, authHeader?: string): Promise<ApiResult> {
  const env = deps.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const path = pathname.split('?')[0] ?? pathname;

  if (method === 'GET' && path === '/api/live/health') {
    return {
      status: 200,
      body: {
        configured: Boolean(env.apiKey),
        apiBase: env.apiBase,
        defaultRepo: env.defaultRepo,
        bridgeEnabled: true,
        githubConfigured: Boolean(env.githubToken),
      },
    };
  }

  if (method === 'GET' && path === '/api/live/repos') {
    const cache = readRepoCache(deps.repoCacheFile ?? defaultRepoCacheFile());
    return { status: 200, body: { repositories: cache.repositories, fetchedAt: cache.fetchedAt, githubConfigured: Boolean(env.githubToken) } };
  }

  if (method === 'POST' && path === '/api/live/repos/refresh') {
    const file = deps.repoCacheFile ?? defaultRepoCacheFile();
    const cache = readRepoCache(file);
    const now = deps.now ?? Date.now();
    const gate = refreshGate(cache.stamps, now);
    if (!gate.ok) {
      return { status: 429, body: { error: { code: 'rate_limited', message: gate.message }, repositories: cache.repositories } };
    }
    const result = await cursorRequest(env, '/v0/repositories', {}, fetchImpl);
    if (result.status >= 400) return { status: result.status, body: result.body };
    const repositories = parseRepositoryList(result.body);
    writeRepoCache(file, rememberRefresh(cache, repositories, now));
    return { status: 200, body: { repositories, fetchedAt: now, githubConfigured: Boolean(env.githubToken) } };
  }

  if (method === 'POST' && path === '/api/github/repos') {
    if (!env.githubToken) return { status: 200, body: { setup: true, message: REPO_SETUP_GUIDE } };
    const input = asRecord(body);
    const name = stringField(input, 'name');
    if (!name) return { status: 400, body: { error: { code: 'validation_error', message: 'name is required' } } };
    const created = await createGithubRepo(env.githubToken, name, input.private !== false, fetchImpl);
    if (!created.ok) return { status: created.status, body: { error: { code: 'github_error', message: created.message } } };
    const file = deps.repoCacheFile ?? defaultRepoCacheFile();
    const cache = readRepoCache(file);
    const repositories = [...cache.repositories.filter((repo) => repo.repository !== created.created.repo.repository), created.created.repo];
    writeRepoCache(file, { ...cache, repositories });
    return { status: 201, body: { created: created.created.repo, hint: created.created.hint, launch: stringField(input, 'launch') ?? null } };
  }

  if (env.bridgeSecret && bridgeNeedsSecret(method, path) && authHeader !== `Bearer ${env.bridgeSecret}`) {
    return { status: 401, body: { error: { code: 'unauthorized', message: 'AGENTMUX_BRIDGE_SECRET bearer token required' } } };
  }

  if (method === 'GET' && path === '/api/bridge/bots') {
    return { status: 200, body: { bots: deps.bridge.list().map(publicBot) } };
  }

  if (method === 'POST' && path === '/api/bridge/bots') {
    const input = asRecord(body);
    const id = stringField(input, 'id');
    if (!id) return { status: 400, body: { error: { code: 'validation_error', message: 'id is required' } } };
    const bot = deps.bridge.register({
      id,
      name: stringField(input, 'name'),
      webhookUrl: stringField(input, 'webhookUrl'),
      secret: stringField(input, 'secret'),
    });
    return { status: 201, body: { bot: publicBot(bot) } };
  }

  if (method === 'POST' && path === '/api/bridge/events') {
    const event = asRecord(body) as unknown as BridgeEvent;
    if (!event?.botId) return { status: 400, body: { error: { code: 'validation_error', message: 'botId is required' } } };
    deps.bridge.ingest(event);
    return { status: 202, body: { ok: true, bots: deps.bridge.list().length } };
  }

  const directive = path.match(/^\/api\/bridge\/bots\/([^/]+)\/directive$/);
  if (method === 'POST' && directive?.[1]) {
    const id = decodeURIComponent(directive[1]);
    const bot = deps.bridge.get(id);
    if (!bot) return { status: 404, body: { error: { code: 'not_found', message: `no bridged bot ${id}` } } };
    if (!bot.webhookUrl) return { status: 409, body: { error: { code: 'no_webhook', message: `${bot.name} has no webhookUrl` } } };
    const payload = asRecord(body);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (bot.secret) headers.Authorization = `Bearer ${bot.secret}`;
    const response = await fetchImpl(bot.webhookUrl, { method: 'POST', headers, body: JSON.stringify({ botId: id, ...payload }) });
    const text = await response.text();
    if (!response.ok) return { status: response.status, body: { error: { code: 'webhook_failed', message: text.slice(0, 240) || response.statusText } } };
    return { status: 200, body: { ok: true } };
  }

  if (method === 'GET' && path === '/api/live/fleet') {
    let cursorError: string | undefined;
    let projects: CursorProject[] = [];
    let agents: CursorAgent[] = [];
    const projectAgents: { projectId: string; agents: CursorAgent[] }[] = [];
    if (env.apiKey) {
      const projectList = await listItems<CursorProject>(env, '/v1/projects', fetchImpl, { includeArchived: 'false' });
      if (projectList.error) cursorError = projectList.error;
      projects = projectList.items.filter((project) => project.status !== 'ARCHIVED').slice(0, 20);
      for (const project of projects) {
        const children = await listItems<CursorAgent>(env, `/v1/projects/${encodeURIComponent(project.id)}/agents`, fetchImpl);
        if (children.error && !cursorError) cursorError = children.error;
        projectAgents.push({ projectId: project.id, agents: children.items });
      }
      const agentList = await listItems<CursorAgent>(env, '/v1/agents', fetchImpl, { includeArchived: 'false' });
      if (agentList.error && !cursorError) cursorError = agentList.error;
      agents = agentList.items;
      const now = deps.now ?? Date.now();
      await fillRepoDetails(env, agents, fetchImpl, now);
      for (const group of projectAgents) await fillRepoDetails(env, group.agents, fetchImpl, now);
    }
    const fleet = normalizeFleet({ projects, projectAgents, agents, bots: deps.bridge.list(), now: deps.now ?? Date.now() });
    return { status: 200, body: { ...fleet, cursorError: cursorError ?? null, configured: Boolean(env.apiKey) } };
  }

  const dossier = path.match(/^\/api\/live\/agents\/([^/]+)\/dossier$/);
  if (dossier?.[1] && method === 'GET') {
    const id = decodeURIComponent(dossier[1]);
    const listed = await cursorRequest(env, `/v1/agents/${encodeURIComponent(id)}/runs?limit=20`, {}, fetchImpl);
    if (listed.status >= 400) return { status: listed.status, body: listed.body };
    const items = ((listed.body as { items?: CursorRun[] }).items ?? []).slice(0, 8);
    const runsFull = await Promise.all(
      items.map(async (item) => {
        const full = await cursorRequest(env, `/v1/agents/${encodeURIComponent(id)}/runs/${encodeURIComponent(item.id)}`, {}, fetchImpl);
        return full.status < 400 && full.body && typeof full.body === 'object' ? (full.body as CursorRun) : item;
      }),
    );
    const artifacts = await cursorRequest(env, `/v1/agents/${encodeURIComponent(id)}/artifacts`, {}, fetchImpl);
    const artifactItems = artifacts.status < 400 ? ((artifacts.body as { items?: { path?: string; sizeBytes?: number; updatedAt?: string }[] }).items ?? []) : [];
    return { status: 200, body: { runs: runsFull, artifacts: artifactItems } };
  }

  const runs = path.match(/^\/api\/live\/agents\/([^/]+)\/runs$/);
  if (runs?.[1] && method === 'GET') {
    const id = decodeURIComponent(runs[1]);
    const agentResult = await cursorRequest(env, `/v1/agents/${encodeURIComponent(id)}`, {}, fetchImpl);
    if (agentResult.status >= 400) return { status: agentResult.status, body: agentResult.body };
    const runResult = await cursorRequest(env, `/v1/agents/${encodeURIComponent(id)}/runs?limit=20`, {}, fetchImpl);
    if (runResult.status >= 400) return { status: runResult.status, body: runResult.body };
    const conversation = await cursorRequest(env, `/v0/agents/${encodeURIComponent(id)}/conversation`, {}, fetchImpl);
    const messages = conversation.status < 400 ? ((conversation.body as { messages?: { id?: string; type?: string; text?: string }[] }).messages ?? []) : [];
    const agent = agentResult.body as CursorAgent;
    const items = ((runResult.body as { items?: CursorRun[] }).items ?? []);
    return { status: 200, body: { agent, runs: items, turns: cloudAgentTurns(agent, items, Date.now(), messages) } };
  }

  if (runs?.[1] && method === 'POST') {
    const id = decodeURIComponent(runs[1]);
    const input = asRecord(body);
    const text = stringField(input, 'text');
    if (!text) return { status: 400, body: { error: { code: 'validation_error', message: 'text is required' } } };
    const result = await cursorRequest(
      env,
      `/v1/agents/${encodeURIComponent(id)}/runs`,
      { method: 'POST', body: followUpPayload(text, stringField(input, 'delivery')) },
      fetchImpl,
    );
    return { status: result.status, body: result.body };
  }

  const stream = path.match(/^\/api\/live\/agents\/([^/]+)\/stream$/);
  if (stream?.[1] && method === 'GET') {
    if (!env.apiKey) return { status: 401, body: { error: { code: 'not_configured', message: 'CURSOR_API_KEY is not set' } } };
    return { status: 200, body: {}, stream: { path: `/v1/agents/${encodeURIComponent(decodeURIComponent(stream[1]))}/stream` } };
  }

  const cancel = path.match(/^\/api\/live\/agents\/([^/]+)\/cancel$/);
  if (cancel?.[1] && method === 'POST') {
    const runId = stringField(asRecord(body), 'runId');
    if (!runId) return { status: 400, body: { error: { code: 'validation_error', message: 'runId is required' } } };
    const result = await cursorRequest(env, `/v1/agents/${encodeURIComponent(decodeURIComponent(cancel[1]))}/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' }, fetchImpl);
    return { status: result.status, body: result.body };
  }

  const archive = path.match(/^\/api\/live\/agents\/([^/]+)\/archive$/);
  if (archive?.[1] && method === 'POST') {
    const result = await cursorRequest(env, `/v1/agents/${encodeURIComponent(decodeURIComponent(archive[1]))}/archive`, { method: 'POST' }, fetchImpl);
    return { status: result.status, body: result.body };
  }

  if (method === 'POST' && path === '/api/live/agents') {
    const input = asRecord(body);
    const prompt = stringField(input, 'prompt');
    if (!prompt) return { status: 400, body: { error: { code: 'validation_error', message: 'prompt is required' } } };
    const result = await cursorRequest(
      env,
      '/v1/agents',
      {
        method: 'POST',
        body: createAgentPayload({
          prompt,
          repo: stringField(input, 'repo') || null,
          branch: stringField(input, 'branch'),
          prUrl: stringField(input, 'prUrl'),
          workOnCurrentBranch: input.workOnCurrentBranch === true,
          autoCreatePR: input.autoCreatePR === true,
          name: stringField(input, 'name'),
        }),
      },
      fetchImpl,
    );
    return { status: result.status, body: result.body };
  }

  const chat = path.match(/^\/api\/live\/projects\/([^/]+)\/chat$/);
  if (chat?.[1] && method === 'POST') {
    const text = stringField(asRecord(body), 'text');
    if (!text) return { status: 400, body: { error: { code: 'validation_error', message: 'text is required' } } };
    const result = await cursorRequest(env, `/v1/projects/${encodeURIComponent(decodeURIComponent(chat[1]))}/chats`, { method: 'POST', body: projectChatPayload(text) }, fetchImpl);
    return { status: result.status, body: result.body };
  }

  return { status: 404, body: { error: { code: 'not_found', message: `${method} ${path} is not an AGENTMUX route` } } };
}

function bridgeNeedsSecret(method: string, path: string): boolean {
  if (!path.startsWith('/api/bridge')) return false;
  if (method === 'GET' && path === '/api/bridge/bots') return false;
  if (path.includes('/directive')) return false;
  return true;
}

function publicBot(bot: { id: string; name: string; webhookUrl?: string; phase: string; summary: string }) {
  return { id: bot.id, name: bot.name, webhookUrl: bot.webhookUrl ?? null, phase: bot.phase, summary: bot.summary };
}

function asRecord(body: unknown): Record<string, unknown> {
  return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
}

function stringField(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function bridgeFile(cwd = process.cwd()): string {
  return `${cwd}/.agentmux/bridge-state.json`;
}

export function envFromProcess(source: Record<string, string | undefined>): LiveEnv {
  return readLiveEnv(source);
}

export { formatCursorError };

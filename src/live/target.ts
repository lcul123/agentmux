import type { AgentNode, KnownRepo, LaunchTarget } from '../types';

export const INSTALL_URL = 'https://github.com/settings/installations';

export const REPO_SETUP_GUIDE = [
  'GITHUB_TOKEN is not set, so :repo new cannot create a repository. The browser never sees this token.',
  'Create a classic personal access token with the repo scope, or a fine-grained token with Account permissions → Administration: Read and write.',
  'Put GITHUB_TOKEN=... in .env.local and restart npm run dev.',
  `After the repo exists, Cursor still has to be allowed to use it. A token you create cannot list or update the Cursor GitHub App installation: GET /user/installations only accepts a GitHub App user-access token, and only the Cursor app can issue one.`,
  `Open ${INSTALL_URL} and add the repo, or set the Cursor app to All repositories so new repos work without another grant.`,
].join(' ');

export function normalizeRepo(url: string | undefined | null): string {
  if (!url) return '';
  return url
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/^github\.com\//, '')
    .replace(/\.git$/, '')
    .replace(/\/$/, '')
    .toLowerCase();
}

export function shortRepo(url: string | undefined | null): string {
  const norm = normalizeRepo(url);
  return norm || '';
}

export function sameRepo(a: string | undefined | null, b: string | undefined | null): boolean {
  return Boolean(a && b && normalizeRepo(a) === normalizeRepo(b));
}

export function repoLabel(target: Pick<LaunchTarget, 'repoUrl' | 'branch' | 'prUrl'>): string {
  if (!target.repoUrl) return 'no repo';
  const name = shortRepo(target.repoUrl);
  if (target.prUrl) return `${name}#pr`;
  if (target.branch) return `${name}@${target.branch}`;
  return name;
}

export function accessWarning(url: string): string {
  return `${shortRepo(url)} is not granted to the Cursor GitHub app. Open ${INSTALL_URL} and add it, or set the Cursor app to All repositories so new repos work without another grant. :repos refresh after you change access. Launch blocked.`;
}

export function mapLiveError(status: number, message?: string, code?: string): string {
  const raw = `live ${status} ${code ?? ''} ${message ?? ''}`.replace(/\s+/g, ' ').trim();
  if (status === 400 && /scm integration does not have access/i.test(message ?? '')) {
    return `${raw} — the Cursor GitHub app cannot see this repo. Open ${INSTALL_URL} and grant it, or set the Cursor app to All repositories so new repos work without another grant.`;
  }
  return raw;
}

export function reposFromAgents(agents: AgentNode[]): KnownRepo[] {
  const out: KnownRepo[] = [];
  for (const agent of agents) {
    const repository = agent.repoUrl;
    if (!repository) continue;
    const norm = normalizeRepo(repository);
    const slash = norm.lastIndexOf('/');
    if (slash <= 0) continue;
    const owner = norm.slice(0, slash);
    const name = norm.slice(slash + 1);
    if (!owner || !name) continue;
    const url = repository.startsWith('http') ? repository.replace(/\.git$/, '') : `https://github.com/${owner}/${name}`;
    if (out.some((repo) => sameRepo(repo.repository, url))) continue;
    out.push({ owner, name, repository: url, granted: false });
  }
  return out;
}

export function mergeRepos(current: KnownRepo[], incoming: KnownRepo[]): KnownRepo[] {
  const map = new Map<string, KnownRepo>();
  for (const repo of current) map.set(normalizeRepo(repo.repository), repo);
  for (const repo of incoming) {
    const key = normalizeRepo(repo.repository);
    const prev = map.get(key);
    if (!prev) map.set(key, repo);
    else map.set(key, { ...prev, owner: repo.owner || prev.owner, name: repo.name || prev.name, repository: repo.repository || prev.repository, granted: prev.granted || repo.granted });
  }
  return [...map.values()];
}

/** A refresh replaces the granted set and keeps repos that were only seen in the fleet. */
export function applyGranted(current: KnownRepo[], granted: KnownRepo[]): KnownRepo[] {
  const keys = new Set(granted.map((repo) => normalizeRepo(repo.repository)));
  const seen = current.filter((repo) => !repo.granted && !keys.has(normalizeRepo(repo.repository)));
  return [...granted.map((repo) => ({ ...repo, granted: true })), ...seen];
}

export function effectivePlace(agents: AgentNode[], agent: AgentNode | undefined): { repoUrl?: string; branch?: string; prUrl?: string } {
  let current = agent;
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    if (current.repoUrl || current.branch || current.prUrl) {
      return { repoUrl: current.repoUrl, branch: current.branch, prUrl: current.prUrl };
    }
    current = current.parentId ? agents.find((item) => item.id === current?.parentId) : undefined;
  }
  return {};
}

export interface ParsedLaunchLine {
  prompt: string;
  token: string | null;
  explicitNone: boolean;
  here: boolean;
  autoPr: boolean;
}

function looksLikeTarget(token: string, known: KnownRepo[]): boolean {
  if (token === 'none') return true;
  if (token.startsWith('http://') || token.startsWith('https://')) return true;
  if (token.includes('@') || token.includes('#') || token.includes('/')) return true;
  const name = token.toLowerCase();
  return known.some((repo) => repo.name.toLowerCase() === name || `${repo.owner}/${repo.name}`.toLowerCase() === name);
}

/** `:mission [repo[@branch|#pr]] [+here] [+pr] <prompt>`. A leading word is a target only when it matches a known repo or looks like owner/name, a url, or `none`. */
export function filterKnownRepos(repos: KnownRepo[], query: string): KnownRepo[] {
  const repoPart = query.split('@')[0]?.split('#')[0]?.toLowerCase() ?? '';
  if (!repoPart) return repos;
  return repos.filter((repo) => `${repo.owner}/${repo.name}`.toLowerCase().includes(repoPart) || repo.name.toLowerCase().includes(repoPart));
}

export function parseLaunchLine(rest: string, known: KnownRepo[]): ParsedLaunchLine {
  const parts = rest.trim().split(/\s+/).filter(Boolean);
  let here = false;
  let autoPr = false;
  const kept: string[] = [];
  for (const part of parts) {
    if (part === '+here') here = true;
    else if (part === '+pr') autoPr = true;
    else kept.push(part);
  }
  if (kept.length === 0) return { prompt: '', token: null, explicitNone: false, here, autoPr };
  const first = kept[0] ?? '';
  if (first === 'none' && kept.length > 1) {
    return { prompt: kept.slice(1).join(' '), token: null, explicitNone: true, here, autoPr };
  }
  if (looksLikeTarget(first, known) && first !== 'none' && kept.length > 1) {
    return { prompt: kept.slice(1).join(' '), token: first, explicitNone: false, here, autoPr };
  }
  return { prompt: kept.join(' '), token: null, explicitNone: false, here, autoPr };
}

function prUrlFor(repository: string, pr: string): string {
  if (pr.startsWith('http://') || pr.startsWith('https://')) return pr;
  const base = repository.replace(/\.git$/, '').replace(/\/$/, '');
  return `${base}/pull/${pr}`;
}

export function resolveRepoToken(token: string, known: KnownRepo[]): { url: string; branch?: string; prUrl?: string } | { error: string } {
  let repoPart = token.trim();
  let pr: string | undefined;
  const hash = repoPart.indexOf('#');
  if (hash >= 0) {
    pr = repoPart.slice(hash + 1);
    repoPart = repoPart.slice(0, hash);
  }
  let branch: string | undefined;
  if (!repoPart.startsWith('http://') && !repoPart.startsWith('https://')) {
    const at = repoPart.lastIndexOf('@');
    if (at >= 0) {
      branch = repoPart.slice(at + 1);
      repoPart = repoPart.slice(0, at);
    }
  }
  if (!repoPart) return { error: 'usage: repo[@branch|#pr]' };
  if (repoPart.startsWith('http://') || repoPart.startsWith('https://')) {
    return { url: repoPart, branch: pr ? undefined : branch, prUrl: pr ? prUrlFor(repoPart, pr) : undefined };
  }
  const lowered = repoPart.toLowerCase();
  const matches = known.filter(
    (repo) =>
      repo.name.toLowerCase() === lowered ||
      `${repo.owner}/${repo.name}`.toLowerCase() === lowered ||
      normalizeRepo(repo.repository) === lowered,
  );
  if (matches.length > 1) {
    return { error: `repo ${repoPart} is ambiguous: ${matches.map((repo) => `${repo.owner}/${repo.name}`).join(', ')}` };
  }
  const url = matches.length === 1 ? matches[0]!.repository : repoPart.includes('/') ? `https://github.com/${repoPart}` : '';
  if (!url) return { error: `unknown repo ${repoPart}. :repos refresh, or pass owner/name` };
  return { url, branch: pr ? undefined : branch, prUrl: pr ? prUrlFor(url, pr) : undefined };
}

export interface ResolveInput {
  token: string | null;
  explicitNone: boolean;
  here: boolean;
  autoPr: boolean;
  known: KnownRepo[];
  focused?: { repoUrl?: string; branch?: string; prUrl?: string };
  pinned?: LaunchTarget | null;
  last?: LaunchTarget | null;
  fallbackRepo?: string | null;
}

export function resolveLaunch(input: ResolveInput): { target: LaunchTarget } | { error: string } {
  let target: LaunchTarget;
  if (input.explicitNone) {
    target = { repoUrl: null, source: 'none' };
  } else if (input.token) {
    const resolved = resolveRepoToken(input.token, input.known);
    if ('error' in resolved) return resolved;
    target = {
      repoUrl: resolved.url,
      branch: resolved.branch,
      prUrl: resolved.prUrl,
      workOnCurrentBranch: input.here || undefined,
      autoCreatePR: input.autoPr || undefined,
      source: 'inline',
    };
  } else if (input.pinned?.repoUrl || input.pinned?.source === 'none') {
    target = {
      ...input.pinned,
      workOnCurrentBranch: input.here || input.pinned.workOnCurrentBranch,
      autoCreatePR: input.autoPr || input.pinned.autoCreatePR,
      source: 'pinned',
    };
  } else if (input.focused?.repoUrl) {
    target = {
      repoUrl: input.focused.repoUrl,
      branch: input.focused.branch,
      prUrl: input.focused.prUrl,
      workOnCurrentBranch: input.here || undefined,
      autoCreatePR: input.autoPr || undefined,
      source: 'focused',
    };
  } else if (input.last?.repoUrl) {
    target = {
      repoUrl: input.last.repoUrl,
      branch: input.last.branch,
      prUrl: input.last.prUrl,
      workOnCurrentBranch: input.here || undefined,
      autoCreatePR: input.autoPr || undefined,
      source: 'last',
    };
  } else if (input.fallbackRepo) {
    target = {
      repoUrl: input.fallbackRepo,
      workOnCurrentBranch: input.here || undefined,
      autoCreatePR: input.autoPr || undefined,
      source: 'default',
    };
  } else {
    target = {
      repoUrl: null,
      workOnCurrentBranch: undefined,
      autoCreatePR: input.autoPr || undefined,
      source: 'none',
    };
  }
  if (target.repoUrl && input.known.some((repo) => repo.granted) && !input.known.some((repo) => repo.granted && sameRepo(repo.repository, target.repoUrl))) {
    return { error: accessWarning(target.repoUrl) };
  }
  return { target };
}

export function collisionIds(agents: AgentNode[]): Set<string> {
  const buckets = new Map<string, string[]>();
  for (const agent of agents) {
    if (agent.archived || agent.paused || !agent.workOnCurrentBranch || !agent.repoUrl) continue;
    if (agent.phase !== 'EXECUTING' && agent.phase !== 'DELEGATING') continue;
    const key = `${normalizeRepo(agent.repoUrl)}@${agent.branch || ''}`;
    const list = buckets.get(key) ?? [];
    list.push(agent.id);
    buckets.set(key, list);
  }
  const ids = new Set<string>();
  for (const list of buckets.values()) {
    if (list.length > 1) for (const id of list) ids.add(id);
  }
  return ids;
}

export function parseRepositoryList(body: unknown): KnownRepo[] {
  if (!body || typeof body !== 'object' || !('repositories' in body)) return [];
  const list = (body as { repositories?: unknown }).repositories;
  if (!Array.isArray(list)) return [];
  const out: KnownRepo[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const row = item as { owner?: string; name?: string; repository?: string };
    if (!row.owner || !row.name || !row.repository) continue;
    out.push({ owner: row.owner, name: row.name, repository: row.repository, granted: true });
  }
  return out;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export function refreshGate(stamps: number[], now: number): { ok: true } | { ok: false; message: string } {
  const recent = stamps.filter((stamp) => now - stamp < HOUR_MS).sort((a, b) => a - b);
  const last = recent[recent.length - 1];
  if (last != null && now - last < 12_000) {
    const wait = Math.ceil((12_000 - (now - last)) / 1000);
    return { ok: false, message: `Cursor allows 5 repository lists per minute and 30 per hour. Try again in ${wait}s.` };
  }
  if (recent.filter((stamp) => now - stamp < MINUTE_MS).length >= 5) {
    return { ok: false, message: 'Cursor allows 5 repository lists per minute and 30 per hour. Try again in a minute.' };
  }
  if (recent.length >= 30) {
    return { ok: false, message: 'Cursor allows 30 repository lists per hour. Try again later.' };
  }
  return { ok: true };
}

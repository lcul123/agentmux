import { REPO_SETUP_GUIDE } from '../src/live/target';
import type { KnownRepo } from '../src/types';

export { REPO_SETUP_GUIDE };

const NAME = /^[A-Za-z0-9._-]{1,100}$/;

export function validateRepoName(name: string): string | null {
  if (!NAME.test(name)) return 'repo name must be 1–100 characters of letters, numbers, ., _, or -';
  return null;
}

export interface CreatedRepo {
  repo: KnownRepo;
  hint: string;
}

/**
 * Creating the GitHub repo works with a classic PAT (`repo`) or a fine-grained PAT
 * (Account → Administration: Read and write). Granting that repo to the Cursor GitHub
 * App does not. GET /user/installations only accepts a GitHub App user-access token,
 * which lists that one app's installations, and only Cursor can issue it. PUT
 * /user/installations/{id}/repositories/{repo_id} needs the installation id first.
 * A token the user can create cannot discover the Cursor installation, so this
 * module does not call it.
 */
export async function createGithubRepo(
  token: string,
  name: string,
  isPrivate: boolean,
  fetchImpl: typeof fetch,
): Promise<{ ok: true; created: CreatedRepo } | { ok: false; status: number; message: string }> {
  const invalid = validateRepoName(name);
  if (invalid) return { ok: false, status: 400, message: invalid };
  const response = await fetchImpl('https://api.github.com/user/repos', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'agentmux',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({
      name,
      private: isPrivate,
      auto_init: true,
      description: 'Created from AGENTMUX',
    }),
  });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = text;
  }
  if (!response.ok) {
    const message = body && typeof body === 'object' && 'message' in body ? String((body as { message?: unknown }).message) : text.slice(0, 240);
    return { ok: false, status: response.status, message: message || `GitHub ${response.status}` };
  }
  const record = (body ?? {}) as { full_name?: string; html_url?: string; name?: string; owner?: { login?: string } };
  const owner = record.owner?.login || record.full_name?.split('/')[0] || '';
  const repoName = record.name || name;
  const repository = record.html_url || (owner ? `https://github.com/${owner}/${repoName}` : '');
  if (!owner || !repository) return { ok: false, status: 502, message: 'GitHub created the repo but did not return its url' };
  return {
    ok: true,
    created: {
      repo: { owner, name: repoName, repository, granted: false },
      hint: `${owner}/${repoName} is on GitHub with a main branch. Cursor cannot see it until you add it at https://github.com/settings/installations, or set the Cursor app to All repositories. Then :repos refresh, and :mission ${repoName}@main <prompt>.`,
    },
  };
}

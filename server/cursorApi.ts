import { cursorCreateBody, cursorFollowUpBody, cursorProjectChatBody } from '../src/live/plan';
import { formatCursorError } from '../src/live/normalize';

export const CURSOR_API_BASE = 'https://api.cursor.com';

export interface LiveEnv {
  apiKey: string | null;
  apiBase: string;
  defaultRepo: string | null;
  bridgeSecret: string | null;
  githubToken: string | null;
}

export function readLiveEnv(source: Record<string, string | undefined>): LiveEnv {
  const apiKey = source.CURSOR_API_KEY?.trim() || null;
  return {
    apiKey,
    apiBase: (source.AGENTMUX_API_BASE?.trim() || CURSOR_API_BASE).replace(/\/$/, ''),
    defaultRepo: source.AGENTMUX_DEFAULT_REPO?.trim() || null,
    bridgeSecret: source.AGENTMUX_BRIDGE_SECRET?.trim() || null,
    githubToken: source.GITHUB_TOKEN?.trim() || null,
  };
}

/** Documented auth is Basic with the key as the username and an empty password (`-u KEY:`). */
export function basicAuthHeader(apiKey: string): string {
  return `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`;
}

export function cursorStreamHeaders(apiKey: string, lastEventId?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: basicAuthHeader(apiKey),
    Accept: 'text/event-stream',
  };
  if (lastEventId) headers['Last-Event-ID'] = lastEventId;
  return headers;
}

export interface CursorResult {
  status: number;
  body: unknown;
  text: string;
}

export async function cursorRequest(
  env: LiveEnv,
  path: string,
  init: { method?: string; body?: unknown } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<CursorResult> {
  if (!env.apiKey) {
    return { status: 401, body: { error: { code: 'not_configured', message: 'CURSOR_API_KEY is not set' } }, text: '' };
  }
  const headers: Record<string, string> = {
    Authorization: basicAuthHeader(env.apiKey),
    Accept: 'application/json',
  };
  const method = init.method ?? 'GET';
  let body: string | undefined;
  if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(init.body);
  }
  const response = await fetchImpl(`${env.apiBase}${path}`, { method, headers, body });
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = text;
  }
  return { status: response.status, body: parsed, text };
}

export function createAgentPayload(input: {
  prompt: string;
  repo?: string | null;
  branch?: string;
  prUrl?: string;
  workOnCurrentBranch?: boolean;
  autoCreatePR?: boolean;
  name?: string;
}): Record<string, unknown> {
  return cursorCreateBody({
    prompt: input.prompt,
    repo: input.repo || undefined,
    branch: input.branch,
    prUrl: input.prUrl,
    workOnCurrentBranch: input.workOnCurrentBranch,
    autoCreatePR: input.autoCreatePR,
    name: input.name,
  });
}

export function followUpPayload(text: string, delivery?: string): { prompt: { text: string }; delivery?: 'steer' } {
  return cursorFollowUpBody(text, delivery === 'steer');
}

export function projectChatPayload(text: string): { prompt: { text: string }; conversationKey: string } {
  return cursorProjectChatBody(text);
}

export function errorMessage(status: number, body: unknown): string {
  return formatCursorError(status, body);
}

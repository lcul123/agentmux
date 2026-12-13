import { cursorCreateBody, cursorFollowUpBody, cursorProjectChatBody } from '../src/live/plan';
import { formatCursorError } from '../src/live/normalize';

export const CURSOR_API_BASE = 'https://api.cursor.com';

export interface LiveEnv {
  apiKey: string | null;
  apiBase: string;
  defaultRepo: string | null;
  bridgeSecret: string | null;
}

export function readLiveEnv(source: Record<string, string | undefined>): LiveEnv {
  const apiKey = source.CURSOR_API_KEY?.trim() || null;
  return {
    apiKey,
    apiBase: (source.AGENTMUX_API_BASE?.trim() || CURSOR_API_BASE).replace(/\/$/, ''),
    defaultRepo: source.AGENTMUX_DEFAULT_REPO?.trim() || null,
    bridgeSecret: source.AGENTMUX_BRIDGE_SECRET?.trim() || null,
  };
}

/** Documented auth is Basic with the key as the username and an empty password (`-u KEY:`). */
export function basicAuthHeader(apiKey: string): string {
  return `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`;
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

export function createAgentPayload(prompt: string, repo: string | null | undefined, name?: string): Record<string, unknown> {
  return cursorCreateBody(prompt, repo || undefined, name);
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

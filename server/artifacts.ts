import { cursorRequest, type LiveEnv } from './cursorApi';

const ARTIFACT_PATH = /^artifacts\/[A-Za-z0-9._/-]+$/;

export function isArtifactPath(path: string): boolean {
  return ARTIFACT_PATH.test(path) && !path.includes('..');
}

export function artifactContentType(path: string, header?: string | null): string {
  if (header && header !== 'application/octet-stream') return header;
  if (/\.png$/i.test(path)) return 'image/png';
  if (/\.jpe?g$/i.test(path)) return 'image/jpeg';
  if (/\.gif$/i.test(path)) return 'image/gif';
  if (/\.webp$/i.test(path)) return 'image/webp';
  if (/\.svg$/i.test(path)) return 'image/svg+xml';
  if (/\.html?$/i.test(path)) return 'text/html; charset=utf-8';
  if (/\.md$/i.test(path)) return 'text/markdown; charset=utf-8';
  if (/\.json$/i.test(path)) return 'application/json';
  if (/\.txt$/i.test(path)) return 'text/plain; charset=utf-8';
  return header || 'application/octet-stream';
}

export interface ArtifactBytes {
  contentType: string;
  bytes: Uint8Array;
}

/** Fetch a presigned artifact URL on the server and return only the bytes. */
export async function fetchArtifact(
  env: LiveEnv,
  agentId: string,
  artifactPath: string,
  fetchImpl: typeof fetch,
): Promise<{ ok: true; file: ArtifactBytes } | { ok: false; status: number; message: string }> {
  if (!isArtifactPath(artifactPath)) return { ok: false, status: 400, message: 'path must stay under artifacts/' };
  const listed = await cursorRequest(
    env,
    `/v1/agents/${encodeURIComponent(agentId)}/artifacts/download?path=${encodeURIComponent(artifactPath)}`,
    {},
    fetchImpl,
  );
  if (listed.status >= 400) {
    const message = listed.body && typeof listed.body === 'object' && 'error' in listed.body ? JSON.stringify(listed.body) : `artifact ${listed.status}`;
    return { ok: false, status: listed.status, message };
  }
  const url = listed.body && typeof listed.body === 'object' && 'url' in listed.body ? (listed.body as { url?: unknown }).url : undefined;
  if (typeof url !== 'string' || !url.startsWith('https://')) return { ok: false, status: 502, message: 'artifact download did not return a URL' };
  const file = await fetchImpl(url);
  if (!file.ok) return { ok: false, status: file.status, message: 'artifact storage fetch failed' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { ok: true, file: { contentType: artifactContentType(artifactPath, file.headers.get('content-type')), bytes } };
}

import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadEnv, type Plugin } from 'vite';
import { createBridgeStore } from './bridgeStore';
import { fetchArtifact } from './artifacts';
import { cursorStreamHeaders, readLiveEnv } from './cursorApi';
import { bridgeFile, handleApi } from './handle';

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

async function pipeStream(req: IncomingMessage, res: ServerResponse, apiBase: string, apiKey: string, path: string): Promise<void> {
  const lastEventId = header(req, 'last-event-id');
  const controller = new AbortController();
  const abort = () => controller.abort();
  req.on('close', abort);
  let upstream: Response;
  try {
    upstream = await fetch(`${apiBase}${path}`, {
      headers: cursorStreamHeaders(apiKey, lastEventId),
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted) return;
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: { code: 'stream_failed', message: error instanceof Error ? error.message : 'stream failed' } }));
    return;
  }
  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text();
    res.statusCode = upstream.status;
    res.setHeader('Content-Type', 'application/json');
    res.end(text || JSON.stringify({ error: { code: 'stream_failed', message: upstream.statusText } }));
    return;
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  const retention = upstream.headers.get('x-cursor-stream-retention-seconds');
  if (retention) res.setHeader('X-Cursor-Stream-Retention-Seconds', retention);
  const reader = upstream.body.getReader();
  try {
    for (;;) {
      if (controller.signal.aborted) break;
      const chunk = await reader.read();
      if (chunk.done) break;
      res.write(Buffer.from(chunk.value));
    }
  } catch {
    if (!controller.signal.aborted) throw new Error('stream interrupted');
  } finally {
    req.off('close', abort);
    controller.abort();
    res.end();
  }
}

export function agentmuxApiPlugin(): Plugin {
  return {
    name: 'agentmux-api',
    configureServer(server) {
      mount(server.middlewares, server.config.mode);
    },
    configurePreviewServer(server) {
      mount(server.middlewares, server.config.mode);
    },
  };
}

function mount(middlewares: { use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void }, mode: string) {
  const env = readLiveEnv(loadEnv(mode, process.cwd(), ''));
  const bridge = createBridgeStore(bridgeFile());
  middlewares.use((req, res, next) => {
    const url = req.url ?? '';
    if (!url.startsWith('/api/live') && !url.startsWith('/api/bridge')) return next();
    void (async () => {
      const pathname = url.split('?')[0] ?? url;
      const method = req.method ?? 'GET';
      const artifactFile = pathname.match(/^\/api\/live\/agents\/([^/]+)\/artifacts\/file$/);
      if (method === 'GET' && artifactFile?.[1]) {
        const params = new URL(url, 'http://agentmux.local').searchParams;
        const fetched = await fetchArtifact(env, decodeURIComponent(artifactFile[1]), params.get('path') ?? '', fetch);
        if (!fetched.ok) {
          res.statusCode = fetched.status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: { code: 'artifact_error', message: fetched.message } }));
          return;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', fetched.file.contentType);
        res.setHeader('Cache-Control', 'private, max-age=60');
        res.end(Buffer.from(fetched.file.bytes));
        return;
      }
      const body = method === 'GET' || method === 'HEAD' ? undefined : await readJson(req);
      const result = await handleApi(method, pathname, body, { env, bridge }, header(req, 'authorization'));
      if (result.stream) {
        if (!env.apiKey) {
          res.statusCode = 401;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: { code: 'not_configured', message: 'CURSOR_API_KEY is not set' } }));
          return;
        }
        await pipeStream(req, res, env.apiBase, env.apiKey, result.stream.path);
        return;
      }
      res.statusCode = result.status;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(result.body ?? {}));
    })().catch((error: unknown) => {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: { code: 'proxy_error', message: error instanceof Error ? error.message : 'proxy failed' } }));
    });
  });
}

function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

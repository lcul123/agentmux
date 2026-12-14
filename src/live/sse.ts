/** Server-sent events from Stream a run and Stream an agent. Event ids are opaque. */

export interface SseFrame {
  id?: string;
  event: string;
  data: string;
}

export interface SseParse {
  frames: SseFrame[];
  rest: string;
}

/** Finish a stream that closed without a trailing blank line. */
export function flushSse(rest: string): SseParse {
  if (!rest.trim()) return { frames: [], rest: '' };
  const padded = rest.endsWith('\n') ? `${rest}\n` : `${rest}\n\n`;
  return parseSseChunk('', padded);
}

/** Parse one chunk of an SSE byte stream. `rest` is the incomplete trailing frame. */
export function parseSseChunk(rest: string, chunk: string): SseParse {
  const text = rest + chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const parts = text.split('\n\n');
  const tail = parts.pop() ?? '';
  const frames: SseFrame[] = [];
  for (const part of parts) {
    const frame = parseFrame(part);
    if (frame) frames.push(frame);
  }
  return { frames, rest: tail };
}

function parseFrame(raw: string): SseFrame | null {
  let event = 'message';
  let id: string | undefined;
  const data: string[] = [];
  let sawField = false;
  for (const line of raw.split('\n')) {
    if (!line || line.startsWith(':')) continue;
    sawField = true;
    const split = line.indexOf(':');
    const field = split === -1 ? line : line.slice(0, split);
    const value = split === -1 ? '' : line.slice(split + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
    else if (field === 'id' && !value.includes('\0')) id = value;
  }
  if (!sawField) return null;
  return { id, event, data: data.join('\n') };
}

export type StreamEvent =
  | { type: 'status'; id?: string; runId?: string; agentId?: string; status: string }
  | { type: 'assistant'; id?: string; text: string }
  | { type: 'thinking'; id?: string; text: string }
  | { type: 'tool_call'; id?: string; callId: string; name: string; status: 'running' | 'completed'; args?: unknown; result?: unknown; truncated?: { args?: true; result?: true } }
  | { type: 'result'; id?: string; runId?: string; status: string; text?: string; durationMs?: number; git?: { branches?: { repoUrl?: string; branch?: string; prUrl?: string }[] } }
  | { type: 'error'; id?: string; code?: string; message?: string }
  | { type: 'done'; id?: string }
  | { type: 'heartbeat'; id?: string }
  | { type: 'ignore'; id?: string };

function objectOf(data: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(data) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function stringOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** Map one SSE frame onto the documented event shapes. Unknown events are ignored but keep their id. */
export function decodeFrame(frame: SseFrame): StreamEvent {
  const body = objectOf(frame.data);
  const id = frame.id;
  switch (frame.event) {
    case 'status':
      return { type: 'status', id, runId: stringOf(body?.runId), agentId: stringOf(body?.agentId), status: stringOf(body?.status) ?? 'UNKNOWN' };
    case 'assistant':
      return { type: 'assistant', id, text: stringOf(body?.text) ?? '' };
    case 'thinking':
      return { type: 'thinking', id, text: stringOf(body?.text) ?? '' };
    case 'tool_call': {
      const status = body?.status === 'completed' ? 'completed' : 'running';
      const truncated = body?.truncated && typeof body.truncated === 'object' ? (body.truncated as { args?: true; result?: true }) : undefined;
      return {
        type: 'tool_call',
        id,
        callId: stringOf(body?.callId) ?? id ?? 'call',
        name: stringOf(body?.name) ?? 'tool',
        status,
        args: body?.args,
        result: body?.result,
        truncated,
      };
    }
    case 'result':
      return {
        type: 'result',
        id,
        runId: stringOf(body?.runId),
        status: stringOf(body?.status) ?? 'FINISHED',
        text: stringOf(body?.text),
        durationMs: typeof body?.durationMs === 'number' ? body.durationMs : undefined,
        git: body?.git && typeof body.git === 'object' ? (body.git as { branches?: { repoUrl?: string; branch?: string; prUrl?: string }[] }) : undefined,
      };
    case 'error':
      return { type: 'error', id, code: stringOf(body?.code), message: stringOf(body?.message) };
    case 'done':
      return { type: 'done', id };
    case 'heartbeat':
      return { type: 'heartbeat', id };
    default:
      return { type: 'ignore', id };
  }
}

/** The id to send as Last-Event-ID. Heartbeats and the sticky leading status event have no id. */
export function resumeId(current: string | undefined, event: StreamEvent): string | undefined {
  if (event.type === 'heartbeat') return current;
  return event.id || current;
}

/** One full SSE connection: the focused agent. Other running agents stay on the fleet poll. */

export const MAX_LIVE_STREAMS = 1;

export function planStreams(focusedAgentId: string | null, openAgentIds: string[]): { abort: string[]; open: string | null } {
  const open = focusedAgentId;
  const abort = openAgentIds.filter((id) => id !== open);
  if (open && openAgentIds.filter((id) => id === open).length > MAX_LIVE_STREAMS) {
    return { abort: openAgentIds, open };
  }
  return { abort, open };
}

export function streamRecovery(status: number, code: string | undefined, resumed: boolean): 'ok' | 'expire' | 'retry-fresh' | 'fail' {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 410 || code === 'stream_expired') return 'expire';
  if (status === 400 && code === 'invalid_last_event_id' && resumed) return 'retry-fresh';
  return 'fail';
}

export interface OutputCache {
  lastEventId?: string;
  output: import('./transcript').LiveOutput;
}

export function outputKey(agentId: string): string {
  return `agentmux.output.${agentId}`;
}

export function readOutputCache(storage: Pick<Storage, 'getItem'>, agentId: string): OutputCache | null {
  try {
    const raw = storage.getItem(outputKey(agentId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OutputCache;
    if (!parsed?.output || parsed.output.agentId !== agentId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeOutputCache(storage: Pick<Storage, 'setItem'>, cache: OutputCache): void {
  storage.setItem(outputKey(cache.output.agentId), JSON.stringify(cache));
}

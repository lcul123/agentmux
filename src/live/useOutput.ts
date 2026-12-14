import { useEffect, useRef } from 'react';
import type { AppEvent, AppState, ArtifactItem } from '../types';
import type { CursorRun } from './types';
import { decodeFrame, flushSse, parseSseChunk, type StreamEvent } from './sse';
import { readOutputCache, streamRecovery, writeOutputCache } from './streamLife';

/** One SSE connection for the focused cloud agent. Leaving the agent aborts it. */
export function useAgentOutput(state: AppState, dispatch: (event: AppEvent) => void): void {
  const stateRef = useRef(state);
  stateRef.current = state;
  const agent = state.agents.find((item) => item.id === state.activeAgentId);
  const nodeId = state.fleetSource === 'LIVE' && agent?.origin === 'agent' ? agent.id : null;
  const remoteId = agent?.externalId || agent?.id || null;

  useEffect(() => {
    if (!nodeId || !state.liveOutput || state.liveOutput.agentId !== nodeId) return;
    writeOutputCache(window.sessionStorage, { lastEventId: state.liveOutput.lastEventId, output: state.liveOutput });
  }, [nodeId, state.liveOutput]);

  useEffect(() => {
    if (!nodeId || !remoteId) return;
    const controller = new AbortController();
    let cancelled = false;
    const cacheFor = () => {
      const memory = stateRef.current.liveOutput;
      if (memory?.agentId === nodeId) return memory;
      return readOutputCache(window.sessionStorage, nodeId)?.output ?? null;
    };
    const load = async () => {
      const response = await fetch(`/api/live/agents/${encodeURIComponent(remoteId)}/dossier`, { signal: controller.signal });
      const data = (await response.json().catch(() => ({}))) as { runs?: CursorRun[]; artifacts?: ArtifactItem[] };
      if (cancelled || !response.ok) return;
      dispatch({
        type: 'OUTPUT_LOAD',
        agentId: nodeId,
        runs: data.runs ?? [],
        artifacts: data.artifacts ?? [],
        cached: cacheFor(),
        now: Date.now(),
      });
    };
    const stream = async () => {
      let resume = readOutputCache(window.sessionStorage, nodeId)?.lastEventId;
      let resumed = Boolean(resume);
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const headers: Record<string, string> = {};
        if (resumed && resume) headers['Last-Event-ID'] = resume;
        const response = await fetch(`/api/live/agents/${encodeURIComponent(remoteId)}/stream`, { headers, signal: controller.signal });
        let code: string | undefined;
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as { error?: { code?: string } };
          code = body.error?.code;
        }
        const recovery = streamRecovery(response.status, code, resumed);
        if (recovery === 'expire') {
          dispatch({ type: 'OUTPUT_EXPIRED', agentId: nodeId, now: Date.now() });
          return;
        }
        if (recovery === 'retry-fresh') {
          resumed = false;
          resume = undefined;
          continue;
        }
        if (recovery !== 'ok' || !response.body) return;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let rest = '';
        let terminal = false;
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done || cancelled) {
            const flushed = flushSse(rest);
            rest = flushed.rest;
            const tail = flushed.frames.map(decodeFrame);
            if (tail.length && !cancelled) {
              const runId = stateRef.current.agents.find((item) => item.id === nodeId)?.latestRunId ?? undefined;
              dispatch({ type: 'OUTPUT_EVENTS', agentId: nodeId, runId: runId ?? undefined, events: tail, now: Date.now() });
            }
            break;
          }
          const parsed = parseSseChunk(rest, decoder.decode(chunk.value, { stream: true }));
          rest = parsed.rest;
          const events: StreamEvent[] = parsed.frames.map(decodeFrame);
          if (events.length === 0) continue;
          const runId = stateRef.current.agents.find((item) => item.id === nodeId)?.latestRunId ?? undefined;
          dispatch({ type: 'OUTPUT_EVENTS', agentId: nodeId, runId: runId ?? undefined, events, now: Date.now() });
          if (events.some((event) => event.type === 'result' || (event.type === 'status' && ['FINISHED', 'ERROR', 'CANCELLED', 'EXPIRED'].includes(event.status)))) {
            terminal = true;
          }
        }
        if (terminal && !cancelled) await load();
        return;
      }
    };
    void (async () => {
      try {
        await load();
        if (!cancelled) await stream();
      } catch {
        if (controller.signal.aborted) return;
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [nodeId, remoteId, dispatch]);
}

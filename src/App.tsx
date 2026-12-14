import { useEffect, useReducer, useRef } from 'react';
import { normalizeKey } from './keyboard';
import { createInitialState, reducer } from './state/reduce';
import { mapLiveError } from './live/target';
import { useAgentOutput } from './live/useOutput';
import type { AgentNode, KnownRepo, PulseEvent, Turn } from './types';
import { needsDecision } from './state/view';
import { CommandBar, DrillBar, Overlays, Statusline, WhichKey } from './components/Chrome';
import { Composer } from './components/Composer';
import { Drawer } from './components/Drawer';
import { Fleet } from './components/Fleet';
import { Stream } from './components/Stream';
import { hold } from './components/bits';

export function App() {
  const [state, dispatch] = useReducer(reducer, Date.now(), createInitialState);
  const stateRef = useRef(state);
  stateRef.current = state;
  useAgentOutput(state, dispatch);

  useEffect(() => {
    if (!state.openRequest) return;
    const url = state.openRequest;
    if (url.startsWith('/') || url.startsWith('https://') || url.startsWith('http://')) window.open(url, '_blank', 'noopener,noreferrer');
    dispatch({ type: 'CONSUME_OPEN' });
  }, [state.openRequest]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.dataset.role === 'notes') {
        if (event.key === 'Escape') {
          event.preventDefault();
          target.blur();
          dispatch({ type: 'NOTES_FOCUS', focused: false });
        }
        return;
      }
      const key = normalizeKey(event);
      if (!key) return;
      event.preventDefault();
      const live = stateRef.current;
      if ((live.cheatsheetOpen || live.drillPickerOpen) && (key === 'j' || key === 'k' || key === '<Space>')) {
        document.querySelector('.overlay .sheet')?.scrollBy({ top: key === 'k' ? -120 : 160 });
        return;
      }
      dispatch({ type: 'KEY', key, now: Date.now() });
    };
    const onPaste = (event: ClipboardEvent) => {
      const mode = stateRef.current.mode;
      if (mode !== 'COMPOSE' && mode !== 'COMMAND' && mode !== 'SEARCH') return;
      const text = event.clipboardData?.getData('text') ?? '';
      if (!text) return;
      event.preventDefault();
      dispatch({ type: 'PASTE', text, now: Date.now() });
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => dispatch({ type: 'TICK', now: Date.now() }), 250);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!state.pendingResolvable) return;
    const id = window.setTimeout(() => dispatch({ type: 'RESOLVE_PENDING', now: Date.now() }), 420);
    return () => window.clearTimeout(id);
  }, [state.pendingKeys, state.pendingResolvable]);

  useEffect(() => {
    if (!state.copyRequest) return;
    const text = state.copyRequest;
    const write = navigator.clipboard?.writeText(text);
    if (!write) {
      dispatch({ type: 'CONSUME_COPY', ok: false });
      return;
    }
    void write.then(
      () => dispatch({ type: 'CONSUME_COPY', ok: true }),
      () => dispatch({ type: 'CONSUME_COPY', ok: false }),
    );
  }, [state.copyRequest]);

  useEffect(() => {
    if (!state.notesArmed) return;
    document.querySelector<HTMLTextAreaElement>('[data-role="notes"]')?.focus();
    dispatch({ type: 'NOTES_ARM_CONSUMED' });
  }, [state.notesArmed]);

  useEffect(() => {
    const agent = state.agents.find((item) => item.id === state.activeAgentId);
    document.title = agent ? `AGENTMUX · ${state.mode} · ${agent.name}` : 'AGENTMUX';
  }, [state.mode, state.activeAgentId, state.agents]);

  useEffect(() => {
    void fetch('/api/live/health')
      .then(async (res) => {
        const health = (await res.json()) as { configured?: boolean; defaultRepo?: string | null };
        dispatch({ type: 'HEALTH', configured: Boolean(health.configured), defaultRepo: health.defaultRepo ?? null });
        if (health.configured) dispatch({ type: 'COMMAND', line: 'mode live', now: Date.now() });
      })
      .catch(() => dispatch({ type: 'HEALTH', configured: false, defaultRepo: null }));
  }, []);

  const liveId = state.pendingLive?.id ?? null;
  useEffect(() => {
    const op = stateRef.current.pendingLive;
    if (!op || op.id !== liveId) return;
    let cancelled = false;
    void (async () => {
      try {
        let fleet: { agents?: AgentNode[]; turns?: Turn[]; pulse?: PulseEvent[]; cursorError?: string | null } | null = null;
        let launched: { replaceId: string; id: string; name?: string; status?: string; latestRunId?: string | null; url?: string } | undefined;
        let repositories: KnownRepo[] | undefined;
        let replaceGranted = false;
        let repoSetup: string | null = null;
        let created: KnownRepo | null = null;
        let hint = '';
        let launchAfter: string | null = null;
        for (const request of op.requests) {
          const response = await fetch(request.path, {
            method: request.method,
            headers: request.body ? { 'Content-Type': 'application/json' } : undefined,
            body: request.body ? JSON.stringify(request.body) : undefined,
          });
          const data = (await response.json().catch(() => ({}))) as {
            error?: { code?: string; message?: string };
            agents?: AgentNode[];
            turns?: Turn[];
            pulse?: PulseEvent[];
            cursorError?: string | null;
            agent?: { id?: string; name?: string; status?: string; latestRunId?: string | null; url?: string };
            repositories?: KnownRepo[];
            setup?: boolean;
            message?: string;
            created?: KnownRepo;
            hint?: string;
            launch?: string | null;
          };
          if (!response.ok) throw new Error(mapLiveError(response.status, data.error?.message, data.error?.code));
          if (request.path === '/api/live/fleet') fleet = data;
          if (request.path === '/api/live/agents' && data.agent?.id && op.replaceAgentId) {
            launched = { replaceId: op.replaceAgentId, id: data.agent.id, name: data.agent.name, status: data.agent.status, latestRunId: data.agent.latestRunId, url: data.agent.url };
          }
          if (Array.isArray(data.repositories)) {
            repositories = data.repositories;
            replaceGranted = request.path === '/api/live/repos/refresh';
          }
          if (data.setup && data.message) repoSetup = data.message;
          if (data.created) created = data.created;
          if (data.hint) hint = data.hint;
          if (typeof data.launch === 'string' && data.launch) launchAfter = data.launch;
        }
        if (op.refreshAfter) {
          const response = await fetch('/api/live/fleet');
          const data = (await response.json().catch(() => ({}))) as typeof fleet & { error?: { message?: string } };
          if (!response.ok) throw new Error(`live ${response.status} ${data?.error?.message ?? ''}`.trim());
          fleet = data;
        }
        if (cancelled) return;
        const message = repoSetup ? 'GITHUB_TOKEN is not set · see the guide' : hint ? `${op.label} ok · ${hint}` : `${op.label} ok`;
        dispatch({
          type: 'LIVE_DONE',
          id: op.id,
          ok: true,
          message,
          now: Date.now(),
          launched,
          repositories,
          replaceGranted,
          repoSetup,
          created,
          launchAfter,
        });
        if (fleet?.agents && fleet.turns && fleet.pulse) {
          const note = fleet.cursorError ? `${op.label} ok · ${fleet.cursorError}` : `${op.label} ok`;
          dispatch({ type: 'APPLY_FLEET', agents: fleet.agents, turns: fleet.turns, pulse: fleet.pulse, now: Date.now(), message: note });
        }
      } catch (error) {
        if (!cancelled) {
          dispatch({
            type: 'LIVE_DONE',
            id: op.id,
            ok: false,
            message: error instanceof Error ? error.message : 'live request failed',
            now: Date.now(),
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [liveId]);

  useEffect(() => {
    if (state.fleetSource !== 'LIVE' || state.pendingLive) return;
    const running = state.agents.some((agent) => agent.phase === 'EXECUTING' || agent.phase === 'DELEGATING');
    if (!running) return;
    const id = window.setInterval(() => dispatch({ type: 'COMMAND', line: 'refresh', now: Date.now() }), 5000);
    return () => window.clearInterval(id);
  }, [state.fleetSource, state.pendingLive, state.agents]);

  const waiting = state.agents.filter((agent) => needsDecision(state, agent)).length;
  return (
    <div className="app" data-mode={state.mode} data-pace={state.pace} role="application" aria-label="AGENTMUX">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">AGENTMUX</span>
          <span className="brand-sub">fleet orchestration</span>
        </div>
        <div className="top-actions">
          <span className="dim">{waiting} decisions</span>
          <button
            type="button"
            className={state.practice === 'FREEPLAY' ? 'practice-btn on' : 'practice-btn'}
            onMouseDown={hold}
            onClick={() => dispatch({ type: 'COMMAND', line: 'freeplay', now: Date.now() })}
          >
            FREEPLAY
          </button>
          <button
            type="button"
            className={state.practice === 'DRILL' ? 'practice-btn on' : 'practice-btn'}
            onMouseDown={hold}
            onClick={() => dispatch({ type: 'COMMAND', line: 'drill', now: Date.now() })}
          >
            DRILLS
          </button>
          <button type="button" className="practice-btn" onMouseDown={hold} onClick={() => {
            const now = Date.now();
            if (state.mode !== 'NORMAL' && state.mode !== 'SELECT' && !state.cheatsheetOpen) {
              dispatch({ type: 'KEY', key: '<Esc>', now });
            }
            dispatch({ type: 'KEY', key: state.cheatsheetOpen ? 'q' : '?', now });
          }}>
            ?
          </button>
        </div>
      </header>
      <DrillBar state={state} />
      <div className={state.drawerOpen ? 'workspace drawer-open' : 'workspace'}>
        <Fleet state={state} dispatch={dispatch} />
        <main className="pane pane-stream">
          {state.setupGuide ? (
            <div className="setup" data-testid="setup-guide">
              <div className="drill-kicker">LIVE MODE</div>
              <p>Cloud Agents need a server-side key. The browser never sees it.</p>
              <pre>{`CURSOR_API_KEY=...\n# optional fallback only\n# AGENTMUX_DEFAULT_REPO=https://github.com/you/repo\n# optional, for :repo new\n# GITHUB_TOKEN=...`}</pre>
              <p>Create the key in Cursor / Grok Dashboard → API Keys, put it in .env.local, and restart npm run dev. Esc hides this note. Repos are chosen per launch. Bridge events still show up in the fleet.</p>
            </div>
          ) : null}
          {state.repoSetup ? (
            <div className="setup" data-testid="repo-setup">
              <div className="drill-kicker">GITHUB TOKEN</div>
              <p>{state.repoSetup}</p>
              <p>Esc hides this note.</p>
            </div>
          ) : null}
          <Stream state={state} dispatch={dispatch} />
          <Composer state={state} />
        </main>
        {state.drawerOpen ? <Drawer state={state} dispatch={dispatch} /> : null}
      </div>
      <CommandBar state={state} />
      <Statusline state={state} dispatch={dispatch} />
      <WhichKey state={state} />
      <Overlays state={state} dispatch={dispatch} />
      <div className="sr-only" aria-live="polite">
        {state.statusMessage}
      </div>
    </div>
  );
}

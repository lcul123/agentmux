import { useEffect, useReducer, useRef } from 'react';
import { normalizeKey } from './keyboard';
import { createInitialState, reducer } from './state/reduce';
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

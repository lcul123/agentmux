import type { Dispatch } from 'react';
import type { AppEvent, AppState, DrawerTab } from '../types';
import { displayKey } from '../keyboard';
import { formatClock, formatMs, metrics } from '../state/view';
import { DiffBlock, hold } from './bits';

const TABS: { id: DrawerTab; label: string }[] = [
  { id: 'diff', label: 'DIFF' },
  { id: 'registers', label: 'REG' },
  { id: 'metrics', label: 'METRICS' },
  { id: 'notes', label: 'NOTES' },
];

export function Drawer({ state, dispatch }: { state: AppState; dispatch: Dispatch<AppEvent> }) {
  const turn = state.turns.find((item) => item.id === state.focusTurnId);
  const stats = metrics(state);
  return (
    <aside className="pane pane-drawer" data-testid="drawer">
      <div className="pane-label">
        <span>DRAWER</span>
        <span className="drawer-tabs">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={state.drawerTab === tab.id ? 'tab on' : 'tab'}
              onMouseDown={hold}
              onClick={() => dispatch({ type: 'DRAWER', tab: tab.id, now: Date.now() })}
            >
              {tab.label}
            </button>
          ))}
        </span>
      </div>
      <div className="drawer-body">
        {state.drawerTab === 'diff' ? (
          turn?.diff ? (
            <DiffBlock diff={turn.diff} />
          ) : (
            <pre className="turn-body">{turn ? `${turn.title}\n\n${turn.body}` : 'No focused turn.'}</pre>
          )
        ) : null}
        {state.drawerTab === 'registers' ? (
          state.registers.length === 0 ? (
            <p className="dim">Register empty. Y yanks the focused turn.</p>
          ) : (
            state.registers.map((item) => (
              <article key={item.id} className="reg">
                <div className="reg-top">
                  <span className="reg-label">{item.label}</span>
                  <span className="dim">{item.agentName}</span>
                </div>
                <pre className="reg-body">{item.body}</pre>
              </article>
            ))
          )
        ) : null}
        {state.drawerTab === 'metrics' ? (
          <>
            <div className="metrics">
              <Stat label="waiting" value={String(stats.waiting)} />
              <Stat label="keystrokes" value={String(stats.keystrokes)} />
              <Stat label="chords/min" value={stats.perMin.toFixed(1)} />
              <Stat label="saved" value={String(stats.saved)} />
              <Stat label="triage" value={stats.avgTriage == null ? '—' : formatMs(stats.avgTriage)} />
              <Stat label="elapsed" value={formatClock(stats.elapsedMs)} />
            </div>
            <p className="fine">
              Saved is a rough estimate against typing the same directive in a chat thread: snippet 54, repeat 46, pipe
              38, broadcast 34, fork 30, approve 22, quote 20, reject 16, steer 14, yank 12, attention jump 11.
            </p>
            <div className="tape" data-testid="keystroke-tape">
              {state.keystrokes
                .slice(-24)
                .map((item) => displayKey(item.key))
                .join(' ')}
            </div>
          </>
        ) : null}
        {state.drawerTab === 'notes' ? (
          <>
            <div className="row-actions">
              <button
                type="button"
                className="card-btn"
                onMouseDown={hold}
                onClick={() => dispatch({ type: 'COMMAND', line: 'summary', now: Date.now() })}
              >
                insert summary
              </button>
            </div>
            <textarea
              className="notes"
              data-role="notes"
              data-testid="notes"
              placeholder="What felt slow, ambiguous, or overloaded?"
              value={state.notes}
              onChange={(event) => dispatch({ type: 'NOTES', text: event.target.value })}
              onFocus={() => dispatch({ type: 'NOTES_FOCUS', focused: true })}
              onBlur={() => dispatch({ type: 'NOTES_FOCUS', focused: false })}
            />
            <p className="fine">Esc leaves the notes. gy or :summary copies a session summary.</p>
          </>
        ) : null}
      </div>
    </aside>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

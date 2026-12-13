import type { Dispatch } from 'react';
import { displayKey } from '../keyboard';
import type { AppEvent, AppState, DrawerTab } from '../types';
import { formatClock, formatMs, metrics } from '../state/view';
import { hold } from './bits';

const TABS: { id: DrawerTab; label: string }[] = [
  { id: 'pulse', label: 'PULSE' },
  { id: 'registers', label: 'REG' },
  { id: 'telemetry', label: 'TELEMETRY' },
];

export function Drawer({ state, dispatch }: { state: AppState; dispatch: Dispatch<AppEvent> }) {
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
        {state.drawerTab === 'pulse' ? (
          state.pulse.length === 0 ? (
            <p className="dim">The fleet is quiet.</p>
          ) : (
            state.pulse.map((event, index) => (
              <button
                key={event.id}
                type="button"
                className={index === state.pulseIndex ? 'pulse on' : 'pulse'}
                onMouseDown={hold}
                onClick={() => dispatch({ type: 'GOTO', agentId: event.agentId, now: Date.now() })}
              >
                <span className={`kind kind-${event.kind}`}>{event.kind}</span>
                <span>{event.text}</span>
              </button>
            ))
          )
        ) : null}
        {state.drawerTab === 'registers' ? (
          state.registers.length === 0 ? (
            <p className="dim">Register empty. Y yanks the focused signal.</p>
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
        {state.drawerTab === 'telemetry' ? (
          <>
            <div className="metrics">
              <Stat label="decisions" value={String(stats.decisions)} />
              <Stat label="waiting" value={String(stats.waiting)} />
              <Stat label="keystrokes" value={String(stats.keystrokes)} />
              <Stat label="chords/min" value={stats.perMin.toFixed(1)} />
              <Stat label="decision" value={stats.avgDecision == null ? '—' : formatMs(stats.avgDecision)} />
              <Stat label="elapsed" value={formatClock(stats.elapsedMs)} />
            </div>
            <p className="fine">
              Saved is a rough count of navigation a chat thread would have spent on the same decision, steer, pipe, or
              jump. Zoom changes this session: {stats.zooms}.
            </p>
            <div className="tape" data-testid="keystroke-tape">
              {state.keystrokes.slice(-24).map((item) => displayKey(item.key)).join(' ')}
            </div>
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

import { useEffect, useRef, type Dispatch } from 'react';
import type { AppEvent, AppState, Turn, TurnKind } from '../types';
import { selectionIds, visibleTurns } from '../state/view';
import { clock, DiffBlock, hold } from './bits';

const KIND: Record<TurnKind, string> = {
  status: 'STAT',
  question: 'ASK',
  diff: 'DIFF',
  approval: 'APPR',
  test: 'TEST',
  directive: 'YOU',
  reply: 'AGENT',
  error: 'ERR',
  system: 'SYS',
};

export function Stream({ state, dispatch }: { state: AppState; dispatch: Dispatch<AppEvent> }) {
  const turns = visibleTurns(state);
  const selected = new Set(selectionIds(state));
  const scroller = useRef<HTMLDivElement>(null);
  const agent = state.agents.find((item) => item.id === state.activeAgentId);

  useEffect(() => {
    scroller.current?.querySelector('.turn.focused')?.scrollIntoView({ block: 'nearest' });
  }, [state.focusTurnId, state.activeAgentId, turns.length]);

  return (
    <section className="stream" data-testid="stream" aria-label="Agent stream">
      <div className="pane-label">
        <span>STREAM · {agent?.name ?? '—'}</span>
        <span>{state.streamFilter || state.mode === 'SEARCH' ? `/${state.mode === 'SEARCH' ? state.search : state.streamFilter}` : `${turns.length}`}</span>
      </div>
      <div className="stream-scroll" ref={scroller}>
        {turns.length === 0 ? <p className="dim">No turns match this filter.</p> : null}
        {turns.map((turn, index) => (
          <TurnCard
            key={turn.id}
            turn={turn}
            index={index}
            focused={turn.id === state.focusTurnId}
            selected={selected.has(turn.id)}
            interactive={state.mode === 'NORMAL' || state.mode === 'SELECT'}
            dispatch={dispatch}
          />
        ))}
      </div>
    </section>
  );
}

function TurnCard({
  turn,
  index,
  focused,
  selected,
  interactive,
  dispatch,
}: {
  turn: Turn;
  index: number;
  focused: boolean;
  selected: boolean;
  interactive: boolean;
  dispatch: Dispatch<AppEvent>;
}) {
  const classes = ['turn', turn.from, focused ? 'focused' : '', selected ? 'selected' : ''].filter(Boolean);
  const label = turn.tag ?? KIND[turn.kind];
  return (
    <article id={`turn-${turn.id}`} className={classes.join(' ')} data-testid={focused ? 'focused-turn' : undefined}>
      <button
        type="button"
        className="gutter"
        onMouseDown={hold}
        onClick={() => dispatch({ type: 'FOCUS_TURN', turnId: turn.id, now: Date.now() })}
      >
        {String(index + 1).padStart(2, '0')}
      </button>
      <div className="turn-main">
        <div className="turn-head">
          <span className={`kind kind-${turn.tag ?? KIND[turn.kind]}`}>{label}</span>
          <span className="turn-title">{turn.title}</span>
          {turn.approval ? (
            <span className={`risk risk-${turn.approval.risk}`}>
              {turn.approval.resolved ? turn.approval.resolved.toUpperCase() : `RISK:${turn.approval.risk.toUpperCase()}`}
            </span>
          ) : null}
          <span className="dim" style={{ marginLeft: 'auto' }}>
            {clock(turn.at)}
          </span>
        </div>
        <pre className="turn-body">{turn.body}</pre>
        {turn.test ? (
          <div className="test-line">
            <span className="ok">{turn.test.passed} pass</span> · <span className="bad">{turn.test.failed} fail</span> ·{' '}
            {turn.test.name}
          </div>
        ) : null}
        {turn.diff ? <DiffBlock diff={turn.diff} limit={6} /> : null}
        {interactive && turn.approval && !turn.approval.resolved ? (
          <div className="card-actions">
            <button type="button" className="card-btn" onMouseDown={hold} onClick={() => chord(dispatch, turn.id, ['y', 'y'])}>
              yy approve
            </button>
            <button type="button" className="card-btn" onMouseDown={hold} onClick={() => chord(dispatch, turn.id, ['n'])}>
              n reject
            </button>
          </div>
        ) : null}
      </div>
    </article>
  );
}

function chord(dispatch: Dispatch<AppEvent>, turnId: string, keys: string[]) {
  const now = Date.now();
  dispatch({ type: 'FOCUS_TURN', turnId, now });
  for (const key of keys) dispatch({ type: 'KEY', key, now });
}

import { useEffect, useRef, type Dispatch } from 'react';
import { shortRepo } from '../live/target';
import { ZOOM_LABEL } from '../status';
import type { AppEvent, AppState, Turn } from '../types';
import {
  agentById,
  breadcrumb,
  childrenOf,
  constraintsOf,
  hiddenByZoom,
  visibleTurns,
} from '../state/view';
import { hold } from './bits';

export function Stream({ state, dispatch }: { state: AppState; dispatch: Dispatch<AppEvent> }) {
  const agent = agentById(state, state.activeAgentId);
  const turns = visibleTurns(state);
  const hidden = hiddenByZoom(state);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.querySelector('.turn.focused')?.scrollIntoView({ block: 'nearest' });
  }, [state.focusTurnId, state.activeAgentId, state.zoom, turns.length]);

  return (
    <section className="stream" data-testid="stream">
      {agent ? <Hud state={state} /> : null}
      <div className="pane-label">
        <span>
          {ZOOM_LABEL[state.zoom]} · z{state.zoom}
        </span>
        <span data-testid="zoom">{hidden > 0 ? `${hidden} hidden · zr` : `${turns.length}`}</span>
      </div>
      <div className="stream-scroll" ref={scroller}>
        {turns.length === 0 ? <p className="dim">Nothing at this zoom. zr opens the plan. z3 opens the trace.</p> : null}
        {turns.map((turn, index) => (
          <TurnCard
            key={turn.id}
            turn={turn}
            index={index}
            focused={turn.id === state.focusTurnId}
            dispatch={dispatch}
          />
        ))}
      </div>
    </section>
  );
}

function Hud({ state }: { state: AppState }) {
  const agent = agentById(state, state.activeAgentId);
  if (!agent) return null;
  const kids = childrenOf(state, agent.id);
  const phase = agent.paused ? 'PAUSED' : agent.phase;
  return (
    <header className="hud" data-testid="hud">
      <div className="hud-top">
        <span className="crumb">{breadcrumb(state, agent.id)}</span>
        <span className={`phase phase-${phase}`}>{phase}</span>
        <span className="autonomy">{agent.autonomy}</span>
        <span className="priority">{agent.priority}</span>
      </div>
      <p className="goal">{agent.goal}</p>
      <div className="bar" aria-hidden="true">
        <div style={{ width: `${agent.progress}%` }} />
      </div>
      <div className="hud-meta">
        <span>{agent.progress}%</span>
        {agent.repoUrl ? (
          <span className="repo-chip" data-testid="hud-repo">
            {shortRepo(agent.repoUrl)}
            {agent.branch ? `@${agent.branch}` : ''}
            {agent.prUrl ? ' · pr' : ''}
          </span>
        ) : null}
        <span className="ticker">{agent.intent}</span>
      </div>
      <div className="guards">
        {constraintsOf(state, agent.id).length === 0 ? <span className="dim">no guardrails</span> : null}
        {constraintsOf(state, agent.id).map((item) => (
          <span key={item} className="guard">
            {item}
          </span>
        ))}
      </div>
      {kids.length > 0 ? (
        <div className="strip" data-testid="substrip">
          {kids.map((child) => (
            <div key={child.id} className="strip-row">
              <span>{child.name}</span>
              <span className={`phase phase-${child.paused ? 'PAUSED' : child.phase}`}>{child.paused ? 'PAUSED' : child.phase}</span>
              <span className="pct">{child.progress}%</span>
              <span className="ticker">{child.intent}</span>
            </div>
          ))}
        </div>
      ) : null}
    </header>
  );
}

function TurnCard({
  turn,
  index,
  focused,
  dispatch,
}: {
  turn: Turn;
  index: number;
  focused: boolean;
  dispatch: Dispatch<AppEvent>;
}) {
  return (
    <article
      id={`turn-${turn.id}`}
      className={['turn', turn.from, focused ? 'focused' : '', turn.kind].filter(Boolean).join(' ')}
      data-testid={focused ? 'focused-turn' : undefined}
    >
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
          <span className={`kind kind-${turn.kind}`}>{turn.tag ?? turn.kind.toUpperCase()}</span>
          <span className="turn-title">{turn.title}</span>
          <span className="dim">z{turn.level}</span>
        </div>
        <pre className="turn-body">{turn.body}</pre>
        {turn.decision && !turn.decision.resolved ? (
          <div className="options">
            <p>{turn.decision.prompt}</p>
            {turn.decision.options.map((option) => (
              <div key={option.key} className={option.recommended ? 'opt rec' : 'opt'}>
                <kbd>{option.key}</kbd>
                <span>
                  <b>{option.title}</b> {option.detail}
                  {option.recommended ? <em> recommended · yd</em> : null}
                </span>
              </div>
            ))}
            <p className="dim">1 2 3 choose · yd or Enter recommended · n your own direction</p>
          </div>
        ) : null}
        {turn.decision?.resolved ? (
          <p className="locked">locked · {turn.decision.resolved.title}</p>
        ) : null}
      </div>
    </article>
  );
}

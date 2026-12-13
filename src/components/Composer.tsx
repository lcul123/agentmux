import type { AppState } from '../types';
import { completionOf } from '../state/view';
import { CursorText } from './bits';

export function Composer({ state }: { state: AppState }) {
  const on = state.mode === 'COMPOSE';
  const completion = completionOf(state);
  return (
    <div className={on ? 'composer on' : 'composer'} data-testid="composer">
      <div className="composer-head">
        <span className="tag">{on ? state.compose.tag : 'COMPOSE'}</span>
        <span>{on ? state.agents.find((agent) => agent.id === state.activeAgentId)?.name : 'idle'}</span>
        {on && state.compose.jumpNextOnSend ? <span className="dim">jumps on send</span> : null}
        {on && state.compose.broadcastTarget ? <span className="dim">→ {state.compose.broadcastTarget}</span> : null}
      </div>
      {on && state.compose.quote ? <pre className="quote">{state.compose.quote}</pre> : null}
      {on ? <CursorText text={state.compose.text} cursor={state.compose.cursor} /> : null}
      {completion ? (
        <div className="ac" data-testid="autocomplete">
          {completion.items.map((item, index) => (
            <span key={item} className={index === completion.index ? 'ac-item on' : 'ac-item'}>
              {item}
            </span>
          ))}
        </div>
      ) : null}
      <div className="composer-hint">
        {on
          ? 'Enter send · S-Enter newline · Tab completes @agent #mission ^constraint · Esc cancel'
          : 'i direct · a respond · o respond then next decision · r steer'}
      </div>
    </div>
  );
}

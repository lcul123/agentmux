import type { Dispatch } from 'react';
import { STATUS_LABEL } from '../status';
import type { AppEvent, AppState } from '../types';
import { roster } from '../state/view';
import { hold } from './bits';

export function Roster({ state, dispatch }: { state: AppState; dispatch: Dispatch<AppEvent> }) {
  const rows = roster(state);
  return (
    <aside className="pane pane-roster" data-testid="roster">
      <div className="pane-label">
        <span>ROSTER</span>
        <span>{rows.length}</span>
      </div>
      <div className="roster-scroll">
        {rows.map((agent) => {
          const on = agent.id === state.activeAgentId;
          return (
            <button
              key={agent.id}
              type="button"
              className={on ? 'roster-row on' : 'roster-row'}
              data-testid={`roster-${agent.slot}`}
              aria-current={on ? 'true' : undefined}
              title={agent.activity}
              onMouseDown={hold}
              onClick={() => dispatch({ type: 'GOTO', agentId: agent.id, now: Date.now() })}
            >
              <span className="slot">{agent.slot > 9 ? '·' : agent.slot}</span>
              <span className="row-main">
                <span className="row-top">
                  <span className="agent-name">{agent.name}</span>
                  <span className="pills">
                    {agent.unread > 0 ? <span className="unread">{agent.unread}</span> : null}
                    <span className={`pill pill-${agent.status}`}>
                      {agent.status === 'RUNNING' ? <span className="dot" /> : null}
                      {STATUS_LABEL[agent.status]}
                    </span>
                  </span>
                </span>
                <span className="ticker">{agent.activity}</span>
              </span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}

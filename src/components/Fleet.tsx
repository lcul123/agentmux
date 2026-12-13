import type { Dispatch } from 'react';
import type { AppEvent, AppState } from '../types';
import { needsDecision, treeRows } from '../state/view';
import { hold } from './bits';

export function Fleet({ state, dispatch }: { state: AppState; dispatch: Dispatch<AppEvent> }) {
  const rows = treeRows(state);
  return (
    <aside className="pane pane-fleet" data-testid="fleet">
      <div className="pane-label">
        <span>FLEET</span>
        <span>{rows.length}</span>
      </div>
      <div className="fleet-scroll">
        {rows.map((row) => {
          const on = row.agent.id === state.activeAgentId;
          const attention = needsDecision(state, row.agent);
          const phase = row.agent.paused ? 'PAUSED' : row.agent.phase;
          return (
            <button
              key={row.agent.id}
              type="button"
              className={on ? 'fleet-row on' : 'fleet-row'}
              data-testid={`node-${row.agent.id}`}
              aria-current={on ? 'true' : undefined}
              title={row.agent.intent}
              onMouseDown={hold}
              onClick={() => dispatch({ type: 'GOTO', agentId: row.agent.id, now: Date.now() })}
            >
              <span className="guide">{row.guide}</span>
              <span className="node-main">
                <span className="node-top">
                  {row.agent.slot ? <span className="slot">{row.agent.slot}</span> : null}
                  <span className={attention ? 'node-name attn' : 'node-name'}>
                    {attention ? '◆ ' : ''}
                    {row.hasKids ? (row.agent.folded ? '▸ ' : '▾ ') : ''}
                    {row.agent.name}
                  </span>
                  <span className={`phase phase-${phase}`}>{phase}</span>
                  <span className="pct">{row.progressLabel}</span>
                </span>
                <span className="ticker">{row.agent.intent}</span>
              </span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}

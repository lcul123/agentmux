import type { Dispatch } from 'react';
import { blocksFromTurns, flattenOutput } from '../live/transcript';
import { shortRepo } from '../live/target';
import { ZOOM_LABEL } from '../status';
import type { AppEvent, AppState, OutputBlock } from '../types';
import {
  agentById,
  breadcrumb,
  childrenOf,
  constraintsOf,
  hiddenByZoom,
  visibleTurns,
} from '../state/view';
import { OutputPane } from './Output';

function pane(state: AppState): { blocks: OutputBlock[]; cursor: number; follow: boolean; expired: boolean; agentId?: string } {
  const agent = agentById(state, state.activeAgentId);
  const live = state.fleetSource === 'LIVE' && state.liveOutput?.agentId === state.activeAgentId ? state.liveOutput : null;
  const blocks = live ? flattenOutput(live, state.zoom) : blocksFromTurns(visibleTurns(state), agent);
  if (live) {
    const cursor = blocks.length === 0 ? 0 : Math.max(0, Math.min(blocks.length - 1, state.outputCursor));
    return { blocks, cursor, follow: state.outputFollow, expired: live.expired, agentId: agent?.externalId || agent?.id };
  }
  const index = blocks.findIndex((block) => block.turnId === state.focusTurnId);
  return { blocks, cursor: index < 0 ? 0 : index, follow: false, expired: false };
}

export function Stream({ state }: { state: AppState; dispatch: Dispatch<AppEvent> }) {
  const agent = agentById(state, state.activeAgentId);
  const hidden = hiddenByZoom(state);
  const view = pane(state);
  return (
    <section className="stream" data-testid="stream">
      {agent ? <Hud state={state} /> : null}
      <div className="pane-label">
        <span>
          {ZOOM_LABEL[state.zoom]} · z{state.zoom}
        </span>
        <span data-testid="zoom">{hidden > 0 ? `${hidden} hidden · zr` : `${view.blocks.length}`}</span>
      </div>
      <OutputPane
        blocks={view.blocks}
        cursor={view.cursor}
        expanded={state.outputExpanded}
        follow={view.follow}
        expired={view.expired}
        agentId={view.agentId}
        turns={state.turns}
      />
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


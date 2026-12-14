import type { Dispatch } from 'react';
import { filterKnownRepos, mergeRepos, reposFromAgents } from '../live/target';
import { COMMANDS, BINDINGS } from '../keymap/bindings';
import { displayKey } from '../keyboard';
import { drillById, drillStatus, DRILLS } from '../drills/logic';
import { formatClock, formatMs, metrics, needsDecision } from '../state/view';
import type { AppEvent, AppState, HelpGroup } from '../types';
import { CursorText, hold } from './bits';

const GROUPS: HelpGroup[] = ['Motions', 'Fleet', 'Decisions', 'Direct', 'Zoom', 'Modes', 'Select', 'Meta'];

export function Statusline({ state, dispatch }: { state: AppState; dispatch: Dispatch<AppEvent> }) {
  const agent = state.agents.find((item) => item.id === state.activeAgentId);
  const waiting = state.agents.filter((agent) => needsDecision(state, agent)).length;
  const reg = state.registers[0];
  return (
    <footer className="statusline" data-testid="statusline">
      <span className="mode-badge" data-testid="mode-badge">
        {state.mode}
      </span>
      <span className="status-agent" data-testid="active-agent">
        {agent ? `${agent.slot ? `${agent.slot}:` : ''}${agent.name}` : '—'}
      </span>
      <span className="status-wait" data-testid="waiting-count">
        {waiting} decisions
      </span>
      <span className={`showcmd${state.pendingKeys.length ? ' pending' : ''}`} data-testid="showcmd">
        {state.showcmd}
        {state.pendingKeys.length ? <span className="cursor-block"> </span> : null}
      </span>
      <span className="status-msg" data-testid="status-message">
        {state.statusMessage}
        {reg ? ` · reg ${reg.label}` : ''}
      </span>
      <button
        type="button"
        className={state.fleetSource === 'LIVE' ? 'practice-btn on' : 'practice-btn'}
        data-testid="fleet-source"
        onMouseDown={hold}
        onClick={() => dispatch({ type: 'COMMAND', line: state.fleetSource === 'LIVE' ? 'mode sim' : 'mode live', now: Date.now() })}
      >
        {state.fleetSource}
      </button>
      <button
        type="button"
        className="pace-btn"
        data-testid="pace"
        onMouseDown={hold}
        onClick={() => dispatch({ type: 'PACE_CYCLE', now: Date.now() })}
      >
        {state.pace === 'PAUSED' ? 'PAUSE' : state.pace}
      </button>
    </footer>
  );
}

export function WhichKey({ state }: { state: AppState }) {
  if (state.whichKey && state.whichKey.length > 0) {
    return (
      <div className="which on" data-testid="which-key">
        {state.resolvableLabel ? (
          <span className="hint">
            <kbd>·</kbd>
            {state.resolvableLabel}
          </span>
        ) : null}
        {state.whichKey.map((hint) => (
          <span className="hint" key={hint.key}>
            <kbd>{hint.key}</kbd>
            {hint.label}
          </span>
        ))}
      </div>
    );
  }
  const hints = idleHints(state.mode);
  return (
    <div className="which" data-testid="which-key">
      {hints.map((hint) => (
        <span className="hint" key={hint[0]}>
          <kbd>{hint[0]}</kbd>
          {hint[1]}
        </span>
      ))}
    </div>
  );
}

function idleHints(mode: AppState['mode']): [string, string][] {
  if (mode === 'COMPOSE') return [['Enter', 'send'], ['S-Enter', 'newline'], ['Tab', 'complete'], ['Esc', 'cancel']];
  if (mode === 'SELECT') return [['j/k', 'extend'], ['c', 'critique'], ['Y', 'yank'], ['f', 'delegate'], ['Esc', 'cancel']];
  if (mode === 'COMMAND') return [['Enter', 'run'], ['Tab', 'complete'], ['Esc', 'cancel']];
  if (mode === 'SEARCH') return [['type', 'filter'], ['Enter', 'keep'], ['Esc', 'clear']];
  return [
    ['j/k', 'stream'],
    ['J/K', 'fleet'],
    ['Space', 'next decision'],
    ['i', 'direct'],
    ['r', 'steer'],
    ['zr', 'zoom'],
    ['?', 'keys'],
  ];
}

export function CommandBar({ state }: { state: AppState }) {
  if (state.mode === 'COMMAND') {
    return (
      <div className="cmdbar" data-testid="command">
        :
        <CursorText text={state.command} cursor={state.commandCursor} />
      </div>
    );
  }
  if (state.mode === 'SEARCH') {
    return (
      <div className="cmdbar" data-testid="search">
        /
        <CursorText text={state.search} cursor={state.search.length} />
      </div>
    );
  }
  return null;
}

function RepoPicker({ state }: { state: AppState }) {
  const picker = state.repoPicker;
  if (!picker) return null;
  const options = filterKnownRepos(mergeRepos(state.knownRepos, reposFromAgents(state.agents)), picker.query);
  const index = options.length ? Math.min(picker.index, options.length - 1) : 0;
  const start = Math.max(0, index - 6);
  const visible = options.slice(start, start + 12);
  return (
    <div className="overlay" role="dialog" aria-label="Repositories">
      <div className="sheet picker" data-testid="repo-picker">
        <div className="sheet-head">
          <h2>REPOS</h2>
          <span className="dim">
            {picker.here ? '+here ' : ''}
            {picker.autoPr ? '+pr' : ''}
          </span>
        </div>
        <p className="picker-query" data-testid="repo-query">
          {picker.query || 'filter…'}
          <span className="cursor-block"> </span>
        </p>
        {options.length === 0 ? <p className="dim">No matching repos. :repos refresh, or type owner/name.</p> : null}
        <ul className="picker-list">
          {visible.map((repo, offset) => (
            <li key={repo.repository} className={start + offset === index ? 'on' : ''} data-testid={`repo-option-${repo.name}`}>
              {repo.owner}/{repo.name}
              {repo.granted ? '' : ' · seen'}
            </li>
          ))}
        </ul>
        <p className="dim">Enter selects · C-n/C-p move · + PR · ! current branch · Esc closes</p>
      </div>
    </div>
  );
}

export function Overlays({ state, dispatch }: { state: AppState; dispatch: Dispatch<AppEvent> }) {
  return (
    <>
      {state.repoPicker ? <RepoPicker state={state} /> : null}
      {state.cheatsheetOpen ? <Cheatsheet dispatch={dispatch} /> : null}
      {state.drillPickerOpen ? <DrillPicker dispatch={dispatch} /> : null}
      {state.drillOverlay && state.drillId ? <DrillComplete state={state} dispatch={dispatch} /> : null}
    </>
  );
}

function Cheatsheet({ dispatch }: { dispatch: Dispatch<AppEvent> }) {
  return (
    <div className="overlay" role="dialog" aria-label="Keybindings">
      <div className="sheet" data-testid="cheatsheet">
        <div className="sheet-head">
          <h2>AGENTMUX KEYS</h2>
          <button type="button" className="card-btn" onMouseDown={hold} onClick={() => dispatch({ type: 'KEY', key: 'q', now: Date.now() })}>
            q / Esc
          </button>
        </div>
        <div className="modes">
          <span className="mode-chip">NORMAL orchestrate</span>
          <span className="mode-chip">COMPOSE direct</span>
          <span className="mode-chip">SELECT quote signals</span>
          <span className="mode-chip">COMMAND : verbs</span>
        </div>
        <div className="help-grid">
          {GROUPS.map((group) => (
            <section key={group} className="help-group">
              <h3>{group.toUpperCase()}</h3>
              {group === 'Fleet' ? (
                <div className="help-row">
                  <span className="help-keys">1-9</span>
                  <span>jump to that mission</span>
                </div>
              ) : null}
              {BINDINGS.filter((binding) => binding.group === group && binding.action !== 'mission.goto').map((binding) => (
                <div className="help-row" key={binding.keys.join('') + binding.modes.join('') + binding.action}>
                  <span className="help-keys">{binding.keys.map(displayKey).join('')}</span>
                  <span>
                    {binding.label}
                    {binding.detail ? <span className="help-detail"> — {binding.detail}</span> : null}
                  </span>
                </div>
              ))}
            </section>
          ))}
          <section className="help-group">
            <h3>COMMANDS</h3>
            {COMMANDS.map((command) => (
              <div className="cmd-row" key={command.name}>
                <span className="help-keys">{command.usage.replace(': ', ':')}</span>
                <span>{command.detail}</span>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}

function DrillPicker({ dispatch }: { dispatch: Dispatch<AppEvent> }) {
  return (
    <div className="overlay" role="dialog" aria-label="Drills">
      <div className="sheet" data-testid="drill-picker">
        <div className="sheet-head">
          <h2>DRILLS</h2>
          <span className="dim">1-5 start · Esc cancel</span>
        </div>
        <div className="drill-list">
          {DRILLS.map((drill) => (
            <button
              key={drill.id}
              type="button"
              className="drill-pick"
              onMouseDown={hold}
              onClick={() => dispatch({ type: 'KEY', key: String(drill.id), now: Date.now() })}
            >
              <b>{drill.id}</b>
              <span>
                <strong>{drill.title}</strong>
                <div className="dim">{drill.brief}</div>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function DrillComplete({ state, dispatch }: { state: AppState; dispatch: Dispatch<AppEvent> }) {
  const drill = state.drillId ? drillById(state.drillId) : undefined;
  const frozen = state.completedAt ? { ...state, now: state.completedAt } : state;
  const stats = metrics(frozen);
  const status = state.drillId ? drillStatus(state.drillId, state.actionLog) : undefined;
  return (
    <div className="overlay" role="dialog" aria-label="Drill complete">
      <div className="sheet" data-testid="drill-complete">
        <div className="sheet-head">
          <h2>DRILL {drill?.id} CLEAR · {drill?.title}</h2>
          <button type="button" className="card-btn" onMouseDown={hold} onClick={() => dispatch({ type: 'KEY', key: '<CR>', now: Date.now() })}>
            Enter
          </button>
        </div>
        <p>{status?.objectives.filter((item) => item.met).length ?? 0} objectives met. The world stays put so you can look around. :freeplay leaves the drill.</p>
        <div className="complete-stats">
          <div className="metric">
            <b>{formatClock(stats.elapsedMs)}</b>
            <span>time</span>
          </div>
          <div className="metric">
            <b>{stats.keystrokes}</b>
            <span>keystrokes</span>
          </div>
          <div className="metric">
            <b>{stats.perMin.toFixed(1)}</b>
            <span>chords/min</span>
          </div>
          <div className="metric">
            <b>{stats.saved}</b>
            <span>est. saved vs chat</span>
          </div>
        </div>
        <p className="fine">
          Saved counts the navigation a chat thread would have spent: approvals, snippets, pipes, and jumps. The words you
          still typed are not deducted twice. Average decision {stats.avgDecision == null ? '—' : formatMs(stats.avgDecision)}.
        </p>
      </div>
    </div>
  );
}

export function DrillBar({ state }: { state: AppState }) {
  if (state.practice !== 'DRILL' || state.drillId == null) return null;
  const drill = drillById(state.drillId);
  if (!drill) return null;
  const status = drillStatus(state.drillId, state.actionLog);
  const elapsed = state.completedAt ?? state.now;
  return (
    <div className="drillbar" data-testid="drill-bar">
      <div className="drill-copy">
        <div className="drill-kicker">
          DRILL {drill.id}/5 · {formatClock(Math.max(0, elapsed - state.startedAt))}
        </div>
        <div className="drill-title">{drill.title}</div>
        <div className="drill-brief">{drill.brief}</div>
      </div>
      <div className="objs">
        {status.objectives.map((objective) => (
          <span key={objective.id} className={objective.met ? 'obj on' : 'obj'}>
            {objective.met ? '[x]' : '[ ]'} {objective.label}
          </span>
        ))}
      </div>
    </div>
  );
}

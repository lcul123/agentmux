import { useEffect, useRef } from 'react';
import { formatDuration, isImagePath } from '../live/transcript';
import type { OutputBlock, Turn } from '../types';
import { Markdown } from './markdown';

export function OutputPane({
  blocks,
  cursor,
  expanded,
  follow,
  expired,
  agentId,
  turns,
}: {
  blocks: OutputBlock[];
  cursor: number;
  expanded: string[];
  follow: boolean;
  expired: boolean;
  agentId?: string;
  turns: Turn[];
}) {
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    if (follow) root.scrollTop = root.scrollHeight;
    else root.querySelector('.out-block.focused')?.scrollIntoView({ block: 'nearest' });
  }, [cursor, blocks.length, follow]);

  return (
    <div className="stream-scroll output" ref={scroller} data-testid="output">
      {expired ? <p className="dim">Stream retention ended. Showing the run result.</p> : null}
      {blocks.length === 0 ? <p className="dim">Waiting for the run.</p> : null}
      {blocks.map((block, index) => (
        <OutputBlockView
          key={block.id}
          block={block}
          focused={index === cursor}
          expanded={expanded}
          agentId={agentId}
          turn={turns.find((item) => item.id === block.turnId)}
        />
      ))}
    </div>
  );
}

function OutputBlockView({
  block,
  focused,
  expanded,
  agentId,
  turn,
}: {
  block: OutputBlock;
  focused: boolean;
  expanded: string[];
  agentId?: string;
  turn?: Turn;
}) {
  const on = focused ? 'out-block focused' : 'out-block';
  if (block.kind === 'tool' && block.tool) {
    const open = expanded.includes(block.tool.callId);
    return (
      <article className={on} data-testid={focused ? 'focused-turn' : 'tool-call'}>
        <p className="tool-line">
          <span className="dim">{open ? '▾' : '▸'}</span> {block.tool.summary}
          <span className="dim"> · {block.tool.status}</span>
          {block.tool.truncated?.result || block.tool.truncated?.args ? <span className="dim"> · truncated</span> : null}
        </p>
        {open ? (
          <pre className="tool-body">
            {JSON.stringify({ args: block.tool.args, result: block.tool.result }, null, 2)}
          </pre>
        ) : null}
      </article>
    );
  }
  if (block.kind === 'status') {
    return (
      <p className={`${on} status-line`} data-testid={focused ? 'focused-turn' : undefined}>
        {block.text}
      </p>
    );
  }
  if (block.kind === 'result' && block.result) {
    const card = block.result;
    return (
      <article className={`${on} result-card`} data-testid={focused ? 'focused-turn' : 'result-card'}>
        <p className="result-head">
          <span>✓ {card.status}</span>
          {typeof card.durationMs === 'number' ? <span className="dim">{formatDuration(card.durationMs)}</span> : null}
        </p>
        {card.text ? <Markdown text={card.text} /> : null}
        {card.branches.map((branch) => (
          <p key={`${branch.repoUrl}-${branch.branch ?? ''}`} className="result-branch" data-testid="result-branch">
            {branch.repoUrl}
            {branch.branch ? `@${branch.branch}` : ''}
            {branch.prUrl ? ` · ${branch.prUrl}` : ''}
          </p>
        ))}
      </article>
    );
  }
  if (block.kind === 'artifact' && block.artifactPath) {
    const src = agentId ? `/api/live/agents/${encodeURIComponent(agentId)}/artifacts/file?path=${encodeURIComponent(block.artifactPath)}` : '';
    return (
      <article className={on} data-testid={focused ? 'focused-turn' : 'artifact'}>
        <p className="tool-line">{block.artifactPath}</p>
        {src && isImagePath(block.artifactPath) ? <img className="artifact-preview" alt={block.artifactPath} src={src} /> : null}
      </article>
    );
  }
  if (block.kind === 'decision') {
    return (
      <article className={on} data-testid={focused ? 'focused-turn' : undefined}>
        <pre className="turn-body">{turn?.decision ? turn.decision.prompt : block.text}</pre>
        {turn?.decision && !turn.decision.resolved ? (
          <div className="options">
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
        {turn?.decision?.resolved ? <p className="locked">locked · {turn.decision.resolved.title}</p> : null}
      </article>
    );
  }
  return (
    <article className={on} data-testid={focused ? 'focused-turn' : undefined}>
      <Markdown text={block.text} />
    </article>
  );
}

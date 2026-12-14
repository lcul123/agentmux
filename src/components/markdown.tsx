import type { ReactNode } from 'react';

/** A small markdown renderer for assistant text. It does not emit raw HTML. */
export function Markdown({ text }: { text: string }) {
  const chunks = text.split(/```/);
  return (
    <div className="md">
      {chunks.map((chunk, index) =>
        index % 2 === 1 ? (
          <pre key={index} className="md-code">
            {chunk.replace(/^\w+\n/, '')}
          </pre>
        ) : (
          <span key={index}>{inlineBlocks(chunk, index)}</span>
        ),
      )}
    </div>
  );
}

function inlineBlocks(text: string, key: number): ReactNode[] {
  return text.split('\n').map((line, index) => {
    const item = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line);
    const body = item ? item[3] ?? '' : line;
    return (
      <span key={`${key}-${index}`} className={item ? 'md-li' : 'md-p'}>
        {item ? <span className="dim">{item[2]} </span> : null}
        {inline(body)}
        {index < text.split('\n').length - 1 ? '\n' : null}
      </span>
    );
  });
}

function inline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith('`')) nodes.push(<code key={match.index}>{token.slice(1, -1)}</code>);
    else if (token.startsWith('**')) nodes.push(<strong key={match.index}>{token.slice(2, -2)}</strong>);
    else {
      const linked = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      const href = linked?.[2] ?? '';
      if (linked && /^https?:\/\//.test(href)) {
        nodes.push(
          <a key={match.index} href={href} target="_blank" rel="noreferrer">
            {linked[1]}
          </a>,
        );
      } else nodes.push(token);
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

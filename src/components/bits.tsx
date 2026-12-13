import type { DiffHunk } from '../types';

export function hold(event: { preventDefault(): void }): void {
  event.preventDefault();
}

export function CursorText({ text, cursor }: { text: string; cursor: number }) {
  if (cursor >= text.length) {
    return (
      <pre className="cursor-pre">
        {text}
        <span className="cursor-block"> </span>
      </pre>
    );
  }
  const ch = text[cursor];
  if (ch === '\n') {
    return (
      <pre className="cursor-pre">
        {text.slice(0, cursor)}
        <span className="cursor-block"> </span>
        {'\n'}
        {text.slice(cursor + 1)}
      </pre>
    );
  }
  return (
    <pre className="cursor-pre">
      {text.slice(0, cursor)}
      <span className="cursor-block">{ch}</span>
      {text.slice(cursor + 1)}
    </pre>
  );
}

export function DiffBlock({ diff, limit }: { diff: DiffHunk; limit?: number }) {
  const lines = limit ? diff.lines.slice(0, limit) : diff.lines;
  return (
    <div className="diff">
      <div className="diff-file">
        {diff.file} {diff.header}
      </div>
      {lines.map((line, index) => (
        <div key={`${line.type}-${index}`} className={`diff-line ${line.type}`}>
          {line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' '} {line.text}
        </div>
      ))}
      {limit && diff.lines.length > limit ? (
        <div className="diff-line ctx">… {diff.lines.length - limit} more · d expands</div>
      ) : null}
    </div>
  );
}

export function clock(at: number): string {
  if (at < 1_000_000_000_000) return '';
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

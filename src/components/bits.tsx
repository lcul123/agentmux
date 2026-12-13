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

export function clock(at: number): string {
  if (at < 1_000_000_000_000) return '';
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

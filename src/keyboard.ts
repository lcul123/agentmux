export interface RawKey {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/** Map a browser keydown into the chord token the keymap understands. */
export function normalizeKey(event: RawKey): string | null {
  if (event.metaKey || event.altKey) return null;
  if (event.ctrlKey) {
    const k = event.key.toLowerCase();
    if (k === 'h') return '<C-h>';
    if (k === 'l') return '<C-l>';
    if (k === 'n') return '<C-n>';
    if (k === 'p') return '<C-p>';
    if (k === 'r') return '<C-r>';
    if (k === 'd') return '<C-d>';
    if (k === 'u') return '<C-u>';
    return null;
  }
  if (event.key === 'Escape') return '<Esc>';
  if (event.key === 'Enter') return event.shiftKey ? '<S-CR>' : '<CR>';
  if (event.key === 'Tab') return event.shiftKey ? '<S-Tab>' : '<Tab>';
  if (event.key === ' ') return '<Space>';
  if (event.key === 'Backspace') return '<BS>';
  if (event.key === 'ArrowUp') return '<Up>';
  if (event.key === 'ArrowDown') return '<Down>';
  if (event.key === 'ArrowLeft') return '<Left>';
  if (event.key === 'ArrowRight') return '<Right>';
  if (event.key === 'Home') return '<Home>';
  if (event.key === 'End') return '<End>';
  if (event.key === 'Delete') return '<Del>';
  if (event.key.length === 1) return event.key;
  return null;
}

export function displayKey(token: string): string {
  switch (token) {
    case '<Space>':
      return 'Space';
    case '<Tab>':
      return 'Tab';
    case '<S-Tab>':
      return 'S-Tab';
    case '<CR>':
      return 'Enter';
    case '<S-CR>':
      return 'S-Enter';
    case '<C-h>':
      return 'C-h';
    case '<C-l>':
      return 'C-l';
    case '<C-n>':
      return 'C-n';
    case '<C-p>':
      return 'C-p';
    case '<C-r>':
      return 'C-r';
    case '<C-d>':
      return 'C-d';
    case '<C-u>':
      return 'C-u';
    case '<Esc>':
      return 'Esc';
    case '<BS>':
      return 'BS';
    default:
      return token.startsWith('<') && token.endsWith('>') ? token.slice(1, -1) : token;
  }
}

export function formatShowcmd(keys: string[]): string {
  return keys.map(displayKey).join('');
}

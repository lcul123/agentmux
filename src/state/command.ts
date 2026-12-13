import type { Pace } from '../types';

export type ParsedCommand =
  | { type: 'spawn'; name: string }
  | { type: 'broadcast'; text: string }
  | { type: 'kill' }
  | { type: 'pace'; pace: Pace }
  | { type: 'drill'; id?: number }
  | { type: 'freeplay' }
  | { type: 'reset' }
  | { type: 'help' }
  | { type: 'notes' }
  | { type: 'summary' }
  | { type: 'empty' }
  | { type: 'error'; message: string };

const PACE: Record<string, Pace> = {
  slow: 'SLOW',
  normal: 'NORMAL',
  chaos: 'CHAOS',
  pause: 'PAUSED',
  paused: 'PAUSED',
};

export function parseCommand(raw: string): ParsedCommand {
  const line = raw.trim();
  if (!line) return { type: 'empty' };
  const space = line.indexOf(' ');
  const name = (space === -1 ? line : line.slice(0, space)).toLowerCase();
  const rest = space === -1 ? '' : line.slice(space + 1).trim();
  switch (name) {
    case 'spawn':
      if (!rest) return { type: 'error', message: 'usage: :spawn <name>' };
      return { type: 'spawn', name: rest };
    case 'broadcast':
      if (!rest) return { type: 'error', message: 'usage: :broadcast <msg>' };
      return { type: 'broadcast', text: rest };
    case 'kill':
      return { type: 'kill' };
    case 'pace': {
      const pace = PACE[rest.toLowerCase()];
      if (!pace) return { type: 'error', message: 'usage: :pace slow|normal|chaos|pause' };
      return { type: 'pace', pace };
    }
    case 'drill': {
      if (!rest) return { type: 'drill' };
      const id = Number(rest);
      if (!Number.isInteger(id) || id < 1 || id > 5) return { type: 'error', message: 'usage: :drill [1-5]' };
      return { type: 'drill', id };
    }
    case 'freeplay':
      return { type: 'freeplay' };
    case 'reset':
      return { type: 'reset' };
    case 'help':
      return { type: 'help' };
    case 'notes':
      return { type: 'notes' };
    case 'summary':
      return { type: 'summary' };
    default:
      return { type: 'error', message: `unknown command :${name}` };
  }
}

const ROOTS = ['spawn', 'broadcast', 'kill', 'pace', 'drill', 'freeplay', 'reset', 'help', 'notes', 'summary'];
const PACES = ['slow', 'normal', 'chaos', 'pause'];

export function completeCommand(command: string): string {
  if (/\s/.test(command)) {
    const match = command.match(/^(\S+)\s*(.*)$/);
    const head = match?.[1] ?? '';
    const arg = (match?.[2] ?? '').trim();
    if (head === 'pace') {
      const idx = PACES.findIndex((pace) => pace.startsWith(arg));
      const next = PACES[(idx < 0 ? 0 : idx + 1) % PACES.length] ?? 'slow';
      return `pace ${next}`;
    }
    if (head === 'drill') {
      const n = Number(arg);
      const next = !arg || Number.isNaN(n) ? 1 : n >= 5 ? 1 : n + 1;
      return `drill ${next}`;
    }
    return command;
  }
  const hits = ROOTS.filter((root) => root.startsWith(command));
  if (hits.length === 1) return `${hits[0]} `;
  if (hits.length > 1) {
    const idx = hits.indexOf(command);
    return hits[(idx + 1) % hits.length] ?? command;
  }
  return command;
}

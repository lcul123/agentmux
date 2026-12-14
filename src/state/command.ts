import type { Pace, Zoom } from '../types';

export type ParsedCommand =
  | { type: 'mission'; name: string }
  | { type: 'spawn'; prompt: string }
  | { type: 'mode'; source: 'live' | 'sim' }
  | { type: 'refresh' }
  | { type: 'repos'; refresh: boolean }
  | { type: 'repo-new'; name: string; isPrivate: boolean; launch?: string }
  | { type: 'group'; group?: 'repo' | 'mission' | 'none' }
  | { type: 'broadcast'; text: string }
  | { type: 'pause' }
  | { type: 'pace'; pace: Pace }
  | { type: 'zoom'; level: Zoom }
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
    case 'mission':
      if (!rest) return { type: 'error', message: 'usage: :mission <name>' };
      return { type: 'mission', name: rest };
    case 'spawn':
      if (!rest) return { type: 'error', message: 'usage: :spawn <prompt>' };
      return { type: 'spawn', prompt: rest };
    case 'mode':
      if (rest === 'live' || rest === 'sim') return { type: 'mode', source: rest };
      return { type: 'error', message: 'usage: :mode live|sim' };
    case 'refresh':
      return { type: 'refresh' };
    case 'repos':
      if (!rest || rest === 'refresh') return { type: 'repos', refresh: rest === 'refresh' };
      return { type: 'error', message: 'usage: :repos [refresh]' };
    case 'repo':
      return parseRepoNew(rest);
    case 'group': {
      if (!rest) return { type: 'group' };
      if (rest === 'repo' || rest === 'mission' || rest === 'none') return { type: 'group', group: rest };
      return { type: 'error', message: 'usage: :group repo|mission|none' };
    }
    case 'broadcast':
      if (!rest) return { type: 'error', message: 'usage: :broadcast <msg>' };
      return { type: 'broadcast', text: rest };
    case 'pause':
      return { type: 'pause' };
    case 'pace': {
      const pace = PACE[rest.toLowerCase()];
      if (!pace) return { type: 'error', message: 'usage: :pace slow|normal|chaos|pause' };
      return { type: 'pace', pace };
    }
    case 'zoom': {
      const level = Number(rest);
      if (level !== 1 && level !== 2 && level !== 3) return { type: 'error', message: 'usage: :zoom 1|2|3' };
      return { type: 'zoom', level };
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

function parseRepoNew(rest: string): ParsedCommand {
  const parts = rest.split(/\s+/).filter(Boolean);
  if (parts[0] !== 'new' || !parts[1]) return { type: 'error', message: 'usage: :repo new <name> [--private|--public] [--launch <prompt>]' };
  const name = parts[1] ?? '';
  let isPrivate = true;
  let launch: string | undefined;
  for (let i = 2; i < parts.length; i += 1) {
    const part = parts[i];
    if (part === '--public') isPrivate = false;
    else if (part === '--private') isPrivate = true;
    else if (part === '--launch') {
      launch = parts.slice(i + 1).join(' ');
      if (!launch) return { type: 'error', message: 'usage: :repo new <name> --launch <prompt>' };
      break;
    } else return { type: 'error', message: 'usage: :repo new <name> [--private|--public] [--launch <prompt>]' };
  }
  return { type: 'repo-new', name, isPrivate, launch };
}

const ROOTS = ['mission', 'spawn', 'mode', 'refresh', 'repos', 'repo', 'group', 'broadcast', 'pause', 'pace', 'zoom', 'drill', 'freeplay', 'reset', 'help', 'notes', 'summary'];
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
    if (head === 'zoom') {
      const n = Number(arg);
      const next = n === 1 ? 2 : n === 2 ? 3 : 1;
      return `zoom ${next}`;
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

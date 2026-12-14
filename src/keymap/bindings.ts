import type { Binding } from '../types';

function bind(
  keys: string[],
  action: Binding['action'],
  label: string,
  modes: Binding['modes'],
  group: Binding['group'],
  extra?: Partial<Binding>,
): Binding {
  return { keys, action, label, modes, group, ...extra };
}

const N = ['NORMAL'] as const;
const S = ['SELECT'] as const;
const slots = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export const BINDINGS: Binding[] = [
  bind(['j'], 'stream.down', 'next line', [...N], 'Motions'),
  bind(['k'], 'stream.up', 'previous line', [...N], 'Motions'),
  bind(['g', 'g'], 'stream.top', 'top of stream', [...N], 'Motions'),
  bind(['G'], 'stream.bottom', 'latest signal', [...N], 'Motions'),
  bind(['<C-d>'], 'stream.pageDown', 'page output down', [...N], 'Motions'),
  bind(['<C-u>'], 'stream.pageUp', 'page output up', [...N], 'Motions'),
  bind([']', 'r'], 'run.next', 'next run', [...N], 'Motions'),
  bind(['[', 'r'], 'run.prev', 'previous run', [...N], 'Motions'),
  bind(['g', 'o'], 'output.open', 'open artifact or PR', [...N], 'Motions'),
  bind(['g', 'O'], 'output.dashboard', 'open on cursor.com', [...N], 'Motions'),
  bind(['y', 'b'], 'yank.branch', 'yank checkout command', [...N], 'Motions'),
  bind(['/'], 'search.open', 'search stream', [...N], 'Motions'),

  bind(['J'], 'tree.next', 'next in fleet', [...N], 'Fleet'),
  bind(['K'], 'tree.prev', 'previous in fleet', [...N], 'Fleet'),
  bind(['H'], 'tree.prev', 'previous in fleet', [...N], 'Fleet'),
  bind(['L'], 'tree.next', 'next in fleet', [...N], 'Fleet'),
  bind(['<C-h>'], 'tree.prev', 'previous in fleet', [...N], 'Fleet'),
  bind(['<C-l>'], 'tree.next', 'next in fleet', [...N], 'Fleet'),
  bind(['[', 'a'], 'tree.prev', 'previous in fleet', [...N], 'Fleet'),
  bind([']', 'a'], 'tree.next', 'next in fleet', [...N], 'Fleet'),
  bind(['g', 'p'], 'tree.parent', 'jump to parent', [...N], 'Fleet'),
  bind(['g', 'c'], 'tree.child', 'jump to first child', [...N], 'Fleet'),
  ...slots.map((slot) =>
    bind([String(slot)], 'mission.goto', `mission ${slot}`, [...N], 'Fleet', { args: { slot } }),
  ),
  bind(['<Space>'], 'attention.next', 'next decision', [...N], 'Fleet'),
  bind(['<Tab>'], 'attention.next', 'next decision', [...N], 'Fleet'),
  bind([']', 'n'], 'attention.next', 'next decision', [...N], 'Fleet'),
  bind(['<S-Tab>'], 'attention.prev', 'previous decision', [...N], 'Fleet'),
  bind(['[', 'n'], 'attention.prev', 'previous decision', [...N], 'Fleet'),
  bind([']', 'e'], 'pulse.next', 'next pulse event', [...N], 'Fleet'),
  bind(['[', 'e'], 'pulse.prev', 'previous pulse event', [...N], 'Fleet'),
  bind(['g', 'r'], 'group.cycle', 'group repo, mission, or flat', [...N], 'Fleet'),
  bind(['<C-r>'], 'repo.pick', 'pick a repo or branch', [...N], 'Fleet'),
  bind(['z', 'a'], 'fold.toggle', 'expand tool or fold sub-agents', [...N], 'Fleet'),
  bind(['z', 'o'], 'fold.open', 'expand sub-agents', [...N], 'Fleet'),
  bind(['z', 'c'], 'fold.close', 'collapse sub-agents', [...N], 'Fleet'),

  bind(['z', 'm'], 'zoom.out', 'zoom out', [...N], 'Zoom'),
  bind(['z', 'r'], 'zoom.in', 'zoom in', [...N], 'Zoom'),
  bind(['z', '1'], 'zoom.set', 'signal zoom', [...N], 'Zoom', { args: { level: 1 } }),
  bind(['z', '2'], 'zoom.set', 'reasoning zoom', [...N], 'Zoom', { args: { level: 2 } }),
  bind(['z', '3'], 'zoom.set', 'trace zoom', [...N], 'Zoom', { args: { level: 3 } }),
  bind(['z'], 'drawer.cycle', 'cycle drawer', [...N], 'Zoom'),
  bind(['g', 't'], 'drawer.cycle', 'cycle drawer', [...N], 'Zoom'),

  bind(['y', 'd'], 'decision.recommended', 'take recommended', [...N], 'Decisions'),
  bind(['<CR>'], 'decision.recommended', 'take recommended', [...N], 'Decisions'),
  bind(['n'], 'decision.reject', 'reject options, give direction', [...N], 'Decisions'),

  bind(['i'], 'compose.direct', 'direct the agent', [...N], 'Direct'),
  bind(['a'], 'compose.reply', 'respond to the card', [...N], 'Direct'),
  bind(['o'], 'compose.next', 'respond, then next decision', [...N], 'Direct'),
  bind(['r'], 'steer', 'steer mid-flight', [...N], 'Direct'),
  bind(['c'], 'critique', 'challenge the assumption', [...N], 'Direct'),
  bind(['g', 'a'], 'constraint.add', 'add a guardrail', [...N], 'Direct'),

  bind(['m', 'a'], 'autonomy.cycle', 'cycle autonomy', [...N], 'Direct'),
  bind(['m', 'p'], 'pause.toggle', 'pause or resume', [...N], 'Direct'),
  bind(['m', 'P'], 'pause.subtree', 'pause or resume subtree', [...N], 'Direct'),
  bind(['m', 'h'], 'priority.cycle', 'cycle priority', [...N], 'Direct'),
  bind(['x'], 'pause.toggle', 'pause agent', [...N], 'Direct'),
  bind(['X'], 'archive', 'archive agent', [...N], 'Direct'),

  bind(['Y'], 'yank', 'yank signal to register', [...N], 'Direct'),
  bind(['p', 'p'], 'pipe.send', 'pipe register now', [...N], 'Direct'),
  bind(['p', 'i'], 'pipe.insert', 'pipe into compose', [...N], 'Direct'),
  bind(['f', 'f'], 'fork.child', 'delegate a sub-agent', [...N], 'Direct'),
  bind(['f', 'm'], 'fork.mission', 'spawn a mission', [...N], 'Direct'),
  bind(['b', 'a'], 'broadcast.all', 'broadcast to missions', [...N], 'Direct'),
  bind(['b', 's'], 'broadcast.subtree', 'broadcast to subtree', [...N], 'Direct'),
  bind(['.'], 'repeat', 'repeat last action', [...N], 'Direct'),
  bind(['u'], 'undo', 'undo last change', [...N], 'Direct'),

  bind(['v'], 'select.enter', 'select signals', [...N], 'Modes'),
  bind(['V'], 'select.line', 'select signals linewise', [...N], 'Modes'),
  bind([':'], 'command.open', 'command line', [...N], 'Modes'),
  bind(['R'], 'fleet.refresh', 'refresh live fleet', [...N], 'Meta'),
  bind(['?'], 'help.toggle', 'cheatsheet', [...N], 'Meta'),
  bind(['g', 'y'], 'summary.copy', 'copy session summary', [...N], 'Meta'),

  bind(['j'], 'select.down', 'extend down', [...S], 'Select'),
  bind(['k'], 'select.up', 'extend up', [...S], 'Select'),
  bind(['v'], 'select.cancel', 'clear selection', [...S], 'Select'),
  bind(['V'], 'select.cancel', 'clear selection', [...S], 'Select'),
  bind(['c'], 'select.critique', 'critique selection', [...S], 'Select'),
  bind(['Y'], 'select.yank', 'yank selection', [...S], 'Select'),
  bind(['f'], 'select.fork', 'delegate from selection', [...S], 'Select'),
];

export const COMMANDS = [
  { name: 'mission', usage: ':mission [repo[@branch|#pr]] [+here] [+pr] <prompt>', detail: 'Launch into a repo. none skips every repo. +here pushes the branch. +pr opens a PR.' },
  { name: 'spawn', usage: ':spawn [repo[@branch|#pr]] <prompt>', detail: 'Same launch syntax as :mission.' },
  { name: 'group', usage: ':group repo|mission|none', detail: 'Group the fleet by repo and branch, by mission, or flat. gr cycles.' },
  { name: 'repos', usage: ':repos [refresh]', detail: 'Show the cached Cursor repo list, or refresh it (5/min, 30/hr).' },
  { name: 'repo', usage: ':repo new <name> [--private|--public] [--launch <prompt>]', detail: 'Create a GitHub repo with GITHUB_TOKEN. main is initialized.' },
  { name: 'mode', usage: ':mode live|sim', detail: 'Switch between the live fleet and the simulator.' },
  { name: 'refresh', usage: ':refresh', detail: 'Reload the live fleet.' },
  { name: 'broadcast', usage: ':broadcast <msg>', detail: 'Send one directive to every mission.' },
  { name: 'pause', usage: ':pause', detail: 'Pause or resume the focused agent.' },
  { name: 'pace', usage: ':pace slow|normal|chaos|pause', detail: 'Set how fast the fleet moves on its own.' },
  { name: 'zoom', usage: ':zoom 1|2|3', detail: 'Signal, reasoning, or trace.' },
  { name: 'drill', usage: ':drill [1-5]', detail: 'Open the drill picker, or start a drill.' },
  { name: 'freeplay', usage: ':freeplay', detail: 'Return to the freeplay fleet.' },
  { name: 'reset', usage: ':reset', detail: 'Reset the current world.' },
  { name: 'help', usage: ':help', detail: 'Open the cheatsheet.' },
  { name: 'notes', usage: ':notes', detail: 'Open feedback notes.' },
  { name: 'summary', usage: ':summary', detail: 'Append a session summary to notes.' },
] as const;

import type { Binding } from '../types';
import { SNIPPET_TEXT } from '../sim/respond';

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

const NORMAL = ['NORMAL'] as const;
const SELECT = ['SELECT'] as const;

const slots = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

export const BINDINGS: Binding[] = [
  bind(['j'], 'motion.down', 'down', [...NORMAL], 'Motions'),
  bind(['k'], 'motion.up', 'up', [...NORMAL], 'Motions'),
  bind(['g', 'g'], 'motion.top', 'top', [...NORMAL], 'Motions'),
  bind(['G'], 'motion.bottom', 'latest', [...NORMAL], 'Motions'),

  ...slots.map((slot) =>
    bind([String(slot)], 'agent.goto', `agent ${slot}`, [...NORMAL], 'Agents', {
      args: { slot },
    }),
  ),
  bind(['H'], 'agent.prev', 'previous agent', [...NORMAL], 'Agents'),
  bind(['L'], 'agent.next', 'next agent', [...NORMAL], 'Agents'),
  bind(['<C-h>'], 'agent.prev', 'previous agent', [...NORMAL], 'Agents'),
  bind(['<C-l>'], 'agent.next', 'next agent', [...NORMAL], 'Agents'),
  bind(['[', 'a'], 'agent.prev', 'previous agent', [...NORMAL], 'Agents'),
  bind([']', 'a'], 'agent.next', 'next agent', [...NORMAL], 'Agents'),
  bind(['<Space>'], 'agent.nextWaiting', 'next waiting', [...NORMAL], 'Agents'),
  bind(['<Tab>'], 'agent.nextWaiting', 'next waiting', [...NORMAL], 'Agents'),
  bind([']', 'n'], 'agent.nextWaiting', 'next waiting', [...NORMAL], 'Agents'),
  bind(['<S-Tab>'], 'agent.prevWaiting', 'previous waiting', [...NORMAL], 'Agents'),
  bind(['[', 'n'], 'agent.prevWaiting', 'previous waiting', [...NORMAL], 'Agents'),

  bind(['z'], 'drawer.cycle', 'cycle drawer', [...NORMAL], 'Motions'),
  bind(['g', 't'], 'drawer.cycle', 'cycle drawer', [...NORMAL], 'Motions'),
  bind(['/'], 'search.open', 'search stream', [...NORMAL], 'Motions'),
  bind(['?'], 'help.toggle', 'cheatsheet', [...NORMAL], 'Meta'),
  bind(['g', 'y'], 'summary.copy', 'copy session summary', [...NORMAL], 'Meta'),

  bind(['y', 'y'], 'approve.focused', 'approve focused', [...NORMAL], 'Verbs'),
  bind(['<CR>'], 'approve.focused', 'approve focused', [...NORMAL], 'Verbs'),
  bind(['y', 'a'], 'approve.allLow', 'approve all low-risk', [...NORMAL], 'Verbs'),
  bind(['n'], 'reject.focused', 'reject into compose', [...NORMAL], 'Verbs'),
  bind(['r'], 'steer', 'steer agent', [...NORMAL], 'Verbs'),
  bind(['c'], 'critique', 'quote into compose', [...NORMAL], 'Verbs'),
  bind(['Y'], 'yank', 'yank to register', [...NORMAL], 'Verbs'),
  bind(['p', 'p'], 'pipe.send', 'pipe send', [...NORMAL], 'Verbs'),
  bind(['p', 'i'], 'pipe.insert', 'pipe into compose', [...NORMAL], 'Verbs'),
  bind(['f', 'f'], 'fork.focused', 'fork from turn', [...NORMAL], 'Verbs'),
  bind(['f', 'a'], 'fork.fresh', 'spawn agent', [...NORMAL], 'Verbs'),
  bind(['x'], 'stop', 'stop agent', [...NORMAL], 'Verbs'),
  bind(['X'], 'archive', 'archive agent', [...NORMAL], 'Verbs'),
  bind(['b', 'a'], 'broadcast.all', 'broadcast all', [...NORMAL], 'Verbs'),
  bind(['b', 'r'], 'broadcast.running', 'broadcast running', [...NORMAL], 'Verbs'),
  bind(['d'], 'diff.toggle', 'toggle diff', [...NORMAL], 'Verbs'),
  bind(['d', 'd'], 'diff.dismiss', 'collapse diff', [...NORMAL], 'Verbs'),

  bind(['s', 't'], 'snippet.test', 'run tests', [...NORMAL], 'Snippets', {
    detail: SNIPPET_TEXT.test,
  }),
  bind(['s', 'r'], 'snippet.simplify', 'simplify diff', [...NORMAL], 'Snippets', {
    detail: SNIPPET_TEXT.simplify,
  }),
  bind(['s', 'e'], 'snippet.explain', 'explain first', [...NORMAL], 'Snippets', {
    detail: SNIPPET_TEXT.explain,
  }),
  bind(['s', 'c'], 'snippet.commit', 'commit and PR', [...NORMAL], 'Snippets', {
    detail: SNIPPET_TEXT.commit,
  }),
  bind(['s', 'p'], 'snippet.plan', 'propose a plan', [...NORMAL], 'Snippets', {
    detail: SNIPPET_TEXT.plan,
  }),
  bind(['s', 'v'], 'snippet.verify', 'verify schema', [...NORMAL], 'Snippets', {
    detail: SNIPPET_TEXT.verify,
  }),

  bind(['.'], 'repeat', 'repeat last action', [...NORMAL], 'Verbs'),
  bind(['u'], 'undo', 'undo', [...NORMAL], 'Verbs'),
  bind(['i'], 'compose.prompt', 'compose prompt', [...NORMAL], 'Modes'),
  bind(['a'], 'compose.reply', 'reply to turn', [...NORMAL], 'Modes'),
  bind(['o'], 'compose.next', 'compose, then next waiting', [...NORMAL], 'Modes'),
  bind(['v'], 'select.enter', 'select turns', [...NORMAL], 'Modes'),
  bind(['V'], 'select.line', 'select turns linewise', [...NORMAL], 'Modes'),
  bind([':'], 'command.open', 'command line', [...NORMAL], 'Modes'),

  bind(['j'], 'select.down', 'extend down', [...SELECT], 'Select'),
  bind(['k'], 'select.up', 'extend up', [...SELECT], 'Select'),
  bind(['g', 'g'], 'select.top', 'extend to top', [...SELECT], 'Select'),
  bind(['G'], 'select.bottom', 'extend to latest', [...SELECT], 'Select'),
  bind(['v'], 'select.cancel', 'clear selection', [...SELECT], 'Select'),
  bind(['V'], 'select.cancel', 'clear selection', [...SELECT], 'Select'),
  bind(['c'], 'select.critique', 'critique selection', [...SELECT], 'Select'),
  bind(['Y'], 'select.yank', 'yank selection', [...SELECT], 'Select'),
  bind(['f'], 'select.fork', 'fork from selection', [...SELECT], 'Select'),
  bind(['y'], 'select.approve', 'approve selection', [...SELECT], 'Select'),
];

export const COMMANDS = [
  { name: 'spawn', usage: ':spawn <name>', detail: 'Spawn a fresh agent and switch to it.' },
  { name: 'broadcast', usage: ':broadcast <msg>', detail: 'Send one message to every agent.' },
  { name: 'kill', usage: ':kill', detail: 'Stop the active agent.' },
  {
    name: 'pace',
    usage: ':pace slow|normal|chaos|pause',
    detail: 'Set the simulation pace.',
  },
  { name: 'drill', usage: ':drill [1-5]', detail: 'Open the drill picker, or start a drill.' },
  { name: 'freeplay', usage: ':freeplay', detail: 'Return to the freeplay sandbox.' },
  { name: 'reset', usage: ':reset', detail: 'Reset the current world.' },
  { name: 'help', usage: ':help', detail: 'Open the cheatsheet.' },
  { name: 'notes', usage: ':notes', detail: 'Open the feedback notes drawer.' },
  { name: 'summary', usage: ':summary', detail: 'Append a session summary to notes.' },
] as const;

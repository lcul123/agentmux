import { describe, expect, it } from 'vitest';
import { ACTION_IDS } from '../actions';
import { BINDINGS } from './bindings';
import { feedKey, resolveAmbiguous } from './engine';

describe('chord parser', () => {
  it('binds every orchestration action', () => {
    const bound = new Set(BINDINGS.map((binding) => binding.action));
    expect(ACTION_IDS.filter((id) => !bound.has(id))).toEqual([]);
  });

  it('keeps stream motion and fleet motion on different keys', () => {
    expect(feedKey(BINDINGS, 'NORMAL', [], 'j')).toMatchObject({ type: 'action', action: 'stream.down' });
    expect(feedKey(BINDINGS, 'NORMAL', [], 'J')).toMatchObject({ type: 'action', action: 'tree.next' });
    expect(feedKey(BINDINGS, 'NORMAL', [], 'H')).toMatchObject({ type: 'action', action: 'tree.prev' });
  });

  it('resolves guardrail, autonomy, pipe, fork, and broadcast chords', () => {
    expect(feedKey(BINDINGS, 'NORMAL', ['g'], 'a')).toMatchObject({ type: 'action', action: 'constraint.add' });
    expect(feedKey(BINDINGS, 'NORMAL', ['g'], 'p')).toMatchObject({ type: 'action', action: 'tree.parent' });
    expect(feedKey(BINDINGS, 'NORMAL', ['g'], 'c')).toMatchObject({ type: 'action', action: 'tree.child' });
    expect(feedKey(BINDINGS, 'NORMAL', ['g'], 'g')).toMatchObject({ type: 'action', action: 'stream.top' });
    expect(feedKey(BINDINGS, 'NORMAL', ['m'], 'a')).toMatchObject({ type: 'action', action: 'autonomy.cycle' });
    expect(feedKey(BINDINGS, 'NORMAL', ['m'], 'P')).toMatchObject({ type: 'action', action: 'pause.subtree' });
    expect(feedKey(BINDINGS, 'NORMAL', ['p'], 'p')).toMatchObject({ type: 'action', action: 'pipe.send' });
    expect(feedKey(BINDINGS, 'NORMAL', ['f'], 'f')).toMatchObject({ type: 'action', action: 'fork.child' });
    expect(feedKey(BINDINGS, 'NORMAL', ['f'], 'm')).toMatchObject({ type: 'action', action: 'fork.mission' });
    expect(feedKey(BINDINGS, 'NORMAL', ['b'], 's')).toMatchObject({ type: 'action', action: 'broadcast.subtree' });
    expect(feedKey(BINDINGS, 'NORMAL', ['y'], 'd')).toMatchObject({ type: 'action', action: 'decision.recommended' });
    expect(feedKey(BINDINGS, 'NORMAL', ['z'], 'r')).toMatchObject({ type: 'action', action: 'zoom.in' });
    expect(feedKey(BINDINGS, 'NORMAL', ['z'], 'o')).toMatchObject({ type: 'action', action: 'fold.open' });
  });

  it('holds z as a which-key prefix that can still cycle the drawer', () => {
    const pending = feedKey(BINDINGS, 'NORMAL', [], 'z');
    expect(pending).toMatchObject({ type: 'pending', resolvable: true });
    if (pending.type === 'pending') {
      expect(pending.hints.map((hint) => hint.key)).toEqual(expect.arrayContaining(['r', 'm', 'o', 'a']));
    }
    expect(resolveAmbiguous(BINDINGS, 'NORMAL', ['z'])?.action).toBe('drawer.cycle');
    expect(feedKey(BINDINGS, 'NORMAL', ['g'], 't')).toMatchObject({ type: 'action', action: 'drawer.cycle' });
  });

  it('does not treat a normal-mode letter as a compose binding', () => {
    expect(feedKey(BINDINGS, 'COMPOSE', [], 'j').type).toBe('unbound');
    expect(feedKey(BINDINGS, 'SELECT', [], 'c')).toMatchObject({ type: 'action', action: 'select.critique' });
  });
});

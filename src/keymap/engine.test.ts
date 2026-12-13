import { describe, expect, it } from 'vitest';
import { ACTION_IDS } from '../actions';
import { normalizeKey } from '../keyboard';
import { BINDINGS } from './bindings';
import { feedKey, resolveAmbiguous } from './engine';

describe('chord parser', () => {
  it('binds every action', () => {
    const bound = new Set(BINDINGS.map((binding) => binding.action));
    const missing = ACTION_IDS.filter((id) => !bound.has(id));
    expect(missing).toEqual([]);
  });

  it('fires a single-key motion immediately', () => {
    expect(feedKey(BINDINGS, 'NORMAL', [], 'j')).toMatchObject({
      type: 'action',
      action: 'motion.down',
    });
  });

  it('holds yy and ya as a which-key prefix', () => {
    const pending = feedKey(BINDINGS, 'NORMAL', [], 'y');
    expect(pending.type).toBe('pending');
    if (pending.type !== 'pending') return;
    expect(pending.resolvable).toBe(false);
    expect(pending.hints.map((hint) => hint.key).sort()).toEqual(['a', 'y']);
    expect(feedKey(BINDINGS, 'NORMAL', ['y'], 'y')).toMatchObject({
      type: 'action',
      action: 'approve.focused',
    });
    expect(feedKey(BINDINGS, 'NORMAL', ['y'], 'a')).toMatchObject({
      type: 'action',
      action: 'approve.allLow',
    });
  });

  it('resolves gg, snippets, pipe, fork, and broadcast', () => {
    expect(feedKey(BINDINGS, 'NORMAL', ['g'], 'g')).toMatchObject({
      type: 'action',
      action: 'motion.top',
    });
    expect(feedKey(BINDINGS, 'NORMAL', [], 'g').type).toBe('pending');
    expect(feedKey(BINDINGS, 'NORMAL', ['s'], 't')).toMatchObject({
      type: 'action',
      action: 'snippet.test',
    });
    expect(feedKey(BINDINGS, 'NORMAL', ['p'], 'p')).toMatchObject({
      type: 'action',
      action: 'pipe.send',
    });
    expect(feedKey(BINDINGS, 'NORMAL', ['p'], 'i')).toMatchObject({
      type: 'action',
      action: 'pipe.insert',
    });
    expect(feedKey(BINDINGS, 'NORMAL', ['f'], 'f')).toMatchObject({
      type: 'action',
      action: 'fork.focused',
    });
    expect(feedKey(BINDINGS, 'NORMAL', ['b'], 'a')).toMatchObject({
      type: 'action',
      action: 'broadcast.all',
    });
    expect(feedKey(BINDINGS, 'NORMAL', [']'], 'n')).toMatchObject({
      type: 'action',
      action: 'agent.nextWaiting',
    });
  });

  it('treats d as an ambiguous toggle that dd collapses', () => {
    const pending = feedKey(BINDINGS, 'NORMAL', [], 'd');
    expect(pending).toMatchObject({ type: 'pending', resolvable: true, resolvableLabel: 'toggle diff' });
    expect(feedKey(BINDINGS, 'NORMAL', ['d'], 'd')).toMatchObject({
      type: 'action',
      action: 'diff.dismiss',
    });
    expect(resolveAmbiguous(BINDINGS, 'NORMAL', ['d'])?.action).toBe('diff.toggle');
    expect(resolveAmbiguous(BINDINGS, 'NORMAL', ['y'])).toBeNull();
  });

  it('rejects an unknown continuation and leaves modes isolated', () => {
    expect(feedKey(BINDINGS, 'NORMAL', ['y'], 'z')).toMatchObject({
      type: 'unbound',
      message: 'no chord yz',
    });
    expect(feedKey(BINDINGS, 'COMPOSE', [], 'j')).toMatchObject({ type: 'unbound' });
    expect(feedKey(BINDINGS, 'SELECT', [], 'y')).toMatchObject({
      type: 'action',
      action: 'select.approve',
    });
  });

  it('maps digits to agent slots and special keys', () => {
    expect(feedKey(BINDINGS, 'NORMAL', [], '3')).toMatchObject({
      type: 'action',
      action: 'agent.goto',
      args: { slot: 3 },
    });
    expect(feedKey(BINDINGS, 'NORMAL', [], '<Space>')).toMatchObject({
      type: 'action',
      action: 'agent.nextWaiting',
    });
    expect(feedKey(BINDINGS, 'NORMAL', [], '<Tab>')).toMatchObject({
      type: 'action',
      action: 'agent.nextWaiting',
    });
  });
});

describe('normalizeKey', () => {
  const base = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };

  it('keeps shifted characters and maps chords', () => {
    expect(normalizeKey({ ...base, key: 'y' })).toBe('y');
    expect(normalizeKey({ ...base, key: 'Y' })).toBe('Y');
    expect(normalizeKey({ ...base, key: 'Tab', shiftKey: true })).toBe('<S-Tab>');
    expect(normalizeKey({ ...base, key: 'Enter', shiftKey: true })).toBe('<S-CR>');
    expect(normalizeKey({ ...base, key: 'h', ctrlKey: true })).toBe('<C-h>');
    expect(normalizeKey({ ...base, key: 'r', ctrlKey: true, metaKey: false })).toBeNull();
    expect(normalizeKey({ ...base, key: 'k', metaKey: true })).toBeNull();
  });
});

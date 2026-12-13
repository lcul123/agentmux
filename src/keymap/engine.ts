import type { ActionArgs, ActionId } from '../actions';
import { displayKey, formatShowcmd } from '../keyboard';
import type { Binding, Mode, WhichHint } from '../types';

export interface FeedAction {
  type: 'action';
  action: ActionId;
  args?: ActionArgs;
  showcmd: string;
}

export interface FeedPending {
  type: 'pending';
  pending: string[];
  hints: WhichHint[];
  showcmd: string;
  resolvable: boolean;
  resolvableLabel: string | null;
}

export interface FeedUnbound {
  type: 'unbound';
  message: string;
}

export type FeedResult = FeedAction | FeedPending | FeedUnbound;

function same(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, i) => key === b[i]);
}

function startsWith(keys: readonly string[], prefix: readonly string[]): boolean {
  return prefix.every((key, i) => keys[i] === key);
}

function activeBindings(bindings: readonly Binding[], mode: Mode): Binding[] {
  return bindings.filter((binding) => binding.modes.includes(mode));
}

function hintsFor(bindings: readonly Binding[], seq: readonly string[]): WhichHint[] {
  const hints = new Map<string, string>();
  for (const binding of bindings) {
    if (binding.keys.length === seq.length + 1 && startsWith(binding.keys, seq)) {
      const key = binding.keys[seq.length];
      if (key && !hints.has(key)) hints.set(key, binding.label);
    }
  }
  return [...hints.entries()].map(([key, label]) => ({ key: displayKey(key), label }));
}

export function feedKey(
  bindings: readonly Binding[],
  mode: Mode,
  pending: readonly string[],
  key: string,
): FeedResult {
  const pool = activeBindings(bindings, mode);
  const seq = [...pending, key];
  const exact = pool.filter((binding) => same(binding.keys, seq));
  const longer = pool.filter(
    (binding) => binding.keys.length > seq.length && startsWith(binding.keys, seq),
  );

  if (exact.length > 0 && longer.length === 0) {
    const hit = exact[0];
    if (!hit) return { type: 'unbound', message: '' };
    return {
      type: 'action',
      action: hit.action,
      args: hit.args,
      showcmd: formatShowcmd(seq),
    };
  }

  if (longer.length > 0) {
    return {
      type: 'pending',
      pending: seq,
      hints: hintsFor(pool, seq),
      showcmd: formatShowcmd(seq),
      resolvable: exact.length > 0,
      resolvableLabel: exact[0]?.label ?? null,
    };
  }

  if (pending.length > 0) {
    return { type: 'unbound', message: `no chord ${formatShowcmd(seq)}` };
  }
  return { type: 'unbound', message: '' };
}

export function resolveAmbiguous(
  bindings: readonly Binding[],
  mode: Mode,
  pending: readonly string[],
): { action: ActionId; args?: ActionArgs } | null {
  const exact = activeBindings(bindings, mode).filter((binding) => same(binding.keys, pending));
  const hit = exact[0];
  if (!hit) return null;
  return { action: hit.action, args: hit.args };
}

import type { Turn, TurnDraft } from '../types';

export function T(
  partial: Partial<TurnDraft> & Pick<TurnDraft, 'level' | 'kind' | 'title' | 'body'>,
): TurnDraft {
  return { from: 'agent', ...partial };
}

export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, Math.max(0, max - 1))}…`;
}

export function tokenLine(text: string): string {
  const agents = text.match(/@[\w.-]+/g) ?? [];
  const missions = text.match(/#[\w.-]+/g) ?? [];
  const constraints = text.match(/\^[\w.-]+/g) ?? [];
  const bits: string[] = [];
  if (agents.length) bits.push(`Aligning with ${agents.join(' ')}.`);
  if (missions.length) bits.push(`Holding mission ${missions.join(' ')} in scope.`);
  if (constraints.length) bits.push(`Treating ${constraints.join(' ')} as a live guardrail.`);
  return bits.length ? bits.join(' ') : 'No @agent, #mission, or ^constraint tokens in that message.';
}

export function quoteTurn(agentName: string, turn: Turn): { title: string; body: string } {
  const lines = [`> ${agentName} · ${turn.kind} · ${turn.title}`, ...turn.body.split('\n').slice(0, 8).map((line) => `> ${line}`)];
  if (turn.decision) {
    lines.push(`> ${turn.decision.prompt}`);
    for (const option of turn.decision.options) {
      lines.push(`> ${option.key}. ${option.title} — ${option.detail}`);
    }
  }
  return { title: turn.title, body: lines.join('\n') };
}

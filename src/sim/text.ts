import type { Agent, DiffHunk, Turn, TurnDraft } from '../types';

export function T(
  partial: Partial<TurnDraft> & Pick<TurnDraft, 'kind' | 'title' | 'body'>,
): TurnDraft {
  return { from: 'agent', ...partial };
}

export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, Math.max(0, max - 1))}…`;
}

export function tokenLine(text: string): string {
  const files = text.match(/@[\w./-]+/g) ?? [];
  const agents = text.match(/#[\w.-]+/g) ?? [];
  const cmds = text.match(/![a-z0-9-]+/gi) ?? [];
  const bits: string[] = [];
  if (files.length) bits.push(`Opening ${files.join(' ')}.`);
  if (agents.length) bits.push(`Coordinating with ${agents.join(' ')}.`);
  if (cmds.length) bits.push(`Running ${cmds.join(' ')}.`);
  return bits.length
    ? bits.join(' ')
    : 'No @file, #agent, or !cmd tokens in that message.';
}

export function formatDiff(diff: DiffHunk): string {
  const lines = [`${diff.file} ${diff.header}`];
  for (const line of diff.lines) {
    const mark = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
    lines.push(`${mark} ${line.text}`);
  }
  return lines.join('\n');
}

export function quoteTurn(agentName: string, turn: Turn): { title: string; body: string } {
  const lines = [`> ${agentName} · ${turn.kind} · ${turn.title}`];
  for (const line of turn.body.split('\n').slice(0, 8)) lines.push(`> ${line}`);
  if (turn.diff) {
    lines.push(`> ${turn.diff.file} ${turn.diff.header}`);
    for (const line of turn.diff.lines.slice(0, 12)) {
      const mark = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
      lines.push(`> ${mark} ${line.text}`);
    }
  }
  if (turn.approval) {
    lines.push(`> risk:${turn.approval.risk} · ${turn.approval.summary}`);
  }
  return { title: turn.title, body: lines.join('\n') };
}

export function registerBody(agent: Agent, turn: Turn): { label: string; body: string } {
  const label = turn.diff?.file ?? turn.title;
  const parts = [`${agent.name} · ${turn.kind} · ${turn.title}`, turn.body];
  if (turn.diff) parts.push(formatDiff(turn.diff));
  if (turn.approval) parts.push(`approval (${turn.approval.risk}): ${turn.approval.summary}`);
  if (turn.test) {
    parts.push(`${turn.test.name}: ${turn.test.passed} passed, ${turn.test.failed} failed`);
  }
  return { label, body: parts.join('\n') };
}

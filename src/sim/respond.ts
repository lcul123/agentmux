import type { AgentNode, DirectiveTag, TurnDraft } from '../types';
import { T, clip, tokenLine } from './text';

export interface Reply {
  phase?: AgentNode['phase'];
  intent: string;
  progress?: number;
  turns: TurnDraft[];
}

export function directiveReply(agent: AgentNode, tag: DirectiveTag, text: string): Reply {
  const said = clip(text, 200);
  const tokens = tokenLine(text);
  switch (tag) {
    case 'STEER':
      return {
        phase: agent.phase === 'DECISION' || agent.phase === 'BLOCKED' ? 'EXECUTING' : agent.phase,
        intent: `steered · ${clip(text, 52)}`,
        turns: [
          T({
            level: 1,
            kind: 'signal',
            title: 'course correction',
            body: [
              `Staying on “${agent.goal}”. I am not restarting the mission.`,
              `New direction, applied to the work already in flight: “${said}”.`,
              tokens,
              'Sub-agents already spawned will inherit this on their next checkpoint.',
            ].join('\n'),
          }),
        ],
      };
    case 'DIRECT':
      return {
        phase: 'EXECUTING',
        intent: `directed · ${clip(text, 52)}`,
        progress: Math.min(96, agent.progress + 4),
        turns: [
          T({
            level: 1,
            kind: 'signal',
            title: 'direction taken',
            body: [`“${agent.goal}”.`, `I will carry this as the current objective: “${said}”.`, tokens].join('\n'),
          }),
        ],
      };
    case 'REPLY':
      return {
        intent: agent.intent,
        turns: [
          T({
            level: 1,
            kind: 'signal',
            title: 'response',
            body: [`Noted against the open card on ${agent.name}.`, `“${said}”.`, tokens].join('\n'),
          }),
        ],
      };
    case 'DIRECTION':
      return {
        phase: 'EXECUTING',
        intent: `custom direction · ${clip(text, 48)}`,
        progress: Math.min(96, agent.progress + 6),
        turns: [
          T({
            level: 1,
            kind: 'signal',
            title: 'options set aside',
            body: [
              'The listed options are closed. Neither ships as written.',
              `Your direction is now the plan: “${said}”.`,
              tokens,
            ].join('\n'),
          }),
        ],
      };
    case 'CONSTRAINT':
      return {
        intent: `guardrail · ${clip(text, 48)}`,
        turns: [
          T({
            level: 1,
            kind: 'signal',
            title: 'guardrail live',
            body: [
              `Constraint is now binding on ${agent.name} and every sub-agent under it.`,
              `“${said}”.`,
              'I will refuse delegation that would break it, and surface a decision if a sub-agent cannot comply.',
            ].join('\n'),
          }),
        ],
      };
    case 'CRITIQUE':
      return {
        intent: `revisiting assumption · ${clip(text, 42)}`,
        turns: [
          T({
            level: 2,
            kind: 'plan',
            title: 'assumption challenged',
            body: [
              `Looking only at the quoted signal, not the whole mission.`,
              said ? `Your challenge: “${said}”.` : 'You sent the quote without an extra note. I will treat the text itself as the question.',
              tokens,
              'I will say which assumption it breaks before I change the plan.',
            ].join('\n'),
          }),
        ],
      };
    case 'PIPE':
      return {
        phase: 'EXECUTING',
        intent: 'folding in piped context',
        turns: [
          T({
            level: 1,
            kind: 'signal',
            title: 'context ingested',
            body: [
              `${agent.name} is treating the piped signal as a constraint on “${agent.goal}”.`,
              clip(text, 280),
              tokens,
            ].join('\n'),
          }),
        ],
      };
    case 'BROADCAST':
      return {
        intent: `ack · ${clip(text, 42)}`,
        turns: [
          T({
            level: 1,
            kind: 'signal',
            title: 'broadcast',
            body: `${agent.name} received the fleet directive: “${said}”. It applies without resetting work in flight.`,
          }),
        ],
      };
    default: {
      const _never: never = tag;
      return _never;
    }
  }
}

export function decisionReply(agent: AgentNode, title: string, custom: boolean): TurnDraft {
  return T({
    level: 1,
    kind: 'signal',
    title: custom ? 'direction locked' : 'decision locked',
    body: custom
      ? `${agent.name} will not take a listed option. The mission continues under your direction: “${title}”.`
      : `${agent.name} is committing to “${title}”. Sub-agents will re-plan around that choice. Verification stays on the mission goal: ${agent.goal}.`,
  });
}

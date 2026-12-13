import type { Agent, AgentStatus, DirectiveTag, FollowUp, SnippetId, Turn, TurnDraft } from '../types';
import { FIX_DIFF, SIMPLIFY_DIFF, TYPE_DIFF } from './diffs';
import { T, clip, tokenLine } from './text';

export const SNIPPET_TEXT: Record<SnippetId, string> = {
  test: 'Run the full test suite and fix any failures.',
  simplify: 'Simplify this diff and remove unnecessary abstractions.',
  explain: 'Explain your reasoning and list edge cases before editing.',
  commit: 'Stage, commit with a concise message, and prep PR summary.',
  plan: 'Pause implementation and propose a 3-step plan first.',
  verify: 'Verify this against the latest schema/types and report mismatches.',
};

export const SNIPPET_ACTION: Record<SnippetId, string> = {
  test: 'snippet.test',
  simplify: 'snippet.simplify',
  explain: 'snippet.explain',
  commit: 'snippet.commit',
  plan: 'snippet.plan',
  verify: 'snippet.verify',
};

export function snippetIdFromAction(action: string): SnippetId | null {
  const found = (Object.entries(SNIPPET_ACTION) as [SnippetId, string][]).find(
    ([, value]) => value === action,
  );
  return found ? found[0] : null;
}

export interface Reply {
  status: AgentStatus;
  activity: string;
  pendingQuestion: string | null;
  turns: TurnDraft[];
  followUps: FollowUp[];
}

function base(status: AgentStatus, activity: string, turns: TurnDraft[], followUps: FollowUp[] = []): Reply {
  return {
    status,
    activity,
    pendingQuestion: null,
    turns,
    followUps,
  };
}

export function directiveReply(agent: Agent, tag: DirectiveTag, text: string): Reply {
  const tokens = tokenLine(text);
  const said = clip(text, 180);
  switch (tag) {
    case 'STEER':
      return base(
        'RUNNING',
        `pivoting · ${clip(text, 48)}`,
        [
          T({
            kind: 'reply',
            title: 'steering',
            body: [
              `Pivoting mid-flight on “${agent.task}”.`,
              `Dropping the current approach. New direction: “${said}”.`,
              tokens,
              'I will report a smaller diff before expanding scope again.',
            ].join('\n'),
          }),
        ],
        [
          {
            delayMs: 4200,
            activity: 'rewriting under the new constraint',
            turn: T({
              kind: 'status',
              title: 're-scoped',
              body: `Still on ${agent.name}. The previous plan is shelved. Working the steered path.`,
            }),
          },
        ],
      );
    case 'REJECT':
      return base(
        'RUNNING',
        'revising after rejection',
        [
          T({
            kind: 'reply',
            title: 'rejection',
            body: [
              'Rejection noted. I will not land that proposal as written.',
              `Reason: “${said}”.`,
              `Revising “${agent.task}” with a narrower change.`,
              tokens,
            ].join('\n'),
          }),
        ],
        [
          {
            delayMs: 5200,
            status: 'APPROVAL',
            activity: 'awaiting approval · narrower revision',
            turn: T({
              kind: 'approval',
              title: 'narrower revision',
              body: 'Dropped the risky part. This revision only touches the local helper.',
              diff: FIX_DIFF,
              approval: { risk: 'low', summary: 'narrow the change to the local helper' },
            }),
          },
        ],
      );
    case 'QUOTE':
      return base('RUNNING', 'answering a quoted turn', [
        T({
          kind: 'reply',
          title: 'on the quote',
          body: [
            `Reading the quoted ${agent.name} turn, not the whole task.`,
            said
              ? `Your note: “${said}”.`
              : 'You sent the quote without an extra note. I will treat those lines as the critique.',
            tokens,
            'I will answer against those exact lines.',
          ].join('\n'),
        }),
      ]);
    case 'PIPE':
      return base(
        'RUNNING',
        'ingesting piped context',
        [
          T({
            kind: 'reply',
            title: 'piped context',
            body: [
              `Ingesting piped context into ${agent.name}.`,
              clip(text, 280),
              `Using it as a constraint on “${agent.task}”.`,
              tokens,
            ].join('\n'),
          }),
        ],
        [
          {
            delayMs: 3800,
            activity: 'applying piped constraints',
            turn: T({
              kind: 'status',
              title: 'context folded in',
              body: 'The piped hunk is now part of my working notes. I will not contradict it.',
            }),
          },
        ],
      );
    case 'BROADCAST':
      return broadcastReply(agent, text);
    case 'SNIPPET':
      return snippetReply(agent, 'test');
    case 'PROMPT':
    case 'REPLY': {
      const decision = agent.pendingQuestion
        ? `Decision recorded for: ${agent.pendingQuestion}`
        : `On “${agent.task}”.`;
      return base(
        'RUNNING',
        `working · ${clip(text, 48)}`,
        [
          T({
            kind: 'reply',
            title: tag === 'REPLY' ? 'reply' : 'prompt',
            body: [decision, `I will implement: “${said}”.`, tokens, 'Moving from waiting into the edit.'].join(
              '\n',
            ),
          }),
        ],
        [
          {
            delayMs: 4600,
            activity: 'editing from your directive',
            turn: T({
              kind: 'status',
              title: 'in progress',
              body: `Applying “${clip(text, 80)}” inside ${agent.name}.`,
            }),
          },
        ],
      );
    }
    default: {
      const _never: never = tag;
      return _never;
    }
  }
}

export function broadcastReply(agent: Agent, text: string): Reply {
  const freeze = /freeze/i.test(text);
  if (freeze) {
    return {
      status: 'IDLE',
      activity: 'frozen by broadcast',
      pendingQuestion: agent.pendingQuestion,
      turns: [
        T({
          kind: 'reply',
          title: 'broadcast',
          body: `Broadcast received. Freezing “${agent.task}”. I will not start new edits until you steer me.`,
        }),
      ],
      followUps: [],
    };
  }
  return {
    status: agent.status,
    activity: `ack · ${clip(text, 42)}`,
    pendingQuestion: agent.pendingQuestion,
    turns: [
      T({
        kind: 'reply',
        title: 'broadcast',
        body: `Broadcast received by ${agent.name}: “${clip(text, 160)}”. Folding it into “${agent.task}” without dropping open approvals.`,
      }),
    ],
    followUps: [],
  };
}

export function snippetReply(agent: Agent, id: SnippetId): Reply {
  switch (id) {
    case 'test':
      return base(
        'APPROVAL',
        'awaiting approval · test fix',
        [
          T({
            kind: 'test',
            title: 'suite',
            body: [
              'Running the full test suite.',
              'vitest  48 passed, 2 failed',
              'FAIL  session.refresh.spec.ts',
              '  ● rotates on expiry only',
              '    expected rotation when the ttl elapses, received a new token on every request.',
              'I patched the helper to rotate on expiry and I am holding the fix for approval.',
            ].join('\n'),
            test: {
              name: 'session.refresh.spec.ts',
              passed: 48,
              failed: 2,
              detail: 'rotation fired on every request',
            },
          }),
          T({
            kind: 'approval',
            title: 'fix failing refresh spec',
            body: 'The suite failed on expiry-only rotation. This hunk restores that invariant.',
            diff: FIX_DIFF,
            approval: { risk: 'low', summary: 'rotate refresh tokens only when they expire' },
          }),
        ],
      );
    case 'simplify':
      return base('APPROVAL', 'awaiting approval · simplified diff', [
        T({
          kind: 'reply',
          title: 'simplified',
          body: 'Removed the SessionStore wrapper. It did not earn its keep. Behavior is unchanged and the diff is shorter.',
        }),
        T({
          kind: 'approval',
          title: 'inline the session wrapper',
          body: 'Simplified diff, ready to apply.',
          diff: SIMPLIFY_DIFF,
          approval: { risk: 'low', summary: 'inline SessionStore and keep behavior' },
        }),
      ]);
    case 'explain':
      return {
        status: 'NEEDS_INPUT',
        activity: 'waiting · confirm edge cases',
        pendingQuestion: 'Which edge cases are in scope before I edit?',
        turns: [
          T({
            kind: 'question',
            title: 'reasoning before edits',
            body: [
              'Reasoning, before any edits:',
              '1. Token persistence and HTTP retry are mixed in the same helper.',
              '2. Edge cases: clock skew, concurrent refresh, revoked sessions, offline replay.',
              '3. I will not edit until you confirm which of those are in scope.',
              'Which edge cases should I handle?',
            ].join('\n'),
          }),
        ],
        followUps: [],
      };
    case 'commit':
      return base('DONE', 'committed · ready for review', [
        T({
          kind: 'reply',
          title: 'commit',
          body: [
            'Staged the focused hunks.',
            'Commit: fix: rotate refresh tokens only when they expire',
            'PR summary: limits rotation to expiry, keeps the failing spec, and leaves legacy_session in place.',
            `${agent.name} is done until you send another directive.`,
          ].join('\n'),
        }),
      ]);
    case 'plan':
      return {
        status: 'NEEDS_INPUT',
        activity: 'waiting · 3-step plan',
        pendingQuestion: 'Start the 3-step plan at the failing test?',
        turns: [
          T({
            kind: 'question',
            title: '3-step plan',
            body: [
              'Pausing implementation. Three-step plan:',
              '1. Pin the invariant in a failing test.',
              '2. Change the smallest helper that breaks it.',
              '3. Re-run the focused file, and only then touch callers.',
              'Confirm and I will start at step 1.',
            ].join('\n'),
          }),
        ],
        followUps: [],
      };
    case 'verify':
      return base('APPROVAL', 'awaiting approval · type mismatch', [
        T({
          kind: 'reply',
          title: 'schema check',
          body: [
            'Checked schema.sql against types.ts.',
            'Mismatch: sessions.refresh_expires_at is timestamptz in the schema and number (epoch ms) on Session.',
            'I will not guess the conversion.',
          ].join('\n'),
        }),
        T({
          kind: 'approval',
          title: 'align Session.refreshExpiresAt',
          body: 'Proposed type alignment. No migration in this step.',
          diff: TYPE_DIFF,
          approval: { risk: 'low', summary: 'store refreshExpiresAt as an ISO timestamp' },
        }),
      ]);
    default: {
      const _never: never = id;
      return _never;
    }
  }
}

export function approvalReply(agent: Agent, turn: Turn): Reply {
  const file = turn.diff?.file ?? 'the working tree';
  const high = turn.approval?.risk === 'high';
  const summary = turn.approval?.summary ?? turn.title;
  return base(
    'RUNNING',
    high ? `applying high-risk · ${file}` : `applying · ${file}`,
    [
      T({
        kind: 'reply',
        title: 'approved',
        body: high
          ? `${agent.name} is applying the high-risk change in ${file}. I will snapshot the previous state first.\n${summary}`
          : `${agent.name} is applying the approved change in ${file}.\n${summary}\nNext I will run the narrow check around this hunk.`,
      }),
    ],
    [
      {
        delayMs: 5000,
        activity: 'narrow check on the approved hunk',
        turn: T({
          kind: 'status',
          title: 'narrow check',
          body: `Typecheck is clean and the focused spec around ${file} passed.`,
        }),
      },
      {
        delayMs: 5500,
        status: 'DONE',
        activity: 'hunk landed',
        turn: T({
          kind: 'status',
          title: 'landed',
          body: 'The approved change is in the working tree. Send another directive when you want a follow-up.',
        }),
      },
    ],
  );
}

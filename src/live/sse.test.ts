import { describe, expect, it } from 'vitest';
import { decodeFrame, parseSseChunk, resumeId } from './sse';
import { applyStreamEvents, emptyOutput, resultFromRun, summarizeTool } from './transcript';
import { planStreams, streamRecovery } from './streamLife';

describe('sse', () => {
  it('parses a stream split across chunks, including a heartbeat', () => {
    const sample = [
      'event: status',
      'data: {"agentId":"bc-tic","status":"RUNNING"}',
      '',
      'id: 1-0',
      'event: assistant',
      'data: {"text":"I\'ll build "}',
      '',
      'id: 2-0',
      'event: assistant',
      'data: {"text":"tic-tac-toe."}',
      '',
      'id: 3-0',
      'event: tool_call',
      'data: {"callId":"call-1","name":"run_terminal_cmd","status":"completed","args":{"command":"npm test"},"result":{"exit":0}}',
      '',
      'event: heartbeat',
      'data: {}',
      '',
      'id: 5-0',
      'event: done',
      'data: {}',
      '',
    ].join('\n') + '\n';
    const cut = sample.indexOf('tic-tac');
    const first = parseSseChunk('', sample.slice(0, cut));
    const second = parseSseChunk(first.rest, sample.slice(cut));
    const frames = [...first.frames, ...second.frames];
    expect(second.rest).toBe('');
    expect(frames.map((frame) => frame.event)).toEqual(['status', 'assistant', 'assistant', 'tool_call', 'heartbeat', 'done']);
    const events = frames.map(decodeFrame);
    let id: string | undefined;
    for (const event of events) id = resumeId(id, event);
    expect(id).toBe('5-0');
    const output = applyStreamEvents(emptyOutput('bc-tic'), events, 'run-tic');
    expect(output.runs[0]?.blocks.find((block) => block.kind === 'assistant')?.text).toBe("I'll build tic-tac-toe.");
    expect(output.runs[0]?.blocks.find((block) => block.kind === 'tool')?.text).toBe('run terminal cmd npm test');
    expect(output.runs[0]?.blocks.some((block) => block.text === 'heartbeat')).toBe(false);
  });
});

describe('tools and results', () => {
  it('summarizes a tool call and reads a Get-a-run payload', () => {
    expect(summarizeTool('read_file', { path: 'src/App.tsx' })).toBe('read file src/App.tsx');
    const card = resultFromRun({
      id: 'run-tic',
      status: 'FINISHED',
      durationMs: 12357,
      result: 'Built a browser tic-tac-toe game.',
      git: { branches: [{ repoUrl: 'github.com/lcul123/tic-tac-toe', branch: 'cursor/tic-tac-toe-ae43', prUrl: 'https://github.com/lcul123/tic-tac-toe/pull/1' }] },
    });
    expect(card).toMatchObject({
      text: 'Built a browser tic-tac-toe game.',
      durationMs: 12357,
      branches: [{ branch: 'cursor/tic-tac-toe-ae43', prUrl: 'https://github.com/lcul123/tic-tac-toe/pull/1' }],
    });
  });
});

describe('stream lifecycle', () => {
  it('aborts every stream except the focused agent and classifies retention errors', () => {
    expect(planStreams('bc-tic', ['bc-old', 'bc-other'])).toEqual({ abort: ['bc-old', 'bc-other'], open: 'bc-tic' });
    expect(planStreams(null, ['bc-old'])).toEqual({ abort: ['bc-old'], open: null });
    expect(streamRecovery(410, 'stream_expired', true)).toBe('expire');
    expect(streamRecovery(400, 'invalid_last_event_id', true)).toBe('retry-fresh');
    expect(streamRecovery(200, undefined, true)).toBe('ok');
  });
});

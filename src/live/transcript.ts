import type { AgentNode, ArtifactItem, GitBranchRef, LiveOutput, OutputBlock, OutputRun, ResultCard, ToolView, Turn, Zoom } from '../types';
import type { CursorRun } from './types';
import type { StreamEvent } from './sse';

export type { ArtifactItem, GitBranchRef, LiveOutput, OutputBlock, OutputRun, ResultCard, ToolView };

const ARG_KEYS = ['command', 'cmd', 'path', 'file', 'file_path', 'target_file', 'target', 'query', 'pattern'];

export function summarizeTool(name: string, args?: unknown): string {
  const label = name.replace(/_/g, ' ');
  if (!args || typeof args !== 'object' || Array.isArray(args)) return label;
  const record = args as Record<string, unknown>;
  const detail = ARG_KEYS.map((key) => record[key]).find((value) => typeof value === 'string');
  if (typeof detail === 'string' && detail.trim()) return `${label} ${detail.trim()}`.slice(0, 140);
  return label;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
}

export function branchHref(repoUrl: string, branch?: string): string {
  const base = (repoUrl.startsWith('http://') || repoUrl.startsWith('https://') ? repoUrl : `https://${repoUrl}`).replace(/\.git$/, '').replace(/\/$/, '');
  if (!branch) return base;
  const encoded = branch.split('/').map((part) => encodeURIComponent(part)).join('/');
  return `${base}/tree/${encoded}`;
}

export function checkoutCommand(branch: string): string {
  const quoted = `'${branch.replace(/'/g, `'\\''`)}'`;
  return `git fetch && git checkout ${quoted}`;
}

export function branchesFrom(git: { branches?: { repoUrl?: string; branch?: string; prUrl?: string }[] } | undefined): GitBranchRef[] {
  const out: GitBranchRef[] = [];
  for (const branch of git?.branches ?? []) {
    if (!branch.repoUrl) continue;
    out.push({ repoUrl: branch.repoUrl, branch: branch.branch, prUrl: branch.prUrl });
  }
  return out;
}

export function resultFromRun(run: CursorRun): ResultCard | undefined {
  if (!run.result && !run.durationMs && !run.git?.branches?.length) return undefined;
  return {
    runId: run.id,
    status: run.status ?? 'FINISHED',
    text: run.result ?? '',
    durationMs: run.durationMs,
    branches: branchesFrom(run.git),
  };
}

export function emptyOutput(agentId: string): LiveOutput {
  return { agentId, runs: [], artifacts: [], expired: false };
}

export function firstLine(text: string): string {
  const line = text.split('\n').map((item) => item.trim()).find(Boolean) ?? '';
  return line.slice(0, 96);
}

function runById(output: LiveOutput, runId: string, status = 'RUNNING'): OutputRun {
  const found = output.runs.find((run) => run.id === runId);
  if (found) return found;
  const created: OutputRun = { id: runId, status, blocks: [] };
  output.runs = [created, ...output.runs.filter((run) => run.id !== runId)];
  return created;
}

function pushBlock(run: OutputRun, block: OutputBlock): void {
  run.blocks = [...run.blocks, block];
}

/** Fold stream events into the pane. Assistant deltas concatenate. Tool calls update in place. Heartbeats are ignored. */
export function applyStreamEvent(output: LiveOutput, event: StreamEvent, fallbackRunId?: string): LiveOutput {
  const next: LiveOutput = { ...output, runs: output.runs.map((run) => ({ ...run, blocks: run.blocks.slice() })) };
  if (event.type !== 'heartbeat' && event.id) next.lastEventId = event.id;
  if (event.type === 'heartbeat' || event.type === 'ignore' || event.type === 'done') return next;
  let runId = ('runId' in event && event.runId) || fallbackRunId || next.runs[0]?.id || 'live';
  if (event.type === 'status' && (event.status === 'RUNNING' || event.status === 'CREATING') && !event.runId) {
    const current = next.runs.find((run) => run.id === runId) ?? next.runs[0];
    if (current && ['FINISHED', 'ERROR', 'CANCELLED', 'EXPIRED'].includes(current.status)) runId = `live-${event.id || `${current.id}-next`}`;
  }
  const run = runById(next, runId);
  if (event.type === 'assistant') {
    const last = run.blocks[run.blocks.length - 1];
    if (last?.kind === 'assistant') run.blocks = [...run.blocks.slice(0, -1), { ...last, text: last.text + event.text }];
    else if (event.text) pushBlock(run, { id: `a-${run.id}-${run.blocks.length}`, runId: run.id, kind: 'assistant', text: event.text });
    return next;
  }
  if (event.type === 'thinking') {
    const last = run.blocks[run.blocks.length - 1];
    if (last?.kind === 'thinking') run.blocks = [...run.blocks.slice(0, -1), { ...last, text: last.text + event.text }];
    else if (event.text) pushBlock(run, { id: `t-${run.id}-${run.blocks.length}`, runId: run.id, kind: 'thinking', text: event.text });
    return next;
  }
  if (event.type === 'tool_call') {
    const summary = summarizeTool(event.name, event.args);
    const tool: ToolView = { callId: event.callId, name: event.name, status: event.status, summary, args: event.args, result: event.result, truncated: event.truncated };
    const index = run.blocks.findIndex((block) => block.kind === 'tool' && block.tool?.callId === event.callId);
    if (index >= 0) {
      const existing = run.blocks[index]!;
      const merged: ToolView = { ...existing.tool!, ...tool, args: event.args ?? existing.tool?.args, result: event.result ?? existing.tool?.result };
      run.blocks = run.blocks.map((block, item) => (item === index ? { ...block, text: summary, tool: merged } : block));
    } else pushBlock(run, { id: `tool-${event.callId}`, runId: run.id, kind: 'tool', text: summary, tool });
    return next;
  }
  if (event.type === 'status') {
    run.status = event.status;
    const last = [...run.blocks].reverse().find((block) => block.kind === 'status');
    if (last?.text !== event.status) pushBlock(run, { id: `s-${run.id}-${run.blocks.length}`, runId: run.id, kind: 'status', text: event.status });
    return next;
  }
  if (event.type === 'result') {
    run.status = event.status;
    run.durationMs = event.durationMs ?? run.durationMs;
    run.result = {
      runId: event.runId || run.id,
      status: event.status,
      text: event.text ?? run.result?.text ?? '',
      durationMs: event.durationMs ?? run.result?.durationMs,
      branches: branchesFrom(event.git).length ? branchesFrom(event.git) : (run.result?.branches ?? []),
    };
    return next;
  }
  if (event.type === 'error') {
    pushBlock(run, { id: `e-${run.id}-${run.blocks.length}`, runId: run.id, kind: 'status', text: event.message || event.code || 'stream error' });
  }
  return next;
}

export function applyStreamEvents(output: LiveOutput, events: StreamEvent[], fallbackRunId?: string): LiveOutput {
  return events.reduce((current, event) => applyStreamEvent(current, event, fallbackRunId), output);
}

/** Seed runs from Get-a-run payloads. Cached blocks from a reload win over an empty seed. */
export function loadRuns(agentId: string, runs: CursorRun[], artifacts: ArtifactItem[], cached?: LiveOutput | null): LiveOutput {
  const base = cached && cached.agentId === agentId ? cached : emptyOutput(agentId);
  const seeded: OutputRun[] = runs.map((run) => {
    const previous = base.runs.find((item) => item.id === run.id);
    const result = resultFromRun(run) ?? previous?.result;
    return {
      id: run.id,
      status: run.status ?? previous?.status ?? 'UNKNOWN',
      createdAt: run.createdAt ?? previous?.createdAt,
      durationMs: run.durationMs ?? previous?.durationMs,
      blocks: previous?.blocks ?? [],
      result,
    };
  });
  const known = new Set(seeded.map((run) => run.id));
  const extras = base.runs.filter((run) => !known.has(run.id));
  return {
    agentId,
    runs: [...seeded, ...extras],
    artifacts: artifacts.length ? artifacts : base.artifacts,
    lastEventId: base.lastEventId,
    expired: base.expired,
    announcedRunId: base.announcedRunId,
  };
}

export function flattenOutput(output: LiveOutput, zoom: Zoom): OutputBlock[] {
  const newest = output.runs[0]?.id;
  const blocks: OutputBlock[] = [];
  for (const run of [...output.runs].reverse()) {
    for (const block of run.blocks) {
      if (block.kind === 'thinking' && zoom < 3) continue;
      blocks.push(block);
    }
    if (run.result) {
      blocks.push({
        id: `result-${run.id}`,
        runId: run.id,
        kind: 'result',
        text: run.result.text,
        result: run.result,
      });
    }
    if (run.id === newest) {
      for (const artifact of output.artifacts) {
        blocks.push({
          id: `art-${artifact.path}`,
          runId: run.id,
          kind: 'artifact',
          text: artifact.path,
          artifactPath: artifact.path,
        });
      }
    }
  }
  return blocks;
}

export function blocksFromTurns(turns: Turn[], agent: AgentNode | undefined): OutputBlock[] {
  const runId = agent?.id ?? 'sim';
  const blocks: OutputBlock[] = turns.map((turn) => {
    if (turn.decision) {
      return { id: turn.id, runId, kind: 'decision' as const, text: turn.body, turnId: turn.id };
    }
    if (turn.kind === 'trace' && /(?:^|\n)tool\s+\S/i.test(turn.body)) {
      const line = turn.body.split('\n').find((item) => /^\s*tool\s+/i.test(item))?.trim() ?? turn.title;
      return {
        id: turn.id,
        runId,
        kind: 'tool' as const,
        text: line,
        turnId: turn.id,
        tool: { callId: turn.id, name: 'tool', status: 'completed' as const, summary: line, result: turn.body },
      };
    }
    return { id: turn.id, runId, kind: 'assistant' as const, text: `${turn.title}\n${turn.body}`, turnId: turn.id };
  });
  if (agent?.phase === 'COMPLETE') {
    const summary = [...turns].reverse().find((turn) => turn.level === 1)?.body ?? agent.goal;
    const branches: GitBranchRef[] = agent.repoUrl ? [{ repoUrl: agent.repoUrl.replace(/^https?:\/\//, ''), branch: agent.branch, prUrl: agent.prUrl }] : [];
    blocks.push({
      id: `result-${agent.id}`,
      runId,
      kind: 'result',
      text: summary,
      result: { runId, status: 'FINISHED', text: summary, branches },
    });
  }
  return blocks;
}

export function isImagePath(path: string): boolean {
  return /\.(png|jpe?g|gif|webp|svg)$/i.test(path);
}

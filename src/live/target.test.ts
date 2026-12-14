import { describe, expect, it } from 'vitest';
import type { KnownRepo, LaunchTarget } from '../types';
import { accessWarning, mapLiveError, parseLaunchLine, parseRepositoryList, refreshGate, resolveLaunch, resolveRepoToken } from './target';

const haul: KnownRepo = { owner: 'lcul123', name: 'haul-tix', repository: 'https://github.com/lcul123/haul-tix', granted: true };
const mux: KnownRepo = { owner: 'lcul123', name: 'agentmux', repository: 'https://github.com/lcul123/agentmux', granted: false };
const other: KnownRepo = { owner: 'elsewhere', name: 'haul-tix', repository: 'https://github.com/elsewhere/haul-tix', granted: true };

function launch(line: string, extra: Partial<Parameters<typeof resolveLaunch>[0]> = {}) {
  const known = extra.known ?? [haul, mux];
  const parsed = parseLaunchLine(line, known);
  return resolveLaunch({
    token: parsed.token,
    explicitNone: parsed.explicitNone,
    here: parsed.here,
    autoPr: parsed.autoPr,
    known,
    ...extra,
  });
}

describe('launch targets', () => {
  it('uses an inline repo, branch, pr, and flags before the focused agent', () => {
    const focused = { repoUrl: 'https://github.com/lcul123/agentmux', branch: 'main' };
    const inline = launch('haul-tix@feature/login +here +pr add rate limiting', { focused });
    expect(inline).toEqual({
      target: {
        repoUrl: 'https://github.com/lcul123/haul-tix',
        branch: 'feature/login',
        prUrl: undefined,
        workOnCurrentBranch: true,
        autoCreatePR: true,
        source: 'inline',
      } satisfies LaunchTarget,
    });
    const pr = launch('haul-tix#482 review the checkout', { focused });
    expect(pr).toMatchObject({ target: { prUrl: 'https://github.com/lcul123/haul-tix/pull/482', branch: undefined, source: 'inline' } });
  });

  it('falls through pinned, focused, last used, the default repo, then no repo', () => {
    const known = [haul, { ...mux, granted: true }];
    const pinned: LaunchTarget = { repoUrl: 'https://github.com/lcul123/agentmux', branch: 'main', source: 'pinned' };
    expect(launch('add a scoreboard', { known, pinned, focused: { repoUrl: haul.repository, branch: 'dev' } })).toMatchObject({
      target: { repoUrl: mux.repository, source: 'pinned' },
    });
    expect(launch('add a scoreboard', { focused: { repoUrl: haul.repository, branch: 'dev' }, last: pinned, fallbackRepo: 'https://github.com/lcul123/other' })).toMatchObject({
      target: { repoUrl: haul.repository, branch: 'dev', source: 'focused' },
    });
    expect(launch('add a scoreboard', { last: { repoUrl: haul.repository, branch: 'main', source: 'last' }, fallbackRepo: 'https://github.com/lcul123/other' })).toMatchObject({
      target: { repoUrl: haul.repository, source: 'last' },
    });
    expect(launch('add a scoreboard', { known: [], fallbackRepo: 'https://github.com/lcul123/other' })).toMatchObject({
      target: { repoUrl: 'https://github.com/lcul123/other', source: 'default' },
    });
    expect(launch('none build a tic tac toe game', { focused: { repoUrl: haul.repository }, fallbackRepo: haul.repository })).toEqual({
      target: { repoUrl: null, source: 'none' },
    });
    expect(launch('build a tic tac toe game', { known: [] })).toMatchObject({ target: { repoUrl: null, source: 'none' } });
  });

  it('resolves short names and reports ambiguity', () => {
    expect(resolveRepoToken('haul-tix', [haul])).toEqual({ url: haul.repository });
    expect(resolveRepoToken('lcul123/agentmux@main', [haul, mux])).toEqual({ url: mux.repository, branch: 'main' });
    expect(resolveRepoToken('haul-tix', [haul, other])).toEqual({ error: 'repo haul-tix is ambiguous: lcul123/haul-tix, elsewhere/haul-tix' });
  });

  it('blocks a launch the cached Cursor repo list cannot access', () => {
    const blocked = launch('lcul123/agentmux fix the tic tac toe AI', { known: [haul, { ...mux, granted: false }] });
    expect(blocked).toEqual({ error: accessWarning(mux.repository) });
    expect(launch('lcul123/agentmux fix it', { known: [{ ...mux, granted: false }] })).toMatchObject({ target: { repoUrl: mux.repository, source: 'inline' } });
  });

  it('maps an SCM 400 onto the GitHub installation settings', () => {
    const message = mapLiveError(400, 'The SCM integration does not have access to repository lcul123/agentmux to verify branch existence.', 'validation_error');
    expect(message).toContain('live 400 validation_error');
    expect(message).toContain('https://github.com/settings/installations');
    expect(message).toContain('All repositories');
    expect(mapLiveError(409, 'another run is active', 'agent_busy')).toBe('live 409 agent_busy another run is active');
  });

  it('parses the v0 repository list and enforces the refresh budget', () => {
    expect(parseRepositoryList({ repositories: [{ owner: 'lcul123', name: 'haul-tix', repository: 'https://github.com/lcul123/haul-tix' }] })).toEqual([
      { owner: 'lcul123', name: 'haul-tix', repository: 'https://github.com/lcul123/haul-tix', granted: true },
    ]);
    expect(refreshGate([10_000], 15_000).ok).toBe(false);
    expect(refreshGate([0], 20_000).ok).toBe(true);
    expect(refreshGate(Array.from({ length: 30 }, (_, index) => index), 40).ok).toBe(false);
  });
});

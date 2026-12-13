import type { DiffHunk } from '../types';

export const AUTH_DIFF: DiffHunk = {
  file: 'auth.ts',
  header: '@@ refresh rotation',
  lines: [
    { type: 'ctx', text: 'export function rotate(session: Session, now: number) {' },
    { type: 'del', text: '  if (session.refreshExpiresAt <= now) return issue(session);' },
    { type: 'add', text: '  // Proposal: rotate on every authenticated request.' },
    { type: 'add', text: '  return issue(session);' },
    { type: 'ctx', text: '}' },
  ],
};

export const FIX_DIFF: DiffHunk = {
  file: 'auth.ts',
  header: '@@ rotate on expiry only',
  lines: [
    { type: 'ctx', text: 'export function rotate(session: Session, now: number) {' },
    { type: 'del', text: '  return issue(session);' },
    { type: 'add', text: '  if (session.refreshExpiresAt > iso(now)) return session;' },
    { type: 'add', text: '  return issue(session);' },
    { type: 'ctx', text: '}' },
  ],
};

export const TEST_DIFF: DiffHunk = {
  file: 'session.refresh.spec.ts',
  header: '@@ expiry assertion',
  lines: [
    { type: 'ctx', text: "it('rotates only after expiry', () => {" },
    { type: 'add', text: '  const first = rotate(session, session.refreshExpiresAt - 1);' },
    { type: 'add', text: '  expect(first.token).toBe(session.token);' },
    { type: 'add', text: '  const next = rotate(session, session.refreshExpiresAt + 1);' },
    { type: 'add', text: '  expect(next.token).not.toBe(session.token);' },
    { type: 'ctx', text: '});' },
  ],
};

export const LIST_DIFF: DiffHunk = {
  file: 'MessageList.tsx',
  header: '@@ window the stream',
  lines: [
    { type: 'ctx', text: 'export function MessageList({ rows }: { rows: Turn[] }) {' },
    { type: 'del', text: '  return <div>{rows.map(renderRow)}</div>;' },
    { type: 'add', text: '  return <Window items={rows} rowHeight={28} render={renderRow} />;' },
    { type: 'ctx', text: '}' },
  ],
};

export const DROP_DIFF: DiffHunk = {
  file: 'migrations/004_sessions.sql',
  header: '@@ drop legacy_session',
  lines: [
    { type: 'ctx', text: 'ALTER TABLE sessions' },
    { type: 'ctx', text: '  ADD COLUMN refresh_expires_at timestamptz;' },
    { type: 'del', text: '-- keep legacy_session until readers migrate' },
    { type: 'add', text: 'ALTER TABLE users DROP COLUMN legacy_session;' },
  ],
};

export const SCHEMA_DIFF: DiffHunk = {
  file: 'schema.sql',
  header: '@@ sessions.refresh_expires_at',
  lines: [
    { type: 'ctx', text: 'CREATE TABLE sessions (' },
    { type: 'ctx', text: '  id uuid PRIMARY KEY,' },
    { type: 'add', text: '  refresh_expires_at timestamptz NOT NULL,' },
    { type: 'del', text: '  legacy_session text,' },
    { type: 'ctx', text: ');' },
  ],
};

export const TYPE_DIFF: DiffHunk = {
  file: 'types.ts',
  header: '@@ Session.refreshExpiresAt',
  lines: [
    { type: 'ctx', text: 'export interface Session {' },
    { type: 'del', text: '  refreshExpiresAt: number;' },
    { type: 'add', text: '  refreshExpiresAt: string; // timestamptz' },
    { type: 'ctx', text: '}' },
  ],
};

export const SIMPLIFY_DIFF: DiffHunk = {
  file: 'auth.ts',
  header: '@@ inline SessionStore',
  lines: [
    { type: 'del', text: 'class SessionStore { constructor(private db: Db) {} }' },
    { type: 'del', text: 'const store = new SessionStore(db);' },
    { type: 'add', text: 'const row = await db.session(id);' },
    { type: 'ctx', text: 'return rotate(row, now);' },
  ],
};

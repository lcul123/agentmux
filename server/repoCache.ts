import fs from 'node:fs';
import path from 'node:path';
import { refreshGate } from '../src/live/target';
import type { KnownRepo } from '../src/types';

export interface RepoCacheFile {
  fetchedAt: number | null;
  stamps: number[];
  repositories: KnownRepo[];
}

export function defaultRepoCacheFile(): string {
  return path.join(process.cwd(), '.agentmux', 'repos.json');
}

export function emptyRepoCache(): RepoCacheFile {
  return { fetchedAt: null, stamps: [], repositories: [] };
}

export function readRepoCache(file: string): RepoCacheFile {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<RepoCacheFile>;
    return {
      fetchedAt: typeof raw.fetchedAt === 'number' ? raw.fetchedAt : null,
      stamps: Array.isArray(raw.stamps) ? raw.stamps.filter((stamp) => typeof stamp === 'number') : [],
      repositories: Array.isArray(raw.repositories) ? raw.repositories : [],
    };
  } catch {
    return emptyRepoCache();
  }
}

export function writeRepoCache(file: string, cache: RepoCacheFile): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cache, null, 2));
}

export function rememberRefresh(cache: RepoCacheFile, repositories: KnownRepo[], now: number): RepoCacheFile {
  const hourAgo = now - 60 * 60_000;
  return {
    fetchedAt: now,
    stamps: [...cache.stamps.filter((stamp) => stamp >= hourAgo), now].slice(-30),
    repositories,
  };
}

export { refreshGate };

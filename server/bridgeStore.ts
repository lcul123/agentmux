import fs from 'node:fs';
import path from 'node:path';
import type { BridgeBotRecord, BridgeEvent } from '../src/live/types';

export interface BridgeStore {
  list(): BridgeBotRecord[];
  register(input: { id: string; name?: string; webhookUrl?: string; secret?: string }): BridgeBotRecord;
  ingest(event: BridgeEvent): BridgeBotRecord;
  get(id: string): BridgeBotRecord | undefined;
}

function asRecord(event: BridgeEvent, previous?: BridgeBotRecord): BridgeBotRecord {
  return {
    id: event.botId,
    name: event.botName?.trim() || previous?.name || event.botId,
    webhookUrl: previous?.webhookUrl,
    secret: previous?.secret,
    parentId: event.parentId ?? previous?.parentId ?? null,
    phase: event.phase || previous?.phase || 'EXECUTING',
    progress: typeof event.progress === 'number' ? event.progress : previous?.progress ?? 0,
    summary: event.summary ?? previous?.summary ?? '',
    signal: event.signal ?? previous?.signal ?? '',
    decision: event.decision ?? previous?.decision,
    updatedAt: Date.now(),
  };
}

export function createBridgeStore(filePath: string): BridgeStore {
  let bots = new Map<string, BridgeBotRecord>();
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { bots?: BridgeBotRecord[] };
      for (const bot of parsed.bots ?? []) bots.set(bot.id, bot);
    } catch {
      bots = new Map();
    }
  }
  const save = () => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify({ bots: [...bots.values()] }, null, 2));
  };
  const ingest = (event: BridgeEvent): BridgeBotRecord => {
    const record = asRecord(event, bots.get(event.botId));
    bots.set(record.id, record);
    for (const child of event.subAgents ?? []) {
      ingest({ ...child, parentId: child.parentId ?? event.botId });
    }
    save();
    return record;
  };
  return {
    list: () => [...bots.values()].sort((a, b) => b.updatedAt - a.updatedAt),
    register(input) {
      const previous = bots.get(input.id);
      const record: BridgeBotRecord = {
        id: input.id,
        name: input.name?.trim() || previous?.name || input.id,
        webhookUrl: input.webhookUrl ?? previous?.webhookUrl,
        secret: input.secret ?? previous?.secret,
        parentId: previous?.parentId ?? null,
        phase: previous?.phase ?? 'PLANNING',
        progress: previous?.progress ?? 0,
        summary: previous?.summary ?? '',
        signal: previous?.signal ?? '',
        decision: previous?.decision,
        updatedAt: Date.now(),
      };
      bots.set(record.id, record);
      save();
      return record;
    },
    ingest,
    get: (id) => bots.get(id),
  };
}

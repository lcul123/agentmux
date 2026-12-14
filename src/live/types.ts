/** Shapes taken from the Cloud Agents API v1 reference. Unknown extra fields are ignored. */

export interface CursorRepo {
  url?: string;
  startingRef?: string;
  prUrl?: string;
}

export interface CursorGitBranch {
  repoUrl?: string;
  branch?: string;
  prUrl?: string;
}

export interface CursorAgent {
  id: string;
  name?: string;
  status?: string;
  env?: { type?: string; name?: string };
  repos?: CursorRepo[];
  url?: string;
  createdAt?: string;
  updatedAt?: string;
  latestRunId?: string | null;
  workOnCurrentBranch?: boolean;
  autoCreatePR?: boolean;
  git?: { branches?: CursorGitBranch[] };
}

export interface CursorProject {
  id: string;
  name?: string;
  status?: string;
  coordinatorAgentId?: string;
  url?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CursorRun {
  id: string;
  agentId?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
  durationMs?: number;
  result?: string;
  git?: { branches?: CursorGitBranch[] };
}

export interface CursorConversationMessage {
  id?: string;
  type?: string;
  text?: string;
}

export interface BridgeOption {
  key: '1' | '2' | '3';
  title: string;
  detail?: string;
  recommended?: boolean;
}

export interface BridgeEvent {
  botId: string;
  botName?: string;
  parentId?: string | null;
  phase?: string;
  progress?: number;
  summary?: string;
  signal?: string;
  decision?: { prompt: string; options: BridgeOption[] };
  subAgents?: BridgeEvent[];
}

export interface BridgeBotRecord {
  id: string;
  name: string;
  webhookUrl?: string;
  secret?: string;
  parentId?: string | null;
  phase: string;
  progress: number;
  summary: string;
  signal: string;
  decision?: { prompt: string; options: BridgeOption[] };
  updatedAt: number;
}

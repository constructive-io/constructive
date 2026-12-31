// Thread load/create.

import { agent } from '@constructive-io/sdk';

import { createGraphQLRequestAdapter, type GraphQLClient } from './client';

export interface AgentThreadRow {
  id: string;
  title: string | null;
  status: string | null;
  mode: string | null;
  model: string | null;
  systemPrompt: string | null;
  agentId: string | null;
  createdAt: string | null;
}

const THREAD_SELECT = {
  id: true,
  title: true,
  status: true,
  mode: true,
  model: true,
  systemPrompt: true,
  agentId: true,
  createdAt: true,
} as const;

export interface LoadOrCreateThreadInput {
  client: GraphQLClient;
  databaseId: string;
  /** An existing thread to continue; when absent a thread is created. */
  threadId?: string | null;
  agentId?: string | null;
  ownerId?: string | null;
  title?: string;
  mode?: string;
}

/** Raised when the run was pointed at a thread that does not exist. */
export class ThreadNotFoundError extends Error {
  constructor(readonly threadId: string) {
    super(`agent thread ${threadId} not found`);
    this.name = 'ThreadNotFoundError';
  }
}

export async function loadOrCreateThread(
  input: LoadOrCreateThreadInput
): Promise<AgentThreadRow> {
  const { agentThread } = agent.createClient({ adapter: createGraphQLRequestAdapter(input.client) });
  if (input.threadId) {
    const data = await agentThread.findOne({ id: input.threadId, select: THREAD_SELECT }).unwrap();
    if (!data.agentThread) throw new ThreadNotFoundError(input.threadId);
    return data.agentThread;
  }

  const data = await agentThread.create({
    data: {
      databaseId: input.databaseId,
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.ownerId ? { ownerId: input.ownerId } : {}),
      ...(input.title ? { title: input.title } : {}),
      ...(input.mode ? { mode: input.mode } : {}),
    },
    select: THREAD_SELECT,
  }).unwrap();
  const thread = data.createAgentThread?.agentThread;
  if (!thread) throw new Error('createAgentThread returned no thread');
  return thread;
}

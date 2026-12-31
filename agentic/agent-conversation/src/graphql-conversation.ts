// The GraphQL implementation of `ConversationClient`.
//
// This is the lane for a consumer that already holds a tenant API credential —
// a service, a test, an interactive tool. A resource workload uses the node
// gateway instead (`gateway-conversation.ts`): it holds no tenant credential at
// all, and the whole point of that lane is that it cannot address a thread it
// was not launched into.

import { agent } from '@constructive-io/sdk';

import { createGraphQLRequestAdapter, type GraphQLClient } from './client';
import type {
  AppendMessageInput,
  ConversationClient,
  CreateTaskInput,
  UpdateMessageInput,
  UpdateTaskInput,
} from './conversation-client';
import type { MessagePart } from './parts';
import type { AgentTaskRow, TaskParent } from './tasks';
import type { AgentMessageRow } from './transcript';

const MESSAGE_SELECT = {
  id: true,
  threadId: true,
  authorRole: true,
  agentId: true,
  actorId: true,
  model: true,
  parts: true,
  createdAt: true,
} as const;
const TASK_SELECT = { id: true, description: true, status: true, orderIndex: true } as const;

type MessageCreateData = Parameters<agent.AgentMessageModel['create']>[0]['data'];
type AgentTaskInput = Parameters<agent.AgentTaskModel['create']>[0]['data'];

// GraphQL JSON accepts arrays; the SDK represents the scalar as a record.
function toSdkParts(parts: MessagePart[]): MessageCreateData['parts'] {
  return parts as unknown as MessageCreateData['parts'];
}

function toMessageRow(
  row: Omit<AgentMessageRow, 'parts'> & { parts: MessageCreateData['parts'] | null }
): AgentMessageRow {
  return { ...row, parts: row.parts as unknown as AgentMessageRow['parts'] };
}

export interface GraphQLConversationClientOptions {
  client: GraphQLClient;
  /**
   * The thread every write lands on. Scope (`database_id` / `entity_id`,
   * `visibility`) is inherited from it by the agent module's insert triggers,
   * so the client never names it.
   */
  threadId: string;
  /** The agent row the run speaks as, when the tenant has one. */
  agentId?: string | null;
  /** The actor writes are attributed to. */
  actorId?: string | null;
  /**
   * The column tying a task to its parent, as the tenant's agent module
   * provisioned it. Defaults to the thread the client is bound to.
   */
  taskParent?: TaskParent;
  /** Recorded on every task so its origin is legible. Defaults to `agent`. */
  taskSource?: string;
}

export function createGraphQLConversationClient(
  options: GraphQLConversationClientOptions
): ConversationClient {
  const { client, threadId } = options;
  const { agentMessage, agentTask } = agent.createClient({
    adapter: createGraphQLRequestAdapter(client),
  });
  const parent: TaskParent = options.taskParent ?? { column: 'threadId', id: threadId };
  const attribution = {
    ...(options.agentId ? { agentId: options.agentId } : {}),
    ...(options.actorId ? { actorId: options.actorId } : {}),
  };

  return {
    async appendMessage(input: AppendMessageInput): Promise<AgentMessageRow> {
      const data = await agentMessage.create({
        data: {
          threadId,
          authorRole: input.authorRole,
          ...attribution,
          ...(input.authorRole === 'assistant' && input.model ? { model: input.model } : {}),
          parts: toSdkParts(input.parts),
        },
        select: MESSAGE_SELECT,
      }).unwrap();
      const message = data.createAgentMessage?.agentMessage;
      if (!message) throw new Error('createAgentMessage returned no message');
      return toMessageRow(message);
    },

    async updateMessage(input: UpdateMessageInput): Promise<AgentMessageRow> {
      const data = await agentMessage.update({
        where: { id: input.messageId },
        data: { parts: toSdkParts(input.parts) },
        select: MESSAGE_SELECT,
      }).unwrap();
      const message = data.updateAgentMessage?.agentMessage;
      if (!message) {
        throw new Error(`updateAgentMessage returned no message for ${input.messageId}`);
      }
      return toMessageRow(message);
    },

    async newMessages(after: string): Promise<AgentMessageRow[]> {
      const data = await agentMessage.findMany({
        where: { threadId: { equalTo: threadId }, createdAt: { greaterThan: after } },
        orderBy: ['CREATED_AT_ASC'],
        first: 200,
        select: MESSAGE_SELECT,
      }).unwrap();
      return (data.agentMessages?.nodes ?? []).map(toMessageRow);
    },

    async createTask(input: CreateTaskInput): Promise<AgentTaskRow> {
      const data = await agentTask.create({
        // The pinned agent SDK models plan-backed tasks. Some tenants provision thread-backed tasks.
        data: {
          [parent.column]: parent.id,
          description: input.description,
          status: input.status,
          orderIndex: input.orderIndex,
          source: options.taskSource ?? 'agent',
          ...(options.actorId ? { actorId: options.actorId } : {}),
          ...(input.error ? { error: input.error } : {}),
        } as AgentTaskInput,
        select: TASK_SELECT,
      }).unwrap();
      const task = data.createAgentTask?.agentTask;
      if (!task) throw new Error(`createAgentTask returned no task for "${input.description}"`);
      return task;
    },

    async updateTask(input: UpdateTaskInput): Promise<AgentTaskRow> {
      const data = await agentTask.update({
        where: { id: input.taskId },
        data: {
          status: input.status,
          orderIndex: input.orderIndex,
          ...(input.error ? { error: input.error } : {}),
        },
        select: TASK_SELECT,
      }).unwrap();
      const task = data.updateAgentTask?.agentTask;
      if (!task) throw new Error(`updateAgentTask returned no task for ${input.taskId}`);
      return task;
    },
  };
}

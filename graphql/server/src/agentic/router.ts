/**
 * router — Express router for the agentic-server
 *
 * Provides REST endpoints for AI agent conversations:
 *
 *   POST /v1/threads                             → create thread
 *   POST /v1/threads/:thread_id/messages         → send message + stream response
 *   POST /v1/orgs/:entity_id/threads             → create thread (entity-scoped)
 *   POST /v1/orgs/:entity_id/threads/:thread_id/messages → send message (entity-scoped)
 *   POST /v1/embed                               → generate embedding (personal billing)
 *   POST /v1/orgs/:entity_id/embed               → generate embedding (entity-scoped billing)
 *
 * All routes require `req.constructive` (from @constructive-io/express-context).
 * Billing (check_quota + record_usage) and inference logging are automatic
 * when the billing/inference_log modules are provisioned.
 *
 * The model is resolved per-database via `ctx.useLlm()`, falling back to the
 * runtime configuration (EMBEDDER_MODEL, CHAT_MODEL) when the database sets
 * none. Provider and base URL are always the deployment's (EMBEDDER_*, CHAT_*).
 */

import { buildIdentityHeaders, type MeteredIdentity, normalizeGatewayUrl } from '@agentic-kit/metering';
import { OllamaAdapter } from '@agentic-kit/ollama';
import type { AgentChatConfig, AgentChatScope, BillingClient, LlmConfig } from '@constructive-io/express-context';
import { isReadOnlyCredential } from '@constructive-io/express-context';
import { getEnvOptions as getLlmEnvOptions } from '@constructive-io/llm-env';
import { Logger } from '@pgpmjs/logger';
import express, { Request, Response,Router } from 'express';
import { escapeIdentifier } from 'pg';

import { isWriteRefusal } from '../errors/write-refusal';

const log = new Logger('agentic-server');

// ─── Types ──────────────────────────────────────────────────────────────────

interface ThreadRow {
  id: string;
  mode: string;
  model: string | null;
  system_prompt: string | null;
  status: string;
}

interface MessageRow {
  id: string;
  author_role: string;
  parts: any;
  created_at: string;
}

interface CreateThreadBody {
  mode?: string;
  model?: string;
  system_prompt?: string;
  title?: string;
}

interface SendMessageBody {
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
  model?: string;
  temperature?: number;
  stream?: boolean;
}

interface EmbedBody {
  input: string | string[];
  model?: string;
}

interface UsageResult {
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
}

// ─── Resolved LLM Config ────────────────────────────────────────────────────

interface ChatStreamResult {
  role?: 'assistant';
  content: Array<{ type: string; text?: string }>;
  usage?: Partial<UsageResult>;
  stopReason?: string;
  errorMessage?: string;
}

interface ChatAdapterLike {
  createModel(modelId: string, overrides?: any): any;
  stream(
    model: any,
    context: { systemPrompt?: string; messages: any[] },
    options?: { temperature?: number }
  ): AsyncIterable<{ type: string; delta?: string }> & { result(): Promise<ChatStreamResult> };
}

interface EmbeddingAdapterLike {
  embed(text: string, model?: string): Promise<{ embedding: number[]; promptTokens: number }>;
}

interface ResolvedChatAdapter {
  adapter: ChatAdapterLike;
  model: string;
  baseUrl: string;
  provider: string;
}

interface ResolvedEmbeddingAdapter {
  adapter: EmbeddingAdapterLike;
  model: string;
  provider: string;
}

interface GatewayChatResponse {
  choices?: Array<{ message?: { content?: string } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

interface GatewayEmbedResponse {
  data?: Array<{ embedding?: number[] }>;
  usage?: { prompt_tokens?: number; total_tokens?: number };
}

const ZERO_USAGE: UsageResult = {
  input: 0,
  output: 0,
  reasoning: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0
};

function toOpenAiMessages(context: { systemPrompt?: string; messages: any[] }): Array<{ role: string; content: string }> {
  const out: Array<{ role: string; content: string }> = [];
  if (context.systemPrompt) {
    out.push({ role: 'system', content: context.systemPrompt });
  }
  for (const m of context.messages) {
    const text = typeof m.content === 'string'
      ? m.content
      : Array.isArray(m.content)
        ? m.content.filter((b: any) => b?.type === 'text' && typeof b.text === 'string').map((b: any) => b.text).join('')
        : '';
    if (text) {
      out.push({ role: m.role === 'user' ? 'user' : 'assistant', content: text });
    }
  }
  return out;
}

/**
 * Adapter that routes chat completions and embeddings through the metered
 * Constructive agentic-server gateway (`AGENTIC_SERVER_URL`).
 */
class GatewayAdapter implements ChatAdapterLike, EmbeddingAdapterLike {
  private readonly root: string;
  private readonly provider: string;
  private readonly identity: MeteredIdentity | null;
  private readonly opencodeSession?: string;

  constructor(
    gatewayUrl: string,
    provider: string,
    identity: MeteredIdentity | null,
    opencodeSession?: string
  ) {
    this.root = normalizeGatewayUrl(gatewayUrl);
    this.provider = provider;
    this.identity = identity;
    this.opencodeSession = opencodeSession?.trim() || undefined;
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'X-LLM-Provider': this.provider,
      ...(this.identity ? buildIdentityHeaders(this.identity) : {}),
      ...(this.opencodeSession ? { 'x-opencode-session': this.opencodeSession } : {})
    };
  }

  createModel(modelId: string, overrides?: any) {
    return { id: modelId, provider: this.provider, baseUrl: this.root, ...overrides };
  }

  stream(
    modelDesc: any,
    context: { systemPrompt?: string; messages: any[] },
    options?: { temperature?: number }
  ) {
    const messages = toOpenAiMessages(context);
    const completionPromise: Promise<ChatStreamResult> = (async (): Promise<ChatStreamResult> => {
      try {
        const response = await fetch(`${this.root}/v1/chat/completions`, {
          method: 'POST',
          headers: this.headers(),
          body: JSON.stringify({
            model: modelDesc.id,
            messages,
            stream: false,
            ...(options?.temperature !== undefined && { temperature: options.temperature })
          })
        });
        if (!response.ok) {
          const detail = await response.text().catch(() => '');
          return {
            role: 'assistant' as const,
            content: [],
            usage: ZERO_USAGE,
            stopReason: 'error',
            errorMessage: `gateway chat failed: ${response.status}${detail ? ` ${detail}` : ''}`
          };
        }
        const payload = (await response.json()) as GatewayChatResponse;
        const text = payload.choices?.[0]?.message?.content ?? '';
        const input = payload.usage?.prompt_tokens ?? 0;
        const output = payload.usage?.completion_tokens ?? 0;
        return {
          role: 'assistant' as const,
          content: text ? [{ type: 'text', text }] : [],
          usage: {
            input,
            output,
            reasoning: 0,
            cacheRead: 0,
            cacheWrite: 0,
            totalTokens: payload.usage?.total_tokens ?? input + output
          },
          stopReason: 'stop'
        };
      } catch (err: any) {
        return {
          role: 'assistant' as const,
          content: [],
          usage: ZERO_USAGE,
          stopReason: 'error',
          errorMessage: err?.message ?? 'gateway chat failed'
        };
      }
    })();

    return {
      async *[Symbol.asyncIterator]() {
        const res = await completionPromise;
        if (res.stopReason === 'error') return;
        const text = res.content.map((b) => b.text ?? '').join('');
        if (text) {
          yield { type: 'text_delta', delta: text };
        }
      },
      result: () => completionPromise
    };
  }

  async embed(text: string, model?: string): Promise<{ embedding: number[]; promptTokens: number }> {
    const response = await fetch(`${this.root}/v1/embeddings`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ model, input: text })
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`gateway embed failed: ${response.status}${detail ? ` ${detail}` : ''}`);
    }
    const payload = (await response.json()) as GatewayEmbedResponse;
    const embedding = payload.data?.[0]?.embedding;
    if (!Array.isArray(embedding) || embedding.length === 0) {
      throw new Error('gateway embed returned no embedding');
    }
    return {
      embedding,
      promptTokens: payload.usage?.prompt_tokens ?? payload.usage?.total_tokens ?? 0
    };
  }
}

function resolveMeteredIdentity(
  ctx: NonNullable<Request['constructive']>,
  entityId: string
): MeteredIdentity | null {
  if (!ctx.databaseId) return null;
  return {
    databaseId: ctx.databaseId,
    entityId,
    actorId: ctx.userId ?? undefined
  };
}

function resolveChatAdapter(
  llm: LlmConfig | null,
  identity: MeteredIdentity | null,
  opencodeSession?: string
): ResolvedChatAdapter | null {
  const env = getLlmEnvOptions();
  const provider = env.chat.provider;
  const model = llm?.chatModel ?? env.chat.model;
  const baseUrl = env.chat.baseUrl;

  if (env.gateway.url) {
    return {
      adapter: new GatewayAdapter(env.gateway.url, provider, identity, opencodeSession),
      model,
      baseUrl: env.gateway.url,
      provider
    };
  }

  if (provider === 'ollama') {
    return { adapter: new OllamaAdapter(baseUrl), model, baseUrl, provider };
  }
  return null;
}

function resolveEmbeddingAdapter(
  llm: LlmConfig | null,
  identity: MeteredIdentity | null,
  opencodeSession?: string
): ResolvedEmbeddingAdapter | null {
  const env = getLlmEnvOptions();
  const provider = env.embedding.provider;
  const model = llm?.embeddingModel ?? env.embedding.model;
  const baseUrl = env.embedding.baseUrl;

  if (env.gateway.url) {
    return {
      adapter: new GatewayAdapter(env.gateway.url, provider, identity, opencodeSession),
      model,
      provider
    };
  }

  if (provider === 'ollama') {
    return { adapter: new OllamaAdapter(baseUrl), model, provider };
  }
  return null;
}

/**
 * A stored turn in the shape the chat adapter takes: a user turn is plain
 * text, an assistant turn is a list of content blocks. Handing the adapter an
 * assistant turn as a string throws inside its detached stream, which takes
 * the process down on the second turn of any thread.
 */
const toAdapterMessage = (m: { role: string; content: string }): any =>
  m.role === 'user'
    ? { role: 'user', content: m.content, timestamp: Date.now() }
    : { role: 'assistant', content: [{ type: 'text', text: m.content }], timestamp: Date.now() };

/** The provider's own failure, which the adapter reports on the result instead of throwing. */
const providerFailure = (result: { stopReason?: string; errorMessage?: string }): string | null =>
  result.stopReason === 'error' || result.stopReason === 'aborted'
    ? result.errorMessage ?? result.stopReason
    : null;

/** RLS, a missing grant or a read_only credential refusing the write is the caller's answer, not a server fault. */
const sendRouteError = (res: Response, err: any): void => {
  if (res.headersSent) return;
  if (isWriteRefusal(err)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  res.status(500).json({ error: 'Internal server error' });
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The tables an entity's conversations live in, quoted for interpolation. */
interface ChatTables {
  thread: string;
  hasThreadStatus?: boolean;
  message: string | null;
  entityColumn: string;
}

const tableRef = (schemaName: string, tableName: string): string =>
  `${escapeIdentifier(schemaName)}.${escapeIdentifier(tableName)}`;

/**
 * The agent module an entity's threads belong to.
 *
 * A database installs the agent module once per entity scope (organizations,
 * and each entity type that has agents), and a route names an entity, not a
 * scope. The scope is the one whose memberships table holds the entity, read
 * as the request's own role: row-level security answers only for entities the
 * caller belongs to, so a stranger's entity resolves to nothing.
 */
async function resolveChatTables(
  ctx: NonNullable<Request['constructive']>,
  agentChat: AgentChatConfig,
  entityId: string
): Promise<ChatTables | null> {
  const candidates = agentChat.scopes.filter((s) => s.threadTableName);
  if (candidates.length === 0 || !UUID_RE.test(entityId)) return null;

  const probe = candidates
    .map((s, i) =>
      `SELECT ${i} AS idx WHERE EXISTS (SELECT 1 FROM ${tableRef(s.membershipsSchemaName, s.membershipsTableName)} ` +
      `WHERE ${escapeIdentifier(s.membershipsEntityField)} = $1)`)
    .join(' UNION ALL ');
  const matches = await ctx.withPgClient(async (client) => {
    const { rows } = await client.query(probe, [entityId]);
    return rows as Array<{ idx: number }>;
  });
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    throw new Error(
      `agent chat: entity ${entityId} belongs to ${matches.length} scopes (${matches.map((m) => candidates[m.idx].scope).join(', ')})`
    );
  }
  const scope: AgentChatScope = candidates[matches[0].idx];
  return {
    thread: tableRef(scope.schemaName, scope.threadTableName),
    hasThreadStatus: scope.hasThreadStatus,
    message: scope.messageTableName ? tableRef(scope.schemaName, scope.messageTableName) : null,
    entityColumn: escapeIdentifier(scope.entityField)
  };
}

// ─── Route Handlers ─────────────────────────────────────────────────────────

async function handleCreateThread(
  req: Request,
  res: Response,
  entityId: string
): Promise<void> {
  const ctx = req.constructive;
  if (!ctx?.userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const agentChat = await ctx.useModule('agentChat');
  if (!agentChat) {
    res.status(404).json({ error: 'Agent module not provisioned for this database' });
    return;
  }
  const tables = await resolveChatTables(ctx, agentChat, entityId);
  if (!tables) {
    res.status(404).json({ error: 'Entity not found' });
    return;
  }

  const body: CreateThreadBody = req.body || {};

  const result = await ctx.withPgClient(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO ${tables.thread}
       (${tables.entityColumn}, owner_id, mode, model, system_prompt, title)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, mode, model, system_prompt, status, created_at`,
      [
        entityId,
        ctx.userId,
        body.mode ?? 'ask',
        body.model ?? null,
        body.system_prompt ?? null,
        body.title ?? null
      ]
    );
    return rows[0];
  });

  res.status(201).json({
    id: result.id,
    mode: result.mode,
    model: result.model,
    system_prompt: result.system_prompt,
    status: result.status,
    created_at: result.created_at
  });
}

async function handleSendMessage(
  req: Request,
  res: Response,
  entityId: string
): Promise<void> {
  const ctx = req.constructive;
  if (!ctx?.userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  // Posting a message writes it and the reply. Refuse a read_only credential
  // here: a request without a user turn writes nothing before the reply, so the
  // read-only transaction alone would stop it only after inference ran.
  if (isReadOnlyCredential(ctx.token)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const agentChat = await ctx.useModule('agentChat');
  if (!agentChat) {
    res.status(404).json({ error: 'Agent module not provisioned for this database' });
    return;
  }

  const body: SendMessageBody = req.body || {};
  if (!body.messages?.length) {
    res.status(400).json({ error: 'messages[] is required and must not be empty' });
    return;
  }

  const tables = await resolveChatTables(ctx, agentChat, entityId);
  if (!tables?.message) {
    res.status(404).json({ error: 'Entity not found' });
    return;
  }
  const threadId = req.params.thread_id;
  const userId = ctx.userId;

  // Verify thread exists (RLS enforced)
  const threadRow = await ctx.withPgClient(async (client) => {
    const { rows } = await client.query(
      `SELECT id, mode, model, system_prompt, status
       FROM ${tables.thread}
       WHERE id = $1 AND ${tables.entityColumn} = $2`,
      [threadId, entityId]
    );
    return rows[0] as ThreadRow | undefined;
  });

  if (!threadRow) {
    res.status(404).json({ error: 'Thread not found' });
    return;
  }

  // Resolve shared billing client bound to the RLS-verified route entity and LLM config
  const [billing, llm] = await Promise.all([ctx.useBilling(entityId), ctx.useLlm()]);

  const opencodeSession = req.get('x-opencode-session')?.trim() || threadId;
  const chatAdapter = resolveChatAdapter(llm, resolveMeteredIdentity(ctx, entityId), opencodeSession);
  if (!chatAdapter) {
    res.status(503).json({ error: 'No LLM provider configured' });
    return;
  }

  const model = body.model ?? threadRow.model ?? chatAdapter.model;
  const meterSlug = model;

  // Quota check
  if (billing) {
    const allowed = await billing.checkQuota(meterSlug);
    if (!allowed) {
      res.status(429).json({
        error: 'Token quota exceeded',
        meter: meterSlug,
        entity_id: entityId
      });
      return;
    }
  }

  const setTurnStatus = async (status: 'working' | 'idle' | 'failed'): Promise<void> => {
    if (!tables.hasThreadStatus) return;
    const reason = status === 'idle' ? 'finished' : status === 'failed' ? 'error' : null;
    await ctx.withPgClient(async (client) => {
      await client.query(
        `UPDATE ${tables.thread} SET status = $1, status_reason = $2, status_note = NULL
         WHERE id = $3 AND ${tables.entityColumn} = $4`,
        [status, reason, threadId, entityId]
      );
    });
  };

  await setTurnStatus('working');
  try {
    await runTurn(req, res, {
      ctx, chatAdapter, model, body, entityId, userId, threadId, tables, billing,
      meterSlug, hasThreadStatus: tables.hasThreadStatus === true, setTurnStatus
    }, threadRow);
  } catch (err) {
    await setTurnStatus('failed').catch(statusErr => log.error('Failed to update thread status:', statusErr));
    throw err;
  }
}

async function runTurn(
  req: Request, res: Response, turn: Omit<MessageContext, 'llmMessages' | 'startTime'>, threadRow: ThreadRow
): Promise<void> {
  const { ctx, body, tables, threadId, userId } = turn;

  // Persist user messages
  await ctx.withPgClient(async (client) => {
    for (const msg of body.messages) {
      if (msg.role === 'user') {
        await client.query(
          `INSERT INTO ${tables.message}
           (thread_id, actor_id, ${tables.entityColumn}, author_role, parts)
           VALUES ($1, $2, (SELECT ${tables.entityColumn} FROM ${tables.thread} WHERE id = $1), $3, $4)`,
          [threadId, userId, 'user', JSON.stringify([{ type: 'text', text: msg.content }])]
        );
      }
    }
  });

  // Load full thread history
  const history = await ctx.withPgClient(async (client) => {
    const { rows } = await client.query(
      `SELECT author_role, parts, created_at
       FROM ${tables.message}
       WHERE thread_id = $1
       ORDER BY created_at ASC`,
      [threadId]
    );
    return rows as MessageRow[];
  });

  const llmMessages: Array<{ role: string; content: string }> = [];
  if (threadRow.system_prompt) {
    llmMessages.push({ role: 'system', content: threadRow.system_prompt });
  }
  for (const row of history) {
    const parts = Array.isArray(row.parts) ? row.parts : [];
    const textContent = parts
      .filter((p: any) => p.type === 'text')
      .map((p: any) => p.text)
      .join('');
    if (textContent) {
      llmMessages.push({
        role: row.author_role === 'user' ? 'user' : 'assistant',
        content: textContent
      });
    }
  }

  const message = { ...turn, llmMessages, startTime: Date.now() };
  if (body.stream !== false) {
    await handleStreamingResponse(req, res, message);
  } else {
    await handleBatchResponse(req, res, message);
  }
}

interface MessageContext {
  hasThreadStatus: boolean;
  setTurnStatus: (status: 'working' | 'idle' | 'failed') => Promise<void>;
  ctx: NonNullable<Request['constructive']>;
  chatAdapter: ResolvedChatAdapter;
  model: string;
  llmMessages: Array<{ role: string; content: string }>;
  body: SendMessageBody;
  entityId: string;
  userId: string;
  threadId: string;
  tables: ChatTables;
  billing: BillingClient | null;
  startTime: number;
  meterSlug: string;
}

async function handleStreamingResponse(
  _req: Request,
  res: Response,
  mc: MessageContext
): Promise<void> {
  const { ctx, chatAdapter, model, llmMessages, body, entityId, userId, threadId, tables, billing, startTime, meterSlug } = mc;

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });

  const messageId = `msg_${Date.now()}`;

  try {
    const systemMsg = llmMessages.find(m => m.role === 'system');
    const nonSystem = llmMessages.filter(m => m.role !== 'system');
    const modelDesc = chatAdapter.adapter.createModel(model, { maxOutputTokens: undefined });
    const context = {
      systemPrompt: systemMsg?.content,
      messages: nonSystem.map(toAdapterMessage)
    };
    const stream = chatAdapter.adapter.stream(modelDesc, context, {
      temperature: body.temperature
    });

    let streamedContent = '';
    for await (const event of stream) {
      if (event.type === 'text_delta') {
        streamedContent += event.delta;
        const sseEvent = {
          id: messageId,
          choices: [{
            index: 0,
            delta: { content: event.delta, role: 'assistant' },
            finish_reason: null as string | null
          }],
          model
        };
        res.write(`data: ${JSON.stringify(sseEvent)}\n\n`);
      }
    }

    const result = await stream.result();
    const failure = providerFailure(result);
    if (failure) {
      // Headers are sent: the failure travels as an event, and no reply is stored.
      log.error('Model provider failed:', failure);
      await mc.setTurnStatus('failed');
      res.write(`data: ${JSON.stringify({ id: messageId, error: { message: 'Model provider failed' } })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }
    const content = streamedContent;
    const latencyMs = Date.now() - startTime;
    const usage: UsageResult = {
      input: result.usage.input,
      output: result.usage.output,
      reasoning: result.usage.reasoning,
      cacheRead: result.usage.cacheRead,
      cacheWrite: result.usage.cacheWrite,
      totalTokens: result.usage.totalTokens
    };

    // Record billing usage + inference log before persistence/status updates so storage errors never skip metering
    if (billing && usage.totalTokens > 0) {
      billing.recordUsage(meterSlug, usage.totalTokens, {
        input_tokens: usage.input,
        output_tokens: usage.output,
        cache_read_tokens: usage.cacheRead,
        cache_write_tokens: usage.cacheWrite,
        model,
        latency_ms: latencyMs,
        stream: true
      }).catch(() => {});

      billing.logInference({
        entityId, actorId: userId, model, provider: chatAdapter.provider,
        service: 'llm', operation: 'chat',
        inputTokens: usage.input, outputTokens: usage.output,
        totalTokens: usage.totalTokens, latencyMs, status: 'ok'
      }).catch(() => {});
    }

    const persistAssistant = () => ctx.withPgClient(async (client) => {
      await client.query(
        `INSERT INTO ${tables.message}
           (thread_id, actor_id, ${tables.entityColumn}, author_role, parts, model)
           VALUES ($1, $2, (SELECT ${tables.entityColumn} FROM ${tables.thread} WHERE id = $1), $3, $4, $5)`,
        [threadId, userId, 'assistant', JSON.stringify([{ type: 'text', text: content }]), model]
      );
    });
    if (mc.hasThreadStatus) {
      if (content) await persistAssistant();
      await mc.setTurnStatus('idle');
    }
    res.write('data: [DONE]\n\n');
    res.end();
    if (content && !mc.hasThreadStatus) {
      void persistAssistant().catch(err => log.error('Failed to persist assistant message:', err));
    }
  } catch (streamErr: any) {
    log.error('Streaming error:', streamErr);
    await mc.setTurnStatus('failed').catch(err => log.error('Failed to update thread status:', err));
    const errorEvent = { error: { message: streamErr.message, type: 'stream_error' } };
    res.write(`data: ${JSON.stringify(errorEvent)}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  }
}

async function handleBatchResponse(
  _req: Request,
  res: Response,
  mc: MessageContext
): Promise<void> {
  const { ctx, chatAdapter, model, llmMessages, body, entityId, userId, threadId, tables, billing, startTime, meterSlug } = mc;

  const systemMsg = llmMessages.find(m => m.role === 'system');
  const nonSystem = llmMessages.filter(m => m.role !== 'system');
  const modelDesc = chatAdapter.adapter.createModel(model, { maxOutputTokens: undefined });
  const context = {
    systemPrompt: systemMsg?.content,
    messages: nonSystem.map(toAdapterMessage)
  };
  const stream = chatAdapter.adapter.stream(modelDesc, context, {
    temperature: body.temperature
  });

  const result = await stream.result();
  const failure = providerFailure(result);
  if (failure) {
    log.error('Model provider failed:', failure);
    await mc.setTurnStatus('failed');
    res.status(502).json({ error: 'Model provider failed' });
    return;
  }
  const content = result.content
    .filter((block): block is { type: 'text'; text: string } => block.type === 'text')
    .map((block) => block.text)
    .join('');
  const latencyMs = Date.now() - startTime;
  const usage: UsageResult = {
    input: result.usage.input,
    output: result.usage.output,
    reasoning: result.usage.reasoning,
    cacheRead: result.usage.cacheRead,
    cacheWrite: result.usage.cacheWrite,
    totalTokens: result.usage.totalTokens
  };

  // Persist assistant message
  await ctx.withPgClient(async (client) => {
    await client.query(
      `INSERT INTO ${tables.message}
       (thread_id, actor_id, ${tables.entityColumn}, author_role, parts, model)
       VALUES ($1, $2, (SELECT ${tables.entityColumn} FROM ${tables.thread} WHERE id = $1), $3, $4, $5)`,
      [threadId, userId, 'assistant', JSON.stringify([{ type: 'text', text: content }]), model]
    );
  });

  // Record billing + inference log (fire-and-forget)
  if (billing && usage.totalTokens > 0) {
    billing.recordUsage(meterSlug, usage.totalTokens, {
      input_tokens: usage.input,
      output_tokens: usage.output,
      cache_read_tokens: usage.cacheRead,
      cache_write_tokens: usage.cacheWrite,
      model,
      latency_ms: latencyMs,
      stream: false
    }).catch(() => {});

    billing.logInference({
      entityId, actorId: userId, model, provider: chatAdapter.provider,
      service: 'llm', operation: 'chat',
      inputTokens: usage.input, outputTokens: usage.output,
      totalTokens: usage.totalTokens, latencyMs, status: 'ok'
    }).catch(() => {});
  }

  await mc.setTurnStatus('idle');
  res.json({
    id: `msg_${Date.now()}`,
    choices: [{
      index: 0,
      message: { role: 'assistant', content },
      finish_reason: 'stop'
    }],
    model,
    usage: {
      prompt_tokens: usage.input,
      completion_tokens: usage.output,
      total_tokens: usage.totalTokens
    }
  });
}

// ─── Embedding Handler ──────────────────────────────────────────────────────

async function handleEmbed(
  req: Request,
  res: Response,
  entityId: string,
  verifyOrgMembership = false
): Promise<void> {
  const ctx = req.constructive;
  if (!ctx?.userId) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  if (verifyOrgMembership) {
    if (!UUID_RE.test(entityId)) {
      res.status(404).json({ error: 'Entity not found' });
      return;
    }
    const agentChat = await ctx.useModule('agentChat');
    if (agentChat) {
      const tables = await resolveChatTables(ctx, agentChat, entityId);
      if (!tables) {
        res.status(404).json({ error: 'Entity not found' });
        return;
      }
    } else if (ctx.token?.entity_id !== entityId) {
      res.status(404).json({ error: 'Entity not found' });
      return;
    }
  }

  const body: EmbedBody = req.body || {};
  if (!body.input) {
    res.status(400).json({ error: 'input is required' });
    return;
  }

  const llm = await ctx.useLlm();
  const opencodeSession = req.get('x-opencode-session')?.trim() || undefined;
  const embedAdapter = resolveEmbeddingAdapter(llm, resolveMeteredIdentity(ctx, entityId), opencodeSession);
  if (!embedAdapter) {
    res.status(503).json({ error: 'No embedding provider configured' });
    return;
  }

  const model = body.model ?? embedAdapter.model;
  const inputs = Array.isArray(body.input) ? body.input : [body.input];

  // Resolve shared billing client bound to the verified entity
  const billing = await ctx.useBilling(entityId);

  // Quota check
  if (billing) {
    const allowed = await billing.checkQuota(model);
    if (!allowed) {
      res.status(429).json({
        error: 'Embedding quota exceeded',
        meter: model,
        entity_id: entityId
      });
      return;
    }
  }

  const startTime = Date.now();

  try {
    const results = await Promise.all(
      inputs.map((text) => embedAdapter.adapter.embed(text, model))
    );

    const latencyMs = Date.now() - startTime;
    const totalTokens = results.reduce((sum, r) => sum + r.promptTokens, 0);

    // Record usage + inference log (fire-and-forget)
    if (billing && totalTokens > 0) {
      billing.recordUsage(model, totalTokens, {
        input_tokens: totalTokens,
        model,
        latency_ms: latencyMs,
        batch_size: inputs.length
      }).catch(() => {});

      billing.logInference({
        entityId,
        actorId: ctx.userId!,
        model,
        provider: embedAdapter.provider,
        service: 'embedding',
        operation: 'embed',
        inputTokens: totalTokens,
        outputTokens: 0,
        totalTokens,
        latencyMs,
        status: 'ok'
      }).catch(() => {});
    }

    res.json({
      object: 'list',
      data: results.map((r, i) => ({
        object: 'embedding',
        index: i,
        embedding: r.embedding
      })),
      model,
      usage: {
        prompt_tokens: totalTokens,
        total_tokens: totalTokens
      }
    });
  } catch (err: any) {
    log.error('Embedding error:', err);
    res.status(500).json({ error: err.message ?? 'Embedding failed' });
  }
}

// ─── Router Factory ─────────────────────────────────────────────────────────

export function createAgenticRouter(): Router {
  const router = Router();

  router.use(express.json());

  // Entity-scoped routes
  router.post('/v1/orgs/:entity_id/threads', async (req: Request, res: Response) => {
    try {
      await handleCreateThread(req, res, req.params.entity_id);
    } catch (err: any) {
      log.error('Error creating thread:', err);
      sendRouteError(res, err);
    }
  });

  router.post('/v1/orgs/:entity_id/threads/:thread_id/messages', async (req: Request, res: Response) => {
    try {
      await handleSendMessage(req, res, req.params.entity_id);
    } catch (err: any) {
      log.error('Error in messages endpoint:', err);
      sendRouteError(res, err);
    }
  });

  // Global routes (entity_id = user_id from JWT)
  router.post('/v1/threads', async (req: Request, res: Response) => {
    try {
      const userId = req.constructive?.userId;
      if (!userId) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      await handleCreateThread(req, res, userId);
    } catch (err: any) {
      log.error('Error creating thread:', err);
      sendRouteError(res, err);
    }
  });

  router.post('/v1/threads/:thread_id/messages', async (req: Request, res: Response) => {
    try {
      const userId = req.constructive?.userId;
      if (!userId) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      await handleSendMessage(req, res, userId);
    } catch (err: any) {
      log.error('Error in messages endpoint:', err);
      sendRouteError(res, err);
    }
  });

  // Embedding endpoints (entity-scoped and personal)
  router.post('/v1/orgs/:entity_id/embed', async (req: Request, res: Response) => {
    try {
      await handleEmbed(req, res, req.params.entity_id, true);
    } catch (err: any) {
      log.error('Error in org embed endpoint:', err);
      if (!res.headersSent) sendRouteError(res, err);
    }
  });

  router.post('/v1/embed', async (req: Request, res: Response) => {
    try {
      const userId = req.constructive?.userId;
      if (!userId) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }
      await handleEmbed(req, res, userId, false);
    } catch (err: any) {
      log.error('Error in embed endpoint:', err);
      if (!res.headersSent) res.status(500).json({ error: 'Internal server error' });
    }
  });

  return router;
}

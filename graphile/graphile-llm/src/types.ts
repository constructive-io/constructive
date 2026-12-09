/**
 * graphile-llm Types
 *
 * Shared type definitions for the LLM plugin.
 */

// ─── Embedder Types ─────────────────────────────────────────────────────────

/**
 * Result from an embedding call, including real token usage from the provider.
 */
export interface EmbeddingResult {
  /** The vector embedding */
  embedding: number[];
  /** Number of prompt tokens consumed (from provider; 0 if unavailable) */
  promptTokens: number;
  /** The model the gateway was asked for */
  model?: string;
}

/**
 * A function that converts text into a vector embedding with token usage.
 */
export type EmbedderFunction = (text: string, model?: string, intent?: EmbeddingIntent) => Promise<EmbeddingResult>;

export type EmbeddingIntent = 'query' | 'document';

/**
 * Configuration for an embedding provider.
 */
export interface EmbedderConfig {
  /** Upstream dialect the gateway should use: 'ollama', 'openai', ... */
  provider: string;
  /** Model identifier (e.g. 'nomic-embed-text', 'text-embedding-3-small') */
  model?: string;
}

// ─── Token Usage Types ──────────────────────────────────────────────────────

/**
 * Token usage metadata returned by LLM providers.
 */
export interface LlmUsage {
  /** Prompt / input tokens consumed */
  input: number;
  /** Completion / output tokens generated (includes reasoning for providers that count it) */
  output: number;
  /** Reasoning tokens (subset of output — not additive) */
  reasoning: number;
  /** Tokens served from prompt cache (zero cost) */
  cacheRead: number;
  /** Tokens written to prompt cache */
  cacheWrite: number;
  /** input + output + cacheRead + cacheWrite */
  totalTokens: number;
}

// ─── Chat Completion Types ──────────────────────────────────────────────────

/**
 * A single message in a chat conversation.
 */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * Options for a chat completion request.
 */
export interface ChatOptions {
  /** Maximum tokens to generate */
  maxTokens?: number;
  /** Temperature for sampling (0 = deterministic, 1 = creative) */
  temperature?: number;
}

/**
 * Result from a chat completion call, including real token usage.
 */
export interface ChatResult {
  content: string;
  usage: LlmUsage;
}

/**
 * A function that sends messages to a chat completion provider
 * and returns the response with token usage metadata.
 */
export type ChatFunction = (messages: ChatMessage[], options?: ChatOptions) => Promise<ChatResult>;

/**
 * Configuration for a chat completion provider.
 */
export interface ChatConfig {
  /** Upstream dialect the gateway should use: 'ollama', 'openai', ... */
  provider: string;
  /** Model identifier (e.g. 'qwen2.5:0.5b', 'gpt-4o') */
  model?: string;
}

// ─── LLM Module Types ───────────────────────────────────────────────────────

/**
 * The shape of the `llm_module` configuration stored in `metaschema_modules_public.llm_module`.
 *
 * This is the per-database configuration that controls which LLM provider
 * and models are available for that API.
 */
export interface LlmModuleData {
  /** Embedding provider: 'ollama', 'openai', or 'custom' */
  embedding_provider: string;
  /** Embedding model identifier */
  embedding_model?: string;
  /** Base URL for the embedding provider */
  embedding_base_url?: string;
  /** Number of dimensions the embedding model produces */
  embedding_dimensions?: number;
  /** Chat/completion provider (for RAG/conversation features) */
  chat_provider?: string;
  /** Chat model identifier */
  chat_model?: string;
  /** Base URL for the chat provider */
  chat_base_url?: string;
  /** Rate limit: requests per minute */
  rate_limit_rpm?: number;
  /** Maximum tokens per request */
  max_tokens_per_request?: number;
  /** Default number of context items for RAG queries */
  rag_context_limit?: number;
}

// ─── RAG Types ──────────────────────────────────────────────────────────────

/**
 * Default configuration for RAG (Retrieval-Augmented Generation) queries.
 */
export interface RagDefaults {
  /**
   * Default number of context items to feed into the RAG prompt.
   * Per-query `contextLimit` overrides this.
   * @default 5
   */
  contextLimit?: number;

  /**
   * Default maximum tokens for the chat completion response.
   * @default 4000
   */
  maxTokens?: number;

  /**
   * Default minimum similarity threshold (0..1).
   * Only chunks with similarity >= this threshold are included.
   * Converted to max distance internally (1 - minSimilarity for cosine).
   * @default 0 (no threshold)
   */
  minSimilarity?: number;

  /**
   * Default system prompt prepended to RAG context.
   * Can be overridden per-query.
   */
  systemPrompt?: string;
}

/**
 * Info about a chunk-aware table discovered during schema build.
 * Parsed from the @hasChunks smart tag on the parent table's codec.
 */
export interface ChunkTableInfo {
  /** Parent table codec name */
  parentCodecName: string;
  /** Schema of the chunks table (or null for public/default) */
  chunksSchema: string | null;
  /** Name of the chunks table */
  chunksTableName: string;
  /** FK column on chunks table pointing to parent */
  parentFkField: string;
  /** PK column on parent table */
  parentPkField: string;
  /** Embedding vector column on chunks table */
  embeddingField: string;
  /** Text content column on chunks table (the actual chunk text) */
  contentField: string;
  /** Model the chunks embedding column records (`@embeddingModel`); unset, the request's model */
  embeddingModel?: string;
}

// ─── Plugin Options ─────────────────────────────────────────────────────────

/**
 * Options for the GraphileLlmPreset.
 */
export interface GraphileLlmOptions {
  /**
   * Embedding provider and model the gateway (`AGENTIC_SERVER_URL`) is asked
   * for. Falls back to `EMBEDDER_PROVIDER` / `EMBEDDER_MODEL`.
   * @default undefined
   */
  defaultEmbedder?: EmbedderConfig;

  /**
   * Chat provider and model the gateway is asked for. Required for RAG
   * queries. Falls back to `CHAT_PROVIDER` / `CHAT_MODEL`.
   * @default undefined
   */
  defaultChatCompleter?: ChatConfig;

  /**
   * Whether to add `text` field to VectorNearbyInput for text-based vector search.
   * @default true
   */
  enableTextSearch?: boolean;

  /**
   * Controls what a search does when its text cannot be embedded.
   *
   * - `'degrade'` (default): `unifiedSearch` logs the reason and runs on its
   *   text adapters only (tsvector, BM25, trgm). A `VectorNearbyInput.text`
   *   whose provider answers with no vector drops that vector filter.
   * - `'throw'`: Always throw an error when the embedder fails, even if
   *   text adapters could handle the query. Use this when semantic search
   *   is critical and keyword-only results are unacceptable.
   *
   * A provider call that fails (unreachable, an error status) fails a
   * `VectorNearbyInput.text` search under either setting, because nothing
   * stands in for that filter.
   *
   * @default 'degrade'
   */
  onQuotaExceeded?: 'degrade' | 'throw';

  /**
   * Whether to add `*Text` companion fields on mutation inputs for vector columns.
   * @default true
   */
  enableTextMutations?: boolean;

  /**
   * Whether to enable RAG (Retrieval-Augmented Generation) query support.
   * When enabled, detects tables with @hasChunks smart tag and adds:
   * - `ragQuery` root query field for context-aware LLM answers
   * - `embedText` root query field for text-to-vector conversion
   * @default false
   */
  enableRag?: boolean;

  /**
   * Default configuration for RAG queries.
   * Individual queries can override these values.
   */
  ragDefaults?: RagDefaults;
}

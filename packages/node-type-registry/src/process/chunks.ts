import type { NodeTypeDefinition } from '../types';

/**
 * Standalone chunking node type.
 *
 * Creates an embedding_chunks record that provisions a chunks table with:
 * - FK to parent table (CASCADE delete)
 * - content text field
 * - chunk_index integer field
 * - embedding vector(N) field with HNSW index
 * - metadata jsonb field
 * - RLS policies inherited from parent
 * - Optional job trigger for automatic chunking on INSERT/UPDATE
 *
 * This node is also composed internally by ProcessFileEmbedding (enabled by
 * default in extract mode). Use it standalone when you want a chunks table
 * without the full file-embedding pipeline.
 */
export const ProcessChunks: NodeTypeDefinition = {
  name: 'ProcessChunks',
  slug: 'data_chunks',
  category: 'process',
  display_name: 'Chunks',
  description:
    'Creates a chunked-embedding child table for any parent table. ' +
    'Provisions the chunks table with content, chunk_index, embedding vector, ' +
    'metadata, HNSW index, inherited RLS, and optional job trigger for ' +
    'automatic text splitting. Composed internally by ProcessFileEmbedding ' +
    '(enabled by default in extract mode) but can also be used standalone.',
  parameter_schema: {
    type: 'object',
    properties: {

      // ── Content config ─────────────────────────────────────────────
      content_field_name: {
        type: 'string',
        format: 'column-ref',
        description: 'Name of the text content column in the chunks table',
        default: 'content'
      },
      source_fields: {
        type: 'array',
        items: { type: 'string', format: 'column-ref' },
        description:
          'Parent columns the chunks are cut from. When set, the enqueue ' +
          'triggers fire only once one of them is populated (INSERT) or ' +
          'changed (UPDATE), and the worker chunks exactly those columns. ' +
          'Omit to chunk every readable content column on every write.'
      },

      // ── Chunking strategy ──────────────────────────────────────────
      chunk_size: {
        type: 'integer',
        description: 'Maximum number of characters per chunk',
        default: 1000
      },
      chunk_overlap: {
        type: 'integer',
        description: 'Number of overlapping characters between consecutive chunks',
        default: 200
      },
      chunk_strategy: {
        type: 'string',
        enum: ['fixed', 'sentence', 'paragraph', 'semantic'],
        description: 'Strategy for splitting text into chunks',
        default: 'paragraph'
      },

      // ── Embedding config ───────────────────────────────────────────
      dimensions: {
        type: 'integer',
        description: 'Vector dimensions for per-chunk embeddings',
        default: 768
      },
      metric: {
        type: 'string',
        enum: ['cosine', 'l2', 'ip'],
        description: 'Distance metric for the HNSW index on chunk embeddings',
        default: 'cosine'
      },

      // ── Model config (optional — flows into job payload) ──────────
      embedding_model: {
        type: 'string',
        description:
          'Embedding model identifier for per-chunk embeddings. ' +
          'When null, the worker falls back to the model the database configured (EMBEDDING_MODEL).'
      },
      embedding_provider: {
        type: 'string',
        description:
          'Embedding provider name (e.g. "ollama", "openai"). ' +
          'When null, the worker falls back to runtime config.'
      },

      // ── Table naming ───────────────────────────────────────────────
      chunks_table_name: {
        type: 'string',
        description:
          'Override the chunks table name. Defaults to {parent_table}_chunks.',
      },

      // ── Metadata ───────────────────────────────────────────────────
      metadata_fields: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Field names from the parent table to copy into chunk metadata'
      },

      // ── Search indexes ───────────────────────────────────────────────
      search_indexes: {
        type: 'array',
        items: { type: 'string', enum: ['fulltext', 'bm25', 'trigram'] },
        description:
          'Text search indexes to create on the chunks content column. ' +
          'Omit to mirror the parent table\'s text search indexes. ' +
          'Set explicitly to override (e.g. ["fulltext", "bm25"]).'
      },

      // ── Entity billing scope ──────────────────────────────────────
      entity_field: {
        type: 'string',
        format: 'column-ref',
        description: 'Column on the parent table that holds (or references) the entity_id for billing scope. Forwarded to the chunking job trigger.'
      },
      entity_lookup: {
        type: 'object',
        description: 'FK lookup configuration for resolving entity_id through a related table. Forwarded to the chunking job trigger.',
        properties: {
          obj_table: { type: 'string', description: 'Name of the related table to look up entity_id from' },
          obj_schema: { type: 'string', description: 'Schema of the related table (user-facing name, optional)' },
          obj_field: { type: 'string', format: 'column-ref', description: 'Column on the related table that holds the entity_id' }
        },
        required: ['obj_table', 'obj_field']
      },

      // ── Job trigger ────────────────────────────────────────────────
      enqueue_chunking_job: {
        type: 'boolean',
        description:
          'Whether to create a job trigger that auto-enqueues chunking ' +
          'on parent INSERT/UPDATE',
        default: true
      },
      chunking_task_name: {
        type: 'string',
        format: 'function-ref',
        description: 'Task identifier for the chunking job queue',
        default: 'embedding:chunk_record'
      }
    }
  },
  tags: [
    'embedding',
    'chunks',
    'vector',
    'ai',
    'rag'
  ]
};

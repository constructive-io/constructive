import type { NodeTypeDefinition } from '../types';

/** Stores searchable text chunks with the same access restrictions as the parent. */
export const ProcessChunks: NodeTypeDefinition = {
  name: 'ProcessChunks',
  slug: 'data_chunks',
  category: 'process',
  display_name: 'Chunks',
  description:
    'Creates a child table for searching text in chunks. Each chunk stores its content, order, embedding, and metadata. Chunks inherit access restrictions from the parent. Automatic text splitting is enabled by default for parent writes.',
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
          'Parent columns to split into chunks. Inserting a row with a source value or changing a source value can queue chunking. ' +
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
        description: 'Column on the parent table that holds (or references) the entity_id for billing scope.'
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
          'Whether to queue chunking automatically on parent inserts and updates',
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

import type { NodeTypeDefinition } from '../types';

export const SearchVector: NodeTypeDefinition = {
  name: 'SearchVector',
  slug: 'search_vector',
  category: 'search',
  display_name: 'Vector Search',
  description: 'Adds an indexed vector embedding column for similarity search. Supports configurable dimensions and distance metrics, optional automatic embedding jobs, and per-field {field_name}_updated_at timestamps that are read-only in GraphQL.',
  parameter_schema: {
    type: 'object',
    properties: {
      field_name: {
        type: 'string',
        format: 'column-ref',
        description: 'Name of the vector column',
        default: 'embedding'
      },
      dimensions: {
        type: 'integer',
        description: 'Vector dimensions (e.g. 384, 768, 1536, 3072)',
        default: 768
      },
      index_method: {
        type: 'string',
        enum: [
          'hnsw',
          'ivfflat'
        ],
        description: 'Index type for similarity search',
        default: 'hnsw'
      },
      metric: {
        type: 'string',
        enum: [
          'cosine',
          'l2',
          'ip'
        ],
        description: 'Distance metric (cosine, l2, ip)',
        default: 'cosine'
      },
      index_options: {
        type: 'object',
        description: 'Index-specific options. HNSW: {m, ef_construction}. IVFFlat: {lists}.',
        default: {}
      },
      source_fields: {
        type: 'array',
        items: {
          type: 'string',
          format: 'column-ref'
        },
        description: 'Source columns whose changes make the embedding stale.'
      },

      // ── Model config (optional — flows into job payload) ──────────
      embedding_model: {
        type: 'string',
        description:
          'Embedding model identifier (e.g. "nomic-embed-text", "text-embedding-3-small"). ' +
          'Included in the job payload so the worker knows which model to use. ' +
          'When null, the worker falls back to the model the database configured (EMBEDDING_MODEL).'
      },
      embedding_provider: {
        type: 'string',
        description:
          'Embedding provider name (e.g. "ollama", "openai"). ' +
          'When null, the worker falls back to runtime config.'
      },
      enqueue_job: {
        type: 'boolean',
        description: 'Automatically queue embedding generation jobs',
        default: true
      },
      job_task_name: {
        type: 'string',
        format: 'function-ref',
        description: 'Task identifier for the job queue. Must match a registered function definition when function_module is installed.',
        default: 'embedding:embed_record'
      },
      chunks: {
        type: 'object',
        description: 'Settings for splitting long text and embedding each chunk separately. Omit to skip chunking.',
        properties: {
          content_field_name: {
            type: 'string',
            format: 'column-ref',
            description: 'Name of the text content column in the chunks table',
            default: 'content'
          },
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
            enum: [
              'fixed',
              'sentence',
              'paragraph',
              'semantic'
            ],
            description: 'Strategy for splitting text into chunks',
            default: 'fixed'
          },
          metadata_fields: {
            type: 'object',
            description: 'Metadata fields from parent to copy into chunks'
          },
          enqueue_chunking_job: {
            type: 'boolean',
            description: 'Whether to auto-enqueue a chunking job on insert/update',
            default: true
          },
          chunking_task_name: {
            type: 'string',
            format: 'function-ref',
            description: 'Task identifier for the chunking job queue. Must match a registered function definition when function_module is installed.',
            default: 'embedding:chunk_record'
          }
        }
      }
    }
  },
  tags: [
    'embedding',
    'vector',
    'ai',
    'schema'
  ]
};

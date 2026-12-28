import { conditionDefs, triggerConditionsProperty } from '../conditions';
import type { NodeTypeDefinition } from '../types';

export const ProcessFileEmbedding: NodeTypeDefinition = {
  name: 'ProcessFileEmbedding',
  slug: 'data_file_embedding',
  category: 'process',
  display_name: 'File Embedding',
  description:
    'Generic, MIME-scoped embedding node for file tables. Supports two modes: ' +
    'direct (whole-file to single vector, e.g. CLIP for images) when extraction ' +
    'is omitted, or extract (file to text to chunks to per-chunk vectors) when ' +
    'extraction config is provided; extract mode composes ProcessExtraction for the text ' +
    '(its task, MIME rule, queue and, on a storage files table, its result writer). On a storage files table it fires when the file reaches status = \'uploaded\'; ' +
    'on a business table with a file column it fires on INSERT and on an UPDATE that changes the file; events, when given, replace that default. ' +
    'Composes SearchVector + JobTrigger + ' +
    'ProcessChunks (enabled by default in extract mode) internally. Multiple ' +
    'instances can coexist on the same table with different MIME scopes, field ' +
    'names, and embedding strategies.',
  parameter_schema: {
    type: 'object',
    $defs: conditionDefs,
    properties: {

      // ── Vector config (passed through to SearchVector) ─────────────
      field_name: {
        type: 'string',
        format: 'column-ref',
        description: 'Name of the vector embedding column',
        default: 'embedding'
      },
      dimensions: {
        type: 'integer',
        description: 'Vector dimensions (e.g. 512 for CLIP, 768 for nomic, 1536 for ada-002)',
        default: 768
      },
      index_method: {
        type: 'string',
        enum: ['hnsw', 'ivfflat'],
        description: 'Index type for similarity search',
        default: 'hnsw'
      },
      metric: {
        type: 'string',
        enum: ['cosine', 'l2', 'ip'],
        description: 'Distance metric',
        default: 'cosine'
      },
      index_options: {
        type: 'object',
        description: 'Index-specific options. HNSW: {m, ef_construction}. IVFFlat: {lists}.',
        default: {}
      },

      // ── Model config (optional — flows into job payload) ──────────
      embedding_model: {
        type: 'string',
        description:
          'Embedding model identifier (e.g. "nomic-embed-text", "text-embedding-3-small", ' +
          '"clip-vit-base-patch32"). Included in the job payload so the worker knows which ' +
          'model to use. When null, the worker falls back to the model the database configured (EMBEDDING_MODEL).'
      },
      embedding_provider: {
        type: 'string',
        description:
          'Embedding provider name (e.g. "ollama", "openai"). ' +
          'When null, the worker falls back to runtime config.'
      },

      // ── MIME scoping ───────────────────────────────────────────────
      mime_patterns: {
        type: 'array',
        items: { type: 'string' },
        description:
          'MIME type LIKE patterns to match. Multiple patterns are OR\'d together. ' +
          'Examples: [\'image/%\'], [\'application/pdf\', \'text/%\'], [\'audio/%\']. ' +
          'Defaults to [\'image/%\'] in direct mode and to [\'application/pdf\', \'text/%\'] ' +
          'in extract mode.'
      },

      // ── Job routing ────────────────────────────────────────────────
      task_identifier: {
        type: 'string',
        format: 'function-ref',
        description:
          'Job task identifier for the worker. In direct mode this is the ' +
          'embedding worker (default embedding:process_file_embedding); in extract mode ' +
          'this is the extraction worker (default document:extract_file_text).'
      },
      events: {
        type: 'array',
        items: { type: 'string', enum: ['INSERT', 'UPDATE'] },
        description:
          'Trigger events that fire the job on a business table. Ignored on a storage ' +
          'files table, where the trigger is always the status transition to uploaded ' +
          '(INSERT is rejected there: the row is still requested).',
        default: ['INSERT']
      },
      file_field: {
        type: 'string',
        format: 'column-ref',
        description:
          'Name of an upload/image domain column holding the file reference. ' +
          'When set, the trigger reads the object key, MIME type and bucket id ' +
          'out of that document (NEW.<file_field> ->> \'key\', ...) instead of ' +
          'requiring key/mime_type/bucket_id columns beside it, and the MIME ' +
          'patterns match against <file_field> ->> \'mime\'. ' +
          'An array column (image[]/upload[]) is refused (PROCESS_FILE_EMBEDDING_ARRAY_FILE_FIELD_UNSUPPORTED): one vector column cannot hold a vector per element.'
      },
      payload_custom: {
        type: 'object',
        additionalProperties: {
          oneOf: [
            { type: 'string', format: 'column-ref' },
            {
              type: 'object',
              properties: {
                field: { type: 'string', format: 'column-ref' },
                path: { type: 'array', items: { type: 'string' }, minItems: 1 }
              },
              required: ['field', 'path']
            }
          ]
        },
        description:
          'Custom payload key-to-source mapping for the job trigger. A source is ' +
          'either a column name or a read into a jsonb column ' +
          '({"field": "upload", "path": ["key"]}). Defaults to the four file ' +
          'columns, or to the file_field document when file_field is set.'
      },
      trigger_conditions: triggerConditionsProperty,

      // ── Bucket refs (optional — stamped into the job payload) ──────
      source_bucket: {
        type: 'object',
        description:
          'Typed bucket reference ({"$ref":"bucket","tags":[...],"type":...}) for ' +
          'the bucket the source files live in, when it is not the record\'s own ' +
          'bucket_id (which payload_custom already carries). Stamped into the ' +
          'trigger payload at attach time and resolved to coordinates at dispatch.',
        properties: {
          $ref: { type: 'string', enum: ['bucket'] },
          tags: { type: 'array', items: { type: 'string' } },
          key: { type: 'string' },
          type: { type: 'string', enum: ['public', 'private', 'temp'] }
        },
        required: ['$ref']
      },
      variants_bucket: {
        type: 'object',
        description:
          'Typed bucket reference for where derived outputs (thumbnails, resized ' +
          'variants, extracted assets) are written. Stamped into the trigger payload ' +
          'at attach time and resolved to coordinates at dispatch, so the function ' +
          'never selects a bucket.',
        properties: {
          $ref: { type: 'string', enum: ['bucket'] },
          tags: { type: 'array', items: { type: 'string' } },
          key: { type: 'string' },
          type: { type: 'string', enum: ['public', 'private', 'temp'] }
        },
        required: ['$ref']
      },

      // ── Entity billing scope ──────────────────────────────────────
      entity_field: {
        type: 'string',
        format: 'column-ref',
        description: 'Column on the trigger table that holds (or references) the entity_id for billing scope. Forwarded to the composed JobTrigger.'
      },
      entity_lookup: {
        type: 'object',
        description: 'FK lookup configuration for resolving entity_id through a related table. Forwarded to the composed JobTrigger.',
        properties: {
          obj_table: { type: 'string', description: 'Name of the related table to look up entity_id from' },
          obj_schema: { type: 'string', description: 'Schema of the related table (user-facing name, optional)' },
          obj_field: { type: 'string', format: 'column-ref', description: 'Column on the related table that holds the entity_id' }
        },
        required: ['obj_table', 'obj_field']
      },

      // ── Extraction config (optional — enables extract mode) ────────
      extraction: {
        type: 'object',
        description:
          'Text extraction configuration. When present, the node composes ProcessExtraction ' +
          '(output fields, MIME-conditional trigger on queue extraction with 5 attempts, and ' +
          'on a storage files table the <files>_write_extraction writer) and configures ' +
          'SearchVector with the text field as source_fields + stale tracking. When absent, ' +
          'the node operates in direct mode (single vector per file, no text extraction).',
        properties: {
          text_field: {
            type: 'string',
            format: 'column-ref',
            description: 'Field to store extracted text/markdown',
            default: 'extracted_text'
          },
          metadata_field: {
            type: 'string',
            format: 'column-ref',
            description: 'JSONB field for extraction metadata (page count, language, etc.)',
            default: 'extracted_metadata'
          },
          routes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                mime_patterns: { type: 'array', items: { type: 'string' }, minItems: 1 },
                task_identifier: { type: 'string', format: 'function-ref' }
              },
              required: ['mime_patterns', 'task_identifier']
            },
            description:
              'MIME types sent to another extraction function, as ProcessExtraction.routes: ' +
              'the first matching route takes a file, and the node\'s own mime_patterns and task take the rest.'
          }
        }
      },

      // ── Chunking (enabled by default in extract mode) ──────────────
      include_chunks: {
        type: 'boolean',
        description:
          'Whether to create a chunks table via ProcessChunks. Defaults to true ' +
          'when extraction is provided, false in direct mode. Set explicitly ' +
          'to override.',
      },
      chunks: {
        type: 'object',
        description:
          'Chunking configuration passed through to ProcessChunks. When ' +
          'include_chunks is true (or defaults to true in extract mode), these ' +
          'params configure the chunks table, embedding dimensions, strategy, etc.',
        default: {},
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
            enum: ['fixed', 'sentence', 'paragraph', 'semantic'],
            description: 'Strategy for splitting text into chunks',
            default: 'paragraph'
          },
          metadata_fields: {
            type: 'array',
            items: { type: 'string' },
            description: 'Field names from parent to copy into chunk metadata'
          },
          search_indexes: {
            type: 'array',
            items: { type: 'string', enum: ['fulltext', 'bm25', 'trigram'] },
            description:
              'Text search indexes to create on the chunks content column. ' +
              'Omit to mirror the parent table\'s text search indexes. ' +
              'Set explicitly to override.'
          },
          enqueue_chunking_job: {
            type: 'boolean',
            description: 'Whether to auto-enqueue a chunking job on insert/update',
            default: true
          },
          chunking_task_name: {
            type: 'string',
            format: 'function-ref',
            description: 'Task identifier for the chunking job queue',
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
    'composition',
    'jobs',
    'multimodal',
    'files'
  ]
};

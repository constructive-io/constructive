import type { NodeTypeDefinition } from '../types';

export const DataFileRef: NodeTypeDefinition = {
  name: 'DataFileRef',
  slug: 'data_file_ref',
  category: 'data',
  display_name: 'File Reference',
  description:
    'Registers an existing upload, image or attachment column as a managed reference to a files row: it records which ' +
    'storage module the file lives in and which bucket an upload resolves to, and the backend generates the sync trigger ' +
    'and the GC index from that. The column must be declared in fields[] first; the node creates no column.',
  parameter_schema: {
    type: 'object',
    required: ['field'],
    properties: {
      field: {
        type: 'string',
        format: 'column-ref',
        pattern: '\\S',
        description: 'The upload, image or attachment column to register'
      },
      storage: {
        type: 'object',
        description:
          'The storage module the file lives in, selected by its scope and/or key; every key given must match exactly one module. ' +
          'When omitted, the table\'s scope column decides, and a table with no scope column uses the app\'s storage.',
        properties: {
          scope: {
            type: 'string',
            pattern: '\\S',
            description: 'Scope of the storage module, e.g. "app", "org" or an entity type\'s scope'
          },
          key: {
            type: 'string',
            pattern: '\\S',
            description: 'Key of the storage module, for a scope with more than one'
          }
        },
        minProperties: 1,
        additionalProperties: false
      },
      bucket: {
        type: 'string',
        pattern: '\\S',
        description: 'Key of the bucket an upload resolves to. Set this or bucket_tags, not both.'
      },
      bucket_tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'Tags of the bucket an upload resolves to. Set this or bucket, not both.'
      },
      is_public: {
        type: 'boolean',
        description:
          'With no bucket named, picks the default public (true) or private (false) bucket; with a bucket named, ' +
          'asserts that bucket is public or private. Omitted, the bucket alone decides.'
      },
      enforce_fk: {
        type: 'boolean',
        const: false,
        description: 'Strict mode: a real foreign key beside the column. Not implemented yet, so the backend refuses true.',
        default: false
      }
    },
    not: { required: ['bucket', 'bucket_tags'] }
  },
  tags: [
    'storage',
    'files',
    'schema'
  ]
};

import type { NodeTypeDefinition } from '../types';

export const DataDenormalized: NodeTypeDefinition = {
  name: 'DataDenormalized',
  slug: 'data_denormalized',
  category: 'data',
  display_name: 'Denormalized Field',
  description: 'Copies selected values from a referenced row when a row is created. If configured to track reference changes, the copied values are refreshed when the foreign key changes, allowing queries and policies to use the values locally.',
  parameter_schema: {
    type: 'object',
    properties: {
      field: {
        type: 'string',
        format: 'column-ref',
        description: 'FK field on this table that references the parent row (e.g. view_id)'
      },
      set_fields: {
        type: 'array',
        items: {
          type: 'string',
          format: 'column-ref'
        },
        description: 'Field names on this table to be populated from the parent (e.g. ["database_id"])'
      },
      ref_field: {
        type: 'string',
        format: 'column-ref',
        description: 'Field on the parent table that is the FK target (e.g. id)'
      },
      ref_fields: {
        type: 'array',
        items: {
          type: 'string',
          format: 'column-ref'
        },
        description: 'Field names on the parent table to copy from (e.g. ["database_id"])'
      },
      use_updates: {
        type: 'boolean',
        description: 'If true, refreshes the copied values when the foreign key changes',
        default: true
      },
      update_defaults: {
        type: 'boolean',
        description: 'If true, gives set_fields a nil UUID default so callers can omit them',
        default: true
      },
      func_name: {
        type: 'string',
        description: 'Custom function name suffix (defaults to the FK field name)'
      },
      func_order: {
        type: 'integer',
        description: 'Trigger ordering (0-padded). Lower numbers fire first',
        default: 0
      }
    },
    required: [
      'field',
      'set_fields',
      'ref_field',
      'ref_fields'
    ]
  },
  tags: [
    'trigger',
    'denormalization',
    'schema'
  ]
};

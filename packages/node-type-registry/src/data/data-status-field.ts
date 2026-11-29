import type { NodeTypeDefinition } from '../types';

export const DataStatusField: NodeTypeDefinition = {
  name: 'DataStatusField',
  slug: 'data_status_field',
  category: 'data',
  display_name: 'Status Field',
  description: 'Adds a status column with B-tree index for efficient equality filtering and sorting. Optionally constrains values via CHECK constraint when allowed_values is provided.',
  parameter_schema: {
    type: 'object',
    properties: {
      field_name: {
        type: 'string',
        format: 'column-ref',
        description: 'Column name for the status field',
        default: 'status'
      },
      type: {
        type: 'object',
        description: 'Column type as a FieldType object',
        'x-codegen-type': 'FieldType',
        default: { name: 'text' }
      },
      default_value: {
        type: 'object',
        description: 'Default value as a FieldDefault object (e.g., { value: "active" })',
        'x-codegen-type': 'FieldDefault'
      },
      is_required: {
        type: 'boolean',
        description: 'Whether the column has a NOT NULL constraint',
        default: true
      },
      allowed_values: {
        type: 'array',
        items: {
          type: 'string'
        },
        description: 'If provided, creates a CHECK constraint restricting the column to these values'
      }
    }
  },
  tags: [
    'status',
    'schema'
  ]
};

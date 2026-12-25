import type { NodeTypeDefinition } from '../types';

export const DataCompositeField: NodeTypeDefinition = {
  name: 'DataCompositeField',
  slug: 'data_composite_field',
  category: 'data',
  display_name: 'Composite Field',
  description: 'Creates a derived text field that combines the selected source fields and stays up to date when they change. Use it for a unified text representation for search or embeddings.',
  parameter_schema: {
    type: 'object',
    properties: {
      target: {
        type: 'string',
        format: 'column-ref',
        description: 'Name of the derived text field to create',
        default: 'embedding_text'
      },
      source_fields: {
        type: 'array',
        items: {
          type: 'string',
          format: 'column-ref'
        },
        description: 'Array of source field names to concatenate into the target field'
      },
      format: {
        type: 'string',
        enum: ['labeled', 'plain'],
        description: "Output format: 'labeled' (field_name: value) or 'plain' (values only)",
        default: 'labeled'
      }
    },
    required: [
      'source_fields'
    ]
  },
  tags: [
    'transform',
    'behavior'
  ]
};

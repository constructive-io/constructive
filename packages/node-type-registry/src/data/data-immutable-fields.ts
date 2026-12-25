import type { NodeTypeDefinition } from '../types';

export const DataImmutableFields: NodeTypeDefinition = {
  name: 'DataImmutableFields',
  slug: 'data_immutable_fields',
  category: 'data',
  display_name: 'Immutable Fields',
  description: 'Prevents changes to the selected fields once a row has been created.',
  parameter_schema: {
    type: 'object',
    properties: {
      fields: {
        type: 'array',
        items: {
          type: 'string',
          format: 'column-ref'
        },
        description: 'Field names that cannot be modified after INSERT (e.g. ["key", "bucket_id", "owner_id"])'
      }
    },
    required: [
      'fields'
    ]
  },
  tags: [
    'trigger',
    'constraint',
    'schema'
  ]
};

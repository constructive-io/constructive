import type { NodeTypeDefinition } from '../types';

export const DataOwnedFields: NodeTypeDefinition = {
  name: 'DataOwnedFields',
  slug: 'data_owned_fields',
  category: 'data',
  display_name: 'Owned Fields',
  description: 'Lets only the owner modify the selected fields of a shared row. An attempt by another user to change those fields fails with OWNED_PROPS.',
  parameter_schema: {
    type: 'object',
    properties: {
      role_key_field_name: {
        type: 'string',
        format: 'column-ref',
        description: 'Name of the field identifying the owner (e.g. sender_id)'
      },
      protected_field_names: {
        type: 'array',
        items: {
          type: 'string',
          format: 'column-ref'
        },
        description: 'Names of fields only this owner can modify'
      }
    },
    required: [
      'role_key_field_name',
      'protected_field_names'
    ]
  },
  tags: [
    'ownership',
    'constraint',
    'behavior'
  ]
};

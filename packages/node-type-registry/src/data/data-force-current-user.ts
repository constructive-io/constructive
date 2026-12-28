import type { NodeTypeDefinition } from '../types';

export const DataForceCurrentUser: NodeTypeDefinition = {
  name: 'DataForceCurrentUser',
  slug: 'data_force_current_user',
  category: 'data',
  display_name: 'Force Current User',
  description: 'Sets the selected field to the current user when a row is created, regardless of the value supplied by the client.',
  parameter_schema: {
    type: 'object',
    properties: {
      field_name: {
        type: 'string',
        format: 'column-ref',
        description: 'Name of the field that records the current user',
        default: 'actor_id'
      }
    }
  },
  tags: [
    'trigger',
    'security',
    'schema'
  ]
};

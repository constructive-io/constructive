import type { NodeTypeDefinition } from '../types';

export const DataRealtime: NodeTypeDefinition = {
  name: 'DataRealtime',
  slug: 'data_realtime',
  category: 'data',
  display_name: 'Realtime Subscriptions',
  description:
    'Lets subscribers receive changes for the selected operations, subject to the source table\'s read permissions.',
  parameter_schema: {
    type: 'object',
    properties: {
      operations: {
        type: 'array',
        items: {
          type: 'string',
          enum: ['INSERT', 'UPDATE', 'DELETE']
        },
        description:
          'Which operations subscribers can receive changes for',
        default: ['INSERT', 'UPDATE', 'DELETE']
      },
      subscriber_table_name: {
        type: 'string',
        description:
          'Custom name for the subscriber table (defaults to {source_table}_subscriber)'
      },
      ephemeral: {
        type: 'boolean',
        description:
          'When true, events are delivered live without ' +
          'retaining a history. Ideal for high-frequency ephemeral ' +
          'signals (e.g. cursor positions, live indicators) where ' +
          'persistence is unnecessary. Subscriber table and RLS ' +
          'policies are still created for access control.',
        default: false
      }
    }
  },
  tags: ['realtime', 'subscriptions', 'triggers']
};

import type { NodeTypeDefinition } from '../types';

export const LimitWarningCounter: NodeTypeDefinition = {
  name: 'LimitWarningCounter',
  slug: 'limit_warning_counter',
  category: 'limit_warning',
  display_name: 'Warning Counter',
  description:
    'Queues a warning job the first time an actor’s usage reaches a configured threshold. Each warning is sent at most once per actor. Requires limits_module with warnings enabled.',
  parameter_schema: {
    type: 'object',
    properties: {
      limit_name: {
        type: 'string',
        description:
          'Name of the limit to watch (must match a limit_warnings.name entry, e.g. "projects", "members")',
      },
      scope: {
        type: 'string',
        description:
          'Membership type whose limits apply. Use any configured type supported by the database.',
        default: 'app',
      },
      actor_field: {
        type: 'string',
        format: 'column-ref',
        description:
          'Column on the target table that holds the actor id for limit lookup',
        default: 'owner_id',
      },
      entity_field: {
        type: 'string',
        format: 'column-ref',
        description:
          'Column on the target table that holds (or references) the entity id. When provided, entity_id is included in the job payload and dedup state. For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup.',
      },
      entity_lookup: {
        type: 'object',
        description:
          'FK lookup configuration for resolving entity_id through a related table. Used when entity_field is a FK (e.g., channel_id) rather than a direct entity_id. All fields must belong to the same database.',
        properties: {
          obj_table: {
            type: 'string',
            description:
              'Name of the related table to look up entity_id from (e.g., "channels"). Required.',
          },
          obj_schema: {
            type: 'string',
            description:
              'Schema of the related table (user-facing name, e.g., "public"). Optional — if omitted, resolved by table name within the same database_id (raises error if ambiguous).',
          },
          obj_field: {
            type: 'string',
            description:
              'Column on the related table that holds the entity_id (e.g., "entity_id"). Required.',
          },
        },
        required: ['obj_table', 'obj_field'],
      },
    },
    required: ['limit_name'],
  },
  tags: ['limits', 'triggers', 'warning', 'notifications'],
};

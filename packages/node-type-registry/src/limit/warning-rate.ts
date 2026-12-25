import type { NodeTypeDefinition } from '../types';

export const LimitWarningRate: NodeTypeDefinition = {
  name: 'LimitWarningRate',
  slug: 'limit_warning_rate',
  category: 'limit_warning',
  display_name: 'Warning Rate Limit',
  description:
    'Queues a warning job the first time an actor’s request count in the active sliding window reaches a configured threshold. Each warning is sent at most once per actor. Requires limits_module with warnings enabled and rate_limit_meters_module.',
  parameter_schema: {
    type: 'object',
    properties: {
      meter_slug: {
        type: 'string',
        description:
          'Slug of the billing meter to check rate limits against (must match a meters table entry)',
      },
      scope: {
        type: 'string',
        description:
          'Membership type whose limits apply. Use any configured type supported by the database.',
        default: 'app',
      },
      entity_field: {
        type: 'string',
        format: 'column-ref',
        description:
          'Column on the target table that holds (or references) the entity id for rate limit lookup. For direct entity_id columns, just set this field. For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup.',
        default: 'entity_id',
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
      actor_field: {
        type: 'string',
        format: 'column-ref',
        description:
          'Column on the target table that holds the actor id for rate limit lookup',
        default: 'owner_id',
      },
    },
    required: ['meter_slug'],
  },
  tags: ['rate-limits', 'triggers', 'warning', 'notifications', 'metering'],
};

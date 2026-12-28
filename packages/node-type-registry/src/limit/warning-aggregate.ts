import type { NodeTypeDefinition } from '../types';

export const LimitWarningAggregate: NodeTypeDefinition = {
  name: 'LimitWarningAggregate',
  slug: 'limit_warning_aggregate',
  category: 'limit_warning',
  display_name: 'Warning Aggregate',
  description:
    'Queues a warning job the first time an entity’s aggregate usage reaches a configured threshold for an actor. Each warning is sent at most once per actor and entity. Requires limits_module with warnings and aggregate limits enabled.',
  parameter_schema: {
    type: 'object',
    properties: {
      limit_name: {
        type: 'string',
        description:
          'Name of the aggregate limit to watch (must match a limit_warnings.name entry, e.g. "databases", "members")',
      },
      scope: {
        type: 'string',
        description:
          'Membership type whose limits apply. Use any configured type supported by the database.',
        default: 'org',
      },
      entity_field: {
        type: 'string',
        format: 'column-ref',
        description:
          'Column on the target table that holds (or references) the entity id for aggregate limit lookup. For direct entity_id columns, just set this field. For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup.',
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
    },
    required: ['limit_name'],
  },
  tags: ['limits', 'triggers', 'aggregates', 'warning', 'notifications'],
};

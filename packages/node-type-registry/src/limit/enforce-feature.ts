import { conditionDefs, conditionProperties } from '../conditions';
import type { NodeTypeDefinition } from '../types';

export const LimitEnforceFeature: NodeTypeDefinition = {
  name: 'LimitEnforceFeature',
  slug: 'limit_enforce_feature',
  category: 'limit_enforce',
  display_name: 'Enforce Feature Flag',
  description:
    'Allows selected writes only when the named feature is enabled. An entity override takes precedence over the scope default; if neither is set, the feature is disabled. Include updates if an existing row can enter the gated state, and use conditions to restrict the gate to matching rows.',
  parameter_schema: {
    type: 'object',
    $defs: conditionDefs,
    properties: {
      feature_name: {
        type: 'string',
        description:
          'Cap name representing this feature (must match a limit_caps_defaults entry with max=0 or max=1)',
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
          'Column on the target table that holds (or references) the entity id for per-entity cap lookups (only used for org scope). For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup.',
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
      events: {
        type: 'array',
        items: {
          type: 'string',
          enum: ['INSERT', 'UPDATE'],
        },
        description:
          'Which DML events the cap gates. UPDATE is required when a row can reach the gated state after creation (e.g. a discriminator flipped from an ungated value to a gated one). DELETE is not supported: a cap answers whether a row may exist.',
        default: ['INSERT'],
      },
      conditions: {
        ...conditionProperties.conditions,
        description:
          'Compound conditions that restrict the feature gate to matching rows (e.g. only the rows a customer authors on a table the platform also writes). Accepts a single leaf condition, an array of conditions (implicitly AND), or a nested combinator tree ({AND: [...], OR: [...], NOT: {...}}). Each leaf is {field, op, value?, row?, ref?}. Column types are resolved automatically from the table schema.',
      },
    },
    required: ['feature_name'],
  },
  tags: ['limits', 'triggers', 'feature-flags', 'enforce', 'caps'],
};

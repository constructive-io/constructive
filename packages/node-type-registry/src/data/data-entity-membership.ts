import type { NodeTypeDefinition } from '../types';

export const DataEntityMembership: NodeTypeDefinition = {
  name: 'DataEntityMembership',
  slug: 'data_entity_membership',
  category: 'data',
  display_name: 'Entity Membership',
  description: 'Adds entity reference for organization/group scoping. Enables AuthzEntityMembership, AuthzMembership, AuthzOrgHierarchy authorization.',
  parameter_schema: {
    type: 'object',
    properties: {
      entity_field_name: {
        type: 'string',
        format: 'column-ref',
        description: 'Column name for entity ID',
        default: 'entity_id'
      },
      include_id: {
        type: 'boolean',
        description: 'If true, also adds a UUID primary key column with auto-generation',
        default: true
      },
      include_user_fk: {
        type: 'boolean',
        description: "If true, adds a foreign key constraint from entity_id to the entity type's table: the users table, or the table of the type named by entity_type. A column that already has a foreign key keeps it.",
        default: true
      },
      create_index: {
        type: 'boolean',
        description: 'If true, creates a B-tree index on the entity column',
        default: true
      },
      entity_type: {
        type: 'string',
        description: "Membership scope of a provisioned entity type (e.g. 'data_room') whose own table the entity column references. Omit for scopes whose entities are users (e.g. 'org')."
      }
    }
  },
  tags: [
    'membership',
    'schema'
  ]
};

import type { NodeTypeDefinition } from '../types';

export const DataCapabilities: NodeTypeDefinition = {
  name: 'DataCapabilities',
  slug: 'data_capabilities',
  category: 'data',
  display_name: 'Row Capabilities',
  description: 'Requires the specified capabilities to access a row through an AuthzEntityMembership policy configured with mask_column. These requirements only narrow access; they never grant access to a non-member. By default a row requires no additional capabilities. Writers can require only capabilities they hold in direct mode; in derived mode a row inherits its requirements from its classification.',
  parameter_schema: {
    type: 'object',
    properties: {
      field: {
        type: 'string',
        format: 'column-ref',
        description: 'Name of the bit(n) mask column to create on this table.',
        default: 'required_capabilities'
      },
      capabilities: {
        type: 'object',
        description: 'Selector for the capabilities module whose bit numbering the mask is measured in, e.g. {"scope": "org"}. Every key given must match exactly one module; none or several raises naming the candidates. Required only when the database has more than one.',
        properties: {
          scope: {
            type: 'string',
            description: 'Scope the module is installed at ("app", "org", or an entity type prefix).'
          },
          prefix: {
            type: 'string',
            description: 'Table prefix of the module instance; rarely needed since prefix follows scope.'
          }
        },
        additionalProperties: false
      },
      default: {
        type: 'array',
        items: {
          type: 'string'
        },
        description: 'Capabilities required by default. Omit to require no additional capabilities.'
      },
      mode: {
        type: 'string',
        enum: ['direct', 'derived'],
        description: 'In "direct" mode, writers can require only capabilities they hold. In "derived" mode, requirements come from the row named by from_column and cannot be set through mutations.',
        default: 'direct'
      },
      from_column: {
        type: 'string',
        format: 'column-ref',
        description: 'Derived mode only: the column on this table naming the mapping row to copy the mask from (e.g. classification_id).'
      },
      mapping_table: {
        type: 'string',
        description: 'Derived mode only: table holding one mask per class (e.g. document_classifications).'
      },
      mapping_key: {
        type: 'string',
        format: 'column-ref',
        description: 'Derived mode only: column on the mapping table that from_column matches.',
        default: 'id'
      },
      mapping_column: {
        type: 'string',
        format: 'column-ref',
        description: "Derived mode only: the mapping table's own bit(n) mask column. Created when absent, so a classification table needs no DataCapabilities declaration of its own. Defaults to the same name as field."
      },
      subset_guard: {
        type: 'boolean',
        description: 'Direct mode only: refuse a write requiring bits the writer does not hold, so nobody can lock a row away from everyone including themselves. Off is for trusted-writer tables only.',
        default: true
      },
      entity_field: {
        type: 'string',
        format: 'column-ref',
        description: "Direct mode only: the entity column the subset guard's membership check reads.",
        default: 'entity_id'
      }
    }
  },
  tags: [
    'capabilities',
    'authz',
    'rls',
    'schema'
  ]
};

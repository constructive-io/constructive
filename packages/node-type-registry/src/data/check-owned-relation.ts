import type { NodeTypeDefinition } from '../types';

export const CheckOwnedRelation: NodeTypeDefinition = {
  name: 'CheckOwnedRelation',
  slug: 'check_owned_relation',
  category: 'check',
  display_name: 'Check Owned Relation',
  description:
    'Declares that typed pointer columns may only reference rows owned by the same scope owner as the referencing row (and optionally satisfying target-row conditions). Supports two proof modes: "catalog" (default), proving ownership through a link table carrying (owner_scope, owner_key), and "direct", proving ownership and target conditions directly against the target table (e.g. metaschema_public.* catalog pointers or cross-tier tables) via BEFORE INSERT and BEFORE UPDATE (WHEN DISTINCT) triggers.',
  parameter_schema: {
    type: 'object',
    properties: {
      proof_mode: {
        type: 'string',
        enum: ['catalog', 'direct'],
        description:
          'How pointer admissibility is proven: "catalog" (default) resolves through a registered link table; "direct" queries the target table directly with optional scope-key equality and target_conditions',
        default: 'catalog'
      },
      link_schema_name: {
        type: 'string',
        description:
          'Schema holding the link tables the ownership is proven through (required in catalog mode)'
      },
      owner_scope: {
        type: 'string',
        description:
          "Scope that owns the referencing rows; matched against the link row's owner_scope in catalog mode (e.g. database, platform)"
      },
      owner_key_field_name: {
        type: 'string',
        format: 'column-ref',
        description:
          "Column on the referencing table carrying its scope key, matched against the link row's owner_key (catalog mode) or target_scope_field_name (direct mode). NULL for a global scope"
      },
      allow_system: {
        type: 'boolean',
        description:
          "Direct mode only: when true, jwt_public.current_role_type() = 'system' bypasses the guard (e.g. internal provisioning linking private schemas)",
        default: false
      },
      pointers: {
        type: 'array',
        description:
          'Typed pointer columns to guard, each resolved through its link table (catalog mode) or target table (direct mode)',
        items: {
          type: 'object',
          properties: {
            field_name: {
              type: 'string',
              format: 'column-ref',
              description: 'Pointer column on the referencing table'
            },
            link_table_name: {
              type: 'string',
              description:
                'Catalog mode: link table in link_schema_name whose ids this column points at'
            },
            target_type_field_name: {
              type: 'string',
              description:
                'Catalog mode: optional link column additionally restricted regardless of ownership (e.g. a bucket type)'
            },
            target_type_value: {
              type: 'string',
              description: 'Catalog mode: value target_type_field_name must equal'
            },
            allow_owner_tier: {
              type: 'boolean',
              description:
                "Catalog mode: admit the same database's global-scope rows (app/platform, ownerless by construction) for this column",
              default: false
            },
            allow_frame_chain: {
              type: 'boolean',
              description:
                "Catalog mode: admit rows owned by any frame on the referencing row's own scope-frame chain. Requires owner_key_field_name",
              default: false
            },
            target_schema_name: {
              type: 'string',
              description:
                'Direct mode: schema of the target table (e.g. metaschema_public or a registered schema)'
            },
            target_table_name: {
              type: 'string',
              description:
                'Direct mode: name of the target table (e.g. schema, table, function, field, or a registered table)'
            },
            target_key_field_name: {
              type: 'string',
              description:
                'Direct mode: key column on the target table matched against NEW.<field_name> (default: id)',
              default: 'id'
            },
            target_scope_field_name: {
              type: 'string',
              description:
                'Direct mode: optional scope column on the target table matched against NEW.<owner_key_field_name> (requires owner_key_field_name)'
            },
            target_conditions: {
              description:
                'Direct mode: optional condition tree over the target row (alias t), compiled via build_condition_expr (e.g. [{"field":"is_public","op":"=","value":true},{"field":"api_exposure","op":"=","value":"exposable"}])'
            }
          },
          required: ['field_name']
        }
      },
      arity: {
        type: 'string',
        enum: ['exactly_one', 'all', 'any'],
        description:
          'How many pointers a row must set: exactly_one for a polymorphic target (route → api OR site OR bucket), all for a junction/join row of a has-and-belongs-to-many relation (and for a mandatory belongs-to), any for optional pointers that are only checked when set',
        default: 'exactly_one'
      },
      required_error: {
        type: 'string',
        description: 'Error code raised when the arity rule over the pointers is violated',
        default: 'OWNED_RELATION_TARGET_REQUIRED'
      },
      denied_error: {
        type: 'string',
        description:
          'Error code raised when the target is not owned by the referencing row owner or fails target_conditions',
        default: 'OWNED_RELATION_TARGET_NOT_OWNED'
      },
      trigger_function_schema: {
        type: 'string',
        description: 'Schema the guard trigger function is created in; defaults to the table schema'
      },
      trigger_function_name: {
        type: 'string',
        description:
          'Guard trigger function name; defaults to tg_<table>_owned_relation_guard'
      },
      trigger_name: {
        type: 'string',
        description: 'Guard trigger name; defaults to <table>_owned_relation_guard'
      }
    },
    required: ['pointers']
  },
  tags: [
    'check',
    'validation',
    'ownership',
    'relation',
    'trigger'
  ]
};

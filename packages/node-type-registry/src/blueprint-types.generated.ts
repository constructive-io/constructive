// GENERATED FILE — DO NOT EDIT
/* eslint-disable @typescript-eslint/no-empty-object-type */
//
// Regenerate with:
//   cd packages/node-type-registry && pnpm generate:types
//
// These types match the JSONB shape expected by construct_blueprint().
// All field names are snake_case to match the SQL convention.

import type { FieldDefault, FieldType } from './types';
/**
 * ===========================================================================
 * Shared recursive types
 * ===========================================================================
 */
;
/** Recursive condition type for compound trigger WHEN clauses. Leaf conditions specify {field, op, value?, row?, ref?}. Combinators nest via AND, OR, NOT. */
export interface TriggerCondition {
  /** Column name (validated against the table). */
  field?: string;
  /** Comparison operator. */
  op?: '=' | '!=' | '>' | '<' | '>=' | '<=' | 'LIKE' | 'NOT LIKE' | 'IS NULL' | 'IS NOT NULL' | 'IS DISTINCT FROM';
  /** Comparison value. Type is resolved from the column definition. */
  value?: any;
  /** Row reference (default: NEW). */
  row?: 'NEW' | 'OLD';
  /** Column reference for field-to-field comparison (alternative to value). */
  ref?: {
    field?: string;
    row?: 'NEW' | 'OLD';
  };
  /** Array of conditions combined with AND. */
  AND?: TriggerCondition[];
  /** Array of conditions combined with OR. */
  OR?: TriggerCondition[];
  /** Negated condition. */
  NOT?: TriggerCondition;
}
/**
 * ===========================================================================
 * Check node type parameters
 * ===========================================================================
 */
;
/** Adds a CHECK constraint that validates a column value is greater than a threshold (single-column: column > value) or that one column is greater than another (cross-column: columns[0] > columns[1]). Compiled via AST helpers. */
export interface CheckGreaterThanParams {
  /* Single column to compare against value (mutually exclusive with columns) */
  column?: string;
  /* Threshold value for single-column comparison (column > value) */
  value?: number;
  /* Two columns for cross-column comparison (columns[0] > columns[1]) */
  columns?: string[];
}
/** Adds a CHECK constraint that validates a column value is less than a threshold (single-column: column < value) or that one column is less than another (cross-column: columns[0] < columns[1]). Compiled via AST helpers. */
export interface CheckLessThanParams {
  /* Single column to compare against value (mutually exclusive with columns) */
  column?: string;
  /* Threshold value for single-column comparison (column < value) */
  value?: number;
  /* Two columns for cross-column comparison (columns[0] < columns[1]) */
  columns?: string[];
}
/** Adds a CHECK constraint that validates two columns are not equal (columns[0] != columns[1]). Useful for preventing self-referencing rows. Compiled via AST helpers. */
export interface CheckNotEqualParams {
  /* Two columns that must not be equal */
  columns: string[];
}
/** Adds a CHECK constraint that validates a column value is one of an allowed set (e.g. tier IN ('free', 'paid', 'custom')). Compiled to column = ANY(ARRAY[...]) via AST helpers. */
export interface CheckOneOfParams {
  /* Column to validate against the allowed values */
  column: string;
  /* Array of allowed values for the column */
  values: string[];
}
/** Declares that typed pointer columns may only reference rows owned by the same scope owner as the referencing row (and optionally satisfying target-row conditions). Supports two proof modes: "catalog" (default), proving ownership through a link table carrying (owner_scope, owner_key), and "direct", proving ownership and target conditions directly against the target table (e.g. metaschema_public.* catalog pointers or cross-tier tables) via BEFORE INSERT and BEFORE UPDATE (WHEN DISTINCT) triggers. */
export interface CheckOwnedRelationParams {
  /* How pointer admissibility is proven: "catalog" (default) resolves through a registered link table; "direct" queries the target table directly with optional scope-key equality and target_conditions */
  proof_mode?: 'catalog' | 'direct';
  /* Schema holding the link tables the ownership is proven through (required in catalog mode) */
  link_schema_name?: string;
  /* Scope that owns the referencing rows; matched against the link row's owner_scope in catalog mode (e.g. database, platform) */
  owner_scope?: string;
  /* Column on the referencing table carrying its scope key, matched against the link row's owner_key (catalog mode) or target_scope_field_name (direct mode). NULL for a global scope */
  owner_key_field_name?: string;
  /* Direct mode only: when true, jwt_public.current_role_type() = 'system' bypasses the guard (e.g. internal provisioning linking private schemas) */
  allow_system?: boolean;
  /* Typed pointer columns to guard, each resolved through its link table (catalog mode) or target table (direct mode) */
  pointers: {
    /* Pointer column on the referencing table */field_name: string;
    /* Catalog mode: link table in link_schema_name whose ids this column points at */link_table_name?: string;
    /* Catalog mode: optional link column additionally restricted regardless of ownership (e.g. a bucket type) */target_type_field_name?: string;
    /* Catalog mode: value target_type_field_name must equal */target_type_value?: string;
    /* Catalog mode: admit the same database's global-scope rows (app/platform, ownerless by construction) for this column */allow_owner_tier?: boolean;
    /* Catalog mode: admit rows owned by any frame on the referencing row's own scope-frame chain. Requires owner_key_field_name */allow_frame_chain?: boolean;
    /* Direct mode: schema of the target table (e.g. metaschema_public or a registered schema) */target_schema_name?: string;
    /* Direct mode: name of the target table (e.g. schema, table, function, field, or a registered table) */target_table_name?: string;
    /* Direct mode: key column on the target table matched against NEW.<field_name> (default: id) */target_key_field_name?: string;
    /* Direct mode: optional scope column on the target table matched against NEW.<owner_key_field_name> (requires owner_key_field_name) */target_scope_field_name?: string;
    /* Direct mode: optional condition tree over the target row (alias t), compiled via build_condition_expr (e.g. [{"field":"is_public","op":"=","value":true},{"field":"api_exposure","op":"=","value":"exposable"}]) */target_conditions?: any;
  }[];
  /* How many pointers a row must set: exactly_one for a polymorphic target (route → api OR site OR bucket), all for a junction/join row of a has-and-belongs-to-many relation (and for a mandatory belongs-to), any for optional pointers that are only checked when set */
  arity?: 'exactly_one' | 'all' | 'any';
  /* Error code raised when the arity rule over the pointers is violated */
  required_error?: string;
  /* Error code raised when the target is not owned by the referencing row owner or fails target_conditions */
  denied_error?: string;
  /* Schema the guard trigger function is created in; defaults to the table schema */
  trigger_function_schema?: string;
  /* Guard trigger function name; defaults to tg_<table>_owned_relation_guard */
  trigger_function_name?: string;
  /* Guard trigger name; defaults to <table>_owned_relation_guard */
  trigger_name?: string;
}
/** Adds a CHECK constraint on how many of a set of nullable columns are set: at_least_one, exactly_one, at_most_one, or all_or_none. Use it for a row that must point at one of several parents (client OR job OR workflow) through real foreign keys. Compiled to num_nonnulls(...) via AST helpers. */
export interface CheckPresenceParams {
  /* Nullable columns the rule counts */
  columns: string[];
  /* How many of the columns a row must set */
  arity: 'at_least_one' | 'exactly_one' | 'at_most_one' | 'all_or_none';
}
/**
 * ===========================================================================
 * Data node type parameters
 * ===========================================================================
 */
;
/** Adds user-reversible archive support with is_archived boolean and archived_at timestamp, plus a partial index for efficient active-row queries. */
export interface DataArchivableParams {
  /* Column name for the archive boolean flag */
  is_archived_field?: string;
  /* Column name for the archive timestamp */
  archived_at_field?: string;
  /* If true, also adds a UUID primary key column with auto-generation */
  include_id?: boolean;
}
/** Enables bulk mutation smart tags on a table. When provisioned, adds @behavior tags for the selected bulk operations (insert, upsert, update, delete). Requires the graphile-bulk-mutations plugin. */
export interface DataBulkParams {
  /* Enable bulk insert (+bulkInsert) */
  insert?: boolean;
  /* Enable bulk upsert (+bulkUpsert) */
  upsert?: boolean;
  /* Enable bulk update (+bulkUpdate) */
  update?: boolean;
  /* Enable bulk delete (+bulkDelete) */
  delete?: boolean;
}
/** Per-row required permissions. A profile compiles a person to bits so no policy joins a profiles table; this compiles a row to bits so no policy joins a grant table either — the row stores which permissions are required, and an AuthzEntityMembership policy with mask_column checks that the user has all of them. The mask only narrows: it takes access away from someone membership already lets in, and never grants access to a non-member. Zero requires nothing, which is what an unclassified row defaults to. In direct mode the writer sets the mask and the subset guard bounds it to bits the writer holds; in derived mode it is copied from a mapping row (classification -> mask) by generated triggers, so authors edit one classification instead of every document. */
export interface DataCapabilitiesParams {
  /* Name of the bit(n) mask column to create on this table. */
  field?: string;
  /* Selector for the capabilities module whose bit numbering the mask is measured in, e.g. {"scope": "org"}. Every key given must match exactly one module; none or several raises naming the candidates. Required only when the database has more than one. */
  capabilities?: {
    /* Scope the module is installed at ("app", "org", or an entity type prefix). */scope?: string;
    /* Table prefix of the module instance; rarely needed since prefix follows scope. */prefix?: string;
  };
  /* Capability names every row requires unless told otherwise, resolved to a literal mask and baked into the column default. Omitted means a zero mask: requires nothing. */
  default?: string[];
  /* Who writes the mask: "direct" the writer, bounded by the subset guard; "derived" the mapping row named by from_column, stamped by generated triggers and hidden from mutations. */
  mode?: 'direct' | 'derived';
  /* Derived mode only: the column on this table naming the mapping row to copy the mask from (e.g. classification_id). */
  from_column?: string;
  /* Derived mode only: table holding one mask per class (e.g. document_classifications). */
  mapping_table?: string;
  /* Derived mode only: column on the mapping table that from_column matches. */
  mapping_key?: string;
  /* Derived mode only: the mapping table's own bit(n) mask column. Created when absent, so a classification table needs no DataCapabilities declaration of its own. Defaults to the same name as field. */
  mapping_column?: string;
  /* Direct mode only: refuse a write requiring bits the writer does not hold, so nobody can lock a row away from everyone including themselves. Off is for trusted-writer tables only. */
  subset_guard?: boolean;
  /* Direct mode only: the entity column the subset guard's membership check reads. */
  entity_field?: string;
}
/** Creates a derived text field that automatically concatenates multiple source fields via BEFORE INSERT/UPDATE triggers. Used to produce a unified text representation (e.g., embedding_text) from multiple columns on a table. The trigger fires with '_000' prefix to run before Search* triggers alphabetically. */
export interface DataCompositeFieldParams {
  /* Name of the derived text field to create */
  target?: string;
  /* Array of source field names to concatenate into the target field */
  source_fields: string[];
  /* Output format: 'labeled' (field_name: value) or 'plain' (values only) */
  format?: 'labeled' | 'plain';
}
/** Creates INSERT and UPDATE triggers that copy field values from a referenced (parent) table into the current table whenever the FK changes. Used to denormalize frequently-read columns (e.g. database_id on junction tables) so that RLS and queries can filter locally without joining. */
export interface DataDenormalizedParams {
  /* FK field on this table that references the parent row (e.g. view_id) */
  field: string;
  /* Field names on this table to be populated from the parent (e.g. ["database_id"]) */
  set_fields: string[];
  /* Field on the parent table that is the FK target (e.g. id) */
  ref_field: string;
  /* Field names on the parent table to copy from (e.g. ["database_id"]) */
  ref_fields: string[];
  /* If true, also creates an UPDATE trigger so changes to the FK re-copy values */
  use_updates?: boolean;
  /* If true, sets the default value of set_fields to uuid_nil() so they are populated by the trigger */
  update_defaults?: boolean;
  /* Custom function name suffix (defaults to the FK field name) */
  func_name?: string;
  /* Trigger ordering (0-padded). Lower numbers fire first */
  func_order?: number;
}
/** Adds ownership column for direct user ownership. Enables AuthzDirectOwner authorization. */
export interface DataDirectOwnerParams {
  /* Column name for owner ID */
  owner_field_name?: string;
  /* If true, also adds a UUID primary key column with auto-generation */
  include_id?: boolean;
  /* If true, adds a foreign key constraint from owner_id to the users table */
  include_user_fk?: boolean;
  /* If true, creates a B-tree index on the owner column */
  create_index?: boolean;
}
/** Adds entity reference for organization/group scoping. Enables AuthzEntityMembership, AuthzMembership, AuthzOrgHierarchy authorization. */
export interface DataEntityMembershipParams {
  /* Column name for entity ID */
  entity_field_name?: string;
  /* If true, also adds a UUID primary key column with auto-generation */
  include_id?: boolean;
  /* If true, adds a foreign key constraint from entity_id to the entity type's table: the users table, or the table of the type named by entity_type. A column that already has a foreign key keeps it. */
  include_user_fk?: boolean;
  /* If true, creates a B-tree index on the entity column */
  create_index?: boolean;
  /* Membership scope of a provisioned entity type (e.g. 'data_room') whose own table the entity column references. Omit for scopes whose entities are users (e.g. 'org'). */
  entity_type?: string;
}
/** Registers an existing upload, image or attachment column as a managed reference to a files row: it records which storage module the file lives in and which bucket an upload resolves to, and the backend generates the sync trigger and the GC index from that. The column must be declared in fields[] first; the node creates no column. */
export interface DataFileRefParams {
  /* The upload, image or attachment column to register */
  field: string;
  /* The storage module the file lives in, selected by its scope and/or key; every key given must match exactly one module. When omitted, the table's scope column decides, and a table with no scope column uses the app's storage. */
  storage?: {
    /* Scope of the storage module, e.g. "app", "org" or an entity type's scope */scope?: string;
    /* Key of the storage module, for a scope with more than one */key?: string;
  };
  /* Key of the bucket an upload resolves to. Set this or bucket_tags, not both. */
  bucket?: string;
  /* Tags of the bucket an upload resolves to. Set this or bucket, not both. */
  bucket_tags?: string[];
  /* With no bucket named, picks the default public (true) or private (false) bucket; with a bucket named, asserts that bucket is public or private. Omitted, the bucket alone decides. */
  is_public?: boolean;
  /* Strict mode: a real foreign key beside the column. Not implemented yet, so the backend refuses true. */
  enforce_fk?: false;
}
/** BEFORE INSERT trigger that forces a field to the value of jwt_public.current_user_id(). Prevents clients from spoofing the actor/uploader identity. The field value is always overwritten regardless of what the client provides. */
export interface DataForceCurrentUserParams {
  /* Name of the field to force to current_user_id() */
  field_name?: string;
}
/** Creates a native PostgreSQL GENERATED ALWAYS AS (expr) column (STORED or VIRTUAL) from a source field expression, preset, or raw AST. The column is read-only for clients and computed automatically by PostgreSQL. */
export interface DataGeneratedParams {
  /* Name of the generated column to create */
  target: string;
  /* FieldType for the generated column (default: text) */
  type?: {
    [key: string]: unknown;
  };
  /* Preset for building the generation expression */
  kind?: 'expression' | 'concat' | 'slug' | 'object_name' | 'hash';
  /* Whether the column is STORED (persisted on write) or VIRTUAL (computed on read, PostgreSQL 18+) */
  generation_type?: 'stored' | 'virtual';
  /* Single source field for expression/slug/object_name presets */
  source_field?: string;
  /* Array of source field names for concat/hash presets */
  source_fields?: string[];
  /* Raw FieldGeneration DSL or AST (used when kind is expression) */
  expression?: {
    [key: string]: unknown;
  };
  /* Separator used by concat preset */
  separator?: string;
  /* Output format for concat preset: 'labeled' (field_name: value) or 'plain' (values only) */
  format?: 'labeled' | 'plain';
  /* Optional prefix for object_name preset */
  prefix?: string;
  /* Optional suffix for object_name preset */
  suffix?: string;
  /* Hash algorithm for hash preset (e.g. sha256, md5) */
  algorithm?: string;
  /* Whether the generated column is NOT NULL */
  is_required?: boolean;
}
/** Creates a companion <table>_history table that records a new version row on every INSERT/UPDATE/DELETE via an AFTER trigger. The history table copies the source columns as plain nullable columns with NO keys or constraints, plus a recorded_at timestamp and a history_op column (NEW-append: INSERT/UPDATE store the new row, DELETE stores a tombstone). SELECT policies are cloned from the base table. Optionally range-partitions the history table by recorded_at (pg_partman) with a retention window so history is kept for a while but not forever. Adds an @history smart comment so the Graphile history plugin can expose version queries and restore mutations. */
export interface DataHistoryParams {
  /* Suffix for the history table name */
  table_suffix?: string;
  /* Column name for the version timestamp (also the partition key when partitioned) */
  recorded_at_field?: string;
  /* Column name recording the operation ('INSERT' | 'UPDATE' | 'DELETE') */
  operation_field?: string;
  /* Source columns to omit from the history table (e.g. large jsonb or vector columns). Excluded columns are never created on the history table and never written by the trigger. */
  exclude_fields?: string[];
  /* Whether to also clone INSERT/UPDATE/DELETE policies (not just SELECT). Default false — the history table is written only by the trigger and exposed read-only through GraphQL. */
  copy_mutation_policies?: boolean;
  /* When true, range-partition the history table by recorded_at via pg_partman so old partitions can be dropped per the retention window. */
  partitioned?: boolean;
  /* pg_partman partition interval (when partitioned) */
  partition_interval?: string;
  /* pg_partman retention window; partitions older than this are dropped by run_maintenance (when partitioned). Empty keeps forever. */
  retention?: string;
  /* Number of future partitions pg_partman pre-creates */
  premake?: number;
}
/** Creates a companion _translations table with lang_code + translatable fields. Copies SELECT policies and column-ref fields from the base table. Adds @i18n smart comment so the Graphile i18n plugin discovers it. Requires i18n_module to be provisioned for the database. */
export interface DataI18nParams {
  /* Field names on the base table to make translatable. Each field is duplicated on the translation table with the same type. */
  fields: string[];
  /* Suffix for the translation table name */
  table_suffix?: string;
  /* Type for the lang_code column */
  lang_code_type?: 'citext' | 'text';
  /* Whether to also copy INSERT/UPDATE/DELETE policies (not just SELECT). Default true — translations should be editable by the same users who can edit the base row. */
  copy_mutation_policies?: boolean;
  /* SearchFullText configuration for the translations table. When provided, creates a tsvector column on the translations table with lang_column=lang_code for dynamic per-row language stemming. */
  search?: {
    /* Name of the tsvector column on the translations table */field_name?: string;
    /* Translatable columns that feed the tsvector. Language is determined dynamically from the lang_code column of each row. */source_fields: {
      /* Name of the translatable source column */field: string;
      /* tsvector weight class (A=highest, D=lowest) */weight?: 'A' | 'B' | 'C' | 'D';
    }[];
    /* Weight for this algorithm in composite searchScore */search_score_weight?: number;
  };
}
/** Adds a UUID primary key column with auto-generation default (uuidv7). This is the standard primary key pattern for all tables. */
export interface DataIdParams {
  /* Column name for the primary key */
  field_name?: string;
  /* Whether the key can change after a row is created. Left out, it is "api": the key cannot be changed through the API. "none" allows it to be changed. */
  immutable?: 'api' | 'none';
}
/** Creates a native PostgreSQL identity column (GENERATED ALWAYS / BY DEFAULT AS IDENTITY) backed by an implicit sequence. The database assigns values automatically; ALWAYS identity columns are not writable by clients. */
export interface DataIdentityParams {
  /* Name of the identity column to create */
  target: string;
  /* FieldType for the identity column (default: bigint) */
  type?: {
    [key: string]: unknown;
  };
  /* 'always' for GENERATED ALWAYS AS IDENTITY, 'by_default' for GENERATED BY DEFAULT AS IDENTITY */
  generation?: 'always' | 'by_default';
  /* Optional sequence tuning for the backing identity sequence */
  sequence?: {
    /* START WITH value */start?: number;
    /* INCREMENT BY value */increment?: number;
    /* MINVALUE (null uses the default) */min?: number | null;
    /* MAXVALUE (null uses the default) */max?: number | null;
    /* CACHE value */cache?: number;
    /* Whether the sequence cycles (CYCLE / NO CYCLE) */cycle?: boolean;
  };
  /* Whether the identity column is NOT NULL (identity columns are implicitly NOT NULL) */
  is_required?: boolean;
}
/** BEFORE UPDATE trigger that prevents changes to a list of specified fields after INSERT. Raises an exception if any of the listed fields have changed. Unlike FieldImmutable (single-field), this handles multiple fields in a single trigger for efficiency. */
export interface DataImmutableFieldsParams {
  /* Field names that cannot be modified after INSERT (e.g. ["key", "bucket_id", "owner_id"]) */
  fields: string[];
}
/** Transforms field values using inflection operations (snake_case, camelCase, slugify, plural, singular, etc). Attaches BEFORE INSERT and BEFORE UPDATE triggers. References fields by name in data jsonb. */
export interface DataInflectionParams {
  /* Name of the field to transform */
  field_name: string;
  /* Inflection operations to apply in order */
  ops: ('plural' | 'singular' | 'camel' | 'pascal' | 'dashed' | 'slugify' | 'underscore' | 'lower' | 'upper')[];
}
/** BEFORE INSERT OR UPDATE trigger that copies specified fields from a parent table via a foreign key; on UPDATE the fields are re-copied only when the parent FK changes. The parent row is looked up through RLS (SECURITY INVOKER), so the insert or update fails if the caller cannot see the parent. Used by the storage module to inherit owner_id and is_public from buckets to files. */
export interface DataInheritFromParentParams {
  /* Name of the FK field on this table that references the parent (e.g. bucket_id) */
  parent_fk_field: string;
  /* Field names to copy from the parent row (e.g. ["owner_id", "is_public"]) */
  fields: string[];
  /* Parent table name (optional fallback if FK not yet registered in metaschema) */
  parent_table?: string;
  /* Parent table schema (optional, defaults to same schema as child table) */
  parent_schema?: string;
}
/** Adds a JSONB column with optional GIN index for containment queries (@>, ?, ?|, ?&). Standard pattern for semi-structured metadata. */
export interface DataJsonbParams {
  /* Column name for the JSONB field */
  field_name?: string;
  /* Default value as a FieldDefault object */
  default_value?: FieldDefault;
  /* Whether the column has a NOT NULL constraint */
  is_required?: boolean;
  /* Whether to create a GIN index */
  create_index?: boolean;
}
/** Adds a boolean lock column and guards mutations while a row is locked, so infrastructure rows other things depend on (a bucket a function needs, a route, a resource) are not deleted or edited by accident. Two enforcement modes: step_up requires recent strong verification (via GuardStepUp / require_step_up) for the guarded verbs, while block refuses them outright until the row is unlocked. Clearing the lock is itself step-up guarded, so unlocking is a deliberate, re-authenticated step rather than a silent prelude to deletion. */
export interface DataLockParams {
  /* Boolean column holding the lock state */
  lock_field?: string;
  /* Which DML events are guarded while the row is locked. INSERT is not lockable — a row cannot be locked before it exists. */
  events?: ('UPDATE' | 'DELETE')[];
  /* How a guarded verb is stopped while locked. step_up requires recent strong verification (needs a provisioned user_auth_module); block refuses the verb outright with ROW_LOCKED until unlocked. */
  enforcement?: 'step_up' | 'block';
  /* The attribute a recent proof must carry, for the guarded verbs in step_up mode and for clearing the lock. An attribute is a row of step_up_attributes in the target database, as for GuardStepUp. */
  step_up_type?: string;
  /* Require step-up to change the lock column itself, so a locked row cannot be quietly unlocked and then deleted. Redundant (and therefore skipped) in step_up mode when UPDATE is already guarded. */
  guard_unlock?: boolean;
  /* For a guarded UPDATE, restrict the guard to changes touching these columns. Empty guards the whole row. */
  protect_fields?: string[];
  /* Initial value of the lock column for new rows */
  default_locked?: boolean;
  /* Optional interval (e.g. "24 hours"); in step_up mode the guard only fires for rows older than this, so freshly created rows stay easy to clean up. Empty guards rows of any age. */
  min_age?: string;
}
/** Adds owner_id and entity_id columns with a compound AuthzMemberOwner policy. The current user must own the row and be a member of the entity it belongs to. Use for private data within an entity scope — e.g., personal chat threads that belong to the company but only the author can see. */
export interface DataMemberOwnerParams {
  /* Column name for the owner reference */
  owner_field_name?: string;
  /* Column name for the entity reference */
  entity_field_name?: string;
  /* If true, also adds a UUID primary key column with auto-generation */
  include_id?: boolean;
  /* If true, adds foreign key constraints from owner_id and entity_id to the users table */
  include_user_fk?: boolean;
  /* If true, creates B-tree indexes on the owner and entity columns */
  create_index?: boolean;
  /* Membership scope (e.g. 'org', 'room'). Resolved to a membership type via the database's membership_types_module. This is the authoring form — use it instead of membership_type. */
  entity_type?: string;
  /* Membership type resolved from the scope. Internal: prefer entity_type. Cannot be combined with entity_type. */
  membership_type?: number;
}
/** Restricts which user can modify specific columns in shared objects. Creates an AFTER UPDATE trigger that throws OWNED_PROPS when a non-owner tries to change protected fields. References fields by name in data jsonb. */
export interface DataOwnedFieldsParams {
  /* Name of the field identifying the owner (e.g. sender_id) */
  role_key_field_name: string;
  /* Names of fields only this owner can modify */
  protected_field_names: string[];
}
/** Combines direct ownership with entity scoping. Adds both owner_id and entity_id columns. Enables AuthzDirectOwner, AuthzEntityMembership, and AuthzOrgHierarchy authorization. Particularly useful for OrgHierarchy where a user owns a row (owner_id) within an entity (entity_id), and managers above can see subordinate-owned records via the hierarchy closure table. */
export interface DataOwnershipInEntityParams {
  /* Column name for the owner reference */
  owner_field_name?: string;
  /* Column name for the entity reference */
  entity_field_name?: string;
  /* If true, also adds a UUID primary key column with auto-generation */
  include_id?: boolean;
  /* If true, adds foreign key constraints from owner_id and entity_id to the users table */
  include_user_fk?: boolean;
  /* If true, creates B-tree indexes on the owner and entity columns */
  create_index?: boolean;
}
/** Adds human actor tracking for creates/updates: created_by/updated_by record the human user (jwt_public.current_user_id()). */
export interface DataPeoplestampsParams {
  /* Column name for the creating user reference */
  created_by_field?: string;
  /* Column name for the last-updating user reference */
  updated_by_field?: string;
  /* If true, also adds a UUID primary key column with auto-generation */
  include_id?: boolean;
  /* If true, adds foreign key constraints from created_by and updated_by to the users table */
  include_user_fk?: boolean;
  /* If true, creates B-tree indexes on the peoplestamp columns */
  create_index?: boolean;
}
/** Adds acting-principal tracking for creates/updates: created_by_principal/updated_by_principal record the acting principal — agent, API key, service identity, or the user itself (jwt_public.current_principal_id()). */
export interface DataPrincipalstampsParams {
  /* Column name for the creating principal reference (agent, API key, or user) */
  created_by_principal_field?: string;
  /* Column name for the last-updating principal reference (agent, API key, or user) */
  updated_by_principal_field?: string;
  /* If true, also adds a UUID primary key column with auto-generation */
  include_id?: boolean;
  /* If true, creates B-tree indexes on the principalstamp columns */
  create_index?: boolean;
}
/** Adds publish state columns (is_published, published_at) for content visibility. Enables AuthzPublishable and AuthzTemporal authorization. */
export interface DataPublishableParams {
  /* Column name for the published boolean flag */
  is_published_field_name?: string;
  /* Column name for the publish timestamp */
  published_at_field_name?: string;
  /* If true, also adds a UUID primary key column with auto-generation */
  include_id?: boolean;
}
/** Creates per-table subscriber tables in subscriptions_public with RLS policies derived from source table SELECT policies. Attaches statement-level triggers to emit changes to subscribers. */
export interface DataRealtimeParams {
  /* Which DML operations to track with emit_change triggers */
  operations?: ('INSERT' | 'UPDATE' | 'DELETE')[];
  /* Custom name for the subscriber table (defaults to {source_table}_subscriber) */
  subscriber_table_name?: string;
  /* When true, events are delivered via pg_notify only without writing to change_log. Ideal for high-frequency ephemeral signals (e.g. cursor positions, live indicators) where persistence is unnecessary. Subscriber table and RLS policies are still created for access control. */
  ephemeral?: boolean;
}
/** Auto-generates URL-friendly slugs from field values on insert/update. Attaches BEFORE INSERT and BEFORE UPDATE triggers that call inflection.slugify() on the target field. References fields by name in data jsonb. */
export interface DataSlugParams {
  /* Name of the field to slugify */
  field_name?: string;
  /* Optional source field name (defaults to field_name) */
  source_field_name?: string;
}
/** Adds soft delete support with deleted_at and is_deleted columns. */
export interface DataSoftDeleteParams {
  /* Column name for the soft-delete timestamp */
  deleted_at_field?: string;
  /* Column name for the soft-delete boolean flag */
  is_deleted_field?: string;
  /* If true, also adds a UUID primary key column with auto-generation */
  include_id?: boolean;
}
/** Adds a status column with B-tree index for efficient equality filtering and sorting. Optionally constrains values via CHECK constraint when allowed_values is provided. */
export interface DataStatusFieldParams {
  /* Column name for the status field */
  field_name?: string;
  /* Column type as a FieldType object */
  type?: FieldType;
  /* Default value as a FieldDefault object (e.g., { value: "active" }) */
  default_value?: FieldDefault;
  /* Whether the column has a NOT NULL constraint */
  is_required?: boolean;
  /* If provided, creates a CHECK constraint restricting the column to these values */
  allowed_values?: string[];
}
/** Adds a citext[] tags column with GIN index for efficient array containment queries (@>, &&). Standard tagging pattern for categorization and filtering. */
export interface DataTagsParams {
  /* Column name for the tags array */
  field_name?: string;
  /* Default value as a FieldDefault object */
  default_value?: FieldDefault;
  /* Whether the column has a NOT NULL constraint */
  is_required?: boolean;
}
/** Adds automatic timestamp tracking with created_at and updated_at columns. */
export interface DataTimestampsParams {
  /* Column name for the creation timestamp */
  created_at_field?: string;
  /* Column name for the last-updated timestamp */
  updated_at_field?: string;
  /* If true, also adds a UUID primary key column with auto-generation */
  include_id?: boolean;
}
/** Creates an organization settings table with standard business fields (legal_name, address fields). Uses AuthzEntityMembership for access control. */
export type TableOrganizationSettingsParams = {};
/** Creates a user profiles table with standard profile fields (profile_picture, bio, first_name, last_name, tags, desired). Uses AuthzDirectOwner for edit access and AuthzAllowAll for select. */
export type TableUserProfilesParams = {};
/** Creates a user settings table for user-specific configuration. Uses AuthzDirectOwner for access control. */
export type TableUserSettingsParams = {};
/**
 * ===========================================================================
 * Event node type parameters
 * ===========================================================================
 */
;
/** Creates triggers that record events for the referrer (inviter) when their invitees perform actions on a watched table. Resolves the referrer automatically via the invites module's claimed_invites table using the membership_type context. Supports the same compound condition system as EventTracker. Use with achievements to unlock levels and grant credits based on invitee activity. */
export interface EventReferralParams {
  /* Event type name to record for the referrer (e.g., "invitee_uploaded_avatar", "invitee_completed_onboarding") */
  event_name: string;
  /* DML events that trigger recording */
  events?: ('INSERT' | 'UPDATE' | 'DELETE')[];
  /* Column containing the invitee (actor) ID on the source table — used to look up the referrer via claimed_invites.receiver_id */
  actor_field?: string;
  /* Column containing the entity ID (org/group) for entity-scoped referral events. For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup. Omit for user-only events. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Used when entity_field is a FK (e.g., channel_id) rather than a direct entity_id. The generator validates all fields against metaschema within the same database_id. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from (e.g., "channels"). Required. */obj_table: string;
    /* Schema of the related table (user-facing name, e.g., "public"). Optional — if omitted, resolved by table name within the same database_id (raises error if ambiguous). */obj_schema?: string;
    /* Column on the related table that holds the entity_id (e.g., "entity_id"). Required. */obj_field: string;
  };
  /* Maximum depth to walk up the invite chain. Default 1 (direct inviter only). Set 2–10 to enable multi-level referral rewards. App-level only — must not be combined with entity_field. */
  max_depth?: number;
  /* Automatically register the event_name in event_types during provisioning */
  auto_register_type?: boolean;
  /* Column name for conditional WHEN clause (fires only when field equals condition_value) */
  condition_field?: string;
  /* Value to compare against condition_field in WHEN clause */
  condition_value?: string;
  /* Compound conditions for the trigger WHEN clause. Accepts a single leaf condition, an array of conditions (implicitly AND), or a nested combinator tree ({AND: [...], OR: [...], NOT: {...}}). Each leaf is {field, op, value?, row?, ref?}. Column types are resolved automatically from the table schema. Cannot be combined with condition_field or watch_fields. */
  conditions?: TriggerCondition | TriggerCondition[];
  /* For UPDATE triggers, only fire when these fields change (uses DISTINCT FROM) */
  watch_fields?: string[];
}
/** Creates triggers that record events via the events module when table rows change. Supports the same compound condition system as JobTrigger (condition_field, watch_fields, or full AND/OR/NOT conditions). Events are recorded to app_events and aggregated automatically. Use with achievements (blueprint-level) to unlock levels and grant credits based on event accumulation. */
export interface EventTrackerParams {
  /* Event type name to record (e.g., "avatar_uploaded", "order_completed") */
  event_name: string;
  /* DML events that trigger recording */
  events?: ('INSERT' | 'UPDATE' | 'DELETE')[];
  /* Number of events to record per trigger fire */
  count?: number;
  /* Toggle mode: records event when condition is met, removes when condition is unmet */
  toggle?: boolean;
  /* Column containing the actor (user) ID to attribute the event to */
  actor_field?: string;
  /* Column containing the entity ID (org/group) for entity-scoped events. For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup. Omit for user-only events. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Used when entity_field is a FK (e.g., channel_id) rather than a direct entity_id. The generator validates all fields against metaschema within the same database_id. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from (e.g., "channels"). Required. */obj_table: string;
    /* Schema of the related table (user-facing name, e.g., "public"). Optional — if omitted, resolved by table name within the same database_id (raises error if ambiguous). */obj_schema?: string;
    /* Column on the related table that holds the entity_id (e.g., "entity_id"). Required. */obj_field: string;
  };
  /* Automatically register the event_name in event_types during provisioning */
  auto_register_type?: boolean;
  /* Column name for conditional WHEN clause (fires only when field equals condition_value) */
  condition_field?: string;
  /* Value to compare against condition_field in WHEN clause */
  condition_value?: string;
  /* Compound conditions for the trigger WHEN clause. Accepts a single leaf condition, an array of conditions (implicitly AND), or a nested combinator tree ({AND: [...], OR: [...], NOT: {...}}). Each leaf is {field, op, value?, row?, ref?}. Column types are resolved automatically from the table schema. Cannot be combined with condition_field or watch_fields. */
  conditions?: TriggerCondition | TriggerCondition[];
  /* For UPDATE triggers, only fire when these fields change (uses DISTINCT FROM) */
  watch_fields?: string[];
}
/**
 * ===========================================================================
 * Guard node type parameters
 * ===========================================================================
 */
;
/** Attaches a BEFORE trigger that calls require_step_up() to enforce recent strong verification (password, MFA, or identity-provider assertion) before allowing mutations. Requires a provisioned sessions_module (with app_settings_auth) for the target database. The step_up_window is read from app_settings_auth at runtime (default 30 minutes). Supports compound conditions (AND/OR/NOT), watch_fields (fire only when specific fields change), and simple condition_field/condition_value leaf conditions. */
export interface GuardStepUpParams {
  /* The attribute a recent proof must carry, such as mfa or fresh_auth, named as a lowercase identifier. Each attribute is a row of step_up_attributes in the target database, and require_step_up refuses a name that has no row when the guard runs. */
  step_up_type?: string;
  /* The proof methods this guard takes, such as totp or webauthn_uv. A proof counts only when its method carries the attribute in step_up_methods and is named here, so the list narrows what the attribute admits and never adds to it. */
  methods?: string[];
  /* Set false to make this guard refuse the two shortcuts the attribute would take: an API key minted with MFA and a principal with bypass_step_up. True adds nothing to an attribute whose row refuses them. */
  accepts_shortcuts?: boolean;
  /* Interval string such as 5 minutes. The proof must be newer than this. The window used is the shorter of it and the step_up_window setting. */
  max_age?: string;
  /* Which DML events require step-up verification */
  events?: ('INSERT' | 'UPDATE' | 'DELETE')[];
  /* Column name for conditional WHEN clause (fires only when field equals condition_value) */
  condition_field?: string;
  /* Value to compare against condition_field in WHEN clause */
  condition_value?: string;
  /* Compound conditions for the trigger WHEN clause. Accepts a single leaf condition, an array of conditions (implicitly AND), or a nested combinator tree ({AND: [...], OR: [...], NOT: {...}}). Each leaf is {field, op, value?, row?, ref?}. Column types are resolved automatically from the table schema. Cannot be combined with condition_field or watch_fields. */
  conditions?: TriggerCondition | TriggerCondition[];
  /* For UPDATE triggers, only fire when these fields change (uses DISTINCT FROM) */
  watch_fields?: string[];
}
/**
 * ===========================================================================
 * Limit_enforce node type parameters
 * ===========================================================================
 */
;
/** Declaratively attaches aggregate limit-tracking triggers to a table. On INSERT the named limit is incremented per entity; on DELETE it is decremented. Uses org_limit_aggregates_inc/dec for per-entity (org-level) aggregate limits rather than per-user limits. Requires a provisioned limits_module for the target database. */
export interface LimitEnforceAggregateParams {
  /* Name of the aggregate limit to track (must match a default_limits entry, e.g. "databases", "members") */
  limit_name: string;
  /* Membership type prefix that determines which limits_module row to use. Resolved dynamically via memberships_module — supports any provisioned type (e.g. "org", "data_room", "channel", "team"). */
  scope?: string;
  /* Column on the target table that holds (or references) the entity id for aggregate limit lookup. For direct entity_id columns, just set this field. For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Used when entity_field is a FK (e.g., channel_id) rather than a direct entity_id. The generator validates all fields against metaschema within the same database_id. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from (e.g., "channels"). Required. */obj_table: string;
    /* Schema of the related table (user-facing name, e.g., "public"). Optional — if omitted, resolved by table name within the same database_id (raises error if ambiguous). */obj_schema?: string;
    /* Column on the related table that holds the entity_id (e.g., "entity_id"). Required. */obj_field: string;
  };
  /* Which DML events to attach triggers for */
  events?: ('INSERT' | 'DELETE' | 'UPDATE')[];
}
/** Declaratively attaches limit-tracking triggers to a table. On INSERT the named limit is incremented; on DELETE it is decremented. Requires a provisioned limits_module for the target scope. */
export interface LimitEnforceCounterParams {
  /* Name of the limit to track (must match a default_limits entry, e.g. "projects", "members") */
  limit_name: string;
  /* Membership type prefix that determines which limits_module row to use. Resolved dynamically via memberships_module — supports any provisioned type (e.g. "app", "org", "data_room", "channel", "team"). */
  scope?: string;
  /* Column on the target table that holds the actor or entity id used for limit lookup */
  actor_field?: string;
  /* Column on the target table that holds (or references) the entity id for entity context resolution. For direct entity_id columns, just set this field. For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Used when entity_field is a FK (e.g., channel_id) rather than a direct entity_id. The generator validates all fields against metaschema within the same database_id. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from (e.g., "channels"). Required. */obj_table: string;
    /* Schema of the related table (user-facing name, e.g., "public"). Optional — if omitted, resolved by table name within the same database_id (raises error if ambiguous). */obj_schema?: string;
    /* Column on the related table that holds the entity_id (e.g., "entity_id"). Required. */obj_field: string;
  };
  /* Which DML events to attach triggers for */
  events?: ('INSERT' | 'DELETE' | 'UPDATE')[];
}
/** Gates a table behind a feature flag backed by the cap tables. Attaches a BEFORE trigger that checks whether the named feature cap value is > 0. Features are modeled as caps with max=0 (disabled) or max=1 (enabled) in limit_caps / limit_caps_defaults tables. Resolution: COALESCE(per-entity cap, scope default, 0). Gate INSERT and UPDATE when a row can reach the gated state after creation, and narrow the gate with conditions when only some of the table's rows are the gated feature. */
export interface LimitEnforceFeatureParams {
  /* Cap name representing this feature (must match a limit_caps_defaults entry with max=0 or max=1) */
  feature_name: string;
  /* Membership type prefix that determines which limits_module row to use. Resolved dynamically via memberships_module — supports any provisioned type (e.g. "app", "org", "data_room", "channel", "team"). */
  scope?: string;
  /* Column on the target table that holds (or references) the entity id for per-entity cap lookups (only used for org scope). For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Used when entity_field is a FK (e.g., channel_id) rather than a direct entity_id. The generator validates all fields against metaschema within the same database_id. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from (e.g., "channels"). Required. */obj_table: string;
    /* Schema of the related table (user-facing name, e.g., "public"). Optional — if omitted, resolved by table name within the same database_id (raises error if ambiguous). */obj_schema?: string;
    /* Column on the related table that holds the entity_id (e.g., "entity_id"). Required. */obj_field: string;
  };
  /* Which DML events the cap gates. UPDATE is required when a row can reach the gated state after creation (e.g. a discriminator flipped from an ungated value to a gated one). DELETE is not supported: a cap answers whether a row may exist. */
  events?: ('INSERT' | 'UPDATE')[];
  /* Compound conditions for the trigger WHEN clause, so the cap gates a subset of rows rather than the whole table (e.g. only the rows a customer authors on a table the platform also writes). Accepts a single leaf condition, an array of conditions (implicitly AND), or a nested combinator tree ({AND: [...], OR: [...], NOT: {...}}). Each leaf is {field, op, value?, row?, ref?}. Column types are resolved automatically from the table schema. */
  conditions?: TriggerCondition | TriggerCondition[];
}
/** Attaches a BEFORE trigger that calls check_rate_limit() to enforce sliding-window rate limits before allowing mutations. The function checks all three scopes (entity, actor-in-entity, actor) in a single call; which scopes are actually enforced is controlled by what rows exist in rate_window_limits (plan-based config). Requires a provisioned meter_rate_limits_module and billing_module for the target database. */
export interface LimitEnforceRateParams {
  /* Slug of the billing meter to check rate limits against (must match a meters table entry, e.g. "messaging", "inference") */
  meter_slug: string;
  /* Column on the target table that holds (or references) the entity id for rate limiting. For direct entity_id columns, just set this field. For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Used when entity_field is a FK (e.g., channel_id) rather than a direct entity_id. The generator validates all fields against metaschema within the same database_id. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from (e.g., "channels"). Required. */obj_table: string;
    /* Schema of the related table (user-facing name, e.g., "public"). Optional — if omitted, resolved by table name within the same database_id (raises error if ambiguous). */obj_schema?: string;
    /* Column on the related table that holds the entity_id (e.g., "entity_id"). Required. */obj_field: string;
  };
  /* Column on the target table that holds the actor id (user) for rate limiting */
  actor_field?: string;
  /* Which DML events to enforce rate limits on (DELETE is excluded since it reduces load) */
  events?: ('INSERT' | 'UPDATE')[];
}
/**
 * ===========================================================================
 * Limit_track node type parameters
 * ===========================================================================
 */
;
/** Declaratively attaches billing usage-recording triggers to a table. On INSERT the named meter is incremented via record_usage; on DELETE it is decremented (reversal). On UPDATE, if the entity_field changes, the old entity is decremented and the new entity is incremented. Requires a provisioned billing_module for the target database. */
export interface LimitTrackUsageParams {
  /* Slug of the billing meter to record usage against (must match a meters table entry, e.g. "databases", "seats") */
  meter_slug: string;
  /* Column on the target table that holds (or references) the entity id for billing. For direct entity_id columns, just set this field. For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Used when entity_field is a FK (e.g., channel_id) rather than a direct entity_id. The generator validates all fields against metaschema within the same database_id. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from (e.g., "channels"). Required. */obj_table: string;
    /* Schema of the related table (user-facing name, e.g., "public"). Optional — if omitted, resolved by table name within the same database_id (raises error if ambiguous). */obj_schema?: string;
    /* Column on the related table that holds the entity_id (e.g., "entity_id"). Required. */obj_field: string;
  };
  /* Units to record per event (default 1) */
  quantity?: number;
  /* Which DML events to attach triggers for */
  events?: ('INSERT' | 'DELETE' | 'UPDATE')[];
  /* With INSERT tracked, also attach a BEFORE INSERT gate on check_billing_quota that refuses a row past the allowance (BILLING_QUOTA_EXCEEDED), like the invocation quota gate. Off (default), rows past the allowance are inserted and their charge is refused. A slug with no meter row is never refused. */
  enforce?: boolean;
}
/**
 * ===========================================================================
 * Limit_warning node type parameters
 * ===========================================================================
 */
;
/** Attaches an AFTER INSERT trigger that checks if the entity's aggregate usage has crossed any warning threshold configured in the limit_warnings table. If a threshold is reached for the first time, enqueues a background job (e.g. email notification). Uses limit_warning_state for one-time dedup per warning/actor/entity triple. Requires a provisioned limits_module with limit_warnings and aggregate limits enabled. */
export interface LimitWarningAggregateParams {
  /* Name of the aggregate limit to watch (must match a limit_warnings.name entry, e.g. "databases", "members") */
  limit_name: string;
  /* Membership type prefix that determines which limits_module row to use. Resolved dynamically via memberships_module — supports any provisioned type (e.g. "org", "data_room", "channel", "team"). */
  scope?: string;
  /* Column on the target table that holds (or references) the entity id for aggregate limit lookup. For direct entity_id columns, just set this field. For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Used when entity_field is a FK (e.g., channel_id) rather than a direct entity_id. The generator validates all fields against metaschema within the same database_id. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from (e.g., "channels"). Required. */obj_table: string;
    /* Schema of the related table (user-facing name, e.g., "public"). Optional — if omitted, resolved by table name within the same database_id (raises error if ambiguous). */obj_schema?: string;
    /* Column on the related table that holds the entity_id (e.g., "entity_id"). Required. */obj_field: string;
  };
}
/** Attaches an AFTER INSERT trigger that checks if the actor's current usage has crossed any warning threshold configured in the limit_warnings table. If a threshold is reached for the first time, enqueues a background job (e.g. email notification). Uses limit_warning_state for one-time dedup per warning/actor pair. Requires a provisioned limits_module with limit_warnings enabled. */
export interface LimitWarningCounterParams {
  /* Name of the limit to watch (must match a limit_warnings.name entry, e.g. "projects", "members") */
  limit_name: string;
  /* Membership type prefix that determines which limits_module row to use. Resolved dynamically via memberships_module — supports any provisioned type (e.g. "app", "org", "data_room", "channel", "team"). */
  scope?: string;
  /* Column on the target table that holds the actor id for limit lookup */
  actor_field?: string;
  /* Column on the target table that holds (or references) the entity id. When provided, entity_id is included in the job payload and dedup state. For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Used when entity_field is a FK (e.g., channel_id) rather than a direct entity_id. The generator validates all fields against metaschema within the same database_id. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from (e.g., "channels"). Required. */obj_table: string;
    /* Schema of the related table (user-facing name, e.g., "public"). Optional — if omitted, resolved by table name within the same database_id (raises error if ambiguous). */obj_schema?: string;
    /* Column on the related table that holds the entity_id (e.g., "entity_id"). Required. */obj_field: string;
  };
}
/** Attaches an AFTER INSERT trigger that checks if the actor's current request count in the active sliding window has crossed any warning threshold configured in the limit_warnings table. If a threshold is reached for the first time, enqueues a background job (e.g. email notification). Uses limit_warning_state for one-time dedup per warning/actor pair. Requires both a limits_module with limit_warnings enabled and a rate_limit_meters_module. */
export interface LimitWarningRateParams {
  /* Slug of the billing meter to check rate limits against (must match a meters table entry) */
  meter_slug: string;
  /* Membership type prefix that determines which limits_module row to use for warnings and warning_state tables. Resolved dynamically via memberships_module — supports any provisioned type (e.g. "app", "org", "data_room", "channel", "team"). */
  scope?: string;
  /* Column on the target table that holds (or references) the entity id for rate limit lookup. For direct entity_id columns, just set this field. For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Used when entity_field is a FK (e.g., channel_id) rather than a direct entity_id. The generator validates all fields against metaschema within the same database_id. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from (e.g., "channels"). Required. */obj_table: string;
    /* Schema of the related table (user-facing name, e.g., "public"). Optional — if omitted, resolved by table name within the same database_id (raises error if ambiguous). */obj_schema?: string;
    /* Column on the related table that holds the entity_id (e.g., "entity_id"). Required. */obj_field: string;
  };
  /* Column on the target table that holds the actor id for rate limit lookup */
  actor_field?: string;
}
/**
 * ===========================================================================
 * Search node type parameters
 * ===========================================================================
 */
;
/** Creates a BM25 index on an existing text column using pg_textsearch. Enables statistical relevance ranking with configurable k1 and b parameters. The BM25 index is auto-detected by graphile-search. */
export interface SearchBm25Params {
  /* Name of existing text column to index with BM25 */
  field_name: string;
  /* PostgreSQL text search configuration for BM25 */
  text_config?: string;
  /* BM25 k1 parameter: term frequency saturation (typical: 1.2-2.0) */
  k1?: number;
  /* BM25 b parameter: document length normalization (0=none, 1=full, typical: 0.75) */
  b?: number;
  /* Weight for this algorithm in composite searchScore */
  search_score_weight?: number;
}
/** Adds a tsvector column with GIN index and automatic trigger population from source fields. Enables PostgreSQL full-text search with configurable weights and language support. Leverages the existing metaschema full_text_search infrastructure. */
export interface SearchFullTextParams {
  /* Name of the tsvector column */
  field_name?: string;
  /* Source columns that feed the tsvector. Each has a field name, weight (A-D), and language config. */
  source_fields: {
    /* Name of the source column */field: string;
    /* tsvector weight class (A=highest, D=lowest) */weight?: 'A' | 'B' | 'C' | 'D';
    /* PostgreSQL text search configuration */lang?: string;
  }[];
  /* Column name whose value determines the text search configuration per row. When set, the tsvector trigger uses NEW.<lang_column>::regconfig instead of a static language, enabling dynamic per-row language stemming. The per-field lang values in source_fields are used as fallback defaults for the langs array but the trigger reads from this column at runtime. */
  lang_column?: string;
  /* Weight for this algorithm in composite searchScore */
  search_score_weight?: number;
}
/** Adds a PostGIS geometry or geography column with a spatial index (GiST or SP-GiST). Supports configurable geometry types (Point, Polygon, etc.), SRID, and dimensionality. The graphile-postgis plugin auto-detects geometry/geography columns by codec type for spatial filtering (ST_Contains, ST_DWithin, bbox operators). */
export interface SearchSpatialParams {
  /* Name of the geometry/geography column */
  field_name?: string;
  /* PostGIS geometry type constraint */
  geometry_type?: 'Point' | 'LineString' | 'Polygon' | 'MultiPoint' | 'MultiLineString' | 'MultiPolygon' | 'GeometryCollection' | 'Geometry';
  /* Spatial Reference System Identifier (e.g. 4326 for WGS84) */
  srid?: number;
  /* Coordinate dimension (2=XY, 3=XYZ, 4=XYZM) */
  dimension?: 2 | 3 | 4;
  /* Use geography type instead of geometry (for geodetic calculations on the sphere) */
  use_geography?: boolean;
  /* Spatial index method */
  index_method?: 'gist' | 'spgist';
}
/** Creates a derived/materialized geometry field on the parent table that automatically aggregates geometries from a source (child) table via triggers. When child rows are inserted/updated/deleted, the parent aggregate field is recalculated using the specified PostGIS aggregation function (ST_Union, ST_Collect, ST_ConvexHull, ST_ConcaveHull). Useful for materializing spatial boundaries from collections of points or polygons. */
export interface SearchSpatialAggregateParams {
  /* Name of the aggregate geometry column on the parent table */
  field_name?: string;
  /* UUID of the source (child) table containing individual geometries */
  source_table_id?: string;
  /* Logical name of the source (child) table; use this instead of source_table_id for portable Blueprints */
  source_table?: string;
  /* Logical schema of source_table (defaults to the parent table schema) */
  source_schema?: string;
  /* Name of the geometry column on the source table */
  source_geom_field?: string;
  /* Name of the foreign key column on the source table pointing to the parent */
  source_fk_field: string;
  /* PostGIS aggregation function: union (ST_Union, merges overlapping), collect (ST_Collect, groups without merging), convex_hull (smallest convex polygon), concave_hull (tighter boundary) */
  aggregate_function?: 'union' | 'collect' | 'convex_hull' | 'concave_hull';
  /* Output geometry type constraint for the aggregate field */
  geometry_type?: 'Point' | 'LineString' | 'Polygon' | 'MultiPoint' | 'MultiLineString' | 'MultiPolygon' | 'GeometryCollection' | 'Geometry';
  /* Spatial Reference System Identifier (e.g. 4326 for WGS84) */
  srid?: number;
  /* Coordinate dimension (2=XY, 3=XYZ, 4=XYZM) */
  dimension?: 2 | 3 | 4;
  /* Use geography type instead of geometry */
  use_geography?: boolean;
  /* Spatial index method for the aggregate field */
  index_method?: 'gist' | 'spgist';
}
/** Creates GIN trigram indexes (gin_trgm_ops) on specified text/citext fields for fuzzy LIKE/ILIKE/similarity search. Adds @trgmSearch smart tag for PostGraphile integration. Fields must already exist on the table. */
export interface SearchTrgmParams {
  /* Field names to create trigram indexes on (fields must already exist on the table) */
  fields: string[];
}
/** Composite node type that orchestrates multiple search modalities (full-text search, BM25, embeddings, trigram) on a single table. Configures per-table search score weights, normalization strategy, and recency boost via the @searchConfig smart tag. */
export interface SearchUnifiedParams {
  /* SearchFullText parameters. Omit to skip FTS setup. */
  full_text_search?: {
    field_name?: string;
    source_fields?: {
      field: string;
      weight?: 'A' | 'B' | 'C' | 'D';
      lang?: string;
    }[];
    search_score_weight?: number;
  };
  /* SearchBm25 parameters. Omit to skip BM25 setup. */
  bm25?: {
    field_name?: string;
    text_config?: string;
    k1?: number;
    b?: number;
    search_score_weight?: number;
  };
  /* SearchVector parameters. Omit to skip embedding setup. */
  embedding?: {
    field_name?: string;
    dimensions?: number;
    index_method?: 'hnsw' | 'ivfflat';
    metric?: 'cosine' | 'l2' | 'ip';
    source_fields?: string[];
    /* Embedding model identifier. When null, the worker falls back to runtime config. */embedding_model?: string;
    /* Embedding provider name. When null, the worker falls back to runtime config. */embedding_provider?: string;
    search_score_weight?: number;
    /* Chunking configuration for long-text embedding. Creates an embedding_chunks record that drives automatic text splitting and per-chunk embedding. Omit to skip chunking. */chunks?: {
      /* Name of the text content column in the chunks table */content_field_name?: string;
      /* Maximum number of characters per chunk */chunk_size?: number;
      /* Number of overlapping characters between consecutive chunks */chunk_overlap?: number;
      /* Strategy for splitting text into chunks */chunk_strategy?: 'fixed' | 'sentence' | 'paragraph' | 'semantic';
      /* Metadata fields from parent to copy into chunks */metadata_fields?: {
        [key: string]: unknown;
      };
      /* Whether to auto-enqueue a chunking job on insert/update */enqueue_chunking_job?: boolean;
      /* Task identifier for the chunking job queue */chunking_task_name?: string;
    };
  };
  /* Name of the composite text field created for embedding input */
  embedding_text_field?: string;
  /* Output format for the composite text field */
  composite_format?: 'labeled' | 'plain';
  /* Field names to tag with @trgmSearch for fuzzy/typo-tolerant matching */
  trgm_fields?: string[];
  /* Unified search score configuration written to @searchConfig smart tag */
  search_config?: {
    /* Per-algorithm weights: {tsv: 1.5, bm25: 1.0, pgvector: 0.8, trgm: 0.3} */weights?: {
      [key: string]: unknown;
    };
    /* Score normalization strategy */normalization?: 'linear' | 'sigmoid';
    /* Enable recency boost for search results */boost_recent?: boolean;
    /* Timestamp field for recency boost (e.g. created_at, updated_at) */boost_recency_field?: string;
    /* Decay rate for recency boost (0-1, lower = faster decay) */boost_recency_decay?: number;
  };
}
/** Adds a vector embedding column with HNSW or IVFFlat index for similarity search. Supports configurable dimensions, distance metrics (cosine, l2, ip), per-field {field_name}_updated_at timestamp tracking (read-only in GraphQL), and automatic job enqueue triggers for embedding generation. */
export interface SearchVectorParams {
  /* Name of the vector column */
  field_name?: string;
  /* Vector dimensions (e.g. 384, 768, 1536, 3072) */
  dimensions?: number;
  /* Index type for similarity search */
  index_method?: 'hnsw' | 'ivfflat';
  /* Distance metric (cosine, l2, ip) */
  metric?: 'cosine' | 'l2' | 'ip';
  /* Index-specific options. HNSW: {m, ef_construction}. IVFFlat: {lists}. */
  index_options?: {
    [key: string]: unknown;
  };
  /* Column names that feed the embedding. Used by stale trigger to detect content changes. */
  source_fields?: string[];
  /* Embedding model identifier (e.g. "nomic-embed-text", "text-embedding-3-small"). Included in the job payload so the worker knows which model to use. When null, the worker falls back to runtime config (llm_module / env vars). */
  embedding_model?: string;
  /* Embedding provider name (e.g. "ollama", "openai"). When null, the worker falls back to runtime config. */
  embedding_provider?: string;
  /* Auto-create trigger that enqueues embedding generation jobs */
  enqueue_job?: boolean;
  /* Task identifier for the job queue. Must match a registered function definition when function_module is installed. */
  job_task_name?: string;
  /* Chunking configuration for long-text embedding. Creates an embedding_chunks record that drives automatic text splitting and per-chunk embedding. Omit to skip chunking. */
  chunks?: {
    /* Name of the text content column in the chunks table */content_field_name?: string;
    /* Maximum number of characters per chunk */chunk_size?: number;
    /* Number of overlapping characters between consecutive chunks */chunk_overlap?: number;
    /* Strategy for splitting text into chunks */chunk_strategy?: 'fixed' | 'sentence' | 'paragraph' | 'semantic';
    /* Metadata fields from parent to copy into chunks */metadata_fields?: {
      [key: string]: unknown;
    };
    /* Whether to auto-enqueue a chunking job on insert/update */enqueue_chunking_job?: boolean;
    /* Task identifier for the chunking job queue. Must match a registered function definition when function_module is installed. */chunking_task_name?: string;
  };
}
/**
 * ===========================================================================
 * Job node type parameters
 * ===========================================================================
 */
;
/** Dynamically creates PostgreSQL triggers that enqueue jobs via app_jobs.add_job() when table rows are inserted, updated, or deleted. Supports configurable payload strategies (full row, row ID, selected fields, or custom mapping), conditional firing via WHEN clauses, watched field changes, and extended job options (queue, priority, delay, max attempts). */
export interface JobTriggerParams {
  /* Job task identifier passed to add_job (e.g., process_invoice, sync_to_stripe). Must match a registered function definition when function_module is installed. */
  task_identifier: string;
  /* How to build the job payload: row (full NEW/OLD), row_id (just id), fields (selected columns), custom (mapped columns) */
  payload_strategy?: 'row' | 'row_id' | 'fields' | 'custom';
  /* Column names to include in payload (only for fields strategy) */
  payload_fields?: string[];
  /* Key-to-column mapping for custom payload (e.g., {"invoice_id": "id", "total": "amount"}) */
  payload_custom?: {
    [key: string]: unknown;
  };
  /* Trigger events to create */
  events?: ('INSERT' | 'UPDATE' | 'DELETE')[];
  /* Include OLD row in payload (for UPDATE triggers) */
  include_old?: boolean;
  /* Include table/schema metadata in payload */
  include_meta?: boolean;
  /* Column name for conditional WHEN clause (fires only when field equals condition_value) */
  condition_field?: string;
  /* Value to compare against condition_field in WHEN clause */
  condition_value?: string;
  /* Compound conditions for the trigger WHEN clause. Accepts a single leaf condition, an array of conditions (implicitly AND), or a nested combinator tree ({AND: [...], OR: [...], NOT: {...}}). Each leaf is {field, op, value?, row?, ref?}. Column types are resolved automatically from the table schema. Cannot be combined with condition_field or watch_fields. */
  conditions?: TriggerCondition | TriggerCondition[];
  /* For UPDATE triggers, only fire when these fields change (uses DISTINCT FROM) */
  watch_fields?: string[];
  /* Column on the trigger table that holds (or references) the entity_id for billing scope. For direct entity_id columns, just set this field. For FK lookups (e.g., channel_id → channels.entity_id), combine with entity_lookup. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Used when entity_field is a FK (e.g., channel_id) rather than a direct entity_id. The generator validates all fields against metaschema within the same database_id. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from (e.g., "channels"). Required. */obj_table: string;
    /* Schema of the related table (user-facing name, e.g., "public"). Optional — if omitted, resolved by table name within the same database_id (raises error if ambiguous). */obj_schema?: string;
    /* Column on the related table that holds the entity_id (e.g., "entity_id"). Required. */obj_field: string;
  };
  /* Static job key for upsert semantics (prevents duplicate jobs) */
  job_key?: string;
  /* Job queue name for routing to specific workers */
  queue_name?: string;
  /* Column whose value keys the job queue, so the queue name becomes "<queue_name or task_identifier>:<row value>". A named queue is held for the whole job, so a shared literal queue serializes every job that uses it; keying on the work's subject keeps same-subject jobs ordered while unrelated subjects run in parallel. */
  queue_key_field?: string;
  /* Job priority (lower = higher priority) */
  priority?: number;
  /* Delay before job runs as PostgreSQL interval (e.g., 30 seconds, 5 minutes) */
  run_at_delay?: string;
  /* Maximum retry attempts for the job */
  max_attempts?: number;
}
/**
 * ===========================================================================
 * Process node type parameters
 * ===========================================================================
 */
;
/** Produces one kind of machine-made artifact (card, description, OCR text, transcript, document text, table schema, summary, or a custom kind) for the files of a storage files table. Creates the derived <files>_artifacts table on first use (one row per file, kind, name and lang_code; policies and grants follow the files table), enqueues the registered task when a file reaches status = 'uploaded' (or when its card artifact turns ready with a matching family), and generates the lane-guarded writers the task calls back. */
export interface ProcessArtifactParams {
  /* Kind of artifact this lane produces. Platform kinds are card (what the file is; written for every file), description, ocr, transcript, text, table_schema and summary; any other lowercase identifier is a tenant-defined kind. */
  kind: string;
  /* Task identifier of the function that produces the artifact (namespace:name). Must resolve through the function registry for this database at provisioning time. */
  task_identifier: string;
  /* Model identifier the task should use. When omitted the task falls back to the tenant's config, then the platform's; with none the job fails. */
  model?: string;
  /* Model provider name. When omitted the task falls back to runtime config. */
  provider?: string;
  /* Optional MIME type LIKE patterns to match. Multiple patterns are OR'd together. When omitted every uploaded file is processed. */
  mime_patterns?: string[];
  /* Content families this lane processes, as the file's card artifact reports them (data.family). When given, the lane fires when the card turns ready with one of these families instead of when the file is uploaded, so it needs a card lane on the same files table. Not combined with mime_patterns. */
  families?: ('text' | 'code' | 'document' | 'office' | 'image' | 'audio' | 'video' | 'tabular' | 'archive' | 'unknown')[];
  /* Additional compound conditions beyond auto-generated filtering. Merged with the auto-generated conditions via AND. */
  trigger_conditions?: TriggerCondition | TriggerCondition[];
  /* Column on the files table that holds (or references) the entity_id for billing scope. Forwarded to the composed JobTrigger. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Forwarded to the composed JobTrigger. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from */obj_table: string;
    /* Schema of the related table (user-facing name, optional) */obj_schema?: string;
    /* Column on the related table that holds the entity_id */obj_field: string;
  };
  /* Job queue name for the task */
  queue_name?: string;
  /* Maximum number of retry attempts */
  max_attempts?: number;
  /* Job priority (lower = higher priority) */
  priority?: number;
}
/** Creates a chunked-embedding child table for any parent table. Provisions the chunks table with content, chunk_index, embedding vector, metadata, HNSW index, inherited RLS, and optional job trigger for automatic text splitting. Composed internally by ProcessFileEmbedding (enabled by default in extract mode) but can also be used standalone. */
export interface ProcessChunksParams {
  /* Name of the text content column in the chunks table */
  content_field_name?: string;
  /* Parent columns the chunks are cut from. When set, the enqueue triggers fire only once one of them is populated (INSERT) or changed (UPDATE), and the worker chunks exactly those columns. Omit to chunk every readable content column on every write. */
  source_fields?: string[];
  /* Maximum number of characters per chunk */
  chunk_size?: number;
  /* Number of overlapping characters between consecutive chunks */
  chunk_overlap?: number;
  /* Strategy for splitting text into chunks */
  chunk_strategy?: 'fixed' | 'sentence' | 'paragraph' | 'semantic';
  /* Vector dimensions for per-chunk embeddings */
  dimensions?: number;
  /* Distance metric for the HNSW index on chunk embeddings */
  metric?: 'cosine' | 'l2' | 'ip';
  /* Embedding model identifier for per-chunk embeddings. When null, the worker falls back to runtime config (llm_module / env vars). */
  embedding_model?: string;
  /* Embedding provider name (e.g. "ollama", "openai"). When null, the worker falls back to runtime config. */
  embedding_provider?: string;
  /* Override the chunks table name. Defaults to {parent_table}_chunks. */
  chunks_table_name?: string;
  /* Field names from the parent table to copy into chunk metadata */
  metadata_fields?: string[];
  /* Text search indexes to create on the chunks content column. Omit to mirror the parent table's text search indexes. Set explicitly to override (e.g. ["fulltext", "bm25"]). */
  search_indexes?: ('fulltext' | 'bm25' | 'trigram')[];
  /* Column on the parent table that holds (or references) the entity_id for billing scope. Forwarded to the chunking job trigger. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Forwarded to the chunking job trigger. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from */obj_table: string;
    /* Schema of the related table (user-facing name, optional) */obj_schema?: string;
    /* Column on the related table that holds the entity_id */obj_field: string;
  };
  /* Whether to create a job trigger that auto-enqueues chunking on parent INSERT/UPDATE */
  enqueue_chunking_job?: boolean;
  /* Task identifier for the chunking job queue */
  chunking_task_name?: string;
}
/** Enqueues a tenant-registered task when a file on a storage files table reaches status = 'uploaded' and generates the result writer the task calls back over the function lane. The task must already be registered for the database (register_function with scope database); the node is refused otherwise. */
export interface ProcessCustomParams {
  /* Task identifier of the tenant-registered function (namespace:name). Must resolve through the function registry for this database at provisioning time. */
  task_identifier: string;
  /* Optional jsonb field on the files table that receives the result the task hands to the generated writer. When omitted the writer only records the uploaded → processed transition. */
  result_field?: string;
  /* Optional MIME type LIKE patterns to match. Multiple patterns are OR'd together. When omitted every uploaded file is processed. */
  mime_patterns?: string[];
  /* Additional compound conditions beyond auto-generated filtering. Merged with the auto-generated conditions via AND. */
  trigger_conditions?: TriggerCondition | TriggerCondition[];
  /* Column on the files table that holds (or references) the entity_id for billing scope. Forwarded to the composed JobTrigger. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Forwarded to the composed JobTrigger. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from */obj_table: string;
    /* Schema of the related table (user-facing name, optional) */obj_schema?: string;
    /* Column on the related table that holds the entity_id */obj_field: string;
  };
  /* Job queue name for the task */
  queue_name?: string;
  /* Maximum number of retry attempts */
  max_attempts?: number;
  /* Job priority (lower = higher priority) */
  priority?: number;
}
/** Creates extraction output fields and a job trigger for file text extraction. On a storage files table it fires when the file reaches status = 'uploaded'; on a business table with a file column it fires on INSERT and on an UPDATE that changes the file; events, when given, replace that default. The external worker extracts text/metadata from the file (PDF, DOCX, HTML, etc.) and writes the result back to the configured output fields. Typically used upstream of ProcessFileEmbedding or ProcessChunks. */
export interface ProcessExtractionParams {
  /* Field to store extracted text/markdown */
  text_field?: string;
  /* JSONB field for extraction metadata (page count, language, etc.) */
  metadata_field?: string;
  /* Extraction model identifier (e.g. a vision model for OCR, an LLM for structured extraction). Included in the job payload so the worker knows which model to use. When null, the worker falls back to runtime config. */
  extraction_model?: string;
  /* Extraction provider name (e.g. "ollama", "openai"). When null, the worker falls back to runtime config. */
  extraction_provider?: string;
  /* MIME type LIKE patterns to match. Multiple patterns are OR'd together. Examples: ['application/pdf', 'text/%'], ['application/vnd.openxmlformats%']. */
  mime_patterns?: string[];
  /* MIME types sent to another extraction function. A file runs the first route whose mime_patterns match it; the node's own mime_patterns and task_identifier take only the files no route matched, so one file never runs two functions. Every route writes the node's text_field and metadata_field, and shares its file_field, events, trigger_conditions and billing scope. A task is named once across the node and its routes (PROCESS_EXTRACTION_DUPLICATE_ROUTE_TASK). Example: [{"mime_patterns": ["application/vnd.openxmlformats-officedocument.%"], "task_identifier": "office:extract_text"}]. */
  routes?: {
    /* MIME type LIKE patterns this route takes, e.g. ['application/vnd.openxmlformats-officedocument.%']. */mime_patterns: string[];
    /* Job task identifier of the function that extracts these MIME types */task_identifier: string;
    /* Extraction model for this route; the node's when omitted */extraction_model?: string;
    /* Extraction provider for this route; the node's when omitted */extraction_provider?: string;
    /* Job queue name for this route; the node's when omitted */queue_name?: string;
    /* Maximum retry attempts for this route; the node's when omitted */max_attempts?: number;
    /* Job priority for this route; the node's when omitted */priority?: number;
  }[];
  /* Job task identifier for the extraction worker */
  task_identifier?: string;
  /* Trigger events that fire the job on a business table. Ignored on a storage files table, where the trigger is always the status transition to uploaded (INSERT is rejected there: the row is still requested). */
  events?: ('INSERT' | 'UPDATE')[];
  /* Name of an upload/image domain column holding the file reference. When set, the trigger reads the object key, MIME type and bucket id out of that document (NEW.<file_field> ->> 'key', ...) instead of requiring key/mime_type/bucket_id columns beside it, and the MIME patterns match against <file_field> ->> 'mime'. The column may be an array (image[]/upload[]): the lane then runs once per element whose key is new to the array, and text_field (created as jsonb) and metadata_field hold one entry per element, as jsonb objects keyed by the element's object key. */
  file_field?: string;
  /* Custom payload key-to-source mapping for the job trigger. A source is either a column name or a read into a jsonb column ({"field": "upload", "path": ["key"]}). Defaults to the four file columns, or to the file_field document when file_field is set. */
  payload_custom?: {
    [key: string]: unknown;
  };
  /* Additional compound conditions beyond auto-generated filtering. Merged with the auto-generated conditions via AND. */
  trigger_conditions?: TriggerCondition | TriggerCondition[];
  /* Column on the trigger table that holds (or references) the entity_id for billing scope. Forwarded to the composed JobTrigger. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Forwarded to the composed JobTrigger. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from */obj_table: string;
    /* Schema of the related table (user-facing name, optional) */obj_schema?: string;
    /* Column on the related table that holds the entity_id */obj_field: string;
  };
  /* Job queue name for extraction tasks */
  queue_name?: string;
  /* Maximum number of retry attempts */
  max_attempts?: number;
  /* Job priority (lower = higher priority) */
  priority?: number;
}
/** Generic, MIME-scoped embedding node for file tables. Supports two modes: direct (whole-file to single vector, e.g. CLIP for images) when extraction is omitted, or extract (file to text to chunks to per-chunk vectors) when extraction config is provided; extract mode composes ProcessExtraction for the text (its task, MIME rule, queue and, on a storage files table, its result writer). On a storage files table it fires when the file reaches status = 'uploaded'; on a business table with a file column it fires on INSERT and on an UPDATE that changes the file; events, when given, replace that default. Composes SearchVector + JobTrigger + ProcessChunks (enabled by default in extract mode) internally. Multiple instances can coexist on the same table with different MIME scopes, field names, and embedding strategies. */
export interface ProcessFileEmbeddingParams {
  /* Name of the vector embedding column */
  field_name?: string;
  /* Vector dimensions (e.g. 512 for CLIP, 768 for nomic, 1536 for ada-002) */
  dimensions?: number;
  /* Index type for similarity search */
  index_method?: 'hnsw' | 'ivfflat';
  /* Distance metric */
  metric?: 'cosine' | 'l2' | 'ip';
  /* Index-specific options. HNSW: {m, ef_construction}. IVFFlat: {lists}. */
  index_options?: {
    [key: string]: unknown;
  };
  /* Embedding model identifier (e.g. "nomic-embed-text", "text-embedding-3-small", "clip-vit-base-patch32"). Included in the job payload so the worker knows which model to use. When null, the worker falls back to runtime config (llm_module / env vars). */
  embedding_model?: string;
  /* Embedding provider name (e.g. "ollama", "openai"). When null, the worker falls back to runtime config. */
  embedding_provider?: string;
  /* MIME type LIKE patterns to match. Multiple patterns are OR'd together. Examples: ['image/%'], ['application/pdf', 'text/%'], ['audio/%']. Defaults to ['image/%'] in direct mode and to ['application/pdf', 'text/%'] in extract mode. */
  mime_patterns?: string[];
  /* Job task identifier for the worker. In direct mode this is the embedding worker (default embedding:process_file_embedding); in extract mode this is the extraction worker (default document:extract_file_text). */
  task_identifier?: string;
  /* Trigger events that fire the job on a business table. Ignored on a storage files table, where the trigger is always the status transition to uploaded (INSERT is rejected there: the row is still requested). */
  events?: ('INSERT' | 'UPDATE')[];
  /* Name of an upload/image domain column holding the file reference. When set, the trigger reads the object key, MIME type and bucket id out of that document (NEW.<file_field> ->> 'key', ...) instead of requiring key/mime_type/bucket_id columns beside it, and the MIME patterns match against <file_field> ->> 'mime'. An array column (image[]/upload[]) is refused (PROCESS_FILE_EMBEDDING_ARRAY_FILE_FIELD_UNSUPPORTED): one vector column cannot hold a vector per element. */
  file_field?: string;
  /* Custom payload key-to-source mapping for the job trigger. A source is either a column name or a read into a jsonb column ({"field": "upload", "path": ["key"]}). Defaults to the four file columns, or to the file_field document when file_field is set. */
  payload_custom?: {
    [key: string]: unknown;
  };
  /* Additional compound conditions beyond auto-generated filtering. Merged with the auto-generated conditions via AND. */
  trigger_conditions?: TriggerCondition | TriggerCondition[];
  /* Typed bucket reference ({"$ref":"bucket","tags":[...],"type":...}) for the bucket the source files live in, when it is not the record's own bucket_id (which payload_custom already carries). Stamped into the trigger payload at attach time and resolved to coordinates at dispatch. */
  source_bucket?: {
    $ref: 'bucket';
    tags?: string[];
    key?: string;
    type?: 'public' | 'private' | 'temp';
  };
  /* Typed bucket reference for where derived outputs (thumbnails, resized variants, extracted assets) are written. Stamped into the trigger payload at attach time and resolved to coordinates at dispatch, so the function never selects a bucket. */
  variants_bucket?: {
    $ref: 'bucket';
    tags?: string[];
    key?: string;
    type?: 'public' | 'private' | 'temp';
  };
  /* Column on the trigger table that holds (or references) the entity_id for billing scope. Forwarded to the composed JobTrigger. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Forwarded to the composed JobTrigger. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from */obj_table: string;
    /* Schema of the related table (user-facing name, optional) */obj_schema?: string;
    /* Column on the related table that holds the entity_id */obj_field: string;
  };
  /* Text extraction configuration. When present, the node composes ProcessExtraction (output fields, MIME-conditional trigger on queue extraction with 5 attempts, and on a storage files table the <files>_write_extraction writer) and configures SearchVector with the text field as source_fields + stale tracking. When absent, the node operates in direct mode (single vector per file, no text extraction). */
  extraction?: {
    /* Field to store extracted text/markdown */text_field?: string;
    /* JSONB field for extraction metadata (page count, language, etc.) */metadata_field?: string;
    /* MIME types sent to another extraction function, as ProcessExtraction.routes: the first matching route takes a file, and the node's own mime_patterns and task take the rest. */routes?: {
      mime_patterns: string[];
      task_identifier: string;
    }[];
  };
  /* Whether to create a chunks table via ProcessChunks. Defaults to true when extraction is provided, false in direct mode. Set explicitly to override. */
  include_chunks?: boolean;
  /* Chunking configuration passed through to ProcessChunks. When include_chunks is true (or defaults to true in extract mode), these params configure the chunks table, embedding dimensions, strategy, etc. */
  chunks?: {
    /* Name of the text content column in the chunks table */content_field_name?: string;
    /* Maximum number of characters per chunk */chunk_size?: number;
    /* Number of overlapping characters between consecutive chunks */chunk_overlap?: number;
    /* Strategy for splitting text into chunks */chunk_strategy?: 'fixed' | 'sentence' | 'paragraph' | 'semantic';
    /* Field names from parent to copy into chunk metadata */metadata_fields?: string[];
    /* Text search indexes to create on the chunks content column. Omit to mirror the parent table's text search indexes. Set explicitly to override. */search_indexes?: ('fulltext' | 'bm25' | 'trigram')[];
    /* Whether to auto-enqueue a chunking job on insert/update */enqueue_chunking_job?: boolean;
    /* Task identifier for the chunking job queue */chunking_task_name?: string;
  };
}
/** Image-specific preset of ProcessFileEmbedding. Delegates to ProcessFileEmbedding with image-oriented defaults: dimensions=512 (CLIP), mime_patterns=['image/%'], task_identifier='embedding:process_file_embedding', direct mode only: there is no image extraction (OCR) worker, so extraction is refused. Every other parameter is forwarded through. */
export interface ProcessImageEmbeddingParams {
  /* Name of the vector embedding column */
  field_name?: string;
  /* Vector dimensions (default 512 for CLIP-style image embeddings) */
  dimensions?: number;
  /* Index type for similarity search */
  index_method?: 'hnsw' | 'ivfflat';
  /* Distance metric */
  metric?: 'cosine' | 'l2' | 'ip';
  /* Index-specific options. HNSW: {m, ef_construction}. IVFFlat: {lists}. */
  index_options?: {
    [key: string]: unknown;
  };
  /* Embedding model identifier (e.g. "clip-vit-base-patch32"). Included in the job payload so the worker knows which model to use. When null, the worker falls back to runtime config (llm_module / env vars). */
  embedding_model?: string;
  /* Embedding provider name (e.g. "ollama", "openai"). When null, the worker falls back to runtime config. */
  embedding_provider?: string;
  /* MIME type LIKE patterns to match. Multiple patterns are OR'd together. */
  mime_patterns?: string[];
  /* Job task identifier for the image embedding worker. The payload is the file row (file_id, key, mime_type, bucket_id), so the task must be a record worker that reads the object itself — not embedding:process_image_embedding, which embeds an image_url it is handed. */
  task_identifier?: string;
  /* Trigger events that fire the job */
  events?: ('INSERT' | 'UPDATE')[];
  /* Name of an upload/image domain column holding the file reference. When set, the trigger reads the object key, MIME type and bucket id out of that document (NEW.<file_field> ->> 'key', ...) instead of requiring key/mime_type/bucket_id columns beside it, and the MIME patterns match against <file_field> ->> 'mime'. An array column (image[]/upload[]) is refused (PROCESS_IMAGE_EMBEDDING_ARRAY_FILE_FIELD_UNSUPPORTED): one vector column cannot hold a vector per element. */
  file_field?: string;
  /* Custom payload key-to-source mapping for the job trigger. A source is either a column name or a read into a jsonb column ({"field": "upload", "path": ["key"]}). Defaults to the four file columns, or to the file_field document when file_field is set. */
  payload_custom?: {
    [key: string]: unknown;
  };
  /* Additional compound conditions beyond auto-generated filtering. Merged with the auto-generated conditions via AND. */
  trigger_conditions?: TriggerCondition | TriggerCondition[];
  /* Column on the trigger table that holds (or references) the entity_id for billing scope. Forwarded to the composed JobTrigger. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Forwarded to the composed JobTrigger. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from */obj_table: string;
    /* Schema of the related table (user-facing name, optional) */obj_schema?: string;
    /* Column on the related table that holds the entity_id */obj_field: string;
  };
}
/** Creates a job trigger for image variant generation. On a storage files table it fires when the file reaches status = 'uploaded'; on a business table with a file column it fires on INSERT and on an UPDATE that changes the file; events, when given, replace that default. The image worker generates resized, cropped, or reformatted versions (thumbnails, previews, WebP conversions, etc.), stores them beside the source object in the file's own bucket, and records each variant's name, key, format, dimensions and size: inside the file column's own document (its versions member) on a business table, in the manifest column on a storage files table. With no versions given the worker uses the default ladder (thumbnail, small, medium, large, xlarge), resolved when the job runs, and skips any version larger than the source. */
export interface ProcessImageVersionsParams {
  /* Array of version definitions. Each version specifies dimensions, format, and quality for a generated image variant. Optional: when omitted the worker resolves the default ladder at job time (thumbnail 160x160 cover, then small 320, medium 640, large 1280 and xlarge 1920 wide, WebP quality 80), so a later change to the default reaches tables already provisioned. A version larger than the source is skipped rather than upscaled. */
  versions?: {
    /* Version identifier (e.g., "thumb", "preview", "hero") */name: string;
    /* Target width in pixels */width?: number;
    /* Target height in pixels */height?: number;
    /* Resize fitting strategy */fit?: 'cover' | 'contain' | 'fill' | 'inside' | 'outside';
    /* Output image format */format?: 'jpeg' | 'png' | 'webp' | 'avif';
    /* Output quality (1-100) */quality?: number;
  }[];
  /* Files tables only: name of the jsonb column the variants manifest is written to. Created by the generator when absent; forwarded to the worker in the job payload. Rejected with file_field, where the manifest is written inside the file document. */
  versions_field?: string;
  /* MIME type LIKE patterns to match. Defaults to all image types except image/svg+xml, which is not rasterized unless a pattern given here asks for it. */
  mime_patterns?: string[];
  /* Job task identifier for the image processing worker */
  task_identifier?: string;
  /* Trigger events that fire the job on a business table. Ignored on a storage files table, where the trigger is always the status transition to uploaded (INSERT is rejected there: the row is still requested). */
  events?: ('INSERT' | 'UPDATE')[];
  /* Name of an upload/image domain column holding the file reference. When set, the trigger reads the object key, MIME type and bucket id out of that document (NEW.<file_field> ->> 'key', ...) instead of requiring key/mime_type/bucket_id columns beside it, and the MIME patterns match against <file_field> ->> 'mime'. The column may be an array (image[]/upload[]): the lane then runs once per element whose key is new to the array, and each element carries its own manifest in its versions member. */
  file_field?: string;
  /* Custom payload key-to-source mapping for the job trigger. A source is either a column name or a read into a jsonb column ({"field": "upload", "path": ["key"]}). Defaults to the four file columns, or to the file_field document when file_field is set. */
  payload_custom?: {
    [key: string]: unknown;
  };
  /* Additional compound conditions beyond auto-generated filtering. Merged with the auto-generated conditions via AND. */
  trigger_conditions?: TriggerCondition | TriggerCondition[];
  /* Column on the trigger table that holds (or references) the entity_id for billing scope. Forwarded to the composed JobTrigger. */
  entity_field?: string;
  /* FK lookup configuration for resolving entity_id through a related table. Forwarded to the composed JobTrigger. */
  entity_lookup?: {
    /* Name of the related table to look up entity_id from */obj_table: string;
    /* Schema of the related table (user-facing name, optional) */obj_schema?: string;
    /* Column on the related table that holds the entity_id */obj_field: string;
  };
  /* Job queue name for image processing tasks */
  queue_name?: string;
  /* Maximum number of retry attempts */
  max_attempts?: number;
  /* Job priority (lower = higher priority) */
  priority?: number;
}
/**
 * ===========================================================================
 * Authz node type parameters
 * ===========================================================================
 */
;
/** Allows all access. Generates TRUE expression. */
export type AuthzAllowAllParams = {};
/** Compound policy: the row must be owned by the current user (owner_field = current_user_id) AND the current user must hold an app membership (hardcoded membership_type=1). App-level analog of AuthzMemberOwner for global scopes with no entity key — authorship never survives losing app membership. */
export interface AuthzAppMemberOwnerParams {
  /* Column name containing the owner user ID (e.g., actor_id) */
  owner_field: string;
  /* Achievement level names to require (kind=level catalog rows, merged into the same mask) */
  levels?: string[];
  /* Capability names of any kind (capability, level, ...) merged into the same mask */
  capabilities?: string[];
  /* If true, require is_admin flag */
  is_admin?: boolean;
  /* If true, require is_owner flag */
  is_owner?: boolean;
  /* Per-row required permissions (DataCapabilities): a bit(n) column on this table that lists the permissions the user must have. A zero mask requires nothing. */
  mask_column?: string;
  /* Capability bits a member must hold, as a bit string. Capabilities or levels, when given, replace it. */
  mask?: string;
  /* The width the mask is padded to; by default the length of the mask. */
  bitlen?: number;
}
/** Checks whether the user is a member of the app. You can also require a specific permission. */
export interface AuthzAppMembershipParams {
  /* Achievement level names to require (kind=level catalog rows, merged into the same mask) */
  levels?: string[];
  /* Capability names of any kind (capability, level, ...) merged into the same mask */
  capabilities?: string[];
  /* If true, require is_admin flag */
  is_admin?: boolean;
  /* If true, require is_owner flag */
  is_owner?: boolean;
  /* Per-row required permissions (DataCapabilities): a bit(n) column on this table that lists the permissions the user must have. A zero mask requires nothing. */
  mask_column?: string;
  /* Capability bits a member must hold, as a bit string. Capabilities or levels, when given, replace it. */
  mask?: string;
  /* The width the mask is padded to; by default the length of the mask. */
  bitlen?: number;
}
/** Column-level write authorization. Generates BEFORE INSERT/UPDATE triggers that enforce an authorization node whenever a guarded column is written to a protected value or transitions. The write-time counterpart to RLS SELECT/WITH CHECK policies: any table can declare "only an actor satisfying <authz> may set column X". The nested authz value is a normal Authz node compiled by the standard RLS pipeline; row-referencing nodes have their protected-table column references rebound to NEW. The immutable rule delegates to the native DataImmutableFields generator. */
export interface AuthzColumnSecurityParams {
  /* Guarded columns that share the same rule and authorization (e.g. ["is_shared"]). */
  columns: string[];
  /* Write pattern that arms the guard: set_true/set_false (column set to that boolean), set_values (column set to one of values), not_values (column set to a non-NULL value outside values), writable_when (column written/changed at all), transition (OLD->NEW pairs in allowed), immutable (delegates to DataImmutableFields). */
  rule: 'set_true' | 'set_false' | 'set_values' | 'not_values' | 'writable_when' | 'transition' | 'immutable';
  /* An Authz expression (one node such as {"AuthzAppMembership": {...}}, or AND, OR or NOT over nodes) that must be satisfied to perform the guarded write. Required for all rules except immutable. */
  authz?: {
    [key: string]: unknown;
  };
  /* For rule=set_values: the protected values that arm the guard. For rule=not_values: the allowed values; any non-NULL value outside them arms the guard. */
  values?: string[];
  /* For rule=transition: allowed guarded transitions expressed as "from->to" (e.g. ["member->admin"]). */
  allowed?: string[];
  /* When true, the system role (AuthzSystemOnly) bypasses the guard so provisioning/seed paths without a JWT principal can write freely. */
  allow_system?: boolean;
  /* Machine-readable code prefixed onto the raised error message (e.g. MANAGED_DOMAIN_PUBLISH_FORBIDDEN). */
  error_code?: string;
  /* Human-readable message raised when the guard denies the write. */
  error_message?: string;
  /* Conditions on the row being written; the guard arms only when the write matches the rule and the row meets them. */
  conditions?: {
    [key: string]: unknown;
  } | {
    [key: string]: unknown;
  }[];
}
/** Composite authorization policy that combines multiple authorization nodes using boolean logic (AND/OR). The data field contains a JSONB AST with nested authorization nodes. */
export interface AuthzCompositeParams {
  /* Array of authorization nodes combined with OR */
  OR?: {
    [key: string]: unknown;
  }[];
  /* Array of authorization nodes combined with AND */
  AND?: {
    [key: string]: unknown;
  }[];
  /* A single authorization node to negate */
  NOT?: {
    [key: string]: unknown;
  };
}
/** Passes when the row's database column equals the session's pinned database claim (jwt.claims.database_id). Consults no principal, membership or entity, so it admits a connection whose identity the platform sets — such as a cloud function's database connection, whose claim comes from the connection and cannot widen it — to exactly the database that connection is bound to. A session with no claim fails loudly rather than reading nothing. */
export interface AuthzDatabaseClaimParams {
  /* Column carrying the row's database id */
  entity_field?: string;
  /* A schema whose database must be the claimed one, in place of a column; the rule then reads no column. */
  schema_id?: string;
  /* Only connections the platform attests for the claimed database pass. */
  lane_attested?: boolean;
}
/** Denies all access. Generates FALSE expression. */
export type AuthzDenyAllParams = {};
/** Direct equality comparison between a table column and the current user ID. Simplest authorization pattern with no subqueries. */
export interface AuthzDirectOwnerParams {
  /* Column name containing the owner user ID (e.g., owner_id) */
  entity_field: string;
}
/** OR logic for multiple ownership fields. Checks if current user matches any of the specified fields. */
export interface AuthzDirectOwnerAnyParams {
  /* Array of column names to check for ownership */
  entity_fields: string[];
}
/** Checks whether the user belongs to the organization or group linked to this record. */
export interface AuthzEntityMembershipParams {
  /* Column name referencing the entity (e.g., entity_id, org_id) */
  entity_field: string;
  /* Member list column to use for the entity match */
  sel_field?: string;
  /* The team kind: 2=org, 3+=dynamic entity types. */
  membership_type?: number;
  /* Entity type prefix (e.g. 'org', 'channel', 'department'), resolved to its membership_type; use it instead of membership_type for readability. */
  entity_type?: string;
  /* Achievement level names to require (kind=level catalog rows, merged into the same mask) */
  levels?: string[];
  /* Capability names of any kind (capability, level, ...) merged into the same mask */
  capabilities?: string[];
  /* Per-row required permissions (DataCapabilities): a bit(n) column on this table that lists the permissions the user must have. Narrows access row by row without joining a grant table; a zero mask requires nothing. Composes with capabilities — both checks must pass. */
  mask_column?: string;
  /* If true, require is_admin flag */
  is_admin?: boolean;
  /* If true, require is_owner flag */
  is_owner?: boolean;
  /* Capability bits a member must hold, as a bit string. Capabilities or levels, when given, replace it. */
  mask?: string;
  /* The width the mask is padded to; by default the length of the mask. */
  bitlen?: number;
}
/** Path-scoped file sharing via ltree containment. Grants access when a path_shares row matches the current user, bucket, and an ancestor path with the required permission. */
export interface AuthzFilePathParams {
  /* UUID of the path_shares table (alternative to shares_schema/shares_table) */
  shares_table_id?: string;
  /* Schema of the path_shares table (or use shares_table_id) */
  shares_schema?: string;
  /* Name of the path_shares table (or use shares_table_id) */
  shares_table?: string;
  /* UUID of the files table (alternative to files_schema/files_table) */
  files_table_id?: string;
  /* Schema of the files table (or use files_table_id) */
  files_schema?: string;
  /* Name of the files table (or use files_table_id) */
  files_table?: string;
  /* Boolean column on the path_shares table that grants the required permission (e.g. can_read, can_write) */
  capability_field: string;
  /* Column on the files table referencing the bucket */
  bucket_field?: string;
  /* Ltree column on the files table representing the file path */
  path_field?: string;
}
/** Check if current user is in an array column on the same row. */
export interface AuthzMemberListParams {
  /* Column name containing the array of user IDs */
  array_field: string;
}
/** Compound policy: the row must be owned by the current user (owner_field = current_user_id) AND the current user must be a member of the entity referenced by entity_field. Combines direct ownership with entity membership — the actor can only access rows they own within entities they belong to. */
export interface AuthzMemberOwnerParams {
  /* Column name containing the owner user ID (e.g., owner_id) */
  owner_field: string;
  /* Column name referencing the entity (e.g., entity_id) */
  entity_field: string;
  /* Member list column to use for the entity match */
  sel_field?: string;
  /* The team kind: 2=org, 3+=dynamic entity types. */
  membership_type?: number;
  /* Entity type prefix (e.g. 'org', 'channel', 'department'), resolved to its membership_type; use it instead of membership_type for readability. */
  entity_type?: string;
  /* Achievement level names to require (kind=level catalog rows, merged into the same mask) */
  levels?: string[];
  /* Capability names of any kind (capability, level, ...) merged into the same mask */
  capabilities?: string[];
  /* If true, require is_admin flag */
  is_admin?: boolean;
  /* If true, require is_owner flag */
  is_owner?: boolean;
  /* Per-row required permissions (DataCapabilities): a bit(n) column on this table that lists the permissions the user must have. A zero mask requires nothing. */
  mask_column?: string;
  /* Capability bits a member must hold, as a bit string. Capabilities or levels, when given, replace it. */
  mask?: string;
  /* The width the mask is padded to; by default the length of the mask. */
  bitlen?: number;
}
/** Compares the session's principal claim to its user claim to refuse callers acting as a separate principal. It does not refuse user-bound API keys. Typically applied as a restrictive policy alongside a permissive membership policy. */
export type AuthzNoPrincipalParams = {};
/** Blocks changes by users marked read-only in the member list. Pair it with AuthzEntityMembership to check that the user is a member in the first place. */
export interface AuthzNotReadOnlyParams {
  /* Column name referencing the entity (e.g., entity_id, org_id) */
  entity_field: string;
  /* The team kind: 2=org, 3+=dynamic entity types. */
  membership_type?: number;
  /* Entity type prefix (e.g. 'org', 'channel', 'department'), resolved to its membership_type; use it instead of membership_type for readability. */
  entity_type?: string;
}
/** Organizational hierarchy visibility using closure table. Managers can see subordinate data or subordinates can see manager data. */
export interface AuthzOrgHierarchyParams {
  /* down=manager sees subordinates, up=subordinate sees managers */
  direction: 'up' | 'down';
  /* Field referencing the org entity */
  entity_field?: string;
  /* Field referencing the user (e.g., owner_id) */
  anchor_field: string;
  /* Optional max depth to limit visibility */
  max_depth?: number;
}
/** Peer visibility through shared entity membership. Authorizes access to user-owned rows when the owner and current user are both members of the same entity. */
export interface AuthzPeerOwnershipParams {
  /* Column name on protected table referencing the owning user (e.g., owner_id) */
  owner_field: string;
  /* The team kind: 2=org, 3+=dynamic entity types. */
  membership_type?: number;
  /* Entity type prefix (e.g. 'org', 'channel', 'department'), resolved to its membership_type; use it instead of membership_type for readability. */
  entity_type?: string;
  /* Achievement level names to require (kind=level catalog rows, merged into the same mask) */
  levels?: string[];
  /* Capability names of any kind (capability, level, ...) merged into the same mask */
  capabilities?: string[];
  /* If true, require is_admin flag on current user membership */
  is_admin?: boolean;
  /* If true, require is_owner flag on current user membership */
  is_owner?: boolean;
  /* Per-row required permissions (DataCapabilities): a bit(n) column on this table that lists the permissions the user must have. A zero mask requires nothing. */
  mask_column?: string;
  /* Capability bits a member must hold, as a bit string. Capabilities or levels, when given, replace it. */
  mask?: string;
  /* The width the mask is padded to; by default the length of the mask. */
  bitlen?: number;
}
/** Published state access control. Restricts access to records that are published. */
export interface AuthzPublishableParams {
  /* Boolean field indicating published state */
  is_published_field?: string;
  /* Timestamp field for publish time */
  published_at_field?: string;
  /* Require published_at to be non-null and <= now() */
  require_published_at?: boolean;
}
/** Checks membership through a linked table, such as whether the user belongs to the organization linked there. */
export interface AuthzRelatedEntityMembershipParams {
  /* Column name on protected table referencing the join table */
  entity_field: string;
  /* Member list column to use for the entity match */
  sel_field?: string;
  /* Member list column to match to the related table */
  sprt_join_field?: string;
  /* The team kind: 2=org, 3+=dynamic entity types. */
  membership_type?: number;
  /* Entity type prefix (e.g. 'org', 'channel', 'department'), resolved to its membership_type; use it instead of membership_type for readability. */
  entity_type?: string;
  /* UUID of the join table (alternative to obj_schema/obj_table) */
  obj_table_id?: string;
  /* Schema of the join table (or use obj_table_id) */
  obj_schema?: string;
  /* Name of the join table (or use obj_table_id) */
  obj_table?: string;
  /* UUID of field on join table (alternative to obj_field) */
  obj_field_id?: string;
  /* Choose the column on the linked table that identifies the organization, group, or other membership target. */
  obj_field?: string;
  /* Achievement level names to require (kind=level catalog rows, merged into the same mask) */
  levels?: string[];
  /* Capability names of any kind (capability, level, ...) merged into the same mask */
  capabilities?: string[];
  /* If true, require is_admin flag */
  is_admin?: boolean;
  /* If true, require is_owner flag */
  is_owner?: boolean;
  /* Select sel_field from the related row instead of the team id; the platform's own related policies set it with sel_field "id". */
  sel_obj?: boolean;
  /* Per-row required permissions (DataCapabilities): a bit(n) column on this table that lists the permissions the user must have. A zero mask requires nothing. */
  mask_column?: string;
  /* Capability bits a member must hold, as a bit string. Capabilities or levels, when given, replace it. */
  mask?: string;
  /* The width the mask is padded to; by default the length of the mask. */
  bitlen?: number;
}
/** Array membership check in a related table. */
export interface AuthzRelatedMemberListParams {
  /* UUID of the related table (alternative to owned_schema/owned_table) */
  owned_table_id?: string;
  /* Schema of the related table (or use owned_table_id) */
  owned_schema?: string;
  /* Name of the related table (or use owned_table_id) */
  owned_table?: string;
  /* Array column in related table */
  owned_table_key: string;
  /* FK column in related table */
  owned_table_ref_key: string;
  /* PK column in protected table */
  this_object_key: string;
}
/** Allows access only when the current user owns the row and belongs to the entity referenced by a related row. If the user loses membership, owning the row no longer gives them access. */
export interface AuthzRelatedMemberOwnerParams {
  /* Column name containing the owner user ID (e.g., actor_id) */
  owner_field: string;
  /* Column name on protected table referencing the join table */
  entity_field: string;
  /* Member list column to use for the entity match */
  sel_field?: string;
  /* Member list column to match to the related table */
  sprt_join_field?: string;
  /* The team kind: 2=org, 3+=dynamic entity types. */
  membership_type?: number;
  /* Entity type prefix (e.g. 'org', 'channel', 'department'), resolved to its membership_type; use it instead of membership_type for readability. */
  entity_type?: string;
  /* UUID of the join table (alternative to obj_schema/obj_table) */
  obj_table_id?: string;
  /* Schema of the join table (or use obj_table_id) */
  obj_schema?: string;
  /* Name of the join table (or use obj_table_id) */
  obj_table?: string;
  /* UUID of field on join table (alternative to obj_field) */
  obj_field_id?: string;
  /* Column on the related table to match to the entity ID in the member list */
  obj_field?: string;
  /* Achievement level names to require (kind=level catalog rows, merged into the same mask) */
  levels?: string[];
  /* Capability names of any kind (capability, level, ...) merged into the same mask */
  capabilities?: string[];
  /* If true, require is_admin flag */
  is_admin?: boolean;
  /* If true, require is_owner flag */
  is_owner?: boolean;
  /* Select sel_field from the related row instead of the team id; the platform's own related policies set it with sel_field "id". */
  sel_obj?: boolean;
  /* Per-row required permissions (DataCapabilities): a bit(n) column on this table that lists the permissions the user must have. A zero mask requires nothing. */
  mask_column?: string;
  /* Capability bits a member must hold, as a bit string. Capabilities or levels, when given, replace it. */
  mask?: string;
  /* The width the mask is padded to; by default the length of the mask. */
  bitlen?: number;
}
/** Allows access when the current user and the owner are members of the same entity. Unlike AuthzPeerOwnership, it looks up the owner on a related row. */
export interface AuthzRelatedPeerOwnershipParams {
  /* Column name on protected table referencing the related table (e.g., message_id) */
  entity_field: string;
  /* The team kind: 2=org, 3+=dynamic entity types. */
  membership_type?: number;
  /* Entity type prefix (e.g. 'org', 'channel', 'department'), resolved to its membership_type; use it instead of membership_type for readability. */
  entity_type?: string;
  /* UUID of the related table (alternative to obj_schema/obj_table) */
  obj_table_id?: string;
  /* Schema of the related table (or use obj_table_id) */
  obj_schema?: string;
  /* Name of the related table (or use obj_table_id) */
  obj_table?: string;
  /* UUID of field on related table containing the owner user ID (alternative to obj_field) */
  obj_field_id?: string;
  /* Field name on related table containing the owner user ID (e.g., sender_id) */
  obj_field?: string;
  /* Field on related table to select for matching entity_field */
  obj_ref_field?: string;
  /* Achievement level names to require (kind=level catalog rows, merged into the same mask) */
  levels?: string[];
  /* Capability names of any kind (capability, level, ...) merged into the same mask */
  capabilities?: string[];
  /* If true, require is_admin flag on current user membership */
  is_admin?: boolean;
  /* If true, require is_owner flag on current user membership */
  is_owner?: boolean;
  /* Per-row required permissions (DataCapabilities): a bit(n) column on this table that lists the permissions the user must have. A zero mask requires nothing. */
  mask_column?: string;
  /* Capability bits a member must hold, as a bit string. Capabilities or levels, when given, replace it. */
  mask?: string;
  /* The width the mask is padded to; by default the length of the mask. */
  bitlen?: number;
}
/** Restricts access to system-initiated operations (triggers, background jobs). Checks jwt.claims.role_type = "system". Normal API requests default to "user" and are denied. Use for INSERT policies on append-only event/audit/usage tables. */
export type AuthzSystemOnlyParams = {};
/** Time-window based access control. Restricts access based on valid_from and/or valid_until timestamps. At least one of valid_from_field or valid_until_field must be provided. */
export interface AuthzTemporalParams {
  /* Column for start time (at least one of valid_from_field or valid_until_field required) */
  valid_from_field?: string;
  /* Column for end time (at least one of valid_from_field or valid_until_field required) */
  valid_until_field?: string;
  /* Include start boundary */
  valid_from_inclusive?: boolean;
  /* Include end boundary */
  valid_until_inclusive?: boolean;
}
/** Check the protected row's own column against an allowed set of values. */
export interface AuthzValueAllowedParams {
  /* Column on the protected table to check */
  column: string;
  /* Allowed values as a constant list, or a local column name containing the allowed values */
  allowed: string | (string | boolean | number | null)[];
  /* Operator to use for the value check */
  operator: 'in' | 'any' | 'overlap' | 'contains' | 'contained';
}
/** EXISTS check in a referenced table joined by a local column, with optional additional conditions. */
export interface AuthzValueExistsParams {
  /* UUID of the referenced table (alternative to ref_schema/ref_table) */
  ref_table_id?: string;
  /* Schema of the referenced table. Omit it for a table in the same blueprint. */
  ref_schema?: string;
  /* Name of the referenced table: with ref_schema, or alone for a table in the same blueprint (or use ref_table_id) */
  ref_table?: string;
  /* Reference to a table an installed module generated, resolved during blueprint construction (alternative to ref_table_id / ref_schema + ref_table) */
  ref_module?: {
    /* Module type owning the table, e.g. "agent" */type: string;
    /* Logical table key within the module, e.g. "thread" */table: string;
    /* Scope of the module instance, e.g. "app" or "org" */scope?: string;
    /* Prefix of the module instance, for entity-scoped installations */prefix?: string;
  };
  /* Join conditions between the protected row and the referenced table */
  join: {
    /* Column on the protected table */local_column: string;
    /* Column on the referenced table */ref_column: string;
    /* Join operator */operator?: '=' | '!=' | '>' | '<' | '>=' | '<=';
  }[];
  /* Optional higher-level condition JSON applied to the referenced table (row alias d) */
  conditions?: {
    [key: string]: unknown;
  }[] | {
    [key: string]: unknown;
  };
  /* A further row that must exist in a third table, joined to the referenced row (alias b unless ref_alias says otherwise). */
  exists?: {
    /* UUID of the third table (alternative to ref_schema/ref_table) */ref_table_id?: string;
    /* Schema of the third table (or use ref_table_id) */ref_schema?: string;
    /* Name of the third table (or use ref_table_id) */ref_table?: string;
    /* Alias of the third table in the join */ref_alias?: string;
    /* Join conditions between the referenced row and the third table */join?: {
      /* Column on the referenced table */local_column: string;
      /* Column on the third table */ref_column: string;
      /* Join operator */operator?: '=' | '!=' | '>' | '<' | '>=' | '<=';
    }[];
    /* Optional condition JSON applied to the third table */conditions?: {
      [key: string]: unknown;
    }[] | {
      [key: string]: unknown;
    };
  };
}
/** EXISTS check in a referenced table joined by a local column, with a value/array match on a referenced column and optional additional conditions. */
export interface AuthzValueMatchParams {
  /* UUID of the referenced table (alternative to ref_schema/ref_table) */
  ref_table_id?: string;
  /* Schema of the referenced table (or use ref_table_id) */
  ref_schema?: string;
  /* Name of the referenced table (or use ref_table_id) */
  ref_table?: string;
  /* Reference to a table an installed module generated, resolved during blueprint construction (alternative to ref_table_id / ref_schema + ref_table) */
  ref_module?: {
    /* Module type owning the table, e.g. "agent" */type: string;
    /* Logical table key within the module, e.g. "thread" */table: string;
    /* Scope of the module instance, e.g. "app" or "org" */scope?: string;
    /* Prefix of the module instance, for entity-scoped installations */prefix?: string;
  };
  /* Join conditions between the protected row and the referenced table */
  join: {
    /* Column on the protected table */local_column: string;
    /* Column on the referenced table */ref_column: string;
    /* Join operator */operator?: '=' | '!=' | '>' | '<' | '>=' | '<=';
  }[];
  /* Value match on a referenced column */
  match: {
    /* Column on the referenced table to match */ref_column: string;
    /* Allowed values as a constant list, or a local column name containing the allowed values */allowed: string | (string | boolean | number | null)[];
    /* Operator to use for the match */operator: 'in' | 'any' | 'overlap' | 'contains' | 'contained';
  };
  /* Optional higher-level condition JSON applied to the referenced table (row alias d) */
  conditions?: {
    [key: string]: unknown;
  }[] | {
    [key: string]: unknown;
  };
  /* A further row that must exist in a third table, joined to the referenced row (alias b unless ref_alias says otherwise). */
  exists?: {
    /* UUID of the third table (alternative to ref_schema/ref_table) */ref_table_id?: string;
    /* Schema of the third table (or use ref_table_id) */ref_schema?: string;
    /* Name of the third table (or use ref_table_id) */ref_table?: string;
    /* Alias of the third table in the join */ref_alias?: string;
    /* Join conditions between the referenced row and the third table */join?: {
      /* Column on the referenced table */local_column: string;
      /* Column on the third table */ref_column: string;
      /* Join operator */operator?: '=' | '!=' | '>' | '<' | '>=' | '<=';
    }[];
    /* Optional condition JSON applied to the third table */conditions?: {
      [key: string]: unknown;
    }[] | {
      [key: string]: unknown;
    };
  };
}
/**
 * ===========================================================================
 * Relation node type parameters
 * ===========================================================================
 */
;
/** Creates a foreign key field on the source table referencing the target table. Auto-derives the FK field name from the target table name using inflection (e.g., projects derives project_id). delete_action is required and must be explicitly provided by the caller. */
export interface RelationBelongsToParams {
  /* Table that will have the FK field added */
  source_table_id: string;
  /* Table being referenced by the FK */
  target_table_id: string;
  /* FK field name on the source table. Auto-derived from target table name if omitted (e.g., projects → project_id) */
  field_name?: string;
  /* FK delete action: c=CASCADE, r=RESTRICT, n=SET NULL, d=SET DEFAULT, a=NO ACTION. Required. */
  delete_action: 'c' | 'r' | 'n' | 'd' | 'a';
  /* Whether the FK field is NOT NULL */
  is_required?: boolean;
  /* Columns both tables carry that the referenced row must share with the referencing row (e.g. ["entity_id"], or ["project_id"] for a stage of the same project). Adds a hidden composite FK (field_name, ...scope_fields) -> target (id, ...scope_fields) plus the target unique key it needs, so a row cannot point at another scope's row even when it knows the id. */
  scope_fields?: string[];
}
/** Creates a foreign key field on the target table referencing the source table. Inverse of RelationBelongsTo — same FK, different perspective. "projects has many tasks" creates tasks.project_id. Auto-derives the FK field name from the source table name using inflection. delete_action is required and must be explicitly provided by the caller. */
export interface RelationHasManyParams {
  /* Parent table being referenced by the FK (e.g., projects in projects has many tasks) */
  source_table_id: string;
  /* Child table that receives the FK field (e.g., tasks in projects has many tasks) */
  target_table_id: string;
  /* FK field name on the target table. Auto-derived from source table name if omitted (e.g., projects derives project_id) */
  field_name?: string;
  /* FK delete action: c=CASCADE, r=RESTRICT, n=SET NULL, d=SET DEFAULT, a=NO ACTION. Required. */
  delete_action: 'c' | 'r' | 'n' | 'd' | 'a';
  /* Whether the FK field is NOT NULL */
  is_required?: boolean;
}
/** Creates a foreign key field with a unique constraint on the source table referencing the target table. Enforces 1:1 cardinality. Auto-derives the FK field name from the target table name using inflection. delete_action is required and must be explicitly provided by the caller. */
export interface RelationHasOneParams {
  /* Table that will have the FK field and unique constraint */
  source_table_id: string;
  /* Table being referenced by the FK */
  target_table_id: string;
  /* FK field name on the source table. Auto-derived from target table name if omitted (e.g., users → user_id) */
  field_name?: string;
  /* FK delete action: c=CASCADE, r=RESTRICT, n=SET NULL, d=SET DEFAULT, a=NO ACTION. Required. */
  delete_action: 'c' | 'r' | 'n' | 'd' | 'a';
  /* Whether the FK field is NOT NULL */
  is_required?: boolean;
}
/** Creates a junction table between source and target tables with auto-derived naming and FK fields. The trigger creates a bare table (no implicit DataId), adds FK fields to both tables, optionally creates a composite PK (use_composite_key), then forwards all security config to secure_table_provision as-is. The trigger never injects values the caller did not provide. Junction table FKs always CASCADE on delete. */
export interface RelationManyToManyParams {
  /* First table in the M:N relationship */
  source_table_id: string;
  /* Second table in the M:N relationship */
  target_table_id: string;
  /* Existing junction table to use. If uuid_nil(), a new bare table is created */
  junction_table_id?: string;
  /* Junction table name. Auto-derived from both table names if omitted (e.g., projects + tags derives project_tags) */
  junction_table_name?: string;
  /* FK field name on junction for source table. Auto-derived if omitted (e.g., projects derives project_id) */
  source_field_name?: string;
  /* FK field name on junction for target table. Auto-derived if omitted (e.g., tags derives tag_id) */
  target_field_name?: string;
  /* When true, creates a composite PK from the two FK fields. When false, no PK is created by the trigger (use nodes with DataId for UUID PK). Mutually exclusive with nodes containing DataId. */
  use_composite_key?: boolean;
  /* Array of node objects for field creation on junction table. Each object has a $type key (e.g. DataId, DataEntityMembership) and optional data keys. Forwarded to secure_table_provision as-is. Empty array means no additional fields. */
  nodes?: {
    [key: string]: unknown;
  }[];
  /* Unified grant objects for the junction table. Each entry is { roles: string[], privileges: string[][] }. Forwarded to secure_table_provision as-is. Default: [] */
  grants?: {
    roles: string[];
    privileges: string[][];
  }[];
  /* RLS policy objects for the junction table. Each entry has $type (Authz* generator), optional data, privileges, policy_role, permissive, policy_name. Forwarded to secure_table_provision as-is. Default: [] */
  policies?: {
    $type: string;
    data?: {
      [key: string]: unknown;
    };
    privileges?: string[];
    policy_role?: string;
    permissive?: boolean;
    policy_name?: string;
  }[];
}
/** Declares a spatial predicate between two existing geometry/geography columns. It records the relation, and the backend tags the owner column with a @spatialRelation smart tag, so the GraphQL API can expose it as a cross-table filter. Metadata-only: both source_field and target_field must already exist on their tables. Idempotent on (source_table_id, name). One direction per tag — author two RelationSpatial entries if symmetry is desired. */
export interface RelationSpatialParams {
  /* Table that owns the relation (the @spatialRelation tag is emitted on the owner column of this table) */
  source_table_id: string;
  /* Geometry/geography column on source_table that carries the @spatialRelation smart tag */
  source_field_id: string;
  /* Table being referenced by the spatial predicate */
  target_table_id: string;
  /* Geometry/geography column on target_table that the predicate is evaluated against */
  target_field_id: string;
  /* Relation name (stable, snake_case). Becomes the generated filter field name in GraphQL (e.g. nearby_clinic). Unique per (source_table_id, name) — idempotency key. */
  name: string;
  /* PostGIS spatial predicate. One of the 8 whitelisted operators. st_dwithin requires param_name. */
  operator: 'st_contains' | 'st_within' | 'st_intersects' | 'st_covers' | 'st_coveredby' | 'st_overlaps' | 'st_touches' | 'st_dwithin';
  /* Parameter name for parametric operators (currently only st_dwithin, which needs a distance argument). Must be NULL for all other operators. Enforced by table CHECK. */
  param_name?: string;
}
/**
 * ===========================================================================
 * View node type parameters
 * ===========================================================================
 */
;
/** View with GROUP BY and aggregate functions. Useful for summary/reporting views. */
export interface ViewAggregatedParams {
  /* UUID of the source table */
  source_table_id: string;
  /* Field names to group by */
  group_by_fields: string[];
  /* Array of aggregate specifications */
  aggregates: {
    function: 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX';
    /* Field to aggregate (or * for COUNT) */field?: string;
    /* Output column name */alias: string;
  }[];
}
/** Advanced view using composite AST for the query. Use when other node types are insufficient (CTEs, UNIONs, complex subqueries, etc.). */
export interface ViewCompositeParams {
  /* Composite SELECT query AST (JSONB) */
  query_ast: {
    [key: string]: unknown;
  };
}
/** Table projection with an Authz* filter baked into the view definition. The view only returns records matching the filter. */
export interface ViewFilteredTableParams {
  /* UUID of the source table */
  source_table_id: string;
  /* Authz* node type name (e.g., AuthzDirectOwner, AuthzPublishable) */
  filter_type: string;
  /* Parameters for the Authz* filter type */
  filter_data?: {
    [key: string]: unknown;
  };
  /* Optional array of field UUIDs to include (alternative to field_names) */
  field_ids?: string[];
  /* Optional array of field names to include (alternative to field_ids) */
  field_names?: string[];
}
/** View that joins multiple tables together. Supports INNER, LEFT, RIGHT, and FULL joins. */
export interface ViewJoinedTablesParams {
  /* UUID of the primary (left-most) table */
  primary_table_id: string;
  /* Optional array of column names to include from the primary table */
  primary_columns?: string[];
  /* Array of join specifications */
  joins: {
    /* UUID of the joined table */table_id: string;
    join_type?: 'INNER' | 'LEFT' | 'RIGHT' | 'FULL';
    /* Field on primary table */primary_field: string;
    /* Field on joined table */join_field: string;
    /* Optional column names to include from this joined table */columns?: string[];
  }[];
  /* Optional array of field UUIDs to include (alternative to per-table columns) */
  field_ids?: string[];
}
/** Simple column selection from a single source table. Projects all or specific fields. */
export interface ViewTableProjectionParams {
  /* UUID of the source table to project from */
  source_table_id: string;
  /* Optional array of field UUIDs to include (all fields if omitted) */
  field_ids?: string[];
  /* Optional array of field names to include (alternative to field_ids) */
  field_names?: string[];
}
/**
 * ===========================================================================
 * Structural types — Static fallback (no _meta provided)
 * ===========================================================================
 */
;
/** What runs on the files of an upload or image field. Each key is a lane and provisions the same node an entry in nodes[] would, with file_field filled in; naming the field in such a node instead leaves that lane to the node. */
export interface BlueprintFieldProcessing {
  /** Image fields. Resized versions of the image, written into the image document as `versions`. On by default with the default set of sizes; a list states the versions instead, an object any ProcessImageVersions parameter, false turns it off. */
  versions?: boolean | NonNullable<ProcessImageVersionsParams['versions']> | Omit<ProcessImageVersionsParams, 'file_field'>;
  /** Image and upload fields. A vector embedding of the file. Off by default; true takes the node defaults, an object any ProcessImageEmbedding (image) or ProcessFileEmbedding (upload) parameter. The vector column is `<field>_embedding` unless `field_name` names it. */
  embedding?: boolean | Omit<ProcessImageEmbeddingParams, 'file_field'> | Omit<ProcessFileEmbeddingParams, 'file_field'>;
  /** Upload fields. Text and metadata extracted from the file. Off by default; true takes the node defaults, an object any ProcessExtraction parameter. The columns are `<field>_text` and `<field>_metadata` unless `text_field` / `metadata_field` name them. */
  extraction?: boolean | Omit<ProcessExtractionParams, 'file_field'>;
}
/** A custom field (column) to add to a blueprint table. */
export interface BlueprintField {
  /** The column name. */
  name: string;
  /** The structured PostgreSQL type (e.g., { name: "text" }). */
  type: FieldType;
  /** Whether the column has a NOT NULL constraint. */
  is_required?: boolean;
  /** The structured default (e.g., { value: "pending" }). */
  default?: FieldDefault;
  min?: number;
  max?: number;
  regexp?: string;
  index?: 'btree' | 'gin' | 'gist' | 'brin' | 'hash';
  /** Comment/description for this field. */
  description?: string;
  /** Whether the column can change after a row is created. "api": it cannot be changed through the API. "none": it can. Left out, a primary-key column is "api" and any other column is "none". */
  immutable?: 'api' | 'none';
  /** Upload and image fields only. The processing lanes that run on the field's files. Omitted, an image field newly added by the blueprint renders the default versions and nothing else runs; false runs nothing. */
  processing?: false | BlueprintFieldProcessing;
}
/** A WITH CHECK override node for an UPDATE policy. Its expression governs the resulting row while the main policy node governs the targeted row. */
export interface BlueprintPolicyWithCheck {
  /** Authz* policy type name for the WITH CHECK expression. */
  $type: 'AuthzAllowAll' | 'AuthzAppMemberOwner' | 'AuthzAppMembership' | 'AuthzComposite' | 'AuthzDatabaseClaim' | 'AuthzDenyAll' | 'AuthzDirectOwner' | 'AuthzDirectOwnerAny' | 'AuthzEntityMembership' | 'AuthzFilePath' | 'AuthzMemberList' | 'AuthzMemberOwner' | 'AuthzNoPrincipal' | 'AuthzNotReadOnly' | 'AuthzOrgHierarchy' | 'AuthzPeerOwnership' | 'AuthzPublishable' | 'AuthzRelatedEntityMembership' | 'AuthzRelatedMemberList' | 'AuthzRelatedMemberOwner' | 'AuthzRelatedPeerOwnership' | 'AuthzSystemOnly' | 'AuthzTemporal' | 'AuthzValueAllowed' | 'AuthzValueExists' | 'AuthzValueMatch';
  /** Policy-specific data (structure varies by policy type). */
  data?: Record<string, unknown>;
}
/** An RLS policy entry for a blueprint table. Uses $type to match the blueprint JSON convention. */
export interface BlueprintPolicy {
  /** Authz* policy type name (e.g., "AuthzDirectOwner", "AuthzAllowAll"). */
  $type: 'AuthzAllowAll' | 'AuthzAppMemberOwner' | 'AuthzAppMembership' | 'AuthzComposite' | 'AuthzDatabaseClaim' | 'AuthzDenyAll' | 'AuthzDirectOwner' | 'AuthzDirectOwnerAny' | 'AuthzEntityMembership' | 'AuthzFilePath' | 'AuthzMemberList' | 'AuthzMemberOwner' | 'AuthzNoPrincipal' | 'AuthzNotReadOnly' | 'AuthzOrgHierarchy' | 'AuthzPeerOwnership' | 'AuthzPublishable' | 'AuthzRelatedEntityMembership' | 'AuthzRelatedMemberList' | 'AuthzRelatedMemberOwner' | 'AuthzRelatedPeerOwnership' | 'AuthzSystemOnly' | 'AuthzTemporal' | 'AuthzValueAllowed' | 'AuthzValueExists' | 'AuthzValueMatch';
  /** Privileges this policy applies to (e.g., ["select"], ["insert", "update", "delete"]). */
  privileges?: string[];
  /** Whether this policy is permissive (true) or restrictive (false). Defaults to true. */
  permissive?: boolean;
  /** Role for this policy. Defaults to "authenticated". */
  policy_role?: string;
  /** Optional custom name for this policy. */
  policy_name?: string;
  /** Policy-specific data (structure varies by policy type). */
  data?: Record<string, unknown>;
  /** Optional WITH CHECK override node. Only valid for UPDATE policies; when omitted, WITH CHECK inherits the USING expression. */
  with_check?: BlueprintPolicyWithCheck;
}
/** A source field contributing to a full-text search tsvector column. */
export interface BlueprintFtsSource {
  /** Column name of the source field. */
  field: string;
  /** TSVector weight: "A", "B", "C", or "D". */
  weight: string;
  /** Language for text search. Defaults to "english". */
  lang?: string;
}
/** A full-text search configuration for a blueprint table (top-level, requires table_name). */
export interface BlueprintFullTextSearch {
  /** Table name this full-text search belongs to. */
  table_name: string;
  /** Optional schema name for disambiguation (falls back to top-level default). */
  schema_name?: string;
  /** Name of the tsvector field on the table. */
  field: string;
  /** Source fields that feed into this tsvector. */
  sources: BlueprintFtsSource[];
}
/** A full-text search configuration nested inside a table definition (table_name not required). */
export interface BlueprintTableFullTextSearch {
  /** Name of the tsvector field on the table. */
  field: string;
  /** Source fields that feed into this tsvector. */
  sources: BlueprintFtsSource[];
  /** Optional schema name override. */
  schema_name?: string;
}
/** An index definition within a blueprint (top-level, requires table_name). */
export interface BlueprintIndex {
  /** Table name this index belongs to. */
  table_name: string;
  /** Optional schema name for disambiguation (falls back to top-level default). */
  schema_name?: string;
  /** Single column name for the index. */
  column?: string;
  /** Ordered column names for a multi-column index. */
  columns?: string[];
  /** Index access method (e.g., "BTREE", "GIN", "GIST", "HNSW", "BM25"). */
  access_method: string;
  /** Whether this is a unique index. */
  is_unique?: boolean;
  /** Informational name; the physical index name is derived. */
  name?: string;
  /** Operator classes in column order; null selects the default for that column. */
  op_classes?: (string | null)[];
  /** Additional index-specific options. */
  options?: Record<string, unknown>;
  /** Predicate for a partial index. */
  where_clause?: Record<string, unknown>;
  /** Ordered expression keys appended after any column keys. May be used without column keys. */
  index_params?: {
    expr: Record<string, unknown>;
  }[];
  /** Ordered names of included (non-key) columns. */
  include?: string[];
  /** Field IDs for included columns, when include is omitted. */
  include_field_ids?: string[];
  /** Treat null key values as equal in a unique index. */
  nulls_not_distinct?: boolean;
}
/** An index definition nested inside a table definition (table_name not required). */
export interface BlueprintTableIndex {
  /** Single column name for the index. */
  column?: string;
  /** Ordered column names for a multi-column index. */
  columns?: string[];
  /** Index access method (e.g., "BTREE", "GIN", "GIST", "HNSW", "BM25"). */
  access_method: string;
  /** Whether this is a unique index. */
  is_unique?: boolean;
  /** Informational name; the physical index name is derived. */
  name?: string;
  /** Operator classes in column order; null selects the default for that column. */
  op_classes?: (string | null)[];
  /** Additional index-specific options. */
  options?: Record<string, unknown>;
  /** Predicate for a partial index. */
  where_clause?: Record<string, unknown>;
  /** Ordered expression keys appended after any column keys. May be used without column keys. */
  index_params?: {
    expr: Record<string, unknown>;
  }[];
  /** Ordered names of included (non-key) columns. */
  include?: string[];
  /** Field IDs for included columns, when include is omitted. */
  include_field_ids?: string[];
  /** Treat null key values as equal in a unique index. */
  nulls_not_distinct?: boolean;
  /** Optional schema name override. */
  schema_name?: string;
}
/** A unique constraint definition within a blueprint (top-level, requires table_name). */
export interface BlueprintUniqueConstraint {
  /** Table name this unique constraint belongs to. */
  table_name: string;
  /** Optional schema name for disambiguation (falls back to top-level default). */
  schema_name?: string;
  /** Column names that form the unique constraint. */
  columns: string[];
}
/** A unique constraint nested inside a table definition (table_name not required). */
export interface BlueprintTableUniqueConstraint {
  /** Column names that form the unique constraint. */
  columns: string[];
  /** Optional schema name override. */
  schema_name?: string;
}
/** A CHECK constraint nested inside a table definition (table_name not required). */
export type BlueprintTableCheckConstraint = {
  $type: 'CheckOneOf';
  /** Name of the CHECK constraint. */name: string;
  /** The check node's parameters. */data: CheckOneOfParams;
  /** Optional schema name override. */schema_name?: string;
} | {
  $type: 'CheckGreaterThan';
  /** Name of the CHECK constraint. */name: string;
  /** The check node's parameters. */data: CheckGreaterThanParams;
  /** Optional schema name override. */schema_name?: string;
} | {
  $type: 'CheckLessThan';
  /** Name of the CHECK constraint. */name: string;
  /** The check node's parameters. */data: CheckLessThanParams;
  /** Optional schema name override. */schema_name?: string;
} | {
  $type: 'CheckNotEqual';
  /** Name of the CHECK constraint. */name: string;
  /** The check node's parameters. */data: CheckNotEqualParams;
  /** Optional schema name override. */schema_name?: string;
} | {
  $type: 'CheckPresence';
  /** Name of the CHECK constraint. */name: string;
  /** The check node's parameters. */data: CheckPresenceParams;
  /** Optional schema name override. */schema_name?: string;
};
/** A CHECK constraint definition within a blueprint (top-level, requires table_name). */
export type BlueprintCheckConstraint = BlueprintTableCheckConstraint & {
  /** Table name this CHECK constraint belongs to. */table_name: string;
};
/** A read-only view over a blueprint table, e.g. totals per group (ViewAggregated). */
export type BlueprintView = {
  $type: 'ViewAggregated';
  /** Name of the view. */name: string;
  /** Table the view reads, by name. Resolved to the node's source_table_id. */table_name: string;
  /** Schema of the source table, when the name alone is ambiguous. The view is created in the source table's schema. */schema_name?: string;
  /** The view node's parameters, without source_table_id. */data: Omit<ViewAggregatedParams, 'source_table_id'>;
  /** Roles granted SELECT on the view. The view runs with the caller's rights (security_invoker), so each caller only totals the rows the source table's policies let them read. Defaults to none. */grant_roles?: string[];
};
/** A reference from a blueprint table entry to a table generated by an installed module. Resolved through the module row's recorded table ids; a reference that matches no module instance or no provisioned table fails construction rather than creating a table. */
export interface BlueprintModuleTableRef {
  /** Module type owning the table. Currently "agent". */
  type: string;
  /** Logical table key within the module, not a table name. Agent: "thread", "message", "task", "prompt", "plan", "agent", "persona", "resource". */
  table: string;
  /** Scope of the module instance (e.g. "app", "org"). Required when the database installs the module at more than one scope. */
  scope?: string;
  /** Prefix of the module instance, for entity-scoped installations. */
  prefix?: string;
}
/** A reference to an installed module, naming no table of its own. Used by a table entry whose provisions map supplies the table keys. */
export interface BlueprintModuleInstallRef {
  /** Module type of the install, e.g. "image". */
  type: string;
  /** Scope of the module instance (e.g. "app", "org"). Required when the database installs the module at more than one scope. */
  scope?: string;
  /** Prefix of the module instance, for entity-scoped installations. */
  prefix?: string;
}
/** A bucket seed entry for storage.buckets[]. Creates an initial bucket row in the {prefix}_buckets table during entity type provisioning. Only used for app-level storage (not entity-scoped). */
export interface BlueprintBucketSeed {
  /** Bucket key name (e.g., "avatars", "documents"). Becomes the key column value. */
  name: string;
  /** Human-readable description of this bucket. */
  description?: string;
  /** Bucket access type. Defaults to public when is_public is true and private otherwise. */
  type?: 'public' | 'private' | 'temp';
  /** Whether the bucket is publicly readable. Must agree with type when both are supplied. */
  is_public?: boolean;
  /** Destination bucket key for a temporary bucket. */
  destination?: string;
  /** Maximum staging time for a temporary bucket as a PostgreSQL interval. */
  staging_ttl?: string;
  /** MIME type allowlist (e.g., ["image/png", "image/jpeg"]). NULL means all types allowed. */
  allowed_mime_types?: string[];
  /** Maximum file size in bytes for this bucket. NULL means no limit. */
  max_file_size?: number;
  /** CORS allowed origins for this bucket. */
  allowed_origins?: string[];
}
/** Storage configuration with optional scope. When used at the top level of a blueprint, the scope field controls whether storage is app-level ("app", default) or org-level ("org"). Seeds initial buckets, overrides module-level settings (expiry times, file size limits, CORS), and provides per-table provisioning overrides via provisions. */
export interface BlueprintStorageConfig {
  /** Storage scope. "app" (default) creates app-level storage (no owner_id). "org" creates per-org/user storage (owner_id = org entity id, buckets seeded per-entity via AFTER INSERT trigger). Only "app" and "org" are allowed — child entity types get storage via entity_types[].storage. */
  scope?: 'app' | 'org';
  /** Module key discriminator. Defaults to "default" (omitted from table names). Non-default keys appear as an infix: {prefix}_{key}_buckets. Max 16 chars, lowercase snake_case. */
  key?: string;
  /** Initial bucket seed entries. Each creates a row in {prefix}_buckets during provisioning. */
  buckets?: BlueprintBucketSeed[];
  /** Override for presigned upload URL expiry time in seconds. */
  upload_url_expiry_seconds?: number;
  /** Override for presigned download URL expiry time in seconds. */
  download_url_expiry_seconds?: number;
  /** Default maximum file size in bytes for the storage module. */
  default_max_file_size?: number;
  /** CORS allowed origins for the storage module. */
  allowed_origins?: string[];
  /** Delay before the first upload confirmation attempt (PostgreSQL interval string, e.g. "30 seconds"). Every files table runs the confirm loop: the AFTER INSERT trigger enqueues a storage:confirm_upload job that verifies the object exists in S3 before moving status from requested to uploaded, and expires a requested row whose bytes never arrived within upload_url_expiry_seconds. Defaults to "30 seconds". */
  confirm_upload_delay?: string;
  /** Provision a temporary staging bucket (type temp, tagged default-temp) that stages for the private default bucket, so uploads land there and are promoted into their destination on confirmation. Setting staging_ttl implies this. Defaults to false. */
  staging?: boolean;
  /** How long an unpromoted staged file survives before it is eligible for expiry (PostgreSQL interval string, e.g. "24 hours"). Implies staging. Defaults to "24 hours". */
  staging_ttl?: string;
  /** Per-table overrides for storage tables. Each key targets a specific storage table (files, buckets) and uses the same shape as table_provision: { nodes, fields, grants, use_rls, policies }. Fanned out to secure_table_provision targeting the corresponding table. When a key includes policies[], those REPLACE the default storage policies for that table; tables without a key still get defaults. */
  provisions?: {
    files?: BlueprintEntityTableProvision;
    buckets?: BlueprintEntityTableProvision;
  };
}
/** A requirement entry within a blueprint achievement. Defines what events must occur to earn the achievement. */
export interface BlueprintAchievementRequirement {
  /** Name identifier matching an event_type or step name. */
  event_name: string;
  /** Number of events needed to satisfy this requirement. */
  count: number;
  /** Human-readable description of what this requirement entails. */
  description?: string;
}
/** A reward entry within a blueprint achievement. Defines credits granted when the achievement is earned. */
export interface BlueprintAchievementReward {
  /** Type of reward: limit_credit (grants limit credits) or meter_credit (grants meter credits). */
  reward_type: 'limit_credit' | 'meter_credit';
  /** Target limit name or meter slug for the credit grant. */
  target_name: string;
  /** Number of credits to grant. */
  amount: number;
  /** Credit type: permanent, expiring, etc. Defaults to "permanent". */
  credit_type?: string;
}
/** An achievement entry for the blueprint achievements[] section. Creates a level with requirements and optional rewards in the events_module. Requires events_module to be provisioned (e.g., via entity_types[].has_levels = true or modules includes events_module). */
export interface BlueprintAchievement {
  /** Unique name for the achievement level. */
  name: string;
  /** Human-readable description of this achievement. */
  description?: string;
  /** Display ordering priority; lower values appear first. Defaults to 100. */
  priority?: number;
  /** Requirements that must be met to earn this achievement. */
  requirements: BlueprintAchievementRequirement[];
  /** Rewards granted when the achievement is earned. */
  rewards?: BlueprintAchievementReward[];
  /** Entity prefix to scope this achievement to (e.g., "org", "app"). Used to resolve the correct events_module. Defaults to "app". */
  entity_prefix?: string;
}
/** Namespace module configuration. When used at the top level of a blueprint, the scope field controls whether namespaces are app-level ("app", default) or org-level ("org"). When used inside entity_types[], scope is inherited from the entity type. Provisions a namespaces table with computed-name proxy, rename trigger, and entity-scoped RLS. */
export interface BlueprintNamespaceConfig {
  /** Namespace scope. "app" (default) creates app-level namespaces (membership_type = NULL). "org" creates per-org namespaces. Only used at the top level of a blueprint definition — entity-scoped namespaces inherit scope from the entity type. */
  scope?: 'app' | 'org';
  /** Module discriminator for multi-module namespaces. Defaults to "default" (omitted from table names). Non-default keys appear as an infix: {prefix}_{key}_namespaces. */
  key?: string;
  /** RLS policy overrides for the namespaces table. NULL = apply defaults from apply_namespace_security(). */
  policies?: BlueprintPolicy[];
  /** Per-table overrides for namespace tables. Each key targets a specific table (namespaces, namespace_events) and uses the same shape as table_provision: { nodes, fields, grants, use_rls, policies }. Fanned out to secure_table_provision. */
  provisions?: {
    namespaces?: BlueprintEntityTableProvision;
    namespace_events?: BlueprintEntityTableProvision;
  };
}
/** Function module configuration. When used at the top level of a blueprint, the scope field controls whether functions are app-level ("app", default) or org-level ("org"). When used inside entity_types[], scope is inherited from the entity type. Provisions function_definitions, function_invocations (partitioned, 12-month retention), and function_execution_logs tables. */
export interface BlueprintFunctionConfig {
  /** Function scope. "app" (default) creates app-level functions (membership_type = NULL). "org" creates per-org functions. Only used at the top level of a blueprint definition — entity-scoped functions inherit scope from the entity type. */
  scope?: 'app' | 'org';
  /** Module discriminator for multi-module functions. Defaults to "default" (omitted from table names). Non-default keys appear as an infix: {prefix}_{key}_function_definitions. */
  key?: string;
  /** RLS policy overrides for the function tables. NULL = apply defaults from apply_function_security(). */
  policies?: BlueprintPolicy[];
  /** Per-table overrides for function tables. Each key targets a specific table (definitions, invocations, execution_logs) and uses the same shape as table_provision: { nodes, fields, grants, use_rls, policies }. Fanned out to secure_table_provision. */
  provisions?: {
    definitions?: BlueprintEntityTableProvision;
    invocations?: BlueprintEntityTableProvision;
    execution_logs?: BlueprintEntityTableProvision;
  };
}
/** Agent module configuration. When used at the top level of a blueprint, the scope field controls whether agents are app-level ("app", default) or org-level ("org"). When used inside entity_types[], scope is inherited from the entity type. Provisions thread, message, task, prompt tables. has_resources adds unified agent_resource (skills + knowledge). has_agents adds agent registry + personas (implies has_resources). */
export interface BlueprintAgentConfig {
  /** Agent scope. "app" (default) creates app-level agent tables (membership_type = NULL). "org" creates per-org agent tables. Only used at the top level of a blueprint definition — entity-scoped agents inherit scope from the entity type. */
  scope?: 'app' | 'org';
  /** Module discriminator for multi-module agents. Defaults to "default" (omitted from table names). Non-default keys appear as an infix: {prefix}_{key}_agent_thread. */
  key?: string;
  /** API name for the agent module. Used in GraphQL naming. Defaults to "agent". */
  api_name?: string;
  /** Whether to provision the agent_plan table for workflow plans with ordered tasks and approval gates. When true, tasks belong to plans (plan_id NOT NULL) instead of directly to threads. Defaults to false. */
  has_plans?: boolean;
  /** Whether to provision the unified agent_resource table (skills + knowledge with slug, kind, search, embedding). Standalone flag — also auto-enabled by has_agents. Defaults to false. */
  has_resources?: boolean;
  /** Whether to provision the agent registry (agent table + agent_persona table). Implies has_resources = true. Defaults to false. */
  has_agents?: boolean;
  /** Whether to attach resources to the repositories they apply to, through an agent_resource_repository junction (resource_id, repository_id, priority). Requires resources and a repository module at this same scope — with no repository catalog to point at, the junction is not created. Defaults to false. */
  has_repository_resources?: boolean;
  /** Whether to provision agent_resource_file for storage-backed bundled files (references, scripts, assets) attached to agent_resource via DataFileRef. Requires resources and a storage module at this same scope. Defaults to false. */
  has_resource_files?: boolean;
  /** Whether to provision the agent execution surface: agent_run (one supervised run of a thread — placement, cursor, artifacts), agent_event (that run's append-only transcript, agent session entries stored verbatim, append-only by grant with UNIQUE (run_id, seq)) and agent_run_workspace (the repositories a run works in — zero rows for a chat with no clone, one per repository otherwise, UNIQUE (run_id, repo)). Defaults to false. */
  has_runs?: boolean;
  /** Whether to add machine placement to agent_thread: a nullable machine_id (the enrolled machine the thread runs on, a plain pointer with no foreign key) and a nullable agent_mode (embedded or cli, allowed only on a thread that has a machine_id). Defaults to false. */
  has_machine_placement?: boolean;
  /** Whether to provision agent_thread_participant, the agents that take part in a thread besides its own assistant: one row per thread and agent, added and removed by the thread's owner. Requires has_agents. Defaults to false. */
  has_participants?: boolean;
  /** How many times the agents in a new thread may hand a turn to each other before one must answer the user. The owner can change it per thread; 0 turns handoffs off. Read only with has_participants. Defaults to 4. */
  max_handoffs?: number;
  /** Whether to provision thread status and status details, with rollup from runs when enabled. Defaults to false. */
  has_thread_status?: boolean;
  /** Optional thread status features. Requires has_thread_status. read_state adds private per-actor read state and defaults to false. */
  thread_status?: {
    read_state?: boolean;
  };
  /** Whether agents may work across threads: provisions agent_thread_link, two threads of one owner that may message each other, and source_thread_id on agent_message, the thread a message was sent from. A lead agent delegates by writing into a linked thread and reads the result as a message written back into its own. Requires has_agents. Defaults to false. */
  has_delegation?: boolean;
  /** Resource configuration array. First element configures the agent_resource table: vector dimensions (default 768), chunk_size (default 1000), chunk_strategy (default "paragraph"), chunk_overlap (default 200), embedding_model, embedding_provider, search_indexes (default ["bm25"]). */
  resources?: {
    dimensions?: number;
    chunk_size?: number;
    chunk_overlap?: number;
    chunk_strategy?: 'paragraph' | 'sentence' | 'token';
    embedding_model?: string;
    embedding_provider?: string;
    search_indexes?: string[];
  }[];
  /** RLS policy overrides for the agent tables. NULL = apply defaults from apply_agent_security(). */
  policies?: BlueprintPolicy[];
  /** Per-table overrides for agent tables. Each key targets a specific table and uses the same shape as table_provision: { nodes, fields, grants, use_rls, policies }. Fanned out to secure_table_provision. The thread_read role is reserved; its security cannot be overridden. Overriding `event` replaces the append-only default, so a grant list there can make the transcript mutable; overriding `workspace` replaces its no-delete default. */
  provisions?: {
    thread?: BlueprintEntityTableProvision;
    message?: BlueprintEntityTableProvision;
    task?: BlueprintEntityTableProvision;
    prompt?: BlueprintEntityTableProvision;
    plan?: BlueprintEntityTableProvision;
    resource?: BlueprintEntityTableProvision;
    agent?: BlueprintEntityTableProvision;
    persona?: BlueprintEntityTableProvision;
    run?: BlueprintEntityTableProvision;
    event?: BlueprintEntityTableProvision;
    workspace?: BlueprintEntityTableProvision;
    thread_read?: BlueprintEntityTableProvision;
  };
}
/** Graph module configuration. Presence triggers capability registration (manage_graphs, execute_graphs). The graph module requires a merkle_store_module_id dependency, so entity_type_provision only registers capabilities here — the graph module itself must be provisioned separately. */
export interface BlueprintGraphConfig {
  /** Module discriminator for multi-module graphs. Defaults to "default". */
  key?: string;
  /** RLS policy overrides for the graph tables. NULL = apply defaults from apply_graph_security(). */
  policies?: BlueprintPolicy[];
}
/** Override object for the entity table created by a BlueprintEntityType. Shape mirrors BlueprintTable / secure_table_provision vocabulary. When supplied, policies[] replaces the default entity-table policies entirely. */
export interface BlueprintEntityTableProvision {
  /** Whether to enable RLS on the entity table. Forwarded to secure_table_provision. Defaults to true. */
  use_rls?: boolean;
  /** Node objects applied to the entity table for field creation (e.g., DataTimestamps, DataPeoplestamps). Forwarded to secure_table_provision as-is. */
  nodes?: BlueprintNode[];
  /** Custom fields (columns) to add to the entity table. Forwarded to secure_table_provision as-is. */
  fields?: BlueprintField[];
  /** Unified grant objects for the entity table. Each entry is { roles: string[], privileges: unknown[] } where privileges are [verb, columns] tuples. Forwarded to secure_table_provision as-is. Defaults to []. */
  grants?: {
    roles: string[];
    privileges: unknown[];
  }[];
  /** RLS policies for the entity table. When present, these policies fully replace the five default entity-table policies (is_visible becomes a no-op). */
  policies?: BlueprintPolicy[];
}
/** An entity type entry for Phase 0 of construct_blueprint(). When name is provided, provisions a new entity type with its own entity table, membership modules, and security policies via entity_type_provision. When name is omitted and only prefix is given, extends an existing entity type (e.g., the built-in "org") with additional capabilities like storage — without creating a new entity type. */
export interface BlueprintEntityType {
  /** Entity type name (e.g., "data_room", "channel", "department"). Required when creating a new entity type. Omit when extending an existing entity type (e.g., prefix: "org") — the entry will add storage/config to the existing type without creating a new one. */
  name?: string;
  /** Short prefix for generated objects (e.g., "dr", "ch", "dept"). Used in table/trigger naming. */
  prefix: string;
  /** Human-readable description of this entity type. */
  description?: string;
  /** Parent entity type name. Defaults to "org". */
  parent_entity?: string;
  /** Custom table name for the entity table. Defaults to name-derived convention. */
  table_name?: string;
  /** Whether parent-entity members can see child entities via the default parent_member SELECT policy. Gates one of the five default policies. No-op when table_provision is supplied. Defaults to true. */
  is_visible?: boolean;
  /** Whether to provision a limits module for this entity type. Defaults to false. */
  has_limits?: boolean;
  /** Whether to provision a profiles module for this entity type. Defaults to false. A membership may hold any number of profiles: the {prefix}_membership_profiles assignment table holds every profile it holds and the membership mask is granted | bit_or(held profile masks). */
  has_profiles?: boolean;
  /** Whether to provision a levels module for this entity type. Defaults to false. */
  has_levels?: boolean;
  /** Whether to provision entity-scoped invite tables ({prefix}_invites, {prefix}_claimed_invites) and a submit_{prefix}_invite_code() function. Defaults to false. */
  has_invites?: boolean;
  /** Whether to auto-attach an EventTracker to the claimed_invites table for invite-based achievements. Requires has_invites=true AND has_levels=true. When true, records 'invite_claimed' events credited to the sender (inviter) on each claimed invite. Defaults to false. */
  has_invite_achievements?: boolean;
  /** Escape hatch: when true AND table_provision is NULL, zero policies are provisioned on the entity table. Defaults to false. */
  skip_entity_policies?: boolean;
  /** Override for the entity table. Shape mirrors BlueprintTable / secure_table_provision vocabulary. When supplied, its policies[] replaces the five default entity-table policies; is_visible becomes a no-op. When NULL (default), the five default policies are applied (gated by is_visible). */
  table_provision?: BlueprintEntityTableProvision;
  /** Storage module configuration array. Presence triggers provisioning (same inference model as namespaces, functions, agents). Each entry provisions a separate storage module with its own tables, RLS, and settings. Each entry may specify a key for multi-module support (defaults to "default"). */
  storage?: BlueprintStorageConfig[];
  /** Namespace module configuration array. Presence triggers provisioning. Each entry provisions a namespace_module with its own tables, computed-name proxy, and entity-scoped RLS. Registers manage_namespaces capability bit. "[{}]" = provision one default namespace module. */
  namespaces?: BlueprintNamespaceConfig[];
  /** Function module configuration array. Presence triggers provisioning. Each entry provisions function_definitions, function_invocations (partitioned), and function_execution_logs tables. Registers manage_functions + invoke_functions capability bits. "[{}]" = provision one default function module. */
  functions?: BlueprintFunctionConfig[];
  /** Agent module configuration array. Presence triggers provisioning. Each entry provisions thread, message, task, prompt tables (and optionally knowledge with vector embeddings). "[{}]" = provision one default agent module. */
  agents?: BlueprintAgentConfig[];
  /** Custom capabilities to register on this entity type, beside the built-in and module ones. Each gets the next free bit in the entity type's capability mask, so AuthzEntityMembership and DataCapabilities can name it and a membership or profile can grant it. */
  capabilities?: {
    /** Capability name, unique within the entity type (e.g. "see_pricing", "approve_invoices"). */name: string;
    /** What holding the capability allows. */description?: string;
  }[];
  /** Graph module configuration array. Presence triggers capability registration (manage_graphs, execute_graphs). Graph module requires a merkle_store_module_id dependency, so entity_type_provision only registers capabilities here. "[{}]" = register default graph capabilities. */
  graphs?: BlueprintGraphConfig[];
}
/**
 * ===========================================================================
 * Node types -- discriminated union for nodes[] entries
 * ===========================================================================
 */
;
/** String shorthand -- just the node type name. */
export type BlueprintNodeShorthand = 'AuthzAllowAll' | 'AuthzAppMemberOwner' | 'AuthzAppMembership' | 'AuthzComposite' | 'AuthzDatabaseClaim' | 'AuthzDenyAll' | 'AuthzMemberOwner' | 'AuthzNoPrincipal' | 'AuthzPublishable' | 'AuthzSystemOnly' | 'AuthzTemporal' | 'CheckGreaterThan' | 'CheckLessThan' | 'DataArchivable' | 'DataBulk' | 'DataCapabilities' | 'DataDirectOwner' | 'DataEntityMembership' | 'DataForceCurrentUser' | 'DataHistory' | 'DataId' | 'DataJsonb' | 'DataLock' | 'DataMemberOwner' | 'DataOwnershipInEntity' | 'DataPeoplestamps' | 'DataPrincipalstamps' | 'DataPublishable' | 'DataRealtime' | 'DataSlug' | 'DataSoftDelete' | 'DataStatusField' | 'DataTags' | 'DataTimestamps' | 'SearchSpatial' | 'SearchUnified' | 'SearchVector' | 'TableOrganizationSettings' | 'TableUserProfiles' | 'TableUserSettings' | 'GuardStepUp' | 'ProcessChunks' | 'ProcessExtraction' | 'ProcessFileEmbedding' | 'ProcessImageEmbedding' | 'ProcessImageVersions';
/** Object form -- { $type, data } with typed parameters. */
export type BlueprintNodeObject = {
  $type: 'AuthzAllowAll';
  data?: Record<string, never>;
} | {
  $type: 'AuthzAppMemberOwner';
  data: AuthzAppMemberOwnerParams;
} | {
  $type: 'AuthzAppMembership';
  data: AuthzAppMembershipParams;
} | {
  $type: 'AuthzColumnSecurity';
  data: AuthzColumnSecurityParams;
} | {
  $type: 'AuthzComposite';
  data: AuthzCompositeParams;
} | {
  $type: 'AuthzDatabaseClaim';
  data: AuthzDatabaseClaimParams;
} | {
  $type: 'AuthzDenyAll';
  data?: Record<string, never>;
} | {
  $type: 'AuthzDirectOwner';
  data: AuthzDirectOwnerParams;
} | {
  $type: 'AuthzDirectOwnerAny';
  data: AuthzDirectOwnerAnyParams;
} | {
  $type: 'AuthzEntityMembership';
  data: AuthzEntityMembershipParams;
} | {
  $type: 'AuthzFilePath';
  data: AuthzFilePathParams;
} | {
  $type: 'AuthzMemberList';
  data: AuthzMemberListParams;
} | {
  $type: 'AuthzMemberOwner';
  data: AuthzMemberOwnerParams;
} | {
  $type: 'AuthzNoPrincipal';
  data?: Record<string, never>;
} | {
  $type: 'AuthzNotReadOnly';
  data: AuthzNotReadOnlyParams;
} | {
  $type: 'AuthzOrgHierarchy';
  data: AuthzOrgHierarchyParams;
} | {
  $type: 'AuthzPeerOwnership';
  data: AuthzPeerOwnershipParams;
} | {
  $type: 'AuthzPublishable';
  data: AuthzPublishableParams;
} | {
  $type: 'AuthzRelatedEntityMembership';
  data: AuthzRelatedEntityMembershipParams;
} | {
  $type: 'AuthzRelatedMemberList';
  data: AuthzRelatedMemberListParams;
} | {
  $type: 'AuthzRelatedMemberOwner';
  data: AuthzRelatedMemberOwnerParams;
} | {
  $type: 'AuthzRelatedPeerOwnership';
  data: AuthzRelatedPeerOwnershipParams;
} | {
  $type: 'AuthzSystemOnly';
  data?: Record<string, never>;
} | {
  $type: 'AuthzTemporal';
  data: AuthzTemporalParams;
} | {
  $type: 'AuthzValueAllowed';
  data: AuthzValueAllowedParams;
} | {
  $type: 'AuthzValueExists';
  data: AuthzValueExistsParams;
} | {
  $type: 'AuthzValueMatch';
  data: AuthzValueMatchParams;
} | {
  $type: 'CheckGreaterThan';
  data: CheckGreaterThanParams;
} | {
  $type: 'CheckLessThan';
  data: CheckLessThanParams;
} | {
  $type: 'CheckNotEqual';
  data: CheckNotEqualParams;
} | {
  $type: 'CheckOneOf';
  data: CheckOneOfParams;
} | {
  $type: 'CheckOwnedRelation';
  data: CheckOwnedRelationParams;
} | {
  $type: 'CheckPresence';
  data: CheckPresenceParams;
} | {
  $type: 'DataArchivable';
  data: DataArchivableParams;
} | {
  $type: 'DataBulk';
  data: DataBulkParams;
} | {
  $type: 'DataCapabilities';
  data: DataCapabilitiesParams;
} | {
  $type: 'DataCompositeField';
  data: DataCompositeFieldParams;
} | {
  $type: 'DataDenormalized';
  data: DataDenormalizedParams;
} | {
  $type: 'DataDirectOwner';
  data: DataDirectOwnerParams;
} | {
  $type: 'DataEntityMembership';
  data: DataEntityMembershipParams;
} | {
  $type: 'DataFileRef';
  data: DataFileRefParams;
} | {
  $type: 'DataForceCurrentUser';
  data: DataForceCurrentUserParams;
} | {
  $type: 'DataGenerated';
  data: DataGeneratedParams;
} | {
  $type: 'DataHistory';
  data: DataHistoryParams;
} | {
  $type: 'DataI18n';
  data: DataI18nParams;
} | {
  $type: 'DataId';
  data: DataIdParams;
} | {
  $type: 'DataIdentity';
  data: DataIdentityParams;
} | {
  $type: 'DataImmutableFields';
  data: DataImmutableFieldsParams;
} | {
  $type: 'DataInflection';
  data: DataInflectionParams;
} | {
  $type: 'DataInheritFromParent';
  data: DataInheritFromParentParams;
} | {
  $type: 'DataJsonb';
  data: DataJsonbParams;
} | {
  $type: 'DataLock';
  data: DataLockParams;
} | {
  $type: 'DataMemberOwner';
  data: DataMemberOwnerParams;
} | {
  $type: 'DataOwnedFields';
  data: DataOwnedFieldsParams;
} | {
  $type: 'DataOwnershipInEntity';
  data: DataOwnershipInEntityParams;
} | {
  $type: 'DataPeoplestamps';
  data: DataPeoplestampsParams;
} | {
  $type: 'DataPrincipalstamps';
  data: DataPrincipalstampsParams;
} | {
  $type: 'DataPublishable';
  data: DataPublishableParams;
} | {
  $type: 'DataRealtime';
  data: DataRealtimeParams;
} | {
  $type: 'DataSlug';
  data: DataSlugParams;
} | {
  $type: 'DataSoftDelete';
  data: DataSoftDeleteParams;
} | {
  $type: 'DataStatusField';
  data: DataStatusFieldParams;
} | {
  $type: 'DataTags';
  data: DataTagsParams;
} | {
  $type: 'DataTimestamps';
  data: DataTimestampsParams;
} | {
  $type: 'SearchBm25';
  data: SearchBm25Params;
} | {
  $type: 'SearchFullText';
  data: SearchFullTextParams;
} | {
  $type: 'SearchSpatial';
  data: SearchSpatialParams;
} | {
  $type: 'SearchSpatialAggregate';
  data: SearchSpatialAggregateParams;
} | {
  $type: 'SearchTrgm';
  data: SearchTrgmParams;
} | {
  $type: 'SearchUnified';
  data: SearchUnifiedParams;
} | {
  $type: 'SearchVector';
  data: SearchVectorParams;
} | {
  $type: 'TableOrganizationSettings';
  data?: Record<string, never>;
} | {
  $type: 'TableUserProfiles';
  data?: Record<string, never>;
} | {
  $type: 'TableUserSettings';
  data?: Record<string, never>;
} | {
  $type: 'EventReferral';
  data: EventReferralParams;
} | {
  $type: 'EventTracker';
  data: EventTrackerParams;
} | {
  $type: 'GuardStepUp';
  data: GuardStepUpParams;
} | {
  $type: 'JobTrigger';
  data: JobTriggerParams;
} | {
  $type: 'LimitEnforceAggregate';
  data: LimitEnforceAggregateParams;
} | {
  $type: 'LimitEnforceCounter';
  data: LimitEnforceCounterParams;
} | {
  $type: 'LimitEnforceFeature';
  data: LimitEnforceFeatureParams;
} | {
  $type: 'LimitEnforceRate';
  data: LimitEnforceRateParams;
} | {
  $type: 'LimitTrackUsage';
  data: LimitTrackUsageParams;
} | {
  $type: 'LimitWarningAggregate';
  data: LimitWarningAggregateParams;
} | {
  $type: 'LimitWarningCounter';
  data: LimitWarningCounterParams;
} | {
  $type: 'LimitWarningRate';
  data: LimitWarningRateParams;
} | {
  $type: 'ProcessArtifact';
  data: ProcessArtifactParams;
} | {
  $type: 'ProcessChunks';
  data: ProcessChunksParams;
} | {
  $type: 'ProcessCustom';
  data: ProcessCustomParams;
} | {
  $type: 'ProcessExtraction';
  data: ProcessExtractionParams;
} | {
  $type: 'ProcessFileEmbedding';
  data: ProcessFileEmbeddingParams;
} | {
  $type: 'ProcessImageEmbedding';
  data: ProcessImageEmbeddingParams;
} | {
  $type: 'ProcessImageVersions';
  data: ProcessImageVersionsParams;
};
/** A node entry in a blueprint table. Either a string shorthand or a typed object. */
export type BlueprintNode = BlueprintNodeShorthand | BlueprintNodeObject;
/**
 * ===========================================================================
 * Relation types
 * ===========================================================================
 */
;
/** A relation entry in a blueprint definition. */
export type BlueprintRelation = {
  $type: 'RelationBelongsTo';
  /** Name of the source table. Required unless the end is given as source_module. */source_table?: string;
  /** Name of the target table. Required unless the end is given as target_module. */target_table?: string;
  source_schema?: string;
  target_schema?: string;
  /** Point the source end at a table an installed module generated, e.g. { type: "agent", scope: "org", table: "message" }. Mutually exclusive with source_table/source_schema. */source_module?: BlueprintModuleTableRef;
  /** Point the target end at a table an installed module generated, e.g. { type: "storage", scope: "app", table: "files" }. Mutually exclusive with target_table/target_schema. */target_module?: BlueprintModuleTableRef;
} & Partial<RelationBelongsToParams> | {
  $type: 'RelationHasMany';
  /** Name of the source table. Required unless the end is given as source_module. */source_table?: string;
  /** Name of the target table. Required unless the end is given as target_module. */target_table?: string;
  source_schema?: string;
  target_schema?: string;
  /** Point the source end at a table an installed module generated, e.g. { type: "agent", scope: "org", table: "message" }. Mutually exclusive with source_table/source_schema. */source_module?: BlueprintModuleTableRef;
  /** Point the target end at a table an installed module generated, e.g. { type: "storage", scope: "app", table: "files" }. Mutually exclusive with target_table/target_schema. */target_module?: BlueprintModuleTableRef;
} & Partial<RelationHasManyParams> | {
  $type: 'RelationHasOne';
  /** Name of the source table. Required unless the end is given as source_module. */source_table?: string;
  /** Name of the target table. Required unless the end is given as target_module. */target_table?: string;
  source_schema?: string;
  target_schema?: string;
  /** Point the source end at a table an installed module generated, e.g. { type: "agent", scope: "org", table: "message" }. Mutually exclusive with source_table/source_schema. */source_module?: BlueprintModuleTableRef;
  /** Point the target end at a table an installed module generated, e.g. { type: "storage", scope: "app", table: "files" }. Mutually exclusive with target_table/target_schema. */target_module?: BlueprintModuleTableRef;
} & Partial<RelationHasOneParams> | {
  $type: 'RelationManyToMany';
  /** Name of the source table. Required unless the end is given as source_module. */source_table?: string;
  /** Name of the target table. Required unless the end is given as target_module. */target_table?: string;
  source_schema?: string;
  target_schema?: string;
  /** Point the source end at a table an installed module generated, e.g. { type: "agent", scope: "org", table: "message" }. Mutually exclusive with source_table/source_schema. */source_module?: BlueprintModuleTableRef;
  /** Point the target end at a table an installed module generated, e.g. { type: "storage", scope: "app", table: "files" }. Mutually exclusive with target_table/target_schema. */target_module?: BlueprintModuleTableRef;
} & Partial<RelationManyToManyParams> | {
  $type: 'RelationSpatial';
  /** Name of the source table. Required unless the end is given as source_module. */source_table?: string;
  /** Name of the target table. Required unless the end is given as target_module. */target_table?: string;
  source_schema?: string;
  target_schema?: string;
  /** Point the source end at a table an installed module generated, e.g. { type: "agent", scope: "org", table: "message" }. Mutually exclusive with source_table/source_schema. */source_module?: BlueprintModuleTableRef;
  /** Point the target end at a table an installed module generated, e.g. { type: "storage", scope: "app", table: "files" }. Mutually exclusive with target_table/target_schema. */target_module?: BlueprintModuleTableRef;
  /** Name of the geometry/geography column on source_table that carries the @spatialRelation smart tag. */source_field: string;
  /** Name of the geometry/geography column on target_table that the predicate is evaluated against. */target_field: string;
} & Partial<RelationSpatialParams>;
/**
 * ===========================================================================
 * Blueprint table and definition
 * ===========================================================================
 */
;
/** A table definition within a blueprint. */
export interface BlueprintTable {
  /** The PostgreSQL table name to create. Required unless the entry carries a module reference instead. */
  table_name?: string;
  /** Optional schema name (falls back to top-level default). */
  schema_name?: string;
  /** Attach this entry to a table an installed module generated instead of naming one, e.g. { type: "agent", scope: "org", table: "message" }. Mutually exclusive with table_name/schema_name. An entry carrying provisions names the install alone and leaves out table, since the provisions keys name the tables. */
  module?: BlueprintModuleTableRef | BlueprintModuleInstallRef;
  /** Provision security onto the tables the referenced module generated, keyed by the module's own table keys (e.g. { registries: { policies: [...] } } for an image module). Requires a module reference without "table", since the keys name the tables. Each entry takes ownership of the security it declares: the grants/policies given become that table's whole set, replacing what the module installed — unlike this entry's own policies[]/grants[], which layer onto one table. */
  provisions?: Record<string, BlueprintEntityTableProvision>;
  /** Array of node type entries that define the table's behavior. Omitted by an entry that only carries provisions or only attaches policies to a module table. */
  nodes?: BlueprintNode[];
  /** Custom fields (columns) to add to the table. */
  fields?: BlueprintField[];
  /** RLS policies for this table. */
  policies?: BlueprintPolicy[];
  /** Unified grant objects. Each entry is { roles: string[], privileges: unknown[] } where privileges are [verb, columns] tuples (e.g. [["select","*"]]). Enables per-role targeting. Defaults to []. */
  grants?: {
    roles: string[];
    privileges: unknown[];
  }[];
  /** Whether to enable RLS on this table. Defaults to true. */
  use_rls?: boolean;
  /** Table-level indexes (table_name inherited from parent). */
  indexes?: BlueprintTableIndex[];
  /** Table-level full-text search configurations (table_name inherited from parent). */
  full_text_searches?: BlueprintTableFullTextSearch[];
  /** Table-level unique constraints (table_name inherited from parent). */
  unique_constraints?: BlueprintTableUniqueConstraint[];
  /** Table-level CHECK constraints (table_name inherited from parent). */
  check_constraints?: BlueprintTableCheckConstraint[];
}
/** The complete blueprint definition -- the JSONB shape accepted by construct_blueprint(). */
export interface BlueprintDefinition {
  /** Tables to create. */
  tables: BlueprintTable[];
  /** Relations between tables. */
  relations?: BlueprintRelation[];
  /** Indexes on table columns. */
  indexes?: BlueprintIndex[];
  /** Full-text search configurations. */
  full_text_searches?: BlueprintFullTextSearch[];
  /** Unique constraints on table columns. */
  unique_constraints?: BlueprintUniqueConstraint[];
  /** CHECK constraints on table columns. */
  check_constraints?: BlueprintCheckConstraint[];
  /** Read-only views over the blueprint's tables, created after every table, relation and constraint. */
  views?: BlueprintView[];
  /** Entity types to provision in Phase 0 (before tables). Each entry creates an entity table with membership modules and security. */
  entity_types?: BlueprintEntityType[];
  /** Top-level storage configuration array. Each entry has an optional scope ("app" or "org"). App-scoped (default) creates storage_module with membership_type = NULL. Org-scoped creates per-org/user storage with owner_id and AFTER INSERT bucket seeding. When infra is installed, a private "functions" bucket is auto-injected into org-scoped entries. For child entity type storage, use entity_types[].storage instead. */
  storage?: BlueprintStorageConfig[];
  /** Achievement definitions. Each entry creates a level with requirements and optional rewards in the events_module. Requires events_module to be provisioned (e.g., via entity_types[].has_levels = true or modules includes events_module). */
  achievements?: BlueprintAchievement[];
  /** Top-level namespace configuration array (Phase 0.6). Each entry has an optional scope ("app" or "org"). App-scoped (default) creates namespace_module with membership_type = NULL. Org-scoped creates per-org namespaces. For entity-scoped namespaces, use entity_types[].namespaces instead. */
  namespaces?: BlueprintNamespaceConfig[];
  /** Top-level function configuration array (Phase 0.6). Each entry has an optional scope ("app" or "org"). App-scoped (default) creates function_module with membership_type = NULL. Org-scoped creates per-org functions. For entity-scoped functions, use entity_types[].functions instead. */
  functions?: BlueprintFunctionConfig[];
  /** Top-level agent configuration array (Phase 0.6). Each entry has an optional scope ("app" or "org"). App-scoped (default) creates agent_module with membership_type = NULL. Org-scoped creates per-org agents. For entity-scoped agents, use entity_types[].agents instead. */
  agents?: BlueprintAgentConfig[];
}

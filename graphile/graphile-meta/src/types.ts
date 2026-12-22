/** Whether a table's rows are stored ('table') or come from a view ('view'). */
export type TableKind = 'table' | 'view';

export interface TableMeta {
  /** Final GraphQL output type name. */
  name: string;
  /** PostgreSQL table name. */
  tableName: string;
  schemaName: string;
  /** 'view' for a view or materialized view, 'table' otherwise. */
  kind: TableKind;
  /** The table's comment without its smart tags, or null. */
  description: string | null;
  fields: FieldMeta[];
  indexes: IndexMeta[];
  constraints: ConstraintsMeta;
  foreignKeyConstraints: ForeignKeyConstraintMeta[];
  primaryKeyConstraints: PrimaryKeyConstraintMeta[];
  uniqueConstraints: UniqueConstraintMeta[];
  relations: RelationsMeta;
  inflection: InflectionMeta;
  query: QueryMeta;
  storage: StorageMeta | null;
  search: SearchMeta | null;
  i18n: I18nMeta | null;
  realtime: RealtimeMeta | null;
  scope: ScopeMeta | null;
  /** The table this one is a companion of, or null for a primary table. */
  derivedFrom: RelatedTableMeta | null;
  /** The companion tables derived from this one. */
  companions: RelatedTableMeta[];
  /**
   * Whether a reported many-to-many relation names this table as its junction,
   * either one the many-to-many plugin declares or one detected by
   * `junctionForeignKeys` (see `isSystemColumn` for the system-column rule).
   */
  isJunction?: boolean;
}

/** Coarse provisioning tier a table's scope belongs to. */
export type ScopeTier = 'global' | 'database' | 'entity';

export interface ScopeMeta {
  /** The provisioning scope, e.g. 'platform', 'app', 'database', 'org', 'user' */
  scope: string;
  /** Coarse bucket: global (platform/app), database, or entity */
  tier: ScopeTier;
  /** Inflected scope key column (e.g. 'databaseId', 'orgId'), or null for global tiers */
  keyColumn: string | null;
  /** SQL name of the entity table for entity scopes, else null */
  entityTable: string | null;
  /** Provenance of the scope metadata. Always the @scope smart tag. */
  source: 'smartTag';
}

/** The GraphQL upload surface of a storage plane, derived from the same
 * registry facts and inflection the presigned-url plugin emits from. */
export interface StorageUploadMeta {
  /** Root mutation field for single-file upload (e.g. `uploadAppFile`) */
  mutation: string;
  /** Input type of the single upload mutation (e.g. `UploadAppFileInput`) */
  inputType: string;
  /** Payload type of the single upload mutation (e.g. `UploadAppFilePayload`) */
  payloadType: string;
  /** Root mutation field for bulk upload (e.g. `uploadAppFiles`) */
  bulkMutation: string;
  /** Input type of the bulk upload mutation (e.g. `UploadAppFileBulkInput`) */
  bulkInputType: string;
  /** Payload type of the bulk upload mutation (e.g. `UploadAppFileBulkPayload`) */
  bulkPayloadType: string;
  /** Per-file input type inside the bulk input (e.g. `UploadAppFileBulkFileInput`) */
  bulkFileInputType: string;
  /** Per-file payload type inside the bulk payload (e.g. `UploadAppFileBulkFilePayload`) */
  bulkFilePayloadType: string;
  /** Whether the upload input requires `ownerId` (the plane is entity-keyed:
   * its buckets table carries an `owner_id` column) */
  requiresOwnerId: boolean;
}

export interface StorageMeta {
  /** Whether this table is tagged as a storage files table */
  isFilesTable: boolean;
  /** Whether this table is tagged as a storage buckets table */
  isBucketsTable: boolean;
  /** GraphQL type name of the plane's files table (e.g. `AppFile`) */
  filesType: string;
  /** GraphQL type name of the plane's buckets table (e.g. `AppBucket`) */
  bucketsType: string;
  /** Computed download-URL field on the files type (`downloadUrl`); null on the buckets side */
  downloadUrlField: string | null;
  /** The plane's GraphQL upload surface */
  upload: StorageUploadMeta;
}

export interface SearchColumnMeta {
  /** Column name (camelCase inflected) */
  name: string;
  /** Search algorithm: 'tsvector', 'bm25', 'trgm', 'vector' */
  algorithm: string;
}

export interface SearchMeta {
  /** Which search algorithms are active on this table */
  algorithms: string[];
  /** Searchable columns with their algorithm */
  columns: SearchColumnMeta[];
  /** Whether unifiedSearch composite filter is available */
  hasUnifiedSearch: boolean;
  /** Per-table search config from @searchConfig smart tag */
  config: SearchConfigMeta | null;
}

export interface SearchConfigMeta {
  /** Per-adapter score weights */
  weights: Record<string, number> | null;
  /** Whether recency boosting is enabled */
  boostRecent: boolean;
  /** Field used for recency decay */
  boostRecencyField: string | null;
  /** Exponential decay factor per day */
  boostRecencyDecay: number | null;
}

export interface I18nFieldMeta {
  /** Inflected GraphQL field name */
  name: string;
  /** PostgreSQL column type (text, citext) */
  type: string;
}

export interface I18nMeta {
  /** Name of the translation table */
  translationTable: string;
  /** Fields that are translatable */
  translatableFields: I18nFieldMeta[];
}

/**
 * A companion link between two tables: a history, translation, chunks or
 * realtime subscriber table and the table it derives from.
 */
export interface RelatedTableMeta {
  /** How the companion derives from its source ('history', 'i18n', 'embedding_chunks', 'realtime', ...) */
  kind: string;
  /** GraphQL type name of the linked table */
  name: string;
  /** PostgreSQL name of the linked table */
  tableName: string;
  schemaName: string;
}

export interface RealtimeMeta {
  /** The generated subscription field name (e.g. onPostChanged) */
  subscriptionFieldName: string;
}

export interface EnumMeta {
  /** The PostgreSQL enum type name */
  name: string;
  /** Allowed values for this enum */
  values: string[];
}

export interface FieldMeta {
  /** Final GraphQL field name. */
  name: string;
  /** PostgreSQL column name. */
  columnName: string;
  type: TypeMeta;
  isNotNull: boolean;
  hasDefault: boolean;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  description: string | null;
  enumValues: EnumMeta | null;
  /**
   * Values permitted by simple single-column CHECK constraints
   * (`col IN (…)`, `col = ANY (ARRAY[…])`, `col = 'a' OR col = 'b'`), else null.
   * Set on `TableMeta.fields` only, which holds exposed columns only.
   */
  allowedValues?: string[] | null;
  /**
   * Whether the field is non-null in the table's create input type. Null when
   * not resolved against the final schema, which is the case for fields nested
   * in indexes, constraints and relations.
   */
  isRequiredOnCreate?: boolean | null;
  /** Whether the table's create input type has this field (null as above). */
  isWritableOnCreate?: boolean | null;
  /** Whether the table's patch type has this field (null as above). */
  isWritableOnUpdate?: boolean | null;
  /**
   * Whether the database always computes the value and rejects a written one
   * (a generated column, or an identity ALWAYS column), whatever the inputs
   * offer. Null as above.
   */
  isComputed?: boolean | null;
  /**
   * Set when the column's type is one of the Constructive file domains
   * (`image`, `upload`, `attachment`, or a list of one), else null. Set on
   * `TableMeta.fields` only.
   */
  file?: FileFieldMeta | null;
}

/** The Constructive file domains a column can hold. */
export type FileKind = 'image' | 'upload' | 'attachment';

export interface FileFieldMeta {
  kind: FileKind;
  /** Whether the column holds a list of files (an array of the domain). */
  isMultiple: boolean;
  /**
   * GraphQL type name of the storage files table, when the API has exactly
   * one; null when it has none or several.
   */
  filesType: string | null;
  /**
   * Bucket key the column's file reference is bound to (`DataFileRef`'s
   * `bucket`); uploads for it must land there. Null when it is not bound to one.
   */
  bucketKey: string | null;
  /** Public/private intent the binding declares; null when it declares none. */
  isPublic: boolean | null;
}

export interface TypeMeta {
  pgType: string;
  gqlType: string;
  isArray: boolean;
  isNotNull?: boolean;
  hasDefault?: boolean;
  subtype?: string | null;
  /**
   * Declared length of a varchar/char (characters) or bit/varbit (bits) column,
   * per element for an array; null when unbounded or not a string type.
   */
  maxLength?: number | null;
  /** Declared precision of a numeric column; null when unbounded. */
  precision?: number | null;
  /** Declared scale of a numeric column; null when unbounded. */
  scale?: number | null;
  /**
   * How the client must serialize/parse this scalar. `null` for plain scalars
   * (String/Int/Float/Boolean/JSON/enum) whose wire format is obvious from
   * `gqlType` — populated only for scalars introspection can't fully describe.
   */
  encoding?: ScalarEncodingMeta | null;
}

/** The machine kind a scalar marshals as on the client. */
export type ScalarEncodingKind =
  | 'bigint'
  | 'datetime'
  | 'date'
  | 'time'
  | 'interval'
  | 'uuid'
  | 'geojson'
  | 'point'
  | 'inet'
  | 'ltree'
  | 'vector'
  | 'bytea'
  | 'composite';

export interface ScalarEncodingMeta {
  /** Deterministic kind derived from the underlying (unwrapped) codec. */
  kind: ScalarEncodingKind;
  /** For 'vector': element scalar (e.g. 'float'), else null. */
  elementType?: string | null;
  /** For 'vector': declared length from typmod, else null. */
  dimensions?: number | null;
  /** For 'geojson': geometry subtype (Point/LineString/Polygon/…), else null. */
  geometrySubtype?: string | null;
  /** For 'geojson': spatial reference id, else null. */
  srid?: number | null;
  /**
   * For 'ltree': true when the column serves dot-separated paths ('a.b.c'),
   * false when it serves slash-separated paths ('/a/b/c'), null when neither.
   */
  dotPath?: boolean | null;
  /** For 'composite': nested attribute encodings. */
  fields?: { name: string; type: TypeMeta }[] | null;
}

export interface IndexMeta {
  name: string;
  isUnique: boolean;
  isPrimary: boolean;
  columns: string[];
  fields: FieldMeta[];
}

export interface ConstraintsMeta {
  primaryKey: PrimaryKeyConstraintMeta | null;
  unique: UniqueConstraintMeta[];
  foreignKey: ForeignKeyConstraintMeta[];
}

export interface PrimaryKeyConstraintMeta {
  name: string;
  fields: FieldMeta[];
}

export interface UniqueConstraintMeta {
  name: string;
  fields: FieldMeta[];
}

/**
 * What PostgreSQL does to the referencing rows when the row they reference is
 * deleted (the foreign key's `ON DELETE` action).
 */
export type ForeignKeyDeleteRule = 'NO ACTION' | 'RESTRICT' | 'CASCADE' | 'SET NULL' | 'SET DEFAULT';

export interface ForeignKeyConstraintMeta {
  name: string;
  fields: FieldMeta[];
  referencedTable: string;
  referencedFields: string[];
  refFields: FieldMeta[];
  refTable: { name: string };
  /**
   * What happens to this table's rows when the row they reference is deleted;
   * null when the database enforces no rule (a smart-tag foreign key).
   */
  deleteRule: ForeignKeyDeleteRule | null;
}

export interface RelationsMeta {
  belongsTo: BelongsToRelation[];
  has: HasRelation[];
  hasOne: HasRelation[];
  hasMany: HasRelation[];
  manyToMany: ManyToManyRelation[];
}

export interface BelongsToRelation {
  fieldName: string | null;
  isUnique: boolean;
  type: string | null;
  /** The foreign key columns on this table. */
  keys: FieldMeta[];
  /** The columns those keys reference on the other table, in `keys` order. */
  refKeys: FieldMeta[];
  references: { name: string };
}

export interface HasRelation {
  fieldName: string | null;
  isUnique: boolean;
  type: string | null;
  /** The referenced columns on this table. */
  keys: FieldMeta[];
  /** The foreign key columns on the other table, in `keys` order. */
  remoteKeys: FieldMeta[];
  /**
   * What happens to the related rows when this row is deleted; null when the
   * database enforces no rule (a smart-tag foreign key).
   */
  deleteRule: ForeignKeyDeleteRule | null;
  referencedBy: { name: string };
}

export interface ManyToManyRelation {
  fieldName: string | null;
  type: string | null;
  junctionTable: { name: string };
  junctionLeftConstraint: ForeignKeyConstraintMeta;
  junctionLeftKeyAttributes: FieldMeta[];
  junctionRightConstraint: ForeignKeyConstraintMeta;
  junctionRightKeyAttributes: FieldMeta[];
  leftKeyAttributes: FieldMeta[];
  rightKeyAttributes: FieldMeta[];
  rightTable: { name: string };
}

export interface InflectionMeta {
  tableType: string;
  allRows: string;
  connection: string;
  edge: string;
  filterType: string | null;
  orderByType: string;
  conditionType: string;
  patchType: string | null;
  createInputType: string;
  createPayloadType: string;
  updatePayloadType: string | null;
  deletePayloadType: string;
}

export interface QueryMeta {
  all: string | null;
  one: string | null;
  create: string | null;
  update: string | null;
  delete: string | null;
}

export interface PgCodec {
  name: string;
  description?: string;
  attributes?: Record<string, PgAttribute>;
  arrayOfCodec?: PgCodec | null;
  domainOfCodec?: PgCodec | null;
  isAnonymous?: boolean;
  extensions?: {
    pg?: {
      schemaName?: string;
      name?: string;
    };
    tags?: Record<string, unknown>;
  };
}

export interface PgAttributeExtensions extends Record<string, unknown> {
  /** Set at gather time from the column's simple CHECK constraints. */
  allowedValues?: string[] | null;
  /** Set at gather time: identity, generated column or non-constant default. */
  generatedValue?: boolean;
  /** Set at gather time: generated column or identity ALWAYS (rejects writes). */
  computedValue?: boolean;
  geometrySubtype?: string | null;
  /** Set at gather time from the column's type modifier. */
  geometrySrid?: number | null;
  /** Set at gather time from the column's type modifier. */
  vectorDimensions?: number | null;
  /** Set at gather time from the column's type modifier. */
  maxLength?: number | null;
  /** Set at gather time from the column's type modifier. */
  precision?: number | null;
  /** Set at gather time from the column's type modifier. */
  scale?: number | null;
}

export interface PgAttribute {
  codec?: PgCodec | null;
  notNull?: boolean;
  hasDefault?: boolean;
  description?: string | null;
  extensions?: PgAttributeExtensions | null;
}

export interface PgUnique {
  attributes: string[];
  isPrimary?: boolean;
  tags?: {
    name?: string;
  };
}

export interface PgRelationExtensions extends Record<string, unknown> {
  /** Set at gather time from the foreign key constraint, on both directions. */
  deleteRule?: ForeignKeyDeleteRule;
}

export interface PgRelation {
  isReferencee?: boolean;
  isUnique?: boolean;
  localAttributes?: string[];
  remoteAttributes?: string[];
  remoteResource?: PgTableResource | null;
  extensions?: PgRelationExtensions | null;
}

export interface PgUniqueInflectionDetails {
  resource: PgTableResource;
  unique: PgUnique;
}

export interface PgRelationInflectionDetails {
  registry: MetaBuild['input']['pgRegistry'];
  codec: PgCodec;
  relationName: string;
}

export interface PgTableResource {
  codec?: PgCodec;
  description?: string;
  extensions?: {
    isView?: boolean;
    isMaterializedView?: boolean;
  };
  uniques?: PgUnique[];
  relations?: Record<string, PgRelation>;
  parameters?: unknown;
  isVirtual?: boolean;
  isUnique?: boolean;
  getRelation?: (relationName: string) => PgRelation | undefined;
  getRelations?: () => Record<string, PgRelation>;
}

export interface PgManyToManyRelationDetails {
  leftTable: PgTableResource;
  leftRelationName: string;
  junctionTable: PgTableResource;
  rightRelationName: string;
  rightTable: PgTableResource;
  allowsMultipleEdgesToNode?: boolean;
}

export interface MetaInflection {
  tableType: (codec: PgCodec) => string;
  tableConnectionType?: (codec: PgCodec) => string | null | undefined;
  tableEdgeType?: (codec: PgCodec) => string | null | undefined;
  attribute?: (input: { attributeName: string; codec: PgCodec }) => string | null | undefined;
  _attributeName?: (input: { attributeName: string; codec: PgCodec }) => string;
  camelCase?: (value: string) => string;
  _manyToManyRelation?: (details: PgManyToManyRelationDetails) => string | null | undefined;
  manyToManyRelationConnectionField?: (
    details: PgManyToManyRelationDetails,
  ) => string | null | undefined;
  manyToManyRelationListField?: (
    details: PgManyToManyRelationDetails,
  ) => string | null | undefined;
  manyToManyRelationConnectionType?: (
    details: PgManyToManyRelationDetails & { leftTableTypeName: string },
  ) => string | null | undefined;
  allRows?: (resource: PgTableResource) => string | null | undefined;
  allRowsConnection?: (resource: PgTableResource) => string | null | undefined;
  allRowsList?: (resource: PgTableResource) => string | null | undefined;
  connectionType?: (tableType: string) => string | null | undefined;
  edgeType?: (tableType: string) => string | null | undefined;
  filterType?: (tableType: string) => string | null | undefined;
  orderByType?: (tableType: string) => string | null | undefined;
  conditionType?: (tableType: string) => string | null | undefined;
  patchType?: (tableType: string) => string | null | undefined;
  createInputType?: (resource: PgTableResource) => string | null | undefined;
  createPayloadType?: (resource: PgTableResource) => string | null | undefined;
  updatePayloadType?: (
    details: { resource: PgTableResource },
  ) => string | null | undefined;
  deletePayloadType?: (
    details: { resource: PgTableResource },
  ) => string | null | undefined;
  tableFieldName?: (resource: PgTableResource) => string | null | undefined;
  patchField?: (fieldName: string) => string | null | undefined;
  createField?: (resource: PgTableResource) => string | null | undefined;
  rowByUnique?: (details: PgUniqueInflectionDetails) => string | null | undefined;
  updateByKeysField?: (details: PgUniqueInflectionDetails) => string | null | undefined;
  deleteByKeysField?: (details: PgUniqueInflectionDetails) => string | null | undefined;
  singleRelation?: (details: PgRelationInflectionDetails) => string | null | undefined;
  singleRelationBackwards?: (
    details: PgRelationInflectionDetails,
  ) => string | null | undefined;
  manyRelationConnection?: (
    details: PgRelationInflectionDetails,
  ) => string | null | undefined;
  manyRelationList?: (
    details: PgRelationInflectionDetails,
  ) => string | null | undefined;
  updateByKeys?: (resource: PgTableResource) => string | null | undefined;
  deleteByKeys?: (resource: PgTableResource) => string | null | undefined;
}

export interface GqlTypeResolverBuild {
  hasGraphQLTypeForPgCodec?: (
    codec: PgCodec,
    mode?: 'output' | 'input' | string,
  ) => boolean;
  getGraphQLTypeNameByPgCodec?: (
    codec: PgCodec,
    mode?: 'output' | 'input' | string,
  ) => string | null | undefined;
}

export interface MetaBuild extends GqlTypeResolverBuild {
  input: {
    pgRegistry: {
      pgResources: Record<string, PgTableResource>;
      pgCodecs?: Record<string, PgCodec>;
      pgRelations?: Record<string, Record<string, unknown>>;
    };
  };
  inflection: MetaInflection;
  behavior?: {
    pgCodecAttributeMatches?: (
      entity: [PgCodec, string],
      behavior: string,
    ) => boolean;
    pgCodecRelationMatches?: (relation: PgRelation, behavior: string) => boolean;
  };
  options?: {
    pgSchemas?: string[];
    [key: string]: unknown;
  };
  pgManyToManyRealtionshipsByResource?: Map<
    PgTableResource,
    PgManyToManyRelationDetails[]
  >;
}

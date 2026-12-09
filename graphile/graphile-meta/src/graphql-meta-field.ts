import {
  GraphQLBoolean,
  type GraphQLFieldConfig,
  GraphQLFloat,
  GraphQLInt,
  GraphQLList,
  GraphQLNonNull,
  GraphQLObjectType,
  type GraphQLOutputType,
  type GraphQLResolveInfo,
  type GraphQLSchema,
  GraphQLString
} from 'graphql';

import type { TableMeta } from './types';

type FieldMap = Record<string, unknown>;

function nn<T extends GraphQLOutputType>(type: T): GraphQLNonNull<T> {
  return new GraphQLNonNull(type);
}

function nnList<T extends GraphQLOutputType>(
  type: T
): GraphQLNonNull<GraphQLList<GraphQLNonNull<T>>> {
  return nn(new GraphQLList(nn(type)));
}

function createMetaSchemaType(): GraphQLObjectType {
  const MetaScalarEncodingType = new GraphQLObjectType({
    name: 'MetaScalarEncoding',
    description:
      'How a client must serialize and parse a scalar whose wire format gqlType alone does not settle. Null for plain scalars whose wire format is obvious from gqlType.',
    fields: () => ({
      kind: {
        type: nn(GraphQLString),
        description:
          'Machine kind: bigint, datetime, date, time, interval, uuid, geojson, point, inet, ltree, vector, bytea, or composite.'
      },
      elementType: { type: GraphQLString, description: "For 'vector': element scalar (e.g. 'float')." },
      dimensions: { type: GraphQLInt, description: "For 'vector': declared length, else null." },
      geometrySubtype: { type: GraphQLString, description: "For 'geojson': Point/LineString/Polygon/…, else null." },
      srid: { type: GraphQLInt, description: "For 'geojson': spatial reference id, else null." },
      dotPath: {
        type: GraphQLBoolean,
        description:
          "For 'ltree': true when values are dot-separated paths ('a.b.c'), false when they are slash-separated paths ('/a/b/c')."
      }
    })
  });

  const MetaTypeType = new GraphQLObjectType({
    name: 'MetaType',
    description: 'Information about a PostgreSQL type',
    fields: () => ({
      pgType: { type: nn(GraphQLString) },
      gqlType: { type: nn(GraphQLString) },
      isArray: { type: nn(GraphQLBoolean) },
      isNotNull: { type: GraphQLBoolean },
      hasDefault: { type: GraphQLBoolean },
      subtype: { type: GraphQLString },
      maxLength: {
        type: GraphQLInt,
        description:
          'Most characters a text value may hold, or most bits a bit string may hold; for a list, each item. Null when unbounded.'
      },
      precision: {
        type: GraphQLInt,
        description: 'Most significant digits a decimal number may hold. Null when unbounded.'
      },
      scale: {
        type: GraphQLInt,
        description: 'Digits a decimal number keeps after the decimal point. Null when unbounded.'
      },
      encoding: {
        type: MetaScalarEncodingType,
        description: 'Scalar serialization contract (null for plain scalars)'
      }
    })
  });

  const MetaFileFieldType = new GraphQLObjectType({
    name: 'MetaFileField',
    description: 'How a field holds files',
    fields: () => ({
      kind: {
        type: nn(GraphQLString),
        description:
          'image, upload, or attachment. An image or upload holds a file document; an attachment holds a link to a file.'
      },
      isMultiple: {
        type: nn(GraphQLBoolean),
        description: 'Whether the field holds a list of files'
      },
      filesType: {
        type: GraphQLString,
        description:
          'GraphQL type name of the files table uploads are recorded in, when this API has exactly one; null otherwise'
      },
      bucketKey: {
        type: GraphQLString,
        description:
          'Bucket key the field is bound to; uploads for it must go to this bucket. Null when the field is not bound to one'
      },
      isPublic: {
        type: GraphQLBoolean,
        description:
          'Whether the bound bucket must be public (true) or private (false); null when the binding does not say'
      }
    })
  });

  const MetaEnumType = new GraphQLObjectType({
    name: 'MetaEnum',
    description: 'Information about a PostgreSQL enum type',
    fields: () => ({
      name: { type: nn(GraphQLString), description: 'The PostgreSQL enum type name' },
      values: { type: nnList(GraphQLString), description: 'Allowed values for this enum' }
    })
  });

  const MetaFieldType = new GraphQLObjectType({
    name: 'MetaField',
    description: 'Information about a table field/column',
    fields: () => ({
      name: {
        type: nn(GraphQLString),
        description: 'Final GraphQL field name'
      },
      columnName: {
        type: nn(GraphQLString),
        description: 'PostgreSQL column name'
      },
      type: { type: nn(MetaTypeType) },
      isNotNull: { type: nn(GraphQLBoolean) },
      hasDefault: { type: nn(GraphQLBoolean) },
      isPrimaryKey: { type: nn(GraphQLBoolean) },
      isForeignKey: { type: nn(GraphQLBoolean) },
      description: { type: GraphQLString },
      enumValues: { type: MetaEnumType, description: 'Enum metadata if this field has an enum type' },
      // Public copy: describe what a client may rely on, never how it is derived.
      allowedValues: {
        type: new GraphQLList(nn(GraphQLString)),
        description:
          "Values this field accepts, when the set is fixed; null otherwise. Set on a table's own fields only."
      },
      isRequiredOnCreate: {
        type: GraphQLBoolean,
        description: "Whether a create must provide this field. Set on a table's own fields only."
      },
      isWritableOnCreate: {
        type: GraphQLBoolean,
        description: "Whether a create may set this field. Set on a table's own fields only."
      },
      isWritableOnUpdate: {
        type: GraphQLBoolean,
        description: "Whether an update may change this field. Set on a table's own fields only."
      },
      isComputed: {
        type: GraphQLBoolean,
        description:
          "Whether the value is always computed and cannot be written, even when a create or update input offers the field. Set on a table's own fields only."
      },
      file: {
        type: MetaFileFieldType,
        description: "Set when the field holds files; null otherwise. Set on a table's own fields only."
      }
    })
  });

  const MetaIndexType = new GraphQLObjectType({
    name: 'MetaIndex',
    description: 'Information about a database index',
    fields: () => ({
      name: { type: nn(GraphQLString) },
      isUnique: { type: nn(GraphQLBoolean) },
      isPrimary: { type: nn(GraphQLBoolean) },
      columns: { type: nnList(GraphQLString) },
      fields: { type: new GraphQLList(nn(MetaFieldType)) }
    })
  });

  const MetaPrimaryKeyConstraintType = new GraphQLObjectType({
    name: 'MetaPrimaryKeyConstraint',
    description: 'Information about a primary key constraint',
    fields: () => ({
      name: { type: nn(GraphQLString) },
      fields: { type: nnList(MetaFieldType) }
    })
  });

  const MetaUniqueConstraintType = new GraphQLObjectType({
    name: 'MetaUniqueConstraint',
    description: 'Information about a unique constraint',
    fields: () => ({
      name: { type: nn(GraphQLString) },
      fields: { type: nnList(MetaFieldType) }
    })
  });

  const MetaRefTableType = new GraphQLObjectType({
    name: 'MetaRefTable',
    description: 'Reference to a related table',
    fields: () => ({
      name: { type: nn(GraphQLString) }
    })
  });

  const MetaForeignKeyConstraintType = new GraphQLObjectType({
    name: 'MetaForeignKeyConstraint',
    description: 'Information about a foreign key constraint',
    fields: () => ({
      name: { type: nn(GraphQLString) },
      fields: { type: nnList(MetaFieldType) },
      referencedTable: { type: nn(GraphQLString) },
      referencedFields: { type: nnList(GraphQLString) },
      refFields: { type: new GraphQLList(nn(MetaFieldType)) },
      refTable: { type: MetaRefTableType },
      deleteRule: {
        type: GraphQLString,
        description:
          "What happens to this table's rows when the row they point at is deleted: CASCADE deletes them, SET NULL or SET DEFAULT replaces their key, RESTRICT or NO ACTION refuses the delete while any exist. Null when the database enforces no rule for this link."
      }
    })
  });

  const MetaConstraintsType = new GraphQLObjectType({
    name: 'MetaConstraints',
    description: 'Table constraints',
    fields: () => ({
      primaryKey: { type: MetaPrimaryKeyConstraintType },
      unique: { type: nnList(MetaUniqueConstraintType) },
      foreignKey: { type: nnList(MetaForeignKeyConstraintType) }
    })
  });

  const MetaInflectionType = new GraphQLObjectType({
    name: 'MetaInflection',
    description: 'Type and field names generated for this table',
    fields: () => ({
      tableType: { type: nn(GraphQLString) },
      allRows: { type: nn(GraphQLString) },
      connection: { type: nn(GraphQLString) },
      edge: { type: nn(GraphQLString) },
      filterType: { type: GraphQLString },
      orderByType: { type: nn(GraphQLString) },
      conditionType: { type: nn(GraphQLString) },
      patchType: { type: GraphQLString },
      createInputType: { type: nn(GraphQLString) },
      createPayloadType: { type: nn(GraphQLString) },
      updatePayloadType: { type: GraphQLString },
      deletePayloadType: { type: nn(GraphQLString) }
    })
  });

  const MetaQueryType = new GraphQLObjectType({
    name: 'MetaQuery',
    description: 'Table query/mutation names',
    fields: () => ({
      all: { type: GraphQLString },
      one: { type: GraphQLString },
      create: { type: GraphQLString },
      update: { type: GraphQLString },
      delete: { type: GraphQLString }
    })
  });

  const MetaBelongsToRelationType = new GraphQLObjectType({
    name: 'MetaBelongsToRelation',
    description: 'A belongs-to (forward FK) relation',
    fields: () => ({
      fieldName: { type: GraphQLString },
      isUnique: { type: nn(GraphQLBoolean) },
      type: { type: GraphQLString },
      keys: { type: nnList(MetaFieldType) },
      refKeys: {
        type: nnList(MetaFieldType),
        description: 'Fields on the referenced table that keys point at, in the same order as keys'
      },
      references: { type: nn(MetaRefTableType) }
    })
  });

  const MetaHasRelationType = new GraphQLObjectType({
    name: 'MetaHasRelation',
    description: 'A has-one or has-many (reverse FK) relation',
    fields: () => ({
      fieldName: { type: GraphQLString },
      isUnique: { type: nn(GraphQLBoolean) },
      type: { type: GraphQLString },
      keys: { type: nnList(MetaFieldType) },
      remoteKeys: {
        type: nnList(MetaFieldType),
        description: 'Fields on the related table that point at this table, in the same order as keys'
      },
      deleteRule: {
        type: GraphQLString,
        description:
          'What happens to the related rows when this row is deleted: CASCADE deletes them, SET NULL or SET DEFAULT replaces their key, RESTRICT or NO ACTION refuses the delete while any exist. Null when the database enforces no rule for this link.'
      },
      referencedBy: { type: nn(MetaRefTableType) }
    })
  });

  const MetaManyToManyRelationType = new GraphQLObjectType({
    name: 'MetaManyToManyRelation',
    description: 'A many-to-many relation via junction table',
    fields: () => ({
      fieldName: { type: GraphQLString },
      type: { type: GraphQLString },
      junctionTable: { type: nn(MetaRefTableType) },
      junctionLeftConstraint: { type: nn(MetaForeignKeyConstraintType) },
      junctionLeftKeyAttributes: { type: nnList(MetaFieldType) },
      junctionRightConstraint: { type: nn(MetaForeignKeyConstraintType) },
      junctionRightKeyAttributes: { type: nnList(MetaFieldType) },
      leftKeyAttributes: { type: nnList(MetaFieldType) },
      rightKeyAttributes: { type: nnList(MetaFieldType) },
      rightTable: { type: nn(MetaRefTableType) }
    })
  });

  const MetaRelationsType = new GraphQLObjectType({
    name: 'MetaRelations',
    description: 'Table relations',
    fields: () => ({
      belongsTo: { type: nnList(MetaBelongsToRelationType) },
      has: { type: nnList(MetaHasRelationType) },
      hasOne: { type: nnList(MetaHasRelationType) },
      hasMany: { type: nnList(MetaHasRelationType) },
      manyToMany: { type: nnList(MetaManyToManyRelationType) }
    })
  });

  const MetaStorageUploadType = new GraphQLObjectType({
    name: 'MetaStorageUpload',
    description: 'The upload mutations and types for a storage table pair',
    fields: () => ({
      mutation: { type: nn(GraphQLString), description: 'Root mutation field for single-file upload (e.g. uploadAppFile)' },
      inputType: { type: nn(GraphQLString), description: 'Input type of the single upload mutation' },
      payloadType: { type: nn(GraphQLString), description: 'Payload type of the single upload mutation' },
      bulkMutation: { type: nn(GraphQLString), description: 'Root mutation field for bulk upload' },
      bulkInputType: { type: nn(GraphQLString), description: 'Input type of the bulk upload mutation' },
      bulkPayloadType: { type: nn(GraphQLString), description: 'Payload type of the bulk upload mutation' },
      bulkFileInputType: { type: nn(GraphQLString), description: 'Per-file input type inside the bulk input' },
      bulkFilePayloadType: { type: nn(GraphQLString), description: 'Per-file payload type inside the bulk payload' },
      requiresOwnerId: { type: nn(GraphQLBoolean), description: 'Whether the upload input requires ownerId' }
    })
  });

  const MetaStorageType = new GraphQLObjectType({
    name: 'MetaStorage',
    description: 'Storage metadata for a table',
    fields: () => ({
      isFilesTable: { type: nn(GraphQLBoolean), description: 'Whether this table is a storage files table' },
      isBucketsTable: { type: nn(GraphQLBoolean), description: 'Whether this table is a storage buckets table' },
      filesType: { type: nn(GraphQLString), description: 'GraphQL type name of the paired files table' },
      bucketsType: { type: nn(GraphQLString), description: 'GraphQL type name of the paired buckets table' },
      downloadUrlField: { type: GraphQLString, description: 'Computed download-URL field on the files type; null on the buckets side' },
      upload: { type: nn(MetaStorageUploadType), description: 'Upload mutations and types for this storage' }
    })
  });

  const MetaSearchConfigType = new GraphQLObjectType({
    name: 'MetaSearchConfig',
    description: 'Per-table search configuration',
    fields: () => ({
      weights: {
        type: GraphQLString,
        description: 'JSON-encoded per-adapter score weights',
        resolve(source: any) {
          return source.weights ? JSON.stringify(source.weights) : null;
        }
      },
      boostRecent: { type: nn(GraphQLBoolean), description: 'Whether recency boosting is enabled' },
      boostRecencyField: { type: GraphQLString, description: 'Field used for recency decay' },
      boostRecencyDecay: { type: GraphQLFloat, description: 'Exponential decay factor per day' }
    })
  });

  const MetaSearchColumnType = new GraphQLObjectType({
    name: 'MetaSearchColumn',
    description: 'A searchable column with its algorithm',
    fields: () => ({
      name: { type: nn(GraphQLString), description: 'Column name (camelCase)' },
      algorithm: { type: nn(GraphQLString), description: 'Search algorithm: tsvector, bm25, trgm, or vector' }
    })
  });

  const MetaSearchType = new GraphQLObjectType({
    name: 'MetaSearch',
    description: 'Search metadata for a table',
    fields: () => ({
      algorithms: { type: nnList(GraphQLString), description: 'Active search algorithms on this table' },
      columns: { type: nnList(MetaSearchColumnType), description: 'Searchable columns with their algorithm' },
      hasUnifiedSearch: { type: nn(GraphQLBoolean), description: 'Whether unifiedSearch composite filter is available' },
      config: { type: MetaSearchConfigType, description: 'Per-table search configuration' }
    })
  });

  const MetaI18nFieldType = new GraphQLObjectType({
    name: 'MetaI18nField',
    description: 'A translatable field',
    fields: () => ({
      name: { type: nn(GraphQLString), description: 'GraphQL field name' },
      type: { type: nn(GraphQLString), description: 'PostgreSQL column type (text, citext)' }
    })
  });

  const MetaI18nType = new GraphQLObjectType({
    name: 'MetaI18n',
    description: 'i18n metadata for a translatable table',
    fields: () => ({
      translationTable: { type: nn(GraphQLString), description: 'Name of the translation table' },
      translatableFields: { type: nnList(MetaI18nFieldType), description: 'Fields that are translatable' }
    })
  });

  const MetaRealtimeType = new GraphQLObjectType({
    name: 'MetaRealtime',
    description: 'Realtime metadata for a table with change subscriptions',
    fields: () => ({
      subscriptionFieldName: { type: nn(GraphQLString), description: 'The generated subscription field name (e.g. onPostChanged)' }
    })
  });

  const MetaScopeType = new GraphQLObjectType({
    name: 'MetaScope',
    description: 'Provisioning scope metadata for a table',
    fields: () => ({
      scope: { type: nn(GraphQLString), description: "Provisioning scope: 'platform', 'app', 'database', or an entity scope (e.g. 'org')" },
      tier: { type: nn(GraphQLString), description: "Coarse bucket: 'global', 'database', or 'entity'" },
      keyColumn: { type: GraphQLString, description: 'Field name of the scope key (e.g. databaseId, orgId), null for global tiers' },
      entityTable: { type: GraphQLString, description: 'Name of the entity table for entity scopes, else null' },
      source: { type: nn(GraphQLString), description: 'Where this scope metadata comes from' }
    })
  });

  const MetaRelatedTableType = new GraphQLObjectType({
    name: 'MetaRelatedTable',
    description: 'A companion link between two tables (history, translations, chunks, realtime subscribers)',
    fields: () => ({
      kind: { type: nn(GraphQLString), description: "What the companion holds for its table ('history', 'i18n', 'embedding_chunks', 'realtime', ...)" },
      name: { type: nn(GraphQLString), description: 'GraphQL type name of the linked table' },
      tableName: { type: nn(GraphQLString), description: 'PostgreSQL name of the linked table' },
      schemaName: { type: nn(GraphQLString) }
    })
  });

  const MetaTableType = new GraphQLObjectType({
    name: 'MetaTable',
    description: 'Information about a database table',
    fields: () => ({
      name: {
        type: nn(GraphQLString),
        description: 'Final GraphQL output type name'
      },
      tableName: {
        type: nn(GraphQLString),
        description: 'PostgreSQL table name'
      },
      schemaName: { type: nn(GraphQLString) },
      kind: {
        type: nn(GraphQLString),
        description: "'table' when rows are stored in this table, 'view' when they come from a view of other tables"
      },
      description: {
        type: GraphQLString,
        description: 'Description written for this table, or null'
      },
      fields: { type: nnList(MetaFieldType) },
      indexes: { type: nnList(MetaIndexType) },
      constraints: { type: nn(MetaConstraintsType) },
      foreignKeyConstraints: { type: nnList(MetaForeignKeyConstraintType) },
      primaryKeyConstraints: { type: nnList(MetaPrimaryKeyConstraintType) },
      uniqueConstraints: { type: nnList(MetaUniqueConstraintType) },
      relations: { type: nn(MetaRelationsType) },
      inflection: { type: nn(MetaInflectionType) },
      query: { type: nn(MetaQueryType) },
      storage: { type: MetaStorageType, description: 'Storage metadata (null if not a storage table)' },
      search: { type: MetaSearchType, description: 'Search metadata (null if no search configured)' },
      i18n: { type: MetaI18nType, description: 'i18n metadata (null if the table is not translatable)' },
      realtime: { type: MetaRealtimeType, description: 'Realtime metadata (null if the table has no change subscriptions)' },
      scope: { type: MetaScopeType, description: 'Provisioning scope metadata (null if the table has no scope)' },
      derivedFrom: { type: MetaRelatedTableType, description: 'The table this one is a companion of (null for a primary table)' },
      companions: { type: nnList(MetaRelatedTableType), description: 'Companion tables that belong to this one (empty for a companion or a table without companions)' },
      isJunction: {
        type: nn(GraphQLBoolean),
        description:
          'Whether this table only links rows of two other tables; the link appears in their manyToMany relations'
      }
    })
  });

  return new GraphQLObjectType({
    name: 'MetaSchema',
    description: 'Root meta schema type',
    fields: () => ({
      tables: { type: nnList(MetaTableType) }
    })
  });
}

export function extendQueryWithMetaField(
  fields: FieldMap,
  getTablesMeta: (schema: GraphQLSchema) => TableMeta[]
): FieldMap {
  const metaSchemaType = createMetaSchemaType();
  const metaField: GraphQLFieldConfig<unknown, unknown> = {
    type: metaSchemaType,
    description:
      'Metadata about the database schema, including tables, fields, indexes, and constraints. Useful for code generation tools.',
    resolve(
      _source: unknown,
      _args: Record<string, never>,
      _context: unknown,
      info: GraphQLResolveInfo
    ) {
      return { tables: getTablesMeta(info.schema) };
    }
  };

  return {
    ...fields,
    _meta: metaField
  };
}

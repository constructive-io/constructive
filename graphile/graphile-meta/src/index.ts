/**
 * PostGraphile v5 Meta Schema Plugin
 *
 * Exposes a `_meta` GraphQL query that provides metadata about tables, fields,
 * constraints, indexes, and relations for code generation tooling.
 */

import type { GraphileConfig } from 'graphile-config';

import { isConstantDefault } from './column-defaults';
import { buildScalarEncoding } from './encoding-meta-builders';
import { MetaApisPlugin } from './meta-apis-plugin';
import { getTablesMetaForSchema, MetaSchemaPlugin } from './plugin';
import { buildFieldMeta, pgTypeToGqlType } from './type-mappings';

export { getTablesMetaForSchema, MetaApisPlugin, MetaSchemaPlugin };
export type { MetaApi } from './meta-apis-plugin';

export const MetaSchemaPreset: GraphileConfig.Preset = {
  plugins: [MetaSchemaPlugin, MetaApisPlugin],
};

export type {
  BelongsToRelation,
  ConstraintsMeta,
  FieldMeta,
  FileFieldMeta,
  FileKind,
  ForeignKeyConstraintMeta,
  HasRelation,
  IndexMeta,
  InflectionMeta,
  ManyToManyRelation,
  PrimaryKeyConstraintMeta,
  QueryMeta,
  RelationsMeta,
  TableKind,
  TableMeta,
  TypeMeta,
  UniqueConstraintMeta,
} from './types';

/** @internal Exported for testing only */
export { pgTypeToGqlType as _pgTypeToGqlType };
/** @internal Exported for testing only */
export { buildFieldMeta as _buildFieldMeta };
/** @internal Exported for testing only */
export { buildScalarEncoding as _buildScalarEncoding };

/** @internal Exported for testing only */
export { isConstantDefault as _isConstantDefault };

export default MetaSchemaPlugin;

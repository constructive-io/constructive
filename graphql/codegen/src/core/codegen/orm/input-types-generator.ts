/**
 * Input types generator for ORM client (Babel AST-based)
 *
 * Generates TypeScript interfaces for:
 * 1. Scalar filter types (StringFilter, IntFilter, UUIDFilter, etc.)
 * 2. Entity interfaces (User, Order, etc.)
 * 3. Table filter types (UserFilter, OrderFilter, etc.)
 * 4. OrderBy enums (UsersOrderBy, OrdersOrderBy, etc.)
 * 5. Input types (LoginInput, CreateUserInput, etc.)
 *
 * Uses Babel AST for robust code generation.
 */
import * as t from '@babel/types';
import { pluralize } from 'inflekt';

import type {
  Argument,
  Table,
  TypeRegistry,
} from '../../../types/schema';
import { addJSDocComment, addLineComment, generateCode } from '../babel-ast';
import { BASE_FILTER_TYPE_NAMES, SCALAR_NAMES, scalarToFilterType, scalarToTsType } from '../scalars';
import { getTypeBaseName } from '../type-resolver';
import {
  getCreateInputTypeName,
  getFilterTypeName,
  getGeneratedFileHeader,
  getOrderByTypeName,
  getPatchTypeName,
  getPrimaryKeyInfo,
  getTableNames,
  hasCreateMutation,
  isRelationField,
  lcFirst,
  stripSmartComments,
} from '../utils';

export interface GeneratedInputTypesFile {
  fileName: string;
  content: string;
}

// ============================================================================
// Constants
// ============================================================================

/** Fields excluded from Create/Update inputs (auto-generated or system fields) */
const EXCLUDED_MUTATION_FIELDS = [
  'id',
  'createdAt',
  'updatedAt',
  'nodeId',
] as const;

// ============================================================================
// Type Conversion Utilities
// ============================================================================

/**
 * Overrides for input-type generation
 */
const INPUT_SCALAR_OVERRIDES: Record<string, string> = {
  JSON: 'Record<string, unknown>',
};

/**
 * Convert GraphQL scalar to TypeScript type
 */
function scalarToInputTs(scalar: string): string {
  return scalarToTsType(scalar, {
    unknownScalar: 'name',
    overrides: INPUT_SCALAR_OVERRIDES,
  });
}

/**
 * Convert a TypeRef to TypeScript type string
 */
function typeRefToTs(typeRef: Argument['type']): string {
  if (typeRef.kind === 'NON_NULL') {
    if (typeRef.ofType) {
      return typeRefToTs(typeRef.ofType as Argument['type']);
    }
    return typeRef.name ?? 'unknown';
  }

  if (typeRef.kind === 'LIST') {
    if (typeRef.ofType) {
      return `${typeRefToTs(typeRef.ofType as Argument['type'])}[]`;
    }
    return 'unknown[]';
  }

  // Scalar or named type
  const name = typeRef.name ?? 'unknown';
  return scalarToInputTs(name);
}

/**
 * Check if a type is required (NON_NULL)
 */
function isRequired(typeRef: Argument['type']): boolean {
  return typeRef.kind === 'NON_NULL';
}

// ============================================================================
// Babel AST Helper Functions
// ============================================================================

/**
 * Parse a type string into a TSType node
 */
function parseTypeString(typeStr: string): t.TSType {
  // Handle union types like "string | null"
  if (typeStr.includes(' | ')) {
    const parts = typeStr.split(' | ').map((p) => p.trim());
    return t.tsUnionType(parts.map((p) => parseTypeString(p)));
  }

  // Handle array types like "string[]"
  if (typeStr.endsWith('[]')) {
    const elementType = typeStr.slice(0, -2);
    return t.tsArrayType(parseTypeString(elementType));
  }

  // Handle generic types like "Record<string, unknown>"
  if (typeStr.includes('<')) {
    const match = typeStr.match(/^([^<]+)<(.+)>$/);
    if (match) {
      const [, baseName, params] = match;
      const typeParams = params
        .split(',')
        .map((p) => parseTypeString(p.trim()));
      return t.tsTypeReference(
        t.identifier(baseName),
        t.tsTypeParameterInstantiation(typeParams),
      );
    }
  }

  // Handle primitive types
  switch (typeStr) {
  case 'string':
    return t.tsStringKeyword();
  case 'number':
    return t.tsNumberKeyword();
  case 'boolean':
    return t.tsBooleanKeyword();
  case 'null':
    return t.tsNullKeyword();
  case 'unknown':
    return t.tsUnknownKeyword();
  default:
    return t.tsTypeReference(t.identifier(typeStr));
  }
}

/**
 * Create an interface property signature
 */
function createPropertySignature(
  name: string,
  typeStr: string,
  optional: boolean,
  description?: string,
): t.TSPropertySignature {
  const prop = t.tsPropertySignature(
    t.identifier(name),
    t.tsTypeAnnotation(parseTypeString(typeStr)),
  );
  prop.optional = optional;
  if (description) {
    addJSDocComment(prop, description.split('\n'));
  }
  return prop;
}

/**
 * Create an exported interface declaration
 */
function createExportedInterface(
  name: string,
  properties: Array<{ name: string; type: string; optional: boolean; description?: string }>,
  description?: string,
): t.ExportNamedDeclaration {
  const props = properties.map((p) =>
    createPropertySignature(p.name, p.type, p.optional, p.description),
  );
  const body = t.tsInterfaceBody(props);
  const interfaceDecl = t.tsInterfaceDeclaration(
    t.identifier(name),
    null,
    null,
    body,
  );
  const exportDecl = t.exportNamedDeclaration(interfaceDecl);
  if (description) {
    addJSDocComment(exportDecl, description.split('\n'));
  }
  return exportDecl;
}

/**
 * Create an exported type alias declaration
 */
function createExportedTypeAlias(
  name: string,
  typeStr: string,
): t.ExportNamedDeclaration {
  const typeAlias = t.tsTypeAliasDeclaration(
    t.identifier(name),
    null,
    parseTypeString(typeStr),
  );
  return t.exportNamedDeclaration(typeAlias);
}

/**
 * Create a union type from string literals
 */
function createStringLiteralUnion(values: string[]): t.TSUnionType {
  return t.tsUnionType(values.map((v) => t.tsLiteralType(t.stringLiteral(v))));
}

/**
 * Add a section comment to the first statement in an array
 */
function addSectionComment(
  statements: t.Statement[],
  sectionName: string,
): void {
  if (statements.length > 0) {
    addLineComment(statements[0], `============ ${sectionName} ============`);
  }
}

// ============================================================================
// Interface Property Type
// ============================================================================

interface InterfaceProperty {
  name: string;
  type: string;
  optional: boolean;
  /** JSDoc description for this property */
  description?: string;
}

// ============================================================================
// Scalar Filter Types Generator (AST-based)
// ============================================================================

/** Filter operator sets for different scalar types */
type FilterOperators =
  | 'equality'
  | 'distinct'
  | 'inArray'
  | 'comparison'
  | 'string'
  | 'json'
  | 'inet'
  | 'fulltext'
  | 'listArray';

interface ScalarFilterConfig {
  name: string;
  tsType: string;
  operators: FilterOperators[];
}

/** Configuration for all scalar filter types - matches PostGraphile's generated filters */
const SCALAR_FILTER_CONFIGS: ScalarFilterConfig[] = [
  {
    name: 'StringFilter',
    tsType: 'string',
    operators: ['equality', 'distinct', 'inArray', 'comparison', 'string'],
  },
  {
    name: 'IntFilter',
    tsType: 'number',
    operators: ['equality', 'distinct', 'inArray', 'comparison'],
  },
  {
    name: 'FloatFilter',
    tsType: 'number',
    operators: ['equality', 'distinct', 'inArray', 'comparison'],
  },
  { name: 'BooleanFilter', tsType: 'boolean', operators: ['equality'] },
  {
    name: 'UUIDFilter',
    tsType: 'string',
    operators: ['equality', 'distinct', 'inArray'],
  },
  {
    name: 'DatetimeFilter',
    tsType: 'string',
    operators: ['equality', 'distinct', 'inArray', 'comparison'],
  },
  {
    name: 'DateFilter',
    tsType: 'string',
    operators: ['equality', 'distinct', 'inArray', 'comparison'],
  },
  {
    name: 'JSONFilter',
    tsType: 'Record<string, unknown>',
    operators: ['equality', 'distinct', 'json'],
  },
  {
    name: 'BigIntFilter',
    tsType: 'string',
    operators: ['equality', 'distinct', 'inArray', 'comparison'],
  },
  {
    name: 'BigFloatFilter',
    tsType: 'string',
    operators: ['equality', 'distinct', 'inArray', 'comparison'],
  },
  { name: 'BitStringFilter', tsType: 'string', operators: ['equality'] },
  {
    name: 'InternetAddressFilter',
    tsType: 'string',
    operators: ['equality', 'distinct', 'inArray', 'comparison', 'inet'],
  },
  { name: 'FullTextFilter', tsType: 'string', operators: ['fulltext'] },
  // VectorFilter: equality/distinct operators for vector columns on Filter types.
  // connection-filter may generate a filter for vector columns. This ensures
  // the generated type uses number[] rather than being silently omitted.
  { name: 'VectorFilter', tsType: 'number[]', operators: ['equality', 'distinct'] },
  // List filters (for array fields like string[], int[], uuid[])
  {
    name: 'StringListFilter',
    tsType: 'string[]',
    operators: ['equality', 'distinct', 'comparison', 'listArray'],
  },
  {
    name: 'IntListFilter',
    tsType: 'number[]',
    operators: ['equality', 'distinct', 'comparison', 'listArray'],
  },
  {
    name: 'UUIDListFilter',
    tsType: 'string[]',
    operators: ['equality', 'distinct', 'comparison', 'listArray'],
  },
];

/**
 * Build filter properties based on operator sets
 */
function buildScalarFilterProperties(
  config: ScalarFilterConfig,
): InterfaceProperty[] {
  const { tsType, operators } = config;
  const props: InterfaceProperty[] = [];

  // Equality operators (isNull, equalTo, notEqualTo)
  if (operators.includes('equality')) {
    props.push(
      { name: 'isNull', type: 'boolean', optional: true },
      { name: 'equalTo', type: tsType, optional: true },
      { name: 'notEqualTo', type: tsType, optional: true },
    );
  }

  // Distinct operators
  if (operators.includes('distinct')) {
    props.push(
      { name: 'distinctFrom', type: tsType, optional: true },
      { name: 'notDistinctFrom', type: tsType, optional: true },
    );
  }

  // In/notIn operators
  if (operators.includes('inArray')) {
    props.push(
      { name: 'in', type: `${tsType}[]`, optional: true },
      { name: 'notIn', type: `${tsType}[]`, optional: true },
    );
  }

  // Comparison operators (less than, greater than)
  if (operators.includes('comparison')) {
    props.push(
      { name: 'lessThan', type: tsType, optional: true },
      { name: 'lessThanOrEqualTo', type: tsType, optional: true },
      { name: 'greaterThan', type: tsType, optional: true },
      { name: 'greaterThanOrEqualTo', type: tsType, optional: true },
    );
  }

  // String operators (includes, startsWith, like, etc.)
  if (operators.includes('string')) {
    props.push(
      { name: 'includes', type: 'string', optional: true },
      { name: 'notIncludes', type: 'string', optional: true },
      { name: 'includesInsensitive', type: 'string', optional: true },
      { name: 'notIncludesInsensitive', type: 'string', optional: true },
      { name: 'startsWith', type: 'string', optional: true },
      { name: 'notStartsWith', type: 'string', optional: true },
      { name: 'startsWithInsensitive', type: 'string', optional: true },
      { name: 'notStartsWithInsensitive', type: 'string', optional: true },
      { name: 'endsWith', type: 'string', optional: true },
      { name: 'notEndsWith', type: 'string', optional: true },
      { name: 'endsWithInsensitive', type: 'string', optional: true },
      { name: 'notEndsWithInsensitive', type: 'string', optional: true },
      { name: 'like', type: 'string', optional: true },
      { name: 'notLike', type: 'string', optional: true },
      { name: 'likeInsensitive', type: 'string', optional: true },
      { name: 'notLikeInsensitive', type: 'string', optional: true },
    );
  }

  // JSON operators (contains, containsKey, etc.)
  if (operators.includes('json')) {
    props.push(
      { name: 'contains', type: 'Record<string, unknown>', optional: true },
      { name: 'containedBy', type: 'Record<string, unknown>', optional: true },
      { name: 'containsKey', type: 'string', optional: true },
      { name: 'containsAllKeys', type: 'string[]', optional: true },
      { name: 'containsAnyKeys', type: 'string[]', optional: true },
    );
  }

  // Internet address operators
  if (operators.includes('inet')) {
    props.push(
      { name: 'contains', type: 'string', optional: true },
      { name: 'containsOrEqualTo', type: 'string', optional: true },
      { name: 'containedBy', type: 'string', optional: true },
      { name: 'containedByOrEqualTo', type: 'string', optional: true },
      { name: 'containsOrContainedBy', type: 'string', optional: true },
    );
  }

  // Full-text search operators
  if (operators.includes('fulltext')) {
    props.push({ name: 'matches', type: 'string', optional: true });
  }

  // List/Array operators (contains, overlaps, anyEqualTo, etc.)
  if (operators.includes('listArray')) {
    // Extract base type from array type (e.g., 'string[]' -> 'string')
    const baseType = tsType.replace('[]', '');
    props.push(
      { name: 'contains', type: tsType, optional: true },
      { name: 'containedBy', type: tsType, optional: true },
      { name: 'overlaps', type: tsType, optional: true },
      { name: 'anyEqualTo', type: baseType, optional: true },
      { name: 'anyNotEqualTo', type: baseType, optional: true },
      { name: 'anyLessThan', type: baseType, optional: true },
      { name: 'anyLessThanOrEqualTo', type: baseType, optional: true },
      { name: 'anyGreaterThan', type: baseType, optional: true },
      { name: 'anyGreaterThanOrEqualTo', type: baseType, optional: true },
    );
  }

  return props;
}

/**
 * Generate scalar filter type statements
 */
function generateScalarFilterTypes(): t.Statement[] {
  const statements: t.Statement[] = [];

  for (const config of SCALAR_FILTER_CONFIGS) {
    statements.push(
      createExportedInterface(config.name, buildScalarFilterProperties(config)),
    );
  }

  addSectionComment(statements, 'Scalar Filter Types');
  return statements;
}

// ============================================================================
// Enum Types Collector
// ============================================================================

/**
 * Check if a type is likely an enum (not a scalar and not ending with Input/Filter/etc)
 */
function isLikelyEnumType(
  typeName: string,
  typeRegistry: TypeRegistry,
): boolean {
  const typeInfo = typeRegistry.get(typeName);
  return typeInfo?.kind === 'ENUM';
}

/**
 * Collect enum types used by table fields
 */
function collectEnumTypesFromTables(
  tables: Table[],
  typeRegistry: TypeRegistry,
): Set<string> {
  const enumTypes = new Set<string>();

  for (const table of tables) {
    for (const field of table.fields) {
      const fieldType =
        typeof field.type === 'string' ? field.type : field.type.gqlType;
      // Check if this type is an enum in the registry
      if (isLikelyEnumType(fieldType, typeRegistry)) {
        enumTypes.add(fieldType);
      }
    }
  }

  return enumTypes;
}

/**
 * Generate enum type statements
 */
function generateEnumTypes(
  typeRegistry: TypeRegistry,
  enumTypeNames: Set<string>,
  comments: boolean = true,
): t.Statement[] {
  if (enumTypeNames.size === 0) return [];

  const statements: t.Statement[] = [];

  for (const typeName of Array.from(enumTypeNames).sort()) {
    const typeInfo = typeRegistry.get(typeName);
    if (!typeInfo || typeInfo.kind !== 'ENUM' || !typeInfo.enumValues) continue;

    const unionType = createStringLiteralUnion(typeInfo.enumValues);
    const typeAlias = t.tsTypeAliasDeclaration(
      t.identifier(typeName),
      null,
      unionType,
    );
    const exportDecl = t.exportNamedDeclaration(typeAlias);
    const enumDescription = stripSmartComments(typeInfo.description, comments);
    if (enumDescription) {
      addJSDocComment(exportDecl, enumDescription.split('\n'));
    }
    statements.push(exportDecl);
  }

  if (statements.length > 0) {
    addSectionComment(statements, 'Enum Types');
  }
  return statements;
}

function collectCustomScalarTypes(
  typeRegistry: TypeRegistry,
  tables: Table[],
  excludedTypeNames: Set<string>,
): string[] {
  const customScalarTypes = new Set<string>();
  const tableTypeNames = new Set(tables.map((table) => table.name));

  for (const [typeName, typeInfo] of typeRegistry) {
    if (typeInfo.kind !== 'SCALAR') continue;
    if (SCALAR_NAMES.has(typeName)) continue;
    if (excludedTypeNames.has(typeName)) continue;
    customScalarTypes.add(typeName);
  }

  for (const table of tables) {
    for (const field of table.fields) {
      const fieldType =
        typeof field.type === 'string' ? field.type : field.type.gqlType;
      if (SCALAR_NAMES.has(fieldType)) continue;
      if (excludedTypeNames.has(fieldType)) continue;
      if (tableTypeNames.has(fieldType)) continue;
      if (isLikelyEnumType(fieldType, typeRegistry)) continue;
      if (typeRegistry.get(fieldType)?.kind === 'OBJECT') continue;
      customScalarTypes.add(fieldType);
    }
  }

  return Array.from(customScalarTypes).sort();
}

/**
 * Object types returned by non-relation entity fields (e.g. a computed
 * `avatarVersions: [FileVersion!]`). They need an interface and a Select type,
 * and the field needs a sub-selection instead of `true`.
 */
function collectEntityObjectFieldTypes(
  tables: Table[],
  typeRegistry: TypeRegistry,
): Set<string> {
  const objectTypes = new Set<string>();
  const tableTypeNames = new Set(tables.map((table) => table.name));

  for (const table of tables) {
    for (const field of table.fields) {
      if (isRelationField(field.name, table)) continue;
      const fieldType = getEntityObjectFieldType(field, typeRegistry);
      if (fieldType && !tableTypeNames.has(fieldType)) objectTypes.add(fieldType);
    }
  }

  return objectTypes;
}

function getEntityObjectFieldType(
  field: Table['fields'][number],
  typeRegistry?: TypeRegistry,
): string | null {
  const fieldType =
    typeof field.type === 'string' ? field.type : field.type.gqlType;
  // Types mapped to a TS scalar (e.g. Interval -> string) stay scalar selects
  if (SCALAR_NAMES.has(fieldType)) return null;
  return typeRegistry?.get(fieldType)?.kind === 'OBJECT' ? fieldType : null;
}

function generateCustomScalarTypes(customScalarTypes: string[]): t.Statement[] {
  if (customScalarTypes.length === 0) return [];

  const statements: t.Statement[] = customScalarTypes.map((scalarType) =>
    createExportedTypeAlias(scalarType, 'unknown'),
  );

  addSectionComment(statements, 'Custom Scalar Types');
  return statements;
}

// ============================================================================
// Entity Types Generator (AST-based)
// ============================================================================

/**
 * Build properties for an entity interface
 */
function buildEntityProperties(table: Table): InterfaceProperty[] {
  const properties: InterfaceProperty[] = [];

  for (const field of table.fields) {
    if (isRelationField(field.name, table)) continue;

    const fieldType =
      typeof field.type === 'string' ? field.type : field.type.gqlType;
    const isArray =
      typeof field.type !== 'string' && field.type.isArray;
    const baseTsType = scalarToInputTs(fieldType);
    const tsType = isArray ? `${baseTsType}[]` : baseTsType;
    const isNullable = field.name !== 'id' && field.name !== 'nodeId';

    properties.push({
      name: field.name,
      type: isNullable ? `${tsType} | null` : tsType,
      optional: isNullable,
      description: field.description,
    });
  }

  return properties;
}

/**
 * Generate entity type statements
 */
function generateEntityTypes(tables: Table[]): t.Statement[] {
  const statements: t.Statement[] = [];

  for (const table of tables) {
    const { typeName } = getTableNames(table);
    statements.push(
      createExportedInterface(
        typeName,
        buildEntityProperties(table),
        table.description,
      ),
    );
  }

  if (statements.length > 0) {
    addSectionComment(statements, 'Entity Types');
  }
  return statements;
}

// ============================================================================
// Relation Helper Types Generator (AST-based)
// ============================================================================

/**
 * Generate relation helper type statements (ConnectionResult, PageInfo)
 */
function generateRelationHelperTypes(): t.Statement[] {
  const statements: t.Statement[] = [];

  // ConnectionResult<T> interface with type parameter
  const connectionResultProps: t.TSPropertySignature[] = [
    createPropertySignature('nodes', 'T[]', false),
    createPropertySignature('totalCount', 'number', false),
    createPropertySignature('pageInfo', 'PageInfo', false),
  ];
  const connectionResultBody = t.tsInterfaceBody(connectionResultProps);
  const connectionResultDecl = t.tsInterfaceDeclaration(
    t.identifier('ConnectionResult'),
    t.tsTypeParameterDeclaration([t.tsTypeParameter(null, null, 'T')]),
    null,
    connectionResultBody,
  );
  statements.push(t.exportNamedDeclaration(connectionResultDecl));

  // PageInfo interface
  statements.push(
    createExportedInterface('PageInfo', [
      { name: 'hasNextPage', type: 'boolean', optional: false },
      { name: 'hasPreviousPage', type: 'boolean', optional: false },
      { name: 'startCursor', type: 'string | null', optional: true },
      { name: 'endCursor', type: 'string | null', optional: true },
    ]),
  );

  addSectionComment(statements, 'Relation Helper Types');
  return statements;
}

// ============================================================================
// Entity Relation Types Generator (AST-based)
// ============================================================================

function getRelatedTypeName(
  tableName: string,
  tableByName: Map<string, Table>,
): string {
  const relatedTable = tableByName.get(tableName);
  return relatedTable ? getTableNames(relatedTable).typeName : tableName;
}

function getRelatedOrderByName(
  tableName: string,
  tableByName: Map<string, Table>,
): string {
  const relatedTable = tableByName.get(tableName);
  if (relatedTable) {
    return getOrderByTypeName(relatedTable);
  }
  // For ManyToMany connection types, don't pluralize - just append OrderBy
  // These types already have a fixed suffix pattern like "UserUsersByFooManyToMany"
  if (tableName.endsWith('ManyToMany')) {
    return `${tableName}OrderBy`;
  }
  return `${pluralize(tableName)}OrderBy`;
}

function getRelatedFilterName(
  tableName: string,
  tableByName: Map<string, Table>,
): string {
  const relatedTable = tableByName.get(tableName);
  return relatedTable ? getFilterTypeName(relatedTable) : `${tableName}Filter`;
}

/** The related entity with its own relations, so a nested select infers past the first level. */
function getRelatedEntityTypeName(
  tableName: string,
  tableByName: Map<string, Table>,
): string {
  const relatedTable = tableByName.get(tableName);
  return relatedTable
    ? `${getTableNames(relatedTable).typeName}WithRelations`
    : tableName;
}

/**
 * Build properties for entity relations interface
 */
function buildEntityRelationProperties(
  table: Table,
  tableByName: Map<string, Table>,
): InterfaceProperty[] {
  const properties: InterfaceProperty[] = [];

  for (const relation of table.relations.belongsTo) {
    if (!relation.fieldName) continue;
    const relatedTypeName = getRelatedEntityTypeName(
      relation.referencesTable,
      tableByName,
    );
    properties.push({
      name: relation.fieldName,
      type: `${relatedTypeName} | null`,
      optional: true,
    });
  }

  for (const relation of table.relations.hasOne) {
    if (!relation.fieldName) continue;
    const relatedTypeName = getRelatedEntityTypeName(
      relation.referencedByTable,
      tableByName,
    );
    properties.push({
      name: relation.fieldName,
      type: `${relatedTypeName} | null`,
      optional: true,
    });
  }

  for (const relation of table.relations.hasMany) {
    if (!relation.fieldName) continue;
    const relatedTypeName = getRelatedEntityTypeName(
      relation.referencedByTable,
      tableByName,
    );
    properties.push({
      name: relation.fieldName,
      type: `ConnectionResult<${relatedTypeName}>`,
      optional: true,
    });
  }

  for (const relation of table.relations.manyToMany) {
    if (!relation.fieldName) continue;
    const relatedTypeName = getRelatedEntityTypeName(
      relation.rightTable,
      tableByName,
    );
    properties.push({
      name: relation.fieldName,
      type: `ConnectionResult<${relatedTypeName}>`,
      optional: true,
    });
  }

  return properties;
}

/**
 * Generate entity relation type statements
 */
function generateEntityRelationTypes(
  tables: Table[],
  tableByName: Map<string, Table>,
): t.Statement[] {
  const statements: t.Statement[] = [];

  for (const table of tables) {
    const { typeName } = getTableNames(table);
    statements.push(
      createExportedInterface(
        `${typeName}Relations`,
        buildEntityRelationProperties(table, tableByName),
      ),
    );
  }

  if (statements.length > 0) {
    addSectionComment(statements, 'Entity Relation Types');
  }
  return statements;
}

/**
 * Generate entity types with relations (intersection types)
 */
function generateEntityWithRelations(tables: Table[]): t.Statement[] {
  const statements: t.Statement[] = [];

  for (const table of tables) {
    const { typeName } = getTableNames(table);
    statements.push(
      createExportedTypeAlias(
        `${typeName}WithRelations`,
        `${typeName} & ${typeName}Relations`,
      ),
    );
  }

  if (statements.length > 0) {
    addSectionComment(statements, 'Entity Types With Relations');
  }
  return statements;
}

// ============================================================================
// Entity Select Types Generator (AST-based)
// ============================================================================

/**
 * Build the Select type as a TSTypeLiteral
 */
function buildSelectTypeLiteral(
  table: Table,
  tableByName: Map<string, Table>,
  typeRegistry?: TypeRegistry,
): t.TSTypeLiteral {
  const members: t.TSTypeElement[] = [];

  // Add scalar fields (and fields with arguments)
  for (const field of table.fields) {
    if (!isRelationField(field.name, table)) {
      const objectType = tableByName.has(
        typeof field.type === 'string' ? field.type : field.type.gqlType,
      )
        ? null
        : getEntityObjectFieldType(field, typeRegistry);
      if (field.args && field.args.length > 0) {
        // Field with arguments (e.g. requestUploadUrl on bucket types)
        const argMembers: t.TSTypeElement[] = field.args.map((arg) => {
          const tsType = typeRefToTs(arg.type);
          const argProp = t.tsPropertySignature(
            t.identifier(arg.name),
            t.tsTypeAnnotation(parseTypeString(tsType)),
          );
          argProp.optional = !arg.isRequired;
          return argProp;
        });

        const prop = t.tsPropertySignature(
          t.identifier(field.name),
          t.tsTypeAnnotation(
            t.tsTypeLiteral([
              (() => {
                const argsProp = t.tsPropertySignature(
                  t.identifier('args'),
                  t.tsTypeAnnotation(t.tsTypeLiteral(argMembers)),
                );
                argsProp.optional = false;
                return argsProp;
              })(),
              (() => {
                const selectProp = t.tsPropertySignature(
                  t.identifier('select'),
                  t.tsTypeAnnotation(
                    objectType
                      ? t.tsTypeReference(t.identifier(`${objectType}Select`))
                      : t.tsTypeReference(
                        t.identifier('Record'),
                        t.tsTypeParameterInstantiation([
                          t.tsStringKeyword(),
                          t.tsBooleanKeyword(),
                        ]),
                      ),
                  ),
                );
                // An object type cannot be selected without a sub-selection
                selectProp.optional = !objectType;
                return selectProp;
              })(),
            ]),
          ),
        );
        prop.optional = true;
        members.push(prop);
      } else if (objectType) {
        const selectProp = t.tsPropertySignature(
          t.identifier('select'),
          t.tsTypeAnnotation(
            t.tsTypeReference(t.identifier(`${objectType}Select`)),
          ),
        );
        selectProp.optional = false;
        const prop = t.tsPropertySignature(
          t.identifier(field.name),
          t.tsTypeAnnotation(t.tsTypeLiteral([selectProp])),
        );
        prop.optional = true;
        members.push(prop);
      } else {
        const prop = t.tsPropertySignature(
          t.identifier(field.name),
          t.tsTypeAnnotation(t.tsBooleanKeyword()),
        );
        prop.optional = true;
        members.push(prop);
      }
    }
  }

  // Add belongsTo relations
  for (const relation of table.relations.belongsTo) {
    if (relation.fieldName) {
      const relatedTypeName = getRelatedTypeName(
        relation.referencesTable,
        tableByName,
      );
      const prop = t.tsPropertySignature(
        t.identifier(relation.fieldName),
        t.tsTypeAnnotation(
          t.tsTypeLiteral([
            (() => {
              const selectProp = t.tsPropertySignature(
                t.identifier('select'),
                t.tsTypeAnnotation(
                  t.tsTypeReference(t.identifier(`${relatedTypeName}Select`)),
                ),
              );
              selectProp.optional = false;
              return selectProp;
            })(),
          ]),
        ),
      );
      prop.optional = true;
      members.push(prop);
    }
  }

  // Add hasMany relations
  for (const relation of table.relations.hasMany) {
    if (relation.fieldName) {
      const relatedTypeName = getRelatedTypeName(
        relation.referencedByTable,
        tableByName,
      );
      const filterName = getRelatedFilterName(
        relation.referencedByTable,
        tableByName,
      );
      const orderByName = getRelatedOrderByName(
        relation.referencedByTable,
        tableByName,
      );
      const prop = t.tsPropertySignature(
        t.identifier(relation.fieldName),
        t.tsTypeAnnotation(
          t.tsTypeLiteral([
            (() => {
              const p = t.tsPropertySignature(
                t.identifier('select'),
                t.tsTypeAnnotation(
                  t.tsTypeReference(t.identifier(`${relatedTypeName}Select`)),
                ),
              );
              p.optional = false;
              return p;
            })(),
            (() => {
              const p = t.tsPropertySignature(
                t.identifier('first'),
                t.tsTypeAnnotation(t.tsNumberKeyword()),
              );
              p.optional = true;
              return p;
            })(),
            (() => {
              const p = t.tsPropertySignature(
                t.identifier('where'),
                t.tsTypeAnnotation(t.tsTypeReference(t.identifier(filterName))),
              );
              p.optional = true;
              return p;
            })(),
            (() => {
              const p = t.tsPropertySignature(
                t.identifier('orderBy'),
                t.tsTypeAnnotation(
                  t.tsArrayType(t.tsTypeReference(t.identifier(orderByName))),
                ),
              );
              p.optional = true;
              return p;
            })(),
          ]),
        ),
      );
      prop.optional = true;
      members.push(prop);
    }
  }

  // Add manyToMany relations
  for (const relation of table.relations.manyToMany) {
    if (relation.fieldName) {
      const relatedTypeName = getRelatedTypeName(
        relation.rightTable,
        tableByName,
      );
      const filterName = getRelatedFilterName(relation.rightTable, tableByName);
      const orderByName = getRelatedOrderByName(
        relation.rightTable,
        tableByName,
      );
      const prop = t.tsPropertySignature(
        t.identifier(relation.fieldName),
        t.tsTypeAnnotation(
          t.tsTypeLiteral([
            (() => {
              const p = t.tsPropertySignature(
                t.identifier('select'),
                t.tsTypeAnnotation(
                  t.tsTypeReference(t.identifier(`${relatedTypeName}Select`)),
                ),
              );
              p.optional = false;
              return p;
            })(),
            (() => {
              const p = t.tsPropertySignature(
                t.identifier('first'),
                t.tsTypeAnnotation(t.tsNumberKeyword()),
              );
              p.optional = true;
              return p;
            })(),
            (() => {
              const p = t.tsPropertySignature(
                t.identifier('where'),
                t.tsTypeAnnotation(t.tsTypeReference(t.identifier(filterName))),
              );
              p.optional = true;
              return p;
            })(),
            (() => {
              const p = t.tsPropertySignature(
                t.identifier('orderBy'),
                t.tsTypeAnnotation(
                  t.tsArrayType(t.tsTypeReference(t.identifier(orderByName))),
                ),
              );
              p.optional = true;
              return p;
            })(),
          ]),
        ),
      );
      prop.optional = true;
      members.push(prop);
    }
  }

  // Add hasOne relations
  for (const relation of table.relations.hasOne) {
    if (relation.fieldName) {
      const relatedTypeName = getRelatedTypeName(
        relation.referencedByTable,
        tableByName,
      );
      const prop = t.tsPropertySignature(
        t.identifier(relation.fieldName),
        t.tsTypeAnnotation(
          t.tsTypeLiteral([
            (() => {
              const selectProp = t.tsPropertySignature(
                t.identifier('select'),
                t.tsTypeAnnotation(
                  t.tsTypeReference(t.identifier(`${relatedTypeName}Select`)),
                ),
              );
              selectProp.optional = false;
              return selectProp;
            })(),
          ]),
        ),
      );
      prop.optional = true;
      members.push(prop);
    }
  }

  return t.tsTypeLiteral(members);
}

/**
 * Generate entity Select type statements
 */
function generateEntitySelectTypes(
  tables: Table[],
  tableByName: Map<string, Table>,
  typeRegistry?: TypeRegistry,
): t.Statement[] {
  const statements: t.Statement[] = [];

  for (const table of tables) {
    const { typeName } = getTableNames(table);
    const typeAlias = t.tsTypeAliasDeclaration(
      t.identifier(`${typeName}Select`),
      null,
      buildSelectTypeLiteral(table, tableByName, typeRegistry),
    );
    statements.push(t.exportNamedDeclaration(typeAlias));
  }

  if (statements.length > 0) {
    addSectionComment(statements, 'Entity Select Types');
  }
  return statements;
}

// ============================================================================
// Table Filter Types Generator (AST-based)
// ============================================================================

/**
 * Map field type to filter type
 */
function getFilterTypeForField(fieldType: string, isArray = false): string {
  return scalarToFilterType(fieldType, isArray) ?? 'StringFilter';
}

/**
 * Build properties for a table filter interface.
 *
 * When typeRegistry is available, uses the schema's filter input type as
 * the sole source of truth — this captures plugin-injected filter fields
 * (e.g., bm25Body, tsvTsv, trgmName, vectorEmbedding, geom) that are not
 * present on the entity type itself. Same pattern as buildOrderByValues().
 */
function buildTableFilterProperties(
  table: Table,
  typeRegistry?: TypeRegistry,
): InterfaceProperty[] {
  const filterName = getFilterTypeName(table);

  // When the schema's filter type is available, use it as the source of truth
  if (typeRegistry) {
    const filterType = typeRegistry.get(filterName);
    if (filterType?.kind === 'INPUT_OBJECT' && filterType.inputFields) {
      const properties: InterfaceProperty[] = [];
      for (const field of filterType.inputFields) {
        const tsType = typeRefToTs(field.type);
        properties.push({
          name: field.name,
          type: tsType,
          optional: true,
          description: stripSmartComments(field.description, true),
        });
      }
      return properties;
    }
  }

  // Fallback: derive from table fields when schema filter type is not available
  const properties: InterfaceProperty[] = [];

  for (const field of table.fields) {
    const fieldType =
      typeof field.type === 'string' ? field.type : field.type.gqlType;
    const isArray =
      typeof field.type !== 'string' && field.type.isArray;
    if (isRelationField(field.name, table)) continue;

    const filterType = getFilterTypeForField(fieldType, isArray);
    properties.push({ name: field.name, type: filterType, optional: true });
  }

  // Add logical operators
  properties.push({ name: 'and', type: `${filterName}[]`, optional: true });
  properties.push({ name: 'or', type: `${filterName}[]`, optional: true });
  properties.push({ name: 'not', type: filterName, optional: true });

  return properties;
}

/**
 * Generate table filter type statements
 */
function generateTableFilterTypes(
  tables: Table[],
  typeRegistry?: TypeRegistry,
): t.Statement[] {
  const statements: t.Statement[] = [];

  for (const table of tables) {
    const filterName = getFilterTypeName(table);
    statements.push(
      createExportedInterface(
        filterName,
        buildTableFilterProperties(table, typeRegistry),
      ),
    );
  }

  if (statements.length > 0) {
    addSectionComment(statements, 'Table Filter Types');
  }
  return statements;
}

// ============================================================================
// OrderBy Types Generator (AST-based)
// ============================================================================

/**
 * Build OrderBy union type values.
 *
 * Also merges any extra values from the GraphQL schema's orderBy enum
 * (e.g., plugin-injected values like EMBEDDING_DISTANCE_ASC/DESC
 * from VectorSearchPlugin).
 */
function buildOrderByValues(
  table: Table,
  typeRegistry?: TypeRegistry,
): string[] {
  // When the schema's orderBy enum is available, use it as the source of truth
  // instead of naively generating values for every field.
  if (typeRegistry) {
    const orderByTypeName = getOrderByTypeName(table);
    const orderByType = typeRegistry.get(orderByTypeName);
    if (orderByType?.kind === 'ENUM' && orderByType.enumValues) {
      return [...orderByType.enumValues];
    }
  }

  // Fallback: derive from table fields when schema enum is not available
  const values: string[] = ['PRIMARY_KEY_ASC', 'PRIMARY_KEY_DESC', 'NATURAL'];

  for (const field of table.fields) {
    if (isRelationField(field.name, table)) continue;
    const upperSnake = field.name.replace(/([A-Z])/g, '_$1').toUpperCase();
    values.push(`${upperSnake}_ASC`);
    values.push(`${upperSnake}_DESC`);
  }

  return values;
}

/**
 * Generate OrderBy type statements
 */
function generateOrderByTypes(
  tables: Table[],
  typeRegistry?: TypeRegistry,
): t.Statement[] {
  const statements: t.Statement[] = [];

  for (const table of tables) {
    const enumName = getOrderByTypeName(table);
    const values = buildOrderByValues(table, typeRegistry);
    const unionType = createStringLiteralUnion(values);
    const typeAlias = t.tsTypeAliasDeclaration(
      t.identifier(enumName),
      null,
      unionType,
    );
    statements.push(t.exportNamedDeclaration(typeAlias));
  }

  if (statements.length > 0) {
    addSectionComment(statements, 'OrderBy Types');
  }
  return statements;
}

// ============================================================================
// CRUD Input Types Generator (AST-based)
// ============================================================================

/**
 * Build the nested data object fields for Create input
 */
function buildCreateDataFieldsFromTable(
  table: Table,
): Array<{ name: string; type: string; optional: boolean }> {
  const fields: Array<{ name: string; type: string; optional: boolean }> = [];

  for (const field of table.fields) {
    if (
      EXCLUDED_MUTATION_FIELDS.includes(
        field.name as (typeof EXCLUDED_MUTATION_FIELDS)[number],
      )
    )
      continue;
    if (isRelationField(field.name, table)) continue;

    const fieldType =
      typeof field.type === 'string' ? field.type : field.type.gqlType;
    const isArray =
      typeof field.type !== 'string' && field.type.isArray;
    const baseTsType = scalarToInputTs(fieldType);
    const tsType = isArray ? `${baseTsType}[]` : baseTsType;
    const isOptional = !field.name.endsWith('Id');

    fields.push({ name: field.name, type: tsType, optional: isOptional });
  }

  return fields;
}

/**
 * Build Create input fields from schema Input types when available.
 *
 * This follows the actual GraphQL input shape:
 * `CreateXInput { clientMutationId?, x: XInput! }`
 */
function buildCreateDataFieldsFromSchema(
  table: Table,
  typeRegistry: TypeRegistry,
): Array<{ name: string; type: string; optional: boolean }> | null {
  const createInputTypeName = getCreateInputTypeName(table);
  const createInputType = typeRegistry.get(createInputTypeName);
  if (
    !createInputType ||
    createInputType.kind !== 'INPUT_OBJECT' ||
    !createInputType.inputFields
  ) {
    return null;
  }

  const { singularName } = getTableNames(table);
  const entityArg =
    createInputType.inputFields.find((field) => field.name === singularName) ??
    createInputType.inputFields.find(
      (field) => field.name !== 'clientMutationId',
    );
  if (!entityArg) return null;

  const entityInputTypeName = getTypeBaseName(entityArg.type);
  if (!entityInputTypeName) return null;

  const entityInputType = typeRegistry.get(entityInputTypeName);
  if (
    !entityInputType ||
    entityInputType.kind !== 'INPUT_OBJECT' ||
    !entityInputType.inputFields
  ) {
    return null;
  }

  const fields: Array<{ name: string; type: string; optional: boolean }> = [];
  for (const field of entityInputType.inputFields) {
    if (
      EXCLUDED_MUTATION_FIELDS.includes(
        field.name as (typeof EXCLUDED_MUTATION_FIELDS)[number],
      )
    ) {
      continue;
    }

    fields.push({
      name: field.name,
      type: typeRefToTs(field.type),
      optional: !isRequired(field.type),
    });
  }

  return fields;
}

/**
 * Build Create input fields, preferring schema-derived Input object fields.
 */
function buildCreateDataFields(
  table: Table,
  typeRegistry: TypeRegistry,
): Array<{ name: string; type: string; optional: boolean }> {
  return (
    buildCreateDataFieldsFromSchema(table, typeRegistry) ??
    buildCreateDataFieldsFromTable(table)
  );
}

/**
 * Build Create input interface as AST
 */
function buildCreateInputInterface(
  table: Table,
  typeRegistry: TypeRegistry,
): t.ExportNamedDeclaration {
  const { typeName, singularName } = getTableNames(table);
  const fields = buildCreateDataFields(table, typeRegistry);

  // Build the nested object type for the entity data
  const nestedProps: t.TSPropertySignature[] = fields.map((field) => {
    const prop = t.tsPropertySignature(
      t.identifier(field.name),
      t.tsTypeAnnotation(parseTypeString(field.type)),
    );
    prop.optional = field.optional;
    return prop;
  });

  const nestedObjectType = t.tsTypeLiteral(nestedProps);

  // Build the main interface properties
  const mainProps: t.TSPropertySignature[] = [
    (() => {
      const prop = t.tsPropertySignature(
        t.identifier('clientMutationId'),
        t.tsTypeAnnotation(t.tsStringKeyword()),
      );
      prop.optional = true;
      return prop;
    })(),
    t.tsPropertySignature(
      t.identifier(singularName),
      t.tsTypeAnnotation(nestedObjectType),
    ),
  ];

  const body = t.tsInterfaceBody(mainProps);
  const interfaceDecl = t.tsInterfaceDeclaration(
    t.identifier(`Create${typeName}Input`),
    null,
    null,
    body,
  );
  return t.exportNamedDeclaration(interfaceDecl);
}

/**
 * Build Patch type properties.
 *
 * Prefers reading from the GraphQL schema's Patch input type when available
 * (via typeRegistry), which correctly excludes computed/virtual fields.
 * Falls back to deriving from table fields if the schema type is not found.
 */
function buildPatchProperties(
  table: Table,
  typeRegistry?: TypeRegistry,
): InterfaceProperty[] {
  // Try to read from the schema's Patch input type first
  if (typeRegistry) {
    const patchTypeName = getPatchTypeName(table);
    const patchType = typeRegistry.get(patchTypeName);
    if (
      patchType?.kind === 'INPUT_OBJECT' &&
      patchType.inputFields
    ) {
      const properties: InterfaceProperty[] = [];
      for (const field of patchType.inputFields) {
        if (
          EXCLUDED_MUTATION_FIELDS.includes(
            field.name as (typeof EXCLUDED_MUTATION_FIELDS)[number],
          )
        )
          continue;

        const tsType = typeRefToTs(field.type);
        properties.push({
          name: field.name,
          type: `${tsType} | null`,
          optional: true,
        });
      }
      return properties;
    }
  }

  // Fallback: derive from table fields
  const properties: InterfaceProperty[] = [];

  for (const field of table.fields) {
    if (
      EXCLUDED_MUTATION_FIELDS.includes(
        field.name as (typeof EXCLUDED_MUTATION_FIELDS)[number],
      )
    )
      continue;
    if (isRelationField(field.name, table)) continue;

    const fieldType =
      typeof field.type === 'string' ? field.type : field.type.gqlType;
    const isArray =
      typeof field.type !== 'string' && field.type.isArray;
    const baseTsType = scalarToInputTs(fieldType);
    const tsType = isArray ? `${baseTsType}[]` : baseTsType;

    properties.push({
      name: field.name,
      type: `${tsType} | null`,
      optional: true,
    });
  }

  return properties;
}

/**
 * Generate CRUD input type statements for a table
 */
function generateCrudInputTypes(
  table: Table,
  typeRegistry: TypeRegistry,
): t.Statement[] {
  const statements: t.Statement[] = [];
  const { typeName } = getTableNames(table);
  const patchName = `${typeName}Patch`;

  const pkFields = getPrimaryKeyInfo(table);
  const pkField = pkFields[0];
  const pkFieldName = pkField?.name ?? 'id';
  const pkFieldTsType = pkField?.tsType ?? 'string';

  if (hasCreateMutation(table)) {
    statements.push(buildCreateInputInterface(table, typeRegistry));
  }

  // Patch interface
  statements.push(
    createExportedInterface(patchName, buildPatchProperties(table, typeRegistry)),
  );

  // Update input - v5 uses entity-specific patch field names (e.g., "userPatch")
  const patchFieldName =
    table.query?.patchFieldName ?? lcFirst(typeName) + 'Patch';
  statements.push(
    createExportedInterface(`Update${typeName}Input`, [
      { name: 'clientMutationId', type: 'string', optional: true },
      { name: pkFieldName, type: pkFieldTsType, optional: false },
      { name: patchFieldName, type: patchName, optional: false },
    ]),
  );

  // Delete input
  statements.push(
    createExportedInterface(`Delete${typeName}Input`, [
      { name: 'clientMutationId', type: 'string', optional: true },
      { name: pkFieldName, type: pkFieldTsType, optional: false },
    ]),
  );

  return statements;
}

/**
 * Generate all CRUD input type statements
 */
function generateAllCrudInputTypes(
  tables: Table[],
  typeRegistry: TypeRegistry,
): t.Statement[] {
  const statements: t.Statement[] = [];

  for (const table of tables) {
    statements.push(...generateCrudInputTypes(table, typeRegistry));
  }

  if (statements.length > 0) {
    addSectionComment(statements, 'CRUD Input Types');
  }
  return statements;
}

// ============================================================================
// Custom Input Types Generator (AST-based)
// ============================================================================

/**
 * Collect all input type names used by operations and table field arguments.
 *
 * Scans both custom operation args and computed-field args (e.g.
 * `requestBulkUploadUrls(files: [FooBulkUploadFileInput!]!)` on bucket
 * tables) so that referenced Input types are registered for generation.
 */
export function collectInputTypeNames(
  operations: Array<{ args: Argument[] }>,
  tables?: Table[],
): Set<string> {
  const inputTypes = new Set<string>();

  function collectFromTypeRef(typeRef: Argument['type']) {
    const baseName = getTypeBaseName(typeRef);
    if (baseName && (baseName.endsWith('Input') || baseName.endsWith('Filter'))) {
      inputTypes.add(baseName);
    }
  }

  for (const op of operations) {
    for (const arg of op.args) {
      collectFromTypeRef(arg.type);
    }
  }

  if (tables) {
    for (const table of tables) {
      for (const field of table.fields) {
        if (!field.args) continue;
        for (const arg of field.args) {
          collectFromTypeRef(arg.type);
        }
      }
    }
  }

  return inputTypes;
}

/**
 * Collect input type names referenced by CRUD entity input fields.
 *
 * When a table's Create/Patch input contains fields that reference non-scalar
 * input types (e.g. `requiredConfigs: [FunctionRequirementInput]`), those
 * types must be generated. The CRUD generator inlines the field types as
 * strings but doesn't track which input types they reference.
 */
export function collectCrudNestedInputTypes(
  tables: Table[],
  typeRegistry: TypeRegistry,
): Set<string> {
  const nestedTypes = new Set<string>();

  for (const table of tables) {
    // Check Create entity input
    const createInputTypeName = getCreateInputTypeName(table);
    collectNestedInputTypesFromInput(createInputTypeName, typeRegistry, nestedTypes);

    // Check Patch entity input
    const patchTypeName = getPatchTypeName(table);
    collectNestedInputTypesFromInput(patchTypeName, typeRegistry, nestedTypes);
  }

  return nestedTypes;
}

function collectNestedInputTypesFromInput(
  inputTypeName: string,
  typeRegistry: TypeRegistry,
  collected: Set<string>,
): void {
  const inputType = typeRegistry.get(inputTypeName);
  if (!inputType || inputType.kind !== 'INPUT_OBJECT' || !inputType.inputFields) return;

  for (const field of inputType.inputFields) {
    const baseName = getTypeBaseName(field.type);
    if (!baseName) continue;
    if (SCALAR_NAMES.has(baseName)) continue;
    if (collected.has(baseName)) continue;

    const refType = typeRegistry.get(baseName);
    if (refType?.kind === 'INPUT_OBJECT') {
      collected.add(baseName);
      collectNestedInputTypesFromInput(baseName, typeRegistry, collected);
    }
  }
}

/**
 * Build a set of exact table CRUD input type names to skip
 * These are generated by generateAllCrudInputTypes, so we don't need to regenerate them
 */
function buildTableCrudTypeNames(tables: Table[]): Set<string> {
  const crudTypes = new Set<string>();
  for (const table of tables) {
    const { typeName } = getTableNames(table);
    if (hasCreateMutation(table)) crudTypes.add(`Create${typeName}Input`);
    crudTypes.add(`Update${typeName}Input`);
    crudTypes.add(`Delete${typeName}Input`);
    crudTypes.add(`${typeName}Filter`);
    crudTypes.add(`${typeName}Patch`);
  }
  return crudTypes;
}

/**
 * Generate custom input type statements from TypeRegistry
 */
function generateCustomInputTypes(
  typeRegistry: TypeRegistry,
  usedInputTypes: Set<string>,
  tableCrudTypes?: Set<string>,
  comments: boolean = true,
  alreadyGeneratedTypes?: Set<string>,
): t.Statement[] {
  const statements: t.Statement[] = [];
  const generatedTypes = new Set<string>(alreadyGeneratedTypes ?? []);
  const typesToGenerate = new Set(Array.from(usedInputTypes));

  // Filter out types we've already generated (exact matches for table CRUD types only)
  if (tableCrudTypes) {
    for (const typeName of Array.from(typesToGenerate)) {
      if (tableCrudTypes.has(typeName)) {
        typesToGenerate.delete(typeName);
      }
    }
  }

  // Process all types - no artificial limit
  while (typesToGenerate.size > 0) {
    const typeNameResult = typesToGenerate.values().next();
    if (typeNameResult.done) break;
    const typeName: string = typeNameResult.value;
    typesToGenerate.delete(typeName);

    if (generatedTypes.has(typeName)) continue;
    generatedTypes.add(typeName);

    const typeInfo = typeRegistry.get(typeName);
    if (!typeInfo) {
      // Add comment for missing type
      const commentStmt = t.emptyStatement();
      addLineComment(commentStmt, ` Type '${typeName}' not found in schema`);
      statements.push(commentStmt);
      statements.push(
        createExportedTypeAlias(typeName, 'Record<string, unknown>'),
      );
      continue;
    }

    if (typeInfo.kind === 'INPUT_OBJECT' && typeInfo.inputFields) {
      const properties: InterfaceProperty[] = [];

      for (const field of typeInfo.inputFields) {
        const optional = !isRequired(field.type);
        const tsType = typeRefToTs(field.type);
        properties.push({
          name: field.name,
          type: tsType,
          optional,
          description: stripSmartComments(field.description, comments),
        });

        // Follow nested types (Input objects, Enums, etc.) that exist in the registry
        const baseType = getTypeBaseName(field.type);
        if (
          baseType &&
          !SCALAR_NAMES.has(baseType) &&
          !generatedTypes.has(baseType) &&
          typeRegistry.has(baseType)
        ) {
          typesToGenerate.add(baseType);
        }
      }

      statements.push(
        createExportedInterface(
          typeName,
          properties,
          stripSmartComments(typeInfo.description, comments),
        ),
      );
    } else if (typeInfo.kind === 'ENUM' && typeInfo.enumValues) {
      const unionType = createStringLiteralUnion(typeInfo.enumValues);
      const typeAlias = t.tsTypeAliasDeclaration(
        t.identifier(typeName),
        null,
        unionType,
      );
      const enumExportDecl = t.exportNamedDeclaration(typeAlias);
      const enumDescription = stripSmartComments(typeInfo.description, comments);
      if (enumDescription) {
        addJSDocComment(enumExportDecl, enumDescription.split('\n'));
      }
      statements.push(enumExportDecl);
    } else {
      // Add comment for unsupported type kind
      const commentStmt = t.emptyStatement();
      addLineComment(commentStmt, ` Type '${typeName}' is ${typeInfo.kind}`);
      statements.push(commentStmt);
      statements.push(createExportedTypeAlias(typeName, 'unknown'));
    }
  }

  if (statements.length > 0) {
    addSectionComment(statements, 'Custom Input Types (from schema)');
  }
  return statements;
}

// ============================================================================
// Payload/Return Types Generator (AST-based)
// ============================================================================

/**
 * Collect all payload type names from operation return types
 */
export function collectPayloadTypeNames(
  operations: Array<{ returnType: Argument['type'] }>,
): Set<string> {
  const payloadTypes = new Set<string>();

  for (const op of operations) {
    const baseName = getTypeBaseName(op.returnType);
    if (baseName) {
      payloadTypes.add(baseName);
    }
  }

  return payloadTypes;
}

/**
 * Generate payload/return type statements
 */
function generatePayloadTypes(
  typeRegistry: TypeRegistry,
  usedPayloadTypes: Set<string>,
  alreadyGeneratedTypes: Set<string>,
  comments: boolean = true,
): t.Statement[] {
  const statements: t.Statement[] = [];
  const generatedTypes = new Set<string>(alreadyGeneratedTypes);
  const typesToGenerate = new Set(Array.from(usedPayloadTypes));

  const skipTypes = new Set<string>([
    'String',
    'Int',
    'Float',
    'Boolean',
    'ID',
    'UUID',
    'Datetime',
    'Date',
    'Time',
    'JSON',
    'BigInt',
    'BigFloat',
    'Cursor',
    'Query',
    'Mutation',
  ]);

  // Process all types - no artificial limit
  while (typesToGenerate.size > 0) {
    const typeNameResult = typesToGenerate.values().next();
    if (typeNameResult.done) break;
    const typeName: string = typeNameResult.value;
    typesToGenerate.delete(typeName);

    if (generatedTypes.has(typeName) || skipTypes.has(typeName)) continue;

    const typeInfo = typeRegistry.get(typeName);
    if (!typeInfo) continue;

    if (typeInfo.kind !== 'OBJECT' || !typeInfo.fields) continue;

    generatedTypes.add(typeName);

    // Build interface properties
    const interfaceProps: InterfaceProperty[] = [];
    for (const field of typeInfo.fields) {
      const baseType = getTypeBaseName(field.type);
      if (baseType === 'Query' || baseType === 'Mutation') continue;

      const tsType = typeRefToTs(field.type);
      const isNullable = !isRequired(field.type);
      interfaceProps.push({
        name: field.name,
        type: isNullable ? `${tsType} | null` : tsType,
        optional: isNullable,
        description: stripSmartComments(field.description, comments),
      });

      // Follow nested OBJECT types
      if (
        baseType &&
        !generatedTypes.has(baseType) &&
        !skipTypes.has(baseType)
      ) {
        const nestedType = typeRegistry.get(baseType);
        if (nestedType?.kind === 'OBJECT') {
          typesToGenerate.add(baseType);
        }
      }
    }

    statements.push(
      createExportedInterface(
        typeName,
        interfaceProps,
        stripSmartComments(typeInfo.description, comments),
      ),
    );

    // Build Select type
    const selectMembers: t.TSTypeElement[] = [];
    for (const field of typeInfo.fields) {
      const baseType = getTypeBaseName(field.type);
      if (baseType === 'Query' || baseType === 'Mutation') continue;

      const nestedType = baseType ? typeRegistry.get(baseType) : null;
      let propType: t.TSType;
      if (nestedType?.kind === 'OBJECT') {
        propType = t.tsTypeLiteral([
          (() => {
            const p = t.tsPropertySignature(
              t.identifier('select'),
              t.tsTypeAnnotation(
                t.tsTypeReference(t.identifier(`${baseType}Select`)),
              ),
            );
            p.optional = false;
            return p;
          })(),
        ]);
      } else {
        propType = t.tsBooleanKeyword();
      }

      const prop = t.tsPropertySignature(
        t.identifier(field.name),
        t.tsTypeAnnotation(propType),
      );
      prop.optional = true;
      selectMembers.push(prop);
    }

    const selectTypeAlias = t.tsTypeAliasDeclaration(
      t.identifier(`${typeName}Select`),
      null,
      t.tsTypeLiteral(selectMembers),
    );
    statements.push(t.exportNamedDeclaration(selectTypeAlias));
  }

  if (statements.length > 0) {
    addSectionComment(
      statements,
      'Payload/Return Types (for custom operations)',
    );
  }
  return statements;
}

// ============================================================================
// Connection Fields Map Generator
// ============================================================================

/**
 * Generate a runtime map of entity type → { fieldName: relatedTypeName }
 * for every relation. hasMany and manyToMany relations map to the related
 * type name, which buildSelections() wraps in `nodes { ... }`; belongsTo and
 * hasOne relations map to `{ one: relatedTypeName }` so selections nested under
 * a single row still know their entity type.
 */
function generateConnectionFieldsMap(
  tables: Table[],
  tableByName: Map<string, Table>,
): t.Statement[] {
  const properties: t.ObjectProperty[] = [];

  for (const table of tables) {
    const { typeName } = getTableNames(table);
    const fieldEntries: t.ObjectProperty[] = [];

    for (const relation of table.relations.hasMany) {
      if (!relation.fieldName) continue;
      const relatedTypeName = getRelatedTypeName(
        relation.referencedByTable,
        tableByName,
      );
      fieldEntries.push(
        t.objectProperty(
          t.stringLiteral(relation.fieldName),
          t.stringLiteral(relatedTypeName),
        ),
      );
    }

    for (const relation of table.relations.manyToMany) {
      if (!relation.fieldName) continue;
      const relatedTypeName = getRelatedTypeName(
        relation.rightTable,
        tableByName,
      );
      fieldEntries.push(
        t.objectProperty(
          t.stringLiteral(relation.fieldName),
          t.stringLiteral(relatedTypeName),
        ),
      );
    }

    const singleRelations: [string | null, string][] = [
      ...table.relations.belongsTo.map(
        (r): [string | null, string] => [r.fieldName, r.referencesTable],
      ),
      ...table.relations.hasOne.map(
        (r): [string | null, string] => [r.fieldName, r.referencedByTable],
      ),
    ];
    for (const [fieldName, relatedTable] of singleRelations) {
      if (!fieldName) continue;
      fieldEntries.push(
        t.objectProperty(
          t.stringLiteral(fieldName),
          t.objectExpression([
            t.objectProperty(
              t.identifier('one'),
              t.stringLiteral(getRelatedTypeName(relatedTable, tableByName)),
            ),
          ]),
        ),
      );
    }

    if (fieldEntries.length > 0) {
      properties.push(
        t.objectProperty(
          t.stringLiteral(typeName),
          t.objectExpression(fieldEntries),
        ),
      );
    }
  }

  const decl = t.variableDeclaration('const', [
    t.variableDeclarator(
      t.identifier('connectionFieldsMap'),
      t.tsAsExpression(
        t.objectExpression(properties),
        t.tsTypeReference(
          t.identifier('Record'),
          t.tsTypeParameterInstantiation([
            t.tsStringKeyword(),
            t.tsTypeReference(
              t.identifier('Record'),
              t.tsTypeParameterInstantiation([
                t.tsStringKeyword(),
                t.tsUnionType([
                  t.tsStringKeyword(),
                  t.tsTypeLiteral([
                    t.tsPropertySignature(
                      t.identifier('one'),
                      t.tsTypeAnnotation(t.tsStringKeyword()),
                    ),
                  ]),
                ]),
              ]),
            ),
          ]),
        ),
      ),
    ),
  ]);

  const statements: t.Statement[] = [t.exportNamedDeclaration(decl)];
  addSectionComment(statements, 'Connection Fields Map');
  return statements;
}

// ============================================================================
// Plugin-Injected Type Collector
// ============================================================================

/**
 * Collect extra input type names referenced by plugin-injected filter fields.
 *
 * When the schema's filter type is used as source of truth, plugin-injected
 * fields reference custom filter types (e.g., Bm25BodyFilter, TsvectorFilter,
 * GeometryFilter) that also need to be generated. This function discovers
 * those types by comparing the schema's filter type fields against the
 * standard scalar filter types.
 */
function collectFilterExtraInputTypes(
  tables: Table[],
  typeRegistry: TypeRegistry,
): Set<string> {
  const extraTypes = new Set<string>();

  for (const table of tables) {
    const filterTypeName = getFilterTypeName(table);
    const filterType = typeRegistry.get(filterTypeName);
    if (
      !filterType ||
      filterType.kind !== 'INPUT_OBJECT' ||
      !filterType.inputFields
    ) {
      continue;
    }

    for (const field of filterType.inputFields) {
      // Skip logical operators (and/or/not reference the table's own filter type)
      if (['and', 'or', 'not'].includes(field.name)) continue;

      // Collect any filter type that isn't already generated as a base scalar filter
      // This catches both plugin-injected fields (bm25Body, tsvTsv) AND regular columns
      // whose custom scalar types have their own filter types (e.g., ConstructiveInternalTypeEmailFilter)
      const baseName = getTypeBaseName(field.type);
      if (baseName && !SCALAR_NAMES.has(baseName) && !BASE_FILTER_TYPE_NAMES.has(baseName)) {
        extraTypes.add(baseName);
      }
    }
  }

  return extraTypes;
}

// ============================================================================
// Main Generator (AST-based)
// ============================================================================

/**
 * Generate comprehensive input-types.ts file using Babel AST
 */
export function generateInputTypesFile(
  typeRegistry: TypeRegistry,
  usedInputTypes: Set<string>,
  tables?: Table[],
  usedPayloadTypes?: Set<string>,
  comments: boolean = true,
): GeneratedInputTypesFile {
  const statements: t.Statement[] = [];
  const tablesList = tables ?? [];
  const hasTables = tablesList.length > 0;
  const tableByName = new Map(tablesList.map((table) => [table.name, table]));
  const enumTypes = hasTables
    ? collectEnumTypesFromTables(tablesList, typeRegistry)
    : new Set<string>();
  const customScalarTypes = collectCustomScalarTypes(
    typeRegistry,
    tablesList,
    enumTypes,
  );
  // Object types returned by entity fields get an interface + Select type
  // alongside the payload types (section 8)
  const mergedUsedPayloadTypes = new Set([
    ...(usedPayloadTypes ?? []),
    ...collectEntityObjectFieldTypes(tablesList, typeRegistry),
  ]);

  // 1. Scalar filter types
  statements.push(...generateScalarFilterTypes());

  // 2. Enum types used by table fields
  statements.push(...generateEnumTypes(typeRegistry, enumTypes, comments));

  // 2b. Unknown/custom scalar aliases for schema-specific scalars
  statements.push(...generateCustomScalarTypes(customScalarTypes));

  // 3. Entity and relation types (if tables provided)
  if (hasTables) {
    statements.push(...generateEntityTypes(tablesList));
    statements.push(...generateRelationHelperTypes());
    statements.push(...generateEntityRelationTypes(tablesList, tableByName));
    statements.push(...generateEntityWithRelations(tablesList));
    statements.push(...generateEntitySelectTypes(tablesList, tableByName, typeRegistry));

    // 4. Table filter types
    // Pass typeRegistry to use schema's filter type as source of truth,
    // capturing plugin-injected filter fields (e.g., bm25, tsvector, trgm, vector, geom)
    statements.push(...generateTableFilterTypes(tablesList, typeRegistry));

    // 5. OrderBy types
    // Pass typeRegistry to merge plugin-injected orderBy values
    // (e.g., EMBEDDING_DISTANCE_ASC/DESC from VectorSearchPlugin)
    statements.push(...generateOrderByTypes(tablesList, typeRegistry));

    // 6. CRUD input types
    statements.push(...generateAllCrudInputTypes(tablesList, typeRegistry));
  }

  // 6b. Connection fields map (runtime metadata for buildSelections)
  // Always emit this export so generated model/custom-op imports stay valid.
  statements.push(...generateConnectionFieldsMap(tablesList, tableByName));

  // 7. Custom input types from TypeRegistry
  // Also include any extra types referenced by plugin-injected filter fields
  // and by table field arguments (e.g. bucket computed-field args)
  const mergedUsedInputTypes = new Set(usedInputTypes);
  if (hasTables) {
    const filterExtraTypes = collectFilterExtraInputTypes(
      tablesList,
      typeRegistry,
    );
    for (const typeName of filterExtraTypes) {
      mergedUsedInputTypes.add(typeName);
    }
    const fieldArgTypes = collectInputTypeNames([], tablesList);
    for (const typeName of fieldArgTypes) {
      mergedUsedInputTypes.add(typeName);
    }
    // Collect input types nested inside CRUD entity inputs (e.g. FunctionRequirementInput
    // referenced by Create/Patch fields) that the CRUD generator inlines as type strings
    const crudNestedTypes = collectCrudNestedInputTypes(tablesList, typeRegistry);
    for (const typeName of crudNestedTypes) {
      mergedUsedInputTypes.add(typeName);
    }
  }
  const tableCrudTypes = tables ? buildTableCrudTypeNames(tables) : undefined;
  // Pass customScalarTypes + enumTypes as already-generated to avoid duplicate declarations
  const alreadyGenerated = new Set<string>([
    ...customScalarTypes,
    ...enumTypes,
  ]);
  statements.push(
    ...generateCustomInputTypes(typeRegistry, mergedUsedInputTypes, tableCrudTypes, comments, alreadyGenerated),
  );

  // 8. Payload/return types for custom operations
  if (mergedUsedPayloadTypes.size > 0) {
    const alreadyGeneratedTypes = new Set<string>();
    if (tables) {
      for (const table of tables) {
        const { typeName } = getTableNames(table);
        alreadyGeneratedTypes.add(typeName);
      }
    }
    statements.push(
      ...generatePayloadTypes(
        typeRegistry,
        mergedUsedPayloadTypes,
        alreadyGeneratedTypes,
        comments,
      ),
    );
  }

  // Generate code with file header
  const header = getGeneratedFileHeader('GraphQL types for ORM client');
  const code = generateCode(statements);

  return {
    fileName: 'input-types.ts',
    content: header + '\n' + code,
  };
}

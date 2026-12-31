/**
 * Query generators for SELECT, FindOne, and Count operations
 * Uses AST-based approach for all query generation
 */
import * as t from 'gql-ast';
import type { ArgumentNode, FieldNode, TypeNode, VariableDefinitionNode } from 'graphql';
import { Kind, OperationTypeNode, print } from 'graphql';
import { fuzzyFindByName } from 'inflekt';

import { TypedDocumentString } from '../client/typed-document';
import {
  getCustomAstForCleanField,
  requiresSubfieldSelection,
} from '../custom-ast';
import { QueryBuilder } from '../query-builder';
import type {
  MetaConstraint,
  MetaFieldType,
  MetaObject,
  MutationDefinition,
  QueryDefinition,
  QueryIntrospectionSchema,
  QuerySelectionOptions,
} from '../types';
import type { QueryOptions } from '../types/query';
import type { Table, TypeRef } from '../types/schema';
import type { FieldSelection } from '../types/selection';
import { convertToSelectionOptions, isRelationalField } from './field-selector';
import {
  normalizeInflectionValue,
  toCamelCasePlural,
  toCreateInputTypeName,
  toCreateMutationName,
  toDeleteInputTypeName,
  toDeleteMutationName,
  toFilterTypeName,
  toFindOneQueryName,
  toOrderByEnumValue,
  toOrderByTypeName,
  toPatchFieldName,
  toTableFieldName,
  toUpdateInputTypeName,
  toUpdateMutationName,
} from './naming-helpers';


/**
 * Convert Table to MetaObject format for QueryBuilder
 */
export function cleanTableToMetaObject(tables: Table[]): MetaObject {
  return {
    tables: tables.map((table) => ({
      name: table.name,
      fields: table.fields.map((field) => ({
        name: field.name,
        type: {
          gqlType: field.type.gqlType,
          isArray: field.type.isArray,
          modifier: field.type.modifier,
          pgAlias: field.type.pgAlias,
          pgType: field.type.pgType,
          subtype: field.type.subtype,
          typmod: field.type.typmod,
        },
      })),
      primaryConstraints: [] as MetaConstraint[], // Would need to be derived from schema
      uniqueConstraints: [] as MetaConstraint[], // Would need to be derived from schema
      foreignConstraints: table.relations.belongsTo.map((rel) => ({
        refTable: rel.referencesTable,
        fromKey: {
          name: rel.fieldName || '',
          type: {
            gqlType: 'UUID', // Default, should be derived from actual field
            isArray: false,
            modifier: null,
            pgAlias: null,
            pgType: null,
            subtype: null,
            typmod: null,
          } as MetaFieldType,
          alias: rel.fieldName || '',
        },
        toKey: {
          name: 'id',
          type: {
            gqlType: 'UUID',
            isArray: false,
            modifier: null,
            pgAlias: null,
            pgType: null,
            subtype: null,
            typmod: null,
          } as MetaFieldType,
        },
      })),
    })),
  };
}

/**
 * Generate basic IntrospectionSchema from Table array
 * This creates a minimal schema for AST generation
 */
export function generateIntrospectionSchema(
  tables: Table[],
): QueryIntrospectionSchema {
  const schema: QueryIntrospectionSchema = {};

  for (const table of tables) {
    const modelName = table.name;
    const pluralName = toCamelCasePlural(modelName, table);

    // Basic field selection for the model
    const selection = table.fields.map((field) => field.name);

    // Add getMany query
    schema[pluralName] = {
      qtype: 'getMany',
      model: modelName,
      selection,
      properties: convertFieldsToProperties(table.fields),
    } as QueryDefinition;

    // Add getOne query (by ID)
    const singularName = toFindOneQueryName(modelName, table);
    schema[singularName] = {
      qtype: 'getOne',
      model: modelName,
      selection,
      properties: convertFieldsToProperties(table.fields),
    } as QueryDefinition;

    // Derive entity-specific names from introspection data
    const tableFieldName = toTableFieldName(modelName, table);
    const patchFieldName = toPatchFieldName(modelName, table);
    const createMutationName = toCreateMutationName(modelName, table);
    const updateMutationName = toUpdateMutationName(modelName, table);
    const deleteMutationName = toDeleteMutationName(modelName, table);
    const createInputType = toCreateInputTypeName(modelName, table);
    const patchType =
      normalizeInflectionValue(table.inflection?.patchType) ??
      `${modelName}Patch`;

    // Add create mutation
    if (table.query?.create !== null) schema[createMutationName] = {
      qtype: 'mutation',
      mutationType: 'create',
      model: modelName,
      selection,
      properties: {
        input: {
          name: 'input',
          type: createInputType,
          isNotNull: true,
          isArray: false,
          isArrayNotNull: false,
          properties: {
            [tableFieldName]: {
              name: tableFieldName,
              type: `${modelName}Input`,
              isNotNull: true,
              isArray: false,
              isArrayNotNull: false,
              properties: convertFieldsToNestedProperties(table.fields),
            },
          },
        },
      },
    } as MutationDefinition;

    // Add update mutation
    schema[updateMutationName] = {
      qtype: 'mutation',
      mutationType: 'patch',
      model: modelName,
      selection,
      properties: {
        input: {
          name: 'input',
          type: toUpdateInputTypeName(modelName, table),
          isNotNull: true,
          isArray: false,
          isArrayNotNull: false,
          properties: {
            [patchFieldName]: {
              name: patchFieldName,
              type: patchType,
              isNotNull: true,
              isArray: false,
              isArrayNotNull: false,
              properties: convertFieldsToNestedProperties(table.fields),
            },
          },
        },
      },
    } as MutationDefinition;

    // Add delete mutation
    schema[deleteMutationName] = {
      qtype: 'mutation',
      mutationType: 'delete',
      model: modelName,
      selection,
      properties: {
        input: {
          name: 'input',
          type: toDeleteInputTypeName(modelName, table),
          isNotNull: true,
          isArray: false,
          isArrayNotNull: false,
          properties: primaryKeyProperties(table),
        },
      },
    } as MutationDefinition;
  }

  return schema;
}

function primaryKeyProperties(table: Table) {
  const keys = table.constraints?.primaryKey?.[0]?.fields ?? [];
  const fields = keys.length > 0 ? keys : [{ name: 'id', type: { gqlType: 'UUID', isArray: false } }];
  return Object.fromEntries(
    fields.map((field) => [
      field.name,
      { name: field.name, type: field.type.gqlType, isNotNull: true, isArray: field.type.isArray, isArrayNotNull: false },
    ]),
  );
}

/**
 * Convert Table fields to QueryBuilder properties
 */
function convertFieldsToProperties(fields: Table['fields']) {
  const properties: Record<string, unknown> = {};

  fields.forEach((field) => {
    properties[field.name] = {
      name: field.name,
      type: field.type.gqlType,
      isNotNull: !field.type.gqlType.endsWith('!'),
      isArray: field.type.isArray,
      isArrayNotNull: false,
    };
  });

  return properties;
}

/**
 * Convert fields to nested properties for mutations
 */
function convertFieldsToNestedProperties(fields: Table['fields']) {
  const properties: Record<string, unknown> = {};

  fields.forEach((field) => {
    properties[field.name] = {
      name: field.name,
      type: field.type.gqlType,
      isNotNull: false, // Mutations typically allow optional fields
      isArray: field.type.isArray,
      isArrayNotNull: false,
    };
  });

  return properties;
}

/**
 * Create AST-based query builder for a table
 */
export function createASTQueryBuilder(tables: Table[]): QueryBuilder {
  const metaObject = cleanTableToMetaObject(tables);
  const introspectionSchema = generateIntrospectionSchema(tables);

  return new QueryBuilder({
    meta: metaObject,
    introspection: introspectionSchema,
  });
}

/**
 * Build a SELECT query for a table with optional filtering, sorting, and pagination
 * Uses direct AST generation without intermediate conversions
 */
export function buildSelect(
  table: Table,
  allTables: readonly Table[],
  options: QueryOptions = {},
): TypedDocumentString<Record<string, unknown>, QueryOptions> {
  const tableList = Array.from(allTables);
  const selection = convertFieldSelectionToSelectionOptions(
    table,
    tableList,
    options.fieldSelection,
  );

  // Generate query directly using AST
  const queryString = generateSelectQueryAST(
    table,
    tableList,
    selection,
    options,
    options.relationFieldMap,
  );

  return new TypedDocumentString(queryString, {}) as TypedDocumentString<
    Record<string, unknown>,
    QueryOptions
  >;
}

/**
 * Build a single row query by primary key or unique field
 */
export function buildFindOne(
  table: Table,
  _pkField: string = 'id',
): TypedDocumentString<Record<string, unknown>, Record<string, unknown>> {
  const queryString = generateFindOneQueryAST(table);

  return new TypedDocumentString(queryString, {}) as TypedDocumentString<
    Record<string, unknown>,
    Record<string, unknown>
  >;
}

/**
 * Build a count query for a table
 */
export function buildCount(
  table: Table,
): TypedDocumentString<
  { [key: string]: { totalCount: number } },
  { condition?: Record<string, unknown>; filter?: Record<string, unknown> }
> {
  const queryString = generateCountQueryAST(table);

  return new TypedDocumentString(queryString, {}) as TypedDocumentString<
    { [key: string]: { totalCount: number } },
    { condition?: Record<string, unknown>; filter?: Record<string, unknown> }
  >;
}

function convertFieldSelectionToSelectionOptions(
  table: Table,
  allTables: Table[],
  options?: FieldSelection,
): QuerySelectionOptions | null {
  return convertToSelectionOptions(table, allTables, options);
}

/**
 * Generate SELECT query AST directly from Table
 */
function generateSelectQueryAST(
  table: Table,
  allTables: Table[],
  selection: QuerySelectionOptions | null,
  options: QueryOptions,
  relationFieldMap?: Record<string, string | null>,
): string {
  const pluralName = toCamelCasePlural(table.name, table);

  // Generate field selections, collecting any variable definitions from field args
  const fieldArgVarDefs: VariableDefinitionNode[] = [];
  const fieldSelections = generateFieldSelectionsFromOptions(
    table,
    allTables,
    selection,
    relationFieldMap,
    fieldArgVarDefs,
  );

  // Build the query AST
  const variableDefinitions: VariableDefinitionNode[] = [];
  const queryArgs: ArgumentNode[] = [];

  // Add pagination variables if needed
  const limitValue = options.limit ?? options.first;
  if (limitValue !== undefined) {
    if (options.inlineFirst) {
      queryArgs.push(
        t.argument({
          name: 'first',
          value: t.intValue({ value: String(limitValue) }),
        }),
      );
    } else {
      const intType = t.namedType({ type: 'Int' });
      variableDefinitions.push(
        t.variableDefinition({
          variable: t.variable({ name: 'first' }),
          type: options.requiredFirst ? t.nonNullType({ type: intType }) : intType,
        }),
      );
      queryArgs.push(
        t.argument({
          name: 'first',
          value: t.variable({ name: 'first' }),
        }),
      );
    }
  }

  if (options.offset !== undefined) {
    variableDefinitions.push(
      t.variableDefinition({
        variable: t.variable({ name: 'offset' }),
        type: t.namedType({ type: 'Int' }),
      }),
    );
    queryArgs.push(
      t.argument({
        name: 'offset',
        value: t.variable({ name: 'offset' }),
      }),
    );
  }

  // Add cursor-based pagination variables if needed (for infinite scroll)
  if (options.after !== undefined) {
    variableDefinitions.push(
      t.variableDefinition({
        variable: t.variable({ name: 'after' }),
        type: t.namedType({ type: 'Cursor' }),
      }),
    );
    queryArgs.push(
      t.argument({
        name: 'after',
        value: t.variable({ name: 'after' }),
      }),
    );
  }

  if (options.before !== undefined) {
    variableDefinitions.push(
      t.variableDefinition({
        variable: t.variable({ name: 'before' }),
        type: t.namedType({ type: 'Cursor' }),
      }),
    );
    queryArgs.push(
      t.argument({
        name: 'before',
        value: t.variable({ name: 'before' }),
      }),
    );
  }

  // Add filter variables if needed
  if (options.where) {
    const filterType = t.namedType({ type: toFilterTypeName(table.name, table) });
    variableDefinitions.push(
      t.variableDefinition({
        variable: t.variable({ name: 'where' }),
        type: options.requiredWhere ? t.nonNullType({ type: filterType }) : filterType,
      }),
    );
    queryArgs.push(
      t.argument({
        name: 'where',
        value: t.variable({ name: 'where' }),
      }),
    );
  }

  // Add orderBy variables if needed
  if (options.orderBy && options.orderBy.length > 0) {
    if (options.inlineOrderBy) {
      queryArgs.push(
        t.argument({
          name: 'orderBy',
          value: t.listValue({
            values: options.orderBy.map((item) => ({
              kind: Kind.ENUM,
              value: toOrderByEnumValue(item.field, item.direction),
            })),
          }),
        }),
      );
    } else {
      variableDefinitions.push(
        t.variableDefinition({
          variable: t.variable({ name: 'orderBy' }),
          // PostGraphile expects [ProductsOrderBy!] - list of non-null enum values
          type: t.listType({
            type: t.nonNullType({
              type: t.namedType({ type: toOrderByTypeName(table.name, table) }),
            }),
          }),
        }),
      );
      queryArgs.push(
        t.argument({
          name: 'orderBy',
          value: t.variable({ name: 'orderBy' }),
        }),
      );
    }
  }

  // Build connection selections: optional totalCount, nodes, and optionally pageInfo
  const connectionSelections: FieldNode[] = [];
  if (options.includeTotalCount !== false) {
    connectionSelections.push(t.field({ name: 'totalCount' }));
  }
  connectionSelections.push(
    t.field({
      name: 'nodes',
      selectionSet: t.selectionSet({
        selections: fieldSelections,
      }),
    }),
  );

  // Add pageInfo if requested (for cursor-based pagination / infinite scroll)
  if (
    options.includePageInfo ||
    options.after !== undefined ||
    options.before !== undefined
  ) {
    connectionSelections.push(
      t.field({
        name: 'pageInfo',
        selectionSet: t.selectionSet({
          selections: [
            t.field({ name: 'hasNextPage' }),
            t.field({ name: 'hasPreviousPage' }),
            t.field({ name: 'startCursor' }),
            t.field({ name: 'endCursor' }),
          ],
        }),
      }),
    );
  }

  const ast = t.document({
    definitions: [
      t.operationDefinition({
        operation: OperationTypeNode.QUERY,
        name: options.operationName ?? `${pluralName}Query`,
        variableDefinitions: [...variableDefinitions, ...fieldArgVarDefs],
        selectionSet: t.selectionSet({
          selections: [
            t.field({
              name: pluralName,
              args: queryArgs,
              selectionSet: t.selectionSet({
                selections: connectionSelections,
              }),
            }),
          ],
        }),
      }),
    ],
  });

  return print(ast);
}

/**
 * Convert a TypeRef to a GraphQL AST type node for variable definitions
 */
function typeRefToGqlAstType(ref: TypeRef): TypeNode {
  if (ref.kind === 'NON_NULL' && ref.ofType) {
    const inner = typeRefToGqlAstType(ref.ofType);
    return t.nonNullType({ type: inner as ReturnType<typeof t.namedType> });
  }
  if (ref.kind === 'LIST' && ref.ofType) {
    return t.listType({ type: typeRefToGqlAstType(ref.ofType) as ReturnType<typeof t.namedType> });
  }
  return t.namedType({ type: ref.name ?? 'String' });
}

/**
 * Generate field selections from SelectionOptions
 */
function generateFieldSelectionsFromOptions(
  table: Table,
  allTables: Table[],
  selection: QuerySelectionOptions | null,
  relationFieldMap?: Record<string, string | null>,
  collectedVarDefs?: VariableDefinitionNode[],
): FieldNode[] {
  const DEFAULT_NESTED_RELATION_FIRST = 20;

  if (!selection) {
    // Default to all non-relational fields (includes complex fields like JSON, geometry, etc.)
    return table.fields
      .filter((field) => !isRelationalField(field.name, table))
      .map((field) => {
        if (requiresSubfieldSelection(field)) {
          // For complex fields that require subfield selection, use custom AST generation
          return getCustomAstForCleanField(field);
        } else {
          // For simple fields, use basic field selection
          return t.field({ name: field.name });
        }
      });
  }

  const fieldSelections: FieldNode[] = [];

  Object.entries(selection).forEach(([fieldName, fieldOptions]) => {
    const resolvedField = resolveSelectionFieldName(fieldName, relationFieldMap);
    if (!resolvedField) {
      return; // Field mapped to null — omit it
    }

    if (fieldOptions === true) {
      // Check if this field requires subfield selection
      const field = table.fields.find((f) => f.name === fieldName);
      if (field && requiresSubfieldSelection(field)) {
        // Use custom AST generation for complex fields
        fieldSelections.push(getCustomAstForCleanField(field));
      } else {
        // Simple field selection for scalar fields
        fieldSelections.push(
          createFieldSelectionNode(resolvedField.name, resolvedField.alias),
        );
      }
    } else if (typeof fieldOptions === 'object' && fieldOptions.args) {
      // Field with arguments (e.g. requestUploadUrl on bucket types)
      const fieldDef = table.fields.find((f) => f.name === fieldName);
      const fieldArgDefs = fieldDef?.args ?? [];
      const fieldArgNodes: ArgumentNode[] = [];

      for (const [argName, _argValue] of Object.entries(fieldOptions.args)) {
        const varName = `${fieldName}_${argName}`;
        const argDef = fieldArgDefs.find((a) => a.name === argName);
        const gqlType = argDef
          ? typeRefToGqlAstType(argDef.type)
          : t.namedType({ type: 'String' });

        collectedVarDefs?.push(
          t.variableDefinition({
            variable: t.variable({ name: varName }),
            type: gqlType,
          }),
        );
        fieldArgNodes.push(
          t.argument({
            name: argName,
            value: t.variable({ name: varName }),
          }),
        );
      }

      const nestedSelectObj = fieldOptions.select;
      const nestedFields: FieldNode[] = Object.entries(nestedSelectObj)
        .filter(([, include]) => include)
        .map(([nestedField]) => t.field({ name: nestedField }));

      fieldSelections.push(
        createFieldSelectionNode(
          resolvedField.name,
          resolvedField.alias,
          fieldArgNodes,
          nestedFields.length > 0
            ? t.selectionSet({ selections: nestedFields })
            : undefined,
        ),
      );
    } else if (typeof fieldOptions === 'object' && fieldOptions.select) {
      // Nested field selection (for relation fields)
      const nestedSelections: FieldNode[] = [];

      // Find the related table to check for complex fields
      const relatedTable = findRelatedTable(fieldName, table, allTables);

      Object.entries(fieldOptions.select).forEach(([nestedField, include]) => {
        if (include) {
          // Check if this nested field requires subfield selection
          const nestedFieldDef = relatedTable?.fields.find(
            (f) => f.name === nestedField,
          );
          if (nestedFieldDef && requiresSubfieldSelection(nestedFieldDef)) {
            // Use custom AST generation for complex nested fields
            nestedSelections.push(getCustomAstForCleanField(nestedFieldDef));
          } else {
            // Simple field selection for scalar nested fields
            nestedSelections.push(t.field({ name: nestedField }));
          }
        }
      });

      // Check if this is a hasMany relation that uses Connection pattern
      const relationInfo = getRelationInfo(fieldName, table);
      if (
        relationInfo &&
        (relationInfo.type === 'hasMany' || relationInfo.type === 'manyToMany')
      ) {
        // For hasMany/manyToMany relations, wrap selections in nodes { ... }
        fieldSelections.push(
          createFieldSelectionNode(
            resolvedField.name,
            resolvedField.alias,
            [
              t.argument({
                name: 'first',
                value: t.intValue({
                  value: DEFAULT_NESTED_RELATION_FIRST.toString(),
                }),
              }),
            ],
            t.selectionSet({
              selections: [
                t.field({
                  name: 'nodes',
                  selectionSet: t.selectionSet({
                    selections: nestedSelections,
                  }),
                }),
              ],
            }),
          ),
        );
      } else {
        // For belongsTo/hasOne relations, use direct selection
        fieldSelections.push(
          createFieldSelectionNode(
            resolvedField.name,
            resolvedField.alias,
            undefined,
            t.selectionSet({
              selections: nestedSelections,
            }),
          ),
        );
      }
    }
  });

  return fieldSelections;
}

// ---------------------------------------------------------------------------
// Field aliasing helpers (back-ported from Dashboard query-generator.ts)
// ---------------------------------------------------------------------------

/**
 * Resolve a field name through the optional relationFieldMap.
 * Returns `null` if the field should be omitted (mapped to null).
 * Returns `{ name, alias? }` where alias is set when the mapped name differs.
 */
function resolveSelectionFieldName(
  fieldName: string,
  relationFieldMap?: Record<string, string | null>,
): { name: string; alias?: string } | null {
  if (!relationFieldMap || !(fieldName in relationFieldMap)) {
    return { name: fieldName };
  }

  const mappedFieldName = relationFieldMap[fieldName];
  if (!mappedFieldName) {
    return null; // mapped to null → omit
  }

  if (mappedFieldName === fieldName) {
    return { name: fieldName };
  }

  return { name: mappedFieldName, alias: fieldName };
}

/**
 * Create a field AST node with optional alias support.
 * When alias is provided and differs from name, a GraphQL alias is emitted:
 * `alias: name { … }` instead of `name { … }`
 */
function createFieldSelectionNode(
  name: string,
  alias?: string,
  args?: ArgumentNode[],
  selectionSet?: ReturnType<typeof t.selectionSet>,
): FieldNode {
  const node = t.field({ name, args, selectionSet });
  if (!alias || alias === name) {
    return node;
  }

  return {
    ...node,
    alias: {
      kind: Kind.NAME,
      value: alias,
    },
  };
}

/**
 * Get relation information for a field
 */
function getRelationInfo(
  fieldName: string,
  table: Table,
): { type: string; relation: unknown } | null {
  const { belongsTo, hasOne, hasMany, manyToMany } = table.relations;

  // Check belongsTo relations
  const belongsToRel = belongsTo.find((rel) => rel.fieldName === fieldName);
  if (belongsToRel) {
    return { type: 'belongsTo', relation: belongsToRel };
  }

  // Check hasOne relations
  const hasOneRel = hasOne.find((rel) => rel.fieldName === fieldName);
  if (hasOneRel) {
    return { type: 'hasOne', relation: hasOneRel };
  }

  // Check hasMany relations
  const hasManyRel = hasMany.find((rel) => rel.fieldName === fieldName);
  if (hasManyRel) {
    return { type: 'hasMany', relation: hasManyRel };
  }

  // Check manyToMany relations
  const manyToManyRel = manyToMany.find((rel) => rel.fieldName === fieldName);
  if (manyToManyRel) {
    return { type: 'manyToMany', relation: manyToManyRel };
  }

  return null;
}

/**
 * Find the related table for a given relation field
 */
function findRelatedTable(
  relationField: string,
  table: Table,
  allTables: Table[],
): Table | null {
  // Find the related table name
  let referencedTableName: string | undefined;

  // Check belongsTo relations
  const belongsToRel = table.relations.belongsTo.find(
    (rel) => rel.fieldName === relationField,
  );
  if (belongsToRel) {
    referencedTableName = belongsToRel.referencesTable;
  }

  // Check hasOne relations
  if (!referencedTableName) {
    const hasOneRel = table.relations.hasOne.find(
      (rel) => rel.fieldName === relationField,
    );
    if (hasOneRel) {
      referencedTableName = hasOneRel.referencedByTable;
    }
  }

  // Check hasMany relations
  if (!referencedTableName) {
    const hasManyRel = table.relations.hasMany.find(
      (rel) => rel.fieldName === relationField,
    );
    if (hasManyRel) {
      referencedTableName = hasManyRel.referencedByTable;
    }
  }

  // Check manyToMany relations
  if (!referencedTableName) {
    const manyToManyRel = table.relations.manyToMany.find(
      (rel) => rel.fieldName === relationField,
    );
    if (manyToManyRel) {
      referencedTableName = manyToManyRel.rightTable;
    }
  }

  if (!referencedTableName) {
    return null;
  }

  // Find the related table using shared fuzzy matching from inflekt.
  // Handles PascalCase table names vs snake_case/camelCase/plural codec names.
  return fuzzyFindByName(allTables, referencedTableName, (tbl) => tbl.name) ?? null;
}

/**
 * Generate FindOne query AST directly from Table
 */
function generateFindOneQueryAST(table: Table): string {
  const singularName = toFindOneQueryName(table.name, table);

  // Generate field selections (include all non-relational fields, including complex types)
  const fieldSelections = table.fields
    .filter((field) => !isRelationalField(field.name, table))
    .map((field) => {
      if (requiresSubfieldSelection(field)) {
        // For complex fields that require subfield selection, use custom AST generation
        return getCustomAstForCleanField(field);
      } else {
        // For simple fields, use basic field selection
        return t.field({ name: field.name });
      }
    });

  const ast = t.document({
    definitions: [
      t.operationDefinition({
        operation: OperationTypeNode.QUERY,
        name: `${singularName}Query`,
        variableDefinitions: [
          t.variableDefinition({
            variable: t.variable({ name: 'id' }),
            type: t.nonNullType({
              type: t.namedType({ type: 'UUID' }),
            }),
          }),
        ],
        selectionSet: t.selectionSet({
          selections: [
            t.field({
              name: singularName,
              args: [
                t.argument({
                  name: 'id',
                  value: t.variable({ name: 'id' }),
                }),
              ],
              selectionSet: t.selectionSet({
                selections: fieldSelections,
              }),
            }),
          ],
        }),
      }),
    ],
  });

  return print(ast);
}

/**
 * Generate Count query AST directly from Table
 */
function generateCountQueryAST(table: Table): string {
  const pluralName = toCamelCasePlural(table.name, table);

  const ast = t.document({
    definitions: [
      t.operationDefinition({
        operation: OperationTypeNode.QUERY,
        name: `${pluralName}CountQuery`,
        variableDefinitions: [
          t.variableDefinition({
            variable: t.variable({ name: 'where' }),
            type: t.namedType({ type: toFilterTypeName(table.name, table) }),
          }),
        ],
        selectionSet: t.selectionSet({
          selections: [
            t.field({
              name: pluralName,
              args: [
                t.argument({
                  name: 'where',
                  value: t.variable({ name: 'where' }),
                }),
              ],
              selectionSet: t.selectionSet({
                selections: [t.field({ name: 'totalCount' })],
              }),
            }),
          ],
        }),
      }),
    ],
  });

  return print(ast);
}

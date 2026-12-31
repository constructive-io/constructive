/**
 * Generate TypeScript types for blueprint definitions from node type registry.
 *
 * Uses @babel/types AST nodes + schema-typescript for JSON Schema -> TS
 * conversion.  Produces a `blueprint-types.generated.ts` file with:
 *
 *   - Per-node-type parameter interfaces (via schema-typescript)
 *   - BlueprintNode  -- discriminated union of all non-relation node types
 *   - BlueprintRelation -- typed relation entries with $type, source_table, target_table
 *   - BlueprintTable, BlueprintField, BlueprintPolicy, BlueprintIndex, etc.
 *   - BlueprintDefinition -- the top-level type matching the JSONB shape
 *
 * These types are client-side only -- they provide autocomplete and type safety
 * when building blueprint JSON.  The API itself accepts plain JSONB.
 *
 * Usage:
 *   npx ts-node src/codegen/generate-types.ts [--outdir <dir>] [--meta <path>]
 */

import * as t from '@babel/types';
import { createHash } from 'crypto';
import { existsSync,mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { JSONSchema as SchemaTS_JSONSchema } from 'schema-typescript';
import { generateTypeScriptTypes } from 'schema-typescript';

import { AUTHZ_EXPRESSION, EXPRESSION_KEYS } from '../authz/parameters';
import { allNodeTypes, policyNodeTypes } from '../index';
import type { JSONSchema, NodeTypeDefinition } from '../types';

 
const babelGenerator = require('@babel/generator');
const generate = babelGenerator.default ?? babelGenerator;

// ---------------------------------------------------------------------------
// _meta types (matches TableMeta / FieldMeta from MetaSchemaPlugin)
// ---------------------------------------------------------------------------

interface MetaFieldInfo {
  name: string;
  type: { pgType: string; gqlType: string; isArray: boolean };
  isNotNull: boolean;
  hasDefault: boolean;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  description: string | null;
}

interface MetaTableInfo {
  name: string;
  schemaName: string;
  fields: MetaFieldInfo[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Attach a JSDoc-style leading comment to an AST node. */
function addJSDoc<T extends t.Node>(node: T, description: string): T {
  node.leadingComments = [
    { type: 'CommentBlock', value: `* ${description} ` } as t.CommentBlock
  ];
  return node;
}

/** Create an optional TSPropertySignature. */
function optionalProp(
  name: string,
  typeAnnotation: t.TSType
): t.TSPropertySignature {
  const prop = t.tsPropertySignature(
    t.identifier(name),
    t.tsTypeAnnotation(typeAnnotation)
  );
  prop.optional = true;
  return prop;
}

/** Create a required TSPropertySignature. */
function requiredProp(
  name: string,
  typeAnnotation: t.TSType
): t.TSPropertySignature {
  return t.tsPropertySignature(
    t.identifier(name),
    t.tsTypeAnnotation(typeAnnotation)
  );
}

/** Create an exported interface declaration. */
function exportInterface(
  name: string,
  members: t.TSTypeElement[]
): t.ExportNamedDeclaration {
  return t.exportNamedDeclaration(
    t.tsInterfaceDeclaration(
      t.identifier(name),
      null,
      [],
      t.tsInterfaceBody(members)
    )
  );
}

/** Create an exported type alias. */
function exportTypeAlias(
  name: string,
  type: t.TSType
): t.ExportNamedDeclaration {
  return t.exportNamedDeclaration(
    t.tsTypeAliasDeclaration(t.identifier(name), null, type)
  );
}

/** Create a string literal type. */
function strLit(value: string): t.TSLiteralType {
  return t.tsLiteralType(t.stringLiteral(value));
}

/** Create a union of string literals. */
function strUnion(values: string[]): t.TSType {
  if (values.length === 1) return strLit(values[0]);
  return t.tsUnionType(values.map(strLit));
}

/** Create Record<K, V> type reference. */
function recordType(keyType: t.TSType, valueType: t.TSType): t.TSTypeReference {
  return t.tsTypeReference(
    t.identifier('Record'),
    t.tsTypeParameterInstantiation([keyType, valueType])
  );
}

/** Create Partial<T> type reference. */
function partialOf(inner: t.TSType): t.TSTypeReference {
  return t.tsTypeReference(
    t.identifier('Partial'),
    t.tsTypeParameterInstantiation([inner])
  );
}

// ---------------------------------------------------------------------------
// Schema sanitizer — ensures array types have an items spec (schema-typescript
// throws without one).  Numeric/boolean enum handling is fixed upstream as of
// schema-typescript@0.14.2.
// ---------------------------------------------------------------------------

function ensureArrayItems(schema: Record<string, unknown>): Record<string, unknown> {
  // An Authz expression is typed by its own keys only: schema-typescript cannot
  // express "exactly one key, named after a node".
  if (schema.format === 'authz-expression') {
    return schema.properties
      ? ensureArrayItems({ type: 'object', title: schema.title, description: schema.description, properties: schema.properties })
      : { type: 'object', description: schema.description };
  }

  const out: Record<string, unknown> = { ...schema };

  // Strip $defs — they exist for JSON Schema validators but schema-typescript
  // doesn't understand them and the TS types are emitted separately.
  delete out.$defs;

  // Properties with x-codegen-type get their TS type replaced post-generation,
  // so collapse them to a simple {type:'object'} to avoid confusing
  // schema-typescript with $ref or oneOf it can't resolve.
  if (out['x-codegen-type']) {
    return { type: 'object', description: out.description, 'x-codegen-type': out['x-codegen-type'] };
  }

  // Ensure arrays have an items spec (schema-typescript throws without one)
  if (out.type === 'array' && !out.items) {
    out.items = { type: 'string' };
  }

  // Recurse into properties. A key the backend writes is not part of the
  // authoring types: a caller does not send it.
  if (out.properties && typeof out.properties === 'object') {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(out.properties as Record<string, unknown>)) {
      if ((v as { readOnly?: boolean })?.readOnly) continue;
      props[k] = v && typeof v === 'object' ? ensureArrayItems(v as Record<string, unknown>) : v;
    }
    out.properties = props;
  }

  // Recurse into items
  if (out.items && typeof out.items === 'object') {
    out.items = ensureArrayItems(out.items as Record<string, unknown>);
  }

  // Recurse into composition keywords
  for (const keyword of ['oneOf', 'anyOf', 'allOf'] as const) {
    if (Array.isArray(out[keyword])) {
      out[keyword] = (out[keyword] as unknown[]).map((s) =>
        s && typeof s === 'object' ? ensureArrayItems(s as Record<string, unknown>) : s
      );
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// TriggerCondition — recursive type for compound WHEN clause conditions.
// Hand-written because JSON Schema / schema-typescript cannot express
// self-referencing types.
// ---------------------------------------------------------------------------

function buildTriggerConditionInterface(): t.ExportNamedDeclaration {
  const opType = t.tsUnionType(
    ['=', '!=', '>', '<', '>=', '<=', 'LIKE', 'NOT LIKE', 'IS NULL', 'IS NOT NULL', 'IS DISTINCT FROM']
      .map((op) => t.tsLiteralType(t.stringLiteral(op)))
  );
  const rowType = t.tsUnionType([
    t.tsLiteralType(t.stringLiteral('NEW')),
    t.tsLiteralType(t.stringLiteral('OLD'))
  ]);
  const condRef = t.tsTypeReference(t.identifier('TriggerCondition'));

  return addJSDoc(
    exportInterface('TriggerCondition', [
      addJSDoc(optionalProp('field', t.tsStringKeyword()), 'Column name (validated against the table).'),
      addJSDoc(optionalProp('op', opType), 'Comparison operator.'),
      addJSDoc(optionalProp('value', t.tsAnyKeyword()), 'Comparison value. Type is resolved from the column definition.'),
      addJSDoc(optionalProp('row', rowType), 'Row reference (default: NEW).'),
      addJSDoc(
        optionalProp('ref', t.tsTypeLiteral([
          optionalProp('field', t.tsStringKeyword()),
          optionalProp('row', rowType)
        ])),
        'Column reference for field-to-field comparison (alternative to value).'
      ),
      addJSDoc(optionalProp('AND', t.tsArrayType(condRef)), 'Array of conditions combined with AND.'),
      addJSDoc(optionalProp('OR', t.tsArrayType(condRef)), 'Array of conditions combined with OR.'),
      addJSDoc(optionalProp('NOT', condRef), 'Negated condition.')
    ]),
    'Recursive condition type for compound trigger WHEN clauses. Leaf conditions specify {field, op, value?, row?, ref?}. Combinators nest via AND, OR, NOT.'
  );
}

// ---------------------------------------------------------------------------
// x-codegen-type post-processing — replaces properties that have an
// 'x-codegen-type' marker in their JSON Schema with a hand-written TS type
// reference.  This lets node type definitions delegate complex types
// (like recursive TriggerCondition) to the codegen instead of trying to
// express them in JSON Schema.
// ---------------------------------------------------------------------------

function applyCodegenTypeOverrides(
  statements: t.ExportNamedDeclaration[],
  nodeTypes: NodeTypeDefinition[]
): void {
  // Build a map of typeName -> { propName -> typeString }
  const overrides = new Map<string, Map<string, string>>();
  for (const nt of nodeTypes) {
    const props = nt.parameter_schema?.properties;
    if (!props) continue;
    for (const [propName, propSchema] of Object.entries(props)) {
      const schema = propSchema as Record<string, unknown>;
      if (schema['x-codegen-type']) {
        const typeName = `${nt.name}Params`;
        if (!overrides.has(typeName)) overrides.set(typeName, new Map());
        overrides.get(typeName)!.set(propName, schema['x-codegen-type'] as string);
      }
    }
  }

  if (overrides.size === 0) return;

  for (const stmt of statements) {
    const decl = stmt.declaration;
    if (!t.isTSInterfaceDeclaration(decl)) continue;
    const ifaceName = decl.id.name;
    const propOverrides = overrides.get(ifaceName);
    if (!propOverrides) continue;

    for (const member of decl.body.body) {
      if (!t.isTSPropertySignature(member)) continue;
      const key = t.isIdentifier(member.key)
        ? member.key.name
        : t.isStringLiteral(member.key)
          ? member.key.value
          : null;
      if (!key || !propOverrides.has(key)) continue;

      const typeStr = propOverrides.get(key)!;
      // Parse "TypeA | TypeB[]" into a TS union of type references
      const parts = typeStr.split('|').map((s) => s.trim());
      const tsTypes = parts.map((part) => {
        const isArray = part.endsWith('[]');
        const name = isArray ? part.slice(0, -2) : part;
        const ref = t.tsTypeReference(t.identifier(name));
        return isArray ? t.tsArrayType(ref) : ref;
      });
      const annotation = tsTypes.length === 1
        ? tsTypes[0]
        : t.tsUnionType(tsTypes);

      member.typeAnnotation = t.tsTypeAnnotation(annotation);
    }
  }
}

// ---------------------------------------------------------------------------
// Generate per-node-type parameter interfaces via schema-typescript
// ---------------------------------------------------------------------------

function generateParamsInterfaces(
  nodeTypes: NodeTypeDefinition[]
): t.ExportNamedDeclaration[] {
  const results: t.ExportNamedDeclaration[] = [];

  for (const nt of nodeTypes) {
    const schema = nt.parameter_schema;
    const typeName = `${nt.name}Params`;

    const sanitized = ensureArrayItems({ ...schema, title: typeName });
    const astNodes = generateTypeScriptTypes(sanitized as SchemaTS_JSONSchema, {
      includePropertyComments: true,
      includeTypeComments: false,
      strictTypeSafety: true
    });

    if (astNodes.length > 0) {
      // The last node is the main interface for the title
      const mainNode = astNodes[astNodes.length - 1];
      addJSDoc(mainNode, nt.description);

      for (const node of astNodes) {
        results.push(node);
      }
    } else {
      // Fallback: empty interface for node types with no properties
      results.push(addJSDoc(exportInterface(typeName, []), nt.description));
    }
  }

  // Apply x-codegen-type overrides to replace schema-generated types with
  // hand-written recursive types (e.g. TriggerCondition)
  applyCodegenTypeOverrides(results, nodeTypes);

  return results;
}

// ---------------------------------------------------------------------------
// Introspection-driven structural type derivation
// ---------------------------------------------------------------------------

/** Map PostgreSQL type names to TypeScript type annotations. */
function pgTypeToTSType(pgType: string, isArray: boolean): t.TSType {
  let base: t.TSType;
  switch (pgType) {
  case 'bool':
  case 'boolean':
    base = t.tsBooleanKeyword();
    break;
  case 'int2':
  case 'int4':
  case 'int8':
  case 'integer':
  case 'smallint':
  case 'bigint':
  case 'float4':
  case 'float8':
  case 'float':
  case 'double precision':
  case 'numeric':
  case 'real':
    base = t.tsNumberKeyword();
    break;
  case 'jsonb':
  case 'json':
    base = recordType(t.tsStringKeyword(), t.tsUnknownKeyword());
    break;
  default:
    base = t.tsStringKeyword();
    break;
  }
  return isArray ? t.tsArrayType(base) : base;
}

/**
 * Derive a TS interface from an introspection table's columns.
 *
 * Fully procedural — uses field metadata to determine:
 *   - Which columns to skip (isPrimaryKey || isForeignKey)
 *   - Required vs optional (isNotNull && !hasDefault)
 *   - JSDoc from PG column comments (description)
 *
 * Special-case overrides (e.g. typed discriminants) can be passed via
 * `typeOverrides` for columns that need a non-default TS type.
 */
function deriveInterfaceFromTable(
  table: MetaTableInfo,
  interfaceName: string,
  description: string,
  typeOverrides?: Record<string, t.TSType>
): t.ExportNamedDeclaration {
  const members: t.TSTypeElement[] = [];

  for (const field of table.fields) {
    // Skip PK and FK columns — these are internal to the DB schema
    if (field.isPrimaryKey || field.isForeignKey) continue;

    const tsType = typeOverrides?.[field.name] ?? pgTypeToTSType(field.type.pgType, field.type.isArray);
    const doc = field.description ?? `${table.schemaName}.${table.name}.${field.name} (${field.type.pgType})`;
    const isRequired = field.isNotNull && !field.hasDefault;

    const prop = isRequired
      ? requiredProp(field.name, tsType)
      : optionalProp(field.name, tsType);
    members.push(addJSDoc(prop, doc));
  }

  return addJSDoc(exportInterface(interfaceName, members), description);
}

// ---------------------------------------------------------------------------
// Structural types — introspection-driven or static fallback
// ---------------------------------------------------------------------------

function findTable(
  tables: MetaTableInfo[],
  schemaName: string,
  tableName: string
): MetaTableInfo | undefined {
  return tables.find((tbl) => tbl.schemaName === schemaName && tbl.name === tableName);
}

/**
 * The processing lanes a file field can state, as the backend lists them: the
 * option key, and the node types whose parameters the lane's value takes (one
 * per field type the key applies to). `list` is set when the node has a
 * parameter of the lane's own name, which a bare list stands for.
 */
const FILE_FIELD_LANES: { key: string; nodes: string[]; list?: boolean; doc: string }[] = [
  {
    key: 'versions',
    nodes: ['ProcessImageVersions'],
    list: true,
    doc: 'Image fields. Resized versions of the image, written into the image document as `versions`. On by default with the default set of sizes; a list states the versions instead, an object any ProcessImageVersions parameter, false turns it off.'
  },
  {
    key: 'embedding',
    nodes: ['ProcessImageEmbedding', 'ProcessFileEmbedding'],
    doc: 'Image and upload fields. A vector embedding of the file. Off by default; true takes the node defaults, an object any ProcessImageEmbedding (image) or ProcessFileEmbedding (upload) parameter. The vector column is `<field>_embedding` unless `field_name` names it.'
  },
  {
    key: 'extraction',
    nodes: ['ProcessExtraction'],
    doc: 'Upload fields. Text and metadata extracted from the file. Off by default; true takes the node defaults, an object any ProcessExtraction parameter. The columns are `<field>_text` and `<field>_metadata` unless `text_field` / `metadata_field` name them.'
  }
];

function buildBlueprintFieldProcessing(): t.ExportNamedDeclaration {
  const paramsOf = (node: string) => t.tsTypeReference(t.identifier(`${node}Params`));
  const withoutField = (node: string) =>
    t.tsTypeReference(
      t.identifier('Omit'),
      t.tsTypeParameterInstantiation([paramsOf(node), strLit('file_field')])
    );
  return addJSDoc(
    exportInterface(
      'BlueprintFieldProcessing',
      FILE_FIELD_LANES.map((lane) =>
        addJSDoc(
          optionalProp(
            lane.key,
            t.tsUnionType([
              t.tsBooleanKeyword(),
              ...(lane.list
                ? lane.nodes.map((node) =>
                  t.tsTypeReference(
                    t.identifier('NonNullable'),
                    t.tsTypeParameterInstantiation([
                      t.tsIndexedAccessType(paramsOf(node), strLit(lane.key))
                    ])
                  ))
                : []),
              ...lane.nodes.map(withoutField)
            ])
          ),
          lane.doc
        )
      )
    ),
    'What runs on the files of an upload or image field. Each key is a lane and provisions the same node an entry in nodes[] would, with file_field filled in; naming the field in such a node instead leaves that lane to the node.'
  );
}

function buildBlueprintField(): t.ExportNamedDeclaration {
  // Blueprint field input is not the stored metaschema field row.
  return addJSDoc(
    exportInterface('BlueprintField', [
      addJSDoc(requiredProp('name', t.tsStringKeyword()), 'The column name.'),
      addJSDoc(requiredProp('type', t.tsTypeReference(t.identifier('FieldType'))), 'The structured PostgreSQL type (e.g., { name: "text" }).'),
      addJSDoc(optionalProp('is_required', t.tsBooleanKeyword()), 'Whether the column has a NOT NULL constraint.'),
      addJSDoc(optionalProp('default', t.tsTypeReference(t.identifier('FieldDefault'))), 'The structured default (e.g., { value: "pending" }).'),
      optionalProp('min', t.tsNumberKeyword()),
      optionalProp('max', t.tsNumberKeyword()),
      optionalProp('regexp', t.tsStringKeyword()),
      optionalProp('index', strUnion(['btree', 'gin', 'gist', 'brin', 'hash'])),
      addJSDoc(optionalProp('description', t.tsStringKeyword()), 'Comment/description for this field.'),
      addJSDoc(
        optionalProp('immutable', strUnion(['api', 'none'])),
        'Whether the column can change after a row is created. "api": it cannot be changed through the API. "none": it can. Left out, a primary-key column is "api" and any other column is "none".'
      ),
      addJSDoc(
        optionalProp(
          'processing',
          t.tsUnionType([
            t.tsLiteralType(t.booleanLiteral(false)),
            t.tsTypeReference(t.identifier('BlueprintFieldProcessing'))
          ])
        ),
        'Upload and image fields only. The processing lanes that run on the field\'s files. Omitted, an image field newly added by the blueprint renders the default versions and nothing else runs; false runs nothing.'
      )
    ]),
    'A custom field (column) to add to a blueprint table.'
  );
}

function buildBlueprintPolicyWithCheck(
  authzNodes: NodeTypeDefinition[]
): t.ExportNamedDeclaration {
  const policyTypeAnnotation =
    authzNodes.length > 0
      ? strUnion(authzNodes.map((nt) => nt.name))
      : t.tsStringKeyword();

  return addJSDoc(
    exportInterface('BlueprintPolicyWithCheck', [
      addJSDoc(requiredProp('$type', policyTypeAnnotation), 'Authz* policy type name for the WITH CHECK expression.'),
      addJSDoc(optionalProp('data', recordType(t.tsStringKeyword(), t.tsUnknownKeyword())), 'Policy-specific data (structure varies by policy type).')
    ]),
    'A WITH CHECK override node for an UPDATE policy. Its expression governs the resulting row while the main policy node governs the targeted row.'
  );
}

function buildBlueprintPolicy(
  authzNodes: NodeTypeDefinition[],
  _meta?: MetaTableInfo[]
): t.ExportNamedDeclaration {
  // BlueprintPolicy represents the blueprint JSON shape (not the DB table).
  // The SQL procedure reads $type (not policy_type) from the JSONB:
  //   v_policy_type := v_policy_entry->>'$type';
  // So we always use the static definition with $type.
  const policyTypeAnnotation =
    authzNodes.length > 0
      ? strUnion(authzNodes.map((nt) => nt.name))
      : t.tsStringKeyword();

  return addJSDoc(
    exportInterface('BlueprintPolicy', [
      addJSDoc(requiredProp('$type', policyTypeAnnotation), 'Authz* policy type name (e.g., "AuthzDirectOwner", "AuthzAllowAll").'),
      addJSDoc(optionalProp('privileges', t.tsArrayType(t.tsStringKeyword())), 'Privileges this policy applies to (e.g., ["select"], ["insert", "update", "delete"]).'),
      addJSDoc(optionalProp('permissive', t.tsBooleanKeyword()), 'Whether this policy is permissive (true) or restrictive (false). Defaults to true.'),
      addJSDoc(optionalProp('policy_role', t.tsStringKeyword()), 'Role for this policy. Defaults to "authenticated".'),
      addJSDoc(optionalProp('policy_name', t.tsStringKeyword()), 'Optional custom name for this policy.'),
      addJSDoc(optionalProp('data', recordType(t.tsStringKeyword(), t.tsUnknownKeyword())), 'Policy-specific data (structure varies by policy type).'),
      addJSDoc(optionalProp('with_check', t.tsTypeReference(t.identifier('BlueprintPolicyWithCheck'))), 'Optional WITH CHECK override node. Only valid for UPDATE policies; when omitted, WITH CHECK inherits the USING expression.')
    ]),
    'An RLS policy entry for a blueprint table. Uses $type to match the blueprint JSON convention.'
  );
}

function buildBlueprintFtsSource(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintFtsSource', [
      addJSDoc(
        requiredProp('field', t.tsStringKeyword()),
        'Column name of the source field.'
      ),
      addJSDoc(
        requiredProp('weight', t.tsStringKeyword()),
        'TSVector weight: "A", "B", "C", or "D".'
      ),
      addJSDoc(
        optionalProp('lang', t.tsStringKeyword()),
        'Language for text search. Defaults to "english".'
      )
    ]),
    'A source field contributing to a full-text search tsvector column.'
  );
}

function buildBlueprintFullTextSearch(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintFullTextSearch', [
      addJSDoc(
        requiredProp('table_name', t.tsStringKeyword()),
        'Table name this full-text search belongs to.'
      ),
      addJSDoc(
        optionalProp('schema_name', t.tsStringKeyword()),
        'Optional schema name for disambiguation (falls back to top-level default).'
      ),
      addJSDoc(
        requiredProp('field', t.tsStringKeyword()),
        'Name of the tsvector field on the table.'
      ),
      addJSDoc(
        requiredProp(
          'sources',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintFtsSource')))
        ),
        'Source fields that feed into this tsvector.'
      )
    ]),
    'A full-text search configuration for a blueprint table (top-level, requires table_name).'
  );
}

function buildBlueprintTableFullTextSearch(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintTableFullTextSearch', [
      addJSDoc(
        requiredProp('field', t.tsStringKeyword()),
        'Name of the tsvector field on the table.'
      ),
      addJSDoc(
        requiredProp(
          'sources',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintFtsSource')))
        ),
        'Source fields that feed into this tsvector.'
      ),
      addJSDoc(
        optionalProp('schema_name', t.tsStringKeyword()),
        'Optional schema name override.'
      )
    ]),
    'A full-text search configuration nested inside a table definition (table_name not required).'
  );
}

function blueprintIndexProperties(): t.TSTypeElement[] {
  return [
    addJSDoc(optionalProp('column', t.tsStringKeyword()), 'Single column name for the index.'),
    addJSDoc(optionalProp('columns', t.tsArrayType(t.tsStringKeyword())), 'Ordered column names for a multi-column index.'),
    addJSDoc(requiredProp('access_method', t.tsStringKeyword()), 'Index access method (e.g., "BTREE", "GIN", "GIST", "HNSW", "BM25").'),
    addJSDoc(optionalProp('is_unique', t.tsBooleanKeyword()), 'Whether this is a unique index.'),
    addJSDoc(optionalProp('name', t.tsStringKeyword()), 'Informational name; the physical index name is derived.'),
    addJSDoc(optionalProp('op_classes', t.tsArrayType(t.tsUnionType([t.tsStringKeyword(), t.tsNullKeyword()]))), 'Operator classes in column order; null selects the default for that column.'),
    addJSDoc(optionalProp('options', recordType(t.tsStringKeyword(), t.tsUnknownKeyword())), 'Additional index-specific options.'),
    addJSDoc(optionalProp('where_clause', recordType(t.tsStringKeyword(), t.tsUnknownKeyword())), 'Predicate for a partial index.'),
    addJSDoc(optionalProp('index_params', t.tsArrayType(t.tsTypeLiteral([
      requiredProp('expr', recordType(t.tsStringKeyword(), t.tsUnknownKeyword()))
    ]))), 'Ordered expression keys appended after any column keys. May be used without column keys.'),
    addJSDoc(optionalProp('include', t.tsArrayType(t.tsStringKeyword())), 'Ordered names of included (non-key) columns.'),
    addJSDoc(optionalProp('include_field_ids', t.tsArrayType(t.tsStringKeyword())), 'Field IDs for included columns, when include is omitted.'),
    addJSDoc(optionalProp('nulls_not_distinct', t.tsBooleanKeyword()), 'Treat null key values as equal in a unique index.')
  ];
}

function buildBlueprintIndex(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintIndex', [
      addJSDoc(requiredProp('table_name', t.tsStringKeyword()), 'Table name this index belongs to.'),
      addJSDoc(optionalProp('schema_name', t.tsStringKeyword()), 'Optional schema name for disambiguation (falls back to top-level default).'),
      ...blueprintIndexProperties()
    ]),
    'An index definition within a blueprint (top-level, requires table_name).'
  );
}

function buildBlueprintTableIndex(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintTableIndex', [
      ...blueprintIndexProperties(),
      addJSDoc(optionalProp('schema_name', t.tsStringKeyword()), 'Optional schema name override.')
    ]),
    'An index definition nested inside a table definition (table_name not required).'
  );
}

// ---------------------------------------------------------------------------
// Node type discriminated unions
// ---------------------------------------------------------------------------

function buildNodeTypes(
  dataNodes: NodeTypeDefinition[]
): t.ExportNamedDeclaration[] {
  const results: t.ExportNamedDeclaration[] = [];

  // BlueprintNodeShorthand -- union of string literals
  results.push(
    addJSDoc(
      exportTypeAlias(
        'BlueprintNodeShorthand',
        strUnion(dataNodes.filter((nt) => !needsNodeData(nt)).map((nt) => nt.name))
      ),
      'String shorthand -- just the node type name.'
    )
  );

  // BlueprintNodeObject -- discriminated union of { $type, data } objects
  const objectMembers: t.TSType[] = dataNodes.map((nt) => {
    const hasParams =
      nt.parameter_schema.properties &&
      Object.keys(nt.parameter_schema.properties).length > 0;

    const dataType = hasParams
      ? t.tsTypeReference(t.identifier(`${nt.name}Params`))
      : recordType(t.tsStringKeyword(), t.tsNeverKeyword());

    const dataProp = hasParams
      ? requiredProp('data', dataType)
      : optionalProp('data', dataType);

    return t.tsTypeLiteral([requiredProp('$type', strLit(nt.name)), dataProp]);
  });

  results.push(
    addJSDoc(
      exportTypeAlias('BlueprintNodeObject', t.tsUnionType(objectMembers)),
      'Object form -- { $type, data } with typed parameters.'
    )
  );

  // BlueprintNode -- shorthand | object
  results.push(
    addJSDoc(
      exportTypeAlias(
        'BlueprintNode',
        t.tsUnionType([
          t.tsTypeReference(t.identifier('BlueprintNodeShorthand')),
          t.tsTypeReference(t.identifier('BlueprintNodeObject'))
        ])
      ),
      'A node entry in a blueprint table. Either a string shorthand or a typed object.'
    )
  );

  return results;
}

// ---------------------------------------------------------------------------
// Relation types
// ---------------------------------------------------------------------------

function buildRelationTypes(
  relationNodes: NodeTypeDefinition[]
): t.ExportNamedDeclaration[] {
  const relationMembers: t.TSType[] = relationNodes.map((nt) => {
    const baseMembers: t.TSTypeElement[] = [
      requiredProp('$type', strLit(nt.name)),
      addJSDoc(
        optionalProp('source_table', t.tsStringKeyword()),
        'Name of the source table. Required unless the end is given as source_module.'
      ),
      addJSDoc(
        optionalProp('target_table', t.tsStringKeyword()),
        'Name of the target table. Required unless the end is given as target_module.'
      ),
      optionalProp('source_schema', t.tsStringKeyword()),
      optionalProp('target_schema', t.tsStringKeyword()),
      addJSDoc(
        optionalProp(
          'source_module',
          t.tsTypeReference(t.identifier('BlueprintModuleTableRef'))
        ),
        'Point the source end at a table an installed module generated, e.g. { type: "agent", scope: "org", table: "message" }. Mutually exclusive with source_table/source_schema.'
      ),
      addJSDoc(
        optionalProp(
          'target_module',
          t.tsTypeReference(t.identifier('BlueprintModuleTableRef'))
        ),
        'Point the target end at a table an installed module generated, e.g. { type: "storage", scope: "app", table: "files" }. Mutually exclusive with target_table/target_schema.'
      )
    ];

    // RelationSpatial is the only relation type that references *existing*
    // columns rather than creating FK/junction fields. Its blueprint JSON
    // therefore needs source_field / target_field (column *names* resolved
    // server-side by resolve_blueprint_field), which have no ID-space
    // equivalent in parameter_schema. Surface them here so blueprint authors
    // get autocomplete without a cast.
    if (nt.name === 'RelationSpatial') {
      baseMembers.push(
        addJSDoc(
          requiredProp('source_field', t.tsStringKeyword()),
          'Name of the geometry/geography column on source_table that carries the @spatialRelation smart tag.'
        ),
        addJSDoc(
          requiredProp('target_field', t.tsStringKeyword()),
          'Name of the geometry/geography column on target_table that the predicate is evaluated against.'
        )
      );
    }

    const baseType = t.tsTypeLiteral(baseMembers);

    return t.tsIntersectionType([
      baseType,
      partialOf(t.tsTypeReference(t.identifier(`${nt.name}Params`)))
    ]);
  });

  return [
    addJSDoc(
      exportTypeAlias('BlueprintRelation', t.tsUnionType(relationMembers)),
      'A relation entry in a blueprint definition.'
    )
  ];
}

// ---------------------------------------------------------------------------
// BlueprintTable and BlueprintDefinition
// ---------------------------------------------------------------------------

function buildBlueprintUniqueConstraint(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintUniqueConstraint', [
      addJSDoc(
        requiredProp('table_name', t.tsStringKeyword()),
        'Table name this unique constraint belongs to.'
      ),
      addJSDoc(
        optionalProp('schema_name', t.tsStringKeyword()),
        'Optional schema name for disambiguation (falls back to top-level default).'
      ),
      addJSDoc(
        requiredProp('columns', t.tsArrayType(t.tsStringKeyword())),
        'Column names that form the unique constraint.'
      )
    ]),
    'A unique constraint definition within a blueprint (top-level, requires table_name).'
  );
}

function buildBlueprintTableUniqueConstraint(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintTableUniqueConstraint', [
      addJSDoc(
        requiredProp('columns', t.tsArrayType(t.tsStringKeyword())),
        'Column names that form the unique constraint.'
      ),
      addJSDoc(
        optionalProp('schema_name', t.tsStringKeyword()),
        'Optional schema name override.'
      )
    ]),
    'A unique constraint nested inside a table definition (table_name not required).'
  );
}

// The check node types a check_constraints[] entry may name; the backend refuses any other.
const CHECK_CONSTRAINT_TYPES = ['CheckOneOf', 'CheckGreaterThan', 'CheckLessThan', 'CheckNotEqual', 'CheckPresence'];

function buildBlueprintTableCheckConstraint(): t.ExportNamedDeclaration {
  const members = CHECK_CONSTRAINT_TYPES.map((name) =>
    t.tsTypeLiteral([
      requiredProp('$type', strLit(name)),
      addJSDoc(requiredProp('name', t.tsStringKeyword()), 'Name of the CHECK constraint.'),
      addJSDoc(requiredProp('data', t.tsTypeReference(t.identifier(`${name}Params`))), 'The check node\'s parameters.'),
      addJSDoc(optionalProp('schema_name', t.tsStringKeyword()), 'Optional schema name override.')
    ])
  );
  return addJSDoc(
    exportTypeAlias('BlueprintTableCheckConstraint', t.tsUnionType(members)),
    'A CHECK constraint nested inside a table definition (table_name not required).'
  );
}

function buildBlueprintCheckConstraint(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportTypeAlias(
      'BlueprintCheckConstraint',
      t.tsIntersectionType([
        t.tsTypeReference(t.identifier('BlueprintTableCheckConstraint')),
        t.tsTypeLiteral([addJSDoc(requiredProp('table_name', t.tsStringKeyword()), 'Table name this CHECK constraint belongs to.')])
      ])
    ),
    'A CHECK constraint definition within a blueprint (top-level, requires table_name).'
  );
}

// The view node types a views[] entry may name; the backend refuses any other.
const BLUEPRINT_VIEW_TYPES = ['ViewAggregated'];

function buildBlueprintView(): t.ExportNamedDeclaration {
  const members = BLUEPRINT_VIEW_TYPES.map((name) =>
    t.tsTypeLiteral([
      requiredProp('$type', strLit(name)),
      addJSDoc(requiredProp('name', t.tsStringKeyword()), 'Name of the view.'),
      addJSDoc(requiredProp('table_name', t.tsStringKeyword()), 'Table the view reads, by name. Resolved to the node\'s source_table_id.'),
      addJSDoc(optionalProp('schema_name', t.tsStringKeyword()), 'Schema of the source table, when the name alone is ambiguous. The view is created in the source table\'s schema.'),
      addJSDoc(
        requiredProp(
          'data',
          t.tsTypeReference(
            t.identifier('Omit'),
            t.tsTypeParameterInstantiation([
              t.tsTypeReference(t.identifier(`${name}Params`)),
              strLit('source_table_id')
            ])
          )
        ),
        'The view node\'s parameters, without source_table_id.'
      ),
      addJSDoc(
        optionalProp('grant_roles', t.tsArrayType(t.tsStringKeyword())),
        'Roles granted SELECT on the view. The view runs with the caller\'s rights (security_invoker), so each caller only totals the rows the source table\'s policies let them read. Defaults to none.'
      )
    ])
  );
  return addJSDoc(
    exportTypeAlias('BlueprintView', t.tsUnionType(members)),
    'A read-only view over a blueprint table, e.g. totals per group (ViewAggregated).'
  );
}

/**
 * Build the BlueprintModuleTableRef interface.
 *
 * A table entry may point at a table an installed module generated instead of
 * naming one: the reference resolves through the module row's recorded table
 * ids, so it survives whatever prefix, name or schema the module chose.
 */
function buildBlueprintModuleTableRef(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintModuleTableRef', [
      addJSDoc(
        requiredProp('type', t.tsStringKeyword()),
        'Module type owning the table. Currently "agent".'
      ),
      addJSDoc(
        requiredProp('table', t.tsStringKeyword()),
        'Logical table key within the module, not a table name. Agent: "thread", "message", "task", "prompt", "plan", "agent", "persona", "resource".'
      ),
      addJSDoc(
        optionalProp('scope', t.tsStringKeyword()),
        'Scope of the module instance (e.g. "app", "org"). Required when the database installs the module at more than one scope.'
      ),
      addJSDoc(
        optionalProp('prefix', t.tsStringKeyword()),
        'Prefix of the module instance, for entity-scoped installations.'
      )
    ]),
    'A reference from a blueprint table entry to a table generated by an installed module. Resolved through the module row\'s recorded table ids; a reference that matches no module instance or no provisioned table fails construction rather than creating a table.'
  );
}

/**
 * Build the BlueprintModuleInstallRef interface.
 *
 * A reference to one module *install* rather than one of its tables, for an
 * entry whose provisions map already names the tables.
 */
function buildBlueprintModuleInstallRef(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintModuleInstallRef', [
      addJSDoc(
        requiredProp('type', t.tsStringKeyword()),
        'Module type of the install, e.g. "image".'
      ),
      addJSDoc(
        optionalProp('scope', t.tsStringKeyword()),
        'Scope of the module instance (e.g. "app", "org"). Required when the database installs the module at more than one scope.'
      ),
      addJSDoc(
        optionalProp('prefix', t.tsStringKeyword()),
        'Prefix of the module instance, for entity-scoped installations.'
      )
    ]),
    'A reference to an installed module, naming no table of its own. Used by a table entry whose provisions map supplies the table keys.'
  );
}

/**
 * Build the BlueprintBucketSeed interface.
 *
 * Matches the bucket entries in storage.buckets[].
 */
function buildBlueprintBucketSeed(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintBucketSeed', [
      addJSDoc(
        requiredProp('name', t.tsStringKeyword()),
        'Bucket key name (e.g., "avatars", "documents"). Becomes the key column value.'
      ),
      addJSDoc(
        optionalProp('description', t.tsStringKeyword()),
        'Human-readable description of this bucket.'
      ),
      addJSDoc(
        optionalProp('type', strUnion(['public', 'private', 'temp'])),
        'Bucket access type. Defaults to public when is_public is true and private otherwise.'
      ),
      addJSDoc(
        optionalProp('is_public', t.tsBooleanKeyword()),
        'Whether the bucket is publicly readable. Must agree with type when both are supplied.'
      ),
      addJSDoc(
        optionalProp('destination', t.tsStringKeyword()),
        'Destination bucket key for a temporary bucket.'
      ),
      addJSDoc(
        optionalProp('staging_ttl', t.tsStringKeyword()),
        'Maximum staging time for a temporary bucket as a PostgreSQL interval.'
      ),
      addJSDoc(
        optionalProp(
          'allowed_mime_types',
          t.tsArrayType(t.tsStringKeyword())
        ),
        'MIME type allowlist (e.g., ["image/png", "image/jpeg"]). NULL means all types allowed.'
      ),
      addJSDoc(
        optionalProp('max_file_size', t.tsNumberKeyword()),
        'Maximum file size in bytes for this bucket. NULL means no limit.'
      ),
      addJSDoc(
        optionalProp(
          'allowed_origins',
          t.tsArrayType(t.tsStringKeyword())
        ),
        'CORS allowed origins for this bucket.'
      ),
    ]),
    'A bucket seed entry for storage.buckets[]. Creates an initial bucket row in the {prefix}_buckets table during entity type provisioning. Only used for app-level storage (not entity-scoped).'
  );
}

/**
 * Build the BlueprintStorageConfig interface.
 *
 * Matches the jsonb shape accepted by storage on entity_type_provision.
 */
function buildBlueprintStorageConfig(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintStorageConfig', [
      addJSDoc(
        optionalProp(
          'scope',
          t.tsUnionType([
            t.tsLiteralType(t.stringLiteral('app')),
            t.tsLiteralType(t.stringLiteral('org'))
          ])
        ),
        'Storage scope. "app" (default) creates app-level storage (no owner_id). "org" creates per-org/user storage (owner_id = org entity id, buckets seeded per-entity via AFTER INSERT trigger). Only "app" and "org" are allowed — child entity types get storage via entity_types[].storage.'
      ),
      addJSDoc(
        optionalProp('key', t.tsStringKeyword()),
        'Module key discriminator. Defaults to "default" (omitted from table names). Non-default keys appear as an infix: {prefix}_{key}_buckets. Max 16 chars, lowercase snake_case.'
      ),
      addJSDoc(
        optionalProp(
          'buckets',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintBucketSeed'))
          )
        ),
        'Initial bucket seed entries. Each creates a row in {prefix}_buckets during provisioning.'
      ),
      addJSDoc(
        optionalProp('upload_url_expiry_seconds', t.tsNumberKeyword()),
        'Override for presigned upload URL expiry time in seconds.'
      ),
      addJSDoc(
        optionalProp('download_url_expiry_seconds', t.tsNumberKeyword()),
        'Override for presigned download URL expiry time in seconds.'
      ),
      addJSDoc(
        optionalProp('default_max_file_size', t.tsNumberKeyword()),
        'Default maximum file size in bytes for the storage module.'
      ),
      addJSDoc(
        optionalProp(
          'allowed_origins',
          t.tsArrayType(t.tsStringKeyword())
        ),
        'CORS allowed origins for the storage module.'
      ),
      addJSDoc(
        optionalProp('confirm_upload_delay', t.tsStringKeyword()),
        'Delay before the first upload confirmation attempt (PostgreSQL interval string, e.g. "30 seconds"). Every files table runs the confirm loop: the AFTER INSERT trigger enqueues a storage:confirm_upload job that verifies the object exists in S3 before moving status from requested to uploaded, and expires a requested row whose bytes never arrived within upload_url_expiry_seconds. Defaults to "30 seconds".'
      ),
      addJSDoc(
        optionalProp('staging', t.tsBooleanKeyword()),
        'Provision a temporary staging bucket (type temp, tagged default-temp) that stages for the private default bucket, so uploads land there and are promoted into their destination on confirmation. Setting staging_ttl implies this. Defaults to false.'
      ),
      addJSDoc(
        optionalProp('staging_ttl', t.tsStringKeyword()),
        'How long an unpromoted staged file survives before it is eligible for expiry (PostgreSQL interval string, e.g. "24 hours"). Implies staging. Defaults to "24 hours".'
      ),
      addJSDoc(
        optionalProp(
          'provisions',
          t.tsTypeLiteral([
            optionalProp(
              'files',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'buckets',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            )
          ])
        ),
        'Per-table overrides for storage tables. Each key targets a specific storage table (files, buckets) and uses the same shape as table_provision: { nodes, fields, grants, use_rls, policies }. Fanned out to secure_table_provision targeting the corresponding table. When a key includes policies[], those REPLACE the default storage policies for that table; tables without a key still get defaults.'
      )
    ]),
    'Storage configuration with optional scope. When used at the top level of a blueprint, the scope field controls whether storage is app-level ("app", default) or org-level ("org"). Seeds initial buckets, overrides module-level settings (expiry times, file size limits, CORS), and provides per-table provisioning overrides via provisions.'
  );
}

// ---------------------------------------------------------------------------
// Achievement types
// ---------------------------------------------------------------------------

function buildBlueprintAchievementRequirement(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintAchievementRequirement', [
      addJSDoc(
        requiredProp('event_name', t.tsStringKeyword()),
        'Name identifier matching an event_type or step name.'
      ),
      addJSDoc(
        requiredProp('count', t.tsNumberKeyword()),
        'Number of events needed to satisfy this requirement.'
      ),
      addJSDoc(
        optionalProp('description', t.tsStringKeyword()),
        'Human-readable description of what this requirement entails.'
      )
    ]),
    'A requirement entry within a blueprint achievement. Defines what events must occur to earn the achievement.'
  );
}

function buildBlueprintAchievementReward(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintAchievementReward', [
      addJSDoc(
        requiredProp(
          'reward_type',
          t.tsUnionType([
            t.tsLiteralType(t.stringLiteral('limit_credit')),
            t.tsLiteralType(t.stringLiteral('meter_credit'))
          ])
        ),
        'Type of reward: limit_credit (grants limit credits) or meter_credit (grants meter credits).'
      ),
      addJSDoc(
        requiredProp('target_name', t.tsStringKeyword()),
        'Target limit name or meter slug for the credit grant.'
      ),
      addJSDoc(
        requiredProp('amount', t.tsNumberKeyword()),
        'Number of credits to grant.'
      ),
      addJSDoc(
        optionalProp('credit_type', t.tsStringKeyword()),
        'Credit type: permanent, expiring, etc. Defaults to "permanent".'
      )
    ]),
    'A reward entry within a blueprint achievement. Defines credits granted when the achievement is earned.'
  );
}

function buildBlueprintAchievement(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintAchievement', [
      addJSDoc(
        requiredProp('name', t.tsStringKeyword()),
        'Unique name for the achievement level.'
      ),
      addJSDoc(
        optionalProp('description', t.tsStringKeyword()),
        'Human-readable description of this achievement.'
      ),
      addJSDoc(
        optionalProp('priority', t.tsNumberKeyword()),
        'Display ordering priority; lower values appear first. Defaults to 100.'
      ),
      addJSDoc(
        requiredProp(
          'requirements',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintAchievementRequirement'))
          )
        ),
        'Requirements that must be met to earn this achievement.'
      ),
      addJSDoc(
        optionalProp(
          'rewards',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintAchievementReward'))
          )
        ),
        'Rewards granted when the achievement is earned.'
      ),
      addJSDoc(
        optionalProp('entity_prefix', t.tsStringKeyword()),
        'Entity prefix to scope this achievement to (e.g., "org", "app"). Used to resolve the correct events_module. Defaults to "app".'
      )
    ]),
    'An achievement entry for the blueprint achievements[] section. Creates a level with requirements and optional rewards in the events_module. Requires events_module to be provisioned (e.g., via entity_types[].has_levels = true or modules includes events_module).'
  );
}

// ---------------------------------------------------------------------------
// Module config types (namespace, function, agent, graph)
// ---------------------------------------------------------------------------

/**
 * Build the BlueprintNamespaceConfig interface.
 *
 * Matches the jsonb shape accepted by namespaces on entity_type_provision
 * and the top-level definition.namespaces[] array in construct_blueprint().
 */
function buildBlueprintNamespaceConfig(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintNamespaceConfig', [
      addJSDoc(
        optionalProp(
          'scope',
          t.tsUnionType([
            t.tsLiteralType(t.stringLiteral('app')),
            t.tsLiteralType(t.stringLiteral('org'))
          ])
        ),
        'Namespace scope. "app" (default) creates app-level namespaces (membership_type = NULL). "org" creates per-org namespaces. Only used at the top level of a blueprint definition — entity-scoped namespaces inherit scope from the entity type.'
      ),
      addJSDoc(
        optionalProp('key', t.tsStringKeyword()),
        'Module discriminator for multi-module namespaces. Defaults to "default" (omitted from table names). Non-default keys appear as an infix: {prefix}_{key}_namespaces.'
      ),
      addJSDoc(
        optionalProp(
          'policies',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintPolicy')))
        ),
        'RLS policy overrides for the namespaces table. NULL = apply defaults from apply_namespace_security().'
      ),
      addJSDoc(
        optionalProp(
          'provisions',
          t.tsTypeLiteral([
            optionalProp(
              'namespaces',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'namespace_events',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            )
          ])
        ),
        'Per-table overrides for namespace tables. Each key targets a specific table (namespaces, namespace_events) and uses the same shape as table_provision: { nodes, fields, grants, use_rls, policies }. Fanned out to secure_table_provision.'
      )
    ]),
    'Namespace module configuration. When used at the top level of a blueprint, the scope field controls whether namespaces are app-level ("app", default) or org-level ("org"). When used inside entity_types[], scope is inherited from the entity type. Provisions a namespaces table with computed-name proxy, rename trigger, and entity-scoped RLS.'
  );
}

/**
 * Build the BlueprintFunctionConfig interface.
 *
 * Matches the jsonb shape accepted by functions on entity_type_provision
 * and the top-level definition.functions[] array in construct_blueprint().
 */
function buildBlueprintFunctionConfig(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintFunctionConfig', [
      addJSDoc(
        optionalProp(
          'scope',
          t.tsUnionType([
            t.tsLiteralType(t.stringLiteral('app')),
            t.tsLiteralType(t.stringLiteral('org'))
          ])
        ),
        'Function scope. "app" (default) creates app-level functions (membership_type = NULL). "org" creates per-org functions. Only used at the top level of a blueprint definition — entity-scoped functions inherit scope from the entity type.'
      ),
      addJSDoc(
        optionalProp('key', t.tsStringKeyword()),
        'Module discriminator for multi-module functions. Defaults to "default" (omitted from table names). Non-default keys appear as an infix: {prefix}_{key}_function_definitions.'
      ),
      addJSDoc(
        optionalProp(
          'policies',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintPolicy')))
        ),
        'RLS policy overrides for the function tables. NULL = apply defaults from apply_function_security().'
      ),
      addJSDoc(
        optionalProp(
          'provisions',
          t.tsTypeLiteral([
            optionalProp(
              'definitions',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'invocations',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'execution_logs',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            )
          ])
        ),
        'Per-table overrides for function tables. Each key targets a specific table (definitions, invocations, execution_logs) and uses the same shape as table_provision: { nodes, fields, grants, use_rls, policies }. Fanned out to secure_table_provision.'
      )
    ]),
    'Function module configuration. When used at the top level of a blueprint, the scope field controls whether functions are app-level ("app", default) or org-level ("org"). When used inside entity_types[], scope is inherited from the entity type. Provisions function_definitions, function_invocations (partitioned, 12-month retention), and function_execution_logs tables.'
  );
}

/**
 * Build the BlueprintAgentConfig interface.
 *
 * Matches the jsonb shape accepted by agents on entity_type_provision
 * and the top-level definition.agents[] array in construct_blueprint().
 */
function buildBlueprintAgentConfig(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintAgentConfig', [
      addJSDoc(
        optionalProp(
          'scope',
          t.tsUnionType([
            t.tsLiteralType(t.stringLiteral('app')),
            t.tsLiteralType(t.stringLiteral('org'))
          ])
        ),
        'Agent scope. "app" (default) creates app-level agent tables (membership_type = NULL). "org" creates per-org agent tables. Only used at the top level of a blueprint definition — entity-scoped agents inherit scope from the entity type.'
      ),
      addJSDoc(
        optionalProp('key', t.tsStringKeyword()),
        'Module discriminator for multi-module agents. Defaults to "default" (omitted from table names). Non-default keys appear as an infix: {prefix}_{key}_agent_thread.'
      ),
      addJSDoc(
        optionalProp('api_name', t.tsStringKeyword()),
        'API name for the agent module. Used in GraphQL naming. Defaults to "agent".'
      ),
      addJSDoc(
        optionalProp('has_plans', t.tsBooleanKeyword()),
        'Whether to provision the agent_plan table for workflow plans with ordered tasks and approval gates. When true, tasks belong to plans (plan_id NOT NULL) instead of directly to threads. Defaults to false.'
      ),
      addJSDoc(
        optionalProp('has_resources', t.tsBooleanKeyword()),
        'Whether to provision the unified agent_resource table (skills + knowledge with slug, kind, search, embedding). Standalone flag — also auto-enabled by has_agents. Defaults to false.'
      ),
      addJSDoc(
        optionalProp('has_agents', t.tsBooleanKeyword()),
        'Whether to provision the agent registry (agent table + agent_persona table). Implies has_resources = true. Defaults to false.'
      ),
      addJSDoc(
        optionalProp('has_repository_resources', t.tsBooleanKeyword()),
        'Whether to attach resources to the repositories they apply to, through an agent_resource_repository junction (resource_id, repository_id, priority). Requires resources and a repository module at this same scope — with no repository catalog to point at, the junction is not created. Defaults to false.'
      ),
      addJSDoc(
        optionalProp('has_resource_files', t.tsBooleanKeyword()),
        'Whether to provision agent_resource_file for storage-backed bundled files (references, scripts, assets) attached to agent_resource via DataFileRef. Requires resources and a storage module at this same scope. Defaults to false.'
      ),
      addJSDoc(
        optionalProp('has_runs', t.tsBooleanKeyword()),
        "Whether to provision the agent execution surface: agent_run (one supervised run of a thread — placement, cursor, artifacts), agent_event (that run's append-only transcript, agent session entries stored verbatim, append-only by grant with UNIQUE (run_id, seq)) and agent_run_workspace (the repositories a run works in — zero rows for a chat with no clone, one per repository otherwise, UNIQUE (run_id, repo)). Defaults to false."
      ),
      addJSDoc(
        optionalProp('has_machine_placement', t.tsBooleanKeyword()),
        'Whether to add machine placement to agent_thread: a nullable machine_id (the enrolled machine the thread runs on, a plain pointer with no foreign key) and a nullable agent_mode (embedded or cli, allowed only on a thread that has a machine_id). Defaults to false.'
      ),
      addJSDoc(
        optionalProp('has_participants', t.tsBooleanKeyword()),
        "Whether to provision agent_thread_participant, the agents that take part in a thread besides its own assistant: one row per thread and agent, added and removed by the thread's owner. Requires has_agents. Defaults to false."
      ),
      addJSDoc(
        optionalProp('max_handoffs', t.tsNumberKeyword()),
        'How many times the agents in a new thread may hand a turn to each other before one must answer the user. The owner can change it per thread; 0 turns handoffs off. Read only with has_participants. Defaults to 4.'
      ),
      addJSDoc(
        optionalProp('has_thread_status', t.tsBooleanKeyword()),
        'Whether to provision thread status and status details, with rollup from runs when enabled. Defaults to false.'
      ),
      addJSDoc(
        optionalProp('thread_status', t.tsTypeLiteral([
          optionalProp('read_state', t.tsBooleanKeyword())
        ])),
        'Optional thread status features. Requires has_thread_status. read_state adds private per-actor read state and defaults to false.'
      ),
      addJSDoc(
        optionalProp('has_delegation', t.tsBooleanKeyword()),
        'Whether agents may work across threads: provisions agent_thread_link, two threads of one owner that may message each other, and source_thread_id on agent_message, the thread a message was sent from. A lead agent delegates by writing into a linked thread and reads the result as a message written back into its own. Requires has_agents. Defaults to false.'
      ),
      addJSDoc(
        optionalProp(
          'resources',
          t.tsArrayType(
            t.tsTypeLiteral([
              optionalProp('dimensions', t.tsNumberKeyword()),
              optionalProp('chunk_size', t.tsNumberKeyword()),
              optionalProp('chunk_overlap', t.tsNumberKeyword()),
              optionalProp('chunk_strategy', t.tsUnionType([
                t.tsLiteralType(t.stringLiteral('paragraph')),
                t.tsLiteralType(t.stringLiteral('sentence')),
                t.tsLiteralType(t.stringLiteral('token')),
              ])),
              optionalProp('embedding_model', t.tsStringKeyword()),
              optionalProp('embedding_provider', t.tsStringKeyword()),
              optionalProp('search_indexes', t.tsArrayType(t.tsStringKeyword())),
            ])
          )
        ),
        'Resource configuration array. First element configures the agent_resource table: vector dimensions (default 768), chunk_size (default 1000), chunk_strategy (default "paragraph"), chunk_overlap (default 200), embedding_model, embedding_provider, search_indexes (default ["bm25"]).'
      ),
      addJSDoc(
        optionalProp(
          'policies',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintPolicy')))
        ),
        'RLS policy overrides for the agent tables. NULL = apply defaults from apply_agent_security().'
      ),
      addJSDoc(
        optionalProp(
          'provisions',
          t.tsTypeLiteral([
            optionalProp(
              'thread',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'message',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'task',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'prompt',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'plan',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'resource',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'agent',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'persona',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'run',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'event',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'workspace',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            ),
            optionalProp(
              'thread_read',
              t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
            )
          ])
        ),
        'Per-table overrides for agent tables. Each key targets a specific table and uses the same shape as table_provision: { nodes, fields, grants, use_rls, policies }. Fanned out to secure_table_provision. The thread_read role is reserved; its security cannot be overridden. Overriding `event` replaces the append-only default, so a grant list there can make the transcript mutable; overriding `workspace` replaces its no-delete default.'
      )
    ]),
    'Agent module configuration. When used at the top level of a blueprint, the scope field controls whether agents are app-level ("app", default) or org-level ("org"). When used inside entity_types[], scope is inherited from the entity type. Provisions thread, message, task, prompt tables. has_resources adds unified agent_resource (skills + knowledge). has_agents adds agent registry + personas (implies has_resources).'
  );
}

/**
 * Build the BlueprintGraphConfig interface.
 *
 * Matches the jsonb shape accepted by graphs on entity_type_provision.
 * Graph module requires a merkle_store_module_id dependency, so
 * entity_type_provision only registers capabilities. The graph module itself
 * must be provisioned separately with the merkle store dependency resolved.
 */
function buildBlueprintGraphConfig(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintGraphConfig', [
      addJSDoc(
        optionalProp('key', t.tsStringKeyword()),
        'Module discriminator for multi-module graphs. Defaults to "default".'
      ),
      addJSDoc(
        optionalProp(
          'policies',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintPolicy')))
        ),
        'RLS policy overrides for the graph tables. NULL = apply defaults from apply_graph_security().'
      )
    ]),
    'Graph module configuration. Presence triggers capability registration (manage_graphs, execute_graphs). The graph module requires a merkle_store_module_id dependency, so entity_type_provision only registers capabilities here — the graph module itself must be provisioned separately.'
  );
}

function buildBlueprintEntityTableProvision(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintEntityTableProvision', [
      addJSDoc(
        optionalProp('use_rls', t.tsBooleanKeyword()),
        'Whether to enable RLS on the entity table. Forwarded to secure_table_provision. Defaults to true.'
      ),
      addJSDoc(
        optionalProp(
          'nodes',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintNode')))
        ),
        'Node objects applied to the entity table for field creation (e.g., DataTimestamps, DataPeoplestamps). Forwarded to secure_table_provision as-is.'
      ),
      addJSDoc(
        optionalProp(
          'fields',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintField')))
        ),
        'Custom fields (columns) to add to the entity table. Forwarded to secure_table_provision as-is.'
      ),
      addJSDoc(
        optionalProp(
          'grants',
          t.tsArrayType(
            t.tsTypeLiteral([
              requiredProp('roles', t.tsArrayType(t.tsStringKeyword())),
              requiredProp('privileges', t.tsArrayType(t.tsUnknownKeyword()))
            ])
          )
        ),
        'Unified grant objects for the entity table. Each entry is { roles: string[], privileges: unknown[] } where privileges are [verb, columns] tuples. Forwarded to secure_table_provision as-is. Defaults to [].'
      ),
      addJSDoc(
        optionalProp(
          'policies',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintPolicy')))
        ),
        'RLS policies for the entity table. When present, these policies fully replace the five default entity-table policies (is_visible becomes a no-op).'
      )
    ]),
    'Override object for the entity table created by a BlueprintEntityType. Shape mirrors BlueprintTable / secure_table_provision vocabulary. When supplied, policies[] replaces the default entity-table policies entirely.'
  );
}

function buildBlueprintEntityType(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintEntityType', [
      addJSDoc(
        optionalProp('name', t.tsStringKeyword()),
        'Entity type name (e.g., "data_room", "channel", "department"). Required when creating a new entity type. Omit when extending an existing entity type (e.g., prefix: "org") — the entry will add storage/config to the existing type without creating a new one.'
      ),
      addJSDoc(
        requiredProp('prefix', t.tsStringKeyword()),
        'Short prefix for generated objects (e.g., "dr", "ch", "dept"). Used in table/trigger naming.'
      ),
      addJSDoc(
        optionalProp('description', t.tsStringKeyword()),
        'Human-readable description of this entity type.'
      ),
      addJSDoc(
        optionalProp('parent_entity', t.tsStringKeyword()),
        'Parent entity type name. Defaults to "org".'
      ),
      addJSDoc(
        optionalProp('table_name', t.tsStringKeyword()),
        'Custom table name for the entity table. Defaults to name-derived convention.'
      ),
      addJSDoc(
        optionalProp('is_visible', t.tsBooleanKeyword()),
        'Whether parent-entity members can see child entities via the default parent_member SELECT policy. Gates one of the five default policies. No-op when table_provision is supplied. Defaults to true.'
      ),
      addJSDoc(
        optionalProp('has_limits', t.tsBooleanKeyword()),
        'Whether to provision a limits module for this entity type. Defaults to false.'
      ),
      addJSDoc(
        optionalProp('has_profiles', t.tsBooleanKeyword()),
        'Whether to provision a profiles module for this entity type. Defaults to false. A membership may hold any number of profiles: the {prefix}_membership_profiles assignment table holds every profile it holds and the membership mask is granted | bit_or(held profile masks).'
      ),
      addJSDoc(
        optionalProp('has_levels', t.tsBooleanKeyword()),
        'Whether to provision a levels module for this entity type. Defaults to false.'
      ),

      addJSDoc(
        optionalProp('has_invites', t.tsBooleanKeyword()),
        'Whether to provision entity-scoped invite tables ({prefix}_invites, {prefix}_claimed_invites) and a submit_{prefix}_invite_code() function. Defaults to false.'
      ),
      addJSDoc(
        optionalProp('has_invite_achievements', t.tsBooleanKeyword()),
        "Whether to auto-attach an EventTracker to the claimed_invites table for invite-based achievements. Requires has_invites=true AND has_levels=true. When true, records 'invite_claimed' events credited to the sender (inviter) on each claimed invite. Defaults to false."
      ),
      addJSDoc(
        optionalProp('skip_entity_policies', t.tsBooleanKeyword()),
        'Escape hatch: when true AND table_provision is NULL, zero policies are provisioned on the entity table. Defaults to false.'
      ),
      addJSDoc(
        optionalProp(
          'table_provision',
          t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
        ),
        'Override for the entity table. Shape mirrors BlueprintTable / secure_table_provision vocabulary. When supplied, its policies[] replaces the five default entity-table policies; is_visible becomes a no-op. When NULL (default), the five default policies are applied (gated by is_visible).'
      ),
      addJSDoc(
        optionalProp(
          'storage',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintStorageConfig'))
          )
        ),
        'Storage module configuration array. Presence triggers provisioning (same inference model as namespaces, functions, agents). Each entry provisions a separate storage module with its own tables, RLS, and settings. Each entry may specify a key for multi-module support (defaults to "default").'
      ),
      addJSDoc(
        optionalProp(
          'namespaces',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintNamespaceConfig'))
          )
        ),
        'Namespace module configuration array. Presence triggers provisioning. Each entry provisions a namespace_module with its own tables, computed-name proxy, and entity-scoped RLS. Registers manage_namespaces capability bit. "[{}]" = provision one default namespace module.'
      ),
      addJSDoc(
        optionalProp(
          'functions',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintFunctionConfig'))
          )
        ),
        'Function module configuration array. Presence triggers provisioning. Each entry provisions function_definitions, function_invocations (partitioned), and function_execution_logs tables. Registers manage_functions + invoke_functions capability bits. "[{}]" = provision one default function module.'
      ),
      addJSDoc(
        optionalProp(
          'agents',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintAgentConfig'))
          )
        ),
        'Agent module configuration array. Presence triggers provisioning. Each entry provisions thread, message, task, prompt tables (and optionally knowledge with vector embeddings). "[{}]" = provision one default agent module.'
      ),
      addJSDoc(
        optionalProp(
          'capabilities',
          t.tsArrayType(
            t.tsTypeLiteral([
              addJSDoc(requiredProp('name', t.tsStringKeyword()), 'Capability name, unique within the entity type (e.g. "see_pricing", "approve_invoices").'),
              addJSDoc(optionalProp('description', t.tsStringKeyword()), 'What holding the capability allows.')
            ])
          )
        ),
        'Custom capabilities to register on this entity type, beside the built-in and module ones. Each gets the next free bit in the entity type\'s capability mask, so AuthzEntityMembership and DataCapabilities can name it and a membership or profile can grant it.'
      ),
      addJSDoc(
        optionalProp(
          'graphs',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintGraphConfig'))
          )
        ),
        'Graph module configuration array. Presence triggers capability registration (manage_graphs, execute_graphs). Graph module requires a merkle_store_module_id dependency, so entity_type_provision only registers capabilities here. "[{}]" = register default graph capabilities.'
      )
    ]),
    'An entity type entry for Phase 0 of construct_blueprint(). When name is provided, provisions a new entity type with its own entity table, membership modules, and security policies via entity_type_provision. When name is omitted and only prefix is given, extends an existing entity type (e.g., the built-in "org") with additional capabilities like storage — without creating a new entity type.'
  );
}

function buildBlueprintTable(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintTable', [
      addJSDoc(
        optionalProp('table_name', t.tsStringKeyword()),
        'The PostgreSQL table name to create. Required unless the entry carries a module reference instead.'
      ),
      addJSDoc(
        optionalProp('schema_name', t.tsStringKeyword()),
        'Optional schema name (falls back to top-level default).'
      ),
      addJSDoc(
        optionalProp(
          'module',
          t.tsUnionType([
            t.tsTypeReference(t.identifier('BlueprintModuleTableRef')),
            t.tsTypeReference(t.identifier('BlueprintModuleInstallRef'))
          ])
        ),
        'Attach this entry to a table an installed module generated instead of naming one, e.g. { type: "agent", scope: "org", table: "message" }. Mutually exclusive with table_name/schema_name. An entry carrying provisions names the install alone and leaves out table, since the provisions keys name the tables.'
      ),
      addJSDoc(
        optionalProp(
          'provisions',
          recordType(
            t.tsStringKeyword(),
            t.tsTypeReference(t.identifier('BlueprintEntityTableProvision'))
          )
        ),
        'Provision security onto the tables the referenced module generated, keyed by the module\'s own table keys (e.g. { registries: { policies: [...] } } for an image module). Requires a module reference without "table", since the keys name the tables. Each entry takes ownership of the security it declares: the grants/policies given become that table\'s whole set, replacing what the module installed — unlike this entry\'s own policies[]/grants[], which layer onto one table.'
      ),
      addJSDoc(
        optionalProp(
          'nodes',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintNode')))
        ),
        "Array of node type entries that define the table's behavior. Omitted by an entry that only carries provisions or only attaches policies to a module table."
      ),
      addJSDoc(
        optionalProp(
          'fields',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintField')))
        ),
        'Custom fields (columns) to add to the table.'
      ),
      addJSDoc(
        optionalProp(
          'policies',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintPolicy')))
        ),
        'RLS policies for this table.'
      ),
      addJSDoc(
        optionalProp(
          'grants',
          t.tsArrayType(
            t.tsTypeLiteral([
              requiredProp('roles', t.tsArrayType(t.tsStringKeyword())),
              requiredProp('privileges', t.tsArrayType(t.tsUnknownKeyword()))
            ])
          )
        ),
        'Unified grant objects. Each entry is { roles: string[], privileges: unknown[] } where privileges are [verb, columns] tuples (e.g. [["select","*"]]). Enables per-role targeting. Defaults to [].'
      ),
      addJSDoc(
        optionalProp('use_rls', t.tsBooleanKeyword()),
        'Whether to enable RLS on this table. Defaults to true.'
      ),
      addJSDoc(
        optionalProp(
          'indexes',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintTableIndex')))
        ),
        'Table-level indexes (table_name inherited from parent).'
      ),
      addJSDoc(
        optionalProp(
          'full_text_searches',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintTableFullTextSearch')))
        ),
        'Table-level full-text search configurations (table_name inherited from parent).'
      ),
      addJSDoc(
        optionalProp(
          'unique_constraints',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintTableUniqueConstraint')))
        ),
        'Table-level unique constraints (table_name inherited from parent).'
      ),
      addJSDoc(
        optionalProp(
          'check_constraints',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintTableCheckConstraint')))
        ),
        'Table-level CHECK constraints (table_name inherited from parent).'
      )
    ]),
    'A table definition within a blueprint.'
  );
}

function buildBlueprintDefinition(): t.ExportNamedDeclaration {
  return addJSDoc(
    exportInterface('BlueprintDefinition', [
      addJSDoc(
        requiredProp(
          'tables',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintTable')))
        ),
        'Tables to create.'
      ),
      addJSDoc(
        optionalProp(
          'relations',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintRelation')))
        ),
        'Relations between tables.'
      ),
      addJSDoc(
        optionalProp(
          'indexes',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintIndex')))
        ),
        'Indexes on table columns.'
      ),
      addJSDoc(
        optionalProp(
          'full_text_searches',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintFullTextSearch'))
          )
        ),
        'Full-text search configurations.'
      ),
      addJSDoc(
        optionalProp(
          'unique_constraints',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintUniqueConstraint'))
          )
        ),
        'Unique constraints on table columns.'
      ),
      addJSDoc(
        optionalProp(
          'check_constraints',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintCheckConstraint'))
          )
        ),
        'CHECK constraints on table columns.'
      ),
      addJSDoc(
        optionalProp(
          'views',
          t.tsArrayType(t.tsTypeReference(t.identifier('BlueprintView')))
        ),
        'Read-only views over the blueprint\'s tables, created after every table, relation and constraint.'
      ),
      addJSDoc(
        optionalProp(
          'entity_types',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintEntityType'))
          )
        ),
        'Entity types to provision in Phase 0 (before tables). Each entry creates an entity table with membership modules and security.'
      ),
      addJSDoc(
        optionalProp(
          'storage',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintStorageConfig'))
          )
        ),
        'Top-level storage configuration array. Each entry has an optional scope ("app" or "org"). App-scoped (default) creates storage_module with membership_type = NULL. Org-scoped creates per-org/user storage with owner_id and AFTER INSERT bucket seeding. When infra is installed, a private "functions" bucket is auto-injected into org-scoped entries. For child entity type storage, use entity_types[].storage instead.'
      ),
      addJSDoc(
        optionalProp(
          'achievements',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintAchievement'))
          )
        ),
        'Achievement definitions. Each entry creates a level with requirements and optional rewards in the events_module. Requires events_module to be provisioned (e.g., via entity_types[].has_levels = true or modules includes events_module).'
      ),
      addJSDoc(
        optionalProp(
          'namespaces',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintNamespaceConfig'))
          )
        ),
        'Top-level namespace configuration array (Phase 0.6). Each entry has an optional scope ("app" or "org"). App-scoped (default) creates namespace_module with membership_type = NULL. Org-scoped creates per-org namespaces. For entity-scoped namespaces, use entity_types[].namespaces instead.'
      ),
      addJSDoc(
        optionalProp(
          'functions',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintFunctionConfig'))
          )
        ),
        'Top-level function configuration array (Phase 0.6). Each entry has an optional scope ("app" or "org"). App-scoped (default) creates function_module with membership_type = NULL. Org-scoped creates per-org functions. For entity-scoped functions, use entity_types[].functions instead.'
      ),
      addJSDoc(
        optionalProp(
          'agents',
          t.tsArrayType(
            t.tsTypeReference(t.identifier('BlueprintAgentConfig'))
          )
        ),
        'Top-level agent configuration array (Phase 0.6). Each entry has an optional scope ("app" or "org"). App-scoped (default) creates agent_module with membership_type = NULL. Org-scoped creates per-org agents. For entity-scoped agents, use entity_types[].agents instead.'
      )
    ]),
    'The complete blueprint definition -- the JSONB shape accepted by construct_blueprint().'
  );
}

// ---------------------------------------------------------------------------
// JSON Schema for a blueprint definition. The structural types above are the
// one description: their AST is turned into JSON Schema, and each node's data
// is its parameter_schema in the form a caller writes it.
// ---------------------------------------------------------------------------

type Json = { [key: string]: unknown };

const refTo = (name: string): Json => ({ $ref: `#/$defs/${name}` });

function jsDocOf(node: t.Node): string | undefined {
  const block = node.leadingComments?.find((comment) => comment.type === 'CommentBlock');
  return block ? block.value.replace(/^\*\s*/, '').trim() : undefined;
}

const withDoc = (schema: Json, node: t.Node): Json => (jsDocOf(node) ? { ...schema, description: jsDocOf(node) } : schema);

const FIELD_TYPE_SCHEMA: Json = {
  type: 'object',
  description: 'A structured PostgreSQL type, e.g. { name: "text" } or { name: "numeric", args: [10, 2] }.',
  properties: {
    name: { type: 'string', description: 'Type name.' },
    schema: { type: 'string', description: 'Schema qualifier.' },
    args: { type: 'array', items: { type: ['string', 'number', 'boolean'] }, description: 'Type arguments.' },
    array_dimensions: { type: 'integer', description: 'Number of array dimensions: 1 is text[].' },
    range: { type: 'array', items: { type: 'string' }, maxItems: 2, description: 'Interval field range, e.g. ["day", "second"].' }
  },
  required: ['name']
};

const FIELD_DEFAULT_SCHEMA: Json = {
  type: 'object',
  description: 'A structured default expression, e.g. { value: false }, { function: "now" } or { value: {}, cast: { name: "jsonb" } }.',
  properties: {
    value: { description: 'Literal value.' },
    function: { type: 'string', description: 'Function name.' },
    schema: { type: 'string', description: 'Schema qualifier of the function.' },
    args: { type: 'array', items: { anyOf: [{ type: ['string', 'number', 'boolean', 'null'] }, refTo('FieldDefault')] }, description: 'Function arguments.' },
    cast: refTo('FieldType'),
    operator: { type: 'string', description: 'Binary operator, e.g. "+".' },
    left: refTo('FieldDefault'),
    right: refTo('FieldDefault'),
    sql_keyword: { type: 'string', description: 'SQL keyword, e.g. "CURRENT_TIMESTAMP".' }
  }
};

const CODEGEN_REFS: Record<string, string> = { FieldType: 'FieldType', FieldDefault: 'FieldDefault', TriggerCondition: 'TriggerCondition' };

// One node's data as a caller writes it: keys the backend writes are left out, an Authz expression points at
// AuthzExpression, a hand-typed property points at its def, and the node's own $defs move to the root.
function nodeDataSchema(schema: JSONSchema, hoisted: Map<string, Json>): Json {
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== 'object') return value;
    const node = value as JSONSchema;
    if (node.format === 'authz-expression') return node.description ? { ...refTo('AuthzExpression'), description: node.description } : refTo('AuthzExpression');
    const codegen = node['x-codegen-type'] as string | undefined;
    if (codegen) {
      const parts = codegen.split('|').map((part) => part.trim()).map((part) =>
        part.endsWith('[]') ? { type: 'array', items: refTo(CODEGEN_REFS[part.slice(0, -2)]) } : refTo(CODEGEN_REFS[part])
      );
      return { ...(parts.length === 1 ? parts[0] : { anyOf: parts }), ...(node.description ? { description: node.description } : {}) };
    }
    const out: Json = {};
    for (const [key, inner] of Object.entries(node)) {
      if (key === '$defs') {
        for (const [name, def] of Object.entries(inner as Record<string, JSONSchema>)) {
          const converted = walk(def) as Json;
          if (hoisted.has(name) && JSON.stringify(hoisted.get(name)) !== JSON.stringify(converted)) {
            throw new Error(`blueprint JSON Schema: two node schemas define $defs.${name} differently; give one of them another name.`);
          }
          hoisted.set(name, converted);
        }
      } else if (key === 'properties') {
        out.properties = Object.fromEntries(
          Object.entries(inner as Record<string, JSONSchema>).filter(([, property]) => !property.readOnly).map(([name, property]) => [name, walk(property)])
        );
      } else {
        out[key] = walk(inner);
      }
    }
    return out;
  };
  return walk(schema) as Json;
}

function tsTypeSchema(type: t.TSType): Json {
  if (t.isTSStringKeyword(type)) return { type: 'string' };
  if (t.isTSNumberKeyword(type)) return { type: 'number' };
  if (t.isTSBooleanKeyword(type)) return { type: 'boolean' };
  if (t.isTSNullKeyword(type)) return { type: 'null' };
  if (t.isTSUnknownKeyword(type) || t.isTSAnyKeyword(type)) return {};
  if (t.isTSNeverKeyword(type)) return { not: {} };
  if (t.isTSLiteralType(type) && (t.isStringLiteral(type.literal) || t.isBooleanLiteral(type.literal) || t.isNumericLiteral(type.literal))) {
    return { const: type.literal.value };
  }
  if (t.isTSArrayType(type)) return { type: 'array', items: tsTypeSchema(type.elementType) };
  if (t.isTSTypeLiteral(type)) return membersSchema(type.members);
  if (t.isTSIntersectionType(type)) return { allOf: type.types.map(tsTypeSchema) };
  if (t.isTSUnionType(type)) {
    const literals = type.types.filter((member): member is t.TSLiteralType => t.isTSLiteralType(member) && t.isStringLiteral(member.literal));
    if (literals.length === type.types.length) return { enum: literals.map((member) => (member.literal as t.StringLiteral).value) };
    const tagged = type.types.map(typeTag);
    if (tagged.every(Boolean)) {
      return byType({ type: 'object', properties: {} }, type.types.map((member, i) => ({ name: tagged[i], then: membersSchema((member as t.TSTypeLiteral).members) })));
    }
    return { anyOf: type.types.map(tsTypeSchema) };
  }
  if (t.isTSIndexedAccessType(type) && t.isTSLiteralType(type.indexType) && t.isStringLiteral(type.indexType.literal)) {
    return (nodeParams(type.objectType).properties as Json)[type.indexType.literal.value] as Json;
  }
  if (t.isTSTypeReference(type) && t.isIdentifier(type.typeName)) {
    const params = type.typeParameters?.params ?? [];
    if (type.typeName.name === 'Record') return { type: 'object', additionalProperties: tsTypeSchema(params[1]) };
    // The parameter schemas allow no null, so NonNullable leaves them as they are.
    if (type.typeName.name === 'NonNullable') return tsTypeSchema(params[0]);
    if (type.typeName.name === 'Omit') {
      const omitted = (tsTypeSchema(params[1]).enum as string[]) ?? [tsTypeSchema(params[1]).const as string];
      const schema = nodeParams(params[0]);
      return {
        ...schema,
        properties: Object.fromEntries(Object.entries(schema.properties as Json).filter(([key]) => !omitted.includes(key))),
        ...(schema.required ? { required: (schema.required as string[]).filter((key) => !omitted.includes(key)) } : {})
      };
    }
    return refTo(type.typeName.name);
  }
  throw new Error(`blueprint JSON Schema: no rule turns the TS type ${type.type} into JSON Schema; add one to tsTypeSchema.`);
}

// A node's parameters as a caller writes them, for Omit<...Params> and ...Params['key'] in the structural types.
function nodeParams(type: t.TSType): Json {
  const name = t.isTSTypeReference(type) && t.isIdentifier(type.typeName) ? type.typeName.name : undefined;
  const node = allNodeTypes.find((nt) => `${nt.name}Params` === name);
  if (!node) {
    throw new Error(`blueprint JSON Schema: ${name ?? type.type} is not a node's parameters; Omit and indexed access are turned into JSON Schema for node parameters only.`);
  }
  return nodeDataSchema(node.parameter_schema, new Map());
}

// The `$type` literal of an object type, which makes a union of them a union keyed by `$type`.
function typeTag(type: t.TSType): string | undefined {
  if (!t.isTSTypeLiteral(type)) return undefined;
  const tag = type.members.find((member) => t.isTSPropertySignature(member) && t.isIdentifier(member.key) && member.key.name === '$type') as t.TSPropertySignature | undefined;
  const literal = tag?.typeAnnotation?.typeAnnotation;
  return t.isTSLiteralType(literal) && t.isStringLiteral(literal.literal) ? literal.literal.value : undefined;
}

function membersSchema(members: t.TSTypeElement[]): Json {
  const properties: Json = {};
  const required: string[] = [];
  for (const member of members) {
    if (!t.isTSPropertySignature(member) || !(t.isIdentifier(member.key) || t.isStringLiteral(member.key))) {
      throw new Error('blueprint JSON Schema: a structural type has a member that is not a named property; only properties turn into JSON Schema.');
    }
    const name = t.isIdentifier(member.key) ? member.key.name : member.key.value;
    properties[name] = withDoc(tsTypeSchema(member.typeAnnotation.typeAnnotation), member);
    if (!member.optional) required.push(name);
  }
  return { type: 'object', properties, ...(required.length ? { required } : {}) };
}

// Entries keyed by `$type`: the type names one of `branches`, and its branch applies.
function byType(base: Json, branches: Array<{ name: string; then: Json }>): Json {
  const properties = (base.properties ?? {}) as Json;
  return {
    ...base,
    required: [...new Set(['$type', ...((base.required as string[]) ?? [])])],
    properties: { ...properties, $type: { enum: branches.map((branch) => branch.name) } },
    allOf: [
      ...((base.allOf ?? []) as Json[]),
      ...branches.map((branch) => ({ if: { properties: { $type: { const: branch.name } }, required: ['$type'] }, then: branch.then }))
    ]
  };
}

function needsNodeData(node: NodeTypeDefinition): boolean {
  return (node.parameter_schema.required ?? []).some((key) => {
    const property = node.parameter_schema.properties?.[key];
    return !property?.readOnly && property?.default === undefined;
  });
}

function nodeDataBranches(nodes: NodeTypeDefinition[]): Array<{ name: string; then: Json }> {
  return nodes.map((nt) => ({
    name: nt.name,
    then: { properties: { data: refTo(`${nt.name}Params`) }, ...(needsNodeData(nt) ? { required: ['data'] } : {}) }
  }));
}

function nodeEntrySchema(dataNodes: NodeTypeDefinition[]): Json {
  return byType(
    { type: 'object', properties: { data: { type: 'object' } }, additionalProperties: false },
    nodeDataBranches(dataNodes)
  );
}

// The privileges a policy takes, in any letter case, as the backend reads them.
const PRIVILEGE_PATTERN = '^([Ss][Ee][Ll][Ee][Cc][Tt]|[Ii][Nn][Ss][Ee][Rr][Tt]|[Uu][Pp][Dd][Aa][Tt][Ee]|[Dd][Ee][Ll][Ee][Tt][Ee])$';

function policySchemas(authzNodes: NodeTypeDefinition[]): Record<string, Json> {
  const data = nodeDataBranches(authzNodes);
  return {
    BlueprintPolicyWithCheck: byType({ type: 'object', properties: { data: { type: 'object' } }, additionalProperties: false }, data),
    BlueprintPolicy: {
      ...byType(
        {
          type: 'object',
          properties: {
            privileges: { type: 'array', minItems: 1, items: { type: 'string', pattern: PRIVILEGE_PATTERN } },
            permissive: { type: 'boolean' },
            policy_role: { type: 'string' },
            policy_name: { type: 'string' },
            data: { type: 'object' },
            with_check: refTo('BlueprintPolicyWithCheck')
          },
          additionalProperties: false
        },
        data
      ),
      description: 'An RLS policy entry for a blueprint table. A with_check override applies to UPDATE only.',
      if: { required: ['with_check'] },
      then: { required: ['privileges'], properties: { privileges: { items: { type: 'string', pattern: '^[Uu][Pp][Dd][Aa][Tt][Ee]$' } } } }
    }
  };
}

function namedOrModuleTarget(name: string, schema: string, module: string): Json {
  return {
    oneOf: [
      { required: [name], not: { required: [module] } },
      { required: [module], not: { anyOf: [{ required: [name] }, { required: [schema] }] } }
    ]
  };
}

function tableTargetSchema(): Json {
  return {
    ...namedOrModuleTarget('table_name', 'schema_name', 'module'),
    if: { required: ['provisions'] },
    then: {
      required: ['module'],
      not: { anyOf: ['policies', 'grants', 'nodes', 'fields'].map((key) => ({ required: [key] })) },
      properties: {
        module: { not: { required: ['table'] } },
        provisions: { minProperties: 1 }
      }
    },
    else: { properties: { module: refTo('BlueprintModuleTableRef') } }
  };
}

function relationSchema(relationNodes: NodeTypeDefinition[]): Json {
  const ends: Json = {
    source_table: { type: 'string' },
    target_table: { type: 'string' },
    source_schema: { type: 'string' },
    target_schema: { type: 'string' },
    source_module: refTo('BlueprintModuleTableRef'),
    target_module: refTo('BlueprintModuleTableRef')
  };
  return byType(
    {
      type: 'object',
      description: 'A relation entry in a blueprint definition.',
      properties: ends,
      allOf: ['source', 'target'].map((end) => namedOrModuleTarget(`${end}_table`, `${end}_schema`, `${end}_module`))
    },
    relationNodes.map((nt) => {
      const params = nodeDataSchema(nt.parameter_schema, new Map());
      const spatial = nt.name === 'RelationSpatial';
      const resolved = ['source_table_id', 'target_table_id', 'source_field_id', 'target_field_id'];
      const required = ((params.required ?? []) as string[]).filter((key) => !resolved.includes(key));
      if (spatial) required.push('source_field', 'target_field');
      return {
        name: nt.name,
        then: {
          properties: {
            ...(params.properties as Json),
            ...(spatial ? { source_field: { type: 'string' }, target_field: { type: 'string' } } : {}),
            ...(nt.name === 'RelationManyToMany' ? { policies: { type: 'array', items: refTo('BlueprintPolicy') } } : {})
          },
          ...(required.length ? { required } : {})
        }
      };
    })
  );
}

// The structural statements stand for themselves; the node unions, the policies and the relations come from the
// node types, so their data is checked against each node's parameter_schema.
function buildBlueprintJsonSchema(statements: t.Statement[], nodeTypes: NodeTypeDefinition[]): Json {
  // Converted when the definition reaches them, so a type it does not use needs no rule here.
  const declared = new Map<string, Json | (() => Json)>();
  for (const statement of statements) {
    if (!t.isExportNamedDeclaration(statement)) continue;
    const declaration = statement.declaration;
    if (t.isTSInterfaceDeclaration(declaration)) {
      declared.set(declaration.id.name, () => {
        const schema = withDoc(membersSchema(declaration.body.body), statement);
        if (declaration.id.name === 'BlueprintTable') return { ...schema, ...tableTargetSchema() };
        if (['BlueprintIndex', 'BlueprintTableIndex'].includes(declaration.id.name)) {
          return {
            ...schema,
            anyOf: [
              { required: ['column'] },
              { required: ['columns'], properties: { columns: { minItems: 1 } } },
              { required: ['index_params'], properties: { index_params: { minItems: 1 } } }
            ]
          };
        }
        return schema;
      });
    }
    if (t.isTSTypeAliasDeclaration(declaration)) declared.set(declaration.id.name, () => withDoc(tsTypeSchema(declaration.typeAnnotation), statement));
  }
  const dataNodes = nodeTypes.filter((nt) => nt.category !== 'relation' && nt.category !== 'view');
  const hoisted = new Map<string, Json>();
  for (const nt of nodeTypes) declared.set(`${nt.name}Params`, { ...nodeDataSchema(nt.parameter_schema, hoisted), description: nt.description });
  for (const [name, def] of hoisted) declared.set(name, def);
  declared.set('AuthzExpression', {
    type: 'object',
    description: AUTHZ_EXPRESSION.description,
    minProperties: 1,
    maxProperties: 1,
    properties: Object.fromEntries(
      EXPRESSION_KEYS.map((key) => [
        key,
        key === 'NOT' ? refTo('AuthzExpression') : ['AND', 'OR'].includes(key) ? { type: 'array', minItems: 1, items: refTo('AuthzExpression') } : refTo(`${key}Params`)
      ])
    ),
    additionalProperties: false
  });
  declared.set('BlueprintNodeShorthand', { enum: dataNodes.filter((nt) => !needsNodeData(nt)).map((nt) => nt.name), description: 'String shorthand -- just the node type name.' });
  declared.set('BlueprintNodeObject', { ...nodeEntrySchema(dataNodes), description: 'Object form -- { $type, data } with typed parameters.' });
  for (const [name, schema] of Object.entries(policySchemas(policyNodeTypes))) declared.set(name, schema);
  declared.set('BlueprintRelation', relationSchema(nodeTypes.filter((nt) => nt.category === 'relation')));
  declared.set('FieldType', FIELD_TYPE_SCHEMA);
  declared.set('FieldDefault', FIELD_DEFAULT_SCHEMA);

  // Only what the definition reaches, in a stable order.
  const defs: Record<string, Json> = {};
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    for (const [key, inner] of Object.entries(value)) {
      if (key === '$ref' && typeof inner === 'string' && inner.startsWith('#/$defs/')) {
        const name = inner.slice('#/$defs/'.length);
        if (defs[name]) continue;
        const entry = declared.get(name);
        if (!entry) throw new Error(`blueprint JSON Schema: "${name}" is referenced but not defined; define it in buildBlueprintJsonSchema.`);
        const def = typeof entry === 'function' ? entry() : entry;
        defs[name] = def;
        visit(def);
      } else if (key !== 'enum' && key !== 'const' && key !== 'default') {
        visit(inner);
      }
    }
  };
  visit(refTo('BlueprintDefinition'));
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'BlueprintDefinition',
    description: defs.BlueprintDefinition.description,
    allOf: [refTo('BlueprintDefinition')],
    $defs: Object.fromEntries(Object.keys(defs).sort().map((name) => [name, defs[name]]))
  };
}

// Where a value is itself a schema, so a repeated one can stand behind a $ref.
const SCHEMA_MAPS = ['properties', 'patternProperties'];
const SCHEMA_LISTS = ['anyOf', 'oneOf', 'allOf'];
const SCHEMA_VALUES = ['items', 'additionalProperties', 'propertyNames', 'contains', 'not', 'if', 'then', 'else'];

const canonical = (value: unknown): string => JSON.stringify(value, (_key, inner) =>
  inner && typeof inner === 'object' && !Array.isArray(inner) ? Object.fromEntries(Object.keys(inner).sort().map((key) => [key, inner[key]])) : inner
);

// Each schema the definition holds, at the place it sits, outermost first.
function eachSubschema(schema: Json, visit: (value: Json, replace: (next: Json) => void) => boolean): void {
  const at = (value: unknown, replace: (next: Json) => void) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    if (visit(value as Json, replace)) eachSubschema(value as Json, visit);
  };
  for (const key of SCHEMA_MAPS) {
    const map = schema[key] as Record<string, unknown> | undefined;
    if (map && typeof map === 'object') for (const name of Object.keys(map)) at(map[name], (next) => (map[name] = next));
  }
  for (const key of SCHEMA_LISTS) {
    const list = schema[key] as unknown[] | undefined;
    if (Array.isArray(list)) list.forEach((item, i) => at(item, (next) => (list[i] = next)));
  }
  for (const key of SCHEMA_VALUES) {
    const value = schema[key];
    if (Array.isArray(value)) value.forEach((item, i) => at(item, (next) => (value[i] = next)));
    else at(value, (next) => (schema[key] = next));
  }
}

// A subschema that appears more than once, and is bigger than a $ref to it, moves to $defs; repeated until none is left.
// One that holds a default keeps its place.
function shareRepeatedSubtrees(schema: Json): Json {
  const out = JSON.parse(JSON.stringify(schema)) as Json;
  const defs = out.$defs as Record<string, Json>;
  const MIN_SIZE = 48;
  for (;;) {
    const roots = Object.values(defs);
    const counts = new Map<string, number>();
    for (const root of roots) {
      eachSubschema(root, (value) => {
        if (value.$ref) return false;
        // A validator fills a default only from a property's own schema, not through a $ref to it.
        if (value.default !== undefined) return true;
        const key = canonical(value);
        counts.set(key, (counts.get(key) ?? 0) + 1);
        return true;
      });
    }
    const shared = new Set([...counts].filter(([key, count]) => count > 1 && key.length >= MIN_SIZE).map(([key]) => key));
    if (shared.size === 0) break;
    for (const root of roots) {
      eachSubschema(root, (value, replace) => {
        const key = canonical(value);
        if (!shared.has(key)) return true;
        const name = `shared-${createHash('sha1').update(key).digest('hex').slice(0, 10)}`;
        defs[name] ??= value;
        replace(refTo(name));
        return false;
      });
    }
  }
  out.$defs = Object.fromEntries(Object.keys(defs).sort().map((name) => [name, defs[name]]));
  return out;
}

function renderBlueprintSchema(schema: Json): string {
  return [
    '// GENERATED FILE \u2014 DO NOT EDIT',
    '//',
    '// Regenerate with:',
    '//   cd packages/node-type-registry && pnpm generate:types',
    '',
    '/* eslint-disable */',
    "import type { JSONSchema } from './types';",
    '',
    '/** JSON Schema (draft-07) of a blueprint definition: the shapes construct_blueprint() reads, with each node\'s data checked against its parameter_schema in the form a caller writes it. */',
    `export const blueprintDefinitionJsonSchema: JSONSchema = ${JSON.stringify(shareRepeatedSubtrees(schema))};`,
    ''
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Section comment helper
// ---------------------------------------------------------------------------

function sectionComment(title: string): t.Statement {
  const empty = t.emptyStatement();
  empty.leadingComments = [
    {
      type: 'CommentBlock',
      value: `*\n * ===========================================================================\n * ${title}\n * ===========================================================================\n `
    } as t.CommentBlock
  ];
  return empty;
}

// ---------------------------------------------------------------------------
// Main generator
// ---------------------------------------------------------------------------

function buildProgram(meta?: MetaTableInfo[]): { types: string; schema: string } {
  const statements: t.Statement[] = [];

  // Group node types by category
  const categories = new Map<string, NodeTypeDefinition[]>();
  for (const nt of allNodeTypes) {
    const list = categories.get(nt.category) ?? [];
    list.push(nt);
    categories.set(nt.category, list);
  }

  const dataNodes = allNodeTypes.filter(
    (nt) => nt.category !== 'relation' && nt.category !== 'view'
  );
  const relationNodes = allNodeTypes.filter(
    (nt) => nt.category === 'relation'
  );

  // -- Shared recursive types (emitted before parameter interfaces) --
  statements.push(sectionComment('Shared recursive types'));
  statements.push(buildTriggerConditionInterface());

  // -- Parameter interfaces grouped by category --
  const categoryOrder = ['billing', 'check', 'data', 'event', 'guard', 'limit', 'limit_enforce', 'limit_track', 'limit_warning', 'search', 'job', 'process', 'authz', 'relation', 'view'];
  for (const cat of categoryOrder) {
    const nts = categories.get(cat);
    if (!nts || nts.length === 0) continue;

    statements.push(
      sectionComment(
        `${cat.charAt(0).toUpperCase() + cat.slice(1)} node type parameters`
      )
    );
    statements.push(...generateParamsInterfaces(nts));
  }

  // -- Structural types (_meta-driven when available, static fallback otherwise) --
  const metaSource = meta
    ? 'Derived from _meta'
    : 'Static fallback (no _meta provided)';
  statements.push(sectionComment(`Structural types — ${metaSource}`));
  statements.push(buildBlueprintFieldProcessing());
  statements.push(buildBlueprintField());
  statements.push(buildBlueprintPolicyWithCheck(policyNodeTypes));
  statements.push(buildBlueprintPolicy(policyNodeTypes, meta));
  statements.push(buildBlueprintFtsSource());
  statements.push(buildBlueprintFullTextSearch());
  statements.push(buildBlueprintTableFullTextSearch());
  statements.push(buildBlueprintIndex());
  statements.push(buildBlueprintTableIndex());
  statements.push(buildBlueprintUniqueConstraint());
  statements.push(buildBlueprintTableUniqueConstraint());
  statements.push(buildBlueprintTableCheckConstraint());
  statements.push(buildBlueprintCheckConstraint());
  statements.push(buildBlueprintView());
  statements.push(buildBlueprintModuleTableRef());
  statements.push(buildBlueprintModuleInstallRef());
  statements.push(buildBlueprintBucketSeed());
  statements.push(buildBlueprintStorageConfig());
  statements.push(buildBlueprintAchievementRequirement());
  statements.push(buildBlueprintAchievementReward());
  statements.push(buildBlueprintAchievement());
  statements.push(buildBlueprintNamespaceConfig());
  statements.push(buildBlueprintFunctionConfig());
  statements.push(buildBlueprintAgentConfig());
  statements.push(buildBlueprintGraphConfig());
  statements.push(buildBlueprintEntityTableProvision());
  statements.push(buildBlueprintEntityType());

  // -- Node types discriminated union --
  statements.push(
    sectionComment(
      'Node types -- discriminated union for nodes[] entries'
    )
  );
  statements.push(...buildNodeTypes(dataNodes));

  // -- Relation types --
  statements.push(sectionComment('Relation types'));
  statements.push(...buildRelationTypes(relationNodes));

  // -- Blueprint table and definition --
  statements.push(sectionComment('Blueprint table and definition'));
  statements.push(buildBlueprintTable());
  statements.push(buildBlueprintDefinition());

  // Build the full AST and render to code
  const program = t.program(statements);
  const file = t.file(program);

  const header = [
    '// GENERATED FILE \u2014 DO NOT EDIT',
    '/* eslint-disable @typescript-eslint/no-empty-object-type */',
    '//',
    '// Regenerate with:',
    '//   cd packages/node-type-registry && pnpm generate:types',
    '//',
    '// These types match the JSONB shape expected by construct_blueprint().',
    '// All field names are snake_case to match the SQL convention.',
    '',
    "import type { FieldDefault, FieldType } from './types';",
    ''
  ].join('\n');

  const output = generate(file, { comments: true, jsescOption: { quotes: 'single' } });
  return { types: header + output.code + '\n', schema: renderBlueprintSchema(buildBlueprintJsonSchema(statements, allNodeTypes)) };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function main() {
  const args = process.argv.slice(2);
  const outdirIdx = args.indexOf('--outdir');
  const outdir =
    outdirIdx !== -1 ? args[outdirIdx + 1] : join(__dirname, '..');

  const metaIdx = args.indexOf('--meta');
  let meta: MetaTableInfo[] | undefined;
  if (metaIdx !== -1 && args[metaIdx + 1]) {
    const metaPath = args[metaIdx + 1];
    console.log(`Reading _meta from ${metaPath}`);
    const raw = readFileSync(metaPath, 'utf-8');
    const parsed = JSON.parse(raw);
    // Accept both { tables: [...] } (GQL query result) and raw [...] (array)
    meta = (Array.isArray(parsed) ? parsed : parsed?.tables ?? parsed?.data?._meta?.tables) as MetaTableInfo[] | undefined;
    if (meta) {
      console.log(`Loaded ${meta.length} tables from _meta`);
    } else {
      console.log('Could not find tables in _meta JSON; using static fallback types');
    }
  } else {
    console.log('No --meta flag; using static fallback types');
  }

  const { types, schema } = buildProgram(meta);
  const filepath = join(outdir, 'blueprint-types.generated.ts');

  if (!existsSync(outdir)) mkdirSync(outdir, { recursive: true });
  writeFileSync(filepath, types);
  writeFileSync(join(outdir, 'blueprint-schema.generated.ts'), schema);

  console.log(`Generated ${filepath} (${allNodeTypes.length} node types)`);
}

main();

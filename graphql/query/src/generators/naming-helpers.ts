/**
 * Server-aware naming helpers for GraphQL query/mutation generation.
 *
 * These functions prefer names already discovered from the GraphQL schema
 * (stored on `table.query` and `table.inflection` by `infer-tables.ts`)
 * and fall back to local inflection when introspection data is unavailable.
 *
 * Back-ported from Dashboard's `packages/data/src/query-generator.ts`.
 */
import { pluralize,toCamelCase, toConstantCase, ucFirst } from 'inflekt';

import type { Table } from '../types/schema';

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Safely normalise a server-provided inflection value.
 * Returns `null` for null, undefined, or whitespace-only strings.
 */
export function normalizeInflectionValue(
  value: string | null | undefined,
): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

// ---------------------------------------------------------------------------
// Plural / Singular
// ---------------------------------------------------------------------------

/**
 * The root list field of a table: the name the server gives (`table.query.all`), or a guess from the type name
 * when it gives none.
 *
 * Example: "ActionGoal" -> "actionGoals", "User" -> "users", "Person" -> "people"
 */
export function toCamelCasePlural(
  tableName: string,
  table?: Table | null,
): string {
  return normalizeInflectionValue(table?.query?.all) ?? guessPlural(tableName);
}

/**
 * The root field that reads one row by its primary key: the name the server gives (`table.query.one`), or a guess
 * from the type name when it gives none.
 */
export function toFindOneQueryName(
  tableName: string,
  table?: Table | null,
): string {
  return normalizeInflectionValue(table?.query?.one) ?? toCamelCase(tableName);
}

/**
 * The field that holds the record in a create input and in the create and update payloads. PostGraphile names it
 * after the type, so it can differ from the root fields: table s3fabcde has the record field "s3Fabcde" and the
 * root field "s3fabcde".
 */
export function toTableFieldName(
  tableName: string,
  table?: Table | null,
): string {
  return (
    normalizeInflectionValue(table?.inflection?.tableFieldName) ??
    toCamelCase(tableName)
  );
}

function guessPlural(tableName: string): string {
  return pluralize(toCamelCase(tableName));
}

// ---------------------------------------------------------------------------
// Mutation names
// ---------------------------------------------------------------------------

export function toCreateMutationName(
  tableName: string,
  table?: Table | null,
): string {
  return (
    normalizeInflectionValue(table?.query?.create) ?? `create${tableName}`
  );
}

export function toUpdateMutationName(
  tableName: string,
  table?: Table | null,
): string {
  return (
    normalizeInflectionValue(table?.query?.update) ?? `update${tableName}`
  );
}

export function toDeleteMutationName(
  tableName: string,
  table?: Table | null,
): string {
  return (
    normalizeInflectionValue(table?.query?.delete) ?? `delete${tableName}`
  );
}

// ---------------------------------------------------------------------------
// Input / type names
// ---------------------------------------------------------------------------

export function toCreateInputTypeName(
  tableName: string,
  table?: Table | null,
): string {
  return (
    normalizeInflectionValue(table?.inflection?.createInputType) ??
    `Create${tableName}Input`
  );
}

// PostGraphile names a mutation's input type after the mutation: updateParcelByCode takes UpdateParcelByCodeInput.
export function toUpdateInputTypeName(
  tableName: string,
  table?: Table | null,
): string {
  return `${ucFirst(toUpdateMutationName(tableName, table))}Input`;
}

export function toDeleteInputTypeName(
  tableName: string,
  table?: Table | null,
): string {
  return `${ucFirst(toDeleteMutationName(tableName, table))}Input`;
}

export function toFilterTypeName(
  tableName: string,
  table?: Table | null,
): string {
  return (
    normalizeInflectionValue(table?.inflection?.filterType) ??
    `${tableName}Filter`
  );
}

// ---------------------------------------------------------------------------
// Patch field name
// ---------------------------------------------------------------------------

/**
 * Resolve PostGraphile patch field name.
 * In v5 this is typically entity-specific: e.g. "userPatch", "contactPatch".
 * Prefers the value discovered from the schema (`table.query.patchFieldName`
 * or `table.inflection.patchField`), falls back to `${tableFieldName}Patch`.
 */
export function toPatchFieldName(
  tableName: string,
  table?: Table | null,
): string {
  // First check the patch field name discovered from UpdateXxxInput
  const introspectedPatch = normalizeInflectionValue(
    table?.query?.patchFieldName,
  );
  if (introspectedPatch) return introspectedPatch;

  // Then check the inflection table
  const explicitPatchField = normalizeInflectionValue(
    table?.inflection?.patchField,
  );
  if (explicitPatchField) return explicitPatchField;

  return `${toTableFieldName(tableName, table)}Patch`;
}

// ---------------------------------------------------------------------------
// OrderBy helpers
// ---------------------------------------------------------------------------

/**
 * Convert camelCase field name to SCREAMING_SNAKE_CASE for PostGraphile
 * orderBy enums.
 *
 * "displayName" -> "DISPLAY_NAME_ASC"
 * "createdAt"   -> "CREATED_AT_DESC"
 * "id"          -> "ID_ASC"
 */
export function toOrderByEnumValue(
  fieldName: string,
  direction: 'asc' | 'desc',
): string {
  const screaming = toConstantCase(fieldName);
  return `${screaming}_${direction.toUpperCase()}`;
}

/**
 * Generate the PostGraphile OrderBy enum type name for a table.
 * Prefers server-provided `table.inflection.orderByType` when available.
 */
export function toOrderByTypeName(
  tableName: string,
  table?: Table | null,
): string {
  if (table?.inflection?.orderByType) return table.inflection.orderByType;
  return `${ucFirst(guessPlural(tableName))}OrderBy`;
}

// ---------------------------------------------------------------------------
// Realtime subscription & append mutation helpers
// ---------------------------------------------------------------------------

/**
 * Resolve the PostGraphile DataRealtime subscription field name for a table:
 * `on<Type>Changed` (e.g. `AgentEvent` -> `onAgentEventChanged`).
 */
export function toRealtimeSubscriptionName(
  tableName: string,
  table?: Table | null,
): string {
  const typeName = normalizeInflectionValue(table?.inflection?.typeName) ?? tableName;
  return `on${ucFirst(typeName)}Changed`;
}

/**
 * Resolve the server-owned append mutation field name for an event table:
 * `<tableFieldName>Append` (e.g. `AgentEvent` -> `agentEventAppend`).
 */
export function toAppendMutationName(
  tableName: string,
  table?: Table | null,
): string {
  return `${toTableFieldName(tableName, table)}Append`;
}

/**
 * Resolve the input type name for a server-owned append mutation:
 * `<Type>AppendInput` (e.g. `AgentEvent` -> `AgentEventAppendInput`).
 */
export function toAppendInputTypeName(
  tableName: string,
  table?: Table | null,
): string {
  const typeName = normalizeInflectionValue(table?.inflection?.typeName) ?? tableName;
  return `${ucFirst(typeName)}AppendInput`;
}

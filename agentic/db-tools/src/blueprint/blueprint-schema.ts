// The blueprint as provision_blueprint takes it, and the one rule shape every access tool takes. The parameter schemas
// stay small: they name the keys, and the registry's blueprint JSON Schema checks a whole definition and each rule
// inside the tool, the way the backend reads them.

import { identifierParam, listed, looseObject, nearestName, strictObject, textParam } from '@agentic-kit/harness';
import { type BlueprintDefinition, blueprintDefinitionJsonSchema, type BlueprintField, type BlueprintTable, type FieldDefault, type FieldType, policyNodeTypes } from 'node-type-registry';
import { z } from 'zod';

import { quoted, type RuleProblem } from '../access/policies';
import { blueprintValidator, jsonCopy } from '../access/rule-check';
import { DEFAULT_FORMS, fixedMomentWord, fixedMomentWords, sqlExpressionKind } from './field-type';

const POLICY_TYPES = policyNodeTypes.map((node) => node.name);

/** The policy types a rule takes: the registry's Authz nodes that are policies. */
export const AuthzTypeZod = z
  .enum(POLICY_TYPES as [string, ...string[]])
  .describe('A policy type: an Authz node; its data takes the parameters of that node');

/** What a rule object says about a key of another rule shape, or one the tools do not support. */
export const RULE_KEY_HINTS: Record<string, string> = {
  role: 'is not a key of a rule: the role is "policy_role".',
  restrictive: 'is not a key of a rule: a restrictive rule has "permissive": false.',
  policy_type: 'is not a key of a rule: the type is "$type".',
  operations: 'is not a key of a rule: give "privileges" (select, insert, update, delete).',
};

const WithCheckZod = looseObject({
  $type: z.string().describe('The policy type for the changed row: an Authz node'),
  data: z.record(z.string(), z.unknown()).optional().describe("The node's parameters, as its parameter schema names them"),
});

/**
 * One access rule, in the registry's blueprint shape (`BlueprintPolicy`). The tool checks it against that shape
 * (`ruleShapeProblems`) and its data against its policy type.
 */
export const AccessPolicyZod = looseObject({
  $type: z.string().describe('The policy type: an Authz node, for example "AuthzEntityMembership"'),
  privileges: z.array(z.string()).optional().describe('The privileges the rule covers: select, insert, update or delete'),
  permissive: z.boolean().optional().describe('False for a restrictive rule, a limit every row must also pass. Default true.'),
  policy_role: textParam().optional().describe('Default "authenticated"'),
  policy_name: textParam().optional().describe('The name of the rule, when two rules of one policy type, role and privilege are on one table'),
  data: z.record(z.string(), z.unknown()).optional().describe("The node's parameters, as its parameter schema names them"),
  with_check: WithCheckZod.optional().describe(
    'Only for an update-only rule (privileges: ["update"]): check of the changed (new) row. Replaces the old-row check for the new row, so it must repeat any team or ownership condition.',
  ),
}).describe('One rule: {$type, privileges, permissive, policy_role, policy_name, data, with_check}');

export type AccessPolicy = z.infer<typeof AccessPolicyZod>;

// A branch of a oneOf or anyOf fails on its own whenever the whole fails; the whole is reported instead. `if` repeats the
// errors of its `then`.
const reported = (error: { schemaPath: string; keyword: string }): boolean => !/\/(oneOf|anyOf)\/\d+\//.test(error.schemaPath) && error.keyword !== 'if';

const RULE_KEYS = ['$type', 'privileges', 'permissive', 'policy_role', 'policy_name', 'data', 'with_check'];

/**
 * The node a table takes for a limit on single columns: only the person one column names may change the columns it
 * lists. For arbitrary Authz expressions on column writes, use `AuthzColumnSecurity` (or `set_column_guard` on an
 * existing table). A rule decides for whole rows.
 */
export const COLUMN_LIMIT_NODE = 'DataOwnedFields';

// A privilege written with a column: update(body), update:body, update body.
const COLUMN_PRIVILEGE = /^(select|insert|update|delete)[\s(:.[_-]+\w/i;

const isUpdateOnly = (privileges: unknown): boolean =>
  Array.isArray(privileges) && privileges.length === 1 && typeof privileges[0] === 'string' && privileges[0].toLowerCase() === 'update';

/**
 * What is wrong with one rule's shape, by the registry's `BlueprintPolicy`: its keys, its policy type and its
 * privileges, which a rule here always gives (its data is its policy type's to check). `with_check` is allowed only
 * on an update-only rule (`privileges: ["update"]`) unless `withCheck: false` refuses it.
 */
export function ruleShapeProblems(rule: unknown, { withCheck = true }: { withCheck?: boolean } = {}): RuleProblem[] {
  if (typeof rule !== 'object' || rule === null || Array.isArray(rule)) return [{ path: '', code: 'type', message: 'A rule must be an object.' }];
  const without = (value: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
  const envelope = without(rule as Record<string, unknown>, 'data');
  const unchecked = without(envelope, 'with_check');
  const problems: RuleProblem[] = [];
  if (envelope.privileges === undefined) problems.push({ path: 'privileges', code: 'privileges', message: '"privileges" is missing: give the privileges the rule covers, from select, insert, update and delete.' });
  if (envelope.with_check !== undefined) {
    if (!withCheck) {
      problems.push({ path: 'with_check', code: 'not-supported', message: '"with_check" is not supported in this context.' });
    } else if (!isUpdateOnly(envelope.privileges)) {
      problems.push({
        path: 'with_check',
        code: 'with-check-privileges',
        message: '"with_check" is only allowed on an update-only rule ("privileges": ["update"]). Split update into its own rule to give the changed row its own check.',
      });
    } else if (typeof envelope.with_check !== 'object' || envelope.with_check === null || Array.isArray(envelope.with_check)) {
      problems.push({ path: 'with_check', code: 'type', message: '"with_check" must be an object with "$type" and optional "data".' });
    } else {
      const wc = envelope.with_check as Record<string, unknown>;
      for (const key of Object.keys(wc)) {
        if (key !== '$type' && key !== 'data') {
          const meant = nearestName(key, ['$type', 'data']);
          problems.push({
            path: `with_check.${key}`,
            code: 'unknown-key',
            message: `"with_check.${key}" is not a key of with_check: ${meant ? `use "${meant}"` : 'its keys are "$type" and "data"'}.`,
            ...(meant ? { meant } : {}),
          });
        }
      }
      if (typeof wc.$type !== 'string' || !POLICY_TYPES.includes(wc.$type)) {
        const meant = typeof wc.$type === 'string' ? nearestName(wc.$type, POLICY_TYPES) : undefined;
        problems.push({
          path: 'with_check.$type',
          code: meant ? 'mistyped-node' : 'not-a-node',
          message: `"with_check.$type" ${wc.$type === undefined ? 'is missing' : `is ${JSON.stringify(wc.$type)}, which is not a policy type`}${meant ? `; did you mean "${meant}"?` : '.'} Give the policy type for the changed row.`,
          ...(meant ? { meant } : {}),
        });
      }
      if (wc.data !== undefined && (typeof wc.data !== 'object' || wc.data === null || Array.isArray(wc.data))) {
        problems.push({ path: 'with_check.data', code: 'type', message: '"with_check.data" must be an object.' });
      }
    }
  }
  const validate = blueprintValidator('BlueprintPolicy');
  // The rule's own data (and with_check's data) are left out here, and checkRule reports what they lack.
  const dataLeftOut = (error: { instancePath: string; keyword: string; params: Record<string, unknown> }) =>
    error.instancePath === '' && error.keyword === 'required' && error.params.missingProperty === 'data';
  if (!validate(jsonCopy(unchecked))) {
    for (const error of validate.errors.filter((error) => reported(error) && !dataLeftOut(error))) {
      const path = error.instancePath.split('/').slice(1).join('.');
      if (error.keyword === 'additionalProperties') {
        const key = String(error.params.additionalProperty);
        const meant = nearestName(key, RULE_KEYS);
        problems.push({
          path: key,
          code: 'unknown-key',
          message: `"${key}" ${Object.hasOwn(RULE_KEY_HINTS, key) ? RULE_KEY_HINTS[key] : meant ? `is not a key of a rule: use "${meant}".` : `is not a key of a rule: its keys are ${listed(quoted(RULE_KEYS))}.`}`,
          ...(meant ? { meant } : {}),
        });
      } else if (path === '$type' || (error.keyword === 'required' && error.params.missingProperty === '$type')) {
        const meant = typeof envelope.$type === 'string' ? nearestName(envelope.$type, POLICY_TYPES) : undefined;
        problems.push({
          path: '$type',
          code: meant ? 'mistyped-node' : 'not-a-node',
          message: `"$type" ${envelope.$type === undefined ? 'is missing' : `is ${JSON.stringify(envelope.$type)}, which is not a policy type`}${meant ? `; did you mean "${meant}"?` : '.'} Give the policy type of the rule.`,
          ...(meant ? { meant } : {}),
        });
      } else if (path.startsWith('privileges')) {
        const value = Array.isArray(envelope.privileges) ? envelope.privileges[Number(path.split('.')[1])] : undefined;
        const column = typeof value === 'string' && COLUMN_PRIVILEGE.test(value) ? value : undefined;
        problems.push(
          column
            ? {
              path,
              code: 'column-privilege',
              message: `"privileges" must list one or more of select, insert, update and delete: a rule decides for whole rows, so ${JSON.stringify(column)} names no column; a limit on who may change single columns is ${COLUMN_LIMIT_NODE} or AuthzColumnSecurity (set_column_guard on an existing table).`,
            }
            : { path, code: 'privileges', message: `"privileges" must list one or more of select, insert, update and delete.` },
        );
      } else {
        problems.push({ path, code: error.keyword, message: `"${path}" ${error.message}.` });
      }
    }
  }
  return problems.filter((problem, i) => problems.findIndex((other) => other.path === problem.path) === i);
}

const DefinitionZod = z
  .looseObject({
    tables: z
      // The names a plan shows are plain text; the rest of a table is the schema's to check.
      .array(z.looseObject({ table_name: identifierParam().optional(), fields: z.array(z.looseObject({ name: identifierParam() })).optional() }))
      .describe(
        'The tables to create. A table takes table_name, and optionally schema_name, fields, nodes, policies, grants, use_rls, indexes, ' +
          'unique_constraints, check_constraints and full_text_searches. A field is {name, type, is_required, default, min, max, regexp}: its type a name ' +
          '("text", "text[]") or a type object, its default a plain value ("draft"), a function call ("now()"), a keyword ("CURRENT_TIMESTAMP"), ' +
          'a value with its type in SQL ("\'{}\'::jsonb"), a number, true or false, or a default object. A rule is ' +
          '{$type, privileges, permissive, policy_role, data}. Every table gets id, created_at and updated_at, and the columns its rules need.',
      ),
  })
  .describe(
    'The blueprint: tables, and optionally relations ({$type: "RelationBelongsTo", source_table, target_table, field_name, ' +
      'delete_action ("c" deletes the rows that point at a deleted row, "r" refuses the delete, "n" empties the field; required), is_required; ' +
      'source_schema and target_schema name the schema of each end}), indexes, unique_constraints, check_constraints, full_text_searches, ' +
      'entity_types and the other keys of a blueprint. The whole blueprint is checked before anything changes.',
  );

export const BlueprintZod = strictObject('the input', {
  name: textParam().describe('Blueprint name in snake_case'),
  description: z.string().describe('Brief description of what this schema is for'),
  definition: DefinitionZod,
  categories: z.array(textParam()).optional().describe('Template categories if saved as template, e.g. ["e-commerce", "healthcare"]'),
  tags: z.array(textParam()).optional().describe('Freeform search tags if saved as template, e.g. ["products", "orders"]'),
});

/** A field as a caller writes it: its type as a name ("text", "text[]") or a type object, its default as SQL text, a constant, or a default object. */
export type FieldBlueprint = Omit<BlueprintField, 'type' | 'default'> & { type: string | FieldType; default?: string | number | boolean | null | FieldDefault };

/** A table as a caller writes it. */
export type TableBlueprint = Omit<BlueprintTable, 'fields'> & { fields?: FieldBlueprint[] };

/** The input of provision_blueprint, with the definition as a caller writes it. */
export type Blueprint = {
  name: string;
  description: string;
  definition: Omit<BlueprintDefinition, 'tables'> & { tables: TableBlueprint[] };
  categories?: string[];
  tags?: string[];
};


const at = (instancePath: string): string => ['definition', ...instancePath.split('/').slice(1)].join('.');

type JsonSchema = { [key: string]: unknown };

const DEFS = (blueprintDefinitionJsonSchema as { $defs: Record<string, JsonSchema> }).$defs;

const propertiesOf = (schema: JsonSchema): Record<string, JsonSchema> => schema.properties as Record<string, JsonSchema>;

// The top-level keys of a blueprint, which are the ones the blueprint build reads. The schema takes any other key,
// and the build makes nothing for it.
const DEFINITION_KEYS = Object.keys(propertiesOf(DEFS.BlueprintDefinition));

// A sentence for each top-level key of the blueprint that the blueprint build does not read.
const unreadKeys = (definition: unknown): string[] =>
  Object.keys(typeof definition === 'object' && definition !== null ? definition : {})
    .filter((key) => !DEFINITION_KEYS.includes(key))
    .map((key) => {
      const meant = nearestName(key, DEFINITION_KEYS);
      return meant
        ? `definition has the key "${key}"; did you mean "${meant}"?`
        : `definition has the key "${key}", which the blueprint build does not read, so it would make nothing for it: take it out.`;
    });

// A sentence for each field default written as a SQL expression no default can hold, which the build would store as
// the value itself, and for each time word a date or time field would keep as the moment it was created.
export function blueprintDefaultProblems(definition: unknown): string[] {
  const tables = (definition as { tables?: unknown } | null)?.tables;
  if (!Array.isArray(tables)) return [];
  return tables.flatMap((table, t) => {
    const fields = (table as { fields?: unknown } | null)?.fields;
    if (!Array.isArray(fields)) return [];
    return fields.flatMap((field, f) => {
      const { default: given, type } = (field ?? {}) as { default?: unknown; type?: unknown };
      const place = `definition.tables.${t}.fields.${f}.default`;
      const kind = sqlExpressionKind(given);
      if (kind) return [`${place} is ${kind}, which is not a default a field can hold: give ${DEFAULT_FORMS}, or a default object.`];
      const word = fixedMomentWord(given, type);
      return word ? [`${place}: ${fixedMomentWords(word)}.`] : [];
    });
  });
}

/**
 * What is wrong with a blueprint the backend would receive, by the registry's blueprint JSON Schema and the top-level
 * keys the blueprint build reads: one sentence per place, none when it fits. The backend checks it again with its own
 * rules.
 */
export function blueprintProblems(definition: unknown): string[] {
  const unread = [...unreadKeys(definition), ...blueprintDefaultProblems(definition)];
  const validate = blueprintValidator('BlueprintDefinition');
  if (validate(jsonCopy(definition))) return unread;
  const sentences = validate.errors.filter(reported).map((error) => {
    const place = at(error.instancePath);
    switch (error.keyword) {
    case 'required':
      return `${place} needs "${error.params.missingProperty}".`;
    case 'additionalProperties':
      return `${place} has no key "${error.params.additionalProperty}".`;
    case 'enum':
      return `${place} must be one of ${(error.params.allowedValues as unknown[]).map((value) => JSON.stringify(value)).join(', ')}.`;
    case 'anyOf':
    case 'oneOf':
      return `${place} is not in a shape it takes.`;
    default:
      return `${place} ${error.message}.`;
    }
  });
  return [...unread, ...new Set(sentences)];
}

// The keys of a definition that make tables and what links them; the others configure modules of the backend.
const TABLE_KEYS = new Set(['tables', 'relations', 'indexes', 'full_text_searches', 'unique_constraints', 'check_constraints']);

/** A schema of the registry with each $ref written out in its place, from `shapes` when it has the name. */
function inlined(schema: unknown, shapes: Record<string, JsonSchema>, open: readonly string[] = []): unknown {
  if (Array.isArray(schema)) return schema.map((item) => inlined(item, shapes, open));
  if (typeof schema !== 'object' || schema === null) return schema;
  const { $ref, ...rest } = schema as JsonSchema;
  if (typeof $ref !== 'string') return Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, inlined(value, shapes, open)]));
  const name = $ref.replace('#/$defs/', '');
  if (open.includes(name)) throw new Error(`The blueprint JSON Schema holds ${name} inside itself, so it cannot be written out in place: give ${name} a shape of its own in blueprintDefinitionShape.`);
  return inlined({ ...(shapes[name] ?? DEFS[name]), ...rest }, shapes, [...open, name]);
}

const limitWords = (value: string, length: string) =>
  `The ${value} value, or the ${length} length, a value may have, included. It checks integer, smallint, bigint, float and real values, and the length of text and citext values; other types get no check.`;

/**
 * The JSON Schema of a blueprint definition as a caller writes one, by the registry's blueprint JSON Schema, with each
 * $ref written out: every key of its tables, fields, relations, indexes and constraints. The data of a node or a rule
 * depends on its type, so `words` say where a caller finds it; the keys that configure modules keep only their
 * description.
 */
export function blueprintDefinitionShape(words: { node: string; rule: string }): JsonSchema {
  const field = propertiesOf(DEFS.BlueprintField);
  const rule = propertiesOf(DEFS.BlueprintPolicy);
  const shapes: Record<string, JsonSchema> = {
    BlueprintNode: {
      anyOf: [{ type: 'string' }, { type: 'object', properties: { $type: { type: 'string' }, data: { type: 'object' } }, required: ['$type'], additionalProperties: false }],
      description: words.node,
    },
    BlueprintPolicy: {
      type: 'object',
      properties: {
        ...rule,
        ...(rule.with_check
          ? {
              with_check: {
                type: 'object',
                properties: { $type: { type: 'string' }, data: { type: 'object' } },
                required: ['$type'],
                additionalProperties: false,
                description: rule.with_check.description,
              },
            }
          : {}),
      },
      required: DEFS.BlueprintPolicy.required,
      additionalProperties: false,
      description: words.rule,
    },
    BlueprintField: {
      ...DEFS.BlueprintField,
      properties: {
        ...field,
        type: { anyOf: [{ type: 'string' }, { $ref: '#/$defs/FieldType' }], description: 'A type name, such as "text", "integer", "timestamptz" or "text[]", or a type object.' },
        default: { anyOf: [{ type: ['string', 'number', 'boolean'] }, { type: 'object', description: DEFS.FieldDefault.description }], description: 'A plain value as it is stored ("draft"), a function call ("now()"), a keyword ("CURRENT_TIMESTAMP"), a value with its type in SQL ("\'{}\'::jsonb"), a number, true or false, or a default object. Other SQL expressions are not taken; for the time of each insert give now() with its parentheses.' },
        min: { ...field.min, description: limitWords('lowest', 'shortest') },
        max: { ...field.max, description: limitWords('highest', 'longest') },
        regexp: { ...field.regexp, description: 'A regular expression each value of a text or citext field matches. Other types get no check.' },
        processing: { description: field.processing.description },
      },
    },
  };
  return {
    type: 'object',
    properties: Object.fromEntries(
      Object.entries(propertiesOf(DEFS.BlueprintDefinition)).map(([key, value]) => [key, TABLE_KEYS.has(key) ? inlined(value, shapes) : { type: value.type, description: value.description }]),
    ),
    required: DEFS.BlueprintDefinition.required,
  };
}

import { type HarnessTool, identifierParam, listed, strictObject, textParam, type ToolCallSuggestion, type ToolFailure } from '@agentic-kit/harness';
import { z } from 'zod';

import { tablesNamed } from '../access';
import { DEFAULT_FORMS, fixedMomentWord, fixedMomentWords, sqlExpressionKind, toFieldDefault, toFieldType } from '../blueprint/field-type';
import type { ProjectContext } from '../context';
import { DESCRIBE_SCHEMA, failedResult, failureFromError, failureFromErrors, failureText, noRowCreated, noRowsChanged, type Result, suggest } from '../failure';
import { computedFieldProblem, computedFieldReads, generationFormula } from '../generated-field';
import { getHost } from '../host';
import { projectReady } from '../ready';
import {
  findUniqueConstraintId,
  type ResolvedField,
  type ResolvedTable,
  resolveField,
  resolveSchema,
  resolveTable,
  storedName,
} from '../schema-resolve';
import { notOwnTables, readTables } from '../table-access';

export type MutationDetails = {
  success: boolean;
  message: string;
  /** With a partial result: what the backend said about the part that did not happen. */
  errors?: string[];
};

function ok(message: string) {
  return {
    content: [{ type: 'text' as const, text: message }],
    details: { success: true, message },
  };
}

function fail(failure: ToolFailure, errors?: string[]) {
  return failedResult<MutationDetails>(failure, {
    success: false,
    message: failureText(failure),
    ...(errors ? { errors } : {}),
  });
}

// The main change happened and the unique constraint step did not.
function partial(done: string, constraint: ToolFailure, hint: string, retry: ToolCallSuggestion) {
  return fail({ code: 'partial', message: `${done} ${constraint.message.replace(/\.?$/, '.')}`, hint, calls: [retry] }, [constraint.message]);
}

/** The project, and the table (and field) a change names, read before any plan. */
type Named = { context: ProjectContext; table: ResolvedTable; field?: ResolvedField };

async function namedReady(cwd: string, tableName: string, fieldName?: string): Promise<Result<Named>> {
  const ready = await projectReady(cwd);
  if (ready.kind === 'failed') return ready;
  try {
    const schema = await resolveSchema(ready.value);
    const outside = await notOwnTables(ready.value, schema, [tableName], 'A change of a table or its fields reaches only the app\'s own tables, so it cannot change this one.');
    if (outside) return { kind: 'failed', failure: outside };
    const table = resolveTable(schema, tableName);
    return { kind: 'ok', value: { context: ready.value, table, ...(fieldName === undefined ? {} : { field: resolveField(table, fieldName) }) } };
  } catch (err) {
    return { kind: 'failed', failure: failureFromError(err, 'Failed to read the schema of the project database') };
  }
}

// A new field's name is free when the table has no field of the name the backend stores it under.
function fieldTaken(table: ResolvedTable, given: string, stored: string, except?: string): ToolFailure | null {
  if (!table.fields.some((field) => field.name === stored && field.id !== except)) return null;
  const how = stored === given ? '' : `, which is how the backend stores "${given}"`;
  return {
    code: 'name-taken',
    message: `Table "${table.name}" already has a field named "${stored}"${how}.`,
    hint: 'Choose another field name; check the names that exist.',
    calls: [DESCRIBE_SCHEMA],
  };
}

// ── delete_table ──────────────────────────────────────────────────────────

const DeleteTableZod = strictObject('the input', {
  table_name: identifierParam().describe('Name of the table to delete (snake_case)'),
});

/**
 * What delete_table checks before it changes anything: the project, the table, and that no rule or link of another
 * table needs it, as the database refuses to drop a table that a policy or a foreign key of another table depends on.
 */
export async function deleteTableReady(params: z.infer<typeof DeleteTableZod>, cwd: string): Promise<Result<Named>> {
  const named = await namedReady(cwd, params.table_name);
  if (named.kind === 'failed') return named;
  const needed = await tableNeeded(named.value.context, named.value.table);
  if (needed.kind === 'failed') return needed;
  return needed.value ? { kind: 'failed', failure: needed.value } : named;
}

// The columns of other tables with a foreign key to the table.
async function linksTo(context: ProjectContext, tableId: string): Promise<Result<Array<{ table: string; column: string }>>> {
  try {
    const keys = await context.api.foreignKeyConstraint
      .findMany({ select: { tableId: true, fieldIds: true, table: { select: { name: true } } }, where: { refTableId: { equalTo: tableId } } })
      .execute();
    if (!keys.ok) return { kind: 'failed', failure: failureFromErrors(keys.errors, 'Failed to read the links to the table') };
    const from = keys.data.foreignKeyConstraints.nodes.filter((key) => key.tableId !== tableId);
    const ids = from.flatMap((key) => key.fieldIds ?? []);
    if (ids.length === 0) return { kind: 'ok', value: [] };
    const fields = await context.api.field.findMany({ select: { id: true, name: true }, where: { id: { in: ids } } }).execute();
    if (!fields.ok) return { kind: 'failed', failure: failureFromErrors(fields.errors, 'Failed to read the columns that link to the table') };
    // A field delete leaves the key's row behind with the field gone, while the database drops the key with the column.
    const names = new Map(fields.data.fields.nodes.map((field) => [field.id, field.name]));
    return { kind: 'ok', value: from.flatMap((key) => (key.fieldIds ?? []).filter((id) => names.has(id)).map((id) => ({ table: key.table?.name ?? '', column: names.get(id) }))) };
  } catch (err) {
    return { kind: 'failed', failure: failureFromError(err, 'Failed to read the links to the table') };
  }
}

// The rules of other tables that read the table and the columns that link to it, as a failure with the step for each.
async function tableNeeded(context: ProjectContext, table: ResolvedTable): Promise<Result<ToolFailure | null>> {
  const [tables, links] = await Promise.all([readTables(context), linksTo(context, table.id)]);
  if (tables.kind === 'failed') return tables;
  if (links.kind === 'failed') return links;
  const readsIt = (data: unknown) => tablesNamed(data).some((ref) => (ref.id ? ref.id === table.id : ref.name === table.name));
  // A disabled rule denies all and names no table.
  const readers = tables.value
    .filter((other) => other.id !== table.id)
    .flatMap((other) => other.policyRules.filter((rule) => !rule.disabled && (readsIt(rule.data) || readsIt(rule.withCheck?.data))).map((rule) => ({ table: other.name, rule })));
  if (readers.length === 0 && links.value.length === 0) return { kind: 'ok', value: null };
  const parts = [
    ...readers.map(({ table: other, rule }) => `the ${rule.type} rule (${rule.privileges.join(', ')}) of "${other}" reads it`),
    ...links.value.map((link) => `the column ${link.column} of "${link.table}" links to it`),
  ];
  return {
    kind: 'ok',
    value: {
      code: 'conflict',
      message: `Table "${table.name}" cannot be deleted while other tables need it, as the database refuses to drop a table that a rule or a link of another table depends on: ${listed(parts)}.`,
      hint: `First ${listed([...(readers.length ? ['change the rules that read it'] : []), ...(links.value.length ? ['delete the columns that link to it'] : [])])}, then delete the table.`,
      calls: [
        ...[...new Set(readers.map((reader) => reader.table))].map((name) => suggest('explain_access', { table_name: name }, `See the rules of ${name}, and which one reads ${table.name}`)),
        ...links.value.map((link) => suggest('delete_field', { table_name: link.table, field_name: link.column }, `Drop ${link.column} and its link to ${table.name}`)),
      ],
    },
  };
}

export const deleteTableTool: HarnessTool<typeof DeleteTableZod, MutationDetails> = {
  name: 'delete_table',
  label: 'Delete table',
  description: 'Permanently delete a table and its data from the project database.',
  promptSnippet: 'delete_table: drop an existing table by name. Destructive — gated.',
  parameters: DeleteTableZod,
  effect: 'destructive',
  async execute(params: z.infer<typeof DeleteTableZod>, ctx) {
    const ready = await deleteTableReady(params, ctx.cwd);
    if (ready.kind === 'failed') return fail(ready.failure);
    const { context, table } = ready.value;
    const approved = ctx.approved;
    if ((ctx.toolCallId || approved) && (
      approved?.kind !== 'database' || approved.database.id !== context.databaseId ||
      approved.apiEndpoint !== context.controlApiEndpoint || approved.account.userId !== context.accountUserId ||
      approved.account.agent?.principalId !== context.accountAgent?.principalId ||
      approved.table?.schemaId !== context.schemaId || approved.table?.id !== table.id
    )) {
      return fail({
        code: 'plan-changed',
        message: 'The current table and project do not match the approved delete target.',
        hint: 'Review the current target and approve a new request.',
      });
    }
    try {
      const result = await context.api.table
        .delete({ where: { id: table.id }, select: { id: true } })
        .unwrap();
      if (!result.deleteTable?.table) {
        return fail(noRowsChanged(`Failed to delete table "${params.table_name}"`, DESCRIBE_SCHEMA));
      }
      return ok(`Deleted table ${params.table_name}`);
    } catch (err) {
      return fail(failureFromError(err, `Failed to delete table "${params.table_name}"`));
    }
  },
};

// ── create_field ──────────────────────────────────────────────────────────

const DEFAULT_VALUE_WORDS =
  'A plain value as it is stored (draft, 42, true, a uuid), a function call ("now()", "uuid_generate_v4()"), a keyword ' +
  '("CURRENT_TIMESTAMP"), or a value with its type in SQL ("\'{}\'::jsonb"). Other SQL expressions are not taken. ' +
  'For the time of each insert give now() with its parentheses: a bare now or today is read once, when the field is created.';

// A field's default as text, a number, true or false, or null; text that is a SQL expression no default can hold is
// refused before anything changes, since it would otherwise be stored as the value itself.
const defaultValueParam = (description: string) =>
  z
    .union([z.string(), z.number(), z.boolean(), z.null()])
    .superRefine((value, ctx) => {
      const kind = sqlExpressionKind(value);
      if (kind) ctx.addIssue({ code: 'custom', message: `${kind} is not a default the field can hold: give ${DEFAULT_FORMS}` });
    })
    .describe(description);

const CreateFieldZod = strictObject('the input', {
  table_name: identifierParam().describe('Name of the table to add the field to'),
  field_name: identifierParam().describe('Field name in snake_case'),
  type: textParam()
    .describe(
      'PostgreSQL type: text, integer, smallint, numeric, boolean, date, timestamp, timestamptz, time, json, jsonb, inet, email, url, image, upload',
    ),
  is_required: z.boolean().describe('Whether the field is NOT NULL. Defaults to false.').optional(),
  default_value: defaultValueParam(DEFAULT_VALUE_WORDS).optional(),
  is_unique: z
    .boolean()
    .describe('Whether the field has a unique constraint. Defaults to false.')
    .optional(),
  generation_expression: z
    .record(z.string(), z.unknown())
    .describe(
      'Makes the field a computed column: the database computes its value from other fields of the same row and keeps it up to date, ' +
        'so no one writes it. The expression as JSON: {"column": "amount"} reads a field; {"value": 50000}, or a plain number, text or ' +
        'boolean, is a constant; {"operator": ">", "left": …, "right": …} applies an operator (such as =, <>, <, >, <=, >=, +, -, *, /, || or IS DISTINCT FROM); ' +
        '{"function": "round", "args": […]} calls a function that always gives the same result (not now(), random() or concat()); ' +
        '{"case": [{"when": …, "then": …}], "else": …} picks a value; any of them takes "cast": {"name": "numeric"}. ' +
        'A backend with full formulas also takes the operators AND, OR, NOT (with only "right"), LIKE and ILIKE, IN and BETWEEN with a list as "right", ' +
        '{"array": […]} for a list of expressions, {"subscript": 1, "of": …} for an element and {"of": …, "cast": …} for a cast of a cast; ' +
        'one without them says so and changes nothing. It reads only ' +
        'fields of this table that are not computed themselves, and its result must fit type: a comparison needs boolean. ' +
        'Example: {"operator": ">", "left": {"column": "amount"}, "right": 50000}. Takes no default_value.',
    )
    .optional(),
  generation_type: z
    .enum(['stored', 'virtual'])
    .describe(
      'How a computed column is kept: "stored" (the default) computes it when the row is written; "virtual" computes it each time it is read, ' +
        'takes only types built into PostgreSQL and cannot be unique. Only with generation_expression.',
    )
    .optional(),
}).superRefine((params, ctx) => {
  // The field's type is known here, so a time word that would be fixed at creation is refused before anything is sent.
  const word = fixedMomentWord(params.default_value, params.type);
  if (word) ctx.addIssue({ code: 'custom', path: ['default_value'], message: fixedMomentWords(word) });
});

/**
 * What create_field checks before it changes anything: a computed column's input, the project, the table, that the
 * field's stored name is free, and the fields a computed column reads.
 */
export async function createFieldReady(params: z.infer<typeof CreateFieldZod>, cwd: string): Promise<Result<Named>> {
  const computed = computedFieldProblem(params, getHost().computedFormulas ?? 'basic');
  if (computed) return { kind: 'failed', failure: computed };
  const ready = await namedReady(cwd, params.table_name);
  if (ready.kind === 'failed') return ready;
  const taken = fieldTaken(ready.value.table, params.field_name, storedName(params.field_name) ?? params.field_name);
  if (taken) return { kind: 'failed', failure: taken };
  const reads = computedFieldReads(params, ready.value.table);
  return reads ? { kind: 'failed', failure: reads } : ready;
}

// Postgres refuses a computed column it cannot build, and the backend keeps its words from the caller.
const COMPUTED_REFUSED_HINT =
  'Postgres most often refuses a computed column whose expression calls a function that can change (now(), concat()), reads a computed ' +
  'field, gives a value that does not fit the type, or fails on a row the table already has (a division by zero). Check those; if the ' +
  'expression is right, give the error id to the backend operator.';

export const createFieldTool: HarnessTool<typeof CreateFieldZod, MutationDetails> = {
  name: 'create_field',
  label: 'Create field',
  description:
    'Add a new field (column) to an existing table in the project database. With generation_expression the field is a computed column: ' +
    'Postgres computes it from the other fields of its row whenever the row is written (stored) or read (virtual), so it is read-only ' +
    'and stays up to date, rows the table already has included.',
  promptSnippet: 'create_field: add a column to an existing table, or a computed column from the fields of its row. Gated.',
  parameters: CreateFieldZod,
  effect: 'write',
  async execute(params: z.infer<typeof CreateFieldZod>, ctx) {
    const ready = await createFieldReady(params, ctx.cwd);
    if (ready.kind === 'failed') return fail(ready.failure);
    const { context, table } = ready.value;
    const { api, databaseId } = context;
    try {

      const result = await api.field
        .create({
          data: {
            name: params.field_name,
            type: toFieldType(params.type) as unknown as Record<string, unknown>,
            tableId: table.id,
            databaseId,
            isRequired: params.is_required ?? false,
            defaultValue: toFieldDefault(params.default_value) as unknown as
              | Record<string, unknown>
              | undefined,
            ...(params.generation_expression === undefined ? {} : { generationExpression: params.generation_expression }),
            ...(params.generation_type === undefined ? {} : { generationType: params.generation_type }),
          },
          select: { id: true, name: true, type: true },
        })
        .unwrap();

      const createdId = result.createField?.field?.id;
      if (!createdId) {
        return fail(noRowCreated(`Failed to add field "${params.field_name}" to "${params.table_name}"`, DESCRIBE_SCHEMA));
      }
      // The backend stores the name it was given in its own form (inflection.underscore).
      const stored = result.createField.field.name ?? params.field_name;
      const field = stored === params.field_name ? stored : `${stored} (stored from "${params.field_name}")`;
      const computed = params.generation_expression === undefined ? undefined : generationFormula(params.generation_expression);
      const added = params.generation_expression === undefined
        ? `Added field ${table.name}.${field}.`
        : `Added computed field ${table.name}.${field} (${params.generation_type ?? 'stored'}, read-only)${computed ? ` = ${computed}` : ''}.`;
      if (params.is_unique) {
        const hint = 'Add the unique constraint to the field again.';
        const retry = suggest('update_field', { table_name: table.name, field_name: stored, is_unique: true }, 'Add the unique constraint');
        try {
          const constraint = await api.uniqueConstraint
            .create({
              data: {
                tableId: table.id,
                databaseId,
                fieldIds: [createdId],
                name: `${table.name}_${stored}_key`,
                type: 'u',
              },
              select: { id: true },
            })
            .unwrap();
          if (!constraint.createUniqueConstraint?.uniqueConstraint) {
            return partial(added, noRowCreated('The unique constraint was not created'), hint, retry);
          }
        } catch (err) {
          return partial(added, failureFromError(err, 'The unique constraint was not created'), hint, retry);
        }
      }

      return ok(added);
    } catch (err) {
      const failure = failureFromError(err, `Failed to add field "${params.field_name}" to "${params.table_name}"`, {
        taken: `a field named "${params.field_name}" already exists on "${params.table_name}".`,
        check: DESCRIBE_SCHEMA,
        ...(params.generation_expression === undefined
          ? {}
          : {
            notNull: {
              message: 'a row the table already has gives the expression no value (a field it reads is empty), so the computed column cannot be required.',
              hint: 'Leave is_required off, or give the empty case a value with coalesce() or case.',
              calls: [DESCRIBE_SCHEMA],
            },
          }),
      });
      // An internal error while Postgres builds a computed column most often comes from its expression.
      const computedRefused = params.generation_expression !== undefined && failure.code === 'failed' && failure.errorId !== undefined;
      return fail(computedRefused ? { ...failure, hint: COMPUTED_REFUSED_HINT } : failure);
    }
  },
};

// ── update_field ──────────────────────────────────────────────────────────

const UPDATE_FIELD_CHANGES = ['new_name', 'is_required', 'default_value', 'is_unique'] as const;

const UpdateFieldZod = strictObject('the input', {
  table_name: identifierParam().describe('Name of the table containing the field'),
  field_name: identifierParam().describe('Current field name'),
  new_name: identifierParam().describe('New field name in snake_case (if renaming)').optional(),
  is_required: z.boolean().describe('Set NOT NULL constraint').optional(),
  default_value: defaultValueParam(`The new default, or null to remove it. ${DEFAULT_VALUE_WORDS}`).optional(),
  is_unique: z.boolean().describe('Set or remove unique constraint').optional(),
})
  .superRefine((params, ctx) => {
    if (UPDATE_FIELD_CHANGES.some((key) => params[key] !== undefined)) return;
    ctx.addIssue({ code: 'custom', message: 'it gives no change: rename the field, or set whether it is required or unique, or its default' });
  })
  .meta({
    anyOf: UPDATE_FIELD_CHANGES.map((key) => ({ required: [key] })),
    'x-rule': 'Give at least one change: new_name, is_required, default_value or is_unique.',
  });

type UpdateFieldParams = z.infer<typeof UpdateFieldZod>;

/** What update_field checks before it changes anything: the project, and a new name no other field has. */
export async function updateFieldReady(params: UpdateFieldParams, cwd: string): Promise<Result<Named & { field: ResolvedField }>> {
  const ready = await namedReady(cwd, params.table_name, params.field_name);
  if (ready.kind === 'failed') return ready;
  const { table, field } = ready.value;
  // The backend keeps a new name of a field as it is given.
  const taken = params.new_name ? fieldTaken(table, params.new_name, params.new_name, field.id) : null;
  return taken ? { kind: 'failed', failure: taken } : { kind: 'ok', value: { ...ready.value, field } };
}

/** Adds or removes the field's unique constraint as asked: whether it changed, or why it could not. */
async function setUnique(
  context: ProjectContext,
  table: ResolvedTable,
  field: ResolvedField,
  params: UpdateFieldParams,
): Promise<'changed' | 'unchanged' | ToolFailure> {
  if (params.is_unique === undefined) return 'unchanged';
  const existingUniqueId = findUniqueConstraintId(table, field.id);
  try {
    if (params.is_unique && !existingUniqueId) {
      const result = await context.api.uniqueConstraint
        .create({
          data: {
            tableId: table.id,
            databaseId: context.databaseId,
            fieldIds: [field.id],
            name: `${table.name}_${params.new_name ?? field.name}_key`,
            type: 'u',
          },
          select: { id: true },
        })
        .unwrap();
      if (!result.createUniqueConstraint?.uniqueConstraint) return noRowCreated('The unique constraint was not added', DESCRIBE_SCHEMA);
      return 'changed';
    }
    if (!params.is_unique && existingUniqueId) {
      const result = await context.api.uniqueConstraint
        .delete({ where: { id: existingUniqueId }, select: { id: true } })
        .unwrap();
      if (!result.deleteUniqueConstraint?.uniqueConstraint) {
        return noRowsChanged('The unique constraint was not removed', DESCRIBE_SCHEMA);
      }
      return 'changed';
    }
    return 'unchanged';
  } catch (err) {
    return failureFromError(err, `The unique constraint was not ${params.is_unique ? 'added' : 'removed'}`);
  }
}

export const updateFieldTool: HarnessTool<typeof UpdateFieldZod, MutationDetails> = {
  name: 'update_field',
  label: 'Update field',
  description: 'Modify an existing field: rename it, toggle required or unique, or set or remove its default. Its data stays.',
  promptSnippet: 'update_field: rename an existing column, or change whether it is required or unique, or its default. Gated.',
  parameters: UpdateFieldZod,
  effect: 'write',
  async execute(params: UpdateFieldParams, ctx) {
    const ready = await updateFieldReady(params, ctx.cwd);
    if (ready.kind === 'failed') return fail(ready.failure);
    const { context, table, field } = ready.value;
    const target = `${params.table_name}.${params.field_name}`;
    try {

      const patch: Record<string, unknown> = {};
      if (params.new_name) patch.name = params.new_name;
      if (params.is_required !== undefined) patch.isRequired = params.is_required;
      if (params.default_value !== undefined) {
        patch.defaultValue =
          params.default_value === null ? null : (toFieldDefault(params.default_value) ?? null);
      }

      const patched = Object.keys(patch).length > 0;
      if (patched) {
        const result = await context.api.field
          .update({
            where: { id: field.id },
            data: patch,
            select: { id: true, name: true, type: true },
          })
          .unwrap();
        if (!result.updateField?.field) {
          return fail(noRowsChanged(`Failed to update field "${params.field_name}" on "${params.table_name}"`, DESCRIBE_SCHEMA));
        }
      }

      const unique = await setUnique(context, table, field, params);
      if (typeof unique === 'object') {
        if (!patched) return fail(unique, [unique.message]);
        const retry = suggest(
          'update_field',
          { table_name: params.table_name, field_name: params.new_name ?? params.field_name, is_unique: params.is_unique },
          'Retry the unique constraint alone',
        );
        return partial(`Updated field ${target}.`, unique, `Retry the unique constraint alone; the other changes are made.`, retry);
      }
      if (!patched && unique === 'unchanged') {
        return ok(`Field ${target} is already ${params.is_unique ? 'unique' : 'not unique'}; nothing changed.`);
      }
      return ok(`Updated field ${target}`);
    } catch (err) {
      return fail(
        failureFromError(err, `Failed to update field "${params.field_name}" on "${params.table_name}"`, {
          ...(params.new_name
            ? { taken: `a field named "${params.new_name}" already exists on "${params.table_name}".`, check: DESCRIBE_SCHEMA }
            : {}),
        }),
      );
    }
  },
};

// ── retype_field ──────────────────────────────────────────────────────────

const RetypeFieldZod = strictObject('the input', {
  table_name: identifierParam().describe('Name of the table containing the field'),
  field_name: identifierParam().describe('Name of the field'),
  type: textParam().describe('The new PostgreSQL type, for example integer or text[]'),
});

/** What retype_field checks before it changes anything: the project, the table and the field. */
export const retypeFieldReady = (params: z.infer<typeof RetypeFieldZod>, cwd: string) => namedReady(cwd, params.table_name, params.field_name);

export const retypeFieldTool: HarnessTool<typeof RetypeFieldZod, MutationDetails> = {
  name: 'retype_field',
  label: 'Retype field',
  description: 'Change the type of an existing field. Every value is converted; a value that does not fit fails the change or loses data. Destructive.',
  promptSnippet: 'retype_field: change the type of an existing column; the cast can lose data. Destructive — gated.',
  parameters: RetypeFieldZod,
  effect: 'destructive',
  async execute(params: z.infer<typeof RetypeFieldZod>, ctx) {
    const ready = await retypeFieldReady(params, ctx.cwd);
    if (ready.kind === 'failed') return fail(ready.failure);
    const { context, field } = ready.value;
    const action = `Failed to change the type of field "${params.field_name}" on "${params.table_name}"`;
    try {
      const result = await context.api.field
        .update({ where: { id: field.id }, data: { type: toFieldType(params.type) as unknown as Record<string, unknown> }, select: { id: true } })
        .unwrap();
      if (!result.updateField?.field) return fail(noRowsChanged(action, DESCRIBE_SCHEMA));
      return ok(`Changed the type of field ${params.table_name}.${params.field_name} to ${params.type}.`);
    } catch (err) {
      return fail(failureFromError(err, action));
    }
  },
};

// ── delete_field ──────────────────────────────────────────────────────────

const DeleteFieldZod = strictObject('the input', {
  table_name: identifierParam().describe('Name of the table containing the field'),
  field_name: identifierParam().describe('Name of the field to delete'),
});

/** What delete_field checks before it changes anything: the project, the table and the field. */
export const deleteFieldReady = (params: z.infer<typeof DeleteFieldZod>, cwd: string) => namedReady(cwd, params.table_name, params.field_name);

export const deleteFieldTool: HarnessTool<typeof DeleteFieldZod, MutationDetails> = {
  name: 'delete_field',
  label: 'Delete field',
  description: 'Permanently delete a field (column) from an existing table.',
  promptSnippet: 'delete_field: drop a column from a table by name. Destructive — gated.',
  parameters: DeleteFieldZod,
  effect: 'destructive',
  async execute(params: z.infer<typeof DeleteFieldZod>, ctx) {
    const ready = await deleteFieldReady(params, ctx.cwd);
    if (ready.kind === 'failed') return fail(ready.failure);
    const { context, field } = ready.value;
    try {
      const result = await context.api.field
        .delete({ where: { id: field.id }, select: { id: true } })
        .unwrap();
      if (!result.deleteField?.field) {
        return fail(noRowsChanged(`Failed to delete field "${params.field_name}" from "${params.table_name}"`, DESCRIBE_SCHEMA));
      }
      return ok(`Deleted field ${params.table_name}.${params.field_name}.`);
    } catch (err) {
      return fail(failureFromError(err, `Failed to delete field "${params.field_name}" from "${params.table_name}"`));
    }
  },
};

import {
  CliError,
  type CommandContext,
  type CommandDefinition,
  ExitCode,
  type NextStep,
  toCliCommands,
  toolCommand,
  type ToolCommandEntry
} from '@agentic-kit/command';
import {
  type AccessPolicy,
  addRecordsTool,
  addRelationTool,
  applyTemplateTool,
  type Blueprint,
  blueprintDefinitionShape,
  BlueprintZod,
  checkRowsOrWhere,
  checkSelector,
  constructiveGateDeps,
  createEntityTypeTool,
  createFieldTool,
  createTemplateTool,
  dataNodesForPolicies,
  deleteEntityTypeTool,
  deleteFieldTool,
  deleteRecordsTool,
  deleteTableTool,
  deleteTemplateTool,
  describeNodeTypeTool,
  describeSchemaTool,
  type FieldBlueprint,
  fieldsAddedByNodes,
  getEndpointsTool,
  listEntityTypesTool,
  listRecordsTool,
  listTemplatesTool,
  ONE_SELECTOR,
  type ProvisionBlueprintDetails,
  provisionBlueprintTool,
  provisionDatabaseTool,
  replaceDatabaseTool,
  retypeFieldTool,
  ROWS_OR_WHERE,
  runCodegenTool,
  type TableBlueprint,
  updateFieldTool,
  updateRecordsTool,
  updateTemplateTool
} from '@agentic-kit/db-tools';
import { alignColumns, createConstructiveGatePolicy, identifierParam, realtimeWords, type ToolCallSuggestion } from '@agentic-kit/harness';
import { z } from 'zod';

import type { CliCode } from '../errors';
import { bindTools, changeExamples, CLI_NAME, failureNext, openSession } from '../session';
import { accessEntries, findingWarnings, OWNER_NODE, OWNER_ONLY_RULE, parameterLines, RULE_FLAG, RULE_TYPES_NOTE } from './access';
import { afterAppSignIn } from './app';

/** A next step of the success hook of a tool command, built for its run. */
const step = (words: string[], why: string) => (ctx: CommandContext): NextStep => ctx.next(words, why);

const SCHEMA_SHOW = step(['schema', 'show'], 'See the tables and fields');
const TEMPLATE_LIST = step(['template', 'list'], 'See the templates');
const ENTITY_TYPE_LIST = step(['entity-type', 'list'], 'See the entity types');

/** The input of a whole blueprint of two new tables that link, as the last example of blueprint apply shows it. */
export const LINKED_TABLES = {
  name: 'music',
  description: 'Artists and their albums',
  definition: {
    tables: [
      { table_name: 'artists', nodes: [OWNER_NODE], fields: [{ name: 'name', type: 'text', is_required: true }], policies: [OWNER_ONLY_RULE] },
      {
        table_name: 'albums',
        nodes: [OWNER_NODE],
        fields: [{ name: 'title', type: 'text', is_required: true }, { name: 'rating', type: 'integer', min: 1, max: 5 }],
        policies: [OWNER_ONLY_RULE]
      }
    ],
    relations: [{ $type: 'RelationBelongsTo', source_table: 'albums', target_table: 'artists', field_name: 'artist_id', delete_action: 'c', is_required: true }]
  }
};

/** The JSON Schema of a blueprint definition, every key written out: `blueprint apply --schema`, and `help blueprint-shape` in words. */
export const BLUEPRINT_SHAPE = blueprintDefinitionShape({
  node: `A node type: its name, or {"$type", "data"} with the data its type takes. \`${CLI_NAME} table nodes\` lists the types a table takes, and \`${CLI_NAME} table nodes <type>\` shows the data of one.`,
  rule: `One access rule. \`${CLI_NAME} access types <type>\` shows the data of a policy type, and \`${CLI_NAME} help rules\` the shape of a rule.`
});

// The whole shape of a definition is the command's own: the tool's params stay small, because an MCP host sends them
// with every turn. The example comes first, so a reader that sees only the start of the output has it.
const BLUEPRINT_INPUT = BlueprintZod.extend({
  definition: BlueprintZod.shape.definition.meta({ examples: [LINKED_TABLES.definition], ...BLUEPRINT_SHAPE })
});

const FIRST_TABLE = (ctx: CommandContext): NextStep =>
  ctx.nextFor('table add', { name: 'tasks', field: ['title:text:required'], node: [OWNER_NODE], rule: [OWNER_ONLY_RULE] }, 'Add a first table, whose rows only their owner reads and changes');

/**
 * A `--field`: name:type, then :required, then :default=<value>, each optional. Its name is a plain identifier and its
 * type a type name, such as text[]. The default is the rest of the text, so it may hold a colon.
 */
const FIELD_SPEC = /^[A-Za-z_][A-Za-z0-9_]*:[A-Za-z][A-Za-z0-9_]*(\[\])*(:required)?(:default=[\s\S]+)?$/;

const FIELD_FORMS = 'name:type, name:type:required or name:type:default=<value>';

const DEFAULT_PART = ':default=';

/** A `--field` as its parts before the default, and the text of its default when it has one. */
function splitFieldSpec(spec: string): { parts: string[]; fallback?: string } {
  const at = spec.indexOf(DEFAULT_PART);
  return at < 0 ? { parts: spec.split(':') } : { parts: spec.slice(0, at).split(':'), fallback: spec.slice(at + DEFAULT_PART.length) };
}

/** The part of a `--field` that FIELD_SPEC refuses, in words. */
function fieldSpecProblem(spec: string): string {
  const { parts, fallback } = splitFieldSpec(spec);
  if (parts.length < 2 || parts.length > 3) return `must be ${FIELD_FORMS}, such as title:text:required or done:boolean:default=false`;
  const [name, type] = parts;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return 'its name must start with a letter or _, and hold only letters, digits and _';
  if (!/^[A-Za-z][A-Za-z0-9_]*(\[\])*$/.test(type)) return 'its type must be a type name, such as text, integer or text[]';
  if (parts.length === 3 && parts[2] !== 'required') return 'its third part can only be required or default=<value>';
  if (fallback === '') return 'its default is empty: give a value after default=, such as default=false';
  return `must be ${FIELD_FORMS}`;
}

/** The default of a `--field`: true, false or a number is that constant, and other text is what field add takes as --default-value. */
function fieldDefault(text: string): string | number | boolean {
  if (text === 'true' || text === 'false') return text === 'true';
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text;
}

/** The `--field` at `index` names a field the table has already; the error names it by its index, never by its text. */
function badField(index: number, why: string): CliError {
  return new CliError<CliCode>({
    code: 'invalid-input',
    message: `--field is not valid: at [${index}], ${why}.`,
    hint: 'Give each field a name of its own, for example --field title:text:required --field done:boolean.',
    exitCode: ExitCode.usage,
    details: { flag: '--field', path: `[${index}]` }
  });
}

type NodeTypeDetails = Awaited<ReturnType<typeof describeNodeTypeTool.execute>>['details'];
type NodeColumns = NonNullable<NodeTypeDetails['types']>[number]['columns'];

const columnWords = (list: NodeColumns, withTypes = false): string =>
  list === null ? 'not known' : list.map((column) => (withTypes ? `${column.name} ${column.type}` : column.name)).join(', ') || 'none';

/** With no type, a table of every node type a table takes, with the first sentence of what it does; with one, all of it, the columns it adds, and its parameters. */
export function nodeTypesText(details: NodeTypeDetails): string {
  if (!details.type) {
    const rows = (details.types ?? []).map((type) => [type.name, columnWords(type.columns), type.description.split(/(?<=\.)\s/)[0]]);
    return alignColumns([['TYPE', 'ADDS COLUMNS', 'WHAT IT DOES'], ...rows]).join('\n');
  }
  const { type } = details;
  return [
    type.name,
    `  ${type.description}`,
    ...(type.placement ? [`  ${type.placement}`] : []),
    `  adds columns: ${columnWords(type.columns, true)}`,
    '  parameters',
    ...parameterLines(type.parameterSchema)
  ].join('\n');
}

/** The line of help that sends a person writing --node to the node types. */
const NODE_TYPES_NOTE = `The node types: ${CLI_NAME} table nodes, and ${CLI_NAME} table nodes <type> for one.`;

/** A `--node`: a Data node as its type (DataDirectOwner), or as JSON with its parameters; the tool checks the type and the data. */
const NodeFlag = z.union([
  z.string().regex(/^[A-Z][A-Za-z0-9]*$/, { error: 'must be a Data node type, such as DataDirectOwner, or a JSON object of one' }),
  z.looseObject({ $type: z.string(), data: z.record(z.string(), z.unknown()).optional() })
]);

type Node = z.output<typeof NodeFlag>;

/**
 * The columns a new table gets without a --field: the tool drops a field of the same name in favour of the node's
 * column, so a --field naming one is refused instead of being lost without a word.
 */
function nodeColumns(nodes: readonly Node[], rules: readonly AccessPolicy[]): string[] {
  const needed = dataNodesForPolicies(rules.map((rule) => ({ type: rule.$type, data: rule.data ?? {} }))).nodes;
  return fieldsAddedByNodes(['DataId', ...nodes, ...needed, 'DataTimestamps']).fields.map((column) => column.name);
}

/** The `--field` at `index`, which FIELD_SPEC let through, as the field it adds. */
function parseField(spec: string, index: number, taken: readonly string[]): FieldBlueprint {
  const { parts, fallback } = splitFieldSpec(spec);
  const [name, type, required] = parts;
  if (taken.includes(name)) throw badField(index, `the table already gets a column of that name (it gets ${taken.join(', ')})`);
  return { name, type, ...(required ? { is_required: true } : {}), ...(fallback === undefined ? {} : { default: fieldDefault(fallback) }) };
}

const TableAddInput = z.object({
  name: identifierParam().describe('Table name, snake_case and plural, for example tasks'),
  field: z.array(z.string().regex(FIELD_SPEC, { error: (issue) => fieldSpecProblem(String(issue.input)) }))
    .optional()
    .describe('name:type, then :required and :default=<value>, each optional'),
  node: z.array(NodeFlag).optional().describe('A Data node: its type (DataDirectOwner), or JSON'),
  rule: RULE_FLAG.meta({ examples: [[OWNER_ONLY_RULE]], 'x-needed': 'Without a rule, no one can read or change the rows.' })
});

/** The input of `table add`. */
export type TableAddInput = z.output<typeof TableAddInput>;

/** The blueprint of one new table, from `table add <name> --field name:type[:required][:default=<value>] --node <node> --rule <rule>`. */
export function tableBlueprint(input: TableAddInput): Blueprint {
  const rules = input.rule;
  const nodes = input.node ?? [];
  const taken = nodeColumns(nodes, rules);
  const fields: FieldBlueprint[] = [];
  for (const [index, spec] of (input.field ?? []).entries()) {
    const field = parseField(spec, index, taken);
    if (fields.some((known) => known.name === field.name)) throw badField(index, 'an earlier --field has the same name');
    fields.push(field);
  }
  const table = { table_name: input.name, nodes, policies: rules, fields } as unknown as TableBlueprint;
  return { name: input.name, description: `Add the table "${input.name}"`, definition: { tables: [table] } };
}

/** What table add made, under the names the backend stored, with one sentence when they are not the names given. */
export function tableAddText(details: ProvisionBlueprintDetails): string {
  return details.tables
    .flatMap((table) => {
      const fields = table.fields.map((field) => field.name);
      const renamed = [
        ...(table.requestedName ? [`the table "${table.requestedName}" as "${table.name}"`] : []),
        ...table.fields.filter((field) => field.requestedName).map((field) => `the field "${field.requestedName}" as "${field.name}"`)
      ];
      return [
        `Added table ${table.name}${fields.length ? ` (${fields.join(', ')})` : ''}.`,
        ...(renamed.length ? [`The backend stored ${renamed.join(', and ')}. Use the stored names in other commands.`] : [])
      ];
    })
    .concat(details.realtime.map((realtime) => `Realtime for ${realtime.table}: ${realtimeWords(realtime).join(', ')}.`))
    .join('\n');
}

/** The steps after table add, with the table under the name the backend stored. */
export async function tableAddNext(details: ProvisionBlueprintDetails, ctx: CommandContext): Promise<NextStep[]> {
  return [
    SCHEMA_SHOW(ctx),
    ...details.tables.map((table) => ctx.nextFor('access explain', { table_name: table.name }, 'See its rules in plain words')),
    ...(await afterAppSignIn(
      ctx,
      details.tables.map((table) => ctx.next(['records', 'add', table.name, '--records', { placeholder: 'json' }], 'Add rows to it as the user signed in to the app (app login)'))
    ))
  ];
}

export const gate = createConstructiveGatePolicy(constructiveGateDeps());

export const toolEntries: ToolCommandEntry[] = [
  toolCommand(provisionDatabaseTool, {
    name: 'db create',
    summary: 'Create a database and bind to it',
    description:
      'Provisions a database under the signed-in account, writes the project id to .constructive/project.json, and writes the database link to the shared project store. ' +
      'By default this uses the fast b2b:storage warm pool; pass --with-site to include static site-hosting modules for web app deployment. ' +
      'A directory already bound to a live database of this account keeps it. When a call returns while the database is still provisioning, run it again with the same name to keep waiting; ' +
      'a different name starts a second database. To replace a database that is gone, use db recreate.',
    positionals: ['database_name'],
    examples: changeExamples('db create my-app', { scriptNote: 'this can take a few minutes' }),
    id: (details) => details.databaseId,
    next: (details, _params, ctx) => (details.skipped ? [SCHEMA_SHOW(ctx)] : [SCHEMA_SHOW(ctx), FIRST_TABLE(ctx)])
  }),
  toolCommand(replaceDatabaseTool, {
    name: 'db recreate',
    summary: 'Bind to a new, empty database',
    description:
      'Provisions a new database and binds this directory to it, for a database that is gone, that belongs to another account, or for a clean rebuild. ' +
      'Pass --with-site to include static site-hosting modules for web app deployment. ' +
      'The old database is kept on the backend, but its tables and records do not carry over.',
    positionals: ['database_name'],
    examples: changeExamples('db recreate my-app', { destructive: true }),
    id: (details) => details.databaseId,
    next: (_details, _params, ctx) => [SCHEMA_SHOW(ctx)]
  }),
  toolCommand(runCodegenTool, {
    name: 'db codegen',
    summary: "Generate the app's typed SDK",
    examples: changeExamples('db codegen')
  }),
  toolCommand(describeSchemaTool, {
    name: 'schema show',
    summary: 'Show the tables, fields and rules',
    positionals: ['table_name'],
    examples: [{ command: `${CLI_NAME} schema show` }, { command: `${CLI_NAME} schema show tasks`, description: 'Only the table tasks' }],
    empty: (details) => details.tables.length === 0
  }),
  toolCommand(getEndpointsTool, {
    name: 'endpoints',
    summary: 'List the endpoints of the project app',
    input: z.object({
      network: z.string().optional().describe('Network context to read (default: the active backend context)'),
      app: z.string().optional().describe('App name or database id (default: the bound database)'),
      name: z.string().optional().describe('Target name to match exactly'),
      kind: z.string().optional().describe('Endpoint kind to match exactly'),
      tag: z.array(z.string()).optional().describe('A tag that must match, as key:value; a key alone matches any value. Repeatable'),
      anyTag: z.array(z.string()).optional().describe('A tag of which at least one must match. Repeatable')
    }),
    mapInput: ({ network, app, name, kind, tag, anyTag }) => ({
      ...(network !== undefined ? { network } : {}),
      ...(app !== undefined ? { app } : {}),
      ...(name !== undefined ? { name } : {}),
      ...(kind !== undefined ? { kind } : {}),
      ...(tag ? { tags: tag } : {}),
      ...(anyTag ? { anyTags: anyTag } : {})
    }),
    toInput: (params) => ({
      ...(params.network !== undefined ? { network: params.network as string } : {}),
      ...(params.app !== undefined ? { app: params.app as string } : {}),
      ...(params.name !== undefined ? { name: params.name as string } : {}),
      ...(params.kind !== undefined ? { kind: params.kind as string } : {}),
      ...(Array.isArray(params.tags) ? { tag: params.tags as string[] } : {}),
      ...(Array.isArray(params.anyTags) ? { anyTag: params.anyTags as string[] } : {})
    }),
    examples: [{ command: `${CLI_NAME} endpoints --tag role:data --json`, description: 'The data endpoint of the app, as JSON' }]
  }),
  toolCommand(provisionBlueprintTool, {
    name: 'table add',
    summary: 'Add a table with its rules',
    description:
      'Adds one table to the bound database. Each --field is name:type, then :required for a field that must have a value, then :default=<value> for the value a row gets when it gives none (done:boolean:default=false); without a default, a field a row leaves out is null. Each --node is a Data node: its type (DataDirectOwner), or JSON with its data. ' +
      `At least one --rule is needed (see "${CLI_NAME} help rules"). Every table also gets id, created_at and updated_at, and the columns its rules need. ` +
      'For several related tables at once, use blueprint apply.',
    input: TableAddInput,
    positionals: ['name'],
    mapInput: tableBlueprint,
    // A suggested blueprint goes to blueprint apply: these flags cannot say one.
    toInput: () => undefined,
    examples: changeExamples(`table add tasks --field title:text:required --field done:boolean:default=false --node ${OWNER_NODE} --rule '${JSON.stringify(OWNER_ONLY_RULE)}'`, {
      plan: 'See the plan of a table whose rows only their owner reads and changes'
    }),
    notes: [RULE_TYPES_NOTE, NODE_TYPES_NOTE],
    text: tableAddText,
    warnings: ({ findings }) => findingWarnings(findings),
    next: (details, _params, ctx) => tableAddNext(details, ctx)
  }),
  toolCommand(describeNodeTypeTool, {
    name: 'table nodes',
    summary: 'List the node types a table takes, or show one',
    positionals: ['type'],
    text: nodeTypesText,
    examples: [
      { command: `${CLI_NAME} table nodes` },
      { command: `${CLI_NAME} table nodes DataDirectOwner`, description: 'Before writing --node for table add' }
    ]
  }),
  toolCommand(deleteTableTool, {
    name: 'table delete',
    summary: 'Delete a table and its data',
    positionals: ['table_name'],
    examples: changeExamples('table delete tasks', { destructive: true }),
    next: (_details, _params, ctx) => [SCHEMA_SHOW(ctx)]
  }),
  toolCommand(createFieldTool, {
    name: 'field add',
    summary: 'Add a field',
    positionals: ['table_name', 'field_name'],
    examples: changeExamples('field add tasks notes --type text'),
    next: (_details, _params, ctx) => [SCHEMA_SHOW(ctx)]
  }),
  toolCommand(updateFieldTool, {
    name: 'field update',
    summary: 'Rename a field, or change its options',
    positionals: ['table_name', 'field_name'],
    examples: changeExamples('field update tasks notes --new-name details'),
    next: (_details, _params, ctx) => [SCHEMA_SHOW(ctx)]
  }),
  toolCommand(retypeFieldTool, {
    name: 'field retype',
    summary: 'Change the type of a field',
    positionals: ['table_name', 'field_name'],
    examples: changeExamples('field retype tasks estimate --type integer', { destructive: true }),
    next: (_details, _params, ctx) => [SCHEMA_SHOW(ctx)]
  }),
  toolCommand(deleteFieldTool, {
    name: 'field delete',
    summary: 'Delete a field and its data',
    positionals: ['table_name', 'field_name'],
    examples: changeExamples('field delete tasks notes', { destructive: true }),
    next: (_details, _params, ctx) => [SCHEMA_SHOW(ctx)]
  }),
  toolCommand(addRelationTool, {
    name: 'relation add',
    summary: 'Link two tables',
    description:
      'Links two tables that exist already: belongs_to adds a foreign-key column to the source table, and many_to_many creates a junction table. ' +
      `The junction table gets the grants a new table gets and no rule, so no one reaches its rows until "${CLI_NAME} access add <junction table> --rule <rule>" gives it rules. ` +
      'The source table must be a table of the app. The target can also be the users table: then each row links to a user, for example an assignee. ' +
      `To create two new tables that link, use one "${CLI_NAME} blueprint apply" in place of table add and relation add: the last example of "${CLI_NAME} blueprint apply --help" is a whole blueprint of two such tables.`,
    positionals: ['source_table', 'target_table'],
    examples: changeExamples('relation add tasks projects --field-name project_id', { plan: 'See the plan of tasks.project_id, which references projects' }),
    next: (_details, _params, ctx) => [SCHEMA_SHOW(ctx)]
  }),
  toolCommand(addRecordsTool, {
    name: 'records add',
    summary: 'Add rows to a table',
    description:
      `Adds rows to a table of the bound database as the user signed in to its app ("${CLI_NAME} app login"), under the app's own row rules. ` +
      '--records is a JSON array of rows, each an object of column name to value.',
    positionals: ['table_name'],
    examples: changeExamples(`records add tasks --records '[{"title":"Write the plan"}]'`, { plan: 'See the rows it adds; nothing changes' })
  }),
  toolCommand(updateRecordsTool, {
    name: 'records update',
    summary: 'Change rows of a table',
    description:
      `Changes rows of a table of the bound database as the user signed in to its app ("${CLI_NAME} app login"), under the app's own row rules. ` +
      '--records is a JSON array of rows, each with its primary key and the columns to change.',
    positionals: ['table_name'],
    examples: changeExamples(`records update tasks --records '[{"id":"<id>","done":true}]'`, { plan: 'See the rows it changes; nothing changes' })
  }),
  toolCommand(deleteRecordsTool, {
    name: 'records delete',
    summary: 'Delete rows of a table',
    description:
      `Deletes rows of a table of the bound database as the user signed in to its app ("${CLI_NAME} app login"). The plan names the exact rows, and what the delete does to the rows that point at them. ` +
      'Give exactly one of --rows, --where, --sample or --all.',
    input: z
      .object({
        table_name: identifierParam().describe('The table to delete rows from'),
        rows: z.array(z.string()).min(1).optional().describe('A row to delete, by primary key'),
        where: z.record(z.string(), z.unknown()).optional().meta({ minProperties: 1, description: 'Delete every row whose columns have these values, as JSON' }),
        sample: z.literal(true).optional().describe('Delete the sample rows seeded when the app was built'),
        all: z.literal(true).optional().describe('Delete every row the user signed in to the app can see')
      })
      .superRefine(checkSelector)
      .meta(ONE_SELECTOR),
    positionals: ['table_name'],
    mapInput: ({ table_name, rows, where, sample, all }) => ({
      tables: [{ table_name, ...(rows ? { rows } : {}), ...(where ? { where } : {}), ...(sample ? { sample } : {}), ...(all ? { all } : {}) }]
    }),
    toInput: (params) => {
      const tables = params.tables as Array<Record<string, unknown>> | undefined;
      return tables?.length === 1 ? tables[0] : undefined;
    },
    examples: changeExamples('records delete tasks --sample', { plan: 'See the sample rows it deletes; nothing changes', destructive: true })
  }),
  toolCommand(listRecordsTool, {
    name: 'records list',
    summary: 'Read rows of a table',
    description:
      `Reads rows of a table of the bound database as the user signed in to its app ("${CLI_NAME} app login"), so the app's row rules apply: a row they hide from that user is not listed. ` +
      'It gives every column, the key columns first, in the order of the primary key when the table has one, and at most --limit rows. Give --rows or --where to read only some rows.',
    input: z.object({
      table_name: identifierParam().describe('The table to read rows from'),
      rows: z.array(z.string()).min(1).optional().describe('A row to read, by its single-column primary key'),
      where: z.record(z.string(), z.unknown()).optional().meta({ minProperties: 1, description: 'Read only the rows whose columns have these values, as JSON' }),
      limit: z.number().int().min(1).max(500).optional().describe('The most rows to read: 50 by default, 500 at most')
    })
      .superRefine(checkRowsOrWhere)
      .meta(ROWS_OR_WHERE),
    positionals: ['table_name'],
    mapInput: (input) => input,
    examples: [
      { command: `${CLI_NAME} records list tasks` },
      { command: `${CLI_NAME} records list tasks --where '{"done":false}' --fields id,title`, description: 'Only the rows whose done is false, and only their id and title columns' }
    ],
    notes: [
      `--fields is a global flag, so the flags above do not list it: --fields id,title keeps only the id and title columns of each row (${CLI_NAME} --help).`,
      `For related rows, totals or another order, send GraphQL to the app: ${CLI_NAME} api query --plane app '<document>'.`
    ],
    data: (details) => details.rows,
    text: (details) => (details.rows.length ? undefined : details.message),
    warnings: (details) =>
      details.rows.length < details.total
        ? [
          `Showing ${details.rows.length} of ${details.total} rows of ${details.table}. ` +
            (details.total > 500 ? 'Narrow the read with --where: one read gives at most 500 rows.' : 'Narrow the read with --where or --rows, or raise --limit (500 at most).')
        ]
        : []
  }),
  toolCommand(provisionBlueprintTool, {
    name: 'blueprint apply',
    summary: 'Create tables from a blueprint',
    input: BLUEPRINT_INPUT,
    mapInput: (input) => input,
    description:
      'Creates new tables, with their fields, access rules, and the relations, indexes and constraints between them, in one plan. ' +
      'Put tables that link to each other in one blueprint, so their relations are made with them. The last example is a whole blueprint of two such tables. ' +
      'A file for --input holds the whole input as one JSON object: {"name", "description", "definition"}. ' +
      `"${CLI_NAME} help blueprint-shape" gives every key of a blueprint in words, after a valid example; --schema gives them as a JSON Schema.`,
    examples: [
      ...changeExamples('blueprint apply --input @blueprint.json', { plan: 'See the tables the blueprint makes; nothing changes' }),
      {
        command: `${CLI_NAME} blueprint apply --name ${LINKED_TABLES.name} --description '${LINKED_TABLES.description}' --definition '${JSON.stringify(LINKED_TABLES.definition)}' --dry-run`,
        description: 'See the plan of two new tables whose rows only their owner reads and changes; each album needs an artist, deleting an artist deletes the albums, and a rating is 1 to 5; nothing changes'
      }
    ],
    next: (_details, _params, ctx) => [SCHEMA_SHOW(ctx)]
  }),
  ...accessEntries,
  toolCommand(listEntityTypesTool, {
    name: 'entity-type list',
    summary: 'List the entity types',
    empty: (details) => !details.entityTypes?.length
  }),
  toolCommand(createEntityTypeTool, {
    name: 'entity-type create',
    summary: 'Create a kind of group inside the app, such as its teams',
    description:
      `${createEntityTypeTool.description} An entity type is a kind of group inside the app, for its own users; ` +
      `the organization of your Constructive account is something else: "${CLI_NAME} org" gives the steps that reach it.`,
    positionals: ['name'],
    examples: changeExamples('entity-type create team --has-invites'),
    next: (_details, _params, ctx) => [ENTITY_TYPE_LIST(ctx)]
  }),
  toolCommand(deleteEntityTypeTool, {
    name: 'entity-type delete',
    summary: 'Unregister an entity type; its table stays',
    positionals: ['entity_type_id'],
    examples: changeExamples('entity-type delete 7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f', { plan: 'See the plan; the id comes from entity-type list', destructive: true }),
    next: (_details, _params, ctx) => [ENTITY_TYPE_LIST(ctx)]
  }),
  toolCommand(listTemplatesTool, {
    name: 'template list',
    summary: 'List the templates',
    empty: (details) => details.templates.length === 0
  }),
  toolCommand(createTemplateTool, {
    name: 'template create',
    summary: 'Save this database as a template',
    positionals: ['displayName'],
    examples: changeExamples("template create 'Task tracker'"),
    next: (_details, _params, ctx) => [TEMPLATE_LIST(ctx)]
  }),
  toolCommand(applyTemplateTool, {
    name: 'template apply',
    summary: 'Create the tables of a template here',
    positionals: ['templateName'],
    examples: changeExamples("template apply 'Task tracker'"),
    next: (_details, _params, ctx) => [SCHEMA_SHOW(ctx)]
  }),
  toolCommand(updateTemplateTool, {
    name: 'template update',
    summary: 'Change the details of a template',
    positionals: ['templateName'],
    examples: changeExamples(`template update 'Task tracker' --patch '{"visibility":"public"}'`),
    next: (_details, _params, ctx) => [TEMPLATE_LIST(ctx)]
  }),
  toolCommand(deleteTemplateTool, {
    name: 'template delete',
    summary: 'Delete a template',
    positionals: ['templateName'],
    examples: changeExamples("template delete 'Task tracker'", { destructive: true }),
    next: (_details, _params, ctx) => [TEMPLATE_LIST(ctx)]
  })
];

/** Points the tools at the session of the run (`--context` or the active one), before the tool or the gate reads the host. */
const bound = async (ctx: CommandContext): Promise<void> => bindTools(await openSession(ctx), ctx.stderr);

/**
 * The tool commands of `entries`, each bound to the session of the run in every step it takes: a read's run, and a
 * change's plan and apply. `onUnrenderedCall` hears of a call a tool suggests that no command makes.
 */
export function createToolCommands(
  list: readonly ToolCommandEntry[],
  onUnrenderedCall?: (call: ToolCallSuggestion, reason: string) => void
): CommandDefinition[] {
  return toCliCommands(list, { gate, failureNext, onUnrenderedCall }).map((command): CommandDefinition => {
    if (command.effect === 'read') {
      const { run } = command;
      return { ...command, async run(input, ctx) { await bound(ctx); return run(input, ctx); } };
    }
    const { plan, apply } = command;
    return {
      ...command,
      async plan(input, ctx) {
        await bound(ctx);
        return plan(input, ctx);
      },
      async apply(input, planned, ctx) {
        await bound(ctx);
        return apply(input, planned, ctx);
      }
    };
  });
}

export const toolCommands = createToolCommands(toolEntries);

import { alignColumns, fieldLimits, type HarnessTool, type HarnessToolResult, identifierParam, strictObject } from '@agentic-kit/harness';
import { z } from 'zod';

import type { ProjectContext } from '../context';
import { failedResult, failureFromError, type Result } from '../failure';
import { generationText } from '../generated-field';
import { projectReady } from '../ready';
import { accessInputOf, asWritten, defaultText, madeBy, readTable, readTables, type SchemaField, type TableRecord, type TableSource, type WrittenRule } from '../table-access';

const ParamZod = strictObject('the input', {
  table_name: identifierParam().describe('Show only this table (snake_case); leave it out for every table.').optional(),
});
type Params = z.infer<typeof ParamZod>;

type SchemaTable = {
  name: string;
  /** Set when a node of another table made this table. */
  derivedFrom?: TableSource;
  /** Set when this is the entity table of an entity type: the name of that type. */
  entityType?: string;
  fields: SchemaField[];
  /** Every policy type of the table, each once. */
  policies: string[];
  /** Each rule that applies, in the shape a caller writes one. */
  policyRules: WrittenRule[];
};

const ruleCells = (rule: WrittenRule): string[] => [
  rule.permissive ? 'rule' : 'limit',
  rule.$type,
  rule.privileges.join(' '),
  rule.policy_role === 'authenticated' ? '' : `role ${rule.policy_role}`
];

export type DescribeSchemaDetails = {
  tables: SchemaTable[];
};

function formatText(details: DescribeSchemaDetails): string {
  if (details.tables.length === 0) return 'No tables yet.';
  const indent = (lines: string[]) => lines.map((line) => `  ${line}`);
  return details.tables
    .map((table) => [
      table.derivedFrom
        ? `${table.name}  (made by ${madeBy(table.derivedFrom)})`
        : table.entityType
          ? `${table.name}  (made by the entity type ${table.entityType})`
          : table.name,
      ...indent(
        alignColumns(
          table.fields.map((field) => [
            field.name,
            field.type,
            field.isRequired ? 'required' : '',
            field.generation ? generationText(field.generation) : defaultText(field.defaultValue),
            fieldLimits(field),
          ]),
        ),
      ),
      ...indent(alignColumns(table.policyRules.map(ruleCells)))
    ].join('\n'))
    .join('\n\n');
}

export const describeSchemaTool: HarnessTool<typeof ParamZod, DescribeSchemaDetails> = {
  name: 'describe_schema',
  label: 'Describe schema',
  description:
    'Inspect the current Constructive database schema for this project: application tables with their fields (name, type, required, default or, for a computed column, its expression and whether it is stored or virtual, and min, max and regexp when set) and every access rule that applies to each table, in the shape a rule is written, without the parts the backend sets. Give table_name for one table. Read-only.',
  promptSnippet:
    'describe_schema: list the project database tables and their fields. Read-only — call before modifying schema.',
  parameters: ParamZod,
  effect: 'read',
  async execute(params: Params, ctx) {
    const ready = await projectReady(ctx.cwd);
    if (ready.kind === 'failed') return failedResult(ready.failure, { tables: [] });

    try {
      return await describeTables(ready.value, params.table_name);
    } catch (err) {
      return failedResult(failureFromError(err, 'Failed to read schema'), { tables: [] });
    }
  },
};

async function describeTables(context: ProjectContext, tableName: string | undefined): Promise<HarnessToolResult<DescribeSchemaDetails>> {
  const read = tableName ? await readOne(context, tableName) : await readTables(context);
  if (read.kind === 'failed') return failedResult(read.failure, { tables: [] });
  const tables: SchemaTable[] = read.value.map((table) => {
    const policyRules = accessInputOf(table).policies.map(asWritten);
    return {
      name: table.name,
      ...(table.derivedFrom ? { derivedFrom: table.derivedFrom } : {}),
      ...(table.entityType ? { entityType: table.entityType } : {}),
      fields: table.fields,
      policies: [...new Set(policyRules.map((rule) => rule.$type))],
      policyRules,
    };
  });
  const details: DescribeSchemaDetails = { tables };
  return { content: [{ type: 'text', text: formatText(details) }], details };
}

async function readOne(context: ProjectContext, name: string): Promise<Result<TableRecord[]>> {
  const read = await readTable(context, name);
  return read.kind === 'failed' ? read : { kind: 'ok', value: [read.value] };
}

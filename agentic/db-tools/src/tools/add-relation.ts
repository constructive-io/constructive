import type { HarnessTool, HarnessToolResult, ToolFailure } from '@agentic-kit/harness';
import type { BlueprintDefinition } from 'node-type-registry';

import { expandBlueprintDefaults } from '../blueprint/blueprint-defaults';
import { buildBlueprint } from '../blueprint-construction';
import type { ProjectContext } from '../context';
import { DESCRIBE_SCHEMA, failedResult, failureFromError, failureText, noRowCreated, type Result, suggest } from '../failure';
import { ownedProjectReady } from '../ready';
import { resolveSchema, resolveTable, storedName, tablesTaken } from '../schema-resolve';
import { notOwnTables, readTables } from '../table-access';
import { type AddRelationParams as Params, AddRelationZod, buildRelation } from './add-relation-schema';

export type AddRelationDetails = {
  success: boolean;
  message: string;
  sourceTable?: string;
  targetTable?: string;
  fieldName?: string;
};

type ToolResult = HarnessToolResult<AddRelationDetails>;

export type AddRelationReady = ProjectContext & { ownerId: string; definition: BlueprintDefinition };

/**
 * What add_relation checks before it changes anything: an owned project, a source table of the app's own (the table
 * that gets the column), a target the tables list (the users table too), and no field or junction table of the new
 * name. It gives the relation-only blueprint it sends, whose junction table gets the grants of a new table.
 */
export async function addRelationReady(params: Params, cwd: string): Promise<Result<AddRelationReady>> {
  const type = params.relation_type ?? 'belongs_to';
  const ready = await ownedProjectReady(cwd);
  if (ready.kind === 'failed') return ready;

  // Both tables must exist: a clearer error than the backend's, and no no-op blueprint.
  let source;
  try {
    const schema = await resolveSchema(ready.value);
    const outside = await notOwnTables(
      ready.value,
      schema,
      [params.source_table],
      'A relation adds its column to the table it starts at, so it cannot start at this one. It can end at this table: give it as the target.',
    );
    if (outside) return { kind: 'failed', failure: outside };
    source = resolveTable(schema, params.source_table);
    // The backend finds a target by its name in any schema of the database, so the relation can end at a table the
    // lists show outside the app's own schema, such as the users table of its module.
    if (!schema.tables.some((table) => table.name === params.target_table)) {
      const listed = await readTables(ready.value, [params.target_table]);
      if (listed.kind === 'failed') return listed;
      if (!listed.value.some((table) => table.name === params.target_table)) resolveTable(schema, params.target_table);
    }
  } catch (err) {
    return { kind: 'failed', failure: failureFromError(err, 'Failed to resolve schema') };
  }

  const definition = expandBlueprintDefaults({ tables: [], relations: buildRelation(params) }) as unknown as BlueprintDefinition;
  if (type === 'many_to_many') {
    const taken = await tablesTaken(ready.value, [{ name: params.junction_table_name }]);
    return taken ? { kind: 'failed', failure: taken } : { kind: 'ok', value: { ...ready.value, definition } };
  }
  if (source.fields.some((field) => field.name === (storedName(params.field_name) ?? params.field_name))) {
    const again = Object.fromEntries(Object.entries(params).filter(([key]) => key !== 'field_name'));
    return {
      kind: 'failed',
      failure: {
        code: 'name-taken',
        message: `Table "${params.source_table}" already has a field named "${params.field_name}".`,
        hint: 'Try again with another field name.',
        calls: [
          suggest('add_relation', again, 'Add the relation under a field name the table does not have yet', ['field_name']),
        ],
      },
    };
  }
  return { kind: 'ok', value: { ...ready.value, definition } };
}

function fail(failure: ToolFailure): ToolResult {
  return failedResult<AddRelationDetails>(failure, { success: false, message: failureText(failure) });
}

export const addRelationTool: HarnessTool<typeof AddRelationZod, AddRelationDetails> = {
  name: 'add_relation',
  label: 'Add relation',
  description:
    'Add a relation between two EXISTING tables without recreating them: belongs_to adds a foreign-key column on the source table; many_to_many creates a junction table. Use this for relations discovered after the tables were provisioned. For brand-new related tables, prefer one blueprint that creates them together.',
  promptSnippet:
    'add_relation: link two existing tables (belongs_to FK column, or many_to_many junction). Gated.',
  parameters: AddRelationZod,
  effect: 'write',
  async execute(params: Params, ctx): Promise<ToolResult> {
    const ready = await addRelationReady(params, ctx.cwd);
    if (ready.kind === 'failed') return fail(ready.failure);
    const type = params.relation_type ?? 'belongs_to';
    const { modules, databaseId, schemaId, ownerId, definition } = ready.value;
    const uniqueName = `add_relation_${Date.now()}`;

    try {
      const created = await modules.blueprint
        .create({
          data: {
            ownerId,
            databaseId,
            name: uniqueName,
            displayName: `${params.source_table} → ${params.target_table}`,
            description: `Add ${type} relation`,
            definition: definition as unknown as Record<string, unknown>,
          },
          select: { id: true },
        })
        .unwrap();

      const blueprintId = created.createBlueprint?.blueprint?.id;
      if (!blueprintId) return fail(noRowCreated('Failed to add relation', DESCRIBE_SCHEMA));

      await buildBlueprint(modules, { blueprintId, schemaId }, { signal: ctx.signal });
    } catch (err) {
      return fail(failureFromError(err, 'Failed to add relation'));
    }

    const message =
      type === 'many_to_many'
        ? `Created junction table "${params.junction_table_name}" linking ${params.source_table} ↔ ${params.target_table}.`
        : `Added FK "${params.field_name}" on ${params.source_table} → ${params.target_table}.`;
    return {
      content: [{ type: 'text', text: message }],
      details: {
        success: true,
        message,
        sourceTable: params.source_table,
        targetTable: params.target_table,
        fieldName: params.field_name,
      },
    };
  },
};

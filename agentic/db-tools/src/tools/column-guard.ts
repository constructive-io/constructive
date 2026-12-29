import { type HarnessTool, identifierParam, nearestName, strictObject, textParam, type ToolFailure } from '@agentic-kit/harness';
import type { BlueprintNode } from 'node-type-registry';
import { z } from 'zod';

import {
  BUILT_IN_SCOPES,
  checkRule,
  type MembershipScope,
  resolveEntityTypes,
  tablesNamedAlone,
} from '../access';
import { blueprintValidator, jsonCopy } from '../access/rule-check';
import { columnsOf, type RelatedColumns } from '../access/words';
import type { ProjectContext } from '../context';
import { failedResult, failureText, type Result } from '../failure';
import { projectReady } from '../ready';
import { withPhysicalSchemas, withTableIds } from '../schema-resolve';
import {
  canonical,
  type ColumnGuardRecord,
  columnGuardWords,
  readOwnTable,
  readTables,
  type TableRecord,
} from '../table-access';
import { applyProvision, type Provision, relatedColumns, rolesFor } from './access';
import { readEntityTypes } from './entity-types';

const GUARD_RULES = ['set_true', 'set_false', 'set_values', 'not_values', 'writable_when', 'transition', 'immutable'] as const;

const SetColumnGuardZod = strictObject('the input', {
  table_name: identifierParam().describe('Name of the existing table to guard columns on'),
  columns: z.array(identifierParam()).min(1).describe('One or more existing columns of the table protected by this guard'),
  rule: z
    .enum(GUARD_RULES)
    .describe(
      'Write pattern that arms the guard: writable_when (any non-default write on insert or any change/clear on update), set_true/set_false, set_values/not_values, transition (listed "from->to" pairs on update), or immutable',
    ),
  authz: z
    .record(z.string(), z.unknown())
    .optional()
    .describe('Authz expression object (e.g. {"AuthzEntityMembership": {...}} or {"OR": [...]}) that must pass for the guarded write. Required for every rule except immutable.'),
  values: z.array(z.string()).optional().describe('Protected values for set_values, or allow-listed values for not_values'),
  allowed: z.array(z.string()).optional().describe('Guarded "from->to" transitions for rule "transition" (e.g. ["member->admin"])'),
  conditions: z
    .union([z.record(z.string(), z.unknown()), z.array(z.record(z.string(), z.unknown()))])
    .optional()
    .describe('Optional conditions on the row narrowing when the guard arms'),
  allow_system: z.boolean().optional().describe('When true, system roles bypass the guard. Default false.'),
  error_code: textParam().optional().describe('Machine-readable code prefixed onto the raised error message'),
  error_message: textParam().optional().describe('Human-readable error message raised when the guard denies a write'),
});

export type SetColumnGuardParams = z.infer<typeof SetColumnGuardZod>;

export type SetColumnGuardReady = {
  context: ProjectContext;
  table: TableRecord;
  provision: Provision;
  guard: {
    columns: string[];
    rule: SetColumnGuardParams['rule'];
    authz?: Record<string, unknown>;
    values?: string[];
    allowed?: string[];
    conditions?: SetColumnGuardParams['conditions'];
    allow_system?: boolean;
    error_code?: string;
    error_message?: string;
  };
  words: string;
};

const namesEntityType = (authz: Record<string, unknown>): boolean => {
  const text = JSON.stringify(authz);
  return (
    text.includes('"entity_type"') ||
    [...text.matchAll(/"membership_type":(\d+)/g)].some(([, number]) => !BUILT_IN_SCOPES.some((scope) => scope.membership_type === Number(number)))
  );
};

async function scopesForAuthz(context: ProjectContext, authz: Record<string, unknown>): Promise<Result<MembershipScope[]>> {
  if (!namesEntityType(authz)) return { kind: 'ok', value: [] };
  const read = await readEntityTypes(context);
  if (read.kind === 'failed') return read;
  return {
    kind: 'ok',
    value: read.value.flatMap((row) => (row.prefix && typeof row.outMembershipType === 'number' ? [{ scope: row.prefix, membership_type: row.outMembershipType }] : [])),
  };
}

/**
 * Checks a `set_column_guard` call before changing anything: the table exists, every guarded column exists on it,
 * the `AuthzColumnSecurity` parameters pass the closed registry schema, and any nested `authz` expression passes
 * closed Authz validation with resolved table IDs, physical schemas, and entity types.
 */
export async function setColumnGuardReady(params: SetColumnGuardParams, cwd: string): Promise<Result<SetColumnGuardReady>> {
  const ready = await projectReady(cwd);
  if (ready.kind === 'failed') return ready;
  const context = ready.value;
  const read = await readOwnTable(context, params.table_name);
  if (read.kind === 'failed') return read;
  const table = read.value;

  const fieldNames = table.fields.map((field) => field.name);
  const missing = params.columns.filter((col) => !fieldNames.includes(col));
  if (missing.length > 0) {
    const messages = missing.map((col) => {
      const meant = nearestName(col, fieldNames);
      return `Table "${table.name}" has no column "${col}"${meant ? `; did you mean "${meant}"?` : '.'}`;
    });
    return {
      kind: 'failed',
      failure: {
        code: 'invalid-input',
        message: messages.join(' '),
        hint: `Guard only existing columns of "${table.name}": ${fieldNames.join(', ')}.`,
      },
    };
  }

  let resolvedAuthz = params.authz;
  let related: RelatedColumns | undefined;
  if (params.authz !== undefined) {
    const synthetic = [{ $type: 'AuthzComposite', data: params.authz }];
    const label = () => 'Column guard authz';
    const tables = tablesNamedAlone(params.authz).length > 0 ? await readTables(context) : undefined;
    if (tables?.kind === 'failed') return tables;
    const named = await withTableIds(context, synthetic, tables?.value ?? [], label);
    if (named.kind === 'failed') return named;
    const rel = await relatedColumns(context, named.value, tables?.value);
    if (rel.kind === 'failed') return rel;
    related = rel.value;
    const roles = await rolesFor(context, []);
    if (roles.kind === 'failed') return roles;
    const authzProblems = checkRule('AuthzComposite', named.value[0].data, { roles: roles.value, columnsOf: columnsOf(related) });
    if (authzProblems.length > 0) {
      return {
        kind: 'failed',
        failure: {
          code: 'invalid-input',
          message: authzProblems.map((problem) => `authz${problem.path ? `.${problem.path}` : ''}: ${problem.message}`).join(' '),
          hint: 'Fix the authz expression for the column guard; each Authz node must match its closed parameter schema.',
          context: { problems: authzProblems },
        },
      };
    }
    const physical = await withPhysicalSchemas(context, named.value, label);
    if (physical.kind === 'failed') return physical;
    const physicalData = (physical.value[0].data ?? {}) as Record<string, unknown>;
    const scopes = await scopesForAuthz(context, physicalData);
    if (scopes.kind === 'failed') return scopes;
    const resolved = resolveEntityTypes([{ type: 'AuthzComposite', privileges: ['update'], permissive: true, role: 'authenticated', data: physicalData }], scopes.value);
    if (resolved.problems.length > 0) {
      return {
        kind: 'failed',
        failure: {
          code: 'invalid-input',
          message: resolved.problems.map((problem) => `authz: ${problem.message}`).join(' '),
          context: { problems: resolved.problems },
        },
      };
    }
    resolvedAuthz = resolved.policies[0].data;
  }

  const nodeData: SetColumnGuardReady['guard'] = {
    columns: params.columns,
    rule: params.rule,
    ...(resolvedAuthz !== undefined ? { authz: resolvedAuthz } : {}),
    ...(params.values !== undefined ? { values: params.values } : {}),
    ...(params.allowed !== undefined ? { allowed: params.allowed } : {}),
    ...(params.conditions !== undefined ? { conditions: params.conditions } : {}),
    ...(params.allow_system !== undefined ? { allow_system: params.allow_system } : {}),
    ...(params.error_code !== undefined ? { error_code: params.error_code } : {}),
    ...(params.error_message !== undefined ? { error_message: params.error_message } : {}),
  };

  const validate = blueprintValidator('AuthzColumnSecurityParams');
  if (!validate(jsonCopy(nodeData))) {
    const errors = (validate.errors ?? []).filter((error) => !/\/(oneOf|anyOf)\/\d+\//.test(error.schemaPath) && error.keyword !== 'if');
    const summary = errors
      .map((error) => {
        const path = error.instancePath.split('/').slice(1).join('.');
        return path ? `"${path}" ${error.message}` : `${error.message}`;
      })
      .join('; ');
    return {
      kind: 'failed',
      failure: {
        code: 'invalid-input',
        message: `Invalid AuthzColumnSecurity definition for "${table.name}": ${summary || 'schema validation failed'}.`,
        hint: 'Provide required fields for the chosen rule (authz for non-immutable rules, values for set_values/not_values, allowed for transition).',
      },
    };
  }

  const node = { $type: 'AuthzColumnSecurity', data: nodeData } as unknown as BlueprintNode;
  const provision: Provision = { nodes: [node], policies: [], useRls: table.rlsEnabled };
  const words = columnGuardWords(nodeData, related);
  return {
    kind: 'ok',
    value: { context, table, provision, guard: nodeData, words },
  };
}

/** Notes shown on the approval card for `set_column_guard`. */
export const setColumnGuardNotes = (params: SetColumnGuardParams): Array<string | undefined> => [
  `Adds/updates AuthzColumnSecurity (${params.rule}) on ${params.table_name}(${params.columns.join(', ')}).`,
];

export type SetColumnGuardDetails = {
  success: boolean;
  message: string;
  table?: string;
  guard?: ColumnGuardRecord;
};

function fail(failure: ToolFailure, table?: string) {
  return failedResult<SetColumnGuardDetails>(failure, { success: false, message: failureText(failure), ...(table ? { table } : {}) });
}

export const setColumnGuardTool: HarnessTool<typeof SetColumnGuardZod, SetColumnGuardDetails> = {
  name: 'set_column_guard',
  label: 'Set column guard',
  description:
    'Add or replace an AuthzColumnSecurity column write guard on an existing table without touching its RLS row policies or grants. Protects specific columns with BEFORE INSERT/UPDATE triggers enforcing an Authz expression (writable_when, set_true, set_false, set_values, not_values, transition, or immutable). Gated.',
  promptSnippet: 'set_column_guard: add or update an AuthzColumnSecurity column write guard on an existing table. Gated.',
  parameters: SetColumnGuardZod,
  effect: 'write',
  async execute(params: SetColumnGuardParams, ctx) {
    const ready = await setColumnGuardReady(params, ctx.cwd);
    if (ready.kind === 'failed') return fail(ready.failure);
    const { context, table, provision, guard, words } = ready.value;
    const failure = await applyProvision(context, table, provision, `Failed to set column guard on "${table.name}"`, {});
    if (failure) return fail(failure, table.name);

    const live = await readOwnTable(context, table.name);
    if (live.kind === 'failed') return fail(live.failure, table.name);
    const matched = live.value.columnGuards?.find(
      (item) => canonical(item.columns) === canonical(guard.columns) && item.rule === guard.rule,
    );
    const message = `Set column guard on "${table.name}" (${guard.columns.join(', ')}): ${words}`;
    return {
      content: [{ type: 'text', text: message }],
      details: {
        success: true,
        message,
        table: table.name,
        ...(matched ? { guard: matched } : {}),
      },
    };
  },
};

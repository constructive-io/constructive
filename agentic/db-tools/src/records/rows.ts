// What the record tools share: the app tables, read from the app API's `_meta` as the person signed in to the app;
// each record's keys as the API's field names, with "@<table>[<index>]" as the id of a sample row the host seeded;
// and one write per row, with what each row's answer was.

import { type HarnessToolResult, listed, nearestName, plural, type ToolFailure } from '@agentic-kit/harness';
import { toTableFieldName } from '@constructive-io/graphql-query/generators';

import type { ProjectContext } from '../context';
import {
  DESCRIBE_SCHEMA,
  explainAccessCall,
  failedResult,
  failureFromError,
  failureFromErrors,
  failureText,
  listRowsCall,
  NO_NEW_ROW,
  noRowCreated,
  noRowsChanged,
  type Result,
  suggest,
} from '../failure';
import { answerText, answerWords, classifyBackendErrors, type GraphQLError, lostChange, statusAdapter, thrownText } from '../graphql-http';
import { getHost } from '../host';
import { appSessionReady, projectReady } from '../ready';
import { PUBLIC, SIGNED_IN, type TablePrivilege } from '../access/policies';
import { accessInputOf, readTable, ruleWords, type TableGrants } from '../table-access';
import { relatedColumns } from '../tools/access';
import { cleanTable, findMetaTable, loadTenantTables, type RawField, type RawMetaTable, tenantExecutor, TenantGraphqlError } from './meta';

export type RecordsDetails = {
  success: boolean;
  message: string;
  tableName?: string;
  columns?: string[];
  rows?: Record<string, unknown>[];
  createdCount?: number;
  updatedCount?: number;
  asOf?: string;
  // Set when there's no valid data-plane token: the user hasn't signed into their
  // app in the Preview (or the session token expired). The renderer shows a
  // text prompt to sign in there.
  needsAuth?: boolean;
  // The app API answered ACCESS_SUSPENDED: the database is deleted or suspended.
  code?: 'database-unavailable';
  /** The rows that were not written: their place in `records` and what the backend said. */
  failedRows?: { index: number; message: string }[];
  /** The rows whose answer was lost, so their change may have been applied: their place in `records` and what came back. */
  lostRows?: { index: number; message: string }[];
};

type Verb = 'insert' | 'update';

const WORDS = {
  insert: {
    done: 'Inserted',
    what: 'new',
    into: 'into',
    action: 'Failed to insert into',
    change: 'the insert into',
    count: 'createdCount',
    noRow: NO_NEW_ROW,
    // A row the backend answers without was refused by, or is hidden by, the read rule.
    noRows: (action: string, tableName: string): ToolFailure => ({
      ...noRowCreated(action),
      hint: "The table's read rules may hide the new row from this person: read the rules of the table to see who they let read.",
      calls: [explainAccessCall(tableName)],
    }),
  },
  update: {
    done: 'Updated',
    what: 'changed',
    into: 'in',
    action: 'Failed to update',
    change: 'the update of',
    count: 'updatedCount',
    noRow: 'The backend answered without the row, so it does not exist, or this account may not change or read it.',
    noRows: (action: string, tableName: string) => noRowsChanged(action, explainAccessCall(tableName)),
  },
} as const;

export const UNAVAILABLE =
  "The app database is unavailable: the backend answered ACCESS_SUSPENDED, so it was deleted or is suspended. Retrying won't help until it is restored.";

export const isSuspended = (errors: readonly GraphQLError[]) => classifyBackendErrors(errors) === 'suspended';

type RecordsFlags = { success: boolean; message: string; needsAuth?: boolean; code?: 'database-unavailable' };

export function recordsFailed<D extends RecordsFlags = RecordsDetails>(failure: ToolFailure, extra: Partial<NoInfer<D>> = {}): HarnessToolResult<D> {
  const flag = failure.code === 'app-signed-out' ? { needsAuth: true } : failure.code === 'database-unavailable' ? { code: failure.code } : {};
  return failedResult<D>(failure, { success: false, message: failureText(failure), ...flag, ...extra } as D);
}

export const invalid = (message: string): Result<never> => ({ kind: 'failed', failure: { code: 'invalid-input', message, calls: [DESCRIBE_SCHEMA] } });

/** The app's tables as the person signed in to the app sees them, and the API to reach them. */
export type AppReady = {
  context: ProjectContext;
  token: string;
  userId?: string;
  email?: string;
  /** The app's own API, as the person signed in to the app. */
  adapter: ReturnType<typeof statusAdapter>;
  tables: RawMetaTable[];
};

export type RecordsReady = AppReady & {
  table: RawMetaTable;
  /** The records with each key as the API's field name. */
  records: Record<string, unknown>[];
};

/** The project, its data endpoint, an app sign-in, and the tables of the app's API; `done` ends a suspended message. */
export async function appReady(cwd: string, done: string): Promise<Result<AppReady>> {
  const ready = await projectReady(cwd);
  if (ready.kind === 'failed') return ready;
  if (!ready.value.dataEndpoint) {
    return {
      kind: 'failed',
      failure: {
        code: 'missing-credentials',
        message: 'Cannot resolve the app data endpoint (the project binding names no database).',
        hint: 'Bind this directory to its database again (the person approves it), then retry.',
      },
    };
  }
  const session = await appSessionReady(ready.value);
  if (session.kind === 'failed') return session;
  // Keeps the status and extensions.code that the SDK adapter drops.
  const adapter = statusAdapter(ready.value.dataEndpoint, { Authorization: `Bearer ${session.value.token}` });
  let tables: RawMetaTable[];
  try {
    tables = await loadTenantTables(tenantExecutor(adapter));
  } catch (err) {
    if (err instanceof TenantGraphqlError) {
      const failure = isSuspended(err.errors)
        ? { code: 'database-unavailable' as const, message: `${UNAVAILABLE} No rows were ${done}.` }
        : failureFromErrors(err.errors, 'Failed to read schema from the app database');
      return { kind: 'failed', failure };
    }
    return { kind: 'failed', failure: failureFromError(err, 'Failed to query the app database schema') };
  }
  return { kind: 'ok', value: { context: ready.value, ...session.value, adapter, tables } };
}

/**
 * What a records call checks before it writes anything: the project, its data endpoint, an app
 * sign-in, the table on the app's API, and every record's keys and seeded-row values.
 */
export async function recordsReady(
  verb: Verb,
  params: { table_name: string; records: Record<string, unknown>[] },
  cwd: string,
): Promise<Result<RecordsReady>> {
  const ready = await appReady(cwd, WORDS[verb].done.toLowerCase());
  if (ready.kind === 'failed') return ready;
  const table = findMetaTable(ready.value.tables, params.table_name);
  if (!table) {
    return {
      kind: 'failed',
      failure: {
        code: 'not-found',
        message: `Table "${params.table_name}" was not found in the app database.`,
        hint: 'Check the table names that exist, then retry.',
        calls: [DESCRIBE_SCHEMA],
      },
    };
  }
  const named = params.records.some((record) => Object.values(record).some(isRowRef));
  const seeded = named ? await seededIds(cwd) : ({ kind: 'ok', value: new Map() } as const);
  if (seeded.kind === 'failed') return seeded;
  const records: Record<string, unknown>[] = [];
  for (const [index, record] of params.records.entries()) {
    const row = recordAsFields(table, params.table_name, index, record, seeded.value, verb === 'update');
    if (row.kind === 'failed') return row;
    records.push(row.value);
  }
  return { kind: 'ok', value: { ...ready.value, table, records } };
}

export const fieldsOf = (table: RawMetaTable): RawField[] => (table.fields ?? []).filter((f): f is RawField => Boolean(f));

export const columnOf = (field: RawField): string => field.columnName ?? field.name;

/** A row the API returned, under the column names of the given fields, in their order. */
export const asColumns = (node: Record<string, unknown>, fields: readonly RawField[]): Record<string, unknown> =>
  Object.fromEntries(fields.filter((field) => field.name in node).map((field) => [columnOf(field), node[field.name]]));

/** The columns of the table's primary key, in the order of its fields; none when it has no primary key. */
export const keyFieldsOf = (table: RawMetaTable): RawField[] => fieldsOf(table).filter((field) => field.isPrimaryKey);

/** The table's single-column primary key, or undefined for none or a composite one. */
export function primaryKeyOf(table: RawMetaTable): RawField | undefined {
  const keys = keyFieldsOf(table);
  return keys.length === 1 ? keys[0] : undefined;
}

const ROW_REF = /^@([a-z][a-z0-9_]*)\[(\d+)\]$/i;

export const isRowRef = (value: unknown): value is string => typeof value === 'string' && ROW_REF.test(value);

export const tableKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

export type SeededIds = ReadonlyMap<string, readonly (string | null)[]>;

/** The ids of the sample rows the host seeded, by `tableKey`; none on a host that seeds no rows. */
export async function seededIds(cwd: string): Promise<Result<SeededIds>> {
  const host = getHost();
  if (!host.seededRows) return { kind: 'ok', value: new Map() };
  try {
    const rows = (await host.seededRows(cwd)) ?? {};
    return { kind: 'ok', value: new Map(Object.entries(rows).map(([table, ids]) => [tableKey(table), ids])) };
  } catch (err) {
    return { kind: 'failed', failure: { code: 'failed', message: `Could not read the sample rows seeded for this project: ${thrownText(err)}` } };
  }
}

const isEmpty = (value: unknown) => value === undefined || value === null || value === '';

/**
 * A record with each key as the API's field name. A key may be a field name or a column name, and the field name's
 * value wins when both carry one; an empty value never replaces a given one. With nothing but empty values, a column
 * is left out so the server's default applies, or set to null when `clear`. A "@<table>[<index>]" value becomes that
 * seeded row's id.
 */
export function recordAsFields(
  table: RawMetaTable,
  tableName: string,
  index: number,
  record: Record<string, unknown>,
  seeded: SeededIds,
  clear: boolean,
): Result<Record<string, unknown>> {
  const fields = fieldsOf(table);
  const unknown = notAColumn(table, tableName, Object.keys(record));
  if (unknown) return invalid(`Row ${index} names ${unknown}`);
  const row: Record<string, unknown> = {};
  for (const field of fields) {
    const given = [field.name, columnOf(field)].filter((key) => Object.hasOwn(record, key)).map((key) => record[key]);
    if (given.length === 0) continue;
    const value = given.find((v) => !isEmpty(v));
    if (value === undefined) {
      if (clear) row[field.name] = null;
      continue;
    }
    const id = seededValue(value, seeded);
    if (id === undefined) return invalid(`Row ${index} names "${value}", but no sample row was seeded there: use the row's id.`);
    row[field.name] = id;
  }
  return { kind: 'ok', value: row };
}

/** The value, or the id of the seeded row a "@<table>[<index>]" value names: undefined when none was seeded there. */
export function seededValue(value: unknown, seeded: SeededIds): unknown {
  const ref = typeof value === 'string' ? value.match(ROW_REF) : null;
  return ref ? seeded.get(tableKey(ref[1]))?.[Number(ref[2])] ?? undefined : value;
}

/** The first key that names no column (or field) of the table, with the column to use instead, as the end of a sentence. */
export function notAColumn(table: RawMetaTable, tableName: string, keys: readonly string[]): string | undefined {
  const fields = fieldsOf(table);
  const names = new Set(fields.flatMap((field) => [field.name, columnOf(field)]));
  const unknown = keys.find((key) => !names.has(key));
  if (unknown === undefined) return undefined;
  const columns = fields.map(columnOf);
  const nearest = nearestName(unknown, columns);
  const next = nearest ? `use "${nearest}".` : `its columns are ${listed(columns.map((c) => `"${c}"`))}.`;
  return `"${unknown}", which is not a column of ${tableName}: ${next}`;
}

/** The field a key names, by its field name or its column name. */
export const fieldNamed = (table: RawMetaTable, key: string): RawField | undefined =>
  fieldsOf(table).find((field) => field.name === key) ?? fieldsOf(table).find((field) => columnOf(field) === key);

/**
 * The columns the grants let a signed-in person use for the privilege: every column, the columns named, or none when
 * no grant gives it. A grant to public is a grant to every role.
 */
function grantedColumns(grants: TableGrants, privilege: TablePrivilege): '*' | string[] | undefined {
  const columns: Array<'*' | string[]> = grants
    .filter((grant) => grant.roles.includes(SIGNED_IN) || grant.roles.includes(PUBLIC))
    .flatMap((grant) => grant.privileges)
    .filter((item) => String(Array.isArray(item) ? item[0] : item).toLowerCase() === privilege)
    .map((item) => (Array.isArray(item) && Array.isArray(item[1]) && item[1].length ? item[1].map(String) : '*'));
  if (!columns.length) return undefined;
  return columns.includes('*') ? '*' : [...new Set(columns.flatMap((named) => [...named]))];
}

/**
 * Why a refused insert or update of the table was refused, as far as the stored grants and rules say, as the hint of
 * the refusal. A missing grant refuses before any rule is read, so it is named first and alone. Otherwise the rules the
 * row had to pass, in the same sentences the read of the table's rules gives, which say what each rule checks and
 * nothing of any row or person. Nothing when the table cannot be read, or when row security is off and the grants cover
 * the write, so the refusal keeps the hint it had.
 */
async function refusingRules(context: ProjectContext, tableName: string, verb: Verb): Promise<string | undefined> {
  try {
    const stored = await readTable(context, tableName);
    if (stored.kind === 'failed') return undefined;
    const access = accessInputOf(stored.value);
    const grants = access.grants ?? [];
    const write = grantedColumns(grants, verb);
    const read = grantedColumns(grants, 'select');
    const ungranted: TablePrivilege[] = [...(write ? [] : [verb]), ...(read ? [] : ['select' as const])];
    // A grant to another role may be the one the person acts under, so it is named beside the rules, not instead of them.
    const holders = (privilege: TablePrivilege) =>
      grants
        .filter((grant) => grant.privileges.some((item) => String(Array.isArray(item) ? item[0] : item).toLowerCase() === privilege))
        .flatMap((grant) => grant.roles)
        .filter((role) => role !== 'anonymous');
    const onlyOthers = ungranted.filter((privilege) => holders(privilege).length > 0);
    if (ungranted.length > onlyOthers.length) {
      const readBack = write ? ` The row is read back after the ${verb}, so the ${verb} needs it.` : '';
      return `"${tableName}" does not grant ${ungranted.join(' or ')} to ${SIGNED_IN}, so no one signed in to the app may ${ungranted[0]} its rows, whatever its rules say.${readBack} Grant it, or read the rules and grants of the table.`;
    }
    const someColumns = [
      ...onlyOthers.map((privilege) => `The table grants ${privilege} only to ${listed([...new Set(holders(privilege))])}, not to ${SIGNED_IN}, so a person who does not act under that role is refused whatever the rules say.`),
      ...(Array.isArray(write) ? [`The grant of ${verb} covers only the columns ${listed(write)}, so a row that gives another column is refused too.`] : []),
      ...(Array.isArray(read) ? [`The grant of select covers only the columns ${listed(read)}, so a row read back with another column is refused too.`] : []),
    ];
    if (access.rls_enabled === false) return someColumns.length ? someColumns.join(' ') : undefined;
    const related = await relatedColumns(context, stored.value.policyRules);
    if (related.kind === 'failed') return undefined;
    // The person is signed in to the app, so a rule for people who are not signed in does not decide for them; a rule
    // for public holds for every role, so it is named as one of theirs.
    const apply = access.policies.filter((policy) => policy.role !== 'anonymous');
    const words = (privilege: TablePrivilege, permissive: boolean) =>
      apply
        .filter((policy) => policy.privileges.includes(privilege) && (policy.permissive !== false) === permissive)
        .map((policy) => {
          const check = privilege === 'update' && policy.with_check ? ` A changed row must pass instead: ${ruleWords(policy.with_check.type, policy.with_check.data ?? {}, related.value)}` : '';
          return `${policy.role && policy.role !== 'authenticated' && policy.role !== 'public' ? `(only for the role ${policy.role}) ` : ''}${ruleWords(policy.type, policy.data, related.value)}${check}`;
        });
    const rules = words(verb, true);
    const limits = words(verb, false);
    const reads = words('select', true);
    const readLimits = words('select', false);
    const act = verb === 'insert' ? `A new row of "${tableName}"` : `The row to change in "${tableName}"`;
    if (rules.length === 0) {
      return [`"${tableName}" has no rule for ${verb}, so its rules let no one ${verb}: add one, or read the rules of the table.`, ...someColumns].join(' ');
    }
    return [
      `${act} must pass ${rules.length === 1 ? 'this rule' : 'one of these rules'}: ${rules.join(' ')}`,
      ...(limits.length ? [`It must also pass ${limits.length === 1 ? 'this limit' : 'each of these limits'}: ${limits.join(' ')}`] : []),
      reads.length
        ? `The row is read back after the ${verb}, so it must pass ${reads.length === 1 ? 'this read rule' : 'one of these read rules'} too: ${reads.join(' ')}`
        : `The row is read back after the ${verb}, and "${tableName}" has no rule for select, so no one may read it.`,
      ...(readLimits.length ? [`And ${readLimits.length === 1 ? 'this read limit' : 'each of these read limits'}: ${readLimits.join(' ')}`] : []),
      ...someColumns,
      `${onlyOthers.length ? 'If the person does act under that role, the row, or the person,' : 'The row, or the person signed in to the app,'} does not pass one of the rules: check the values the rules read in the row, such as the id it gives for an owner, an organization or a team. A credential that may only read is refused the same way.`,
    ].join(' ');
  } catch {
    return undefined;
  }
}

/** One write per input, in order, until the database is suspended, and the call's result from each row's answer. */
export async function writeRecords(
  verb: Verb,
  tableName: string,
  { adapter, context, table: rawTable }: RecordsReady,
  mutation: string,
  mutationName: string,
  inputs: readonly Record<string, unknown>[],
): Promise<HarnessToolResult<RecordsDetails>> {
  const words = WORDS[verb];
  const table = cleanTable(rawTable);
  const singularName = toTableFieldName(table.name, table);
  const rows: Record<string, unknown>[] = [];
  const errors: GraphQLError[] = [];
  const failedRows: { index: number; message: string }[] = [];
  const lostRows: { index: number; message: string }[] = [];
  let suspended = false;
  for (const [index, input] of inputs.entries()) {
    let rowErrors: GraphQLError[];
    try {
      const result = await adapter.execute<Record<string, unknown>>(mutation, { input });
      if (result.ok) {
        const row = (result.data?.[mutationName] as Record<string, unknown> | undefined)?.[singularName] as Record<string, unknown> | undefined;
        if (row) rows.push(row);
        else failedRows.push({ index, message: words.noRow });
        continue;
      }
      if (isSuspended(result.errors)) {
        suspended = true;
        break;
      }
      rowErrors = result.errors;
    } catch (err) {
      // The request threw before any answer came back, so the error is the local one.
      rowErrors = [{ message: thrownText(err), extensions: { code: 'NETWORK' } }];
    }
    errors.push(...rowErrors);
    if (lostChange(rowErrors)) lostRows.push({ index, message: answerWords(rowErrors) });
    else failedRows.push({ index, message: answerText(rowErrors) });
  }

  const done = words.done.toLowerCase();
  const details = {
    tableName: rawTable.name,
    columns: table.fields.map((f) => f.name),
    rows,
    [words.count]: rows.length,
    asOf: new Date().toISOString(),
  };
  const failed = (failure: ToolFailure) =>
    recordsFailed(failure, { ...(rows.length > 0 ? details : {}), ...(failedRows.length > 0 ? { failedRows } : {}), ...(lostRows.length > 0 ? { lostRows } : {}) });
  if (suspended) {
    const message = rows.length > 0 ? `${UNAVAILABLE} ${plural(rows.length, 'row')} ${rows.length === 1 ? 'was' : 'were'} ${done} before it stopped.` : `${UNAVAILABLE} No rows were ${done}.`;
    return failed({ code: 'database-unavailable', message });
  }
  const key = primaryKeyOf(rawTable)?.name;
  const lost = { table: tableName, keys: keyValues(lostRows.map(({ index }) => inputs[index]), key) };
  if (rows.length === 0) {
    const action = `${words.action} "${tableName}"`;
    if (!errors.length) return failed(words.noRows(action, tableName));
    const failure = failureFromErrors(errors, action, { rows: lost, change: `${words.change} "${tableName}"` });
    const rules = failure.code === 'permission-denied' ? await refusingRules(context, tableName, verb) : undefined;
    return failed(rules ? { ...failure, hint: rules } : failure);
  }
  if (failedRows.length > 0 || lostRows.length > 0) {
    const parts = [
      ...(failedRows.length ? [`${failedRows.length} ${failedRows.length === 1 ? 'was' : 'were'} not ${done} (row ${failedRows[0].index}: ${failedRows[0].message})`] : []),
      ...(lostRows.length ? [`${lostRows.length} got no answer, so ${lostRows.length === 1 ? 'it' : 'they'} may have been ${done} (row ${lostRows[0].index}: ${lostRows[0].message})`] : []),
    ];
    const hints = [
      ...(lostRows.length ? ['Read back the rows in details.lostRows before you try them again: the change may be there already.'] : []),
      ...(failedRows.length ? [`Fix the rows listed in details.failedRows, then try again with only those rows: the ${done} rows stay.`] : []),
    ];
    return failed({
      code: 'partial',
      message: `${words.done} ${rows.length} of ${inputs.length} rows ${words.into} ${tableName}; ${parts.join(', and ')}.`,
      hint: hints.join(' '),
      ...(lostRows.length ? { calls: [listRowsCall(lost)] } : {}),
    });
  }

  const message = `${words.done} ${plural(rows.length, 'row')} ${words.into} ${tableName}.${verb === 'insert' ? keysLine(rows, key) : ''}`;
  const keys = keyValues(rows, key);
  return {
    content: [{ type: 'text', text: message }],
    details: { success: true, message, ...details },
    ...(keys.length ? { calls: [suggest('list_records', { table_name: tableName, rows: keys }, `See the ${words.what} rows as the user signed in to the app reads them`)] } : {}),
  };
}

/** The values of the key in the records that name one: an update input names its row, an insert input does not. */
const keyValues = (records: readonly Record<string, unknown>[], key: string | undefined): Array<string | number> =>
  key ? records.map((record) => record[key]).filter((value): value is string | number => typeof value === 'string' || typeof value === 'number') : [];

/** The line that gives the new rows' keys, so a later call can point another row at one. */
function keysLine(rows: readonly Record<string, unknown>[], key: string | undefined): string {
  const keys = key ? rows.map((row) => row[key]).filter((value) => value !== undefined && value !== null) : [];
  const values = keys.map((value) => JSON.stringify(value)).join(', ');
  if (keys.length === 0) return '';
  return keys.length === 1 ? `\nThe new row's ${key} value: ${values}.` : `\nThe new rows' ${key} values, in insert order: ${values}.`;
}

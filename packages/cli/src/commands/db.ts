import { type ChangeCommand, CliError, type CommandContext, ExitCode, type InputSchema, type Planned, type ReadCommand } from '@agentic-kit/command';
import { type HttpGraphQLResponse, postGraphQL, PROJECT_FILE, provisionDatabase, type ProvisionDatabaseDetails, stepUpWords } from '@agentic-kit/db-tools';
import { alignColumns, listed } from '@agentic-kit/harness';
import { z } from 'zod';

import type { CliCode } from '../errors';
import {
  activeBackend,
  backendError,
  bindTools,
  boundDatabaseId,
  changeExamples,
  CLI_NAME,
  type ControlPlane,
  controlPlane,
  databaseLabel,
  databaseNext,
  type DatabaseState,
  databaseState,
  databaseText,
  dayOf,
  openSession,
  PASSWORD_STDIN,
  planAccount,
  readCode,
  readPassword,
  type Session
} from '../session';

export interface DatabaseRow {
  id: string;
  name: string;
  ownerId: string | null;
  /** Owned by the signed-in account: only these can be bound with db use. */
  yours: boolean;
  /** The database this directory is bound to. */
  bound: boolean;
  createdAt: string | null;
}

type DatabaseNode = { id: string; name: string | null; ownerId: string | null; createdAt: string | null };

const LIST_DATABASES = `
  query ListDatabases {
    databases(first: 100, orderBy: [CREATED_AT_DESC]) {
      nodes { id name ownerId createdAt }
    }
  }`;

async function listDatabases(plane: ControlPlane, session: Session, cwd: string): Promise<DatabaseRow[]> {
  const response = await postGraphQL<{ databases: { nodes: DatabaseNode[] } | null }>({
    endpoint: plane.endpoint,
    headers: { Authorization: `Bearer ${plane.bearer}` },
    query: LIST_DATABASES
  });
  if (response.errors.length > 0) throw backendError(response, 'Listing the databases', session);
  const bound = await boundDatabaseId(cwd, session);
  return (response.data?.databases?.nodes ?? []).map((node) => ({
    id: node.id,
    name: node.name ?? '',
    ownerId: node.ownerId,
    yours: node.ownerId === plane.userId,
    bound: bound.status === 'valid' && node.id === bound.value,
    createdAt: node.createdAt
  }));
}

/**
 * The databases as a table: `*` marks the bound one, and OWNER shows only when the list holds a database of another
 * owner. A terminal also gets a line that says what `*` means.
 */
function databasesText(rows: DatabaseRow[], ctx: CommandContext): string {
  if (!rows.length) return 'No databases yet.';
  const owners = rows.some((row) => !row.yours);
  const table = ctx.table(
    ['', 'NAME', 'ID', 'CREATED', ...(owners ? ['OWNER'] : [])],
    rows.map((row) => [row.bound ? '*' : '', row.name ?? '', row.id, row.createdAt ? dayOf(row.createdAt) : '', ...(owners ? [row.yours ? 'you' : row.ownerId ?? ''] : [])])
  );
  const marked = rows.some((row) => row.bound) && (ctx.stdout as { isTTY?: boolean }).isTTY;
  return marked ? `${table}\n* bound to this directory` : table;
}

const dbList: ReadCommand<InputSchema, DatabaseRow[]> = {
  name: 'db list',
  summary: 'List your databases',
  description: 'The newest 100 databases the signed-in account can see. In text, * marks the one this directory is bound to.',
  effect: 'read',
  async run(_input, ctx) {
    const session = await openSession(ctx);
    const rows = await listDatabases(controlPlane(session), session, ctx.cwd);
    return {
      data: rows,
      text: databasesText(rows, ctx),
      next: rows.some((row) => row.yours)
        ? [ctx.next(['db', 'use', { placeholder: 'name-or-id' }], 'Bind this directory to one of yours')]
        : [ctx.next(['db', 'create', { placeholder: 'name' }], 'Create a database for this directory')]
    };
  }
};

/** A failed provisionDatabase call, worded for the CLI where the host-side wording would not fit. */
function bindError(details: ProvisionDatabaseDetails, name: string): CliError {
  if (details.code === 'binding-live') {
    return new CliError<CliCode>({
      code: 'binding-live',
      message: `This directory is already bound to the live database ${details.databaseId}, so it was not bound to "${name}".`,
      hint: `Run "${CLI_NAME} db use" in a directory that is not bound yet, or remove its ${PROJECT_FILE} first.`,
      details
    });
  }
  return new CliError<CliCode>({
    code: details.code ?? 'failed',
    message: details.message,
    exitCode: details.code === 'signed-out' ? ExitCode.signInRequired : ExitCode.failure,
    details
  });
}

const DbUseInput = z.object({ database: z.string().describe('Name or ID of the database, as db list shows it') });

const dbUse: ChangeCommand<typeof DbUseInput, unknown, Planned & { database: DatabaseRow }> = {
  name: 'db use',
  summary: 'Bind this directory to a database',
  description:
    'Writes the project id to .constructive/project.json in this directory and the database link to the shared project store. Only a database the signed-in account owns can be bound, and only in a directory that is not bound to a live database yet.',
  effect: 'write',
  input: DbUseInput,
  positionals: ['database'],
  examples: changeExamples('db use my-app'),
  async plan({ database }, ctx) {
    const session = await openSession(ctx);
    bindTools(session);
    const plane = controlPlane(session);
    const rows = await listDatabases(plane, session, ctx.cwd);
    const matches = rows.filter((row) => row.id === database || row.name === database);
    if (matches.length === 0) {
      throw new CliError<CliCode>({
        code: 'not-found',
        message: `This account sees no database named or with the ID "${database}".`,
        next: [ctx.next(['db', 'list'], 'List the databases you can bind')]
      });
    }
    if (matches.length > 1) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: `${matches.length} databases are named "${database}".`,
        hint: 'Pass the ID of the one you mean.',
        exitCode: ExitCode.usage,
        next: [ctx.next(['db', 'list'], 'See their IDs')]
      });
    }
    const [target] = matches;
    return {
      plan: {
        title: `Bind this directory to ${target.name ?? target.id}`,
        message: [`directory: ${ctx.cwd}`, `~ binding  -> ${databaseLabel(target.name, target.id)}`].join('\n'),
        target: {
          kind: 'database',
          database: { name: target.name, id: target.id },
          apiEndpoint: plane.endpoint,
          account: planAccount(session)
        }
      },
      database: target
    };
  },
  async apply(_input, { database: target }, ctx) {
    bindTools(await openSession(ctx));
    const details = await provisionDatabase({ databaseName: target.name, adopt: target.id }, { cwd: ctx.cwd, signal: ctx.signal });
    if (!details.success) throw bindError(details, target.name);
    return { data: details, text: details.message, id: target.id, next: [ctx.next(['schema', 'show'], 'See its tables')] };
  }
};

const dbStatus: ReadCommand<InputSchema, DatabaseState> = {
  name: 'db status',
  summary: 'Show whether the bound database is live',
  description:
    'Reads the binding of this directory (.constructive/project.json and the shared project store) and asks the backend about its database: found, suspended, missing (deleted, or access lost) or unreachable. ' +
    'A binding with a value that is not of its form is invalid, and it is neither sent nor shown.',
  effect: 'read',
  async run(_input, ctx) {
    const session = await openSession(ctx);
    bindTools(session);
    const state = await databaseState(ctx.cwd, session);
    return { data: state, text: alignColumns([['database', databaseText(state)]]).join('\n'), next: databaseNext(state, session) };
  }
};

/** The database `database` names among the account's, or the bound one; a refusal that says which to name otherwise. */
async function targetDatabase(database: string | undefined, plane: ControlPlane, session: Session, cwd: string, ctx: Parameters<ChangeCommand<InputSchema, unknown, Planned>['plan']>[1]): Promise<DatabaseRow> {
  const rows = await listDatabases(plane, session, cwd);
  const matches = database === undefined ? rows.filter((row) => row.bound) : rows.filter((row) => row.id === database || row.name === database);
  if (matches.length === 1) return matches[0];
  throw new CliError<CliCode>({
    code: matches.length ? 'invalid-input' : database === undefined ? 'not-bound' : 'not-found',
    message: matches.length
      ? `${matches.length} databases are named "${database}".`
      : database === undefined
        ? 'This directory is bound to no database this account sees, so name the one to delete.'
        : `This account sees no database named or with the ID "${database}".`,
    ...(matches.length ? { hint: 'Pass the ID of the one you mean.', exitCode: ExitCode.usage } : {}),
    next: [ctx.next(['db', 'list'], 'See the databases and their IDs')]
  });
}

/**
 * One step-up request to the auth plane with the person's credential: the backend's public code when it refused, or the
 * `result` of its one root field.
 */
async function stepUp(session: Session, query: string, variables?: Record<string, unknown>): Promise<{ code: string } | { result: unknown }> {
  const backend = activeBackend(session)!;
  const response = await postGraphQL<Record<string, { result?: unknown } | null>>({
    endpoint: backend.authEndpoint,
    headers: { Authorization: `Bearer ${controlPlane(session).bearer}` },
    query,
    ...(variables ? { variables } : {})
  });
  const code = response.errors[0]?.extensions?.code;
  if (typeof code === 'string') return { code };
  if (response.errors.length > 0) throw backendError(response, 'Checking that it is you', session);
  return { result: Object.values(response.data ?? {})[0]?.result };
}

// A backend that predates STEP_UP_REQUIRED still answers this code, which on main meant an emailed code.
const OLD_STEP_UP_CODE = 'STEP_UP_REQUIRED_MFA';

function stepUpRefusal(errors: HttpGraphQLResponse<unknown>['errors']): { code: string; context: Record<string, unknown> } | undefined {
  const extensions = errors[0]?.extensions;
  if (extensions?.code === OLD_STEP_UP_CODE) return { code: extensions.code, context: { methods: ['email_code'] } };
  if (extensions?.code !== 'STEP_UP_REQUIRED') return undefined;
  const { context } = extensions as { context?: unknown };
  return { code: extensions.code, context: context && typeof context === 'object' ? (context as Record<string, unknown>) : {} };
}

function offersEmailedCode(context: Record<string, unknown>): boolean {
  return Array.isArray(context.methods) && context.methods.includes('email_code');
}

const METHOD_WORDS: Record<string, string> = { totp: 'your authenticator app' };

function stepUpWithoutEmailedCode(label: string, refusal: { code: string; context: Record<string, unknown> }): CliError {
  const methods: unknown[] = Array.isArray(refusal.context.methods) ? refusal.context.methods : [];
  const named = methods.flatMap((method): string[] => {
    const word = METHOD_WORDS[String(method)];
    return word ? [word] : [];
  });
  const way = named.length ? ` Meet it with ${listed(named, 'or')} instead.` : '';
  return new CliError<CliCode>({
    code: 'step-up-required',
    message: `Deleting ${label} needs ${stepUpWords(refusal.context) || 'a step-up'}, so nothing was deleted. This CLI can only take an emailed code for a step-up.${way}`,
    exitCode: ExitCode.signInRequired,
    details: { serverCode: refusal.code }
  });
}

const VERIFY_PASSWORD = 'mutation StepUpPassword($input: VerifyPasswordInput!) { verifyPassword(input: $input) { result } }';
const SEND_CODE = 'mutation StepUpSend { sendStepUpCode(input: { method: "email" }) { result } }';
const VERIFY_CODE = 'mutation StepUpCode($input: VerifyStepUpCodeInput!) { verifyStepUpCode(input: $input) { result } }';
const DELETE_DATABASE = 'mutation DeleteDatabase($input: DeleteDatabaseInput!) { deleteDatabase(input: $input) { clientMutationId } }';

const DbDeleteInput = z.object({
  database: z.string().optional().describe('The name or ID of the database to delete (default: the one this directory is bound to)'),
  ...PASSWORD_STDIN,
  code_stdin: z.boolean().optional().meta({ description: 'Read the code the backend emailed you from stdin; on a terminal it is asked for', 'x-delivery': true })
});

const STEP_UP_WORDS = 'It needs your password, and a code the backend emails you: deleting a database asks for both.';

const dbDelete: ChangeCommand<typeof DbDeleteInput, unknown, Planned & { database: DatabaseRow }> = {
  name: 'db delete',
  summary: 'Delete a database and everything in it',
  description:
    'Deletes the database the name or ID gives (default: the one this directory is bound to), with its tables, rows and files. This is a platform operation only: the shared project store is not changed, so a project that used the database keeps its cached endpoints, and resolution names the phantom. ' +
    `${STEP_UP_WORDS} The password comes from a prompt or --password-stdin; the code from a prompt, or from a second run with --code-stdin. The account must have email codes on.`,
  effect: 'destructive',
  input: DbDeleteInput,
  positionals: ['database'],
  examples: changeExamples('db delete old-app', { plan: 'See what it deletes; nothing changes', secret: true, scriptNote: 'it emails a code, then says the second step' }),
  async plan({ database }, ctx) {
    const session = await openSession(ctx);
    bindTools(session);
    const plane = controlPlane(session);
    const target = await targetDatabase(database, plane, session, ctx.cwd, ctx);
    if (!target.yours) {
      throw new CliError<CliCode>({ code: 'permission-denied', message: `${databaseLabel(target.name, target.id)} belongs to another account, so this account can't delete it.` });
    }
    return {
      plan: {
        title: `Delete database ${target.name || target.id}`,
        message: [
          `- database  ${databaseLabel(target.name, target.id)}, with its tables, rows and files`,
          '! This cannot be undone.',
          `! ${STEP_UP_WORDS}`
        ].join('\n'),
        target: { kind: 'database', database: { name: target.name, id: target.id }, apiEndpoint: plane.endpoint, account: planAccount(session) }
      },
      database: target
    };
  },
  async apply(input, { database: target }, ctx) {
    const session = await openSession(ctx);
    const label = databaseLabel(target.name, target.id);
    const code = (stdin: boolean | undefined) => readCode(ctx, { stdin, command: 'db delete', prompt: 'Code from your email', cause: `the deletion of ${label}` });
    // A step that did not answer true: the backend's code when it refused, else a wrong password or code.
    const check = (answer: { code: string } | { result: unknown }, step: string): void => {
      if ('result' in answer && answer.result === true) return;
      if ('code' in answer) throw new CliError<CliCode>({ code: 'failed', message: `The backend refused the ${step} (${answer.code}), so nothing was deleted.` });
      throw new CliError<CliCode>({ code: 'invalid-credentials', message: `The backend did not accept the ${step}, so nothing was deleted.`, hint: 'Check it, then run db delete again.', exitCode: ExitCode.signInRequired });
    };
    if (input.code_stdin) {
      check(await stepUp(session, VERIFY_CODE, { input: { code: await code(true) } }), 'code');
    } else {
      const password = await readPassword(ctx, { stdin: input.password_stdin, command: 'db delete', prompt: 'Password', cause: `the deletion of ${label}` });
      check(await stepUp(session, VERIFY_PASSWORD, { input: { password } }), 'password');
    }
    const remove = () => postGraphQL<unknown>({ endpoint: controlPlane(session).endpoint, headers: { Authorization: `Bearer ${controlPlane(session).bearer}` }, query: DELETE_DATABASE, variables: { input: { id: target.id } } });
    let response = await remove();
    const refusal = stepUpRefusal(response.errors);
    if (refusal && !offersEmailedCode(refusal.context)) throw stepUpWithoutEmailedCode(label, refusal);
    if (refusal && !input.code_stdin) {
      const sent = await stepUp(session, SEND_CODE);
      if ('code' in sent && sent.code === 'MFA_METHOD_NOT_ENABLED') {
        throw new CliError<CliCode>({
          code: 'step-up-required',
          message: `Deleting ${label} needs a code the backend emails you, and this account has no email codes on, so nothing was deleted.`,
          hint: 'Turn on email codes in the security settings of your account in the Constructive dashboard, then run db delete again.'
        });
      }
      if ('code' in sent) throw new CliError<CliCode>({ code: 'failed', message: `The backend refused to email a code (${sent.code}), so nothing was deleted.` });
      if (!session.interactive) {
        throw new CliError<CliCode>({
          code: 'step-up-required',
          message: `Deleting ${label} needs the code the backend just emailed you, so nothing was deleted yet.`,
          hint: 'Run the same command again with the code on stdin and --code-stdin, within 30 minutes.',
          exitCode: ExitCode.approvalRequired,
          next: [ctx.followUp(['--code-stdin'], { why: 'Give the code from your email', drop: ['password-stdin'] })]
        });
      }
      check(await stepUp(session, VERIFY_CODE, { input: { code: await code(false) } }), 'code');
      response = await remove();
    }
    if (response.errors.length > 0) throw backendError(response, `Deleting ${label}`, session);
    // A platform operation only: the shared store is not scanned and nothing is cleaned up. A project that used the
    // database keeps its cached endpoints, and resolution reports the phantom with a re-provision step.
    return {
      data: { deleted: { id: target.id, name: target.name } },
      text: `Deleted ${label}.`,
      next: [ctx.next(['db', 'create', { placeholder: 'database_name' }], 'Create a database for this directory'), ctx.next(['db', 'list'], 'See the databases left')]
    };
  }
};

export const dbCommands = [dbList, dbUse, dbStatus, dbDelete];

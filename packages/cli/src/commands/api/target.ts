import { CliError, type CommandContext, ExitCode, failureError, type NextStep } from '@agentic-kit/command';
import { answerText, classifyBackendErrors, deriveSubdomainEndpoint, failureFromErrors, postGraphQL } from '@agentic-kit/db-tools';
import type { PlanAccount, ToolFailure } from '@agentic-kit/harness';
import { stashDirectories } from '@agentic-kit/session';
import type { Dirent, Stats } from 'fs';
import { readdir, readFile, realpath, stat } from 'fs/promises';
import path from 'path';
import { z } from 'zod';

import type { CliCode } from '../../errors';
import { activeAccount, type ActiveBackend, activeBackend, APP_SIGN_IN_HINT, CLI_NAME, controlPlane, planAccount, type Session, signedOutError } from '../../session';
import { boundApp } from '../app';

export const PLANES = ['api', 'auth', 'modules', 'agent', 'compute', 'app'] as const;
export type Plane = (typeof PLANES)[number];

const PLANE_ENDPOINT: Record<Exclude<Plane, 'app'>, keyof ActiveBackend> = {
  api: 'apiEndpoint',
  auth: 'authEndpoint',
  modules: 'modulesEndpoint',
  agent: 'agentEndpoint',
  compute: 'computeEndpoint'
};

export interface TargetInput {
  plane?: Plane;
}

/** The flag that picks where a request goes; every api command takes it. */
export const TARGET_PROPERTIES = {
  plane: z
    .enum(PLANES)
    .optional()
    .describe('Where to send it: a plane of the session backend (default: api), or app, the API of the database bound to this directory, as the user signed in to its app (app login)')
};

declare const planeEndpoint: unique symbol;

/** The endpoint of a plane of the session backend; only `resolveTarget` makes one, so a request can go nowhere else. */
export type PlaneEndpoint = string & { readonly [planeEndpoint]: true };

/** The credential a request carries: the session's, the app sign-in's on the app plane, or none when no one is signed in (`why` says so). */
export type TargetCredential = { kind: 'session' | 'app'; bearer: string; account: PlanAccount } | { kind: 'none'; why: string };

/** Where a request goes: a plane of the session backend, or the API of the bound database there (`database`). */
export interface Target {
  plane: Plane;
  endpoint: PlaneEndpoint;
  credential: TargetCredential;
  database?: { id: string; name: string };
}

function usageError(message: string, hint: string, flag: string): CliError {
  return new CliError<CliCode>({ code: 'invalid-input', message, hint, exitCode: ExitCode.usage, details: { flag } });
}

function credentialOf(session: Session): TargetCredential {
  const account = activeAccount(session);
  if (!account) return { kind: 'none', why: 'No one is signed in, so no credential was sent.' };
  return { kind: 'session', bearer: controlPlane(session).bearer, account: planAccount(session) };
}

/**
 * The plane `--plane` names (default api) of the session backend, with the session credential; or, for app, the API of
 * the database bound to `ctx.cwd`, which the backend serves beside its api plane, with the app sign-in.
 */
export async function resolveTarget(input: TargetInput, session: Session, ctx: CommandContext): Promise<Target> {
  const backend = activeBackend(session);
  if (!backend) throw signedOutError(session);
  const plane = input.plane ?? 'api';
  if (plane !== 'app') return { plane, endpoint: backend[PLANE_ENDPOINT[plane]] as PlaneEndpoint, credential: credentialOf(session) };
  const app = await boundApp(session, ctx);
  const credential: TargetCredential = app.signIn
    ? { kind: 'app', bearer: app.signIn.accessToken, account: { userId: app.signIn.userId, email: app.signIn.email } }
    : { kind: 'none', why: `No one is signed in to the app ${app.database.name}, so no credential was sent ("${CLI_NAME} app login" signs in).` };
  return { plane, endpoint: deriveSubdomainEndpoint(app.backend.apiEndpoint, `api-${app.database.name}`) as PlaneEndpoint, credential, database: app.database };
}

/** The warnings a request's target carries: that it went with no credential. */
export const targetWarnings = (target: Target): string[] => (target.credential.kind === 'none' ? [target.credential.why] : []);

/** The flag of `input` that picks its target, as words, to repeat it in a next command. */
export function targetWords(input: TargetInput): string[] {
  return input.plane ? ['--plane', input.plane] : [];
}

/**
 * Sends one GraphQL request and returns its `data`. A failure, from the
 * transport or from the GraphQL errors, is thrown with the codes the tools use:
 * the public code and class of each error decide, then its HTTP status.
 */
/** The commands that help after a failed request; finding them may take a read of its own. */
export type RequestNext = (failure: ToolFailure) => NextStep[] | Promise<NextStep[]>;

export const FIX_DOCUMENT = `Fix the document there, or run "${CLI_NAME} api search <term>" to find the names.`;

/** A document that is not one the API can run: the caller's input, so exit 2. */
export function documentError(message: string, hint?: string, details?: Record<string, unknown>): CliError {
  return new CliError<CliCode>({ code: 'invalid-input', message, hint, exitCode: ExitCode.usage, details: { flag: '--query', ...details } });
}

export async function send(target: Target, body: Request, action: string, next: RequestNext): Promise<unknown> {
  const response = await postGraphQL<unknown>({
    endpoint: target.endpoint,
    headers: target.credential.kind === 'none' ? {} : { Authorization: `Bearer ${target.credential.bearer}` },
    ...body
  });
  if (response.errors.length === 0) return response.data;
  const details = { httpStatus: response.httpStatus, errors: response.errors, ...(response.data ? { data: response.data } : {}) };
  if (classifyBackendErrors(response.errors) === 'query') {
    // GraphQL names a value it cannot coerce to the type of its variable this way; the document itself is fine.
    if (response.errors.every((error) => error.message?.startsWith('Variable "$'))) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: `${action} failed: ${answerText(response.errors)}.`,
        hint: 'Fix the value of that variable in --variables: it must have the type the document declares for it.',
        exitCode: ExitCode.usage,
        details: { flag: '--variables', ...details }
      });
    }
    throw documentError(`${action} failed: ${answerText(response.errors)}.`, FIX_DOCUMENT, details);
  }
  const failure = signInToApp(failureFromErrors(response.errors, action), target, action);
  throw failureError(failure, details, await next(failure));
}

/** A refusal by the app of a request that carried no app sign-in: the fix is to sign in to the app, not its rules. */
function signInToApp(failure: ToolFailure, target: Target, action: string): ToolFailure {
  if (failure.code !== 'permission-denied' || target.plane !== 'app' || target.credential.kind !== 'none') return failure;
  return { code: 'app-signed-out', message: `${action}: the app refused it, and no one is signed in to the app of this directory.`, hint: APP_SIGN_IN_HINT };
}

async function readAll(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

const realOrResolved = async (file: string): Promise<string> => realpath(file).catch(() => path.resolve(file));

/** The directories of every store this CLI can use: the current one, and the default one under the home directory. */
const storeDirectories = (env: NodeJS.ProcessEnv): string[] => [
  ...new Set([...stashDirectories(env), ...stashDirectories({ ...env, CONSTRUCTIVE_STASH_DIR: undefined })])
];

const identity = (stats: { dev: number; ino: number }): string => `${stats.dev}:${stats.ino}`;

/** The device and inode of every file under `directory`, so a hard link to one is known by what it is, not by its path. */
async function fileIdentities(directory: string, into: Set<string>): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true }).catch((): Dirent[] => []);
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) await fileIdentities(full, into);
    else if (entry.isFile()) into.add(identity(await stat(full)));
  }
}

function storeFileError(flag: string, root: string): CliError {
  return usageError(`${flag} names a file in the session store (${root}), and the session store is never read as input.`, 'Pass a file outside the Constructive stash.', flag);
}

/**
 * Refuses a file of any session store this CLI can use, by its real path (a
 * symbolic link and --cwd resolved) and by device and inode (a hard link): a
 * command that reads must never send a stored credential anywhere.
 */
async function refuseStoreFile(file: string, flag: string, env: NodeJS.ProcessEnv): Promise<void> {
  const real = await realOrResolved(file);
  const roots = await Promise.all(storeDirectories(env).map(realOrResolved));
  for (const root of roots) {
    const relative = path.relative(root, real);
    if (relative === '' || (relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative))) throw storeFileError(flag, root);
  }
  const target = await stat(file).catch((): Stats | undefined => undefined);
  if (!target?.isFile()) return;
  for (const root of roots) {
    const identities = new Set<string>();
    await fileIdentities(root, identities);
    if (identities.has(identity(target))) throw storeFileError(flag, root);
  }
}

/** The text of a flag given as text, `@path` (from the working directory) or `-` (stdin). */
async function readSource(value: string, flag: string, ctx: CommandContext): Promise<string> {
  if (value === '-') return readAll(ctx.stdin);
  if (!value.startsWith('@')) return value;
  const file = path.resolve(ctx.cwd, value.slice(1));
  await refuseStoreFile(file, flag, ctx.env);
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    const reason = (error as NodeJS.ErrnoException).code ?? (error as Error).message;
    throw usageError(`${flag} could not read ${file} (${reason}).`, 'Check the path; a relative path starts at the working directory.', flag);
  }
}

export interface Request {
  query: string;
  variables?: Record<string, unknown>;
  operationName?: string;
  /** The document is the caller's input, and its answer is shown as the server gave it: the data it asked for is not checked. */
  verbatim?: boolean;
}

/** Where a value came from: text on the command line, a file, or stdin. */
export type Source = 'text' | 'file' | 'stdin';

const sourceOf = (value: string): Source => (value === '-' ? 'stdin' : value.startsWith('@') ? 'file' : 'text');

/** A request and where its variables came from, for a plan that must not show what came from a file or stdin. */
export interface ReadRequest {
  body: Request;
  variablesFrom?: Source;
}

/** The document and its variables, each given as text, `@path` or `-`; only one of them can come from stdin. */
export async function readRequest(input: { query: string; variables?: string; operation_name?: string }, ctx: CommandContext): Promise<ReadRequest> {
  const query = await readSource(input.query, '--query', ctx);
  if (!query.trim()) throw usageError('The document is empty.', 'Pass a GraphQL document as text, @file.graphql, or - with the document on stdin.', '--query');
  if (input.variables === undefined) return { body: { query, operationName: input.operation_name } };
  const text = await readSource(input.variables, '--variables', ctx);
  let variables: unknown;
  try {
    variables = JSON.parse(text);
  } catch (error) {
    // The engine's message quotes the input, which may hold a secret, so only the position is kept.
    const position = /position (\d+)/.exec((error as Error).message)?.[1];
    const where = position ? ` (the error is at character ${position})` : '';
    throw usageError(`--variables is not valid JSON${where}.`, 'Pass a JSON object, for example --variables \'{"first":10}\'.', '--variables');
  }
  if (typeof variables !== 'object' || variables === null || Array.isArray(variables)) {
    throw usageError('--variables must be a JSON object.', 'Pass an object whose keys are the variable names, for example {"first":10}.', '--variables');
  }
  return {
    body: { query, variables: variables as Record<string, unknown>, operationName: input.operation_name },
    variablesFrom: sourceOf(input.variables)
  };
}

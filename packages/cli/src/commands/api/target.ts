import { CliError, type CommandContext, ExitCode, failureError, type NextStep } from '@agentic-kit/command';
import { answerText, classifyBackendErrors, failureFromErrors, type HttpGraphQLResponse, postGraphQL } from '@agentic-kit/db-tools';
import { listed, type PlanAccount, type ToolFailure } from '@agentic-kit/harness';
import { appAuthEndpoint, appEndpoint, type AppEndpointPlane, DERIVED_PLANES, type DerivedPlane, derivedPlaneEndpoint, EndpointError, PLANES as STORED_PLANES, stashDirectories } from '@agentic-kit/session';
import type { Dirent, Stats } from 'fs';
import { readdir, readFile, realpath, stat } from 'fs/promises';
import path from 'path';
import { z } from 'zod';

import type { CliCode } from '../../errors';
import { activeAccount, type ActiveBackend, activeBackend, APP_SIGN_IN_HINT, boundDatabaseId, CLI_NAME, controlPlane, planAccount, type Session, signedOutError } from '../../session';
import { sendTyped, type TypedRequest } from '../../typed';
import { type BoundApp, boundApp } from '../app';

/** The planes of the app of the database bound to a directory: app is its data API. */
export const APP_PLANES = ['app', 'app-auth', 'app-admin', 'app-usage', 'app-storage'] as const;
type AppPlane = (typeof APP_PLANES)[number];

/** The planes of the app where the person's app sign-in acts as the owner of the app, so it is never sent for an agent. */
const OWNER_APP_PLANES: readonly AppPlane[] = ['app-auth', 'app-admin', 'app-usage', 'app-storage'];

export const PLANES = [...STORED_PLANES, ...DERIVED_PLANES, ...APP_PLANES] as const;
export type Plane = (typeof PLANES)[number];

const PLANE_ENDPOINT: Record<(typeof STORED_PLANES)[number], keyof ActiveBackend> = {
  api: 'apiEndpoint',
  auth: 'authEndpoint',
  modules: 'modulesEndpoint',
  agent: 'agentEndpoint',
  compute: 'computeEndpoint'
};

/** The first host label of each plane of an app beside its auth plane, before "-<database name>": the data API of shop is api-shop. */
const APP_ENDPOINT: Record<Exclude<AppPlane, 'app-auth'>, AppEndpointPlane> = { app: 'api', 'app-admin': 'admin', 'app-usage': 'usage', 'app-storage': 'storage' };

const isAppPlane = (plane: Plane): plane is AppPlane => (APP_PLANES as readonly string[]).includes(plane);

const isDerivedPlane = (plane: Plane): plane is DerivedPlane => (DERIVED_PLANES as readonly string[]).includes(plane);

export interface TargetInput {
  plane?: Plane;
}

/** The flag that picks where a request goes; every api command takes it. */
export const TARGET_PROPERTIES = {
  plane: z
    .enum(PLANES)
    .optional()
    .describe(
      'Where to send it. A plane of the session backend, with the session credential (default: api): api, auth, modules, agent, compute, ' +
        'admin (organizations, members, invites), usage (plans, billing, limits), storage (buckets, files), objects, config (secrets) or remote (machines). ' +
        'Or a plane of the app of the database bound to this directory, with the app sign-in (app login): app (its data API), app-auth (its users sign up and sign in there), ' +
        'app-admin (its members, invites), app-usage or app-storage; an agent (--as) may use only app, as the person\'s app sign-in acts as the owner on the others. ' +
        'The operator planes cluster and migrate are not available'
    )
};

declare const planeEndpoint: unique symbol;

/** The endpoint of a plane; only `resolveTarget` makes one, so a request can go nowhere else. */
export type PlaneEndpoint = string & { readonly [planeEndpoint]: true };

/** The credential a request carries: the session's, the app sign-in's on a plane of the app, or none when no one is signed in (`why` says so). */
export type TargetCredential = { kind: 'session' | 'app'; bearer: string; account: PlanAccount } | { kind: 'none'; why: string };

/** Where a request goes: a plane of the session backend, or a plane of the bound database there (`database`). */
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

/** A plane of the backend, with the session credential; a derived plane only when the api host lets it be derived, else null. */
function backendTarget(plane: Exclude<Plane, AppPlane>, backend: ActiveBackend, session: Session): Target | null {
  const endpoint = isDerivedPlane(plane) ? derivedPlaneEndpoint(backend, plane) : backend[PLANE_ENDPOINT[plane]];
  return endpoint ? { plane, endpoint: endpoint as string as PlaneEndpoint, credential: credentialOf(session) } : null;
}

/**
 * A plane of the app, with the app sign-in. Its auth plane is the one app login signs in at. Throws `EndpointError`
 * when the plane's endpoint fails the check of a context's endpoint, before any credential is attached.
 */
function appTarget(plane: AppPlane, app: BoundApp, lendAppSignIn: boolean): Target {
  const endpoint = plane === 'app-auth' ? appAuthEndpoint(app.backend, app.database.name) : appEndpoint(app.backend, app.database.name, APP_ENDPOINT[plane]);
  const credential: TargetCredential = !lendAppSignIn
    ? { kind: 'none', why: `An agent (--as) has no app sign-in of its own, so the CLI did not lend the person's app sign-in on the ${plane} plane (run without --as to act as the person).` }
    : app.signIn
      ? { kind: 'app', bearer: app.signIn.accessToken, account: { userId: app.signIn.userId, email: app.signIn.email } }
      : { kind: 'none', why: `No one is signed in to the app ${app.database.name}, so no credential was sent ("${CLI_NAME} app login" signs in).` };
  return { plane, endpoint: endpoint as string as PlaneEndpoint, credential, database: app.database };
}

const notLentText =
  `an agent has no sign-in of its own to the app, and the CLI does not lend it the person's app sign-in on the ${listed([...OWNER_APP_PLANES])} planes, ` +
  'where it would act as the owner of the app';

const noAppHostHint =
  'The planes of an app are hosts beside the backend\'s own (api-<database>.example.com beside api.example.com), so a backend on bare localhost or an IP address has none. ' +
  'Use a context whose api host starts with "api."; the planes of the backend stay available.';

const notDerivedText = (planes: string[], backend: ActiveBackend): string =>
  `The CLI finds the ${listed(planes)} ${planes.length === 1 ? 'plane' : 'planes'} only from an api endpoint whose host starts with "api." ` +
  `(api.example.com gives ${planes[0]}.example.com), and the api endpoint of this backend is ${backend.apiEndpoint}.`;

/**
 * The plane `--plane` names (default api) of the session backend, with the session credential; or a plane of the app
 * of the database bound to `ctx.cwd`, which the backend serves beside its own planes, with the app sign-in.
 */
export async function resolveTarget(input: TargetInput, session: Session, ctx: CommandContext): Promise<Target> {
  const backend = activeBackend(session);
  if (!backend) throw signedOutError(session);
  const plane = input.plane ?? 'api';
  if (session.agent && OWNER_APP_PLANES.includes(plane as AppPlane)) {
    throw new CliError<CliCode>({
      code: 'invalid-input',
      message: `The agent ${session.agent} may not use --plane ${plane}: ${notLentText}.`,
      hint: 'Run it as the person, without --as.',
      exitCode: ExitCode.usage,
      details: { flag: '--as' },
      // An approval given for the agent is not one for the person, so the step shows the plan before anything applies.
      next: [ctx.followUp([], { why: 'Run it as the person, with the app sign-in', drop: ['--as', ...(ctx.yes ? ['yes'] : []), ...(ctx.approve ? ['approve'] : [])] })]
    });
  }
  if (isAppPlane(plane)) {
    const app = await boundApp(session, ctx);
    try {
      return appTarget(plane, app, !session.agent);
    } catch (error) {
      if (!(error instanceof EndpointError)) throw error;
      throw usageError(`The ${plane} plane cannot be used on this backend: ${error.message}`, noAppHostHint, '--plane');
    }
  }
  const target = backendTarget(plane, backend, session);
  if (!target) throw usageError(notDerivedText([plane], backend), 'Use a context whose api endpoint starts with "api.". The planes api, auth, modules, agent and compute of this backend stay available.', '--plane');
  return target;
}

/**
 * Every plane this run can reach, with its credential: the planes of the session backend, and the planes of the app
 * when this directory is bound to a database. `warnings` names the planes left out and why.
 */
export async function reachableTargets(session: Session, ctx: CommandContext): Promise<{ targets: Target[]; warnings: string[] }> {
  const backend = activeBackend(session);
  if (!backend) throw signedOutError(session);
  const targets: Target[] = [];
  const warnings: string[] = [];
  const notDerived: string[] = [];
  for (const plane of [...STORED_PLANES, ...DERIVED_PLANES]) {
    const target = backendTarget(plane, backend, session);
    if (target) targets.push(target);
    else notDerived.push(plane);
  }
  if (notDerived.length) warnings.push(notDerivedText(notDerived, backend));
  if ((await boundDatabaseId(ctx.cwd, session)).status === 'valid') {
    const app = await boundApp(session, ctx);
    const planes = session.agent ? APP_PLANES.filter((plane) => !OWNER_APP_PLANES.includes(plane)) : APP_PLANES;
    const unusable: Array<{ plane: AppPlane; error: EndpointError }> = [];
    for (const plane of planes) {
      try {
        targets.push(appTarget(plane, app, !session.agent));
      } catch (error) {
        if (!(error instanceof EndpointError)) throw error;
        unusable.push({ plane, error });
      }
    }
    if (unusable.length) warnings.push(`The ${listed(unusable.map(({ plane }) => plane))} planes were left out: ${unusable[0].error.message} ${noAppHostHint}`);
    if (session.agent) warnings.push(`The ${listed([...OWNER_APP_PLANES])} planes were left out: ${notLentText}.`);
  }
  return { targets, warnings };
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

/** How GraphQL names a value of --variables it cannot give its variable. */
const VARIABLE_VALUE = /^Variable "\$\w+" (?:got invalid value|of required type "[^"]+" was not provided|of non-null type "[^"]+" must not be null)/;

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
  return answerOf(response, target, action, next);
}

/** A request of the generated SDK to a plane, with the plane's credential: its typed answer, or the error of the command. */
export async function sendSdk<T>(target: Target, request: TypedRequest<T>, action: string, next: RequestNext): Promise<T> {
  const bearer = target.credential.kind === 'none' ? undefined : target.credential.bearer;
  return (await answerOf(await sendTyped({ endpoint: target.endpoint, bearer }, request), target, action, next)) as T;
}

async function answerOf(response: HttpGraphQLResponse<unknown>, target: Target, action: string, next: RequestNext): Promise<unknown> {
  if (response.errors.length === 0) return response.data;
  const details = { httpStatus: response.httpStatus, errors: response.errors, ...(response.data ? { data: response.data } : {}) };
  // A backend may send these as query errors or with the code BAD_USER_INPUT; either way the document is fine.
  if (response.errors.every((error) => VARIABLE_VALUE.test(error.message ?? ''))) {
    throw new CliError<CliCode>({
      code: 'invalid-input',
      message: `${action} failed: ${answerText(response.errors)}.`,
      hint: 'Check --variables: it must give each variable a value of the type the document declares for it, and give every required one.',
      exitCode: ExitCode.usage,
      details: { flag: '--variables', ...details }
    });
  }
  if (classifyBackendErrors(response.errors) === 'query') throw documentError(`${action} failed: ${answerText(response.errors)}.`, FIX_DOCUMENT, details);
  const failure = signInToApp(failureFromErrors(response.errors, action), target, action);
  throw failureError(failure, details, await next(failure));
}

/** A refusal by the app of a request that carried no app sign-in: the fix is to sign in to the app, not its rules. */
function signInToApp(failure: ToolFailure, target: Target, action: string): ToolFailure {
  if (failure.code !== 'permission-denied' || !isAppPlane(target.plane) || target.credential.kind !== 'none') return failure;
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

import { type ChangeCommand, CliError, type CommandContext, ExitCode, type ImmediateCommand, type InputSchema, type NextStep, type Planned, type ReadCommand } from '@agentic-kit/command';
import { appstashEndpointStore, type EndpointsCache, endpointsCacheFromApp, InvalidAppContextError, readProjectFile } from '@agentic-kit/db-tools';
import { alignColumns } from '@agentic-kit/harness';
import {
  addBackend,
  type BackendContext,
  backendFromEndpoints,
  checkBackendName,
  checkStoredBackendName,
  type ConfigStore,
  ContextInUseError,
  ContextNameError,
  currentContextName,
  EndpointError,
  type KeyRevocation,
  listAgents,
  listBackends,
  type Plane,
  readBackend,
  removeBackend,
  resolveSession,
  selectBackend,
  signOut,
  stashDirectories
} from '@agentic-kit/session';
import * as fs from 'fs';
import path from 'path';
import { z } from 'zod';

import type { CliCode } from '../errors';
import { checkWrites } from '../project-files';
import { CLI_NAME, KEY_TEXT, knownContext, type NextBuilder, openCliStore, passwordWords, personOnly, planeList, repairStep, revocationWarning } from '../session';
import { readBoundDatabase } from './bound-database';

/**
 * A stored context as the commands show it, in the state its endpoints put it in: complete, lacking planes
 * (`missing`), holding an endpoint that cannot be used (`plane`, `problem`), or stored under a name no command acts
 * on (`reason`). `repair` is the step that makes an incomplete or invalid one usable; an invalid name has none.
 */
export type ContextRow =
  | { name: string; current: boolean; status: 'complete'; apiEndpoint: string }
  | { name: string; current: boolean; status: 'incomplete'; apiEndpoint?: string; missing: Plane[]; repair: NextStep }
  | { name: string; current: boolean; status: 'invalid'; plane: Plane; problem: string; repair: NextStep }
  | { name: string; current: boolean; status: 'invalid-name'; reason: string };

/** What keeps the context from being used, in a few words for the table and in a sentence for a warning; null when nothing does. */
function rowProblem(row: ContextRow): { short: string; sentence: string } | null {
  switch (row.status) {
  case 'complete':
    return null;
  case 'incomplete':
    return { short: `missing: ${row.missing.join(', ')}`, sentence: `lacks the ${planeList(row.missing)}` };
  case 'invalid':
    return { short: `invalid: ${row.plane}`, sentence: `cannot be used: ${row.problem}` };
  case 'invalid-name':
    return { short: 'invalid name', sentence: `is stored under a name no command acts on: ${row.reason}` };
  default: {
    const unknown: never = row;
    throw new Error(`Unknown context row ${JSON.stringify(unknown)}.`);
  }
  }
}

/** The contexts as a table: `*` marks the active one, and one that cannot be used says why. */
function contextsText(rows: ContextRow[]): string {
  if (!rows.length) return 'No contexts yet.';
  return alignColumns([
    ['', 'NAME', 'API ENDPOINT', ''],
    ...rows.map((row) => [row.current ? '*' : '', row.name, 'apiEndpoint' in row ? row.apiEndpoint ?? '' : '', rowProblem(row)?.short ?? ''])
  ]).join('\n');
}

function toRow(store: ConfigStore, context: BackendContext, next: NextBuilder): ContextRow {
  const { name, current } = context;
  switch (context.status) {
  case 'complete':
    return { name, current, status: 'complete', apiEndpoint: context.backend.apiEndpoint };
  case 'incomplete':
    return { name, current, status: 'incomplete', ...(context.apiEndpoint ? { apiEndpoint: context.apiEndpoint } : {}), missing: context.missing, repair: repairStep(store, name, next) };
  case 'invalid':
    return { name, current, status: 'invalid', plane: context.plane, problem: context.problem, repair: repairStep(store, name, next, context.plane) };
  case 'invalid-name':
    return { name, current, status: 'invalid-name', reason: context.reason };
  default: {
    const unknown: never = context;
    throw new Error(`Unknown context ${JSON.stringify(unknown)}.`);
  }
  }
}

export function contextRow(store: ConfigStore, name: string, next: NextBuilder): ContextRow {
  return toRow(store, readBackend(store, name), next);
}

const builder = (ctx: CommandContext): NextBuilder => (words, why) => ctx.next(words, why);

/** A context name given as input, checked: it is the stem of a file in the store. */
function checkedName(name: string, flag: string): string {
  try {
    return checkBackendName(name);
  } catch (error) {
    if (!(error instanceof ContextNameError)) throw error;
    throw new CliError<CliCode>({ code: 'invalid-input', message: error.message, exitCode: ExitCode.usage, details: { flag } });
  }
}

function unknownContext(store: ConfigStore, name: string, ctx: CommandContext): CliError {
  const known = listBackends(store).map((context) => context.name);
  return new CliError<CliCode>({
    code: 'not-found',
    message: `There is no backend context named "${name}". Known contexts: ${known.join(', ') || '(none)'}.`,
    next: [ctx.next(['context', 'list'], 'List the contexts')]
  });
}

/** What to do with a context once it is chosen: repair it, sign in, or check the project. */
function nextFor(store: ConfigStore, row: ContextRow, ctx: CommandContext): NextStep[] {
  if (row.status === 'incomplete' || row.status === 'invalid') return [row.repair];
  if (!store.getCredentials(row.name)) return [ctx.next(['login', '--email', { placeholder: 'email' }, ...passwordWords(ctx.interactive)], 'Sign in')];
  return [ctx.next(['status'], 'Check the account and the project')];
}

const NAME_INPUT = z.object({ name: z.string().describe('Name of the context, as context list shows it') });

const contextList: ReadCommand<InputSchema, ContextRow[]> = {
  name: 'context list',
  summary: 'List the backend contexts',
  description:
    'Every backend this machine knows, from the shared Constructive stash, with its status. An incomplete context names the planes it lacks (missing); an invalid one names the endpoint that cannot be used (plane, problem); repair is the command that fixes either. ' +
    'A context stored under a name that is not a valid one (another program wrote it) is invalid-name with the reason; no command acts on it, and the warning names its file to remove by hand.',
  effect: 'read',
  run(_input, ctx) {
    personOnly(ctx, 'context list');
    const store = openCliStore(ctx.env);
    const rows = listBackends(store).map((context) => toRow(store, context, builder(ctx)));
    const contexts = path.join(stashDirectories(ctx.env).find((directory) => path.basename(directory) === 'config'), 'contexts');
    const warnings = rows.flatMap((row) => {
      const problem = rowProblem(row);
      if (!problem) return [];
      const fix = row.status === 'invalid-name' ? `To drop it, remove its file from ${contexts} by hand.` : `Run: ${'repair' in row ? row.repair.command : ''}`;
      return [`The context "${row.name}" ${problem.sentence} ${fix}`];
    });
    return { data: rows, text: contextsText(rows), warnings: warnings.length ? warnings : undefined };
  }
};

const PLANE_INPUT = (plane: Plane) =>
  z.string().optional().describe(`The ${plane} GraphQL endpoint. Default: derived from an api endpoint whose host starts with "api." (api.example.com gives ${plane}.example.com)`);

const ContextAddInput = z.object({
  api_endpoint: z.string().describe('The api GraphQL endpoint, for example https://api.example.com/graphql'),
  name: z.string().optional().describe('Name of the context. Default: the api host without its leading "api."'),
  auth_endpoint: PLANE_INPUT('auth'),
  modules_endpoint: PLANE_INPUT('modules'),
  agent_endpoint: PLANE_INPUT('agent'),
  compute_endpoint: PLANE_INPUT('compute')
});

/** The steps that delete each agent of a context, as the person: deleting one needs the sign-in, so they come first. */
const agentDeleteSteps = (context: string, agents: string[], ctx: CommandContext) =>
  agents.map((agent) => ctx.next(['agent', 'delete', agent, '--context', context], `Delete the agent "${agent}": its principal goes, and with it its key`, { drop: ['--context'] }));

/**
 * New endpoints for a context that holds what they would drop, so nothing is stored: its agents, which work only with
 * its endpoints, are deleted first, while the person is signed in; then a session other endpoints issued is signed
 * out of. `then` says what the same command does once that is done.
 */
export function contextInUse(error: ContextInUseError, ctx: CommandContext, then: string): CliError {
  if (error.agents.length) {
    return new CliError<CliCode>({
      code: 'context-in-use',
      message: error.message,
      hint: 'Delete each agent first, while you are signed in, which ends its key; then run the same command again. Or pass another --name.',
      next: [...agentDeleteSteps(error.context, error.agents, ctx), ctx.followUp([], { why: then })],
      details: { context: error.context, agents: error.agents }
    });
  }
  return new CliError<CliCode>({
    code: 'context-in-use',
    message: error.message,
    cause: `The session stored under "${error.context}" was issued for other endpoints than these, or does not record which.`,
    hint: `Sign out of "${error.context}" first, which revokes its key, then run the same command again; or pass another --name.`,
    next: [
      ctx.next(['logout', '--context', error.context], `Sign out of "${error.context}": its key is revoked, and its session goes`),
      ctx.followUp([], { why: then })
    ],
    details: { context: error.context }
  });
}

const contextAdd: ImmediateCommand<typeof ContextAddInput, ContextRow> = {
  name: 'context add',
  summary: 'Add a backend context',
  description:
    'Stores the backend under the name of its domain (api.example.com is "example.com"), or under --name. ' +
    'The auth, modules, agent and compute endpoints are derived from an api endpoint whose host starts with "api."; for any other host, give each with its flag. ' +
    'A context of the same name is replaced and keeps its session; a context that holds a session other endpoints issued is left as it is, until you sign out of it. It does not make the context active.',
  effect: 'write',
  immediate: true,
  input: ContextAddInput,
  positionals: ['api_endpoint'],
  examples: [
    { command: `${CLI_NAME} context add https://api.example.com/graphql` },
    {
      command:
        `${CLI_NAME} context add https://example.com/api/graphql --name dev --auth-endpoint https://example.com/auth/graphql ` +
        '--modules-endpoint https://example.com/modules/graphql --agent-endpoint https://example.com/agent/graphql --compute-endpoint https://example.com/compute/graphql',
      description: 'A backend whose host cannot derive the other planes'
    }
  ],
  run(input, ctx) {
    personOnly(ctx, 'context add');
    let backend;
    try {
      backend = backendFromEndpoints({
        api: input.api_endpoint,
        auth: input.auth_endpoint,
        modules: input.modules_endpoint,
        agent: input.agent_endpoint,
        compute: input.compute_endpoint
      });
    } catch (error) {
      if (!(error instanceof EndpointError)) throw error;
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: error.message,
        hint: error.reason === 'not-derivable' ? 'Pass --auth-endpoint, --modules-endpoint, --agent-endpoint and --compute-endpoint.' : undefined,
        exitCode: ExitCode.usage,
        details: { flag: `--${error.plane}-endpoint` }
      });
    }
    const store = openCliStore(ctx.env);
    let added;
    try {
      added = addBackend(store, backend, input.name === undefined ? undefined : checkedName(input.name, '--name'));
    } catch (error) {
      if (error instanceof ContextInUseError) throw contextInUse(error, ctx, 'Then store the endpoints again');
      if (!(error instanceof ContextNameError)) throw error;
      throw new CliError<CliCode>({ code: 'invalid-input', message: error.message, hint: 'Pass a name for the context with --name.', exitCode: ExitCode.usage, details: { flag: '--name' } });
    }
    const row = contextRow(store, added.name, builder(ctx));
    const next = row.current ? nextFor(store, row, ctx) : [ctx.next(['context', 'use', row.name], 'Make it the active context')];
    return { data: row, text: `Added context ${row.name} (${backend.apiEndpoint}).`, next };
  }
};

const contextUse: ImmediateCommand<typeof NAME_INPUT, ContextRow> = {
  name: 'context use',
  summary: 'Switch the active context',
  effect: 'write',
  immediate: true,
  input: NAME_INPUT,
  positionals: ['name'],
  examples: [{ command: `${CLI_NAME} context use example.com` }],
  run(input, ctx) {
    personOnly(ctx, 'context use');
    const name = checkedName(input.name, '--name');
    const store = openCliStore(ctx.env);
    if (!store.loadContext(name)) throw unknownContext(store, name, ctx);
    selectBackend(store, name);
    const row = contextRow(store, name, builder(ctx));
    return {
      data: row,
      text: rowProblem(row) ? `${name} is now the active context, but it ${rowProblem(row).sentence}.` : `${name} is now the active context.`,
      next: nextFor(store, row, ctx)
    };
  }
};

interface ContextRemoveData {
  name: string;
  removed: true;
  /** True when a session was stored under it: it was signed out first. */
  signedOut: boolean;
  /** What happened to the API key of that session; null when none was stored. */
  key: KeyRevocation | null;
}

/**
 * A context remove while agents are filed under the context: their keys would stay valid with no entry left to remove
 * them by, so nothing is removed; delete each agent first, which ends its key.
 */
function agentsInContext(context: string, agents: string[], ctx: CommandContext): CliError {
  return new CliError<CliCode>({
    code: 'context-in-use',
    message: `The context "${context}" holds ${agents.length === 1 ? 'an agent' : `${agents.length} agents`} of the person (${agents.join(', ')}), whose keys stay valid after the context is gone, so nothing was removed.`,
    hint: 'Delete each agent first, which ends its key, then run the same command again.',
    next: [...agentDeleteSteps(context, agents, ctx), ctx.followUp([], { why: 'Then remove the context' })],
    details: { context, agents }
  });
}

const contextRemove: ImmediateCommand<typeof NAME_INPUT, ContextRemoveData> = {
  name: 'context remove',
  summary: 'Sign out of a context and remove it',
  description:
    'Signs out of the session stored under the context first, as logout does (its API key is revoked at the backend that issued it), then deletes the context and the session. ' +
    'While agents of the person are filed under the context, it removes nothing (context-in-use), and the steps delete each agent first.',
  effect: 'write',
  immediate: true,
  input: NAME_INPUT,
  positionals: ['name'],
  examples: [{ command: `${CLI_NAME} context remove example.com` }],
  async run(input, ctx) {
    personOnly(ctx, 'context remove');
    const store = openCliStore(ctx.env);
    let name: string;
    try {
      // A legacy `app_` backend record keeps its name here, so removing it signs it out and revokes its key first.
      name = checkStoredBackendName(store, input.name);
    } catch (error) {
      if (!(error instanceof ContextNameError)) throw error;
      throw new CliError<CliCode>({ code: 'invalid-input', message: error.message, exitCode: ExitCode.usage, details: { flag: '--name' } });
    }
    if (!store.loadContext(name)) throw unknownContext(store, name, ctx);
    const agents = listAgents({ store, context: name }).map((agent) => agent.name);
    if (agents.length) throw agentsInContext(name, agents, ctx);
    // The stored session of this context, whatever the environment says: it is the one being removed.
    const signedOut = await signOut({ store, session: resolveSession({ context: name, env: {}, store }) });
    removeBackend(store, name);
    const key = signedOut.kind === 'cleared' ? signedOut.key : null;
    const warning = key ? revocationWarning(key, `the session of "${name}"`) : undefined;
    return {
      data: { name, removed: true, signedOut: key !== null, key },
      text: key ? `Signed out of "${name}" (${KEY_TEXT[key.kind]}), and removed the context.` : `Removed the context "${name}".`,
      warnings: warning ? [warning] : undefined
    };
  }
};


const ContextExportInput = z.object({
  network: z.string().optional().describe('Network context to read the app entry from (default: --context, else the backend this directory is bound to, else the chosen context)')
});

const ContextExportFileInput = z.object({
  out: z.string().describe('File to write the endpoints context to'),
  network: z.string().optional().describe('Network context to read the app entry from (default: --context, else the backend this directory is bound to, else the chosen context)')
});

type ContextExportData = { network: string; database: string; out?: string; context: EndpointsCache };

export function endpointStoreFor(store: ConfigStore, env: NodeJS.ProcessEnv) {
  const config = stashDirectories(env).find((directory) => path.basename(directory) === 'config');
  return appstashEndpointStore(store, {
    contextPath: (name) => path.join(config, 'contexts', `${name}.json`)
  });
}

const sameEndpoint = (a: string, b: string) => a.replace(/\/+$/, '') === b.replace(/\/+$/, '');

/** The network context of the directory's bound backend, else the chosen one. */
function networkOf(store: ConfigStore, backend: string | undefined): string | undefined {
  if (backend) {
    const match = store.listContexts().find((context) => context.endpoint && sameEndpoint(context.endpoint, backend));
    if (match) return match.name;
  }
  return currentContextName(store);
}

const within = (root: string, target: string): boolean => {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

interface ExportResolution {
  network: string;
  database: { id: string; name: string };
  appName: string;
  context: EndpointsCache;
  json: string;
}

/**
 * The app entry of the bound database in the chosen network context, as the endpoints context a build reads. The
 * network is --network, else --context, else the context of the bound backend, else the active one. The entry is
 * selected by the bound database's id only: a name match on another database must never be exported for it.
 */
async function resolveExport(network: string | undefined, ctx: CommandContext): Promise<ExportResolution> {
  const store = openCliStore(ctx.env);
  const endpointStore = endpointStoreFor(store, ctx.env);
  const project = await readProjectFile(ctx.cwd);
  const backend = project.kind === 'ok' ? project.value?.backend : undefined;
  const chosen = network ?? knownContext(ctx, store) ?? networkOf(store, backend);
  if (!chosen) {
    throw new CliError<CliCode>({
      code: 'not-found',
      message: 'No backend context is chosen, so there is no network to export the app from.',
      hint: `Choose one with "${CLI_NAME} context use <name>", or add it with "${CLI_NAME} context add", or pass --network.`,
      next: [ctx.next(['context', 'list'], 'List the contexts')]
    });
  }
  if (!store.loadContext(chosen)) {
    throw new CliError<CliCode>({
      code: 'not-found',
      message: `No network context named ${chosen} is stored.`,
      hint: `List the contexts with "${CLI_NAME} context list".`,
      next: [ctx.next(['context', 'list'], 'List the contexts')]
    });
  }
  const database = await readBoundDatabase(ctx);
  let stored: ReturnType<typeof endpointStore.getApp>;
  try {
    stored = endpointStore.getApp(chosen, { id: database.id });
  } catch (error) {
    if (error instanceof InvalidAppContextError) throw new CliError<CliCode>({ code: 'failed', message: error.message });
    throw new CliError<CliCode>({ code: 'failed', message: `Could not read the ${chosen} network context: ${(error as Error).message}` });
  }
  if (!stored) {
    throw new CliError<CliCode>({
      code: 'not-bound',
      message: `No app is stored for ${database.name} in the ${chosen} network context.`,
      hint: `Bind the directory again with "${CLI_NAME} db use ${database.name}".`
    });
  }

  let context: EndpointsCache;
  try {
    context = endpointsCacheFromApp(stored.app, chosen);
  } catch (error) {
    throw new CliError<CliCode>({ code: 'failed', message: (error as Error).message });
  }
  return { network: chosen, database, appName: stored.app.name, context, json: `${JSON.stringify(context, null, 2)}\n` };
}

/**
 * Export the bound database's app entry from a network context as the endpoints context the app's build reads. No
 * session or backend request is needed. The read prints the context on stdout; writing it to a file is the change
 * `context export-file` makes.
 */
const contextExport: ReadCommand<typeof ContextExportInput, ContextExportData> = {
  name: 'context export',
  summary: 'Print the endpoints context of this directory',
  description:
    'Prints the app entry of the bound database from a network context of the shared Constructive stash as the endpoints context a build reads (name, endpoint, targets). ' +
    'It reads no session and asks nothing of the backend. --network picks the context; without it, --context or the context of the bound backend is used. To write the context to a file, run context export-file.',
  effect: 'read',
  input: ContextExportInput,
  examples: [{ command: `${CLI_NAME} context export` }],
  async run(input, ctx) {
    personOnly(ctx, 'context export');
    const resolved = await resolveExport(input.network, ctx);
    return { data: { network: resolved.network, database: resolved.database.name, context: resolved.context }, text: resolved.json.trimEnd() };
  }
};

/**
 * Write the endpoints context of `context export` to a file the build reads. A read prints and a write changes, so
 * this is the planned change of the pair: a run without a terminal needs --yes.
 */
const contextExportFile: ChangeCommand<typeof ContextExportFileInput, ContextExportData, Planned & { resolved: ExportResolution }> = {
  name: 'context export-file',
  summary: 'Write the endpoints context of this directory to a file',
  description:
    'Writes the app entry of the bound database from a network context of the shared Constructive stash as the endpoints context a build reads (name, endpoint, targets). ' +
    'It reads no session and asks nothing of the backend. --network picks the context; without it, --context or the context of the bound backend is used.',
  effect: 'write',
  input: ContextExportFileInput,
  positionals: ['out'],
  examples: [{ command: `${CLI_NAME} context export-file packages/app/node_modules/.cache/constructive/endpoints.json --yes` }],
  async plan(input, ctx) {
    personOnly(ctx, 'context export-file');
    const resolved = await resolveExport(input.network, ctx);
    const out = path.resolve(ctx.cwd, input.out);
    return {
      plan: {
        title: `Write the endpoints context of ${resolved.database.name} to ${input.out}`,
        message: [`file:     ${input.out}`, `network:  ${resolved.network}`, `database: ${resolved.database.name} (${resolved.database.id})`].join('\n'),
        target: { kind: 'workspace', cwd: ctx.cwd }
      },
      resolved
    };
  },
  async apply(input, { resolved }, ctx) {
    const out = path.resolve(ctx.cwd, input.out);
    if (within(ctx.cwd, out)) checkWrites(ctx.cwd, [out]);
    // The build reads this file, so a concurrent build must see the whole file or none: write and rename.
    const temporary = `${out}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(temporary, resolved.json);
      fs.renameSync(temporary, out);
    } catch (error) {
      fs.rmSync(temporary, { force: true });
      throw new CliError<CliCode>({ code: 'failed', message: `Could not write ${input.out}: ${(error as Error).message}` });
    }
    const shown = path.relative(ctx.cwd, out) || out;
    return {
      data: { network: resolved.network, database: resolved.database.name, out: shown, context: resolved.context },
      text: `Wrote ${shown} from the app ${resolved.appName} in the ${resolved.network} network context.`
    };
  }
};

export const contextCommands = [contextList, contextExport, contextExportFile, contextAdd, contextUse, contextRemove];

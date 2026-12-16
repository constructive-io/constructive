import { type ChangeCommand, CliError, type CommandContext, ExitCode, type ImmediateCommand, type InputSchema, type NextStep, type Planned, type ReadCommand } from '@agentic-kit/command';
import { type EndpointsCache, endpointsCacheFromApi, type ProjectApi } from '@agentic-kit/db-tools';
import {
  addBackend,
  type BackendContext,
  backendFromEndpoints,
  type ConfigStore,
  ContextInUseError,
  currentContextName,
  EndpointError,
  type EndpointProblem,
  type KeyRevocation,
  listAgents,
  listBackends,
  listEnvironmentProfiles,
  OVERRIDE_ENV_VARS,
  type Plane,
  readBackend,
  removeBackend,
  resolveEnvironmentTarget,
  resolveSession,
  selectBackend,
  signOut,
  storeDirs
} from '@agentic-kit/session';
import * as fs from 'fs';
import path from 'path';
import { z } from 'zod';

import type { CliCode } from '../errors';
import { checkWriteTarget } from '../project-files';
import { AS_PERSON, changeExamples, CLI_NAME, contextNameInput, KEY_TEXT, knownContext, type NextBuilder, openCliStore, passwordWords, personOnly, planeList, repairStep, revocationWarning } from '../session';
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
function contextsText(rows: ContextRow[], ctx: CommandContext): string {
  if (!rows.length) return 'No contexts yet.';
  return ctx.table(
    ['', 'NAME', 'API ENDPOINT', ''],
    rows.map((row) => [row.current ? '*' : '', row.name, 'apiEndpoint' in row ? row.apiEndpoint ?? '' : '', rowProblem(row)?.short ?? ''])
  );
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

function redactTargetForMessage(raw: string): string {
  return raw.includes('@') ? raw.replace(/^([^/\s]*:\/\/)?[^/\s]*@/, '$1') : raw;
}

function unknownContext(store: ConfigStore, name: string, ctx: CommandContext): CliError {
  const safeName = redactTargetForMessage(name);
  const known = listBackends(store).map((context) => context.name);
  const profiles = listEnvironmentProfiles(store, ctx.env)
    .map((profile) => profile.name)
    .filter((profileName) => !known.includes(profileName));
  const available = profiles.length ? ` Available profiles: ${profiles.join(', ')}.` : '';
  return new CliError<CliCode>({
    code: 'not-found',
    message: `There is no backend context named "${safeName}". Known contexts: ${known.join(', ') || '(none)'}.`,
    hint: `Pass a stored context name, a domain (for example example.com), or an API/app URL.${available}`,
    next: [ctx.next(['env'], 'List stored contexts and available environments', { drop: ['--context'] })]
  });
}

/** What to do with a context once it is chosen: repair it, sign in, or check the project. */
function nextFor(store: ConfigStore, row: ContextRow, ctx: CommandContext): NextStep[] {
  if (row.status === 'incomplete' || row.status === 'invalid') return [row.repair];
  const dropContext = { drop: ['--context'] };
  if (!contextSignedIn(store, row)) {
    return [
      ctx.next(['login', '--email', { placeholder: 'email' }, ...passwordWords(ctx.interactive)], 'Sign in with email and password', dropContext),
      ctx.next(['login', '--browser'], 'Or sign in through your browser (for example with Google)', { ...AS_PERSON, ...dropContext })
    ];
  }
  return [ctx.next(['status'], 'Check the account and the project', dropContext)];
}

const NAME_INPUT = z.object({ name: contextNameInput().describe('Name of the context, as context list shows it') });
const TARGET_USE_INPUT = z.object({
  name: z
    .string()
    .regex(/\S/, 'must not be blank')
    .describe('Stored context name, localnet, environments.json profile, bare domain (example.com), or API/app URL')
});

const contextList: ReadCommand<InputSchema, ContextRow[]> = {
  name: 'context list',
  summary: 'List the backend contexts',
  description:
    'Every backend this machine knows, from the shared Constructive stash, with its status. An incomplete context names the planes it lacks (missing); an invalid one names the endpoint that cannot be used (plane, problem); repair is the command that fixes either. ' +
    'A context stored under a name that is not a valid one (another program wrote it) is invalid-name with the reason; no command acts on it, and the warning names its file to remove by hand.',
  effect: 'read',
  run(_input, ctx) {
    personOnly(ctx, 'context list');
    const store = openCliStore(ctx);
    const rows = listBackends(store).map((context) => toRow(store, context, builder(ctx)));
    const contexts = path.join(storeDirs(store).config, 'contexts');
    const warnings = rows.flatMap((row) => {
      const problem = rowProblem(row);
      if (!problem) return [];
      const fix = row.status === 'invalid-name' ? `To drop it, remove its file from ${contexts} by hand.` : `Run: ${'repair' in row ? row.repair.command : ''}`;
      return [`The context "${row.name}" ${problem.sentence} ${fix}`];
    });
    return { data: rows, text: contextsText(rows, ctx), warnings: warnings.length ? warnings : undefined };
  }
};

// What a pattern can state of an endpoint: an http or https URL with a host. The check of the session package decides the rest.
export const ENDPOINT = { format: 'uri', pattern: '^\\s*[Hh][Tt][Tt][Pp][Ss]?://[^\\s/?#]' };

const PLANE_INPUT = (plane: Plane) =>
  z.string().optional().meta({ ...ENDPOINT, description: `The ${plane} GraphQL endpoint. Default: derived from an api endpoint whose host starts with "api." (api.example.com gives ${plane}.example.com)` });

/** Why an endpoint cannot be one, in words that do not repeat it. */
const ENDPOINT_WORDS: Record<EndpointProblem, string> = {
  'not-a-url': 'must be an absolute URL, such as https://api.example.com/graphql',
  scheme: 'must be an http or https URL',
  insecure: 'must use https; plain http is accepted only for this machine (localhost)',
  userinfo: 'must not hold a user name or password; sign in with email and password instead',
  'not-derivable': 'give every plane endpoint (--auth-endpoint, --modules-endpoint, --agent-endpoint and --compute-endpoint): they are derived only from an api endpoint whose host starts with "api."'
};

/** Refuses the input, on the flag of the plane, when `check`, an endpoint check of the session package, throws. */
export function refuseEndpoints(ctx: z.RefinementCtx, check: () => unknown): void {
  try {
    check();
  } catch (error) {
    if (!(error instanceof EndpointError)) throw error;
    ctx.addIssue({ code: 'custom', message: ENDPOINT_WORDS[error.reason], path: [`${error.plane}_endpoint`] });
  }
}

const OTHER_PLANES = ['auth_endpoint', 'modules_endpoint', 'agent_endpoint', 'compute_endpoint'] as const;

const ContextAddInput = z
  .object({
    api_endpoint: z.string().meta({ ...ENDPOINT, description: 'The api GraphQL endpoint, for example https://api.example.com/graphql. https, or http for localhost' }),
    name: contextNameInput().optional().describe('Name of the context. Default: the api host without its leading "api."'),
    use: z.boolean().optional().describe('Also make this context active right away'),
    auth_endpoint: PLANE_INPUT('auth'),
    modules_endpoint: PLANE_INPUT('modules'),
    agent_endpoint: PLANE_INPUT('agent'),
    compute_endpoint: PLANE_INPUT('compute')
  })
  .superRefine((input, ctx) => refuseEndpoints(ctx, () => backendOf(input)))
  .meta({ anyOf: [{ properties: { api_endpoint: { pattern: '^\\s*[Hh][Tt][Tt][Pp][Ss]?://[Aa][Pp][Ii]\\.' } } }, { required: [...OTHER_PLANES] }] });

type ContextAddValues = { api_endpoint: string } & Partial<Record<(typeof OTHER_PLANES)[number], string>>;

const backendOf = (input: ContextAddValues) =>
  backendFromEndpoints({ api: input.api_endpoint, auth: input.auth_endpoint, modules: input.modules_endpoint, agent: input.agent_endpoint, compute: input.compute_endpoint });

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
    'A context of the same name is replaced and keeps its session; a context that holds a session other endpoints issued is left as it is, until you sign out of it. ' +
    'It does not make the context active unless --use is given (or use login --api-endpoint <url> to add, activate, and sign in in one step).',
  effect: 'write',
  immediate: true,
  input: ContextAddInput,
  positionals: ['api_endpoint'],
  examples: [
    { command: `${CLI_NAME} context add https://api.example.com/graphql` },
    { command: `${CLI_NAME} context add https://api.example.com/graphql --use`, description: 'Add the backend and make it active in one step' },
    {
      command:
        `${CLI_NAME} context add https://example.com/api/graphql --name dev --auth-endpoint https://example.com/auth/graphql ` +
        '--modules-endpoint https://example.com/modules/graphql --agent-endpoint https://example.com/agent/graphql --compute-endpoint https://example.com/compute/graphql',
      description: 'A backend whose host cannot derive the other planes'
    }
  ],
  run(input, ctx) {
    personOnly(ctx, 'context add');
    const backend = backendOf(input);
    const store = openCliStore(ctx);
    let added;
    try {
      added = addBackend(store, backend, input.name);
    } catch (error) {
      if (error instanceof ContextInUseError) throw contextInUse(error, ctx, 'Then store the endpoints again');
      throw error;
    }
    if (input.use) selectBackend(store, added.name);
    const row = contextRow(store, added.name, builder(ctx));
    const next = row.current ? nextFor(store, row, ctx) : [ctx.next(['context', 'use', row.name], 'Make it the active context')];
    return {
      data: row,
      text: input.use ? `Added and activated context ${row.name} (${backend.apiEndpoint}).` : `Added context ${row.name} (${backend.apiEndpoint}).`,
      id: row.name,
      next
    };
  }
};

function activateEnvironmentTarget(
  store: ConfigStore,
  rawTarget: string,
  ctx: CommandContext,
  alias?: string,
  flag = '<target>'
): { row: ContextRow; created: boolean } {
  let resolved;
  try {
    resolved = resolveEnvironmentTarget(store, rawTarget, { name: alias, env: ctx.env });
  } catch (error) {
    if (error instanceof EndpointError) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: error.message,
        hint: 'Pass a stored context name, a domain (for example example.com), localnet, or an API/app URL.',
        exitCode: ExitCode.usage,
        details: { flag }
      });
    }
    throw error;
  }
  if (resolved.kind === 'not-found') throw unknownContext(store, rawTarget, ctx);
  let created = false;
  if (resolved.kind === 'resolved') {
    created = !store.loadContext(resolved.name);
    try {
      addBackend(store, resolved.backend, resolved.name);
    } catch (error) {
      if (error instanceof ContextInUseError) throw contextInUse(error, ctx, 'Then switch to that environment again');
      throw error;
    }
  }
  selectBackend(store, resolved.name);
  return { row: contextRow(store, resolved.name, builder(ctx)), created };
}

function overrideVarsSet(env: NodeJS.ProcessEnv): string[] {
  return OVERRIDE_ENV_VARS.filter((name) => env[name] !== undefined);
}

function envOverrideCheck(store: ConfigStore, row: ContextRow, ctx: CommandContext): { overriddenByEnv: boolean; warnings: string[]; unsetHint: string } {
  const activeVars = overrideVarsSet(ctx.env);
  if (!activeVars.length) return { overriddenByEnv: false, warnings: [], unsetHint: '' };
  const unsetCmd = `unset ${activeVars.join(' ')}`;
  const resolved = resolveSession({ store, env: ctx.env });
  if (resolved.kind === 'invalid-override') {
    return {
      overriddenByEnv: true,
      warnings: [`Environment override (${activeVars.join(', ')}) is set in this shell (${resolved.problem}) and takes precedence over "${row.name}" until you run: ${unsetCmd}.`],
      unsetHint: unsetCmd
    };
  }
  if ('source' in resolved && resolved.source === 'env' && 'backend' in resolved) {
    return {
      overriddenByEnv: true,
      warnings: [
        `${activeVars.join(', ')} is set in this shell (${resolved.backend.apiEndpoint}) and takes precedence over "${row.name}" until you run: ${unsetCmd}.`
      ],
      unsetHint: unsetCmd
    };
  }
  return { overriddenByEnv: false, warnings: [], unsetHint: '' };
}

const contextUse: ImmediateCommand<typeof TARGET_USE_INPUT, ContextRow> = {
  name: 'context use',
  summary: 'Switch the active context',
  description:
    'Switches the active backend context in your store. Accepts a stored context name, localnet, a profile from environments.json, a domain (example.com expands to https://api.example.com/graphql and stores it automatically), or an API/app URL.',
  effect: 'write',
  immediate: true,
  input: TARGET_USE_INPUT,
  positionals: ['name'],
  examples: [
    { command: `${CLI_NAME} context use example.com` },
    { command: `${CLI_NAME} context use localnet` }
  ],
  run(input, ctx) {
    personOnly(ctx, 'context use');
    const store = openCliStore(ctx);
    const { row } = activateEnvironmentTarget(store, input.name, ctx, undefined, '<name>');
    const { overriddenByEnv, warnings, unsetHint } = envOverrideCheck(store, row, ctx);
    return {
      data: row,
      id: row.name,
      text: rowProblem(row)
        ? `${row.name} is now the active context, but it ${rowProblem(row).sentence}.`
        : overriddenByEnv
          ? `Selected ${row.name} in your store, but shell environment overrides take precedence until you run: ${unsetHint}.`
          : `${row.name} is now the active context.`,
      ...(warnings.length ? { warnings } : {}),
      next: overriddenByEnv
        ? [ctx.next(['env'], `Inspect the active environment after running ${unsetHint}`, { drop: ['--context'] })]
        : nextFor(store, row, ctx)
    };
  }
};

export interface EnvListEntry {
  name: string;
  current: boolean;
  stored: boolean;
  signedIn: boolean;
  apiEndpoint?: string;
  source: 'context' | 'environments-file' | 'well-known';
  status?: ContextRow['status'];
}

export interface EnvStatusData {
  active: {
    name: string | null;
    apiEndpoint: string | null;
    source: 'context' | 'environment' | 'none';
    signedIn: boolean;
  };
  environments: EnvListEntry[];
}

function contextSignedIn(store: ConfigStore, row: ContextRow): boolean {
  if (row.status !== 'complete') return false;
  return resolveSession({ store, context: row.name, env: {} }).kind === 'signed-in';
}

const envShow: ReadCommand<InputSchema, EnvStatusData> = {
  name: 'env',
  summary: 'Show the active backend environment and list available ones',
  description:
    `Shows which backend environment is currently active so commands need no --api-endpoint flag, along with stored contexts and profiles from environments.json. Use "${CLI_NAME} env set <target>" to switch environments.`,
  effect: 'read',
  examples: [
    { command: `${CLI_NAME} env` },
    { command: `${CLI_NAME} env set example.com`, description: 'Switch to https://api.example.com/graphql once for all subsequent commands' }
  ],
  run(_input, ctx) {
    personOnly(ctx, 'env');
    const store = openCliStore(ctx);
    const resolved = resolveSession({ store, env: ctx.env });
    if (resolved.kind === 'invalid-override') {
      throw new CliError<CliCode>({
        code: 'invalid-override',
        message: resolved.problem,
        hint: resolved.fix,
        exitCode: ExitCode.usage,
        details: { variable: resolved.variable }
      });
    }
    const rows = listBackends(store).map((context) => toRow(store, context, builder(ctx)));
    const storedNames = new Set(rows.map((row) => row.name));
    const profiles = listEnvironmentProfiles(store, ctx.env).filter((profile) => !storedNames.has(profile.name));
    const environments: EnvListEntry[] = [
      ...rows.map((row): EnvListEntry => ({
        name: row.name,
        current: row.current,
        stored: true,
        signedIn: contextSignedIn(store, row),
        ...('apiEndpoint' in row && row.apiEndpoint ? { apiEndpoint: row.apiEndpoint } : {}),
        source: 'context',
        status: row.status
      })),
      ...profiles.map((profile): EnvListEntry => ({
        name: profile.name,
        current: false,
        stored: false,
        signedIn: false,
        apiEndpoint: profile.backend.apiEndpoint,
        source: profile.source
      }))
    ];
    const fromEnv = 'source' in resolved && resolved.source === 'env';
    const currentRow = rows.find((row) => row.current) ?? null;
    const active: EnvStatusData['active'] = fromEnv && 'backend' in resolved
      ? {
        name: resolved.context,
        apiEndpoint: resolved.backend.apiEndpoint,
        source: 'environment',
        signedIn: resolved.kind === 'signed-in'
      }
      : currentRow
        ? {
          name: currentRow.name,
          apiEndpoint: 'apiEndpoint' in currentRow ? (currentRow.apiEndpoint ?? null) : null,
          source: 'context',
          signedIn: contextSignedIn(store, currentRow)
        }
        : { name: null, apiEndpoint: null, source: 'none', signedIn: false };

    const header =
      active.source === 'environment'
        ? `Active environment: ${active.apiEndpoint} (from CONSTRUCTIVE_API_ENDPOINT)${active.signedIn ? ' — signed in' : ' — signed out'}`
        : active.name
          ? `Active environment: ${active.name}${active.apiEndpoint ? ` (${active.apiEndpoint})` : ''}${active.signedIn ? ' — signed in' : ' — signed out'}`
          : 'Active environment: none chosen.';
    const problemByName = new Map(
      rows
        .map((row) => [row.name, rowProblem(row)?.short] as const)
        .filter((entry): entry is readonly [string, string] => Boolean(entry[1]))
    );
    const table = environments.length
      ? ctx.table(
        ['', 'ENV', 'API ENDPOINT', 'STATE'],
        environments.map((entry) => [
          entry.current && active.source === 'context' ? '*' : '',
          entry.name,
          entry.apiEndpoint ?? '',
          entry.stored ? (problemByName.get(entry.name) ?? (entry.signedIn ? 'signed in' : 'signed out')) : 'available'
        ])
      )
      : '';
    const dropContext = { drop: ['--context'] };
    const next: NextStep[] = active.source === 'none'
      ? [ctx.next(['env', 'set', { placeholder: 'domain-or-name' }], 'Choose a backend environment once so subsequent commands need no --api-endpoint', dropContext)]
      : !active.signedIn && active.source === 'context' && currentRow
        ? nextFor(store, currentRow, ctx)
        : !active.signedIn
          ? [
            ctx.next(['login', '--email', { placeholder: 'email' }, ...passwordWords(ctx.interactive)], 'Sign in with email and password', dropContext),
            ctx.next(['login', '--browser'], 'Or sign in through your browser (for example with Google)', { ...AS_PERSON, ...dropContext })
          ]
          : [ctx.next(['status'], 'Check the account, server, and bound database', dropContext)];
    return {
      data: { active, environments },
      text: table ? `${header}\n\n${table}` : header,
      next
    };
  }
};

const EnvSetInput = z.object({
  target: z
    .string()
    .min(1)
    .describe('Environment name, domain, or URL (for example example.com, https://app.example.com, https://api.example.com/graphql, localnet, or a stored context name)'),
  name: contextNameInput().optional().describe('Optional alias name to save this environment under (for example staging)')
});

const envSet: ImmediateCommand<typeof EnvSetInput, ContextRow> = {
  name: 'env set',
  summary: 'Set the active backend environment',
  description:
    'Sets the active backend environment in your shared store so subsequent commands (login, status, db, app) need no --api-endpoint flag. ' +
    'Accepts a stored context name, a profile from environments.json, localnet, a bare domain (example.com -> https://api.example.com/graphql), ' +
    'an app web URL (https://app.example.com), or a full API GraphQL URL. Pass --name to save it under a short alias.',
  effect: 'write',
  immediate: true,
  input: EnvSetInput,
  positionals: ['target'],
  examples: [
    { command: `${CLI_NAME} env set example.com`, description: 'Use https://api.example.com/graphql for all commands' },
    { command: `${CLI_NAME} env set example.com --name staging`, description: 'Save under a short alias and activate it' },
    { command: `${CLI_NAME} env set localnet`, description: 'Switch to localnet' }
  ],
  run(input, ctx) {
    personOnly(ctx, 'env set');
    const store = openCliStore(ctx);
    const { row } = activateEnvironmentTarget(store, input.target, ctx, input.name);
    const endpoint = 'apiEndpoint' in row && row.apiEndpoint ? ` (${row.apiEndpoint})` : '';
    const { overriddenByEnv, warnings, unsetHint } = envOverrideCheck(store, row, ctx);
    return {
      data: row,
      id: row.name,
      text: rowProblem(row)
        ? `Active environment is now ${row.name}, but it ${rowProblem(row).sentence}.`
        : overriddenByEnv
          ? `Saved and selected ${row.name}${endpoint} in your store, but shell environment overrides take precedence until you run: ${unsetHint}.`
          : `Active environment set to ${row.name}${endpoint}. Subsequent commands will use it without --api-endpoint.`,
      ...(warnings.length ? { warnings } : {}),
      next: overriddenByEnv
        ? [ctx.next(['env'], `Inspect the active environment after running ${unsetHint}`, { drop: ['--context'] })]
        : nextFor(store, row, ctx)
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
    const { name } = input;
    const store = openCliStore(ctx);
    if (!store.loadContext(name)) throw unknownContext(store, name, ctx);
    const agents = listAgents({ store, context: name }).map((agent) => agent.name);
    if (agents.length) throw agentsInContext(name, agents, ctx);
    // The stored session of this context, whatever the environment says: it is the one being removed.
    const signedOut = await signOut({ store, session: resolveSession({ context: name, env: {}, store }) });
    const key = signedOut.kind === 'cleared' ? signedOut.key : null;
    const warning = key ? revocationWarning(key, `the session of "${name}"`) : undefined;
    if (ctx.signal.aborted) {
      throw new CliError<CliCode>({
        code: 'interrupted',
        message: [
          signedOut.kind === 'cleared' ? `The session of "${name}" was removed before the stop, and the context was kept.` : `The context "${name}" was kept.`,
          'Remove it again to finish.',
          ...(warning ? [warning] : [])
        ].join(' '),
        exitCode: ExitCode.interrupted
      });
    }
    removeBackend(store, name);
    return {
      data: { name, removed: true, signedOut: key !== null, key },
      id: name,
      text: key ? `Signed out of "${name}" (${KEY_TEXT[key.kind]}), and removed the context.` : `Removed the context "${name}".`,
      warnings: warning ? [warning] : undefined
    };
  }
};


const ContextExportInput = z.object({
  network: z.string().optional().describe('Network context to read the app entry from (default: --context, else the chosen context)')
});

const ContextExportFileInput = z.object({
  out: z.string().describe('File to write the endpoints context to'),
  network: z.string().optional().describe('Network context to read the app entry from (default: --context, else the chosen context)')
});

type ContextExportData = { network: string; database: string; out?: string; context: EndpointsCache };

interface ExportResolution {
  network: string;
  database: { id: string; name: string; api: ProjectApi };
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
  const store = openCliStore(ctx);
  const chosen = network ?? knownContext(ctx, store) ?? currentContextName(store);
  if (!chosen) {
    throw new CliError<CliCode>({
      code: 'not-found',
      message: 'No backend context is chosen, so there is no network to export the app from.',
      hint: `Choose one with "${CLI_NAME} env set <target>" (or "${CLI_NAME} context use <name>"), or pass --network.`,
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
  const database = await readBoundDatabase(ctx, chosen);
  let context: EndpointsCache;
  try {
    context = endpointsCacheFromApi(database.api, chosen);
  } catch (error) {
    throw new CliError<CliCode>({
      code: 'not-bound',
      message: `The project entry for database ${database.id} has no usable endpoints on the "${chosen}" network: ${(error as Error).message}`,
      hint: `Bind the directory again with "${CLI_NAME} db use ${database.id}", or re-provision it.`,
    });
  }
  return { network: chosen, database, appName: database.name, context, json: `${JSON.stringify(context, null, 2)}\n` };
}

function writeExportFile(inputOut: string, resolved: ExportResolution, ctx: CommandContext): ContextExportData & { text: string } {
  const out = path.resolve(ctx.cwd, inputOut);
  checkWriteTarget(ctx.cwd, out);
  // The build reads this file, so a concurrent build must see the whole file or none: write and rename.
  const temporary = `${out}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(temporary, resolved.json);
    fs.renameSync(temporary, out);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw new CliError<CliCode>({ code: 'failed', message: `Could not write ${inputOut}: ${(error as Error).message}` });
  }
  const shown = path.relative(ctx.cwd, out) || out;
  return {
    network: resolved.network,
    database: resolved.database.name,
    out: shown,
    context: resolved.context,
    text: `Wrote ${shown} from the app ${resolved.appName} in the ${resolved.network} network context.`
  };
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
    `It reads no session, writes no file, and asks nothing of the backend. --network picks the context; without it, --context or the active context is used. To write the context to a file, use "${CLI_NAME} context export-file <path>".`,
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
    'It reads no session and asks nothing of the backend. --network picks the context; without it, --context or the active context is used.',
  effect: 'write',
  input: ContextExportFileInput,
  positionals: ['out'],
  examples: changeExamples('context export-file endpoints.json', { plan: 'See the file it writes; nothing changes' }),
  async plan(input, ctx) {
    personOnly(ctx, 'context export-file');
    const resolved = await resolveExport(input.network, ctx);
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
    const written = writeExportFile(input.out, resolved, ctx);
    return {
      data: { network: written.network, database: written.database, out: written.out, context: written.context },
      text: written.text
    };
  }
};

export const contextCommands = [envShow, envSet, contextList, contextExport, contextExportFile, contextAdd, contextUse, contextRemove];

import { type Cli, type CommandDefinition, createCli, type HelpTopic, type UnknownWord } from '@agentic-kit/command';
import { withRequestSignal } from '@agentic-kit/db-tools';
import { getPackageJson } from 'inquirerer';
import { z } from 'zod';

import { accountCommands } from './commands/account';
import { agentCommands } from './commands/agents';
import { apiCommands, ORGANIZATION_TEXT, organizationSteps } from './commands/api';
import { appCommands } from './commands/app';
import { appMemberCommands } from './commands/app-members';
import { contextCommands } from './commands/context';
import { dbCommands } from './commands/db';
import { fastAppCommands } from './commands/fast-app';
import { mcpCommand } from './commands/mcp';
import { passthroughCommands } from './commands/passthrough';
import { setupCommands } from './commands/setup';
import { toolCommands } from './commands/tools';
import { upkeepCommands } from './commands/upkeep';
import { verifyAuthzCommands } from './commands/verify-authz';
import { CLI_NAME, refuseRejectedCredential, retryRejectedAgent, type StoredCredentialUse } from './session';
import { helpTopics } from './topics';

/**
 * A command whose steps, under --as, get one new token after the backend refuses the agent's: a read and a plan change
 * nothing, so they run once more; an apply, or a change that runs at once, does not. A plan is never shown for a
 * stored credential the backend rejects, unless its apply never sends it (`sendsStoredCredential: false`): input the
 * plan refuses costs no request, and a plan that needs none still stops at the check. A server and a passthrough
 * command keep their own.
 */
function withAgentRetry(command: CommandDefinition): CommandDefinition {
  if ('passthrough' in command || 'serve' in command) return command;
  if (command.effect === 'read' || 'immediate' in command) {
    const { run } = command;
    return { ...command, run: (input, ctx) => retryRejectedAgent(ctx, command.effect === 'read', async () => run(input, ctx)) };
  }
  const { plan, apply } = command;
  return {
    ...command,
    plan: (input, ctx) => retryRejectedAgent(ctx, true, async () => {
      const planned = await plan(input, ctx);
      if ((planned as StoredCredentialUse).sendsStoredCredential !== false) await refuseRejectedCredential(ctx);
      return planned;
    }),
    apply: (input, planned, ctx) => retryRejectedAgent(ctx, false, async () => apply(input, planned, ctx))
  };
}

/** Every backend request a step of the command starts ends with the run: Ctrl-C closes its connection, and the run does not wait for the backend. */
function withRunSignal(command: CommandDefinition): CommandDefinition {
  if ('passthrough' in command || 'serve' in command) return command;
  if (command.effect === 'read' || 'immediate' in command) {
    const { run } = command;
    return { ...command, run: (input, ctx) => withRequestSignal(ctx.signal, () => run(input, ctx)) };
  }
  const { plan, apply } = command;
  return {
    ...command,
    plan: (input, ctx) => withRequestSignal(ctx.signal, () => plan(input, ctx)),
    apply: (input, planned, ctx) => withRequestSignal(ctx.signal, () => apply(input, planned, ctx))
  };
}

/** The words people and agents type for the last word of a command, which "did you mean" answers with that command. */
const VERB_SYNONYMS: Record<string, string[]> = {
  list: ['ls'],
  add: ['create', 'new', 'insert'],
  create: ['add', 'new'],
  update: ['edit'],
  use: ['switch', 'select', 'set'],
  status: ['show', 'info'],
  delete: ['rm', 'remove', 'drop'],
  remove: ['rm', 'delete']
};

/** The words people and agents type for the first word of a command, which "did you mean" answers with that command. */
const GROUP_SYNONYMS: Record<string, string[]> = {
  db: ['database']
};

/** Other words that mean a command, for "did you mean" only. */
const COMMAND_SYNONYMS: Record<string, string[]> = {
  login: ['signin', 'sign-in', 'log-in', 'auth', 'auth login'],
  logout: ['signout', 'sign-out', 'log-out', 'auth', 'auth logout'],
  whoami: ['me', 'auth', 'auth status'],
  status: ['info'],
  'schema show': ['schema list', 'schema get', 'schema describe', 'tables', 'table list', 'table show'],
  'access explain': ['access show', 'access list', 'access get'],
  'field update': ['field rename'],
  'field retype': ['field alter'],
  'api query': ['query', 'graphql', 'api run'],
  'records list': ['records get', 'records show', 'records read', 'rows'],
  'api mutate': ['mutate', 'mutation', 'api mutation'],
  'blueprint apply': ['blueprint create'],
  'verify-authz': ['authz verify', 'blueprint verify', 'verify authz'],
  'setup agent': ['init'],
  'db list': ['databases'],
  env: ['env list', 'env show', 'env status', 'envs', 'environments'],
  'env set': ['set env', 'env use', 'env switch', 'use env', 'switch env']
};

/** The flag names people and agents type for a flag of a command, by command and property, for "did you mean" only. */
const FLAG_SYNONYMS: Record<string, Record<string, string[]>> = {
  login: { email: ['user', 'username'], browser: ['sso', 'oauth', 'google', 'web'], provider: ['idp'], api_endpoint: ['endpoint', 'url', 'api', 'server', 'host'], password_stdin: ['password', 'pass', 'p'], code_stdin: ['code', 'otp'] },
  'app login': { email: ['user', 'username'], browser: ['sso', 'oauth', 'google', 'web'], provider: ['idp'], password_stdin: ['password', 'pass', 'p'], code_stdin: ['code', 'otp'] },
  'context add': { use: ['activate', 'select', 'switch'] },
  'env set': { target: ['url', 'domain', 'endpoint', 'api-endpoint'], name: ['alias'] },
  'agent add': { organization: ['org'], password_stdin: ['password'] },
  'db create': { database_name: ['name', 'database', 'db'] },
  'db recreate': { database_name: ['name', 'database', 'db'] },
  'table add': { name: ['table', 'title'], field: ['column', 'columns'], rule: ['policy', 'policies'] },
  'field add': { table_name: ['table'], field_name: ['name', 'column'], type: ['data-type'], is_required: ['required', 'not-null'], is_unique: ['unique'], default_value: ['default'] },
  'field update': { new_name: ['rename', 'to', 'name'], is_required: ['required', 'not-null'], is_unique: ['unique'], default_value: ['default'] },
  'relation add': { relation_type: ['type'], delete_action: ['on-delete'], field_name: ['fk', 'column'] },
  'records add': { records: ['rows', 'data', 'record'] },
  'records delete': { rows: ['id', 'ids', 'row'], where: ['filter'] },
  'records list': { rows: ['id', 'ids', 'row'], where: ['filter'], limit: ['n', 'max', 'first'] },
  'api query': { variables: ['vars', 'var'], operation_name: ['operation'], plane: ['endpoint'] },
  'api search': { limit: ['n', 'max', 'first'] },
  'template update': { patch: ['set'] },
  'setup agent': { host: ['client', 'ide'], organization: ['org'] },
  'verify-authz': { blueprint: ['file', 'path'], certificate: ['cert'], require_org_scoped: ['org-scoped', 'strict-org'], database: ['db'] },
  mcp: { write: ['rw'] }
};

const GLOBAL_SYNONYMS = { context: ['profile', 'env', 'ctx'], as: ['agent'] };

/** No command manages an organization: the api commands run its operations, which the steps give in order. */
const ORGANIZATION_WORD: UnknownWord = { hint: `${ORGANIZATION_TEXT} The api commands run them.`, next: organizationSteps };

/** Words agents type for a command the CLI has none of, with what reaches the thing they name. */
const UNKNOWN_WORDS: Record<string, UnknownWord> = Object.fromEntries(['org', 'orgs', 'organization', 'team', 'invite'].map((word) => [word, ORGANIZATION_WORD]));

/** A help topic typed as a command, which `help <topic>` reads. */
const topicWords = (topics: HelpTopic[]): Record<string, UnknownWord> =>
  Object.fromEntries(
    topics.map(({ name }): [string, UnknownWord] => [name, { hint: `Did you mean "${CLI_NAME} help ${name}"?`, next: (step) => [step(['help', name], `Read the help topic ${name}`)] }])
  );

/** A command with the words that mean it, and the names that mean its flags, which only "did you mean" reads. */
function withSynonyms(command: CommandDefinition, names: ReadonlySet<string>): CommandDefinition {
  const [first, ...rest] = command.name.split(' ');
  const verb = rest.at(-1);
  const verbs = verb ? [verb, ...(VERB_SYNONYMS[verb] ?? [])] : [];
  const spellings = [first, ...(GROUP_SYNONYMS[first] ?? [])].flatMap((group) =>
    verb ? verbs.map((word) => [group, ...rest.slice(0, -1), word].join(' ')) : [group]);
  // A synonym that is a command of its own is that command.
  const suggestFor = [...spellings, ...(COMMAND_SYNONYMS[command.name] ?? [])].filter((name) => name !== command.name && !names.has(name));
  const flags = FLAG_SYNONYMS[command.name];
  if ('passthrough' in command) return suggestFor.length ? { ...command, suggestFor } : command;
  return { ...command, ...(suggestFor.length ? { suggestFor } : {}), ...(flags ? { flagSuggestFor: flags } : {}) };
}

/** Every command of the binary with `tools` as its tool commands, in help order. */
function commandsWith(tools: CommandDefinition[]): CommandDefinition[] {
  const all = [
    ...accountCommands,
    ...upkeepCommands,
    ...agentCommands,
    ...contextCommands,
    ...dbCommands,
    ...appCommands,
    ...appMemberCommands,
    ...fastAppCommands,
    ...tools,
    ...verifyAuthzCommands,
    ...apiCommands,
    mcpCommand,
    ...setupCommands(),
    ...passthroughCommands
  ];
  const names = new Set(all.map((command) => command.name));
  const unknown = [...Object.keys(COMMAND_SYNONYMS), ...Object.keys(FLAG_SYNONYMS)].filter((name) => !names.has(name));
  if (unknown.length) throw new Error(`The synonyms name ${unknown.join(', ')}, which ${unknown.length === 1 ? 'is not a command' : 'are not commands'}. Rename or remove them.`);
  return all.map((command) => withRunSignal(withAgentRetry(withSynonyms(command, names))));
}

export const commands = commandsWith(toolCommands);

const GLOBALS = z.object({
  context: z.string().optional().meta({ description: 'Backend context (default: the active one)', 'x-carry': true }),
  as: z.string().optional().meta({ description: 'Act as this agent (see agent list)', 'x-carry': true })
});

export function createConstructiveCli(tools: CommandDefinition[] = toolCommands): Cli {
  const all = commandsWith(tools);
  // A passthrough command takes its own flags, its own --dry-run among them, so it is named with the passthrough commands below.
  const noPlan = all.filter((command) => command.effect !== 'read' && !('plan' in command) && !('passthrough' in command)).map((command) => command.name);
  const passthrough = all.filter((command) => 'passthrough' in command).map((command) => command.name);
  const topics = helpTopics(all);
  return createCli({
    name: CLI_NAME,
    version: getPackageJson(__dirname).version,
    description: 'Use Constructive from a terminal or an agent.',
    globals: GLOBALS,
    flagSuggestFor: GLOBAL_SYNONYMS,
    actsForAgent: (globals) => globals.as !== undefined,
    start: [
      `Run "${CLI_NAME} status" first: it says what is set up and what is missing, and its next steps name the commands for it.`,
      `Agents: run "${CLI_NAME} --llms" for the command index and the notes for agents.`,
      'An agent shows the plan of a change to the person and applies ordinary writes with --approve <id> once they agree (--yes applies safe writes without showing a plan); destructive changes and plans with high-severity findings always require interactive terminal confirmation (exit 4, person-required).'
    ],
    notes: [
      `Set the active backend once with "${CLI_NAME} env set <domain-or-name>" (for example "${CLI_NAME} env set example.com" or "localnet", or check with "${CLI_NAME} env") so subsequent commands need no --api-endpoint. Then sign in with "${CLI_NAME} login --browser" (Google/browser SSO, in a terminal) or "${CLI_NAME} login --email <email>" (password, after "${CLI_NAME} signup" when you have no account yet); passing --api-endpoint to login also adds and activates the context in one step. "${CLI_NAME} status" names whatever is still missing.`,
      `To build and deploy a full React web app end-to-end (nextjs, vite, or tanstack), inspect "${CLI_NAME} app blueprints" and "${CLI_NAME} app spec-schema", preview with "${CLI_NAME} app plan --spec @app-spec.json", then run "${CLI_NAME} app apply --spec @app-spec.json [--framework nextjs|vite|tanstack]" in an unbound directory (it provisions a site-enabled database automatically — do not run bare "${CLI_NAME} db create" without --with-site first). Verify with "${CLI_NAME} app verify", sign in to the app as its owner with "${CLI_NAME} app login --email <email>" (or "${CLI_NAME} app login --browser" for Google/SSO accounts), and publish live with "${CLI_NAME} app deploy".`,
      `"${CLI_NAME} schema show" reads the tables of the database bound to the working directory.`,
      `"${CLI_NAME} help blueprint-shape" gives the whole shape of a blueprint, a valid example first and then every key of a table, a field, a relation, an index, a constraint and a rule: write a blueprint from it. "${CLI_NAME} blueprint apply --schema" gives the same keys as a JSON Schema.`,
      `An organization is a user of type 2, and no command manages one: "${CLI_NAME} org" gives the operations that make one, find its id, invite a member and see the members, in that order, and the api commands run them.`,
      'Every change has a plan: on exit 3 the plan, with what it acts on, where and as whom, is in error.details.plan. Show it to the person, and once they approve, run the --approve <id> step in meta.next: it applies that plan and no other. Destructive changes and plans introducing high-severity security findings cannot be self-approved non-interactively (exit 4, person-required): hand the interactive command in meta.next to the person.',
      `These have no plan, so they change at once and refuse --dry-run: ${noPlan.join(', ')}. ` +
        "They change only the person's sign-in or stored contexts, ask a backend or an app for a new account, or narrow what an agent may do; mcp starts a server, which shows the person the plan of each change made through it.",
      `Pass --json: every command then prints one JSON envelope on stdout, but ${passthrough.join(', ')}, which take their own flags and print their own output. ` +
        'Without it a command prints text. meta.next lists the commands to run next, each with argv to run as it is and placeholders to fill first; ' +
        'error.userActionRequired means the next step needs the person: their approval of the plan (exit 3), or their sign-in (browser SSO or password) or interactive confirmation of a destructive change (exit 4). ' +
        'Run the sign-in step only when the person asked you to and gave the secret in an environment variable or a file, piped to --password-stdin.',
      `"${CLI_NAME} setup agent" sets a project up for an agent host in one plan: an agent of the person, its name in the project binding (.constructive/project.json), and the MCP entry that runs the tools as that agent.`,
      'A command acts as the person who signed in unless it says --as <name>; then it acts as that agent of the person, with its own key, and it may not change the schema unless the person grants it.',
      `"${CLI_NAME} mcp" serves only the tools that read unless --write (as the person) or an agent that may change the schema (--as) says otherwise; each tool that writes asks the host to get the person's approval of every call. Use --read-only for a host that cannot ask.`
    ],
    commands: all,
    topics,
    unknownWords: { ...topicWords(topics), ...UNKNOWN_WORDS }
  });
}

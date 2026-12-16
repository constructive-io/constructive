import { type ChangeCommand, CliError, type CommandContext, ExitCode, type ImmediateCommand, type InputSchema, type NextStep, type Planned, type ReadCommand } from '@agentic-kit/command';
import { PROJECT_FILE, updateProjectFile } from '@agentic-kit/db-tools';
import { alignColumns } from '@agentic-kit/harness';
import {
  type AgentDetails,
  AgentError,
  type AgentInfo,
  type AgentRemoval,
  type AgentRenewal,
  checkAgents,
  contextRecording,
  createAgent,
  grantSchemaChanges,
  listAgents,
  OperationStoppedError,
  removeAgent,
  renewAgentKey,
  revokeSchemaChanges,
  SignInError,
  type SignInProof,
  type UnrecordedAgent,
  unrecordedAgent
} from '@agentic-kit/session';
import { z } from 'zod';

import type { CliCode } from '../errors';
import { hostFilesRunning, SERVER } from '../hosts';
import {
  activeAccount,
  activeBackend,
  agentNameInput,
  boundAgent,
  changeExamples,
  CLI_NAME,
  CODE_STDIN,
  controlPlane,
  dayOf,
  openPersonSession,
  openStoredPersonSession,
  PASSWORD_STDIN,
  passwordNeeds,
  passwordWords,
  personOnly,
  planAccount,
  revocationWarning,
  type Session,
  signInFailed,
  type StoredCredentialUse,
  withSignInProof
} from '../session';

/** What an agent may do, as the value of a `may` line. */
export const mayWords = (schemaChanges: boolean): string =>
  schemaChanges ? 'read and change the schema' : 'read the schema and the access; no schema changes';

/** What an agent may do, in two or three words, for a one-line result. */
const mayLabel = (schemaChanges: boolean): string => (schemaChanges ? 'may change the schema' : 'read only');

/**
 * What a grant of schema changes lets the agent do. It covers every change of the schema, deletes and access rules
 * among them, so the person never approves less than the agent gets.
 */
export const SCHEMA_CHANGES_SCOPE = 'It can add, change and delete tables, fields, relations and rules. A delete loses data.';

/** The flag that grants schema changes, in the words of the grant. */
export const SCHEMA_CHANGES_FLAG = 'Let it change the schema: tables, fields, relations and rules, deletes among them';

/** What holding an agent's key allows: the backend accepts the key itself on requests, as the agent. */
const KEY_HOLDER = 'Whoever holds the key acts as the agent until the key ends or the agent is deleted.';

/** What a plan that makes a key for an agent needs from the person. */
export const PASSWORD_WORDS = 'your password once (prompt, or --password-stdin)';

/** Lines of `[key, value]` pairs, aligned, under a change line of a plan. */
export const planPairs = (rows: string[][]): string[] => alignColumns(rows).map((line) => `    ${line}`);

export type Owner = { userId: string; email?: string };

export const ownerWords = (owner: Owner): string => owner.email ?? `user ${owner.userId}`;

/**
 * The code and steps of each agent failure. `rename`: the name is held, so the first step adds the agent under another
 * name. `again`: the backend holds an agent of the name that this context cannot use (it is gone, or this context has
 * no record of it), so the steps delete it and add it again. `addFirst`: an add whose answer was lost, so the step adds
 * it again, which says so when the backend made it.
 */
const AGENT_ERRORS: { [kind in AgentError['kind']]: { code: CliCode; exit: number; signIn?: true; list?: true; rename?: true; again?: true; addFirst?: true } } = {
  'invalid-name': { code: 'invalid-input', exit: ExitCode.usage },
  'not-a-person': { code: 'not-a-person', exit: ExitCode.usage, signIn: true },
  'sign-in-required': { code: 'signed-out', exit: ExitCode.signInRequired, signIn: true },
  'step-up-required': { code: 'step-up-required', exit: ExitCode.signInRequired, signIn: true },
  'name-taken': { code: 'name-taken', exit: ExitCode.failure, rename: true, again: true },
  'name-in-use': { code: 'name-taken', exit: ExitCode.failure, rename: true },
  'not-found': { code: 'not-found', exit: ExitCode.failure, list: true },
  gone: { code: 'not-found', exit: ExitCode.failure, again: true },
  'answer-lost': { code: 'backend-unreachable', exit: ExitCode.failure, addFirst: true },
  'unreadable-record': { code: 'failed', exit: ExitCode.failure, list: true },
  'issuer-mismatch': { code: 'agent-unusable', exit: ExitCode.failure, list: true },
  conflict: { code: 'conflict', exit: ExitCode.failure, list: true },
  refused: { code: 'permission-denied', exit: ExitCode.failure },
  'rate-limited': { code: 'rate-limited', exit: ExitCode.failure },
  'backend-unreachable': { code: 'backend-unreachable', exit: ExitCode.failure },
  'server-error': { code: 'backend-error', exit: ExitCode.failure }
};

const renameStep = (ctx: CommandContext): NextStep => ctx.next(['agent', 'add', { placeholder: 'name' }, ...passwordWords(ctx.interactive)], 'Add the agent under a name not in use');

/**
 * The steps for an agent `name` that the other context `context` of this store records: an add here takes another
 * name, and a delete is made from that context, where the agent is used.
 */
const elsewhereSteps = (kind: AgentError['kind'], ctx: CommandContext, name: string, context: string): NextStep[] =>
  kind === 'name-taken'
    ? [renameStep(ctx), ctx.next(['agent', 'list', '--context', context], `See the agent "${name}" under the context "${context}", which uses it`, { drop: ['--context'] })]
    : [ctx.next(['agent', 'delete', name, '--context', context], `Delete it from the context "${context}", which records it`, { drop: ['--context'] })];

/** A failed agent operation on the agent `name`, or the failed fresh sign-in a key for an agent needs, as the error of the command. */
export function agentError(error: unknown, ctx: CommandContext, name: string): never {
  if (error instanceof OperationStoppedError) throw new CliError<CliCode>({ code: 'interrupted', message: error.message, exitCode: ExitCode.interrupted });
  if (error instanceof SignInError) throw signInFailed(error);
  if (!(error instanceof AgentError)) throw error;
  const { code, exit, signIn, list, rename, again, addFirst } = AGENT_ERRORS[error.kind];
  const add = (why: string) => ctx.next(['agent', 'add', name, ...passwordWords(ctx.interactive)], why);
  const next: NextStep[] = error.context
    ? elsewhereSteps(error.kind, ctx, name, error.context)
    : [
      ...(signIn ? [ctx.next(['login', '--email', { placeholder: 'email' }, ...passwordWords(ctx.interactive)], 'Sign in again as the person, with the password')] : []),
      ...(list ? [ctx.next(['agent', 'list'], 'See the agents of this context')] : []),
      ...(rename ? [renameStep(ctx)] : []),
      ...(again ? [ctx.next(['agent', 'delete', name], rename ? 'Or, if no other computer or app uses it, delete it, on the backend too' : 'Delete the agent, on the backend too'), add('Then add it again')] : []),
      ...(addFirst ? [add('Add it again: if the backend made it, the add says so'), ctx.next(['agent', 'delete', name], 'If the add says the name is taken and nothing else uses it: delete the agent, on the backend too')] : [])
    ];
  throw new CliError<CliCode>({
    code,
    message: error.message,
    exitCode: exit,
    retryable: error.kind === 'backend-unreachable' || error.kind === 'rate-limited' || error.kind === 'server-error',
    ...(next.length ? { next } : {}),
    details: { kind: error.kind, ...(error.code ? { serverCode: error.code } : {}), ...(error.context ? { recordedUnder: error.context } : {}) }
  });
}

/** Refuses an add of `name` here when another context of this store records an agent of that name: the backend holds it. */
export function refuseRecordedElsewhere(session: Session, name: string, ctx: CommandContext): void {
  const context = contextRecording({ store: session.store, session: session.state, name });
  if (!context) return;
  throw new CliError<CliCode>({
    code: 'name-taken',
    message: `The agent "${name}" is recorded under the context "${context}" of this computer, and agent names are unique across the backend.`,
    hint: 'Add this one under another name, or use that agent from its context.',
    next: elsewhereSteps('name-taken', ctx, name, context),
    details: { agent: name, recordedUnder: context }
  });
}

export function owner(session: Session): Owner {
  const account = activeAccount(session);
  return account ? { userId: account.userId, ...(account.email ? { email: account.email } : {}) } : { userId: controlPlane(session).userId };
}

const scopeWords = (organization: string | null | undefined): string => (organization ? `, organization ${organization}` : '');

/** The organization an agent is held to, after its name in a plan. */
export const heldTo = (organization: string | undefined): string => (organization ? ` (organization ${organization})` : '');

/**
 * `run` with the fresh sign-in of the person that a new key of an agent needs: the password, then the code of a second
 * factor (`withSignInProof`).
 */
export const withAgentSignIn = <T>(
  ctx: CommandContext,
  flags: { password_stdin?: boolean; code_stdin?: boolean },
  session: Session,
  who: Owner,
  command: string,
  run: (proof: SignInProof) => Promise<T>
): Promise<T> =>
    withSignInProof(
      ctx,
      flags,
      {
        store: session.store,
        context: session.context ?? '',
        authEndpoint: activeBackend(session)?.authEndpoint ?? '',
        email: who.email ?? '',
        command,
        prompt: `Password of ${ownerWords(who)}`,
        cause: "A key for the agent needs a fresh sign-in with the person's password."
      },
      run
    );

/** What the plan of a change that makes a key needs when the run gives no proof of the person (`Planned.needs`). */
export const proofNeeds = (input: { password_stdin?: boolean; code_stdin?: boolean }): { needs?: string[] } => passwordNeeds(input.password_stdin || input.code_stdin);

/** The agents filed under the session's stored context; none for a sign-in from the environment, which has no stored context. */
export const agentsOf = (session: Session): AgentInfo[] => (session.context ? listAgents({ store: session.store, context: session.context }) : []);

const agentName = agentNameInput().describe('The name of the agent, as agent list shows it');

const AddInput = z.object({
  name: agentName,
  organization: z.string().optional().describe('The id of the organization the agent is held to (default: every organization of the person)'),
  allow_schema_changes: z.boolean().optional().describe(SCHEMA_CHANGES_FLAG),
  ...PASSWORD_STDIN,
  ...CODE_STDIN
});

const agentAdd: ChangeCommand<typeof AddInput, unknown, Planned & StoredCredentialUse & { session: Session; who: Owner }> = {
  name: 'agent add',
  summary: 'Add an agent with its own key',
  description:
    'Creates a principal of yours on the backend (held to --organization when one is given, never an admin), with its own 30-day key stored beside your session. ' +
    `By default it may read the schema and the access, and may not change the schema. ${KEY_HOLDER} ` +
    'The key needs a fresh sign-in, so it asks for your password. Use the agent with --as <name>.',
  effect: 'write',
  input: AddInput,
  positionals: ['name'],
  examples: changeExamples('agent add helper', { plan: 'See the plan of an agent that reads the schema and the access', secret: true }),
  plan(input, ctx) {
    personOnly(ctx, 'agent add');
    const session = openStoredPersonSession(ctx, 'agent add');
    const plane = controlPlane(session);
    const taken = agentsOf(session).find((info) => info.name === input.name);
    if (taken) throw nameTaken(taken, input, ctx);
    refuseRecordedElsewhere(session, input.name, ctx);
    const who = owner(session);
    const schemaChanges = input.allow_schema_changes === true;
    return {
      plan: {
        title: `Add agent ${input.name}`,
        message: [
          `+ agent ${input.name}${heldTo(input.organization)}`,
          ...planPairs([
            ['may', mayWords(schemaChanges)],
            ['key', '30 days, in your store; whoever holds it acts as the agent'],
            ['needs', PASSWORD_WORDS]
          ]),
          ...(schemaChanges ? [`! ${SCHEMA_CHANGES_SCOPE}`] : [])
        ].join('\n'),
        target: { kind: 'account', apiEndpoint: plane.endpoint, account: planAccount(session) }
      },
      ...proofNeeds(input),
      sendsStoredCredential: false,
      session,
      who
    };
  },
  async apply(input, { session, who }, ctx) {
    let info: AgentInfo;
    try {
      info = await withAgentSignIn(ctx, input, session, who, 'agent add', (proof) =>
        createAgent({
          store: session.store,
          session: session.state,
          ...proof,
          name: input.name,
          allowSchemaChanges: input.allow_schema_changes === true,
          ...(input.organization ? { organization: input.organization } : {}),
          signal: ctx.signal
        })
      );
    } catch (error) {
      agentError(error, ctx, input.name);
    }
    if (ctx.signal.aborted) {
      throw new CliError<CliCode>({
        code: 'interrupted',
        message: `The agent "${input.name}" was added before the stop: its key is stored, and --as ${input.name} uses it.`,
        exitCode: ExitCode.interrupted,
        details: { agent: input.name, stored: true }
      });
    }
    return {
      data: { ...info, owner: who },
      id: input.name,
      text: info.state === 'unreadable'
        ? `Added agent ${input.name}, but its entry cannot be read: ${info.problem}`
        : `Added agent ${info.name} (${mayLabel(info.schemaChanges)}${scopeWords(info.organization)}). Key ends ${dayOf(info.keyExpiresAt)}.`,
      next: [
        ctx.next(['whoami', '--as', input.name], 'Check the agent: who it is, and what it may do'),
        ctx.next(['mcp', '--as', input.name], 'Serve the tools to an agent host as this agent')
      ]
    };
  }
};

/** An agent of the person on the backend that this context has no record of, as agent list shows it. */
type NotRecordedHere = UnrecordedAgent & { context: string; state: 'not-recorded-here' };

const notRecordedWords = (agent: UnrecordedAgent): string =>
  `${agent.name}: the backend has this agent of yours, with no record under this context; ` +
  (agent.recordedUnder ? `the context "${agent.recordedUnder}" of this computer records it and uses it.` : 'another computer or app may use it.');

const agentList: ReadCommand<InputSchema, Array<AgentInfo | NotRecordedHere>> = {
  name: 'agent list',
  summary: 'List your agents',
  effect: 'read',
  async run(_input, ctx) {
    personOnly(ctx, 'agent list');
    const session = openPersonSession(ctx);
    const checked = await checkAgents({ store: session.store, session: session.state, agents: agentsOf(session) });
    const { agents, unchecked } = checked;
    const unrecorded = checked.unrecorded.map((agent): NotRecordedHere => ({ ...agent, context: session.context ?? '', state: 'not-recorded-here' }));
    const rows = [
      ...agents.map((info) => (info.state === 'unreadable' ? [info.name, info.state, '', ''] : [info.name, info.state, String(info.schemaChanges), dayOf(info.keyExpiresAt)])),
      ...unrecorded.map((agent) => [agent.name, agent.state, '', ''])
    ];
    const problems = [
      ...agents.flatMap((info) => (info.state === 'unreadable' ? [`${info.name}: ${info.problem}`] : [])),
      ...unrecorded.map(notRecordedWords),
      ...(unchecked ? [`The backend could not be asked which agents it still has (${unchecked}), so an agent shown as ready may be gone.`] : [])
    ];
    const text = rows.length ? ctx.table(['NAME', 'STATE', 'SCHEMA CHANGES', 'KEY ENDS'], rows) : 'No agents under this context.';
    const gone = agents.filter((info) => info.state === 'gone');
    return {
      data: [...agents, ...unrecorded],
      text,
      ...(problems.length ? { warnings: problems } : {}),
      next: rows.length
        ? gone.map((info) => ctx.next(['agent', 'delete', info.name], `Remove ${info.name}, which the backend no longer has`))
        : [ctx.next(['agent', 'add', { placeholder: 'name' }], 'Add one')]
    };
  }
};


/** The agent of the person named `name` under the session's context, or the not-found error that names agent list. */
/** Why a command cannot change an agent in each state, or null where it can; every state is named. */
const UNCHANGEABLE: Record<AgentInfo['state'], string | null> = {
  ready: null,
  'set-up-again': null,
  'issuer-mismatch': 'was set up for another backend than this context names',
  gone: 'is gone from the backend',
  unreadable: 'has a stored entry that cannot be read'
};

/** An agent whose entry cannot be read, or that another backend issued, is not changed: the steps remove it and add it again. */
function refuseUnusable(known: AgentInfo, name: string, why: string, ctx: CommandContext): asserts known is AgentDetails & { state: 'ready' | 'set-up-again' } {
  const problem = UNCHANGEABLE[known.state];
  if (!problem) return;
  throw new CliError<CliCode>({
    code: 'agent-unusable',
    message: `The agent "${name}" ${problem}, so ${why}.`,
    hint: 'Delete it, then add it again.',
    next: [ctx.next(['agent', 'delete', name], 'Delete it first'), ctx.next(['agent', 'add', name, ...passwordWords(ctx.interactive)], 'Then add it again')]
  });
}

/**
 * The refusal of agent add for a name an agent of this context has: what that agent may do, and first the step that
 * gets from it what was asked. Rights change in place; the organization an agent is held to does not.
 */
function nameTaken(taken: AgentInfo, input: z.output<typeof AddInput>, ctx: CommandContext): CliError {
  const { name } = input;
  refuseUnusable(taken, name, 'its name cannot be used again until it is deleted', ctx);
  const asked = input.allow_schema_changes === true;
  const ended = taken.state === 'set-up-again';
  const renew = ctx.next(['agent', 'renew', name, ...passwordWords(ctx.interactive)], 'Give the existing agent a new key');
  let next: NextStep[];
  if ((input.organization ?? null) !== (taken.organization ?? null)) {
    next = [
      ctx.next(['agent', 'delete', name], 'Delete the existing agent: the organization an agent is held to does not change'),
      ctx.next(['agent', 'add', name, ...(asked ? ['--allow-schema-changes'] : []), ...(input.organization ? ['--organization', input.organization] : []), ...passwordWords(ctx.interactive)], 'Then add it again, as asked')
    ];
  } else if (asked !== taken.schemaChanges) {
    next = [
      asked
        ? ctx.next(['agent', 'grant', name, '--schema-changes'], 'Let the existing agent change the schema')
        : ctx.next(['agent', 'revoke', name, '--schema-changes'], 'Hold the existing agent to reading the schema'),
      ...(ended ? [renew] : [])
    ];
  } else {
    next = [ended ? renew : ctx.next(['whoami', '--as', name], 'Check the existing agent: it may do what was asked already')];
  }
  return new CliError<CliCode>({
    code: 'name-taken',
    message: `There is already an agent named "${name}"${heldTo(taken.organization)} under this context. It may ${mayWords(taken.schemaChanges)}${ended ? ', and its key has ended' : ''}.`,
    next,
    details: { agent: name, schemaChanges: taken.schemaChanges, state: taken.state }
  });
}

function knownAgent(session: Session, name: string, ctx: CommandContext): AgentInfo {
  const known = agentsOf(session).find((info) => info.name === name);
  if (known) return known;
  throw new CliError<CliCode>({ code: 'not-found', message: `There is no agent named "${name}" under this context.`, next: [ctx.next(['agent', 'list'], 'See the agents of this context')] });
}

// Schema changes are the only right an agent's own credential has, and the flag says that is the one meant.
const scopeInput = (verb: 'grant' | 'revoke') =>
  z.object({
    name: agentName,
    schema_changes: z
      .literal(true)
      .describe(`${verb === 'grant' ? 'Grant' : 'Revoke'} schema changes, the only right an agent's own credential has`)
      .meta({ examples: [true] })
  });

async function changeScope(session: Session, name: string, verb: 'grant' | 'revoke', ctx: CommandContext) {
  let info: AgentInfo;
  try {
    info = await (verb === 'grant' ? grantSchemaChanges : revokeSchemaChanges)({ store: session.store, session: session.state, name });
  } catch (error) {
    agentError(error, ctx, name);
  }
  const changed = verb === 'grant' ? 'may now change the schema' : 'may no longer change the schema';
  return {
    data: info,
    id: name,
    text: info.state === 'unreadable' ? `${name}: ${info.problem}` : `${name} ${changed}.`,
    next:
      verb === 'grant'
        ? [
          ctx.next(['whoami', '--as', name], 'See that the agent may now change the schema'),
          ctx.next(['setup', 'agent', name], 'In the project of the agent: set up the host entries that can serve the change tools; it writes files, after its plan')
        ]
        : []
  };
}

const GrantInput = scopeInput('grant');

// A grant widens what the agent may do on the backend, so the person approves its plan.
const agentGrant: ChangeCommand<typeof GrantInput, unknown, Planned & { session: Session; granted?: AgentInfo }> = {
  name: 'agent grant',
  summary: 'Let an agent change the schema',
  effect: 'destructive',
  input: GrantInput,
  positionals: ['name'],
  examples: changeExamples('agent grant helper --schema-changes', { destructive: true }),
  plan(input, ctx) {
    personOnly(ctx, 'agent grant');
    const session = openStoredPersonSession(ctx, 'agent grant');
    const info = knownAgent(session, input.name, ctx);
    refuseUnusable(info, input.name, 'its grant cannot change here', ctx);
    const plane = controlPlane(session);
    const target = { kind: 'account', apiEndpoint: plane.endpoint, account: planAccount(session) } as const;
    if (info.schemaChanges) {
      return {
        plan: { title: `Agent ${input.name} may change the schema already`, message: `= ${input.name}  may change the schema already; nothing changes`, target },
        session,
        granted: info
      };
    }
    return {
      plan: {
        title: `Let agent ${input.name} change the schema`,
        message: [
          `~ ${input.name}  read only -> may change the schema`,
          `! ${SCHEMA_CHANGES_SCOPE}`,
          'Every host that runs it with --as gets this. An MCP entry with --read-only still only reads.'
        ].join('\n'),
        target
      },
      session
    };
  },
  apply: (input, { session, granted }, ctx) =>
    granted ? { data: granted, id: input.name, text: `${input.name} may change the schema already; nothing changed.` } : changeScope(session, input.name, 'grant', ctx)
};

const RevokeInput = scopeInput('revoke');

// A revoke only narrows what the agent may do, so it runs at once.
const agentRevoke: ImmediateCommand<typeof RevokeInput> = {
  name: 'agent revoke',
  summary: 'Stop an agent changing the schema',
  effect: 'write',
  immediate: true,
  input: RevokeInput,
  positionals: ['name'],
  examples: [{ command: `${CLI_NAME} agent revoke helper --schema-changes` }],
  run(input, ctx) {
    personOnly(ctx, 'agent revoke');
    return changeScope(openStoredPersonSession(ctx, 'agent revoke'), input.name, 'revoke', ctx);
  }
};

const RenewInput = z.object({ name: agentName, ...PASSWORD_STDIN, ...CODE_STDIN });

// A new key for the same principal: it widens nothing, but it revokes the old key and makes a secret, so the person approves it.
const agentRenew: ChangeCommand<typeof RenewInput, unknown, Planned & StoredCredentialUse & { session: Session; who: Owner }> = {
  name: 'agent renew',
  summary: 'Give an agent a new 30-day key',
  description:
    'Makes a new key for the same principal with a fresh sign-in, and revokes the old key and every access token minted with it. ' +
    'The agent keeps its name and its grants. Run it before or after the key ends. It asks for your password.',
  effect: 'write',
  input: RenewInput,
  positionals: ['name'],
  examples: changeExamples('agent renew helper', { secret: true }),
  plan(input, ctx) {
    personOnly(ctx, 'agent renew');
    const session = openStoredPersonSession(ctx, 'agent renew');
    const plane = controlPlane(session);
    const known = knownAgent(session, input.name, ctx);
    refuseUnusable(known, input.name, 'a new key would not make it usable', ctx);
    const who = owner(session);
    return {
      plan: {
        title: `Renew the key of agent ${input.name}`,
        message: [
          `~ ${input.name}  new 30-day key; the old key and its tokens end now`,
          ...planPairs([
            ['key', `the current one ${known.state === 'set-up-again' ? 'ended' : 'ends'} ${dayOf(known.keyExpiresAt)}`],
            ['may', `${mayWords(known.schemaChanges)} (unchanged)`],
            ['needs', PASSWORD_WORDS]
          ])
        ].join('\n'),
        target: { kind: 'account', apiEndpoint: plane.endpoint, account: planAccount(session) }
      },
      ...proofNeeds(input),
      sendsStoredCredential: false,
      session,
      who
    };
  },
  async apply(input, { session, who }, ctx) {
    let renewal: AgentRenewal;
    try {
      renewal = await withAgentSignIn(ctx, input, session, who, 'agent renew', (proof) => renewAgentKey({ store: session.store, session: session.state, ...proof, name: input.name, signal: ctx.signal }));
    } catch (error) {
      agentError(error, ctx, input.name);
    }
    const warning = revocationWarning(renewal.previousKey, `the agent "${input.name}"`);
    if (ctx.signal.aborted) {
      throw new CliError<CliCode>({
        code: 'interrupted',
        message: `The new key of the agent "${input.name}" was stored before the stop. ${warning ?? 'Its old key no longer works.'}`,
        exitCode: ExitCode.interrupted,
        details: { agent: input.name, stored: true, previousKey: renewal.previousKey }
      });
    }
    return {
      data: { ...renewal, owner: who },
      id: input.name,
      text: renewal.agent.state === 'unreadable'
        ? `Renewed the key of agent ${input.name}, but its entry cannot be read: ${renewal.agent.problem}`
        : `Renewed the key of agent ${input.name}. It ends ${dayOf(renewal.agent.keyExpiresAt)}.`,
      ...(warning ? { warnings: [warning] } : {}),
      next: [ctx.next(['whoami', '--as', input.name], 'Check the agent with its new key')]
    };
  }
};

const REMOVAL_TEXT: { [kind in AgentRemoval['kind']]: (name: string) => string } = {
  removed: (name) => `Deleted agent ${name}. Its key and tokens have ended.`,
  'already-gone': (name) => `The backend no longer had agent ${name}, so only its entry was removed.`,
  'entry-removed': (name) => `Removed only the entry of agent ${name}: its principal was not deleted.`,
  'entry-left': (name) => `Deleted agent ${name}: its key and tokens have ended, but its entry here could not be removed.`
};

/** What deleting an agent ends, by its state: only the backend that issued its key can delete its principal, and only a readable record names it. */
const deleted = (name: string) => ({ row: ['-', `agent ${name}`, 'its principal is deleted, so its key and tokens end now'], note: '! A host that runs it with --as stops working.' });
const REMOVAL_PLAN: { [state in AgentInfo['state']]: (name: string) => { row: string[]; note: string } } = {
  ready: deleted,
  'set-up-again': deleted,
  gone: (name) => ({ row: ['-', `agent ${name}`, 'only its entry goes: the backend no longer has it'], note: '! A host that runs it with --as stops working.' }),
  'issuer-mismatch': (name) => ({
    row: ['-', `agent ${name}`, 'only its entry goes: another backend issued its key, which works there until it ends'],
    note: `! To end the key now, delete the principal "${name}" in the app of that backend.`
  }),
  unreadable: (name) => ({
    row: ['-', `agent ${name}`, 'only its entry goes: its record cannot be read, so its principal is not deleted'],
    note: `! To end its key, delete the principal "${name}" in the app.`
  })
};

/** Whether the project file of `cwd` names the agent, which goes with it: a project file never names an agent that is gone. */
const boundHere = async (cwd: string, name: string): Promise<boolean> => {
  const bound = await boundAgent(cwd);
  return bound.status === 'valid' && bound.value === name;
};

const DeleteInput = z.object({ name: agentName });

const agentDelete: ChangeCommand<typeof DeleteInput, unknown, Planned & { session: Session }> = {
  name: 'agent delete',
  summary: 'Delete an agent and end its key',
  effect: 'destructive',
  input: DeleteInput,
  positionals: ['name'],
  examples: changeExamples('agent delete helper', { destructive: true }),
  async plan(input, ctx) {
    personOnly(ctx, 'agent delete');
    const session = openStoredPersonSession(ctx, 'agent delete');
    const plane = controlPlane(session);
    const unrecorded = await unrecordedAgent({ store: session.store, session: session.state, name: input.name }).catch((error: unknown) => agentError(error, ctx, input.name));
    if (unrecorded?.recordedUnder) {
      throw new CliError<CliCode>({
        code: 'not-found',
        message: `There is no agent named "${input.name}" under this context: the context "${unrecorded.recordedUnder}" of this computer records it and uses it.`,
        next: elsewhereSteps('not-found', ctx, input.name, unrecorded.recordedUnder),
        details: { agent: input.name, recordedUnder: unrecorded.recordedUnder }
      });
    }
    const { row, note } = unrecorded
      ? {
        row: ['-', `agent ${input.name}`, 'only on the backend: no record under this context, so its principal there is deleted'],
        note: '! Another computer or app may use it, and it stops working there. An add whose answer was lost also leaves such an agent.'
      }
      : REMOVAL_PLAN[knownAgent(session, input.name, ctx).state](input.name);
    const binding = (await boundHere(ctx.cwd, input.name)) ? [['-', PROJECT_FILE, `agent: ${input.name}`]] : [];
    const message = [
      ...alignColumns([row, ...binding]),
      note,
      ...hostFilesRunning(ctx.cwd, input.name).map((file) => `! Here ${file} still runs it: take its "${SERVER}" server out by hand.`)
    ];
    return {
      plan: {
        title: `Delete agent ${input.name}`,
        message: message.join('\n'),
        target: { kind: 'account', apiEndpoint: plane.endpoint, account: planAccount(session) }
      },
      session
    };
  },
  async apply(input, { session }, ctx) {
    let removal: AgentRemoval;
    try {
      removal = await removeAgent({ store: session.store, session: session.state, name: input.name });
    } catch (error) {
      agentError(error, ctx, input.name);
    }
    const unbound = await boundHere(ctx.cwd, input.name);
    if (unbound) await updateProjectFile(ctx.cwd, ({ agent: _agent, ...file }) => file);
    const text = [REMOVAL_TEXT[removal.kind](input.name), ...(unbound ? [`- ${PROJECT_FILE}  agent: ${input.name}`] : [])].join('\n');
    const warnings = [
      ...(removal.kind === 'entry-left' || removal.kind === 'entry-removed' ? [removal.problem] : []),
      ...hostFilesRunning(ctx.cwd, input.name).map((file) => `${file} still runs agent ${input.name}, which is deleted: take its "${SERVER}" server out by hand.`)
    ];
    return {
      data: removal,
      id: input.name,
      text,
      ...(warnings.length ? { warnings } : {}),
      ...(removal.kind === 'entry-left' ? { next: [ctx.next(['agent', 'delete', input.name, '--yes'], 'Remove the entry that is left')] } : {})
    };
  }
};

export const agentCommands = [agentList, agentAdd, agentRenew, agentGrant, agentRevoke, agentDelete];

import { CliError, type CommandContext, type CommandExample, ExitCode, isCliError, type NextStep, type NextWord, type StepOptions, visibleText } from '@agentic-kit/command';
import {
  answerText,
  classifyBackendErrors,
  configureHost,
  type DatabaseProbe,
  type HttpGraphQLResponse,
  probeBoundDatabase,
  probeDatabaseSchemas,
  probeEndpointAnswer,
  projectBindingFromFile,
  type ProjectFile,
  type ProvisionStage,
  readProjectFile,
  type TenantEndpoint,
  transportFailure,
  type UnansweredEndpoint
} from '@agentic-kit/db-tools';
import type { PlanAccount, ToolFailure, ToolFailureCode } from '@agentic-kit/harness';
import {
  AGENT_NAME_RULE,
  agentSession,
  type AgentUnusableReason,
  type BackendConfig,
  checkAgentName,
  checkContextName,
  clearSignInChallenge,
  type CodeMethod,
  type ConfigStore,
  confirmEmail,
  CONTEXT_NAME_MAX,
  CONTEXT_NAME_PATTERN,
  CONTEXT_NAME_RULE,
  ContextNameError,
  type CredentialCheck,
  currentContextName,
  type Endpoint,
  type KeyRevocation,
  listBackends,
  loadSignInChallenge,
  openStore,
  parseConfirmationLink,
  parseInviteLink,
  type PersonSession,
  type Plane,
  PLANES,
  OPTIONAL_PLATFORM_PLANES,
  resendConfirmation,
  type ResolvedAgentSession,
  resolveSession,
  saveSignInChallenge,
  SecondFactorRequired,
  sessionProblem,
  sessionToolsHost,
  SignInError,
  type SignInErrorKind,
  type SignInProof,
  signUp,
  stashBaseDir,
  StoreUnusableError,
  verifySession
} from '@agentic-kit/session';
import path from 'path';
import type { Writable } from 'stream';
import { z } from 'zod';

import type { CliCode } from './errors';
import { sdk, sendTyped, type TypedRequest } from './typed';

export const CLI_NAME = 'constructive';

/**
 * The examples of a change, in the order every change page teaches them: see the plan, apply that plan, and once the
 * script form, which applies whatever the plan is without showing it. `words` follow the CLI name; `secret` pipes in
 * the person's password, which the change needs to apply; `scriptNote` adds what the script form does next.
 */
export function changeExamples(words: string, options: { plan?: string; secret?: boolean; scriptNote?: string; destructive?: boolean } = {}): CommandExample[] {
  if (options.destructive) {
    return [
      { command: `${CLI_NAME} ${words} --dry-run`, description: options.plan ?? 'See the plan; nothing changes' },
      {
        command: `${CLI_NAME} ${words}`,
        description: `In your own terminal: review the plan and confirm interactively (destructive changes cannot use --yes or --approve non-interactively)${options.scriptNote ? `; ${options.scriptNote}` : ''}`
      }
    ];
  }
  const pipe = options.secret ? 'printf %s "$PASSWORD" | ' : '';
  const stdin = options.secret ? ' --password-stdin' : '';
  return [
    { command: `${CLI_NAME} ${words} --dry-run`, description: options.plan ?? 'See the plan; nothing changes' },
    { command: `${pipe}${CLI_NAME} ${words} --approve "$PLAN_ID"${stdin}`, description: 'Apply that plan: PLAN_ID is the planId the dry run gave, also in its next step' },
    { command: `${pipe}${CLI_NAME} ${words} --yes${stdin}`, description: `From a script: apply it without showing a plan to anyone${options.scriptNote ? `; ${options.scriptNote}` : ''}` }
  ];
}

const SIGN_IN_HINT = `Run \`${CLI_NAME} login\` to sign in.`;

/** What signs in to the app of the bound database, which the record commands and the owner's commands act as. */
export const APP_SIGN_IN_HINT =
  `The app needs the person's own sign-in: \`${CLI_NAME} app login --email <email>\` with their email and password (for a database they created, those of their account), or \`${CLI_NAME} app login --browser\` for Google/SSO database owners. ` +
  'Only the person has their password or browser session: they run it in their own terminal, or name the variable or file that holds the password for --password-stdin.';

/** The condition of the app sign-in step on a run that cannot prompt. */
const PERSON_SIGNS_IN =
  "Only with the person's own password: they run it in their own terminal, which asks for it, or name the variable or file that holds it for --password-stdin";

/** The condition of a step that acts as the app sign-in while there is none. */
export const AFTER_APP_SIGN_IN = 'Only once the person is signed in to the app, with the app login step';

/** The step that signs the person in to the app of this directory: their own email and password, which only they give. */
export function appSignInStep(ctx: CommandContext, email: string | undefined, why: string): NextStep {
  // Hand off the interactive form (never --password-stdin) so a person running it at their own terminal is prompted cleanly.
  const step = ctx.next(['app', 'login', '--email', email ?? placeholder('email')], why, AS_PERSON);
  return ctx.interactive
    ? step
    : { ...step, when: `${PERSON_SIGNS_IN} (run in ${ctx.cwd})` };
}

/** The step that signs the database owner in to the app of this directory through their browser (Google/SSO). */
export function appBrowserSignInStep(ctx: CommandContext, why: string): NextStep {
  const step = ctx.next(['app', 'login', '--browser'], why, AS_PERSON);
  return ctx.interactive
    ? step
    : { ...step, when: `Only in the person's own terminal: browser sign-in opens their system browser (run in ${ctx.cwd})` };
}

/** Both app sign-in paths: email/password first, then browser SSO for Google/SSO database owners. */
export function appSignInSteps(ctx: CommandContext, email: string | undefined, passwordWhy: string, browserWhy?: string): NextStep[] {
  return [
    appSignInStep(ctx, email, passwordWhy),
    appBrowserSignInStep(ctx, browserWhy ?? 'Or sign in to the app as its database owner through your browser (for Google/SSO accounts)')
  ];
}

/** How a person tests the rules of a table for real, in the words explain_access ends with. */
const TEST_RULES_HINT =
  'Test these rules for real as two users of the app, trying the table as each in turn: with the person\'s own app sign-in as the owner (app login), ' +
  `\`${CLI_NAME} app members add <email> --save-password "$HOME"/test-user.pw\` makes one and mails its invite, the same command with --invite-stdin and the link of that email on stdin sets its password, and \`cat "$HOME"/test-user.pw | ${CLI_NAME} app login --email <email> --password-stdin\` signs in to the app as it.`;

/** What gives an agent a usable key again, as the person. */
const agentRenewHint = (agent: string): string => `Renew the key of the agent as the person signed in: \`${CLI_NAME} agent renew ${agent}\`, without --as.`;

/**
 * What to do when the backend refused an agent's access token: true before the run knows why, since a new token fixes
 * a token that was refused, and only a refused key needs the person.
 */
const agentCheckHint = (agent: string): string => `\`${CLI_NAME} whoami --as ${agent}\` says whether the agent can act, and what fixes it.`;

type Refused = { kind: 'invalid-override' } | { kind: 'conflict' };

/** The states of a person's session, and of an agent's under `--as`; `openSession` turns a wrong environment and a conflict into an error first. */
export type SessionState = PersonState | Exclude<ResolvedAgentSession, Refused>;

/** The states of a person's session. */
export type PersonState = Exclude<PersonSession, Refused>;

/** A next step that runs another command (`ctx.next`): each word a stored or given value becomes stays one argv word. */
export type NextBuilder = (words: readonly NextWord[], why: string, options?: StepOptions) => NextStep;

/** A step that acts as the person: the layer carries `--as` into every step, so this one leaves it out and keeps `--context` and `--cwd`. */
export const AS_PERSON: StepOptions = { drop: ['--as'] };

/** Why an agent cannot act, as the steps that fix it differ: its key ended or was refused, its backend changed, or no token could be minted for a moment. */
type AgentTrouble = 'renew' | 'set-up-again' | 'retry';

/** The steps, as the person, that let an agent act again: a new key, or for a backend that changed a new agent; a mint that failed for a moment has none. */
function agentSteps(next: NextBuilder, agent: string, trouble: AgentTrouble, interactive: boolean): NextStep[] {
  switch (trouble) {
  case 'renew':
    return [next(['agent', 'renew', agent, ...passwordWords(interactive)], 'Renew its key as the person: the agent keeps its principal and what it may do', AS_PERSON)];
  case 'set-up-again':
    return [
      next(['agent', 'delete', agent], 'Delete the agent as the person: its principal goes, and with it its key', AS_PERSON),
      next(['agent', 'add', agent, ...passwordWords(interactive)], 'Add it again as the person, for the backend of this context', AS_PERSON)
    ];
  case 'retry':
    return [];
  }
}

const TROUBLE: Record<AgentUnusableReason, AgentTrouble> = {
  'not-found': 'set-up-again',
  'issuer-mismatch': 'set-up-again',
  'set-up-again': 'renew',
  gone: 'set-up-again',
  unreadable: 'set-up-again',
  'mint-failed': 'retry'
};

/**
 * The stash, the backend context a command acts on (`--context`, else the
 * active one; null when none is chosen), the session resolved once from both
 * and the environment, and the builder of its next steps.
 */
export interface Session {
  store: ConfigStore;
  context: string | null;
  /** The context `--context` names; undefined when the run takes the active one or the environment. */
  namedContext: string | undefined;
  env: NodeJS.ProcessEnv;
  state: SessionState;
  next: NextBuilder;
  /** The agent `--as` names, whose credential the command uses; null for the person. */
  agent: string | null;
  /** The run can prompt, so a step to a command that needs the person's password leaves --password-stdin out. */
  interactive: boolean;
}

/** The person's session: what the commands that act only as the person work with. */
export interface PersonSessionHandle extends Omit<Session, 'state' | 'agent'> {
  state: PersonState;
  agent: null;
}

const placeholder = (name: string): NextWord => ({ placeholder: name });

function invalidOverride(variable: string, problem: string, fix: string): CliError {
  return new CliError<CliCode>({ code: 'invalid-override', message: problem, hint: fix, exitCode: ExitCode.usage, details: { variable } });
}

/**
 * The shared store under `CONSTRUCTIVE_STASH_DIR`, or the home directory. A directory of the store that cannot be made
 * is `invalid-override` when the variable chose it; that, or a damaged file, is `store-unusable` otherwise.
 */
export function openCliStore(ctx: CommandContext): ConfigStore {
  const { env } = ctx;
  try {
    return openStore(stashBaseDir(env));
  } catch (error) {
    if (error instanceof StoreUnusableError) {
      if (error.kind === 'directory' && env.CONSTRUCTIVE_STASH_DIR !== undefined) throw invalidOverride('CONSTRUCTIVE_STASH_DIR', error.problem, error.fix);
      throw new CliError<CliCode>({
        code: 'store-unusable',
        message: error.problem,
        hint: error.fix,
        details: { path: error.path },
        next: error.kind === 'file' ? [ctx.next(['login', '--email', placeholder('email'), '--password-stdin'], 'Sign in again, once the damaged file is moved away')] : []
      });
    }
    if (env.CONSTRUCTIVE_STASH_DIR !== '') throw error;
    throw invalidOverride('CONSTRUCTIVE_STASH_DIR', (error as Error).message, 'Set CONSTRUCTIVE_STASH_DIR to a directory, or unset it.');
  }
}

/** The name `--as` gives, checked like a context name, or undefined for the person. */
function namedAgent(ctx: CommandContext): string | undefined {
  const named = ctx.globals.as as string | undefined;
  if (named === undefined) return undefined;
  try {
    return checkAgentName(named);
  } catch (error) {
    throw new CliError<CliCode>({ code: 'invalid-input', message: (error as Error).message, exitCode: ExitCode.usage, details: { flag: '--as' } });
  }
}

/**
 * Refuses `--as` on a command no agent runs: it signs the person in or out, manages contexts or agents, or, with
 * `does`, does what it says, such as signing in a user of an app.
 */
export function personOnly(ctx: CommandContext, command: string, does = 'acts as the person who is signed in, never as an agent'): void {
  if (ctx.globals.as === undefined) return;
  throw new CliError<CliCode>({
    code: 'invalid-input',
    message: `${CLI_NAME} ${command} ${does}, so it takes no --as.`,
    hint: 'Run it without --as.',
    exitCode: ExitCode.usage,
    details: { flag: '--as' }
  });
}

/**
 * The session a command acts on: the person's (`--context`, else the active
 * context, or the environment), or under `--as` the agent's, through
 * `agentSession`, which mints a short access token with the agent's key when
 * the cached one is near its end.
 */
export async function openSession(ctx: CommandContext): Promise<Session> {
  const agent = namedAgent(ctx);
  if (agent === undefined) return openPersonSession(ctx);
  const { env } = ctx;
  const store = openCliStore(ctx);
  const named = knownContext(ctx, store);
  const state = await agentSession({ store, name: agent, context: named, env });
  if (state.kind === 'invalid-override') throw invalidOverride(state.variable, state.problem, state.fix);
  if (state.kind === 'conflict') {
    throw new CliError<CliCode>({ code: 'agent-conflict', message: state.problem, hint: state.fix, exitCode: ExitCode.usage, details: { flag: '--as', variable: state.variable } });
  }
  if (state.kind === 'agent-unusable' && state.reason === 'not-found') {
    throw new CliError<CliCode>({
      code: 'unknown-agent',
      message: state.problem,
      hint: state.fix,
      exitCode: ExitCode.usage,
      details: { flag: '--as', agent }
    });
  }
  return { store, context: named ?? currentContextName(store) ?? null, namedContext: named, env, state, next: (words, why, options) => ctx.next(words, why, options), agent, interactive: ctx.interactive };
}

/** The context `--context` names, which must exist; undefined for the active one. */
export function knownContext(ctx: CommandContext, store: ConfigStore): string | undefined {
  const raw = ctx.globals.context as string | undefined;
  if (raw === undefined) return undefined;
  let named: string;
  try {
    named = checkContextName(raw);
  } catch (error) {
    if (!(error instanceof ContextNameError)) throw error;
    throw new CliError<CliCode>({ code: 'invalid-input', message: error.message, exitCode: ExitCode.usage, details: { flag: '--context' } });
  }
  if (!store.loadContext(named)) {
    const known = listBackends(store).map((context) => context.name);
    throw new CliError<CliCode>({
      code: 'unknown-context',
      message: `--context names "${named}", but there is no backend context with that name. Known contexts: ${known.join(', ') || '(none)'}.`,
      hint: 'Pass one of the known names, or add the backend with context add.',
      next: [ctx.next(['context', 'list'], 'List the contexts')],
      exitCode: ExitCode.usage
    });
  }
  return named;
}

/** The person's session, never an agent's: for the commands that act as the person, and for a sign-in step. */
export function openPersonSession(ctx: CommandContext): PersonSessionHandle {
  const { env } = ctx;
  const store = openCliStore(ctx);
  const named = knownContext(ctx, store);
  const state = resolveSession({ context: named, env, store });
  if (state.kind === 'invalid-override') throw invalidOverride(state.variable, state.problem, state.fix);
  if (state.kind === 'conflict') {
    throw new CliError<CliCode>({
      code: 'context-conflict',
      message: state.problem,
      hint: state.fix,
      exitCode: ExitCode.usage,
      details: { flag: '--context', variable: state.variable }
    });
  }
  return {
    store,
    // The context the session was resolved from: none for a sign-in from the environment.
    context: state.context,
    namedContext: named,
    env,
    state,
    next: (words, why, options) => ctx.next(words, why, options),
    agent: null,
    interactive: ctx.interactive
  };
}

/**
 * The person's stored sign-in, which agents are filed under, for the commands that add, change or set up an agent. A
 * sign-in from the environment has no stored context, so such a command stops in its plan, before anything is approved.
 */
export function openStoredPersonSession(ctx: CommandContext, command: string): PersonSessionHandle {
  const session = openPersonSession(ctx);
  const { state } = session;
  if ((state.kind === 'signed-in' || state.kind === 'signed-out') && state.source === 'env') {
    throw new CliError<CliCode>({
      code: 'not-a-person',
      message: `${CLI_NAME} ${command} files the agent under the person's stored sign-in, and this run signs in from the environment (the CONSTRUCTIVE_* variables), so there is no stored context to file it under.`,
      hint: 'Unset the CONSTRUCTIVE_* credential and endpoint variables, sign in with login, then retry.',
      exitCode: ExitCode.usage
    });
  }
  if (state.kind !== 'signed-in') throw signedOutError(session);
  return session;
}

const PLANE_FLAG: Record<Exclude<Plane, 'api'>, string> = {
  auth: '--auth-endpoint',
  modules: '--modules-endpoint',
  agent: '--agent-endpoint',
  compute: '--compute-endpoint'
};

/**
 * The step that makes an incomplete or invalid context usable: `context add` under the same name, keeping every plane
 * it has but the `invalid` one, and a placeholder for each missing endpoint.
 * Without a stored api endpoint, removing it is the only fix.
 */
export function repairStep(store: ConfigStore, name: string, next: NextBuilder, invalid?: Plane): NextStep {
  const targets = store.loadContext(name)?.targets;
  const api = targets?.api?.endpoint;
  if (!api) return next(['context', 'remove', name], 'The context has no api endpoint to repair it from');
  const why = invalid ? `The ${invalid} endpoint of the context cannot be used; this rewrites every plane` : 'The context lacks a plane; this rewrites them all';
  const flags = PLANES.filter((plane): plane is Exclude<Plane, 'api'> => plane !== 'api').flatMap((plane): NextWord[] => {
    if (plane === invalid) return [PLANE_FLAG[plane], placeholder('url')];
    return [PLANE_FLAG[plane], targets?.[plane]?.endpoint ?? placeholder('url')];
  });
  for (const plane of OPTIONAL_PLATFORM_PLANES) if (targets?.[plane]?.endpoint) flags.push(`--${plane}-endpoint`, targets[plane].endpoint);
  if (targets?.site?.endpoint) flags.push('--site-origin', targets.site.endpoint);
  return next(['context', 'add', invalid === 'api' ? placeholder('url') : api, '--name', name, ...flags], why);
}

/** What happened to the API key of a removed session, in words. */
export const KEY_TEXT: Record<KeyRevocation['kind'], string> = {
  revoked: 'the API key is revoked',
  'already-ended': 'the API key had been revoked or had ended already',
  absent: 'it had no API key',
  failed: 'the API key could not be revoked'
};

/** The warning for a key that could not be revoked: it stays valid until it expires. */
export function revocationWarning(key: KeyRevocation, whose: string): string | undefined {
  return key.kind === 'failed' ? `The API key ${key.keyId} of ${whose} could not be revoked (${key.reason}), so it stays valid until it expires.` : undefined;
}

export function planeList(missing: readonly Plane[]): string {
  return `${missing.join(', ')} endpoint${missing.length > 1 ? 's' : ''}`;
}

function incompleteBackendError(session: Session, context: string, missing: readonly Plane[]): CliError {
  return new CliError<CliCode>({
    code: 'incomplete-backend',
    message: `The backend context "${context}" lacks the ${planeList(missing)}, so the command cannot reach that backend. Another app may have written it with fewer planes.`,
    hint: 'Store every plane of the context again; no plane is filled in on its own.',
    next: [repairStep(session.store, context, session.next)]
  });
}

function invalidBackendError(session: Session, context: string, plane: Plane, problem: string): CliError {
  return new CliError<CliCode>({
    code: 'invalid-backend',
    message: `The backend context "${context}" cannot be used, so nothing was sent to it: ${problem}`,
    hint: `Store the context again with a usable ${plane} endpoint.`,
    next: [repairStep(session.store, context, session.next, plane)]
  });
}

/**
 * Points the database tools at the session's context, so a tool acts on the
 * same backend and account as the command. Fails with `incomplete-backend`
 * when the context lacks a plane, and `invalid-backend` when one cannot be used.
 * `stderr` gets a line for each stage a provision waits in.
 */
export function bindTools(session: Session, stderr?: Writable): void {
  if (session.state.kind === 'incomplete-backend') throw incompleteBackendError(session, session.state.context, session.state.missing);
  if (session.state.kind === 'invalid-backend') throw invalidBackendError(session, session.state.context, session.state.plane, session.state.problem);
  configureTools(session, stderr);
}

/** What a provision waits for, by its stage: one plain line each, so a slow provision never looks like a hung one. */
const PROVISION_STAGE: Record<ProvisionStage, (database: string) => string> = {
  queued: (database) => `Waiting for the backend to start creating the database ${database}.`,
  provisioning: (database) => `The backend is creating the database ${database}. This can take a minute.`,
  'owner-setup': (database) => `The database ${database} exists. The backend is setting up its owner.`,
  routing: (database) => `The database ${database} is set up. Waiting for its hosts to answer.`
};

/**
 * `bindTools` without the plane check, for a command that reports the state rather than acting on it. The CLI never
 * prepares an app in the project, so a new database comes with no clone and no install.
 */
export function configureTools(session: Session, stderr?: Writable): void {
  configureHost({
    ...(stderr ? { provisionProgress: (database: string, stage: ProvisionStage) => stderr.write(`${visibleText(PROVISION_STAGE[stage](database))}\n`) } : {}),
    ...sessionToolsHost({
      signInHint: session.agent ? agentCheckHint(session.agent) : SIGN_IN_HINT,
      appSignInHint: session.agent
        ? `An agent (--as ${session.agent}) has no app sign-in of its own, and the CLI does not lend the person's app sign-in to an agent. Run without --as as the person.`
        : APP_SIGN_IN_HINT,
      ...(session.namedContext ? { context: session.namedContext } : {}),
      env: session.env,
      ...(session.agent ? { agent: session.agent } : {})
    }),
    prewarmApp: false,
    testRulesHint: TEST_RULES_HINT,
    endpointMissingHint: `Run \`${CLI_NAME} db use <database> --yes\` to bind this directory to the database again.`,
    reprovisionHint:
      `Run \`${CLI_NAME} db recreate <name>\` to bind this directory to a new database. ` +
      'The old database is kept; the new one starts with no tables and no records.'
  });
}

export interface ActiveBackend extends BackendConfig {
  source: 'context' | 'environment';
}

/** The backend the session talks to, or null when it has none it can use. A session another backend issued keeps the context's backend. */
export function activeBackend(session: Session): ActiveBackend | null {
  const { state } = session;
  if (state.kind !== 'signed-in' && state.kind !== 'signed-out' && state.kind !== 'issuer-mismatch') return null;
  return { source: state.source === 'env' ? 'environment' : 'context', ...state.backend };
}

export interface Credential {
  kind: 'api-key' | 'access-token';
  source: 'session' | 'environment' | 'agent';
  expiresAt?: string;
}

export interface ActiveAccount {
  userId: string;
  /** Unknown for an account given through the environment. */
  email?: string;
  credential: Credential;
}

/** The signed-in account, from the same resolution as `activeBackend`. */
export function activeAccount(session: Session): ActiveAccount | null {
  const { state } = session;
  if (state.kind !== 'signed-in') return null;
  const { account } = state;
  const kind = account.key.kind === 'active' ? 'api-key' : 'access-token';
  const expiresAt = account.key.kind === 'active' ? account.key.expiresAt : account.accessTokenExpiresAt;
  return {
    userId: account.userId,
    ...(account.email ? { email: account.email } : {}),
    credential: {
      kind,
      source: state.source === 'env' ? 'environment' : state.source === 'agent' ? 'agent' : 'session',
      ...(expiresAt ? { expiresAt } : {})
    }
  };
}

/** The account a plan names: the person, and under --as the agent that makes the change for them. */
export function planAccount(session: Session): PlanAccount {
  const account = activeAccount(session);
  const { state } = session;
  return {
    userId: account?.userId ?? controlPlane(session).userId,
    ...(account?.email ? { email: account.email } : {}),
    ...(state.kind === 'signed-in' && state.source === 'agent' ? { agent: { name: state.agent.name, principalId: state.agent.principalId } } : {})
  };
}

const CONFIGURE_BACKEND = (next: NextBuilder): NextStep =>
  next(['context', 'add', '--help'], 'Configure a backend with its exact published endpoint URLs');

/**
 * The steps that give the session a usable credential. Under `--as` they act
 * as the person, so they leave `--as` out: renew the agent's key, set the agent
 * up again, or choose or repair the backend first. A mint that failed for a
 * moment has none: retry.
 */
export function signInSteps(session: Session): NextStep[] {
  const { state } = session;
  if (session.agent) {
    if (state.kind === 'agent-unusable') return agentSteps(session.next, session.agent, TROUBLE[state.reason], session.interactive);
    // A minted token the backend refused: the agent was deleted, or its key revoked.
    if (state.kind === 'signed-in') return agentSteps(session.next, session.agent, 'renew', session.interactive);
    // No backend or an incomplete one: the person chooses or repairs it first.
    const person: NextBuilder = (words, why) => session.next(words, why, AS_PERSON);
    return signInSteps({ ...session, agent: null, next: person });
  }
  switch (state.kind) {
  case 'incomplete-backend':
    return [repairStep(session.store, state.context, session.next)];
  case 'invalid-backend':
    return [repairStep(session.store, state.context, session.next, state.plane)];
  case 'no-backend':
    return [
      CONFIGURE_BACKEND(session.next),
      session.next(['env', 'set', placeholder('name')], 'Or select a configured backend environment')
    ];
  case 'issuer-mismatch':
  case 'signed-out':
  case 'signed-in':
    // The layer repeats a --context of this run in every step, and login signs in to the context the run resolved.
    return [
      session.next(['login', '--email', placeholder('email'), ...passwordWords(session.interactive)], 'Sign in'),
      session.next(['login', '--browser'], 'Or sign in through your browser (for example with Google)', AS_PERSON)
    ];
  case 'agent-unusable':
    return [];
  default: {
    const unknown: never = state;
    throw new Error(`Unknown session state ${JSON.stringify(unknown)}.`);
  }
  }
}

type UnusableAgent = Extract<SessionState, { kind: 'agent-unusable' }>;

/**
 * An agent that cannot act: what is wrong and its fix, from the session package. A mint that failed is a safe retry
 * (exit 1, no step), since the key is unchanged; every other reason is exit 4 with the steps the person takes.
 */
function agentUnusableError(session: Session, state: UnusableAgent): CliError {
  const next = signInSteps(session);
  const retry = TROUBLE[state.reason] === 'retry';
  return new CliError<CliCode>({
    code: 'agent-unusable',
    message: state.problem,
    hint: state.fix,
    ...(next.length ? { next } : {}),
    exitCode: retry ? ExitCode.failure : ExitCode.signInRequired,
    ...(retry ? { retryable: true } : {}),
    details: { agent: state.agent, reason: state.reason }
  });
}

/** The agent's state when the backend refused a newly minted token too: the person renews its key. */
function refusedAgain(session: Session): Session {
  const agent = session.agent ?? '';
  const state: UnusableAgent = {
    kind: 'agent-unusable',
    context: session.context ?? '',
    agent,
    reason: 'set-up-again',
    problem: `The backend refused a newly minted access token of the agent "${agent}" too, so the agent cannot act.`,
    fix: agentRenewHint(agent)
  };
  return { ...session, state };
}

/** What a step that the backend refused under --as came to: `R` is the outcome that is the refusal. */
export type AgentStep<T, R extends T> =
  | { kind: 'done'; outcome: T }
  | { kind: 'not-run-again'; refused: R }
  | { kind: 'unusable'; refused: R; session: Session };

export interface StepRun<T, R extends T> {
  /** Whether the step may run once more with the new token: true for one that changes nothing, a read or a plan. */
  again: boolean;
  /** Runs the step; once more, with the session of the new token. */
  run(renewed?: Session): Promise<T>;
  /** Whether an outcome is the backend refusing the agent's access token as signed out. */
  refused(outcome: T): outcome is R;
}

/**
 * The one place where a refused agent token gets one new token, for the commands and the MCP tools alike. Under --as,
 * when the backend refused the agent's access token as signed out, the cached token is dropped and one is minted from
 * the key (or the one another process cached meanwhile is used). A step that changes nothing then runs once more. A
 * change does not run again by itself, since a later request of it may be the one refused after earlier ones applied.
 * No new token, or a refusal of the new one too, is an agent the person makes usable again.
 */
export async function agentStep<T, R extends T>(ctx: CommandContext, step: StepRun<T, R> & { again: true }): Promise<Exclude<AgentStep<T, R>, { kind: 'not-run-again' }>>;
export async function agentStep<T, R extends T>(ctx: CommandContext, step: StepRun<T, R>): Promise<AgentStep<T, R>>;
export async function agentStep<T, R extends T>(ctx: CommandContext, step: StepRun<T, R>): Promise<AgentStep<T, R>> {
  const first = await step.run();
  if (ctx.globals.as === undefined || !step.refused(first)) return { kind: 'done', outcome: first };
  const session = await openSession(ctx);
  const { state } = session;
  if (state.kind !== 'signed-in') return { kind: 'done', outcome: first };
  const reminted = await agentSession({ store: session.store, name: session.agent, context: state.context, env: session.env, rejectedToken: state.account.accessToken });
  if (reminted.kind === 'invalid-override' || reminted.kind === 'conflict') return { kind: 'done', outcome: first };
  const renewed: Session = { ...session, state: reminted };
  if (reminted.kind !== 'signed-in') return { kind: 'unusable', refused: first, session: renewed };
  if (!step.again) return { kind: 'not-run-again', refused: first };
  const again = await step.run(renewed);
  return step.refused(again) ? { kind: 'unusable', refused: again, session: refusedAgain(renewed) } : { kind: 'done', outcome: again };
}

type Checked = { session: Session; check: CredentialCheck | null };

/**
 * What the backend says of the credential, and the session it says it of. Under --as, a token it refuses gets one new
 * token and one more check (`agentStep`); no new token, or a second refusal, is the agent's session with no check.
 */
export async function checkedCredential(ctx: CommandContext, opened: Session): Promise<Checked> {
  const checked = async (session: Session): Promise<Checked> => ({ session, check: session.state.kind === 'signed-in' ? await verifySession(session.state) : null });
  const rejected = (outcome: Checked): outcome is Checked & { check: Extract<CredentialCheck, { kind: 'rejected' }> } => outcome.check?.kind === 'rejected';
  const step = await agentStep(ctx, { again: true, run: (renewed) => checked(renewed ?? opened), refused: rejected });
  return step.kind === 'done' ? step.outcome : { session: step.session, check: null };
}

/**
 * What is known of a stored credential the backend rejected, from its end date: one that has not ended was revoked, or
 * signed out from another computer or the app.
 */
export function rejectedWords(session: Session): string {
  const expiresAt = activeAccount(session)?.credential.expiresAt;
  const ends = expiresAt ? Date.parse(expiresAt) : Number.NaN;
  if (!expiresAt || Number.isNaN(ends)) return 'The backend rejected the stored credential: it was revoked, signed out from another computer or the app, or it ended.';
  if (ends <= Date.now()) return `The stored credential ended on ${dayOf(expiresAt)}, so the backend rejected it.`;
  return `The backend rejected the stored credential, which has not reached its end date (${dayOf(expiresAt)}): it was revoked, or signed out from another computer or the app.`;
}

/** A stored credential the backend rejected: the person signs in again; an agent's key is renewed. */
export function rejectedError(session: Session, check: Extract<CredentialCheck, { kind: 'rejected' }>): CliError {
  return new CliError<CliCode>({
    code: session.agent ? 'agent-unusable' : 'signed-out',
    message: session.agent
      ? `The backend rejected the access token of the agent "${session.agent}" (${check.reason}): the agent was deleted, or its key was revoked.`
      : `${rejectedWords(session)} Commands that need it fail until you sign in again.`,
    hint: session.agent ? `Renew its key as the person with "${CLI_NAME} agent renew ${session.agent}", or add the agent again if it was deleted.` : 'Sign in again.',
    next: signInSteps(session),
    exitCode: ExitCode.signInRequired,
    ...(check.code ? { details: { serverCode: check.code } } : {})
  });
}

/**
 * The planned state of a change whose apply never sends the stored credential: it signs in afresh with the person's
 * password, sends the app's own sign-in, or sends nothing to the backend. A rejected stored credential does not stop it.
 */
export type StoredCredentialUse = { sendsStoredCredential?: false };

/**
 * Stops a change when the backend rejects the credential of the run, by the check of `whoami`, or when the agent of
 * --as got no new token for the one it refused, so no one is asked to approve a change that cannot run. No credential,
 * or no answer, lets the change go on: its own requests then say what is wrong.
 */
export async function refuseRejectedCredential(ctx: CommandContext): Promise<Session> {
  const { session, check } = await checkedCredential(ctx, await openSession(ctx));
  if (check?.kind === 'rejected') throw rejectedError(session, check);
  if (session.state.kind === 'agent-unusable') throw agentUnusableError(session, session.state);
  return session;
}

/** What follows a change refused under --as once a new token was minted, in place of advice to renew the key. */
export const newTokenWords = (agent: string): string =>
  `The backend refused the access token of the agent "${agent}", so a new one was minted; the change was not made again by itself.`;

function renewedChangeError(ctx: CommandContext, error: CliError): CliError {
  const why = ctx.approve !== undefined
    ? 'Run it again with the new token: it keeps --approve, so it makes the change only while its plan is the same'
    : ctx.yes
      ? 'Run it again with the new token: it keeps --yes, as given, so it makes the change without stopping at its plan'
      : 'Run it again with the new token: it makes its plan again and stops there until it is approved';
  return new CliError<CliCode>({
    code: 'signed-out',
    message: `${error.message} ${newTokenWords(String(ctx.globals.as))}`,
    hint: 'Run the same command again: it makes its plan again with the new token. Part of the change may already have been made, so read the state first.',
    exitCode: ExitCode.failure,
    retryable: true,
    next: [ctx.followUp([], { why })],
    ...(error.details === undefined ? {} : { details: error.details })
  });
}

type Settled<T> = { value: T } | { error: unknown };
type SignedOut = { error: CliError };

async function settle<T>(run: () => Promise<T>): Promise<Settled<T>> {
  try {
    return { value: await run() };
  } catch (error) {
    return { error };
  }
}

const signedOut = <T>(outcome: Settled<T>): outcome is SignedOut & Settled<T> => 'error' in outcome && isCliError(outcome.error) && outcome.error.code === 'signed-out';

/** One step of a command (a read, a plan, an apply, a change that runs at once) through `agentStep`; `again` for a read or a plan. */
export async function retryRejectedAgent<T>(ctx: CommandContext, again: boolean, run: () => Promise<T>): Promise<T> {
  const step = await agentStep(ctx, { again, run: () => settle(run), refused: signedOut });
  switch (step.kind) {
  case 'done':
    if ('error' in step.outcome) throw again ? step.outcome.error : await agentRefusal(ctx, step.outcome.error);
    return step.outcome.value;
  case 'not-run-again':
    throw renewedChangeError(ctx, step.refused.error);
  case 'unusable':
    throw signedOutError(step.session);
  }
}

/**
 * A change the backend refused under --as, from an agent that may not change the schema: the error says that is the
 * cause, and gives the person the grant. Any other error stays as it is.
 */
async function agentRefusal(ctx: CommandContext, error: unknown): Promise<unknown> {
  if (ctx.globals.as === undefined || !isCliError(error) || error.code !== 'permission-denied') return error;
  const { state } = await openSession(ctx);
  if (state.kind !== 'signed-in' || state.source !== 'agent' || state.agent.schemaChanges) return error;
  const { name } = state.agent;
  return new CliError<CliCode>({
    code: 'permission-denied',
    message: error.message,
    cause: `The agent ${name} may not change the schema.`,
    hint: `The person can allow it: ${CLI_NAME} agent grant ${name} --schema-changes`,
    retryable: error.retryable,
    exitCode: error.exitCode,
    details: error.details,
    next: [ctx.next(['agent', 'grant', name, '--schema-changes'], 'Let the agent change the schema, as the person', AS_PERSON), ...(error.next ?? [])]
  });
}

export function signedOutError(session: Session): CliError {
  const { state } = session;
  if (state.kind === 'incomplete-backend') return incompleteBackendError(session, state.context, state.missing);
  if (state.kind === 'invalid-backend') return invalidBackendError(session, state.context, state.plane, state.problem);
  if (state.kind === 'agent-unusable') return agentUnusableError(session, state);
  const problem = sessionProblem(state);
  const where = state.kind === 'signed-out' && state.source === 'env'
    ? ` to the backend CONSTRUCTIVE_API_ENDPOINT names (${state.backend.apiEndpoint}); a stored session is only used with the endpoints of its own context`
    : session.context ? ` to the backend "${session.context}"` : '';
  return new CliError<CliCode>({
    code: 'signed-out',
    message: problem ?? `No one is signed in${where}.`,
    next: signInSteps(session),
    exitCode: ExitCode.signInRequired
  });
}

/** What a request to the platform api needs, or the error that says what is missing. */
export interface ControlPlane {
  endpoint: string;
  bearer: string;
  userId: string;
}

export function controlPlane(session: Session): ControlPlane {
  const { state } = session;
  switch (state.kind) {
  case 'signed-in':
    return {
      endpoint: state.backend.apiEndpoint,
      bearer: state.account.key.kind === 'active' ? state.account.key.apiKey : state.account.accessToken,
      userId: state.account.userId
    };
  case 'signed-out':
  case 'no-backend':
  case 'incomplete-backend':
  case 'invalid-backend':
  case 'issuer-mismatch':
  case 'agent-unusable':
    throw signedOutError(session);
  default: {
    const unknown: never = state;
    throw new Error(`Unknown session state ${JSON.stringify(unknown)}.`);
  }
  }
}

/**
 * A failed backend answer to a document of this CLI as a `CliError`, with the codes the tools use, in words that hold no
 * server text. `action` says what was attempted.
 */
export function backendError(response: HttpGraphQLResponse<unknown>, action: string, session: Session): CliError {
  const transport = transportFailure(response.errors);
  if (transport) return new CliError<CliCode>({ code: transport.code, message: `${action} failed: ${transport.detail}.`, hint: transport.hint, retryable: transport.retryable });
  const message = `${action} failed: ${answerText(response.errors)}.`;
  switch (classifyBackendErrors(response.errors)) {
  case 'auth':
    return new CliError<CliCode>({ code: 'signed-out', message, hint: session.agent ? agentCheckHint(session.agent) : SIGN_IN_HINT, next: signInSteps(session), exitCode: ExitCode.signInRequired });
  case 'forbidden':
    return new CliError<CliCode>({ code: 'permission-denied', message });
  case 'suspended':
    return new CliError<CliCode>({ code: 'database-unavailable', message: `${message} The database was deleted or is suspended.` });
  case 'refused':
    return new CliError<CliCode>({ code: 'failed', message });
  case 'query':
  case 'graphql':
  default:
    // The document is this CLI's own, so an error without a public code is the backend's, as the database probe reads it.
    return new CliError<CliCode>({ code: 'backend-error', message, hint: "Retry; if it keeps failing, check the backend's logs.", retryable: true });
  }
}


/**
 * One request to the auth plane with the person's credential: the backend's public code when it refused, or the
 * `result` of its one root field. A failed transport or a lost answer is no refusal, so it is the command's error, which
 * says when the change may have been made. A check of the password (`verifyPassword`) or of a mailed code
 * (`verifyCode`) makes the credential's own session fresh for the backend's step-up window, so a change sent after it
 * passes.
 */
export async function authStep(session: Session, request: TypedRequest<Record<string, { result?: unknown } | null>>): Promise<{ code: string } | { result: unknown }> {
  const backend = activeBackend(session)!;
  const response = await sendTyped({ endpoint: backend.authEndpoint, bearer: controlPlane(session).bearer }, request);
  const code = response.errors[0]?.extensions?.code;
  if (typeof code === 'string' && !transportFailure(response.errors)) return { code };
  if (response.errors.length > 0) throw backendError(response, `The request to ${backend.authEndpoint}`, session);
  return { result: Object.values(response.data ?? {})[0]?.result };
}

/** The step that turns email codes on, for a change that asks for a mailed code: the person's own, in their own terminal. */
export const emailCodesStep = (ctx: CommandContext): NextStep => ctx.next(['mfa', 'add', 'email'], 'The person turns email codes on, in their own terminal', AS_PERSON);

const RESULT = { select: { result: true } } as const;

export const verifyPassword = (password: string) => sdk.auth.mutation.verifyPassword({ input: { password } }, RESULT);
export const sendCode = () => sdk.auth.mutation.sendStepUpCode({ input: { method: 'email' } }, RESULT);
export const verifyCode = (code: string) => sdk.auth.mutation.verifyStepUpCode({ input: { code } }, RESULT);
export const verifyTotp = (totpValue: string) => sdk.auth.mutation.verifyTotp({ input: { totpValue } }, RESULT);

/**
 * A value of the project binding: absent, one that passes its check, or one that does not. The binding of a cloned
 * project is not the person's text, so a value that fails its check is never shown or put into a step, and a binding
 * file with any such value counts as invalid as a whole.
 */
export type BoundValue = { status: 'absent' } | { status: 'valid'; value: string } | { status: 'invalid' };

async function boundValue(cwd: string, pick: (file: ProjectFile) => string | undefined, valid: (value: string) => boolean): Promise<BoundValue> {
  const file = await readProjectFile(cwd);
  if (file.kind === 'failed') return { status: 'invalid' };
  const value = file.value ? pick(file.value) : undefined;
  if (!value) return { status: 'absent' };
  return valid(value) ? { status: 'valid', value } : { status: 'invalid' };
}

/** The database id the project uses on the session's network, or why it has none. The file and store checks are the resolver's. */
export type BoundDatabase =
  | { status: 'absent' }
  | { status: 'valid'; value: string; dataEndpoint?: string; endpoints?: TenantEndpoint[] }
  | { status: 'unbound'; problem: string }
  | { status: 'invalid'; problem: string };

export async function boundDatabaseId(cwd: string, session: Session): Promise<BoundDatabase> {
  const file = await readProjectFile(cwd);
  if (file.kind === 'failed') return { status: 'invalid', problem: file.failure.message };
  if (!file.value?.id) return { status: 'absent' };
  const network = session.context;
  if (!network) return { status: 'invalid', problem: 'No backend context is chosen, so the database link of this directory cannot be resolved.' };
  const binding = projectBindingFromFile(file.value, network, session.store, cwd);
  if (binding.kind === 'ok') {
    const dataEndpoint = binding.value.api.endpoints.find((endpoint) => endpoint.name === 'app')?.url;
    const endpoints = binding.value.api.endpoints.map(({ name, url }) => ({ name, endpoint: url }));
    return { status: 'valid', value: binding.value.databaseId, ...(dataEndpoint ? { dataEndpoint } : {}), ...(endpoints.length ? { endpoints } : {}) };
  }
  return binding.failure.code === 'not-bound'
    ? { status: 'unbound', problem: binding.failure.message }
    : { status: 'invalid', problem: binding.failure.message };
}

const isAgentName = (value: string): boolean => {
  try {
    checkAgentName(value);
    return true;
  } catch {
    return false;
  }
};

/** The agent the binding of `cwd` names, checked as an agent name: a run still acts as the person unless it says --as. */
export const boundAgent = (cwd: string): Promise<BoundValue> => boundValue(cwd, (file) => file.agent, isAgentName);

/** `invalid`: the binding cannot be read or holds a value not of its form, so it names no database, and nothing of it is sent anywhere. */
export type DatabaseState =
  | { status: 'unbound'; problem?: string }
  | { status: 'invalid'; problem: string }
  /** The platform still lists the database, but its schemas are gone: nothing can be built or read from it. */
  | { status: 'phantom'; databaseId: string; name?: string; ownerId?: string }
  /** `unanswered`: the published hosts of a found database that gave no answer, so it is not live yet. */
  | (Extract<DatabaseProbe, { status: 'found' }> & { unanswered?: UnansweredEndpoint[] })
  | Exclude<DatabaseProbe, { status: 'found' }>;

/** How long `db status` and `status` give each published host of the bound database to answer. */
const HOST_ANSWER_TIMEOUT_MS = 5_000;

/** The published hosts in `endpoints` that do not answer: still being routed after a provision, or down. */
async function unansweredHosts(endpoints: readonly TenantEndpoint[]): Promise<UnansweredEndpoint[]> {
  const probes = await Promise.all(
    endpoints.map(async (target) => ({ target, probe: await probeEndpointAnswer(target.endpoint, { timeoutMs: HOST_ANSWER_TIMEOUT_MS }) }))
  );
  return probes.flatMap(({ target, probe }) => (probe.answered ? [] : [{ ...target, detail: probe.detail }]));
}

/** The database `cwd` is bound to, probed on the backend. Call `bindTools` first. */
export async function databaseState(cwd: string, session: Session): Promise<DatabaseState> {
  const bound = await boundDatabaseId(cwd, session);
  switch (bound.status) {
  case 'absent':
    return { status: 'unbound' };
  case 'unbound':
    return { status: 'unbound', problem: bound.problem };
  case 'invalid':
    return { status: 'invalid', problem: bound.problem };
  case 'valid': {
    const probe = await probeBoundDatabase(bound.value);
    if (probe.status !== 'found') return probe;
    const schema = await probeDatabaseSchemas(bound.value, bound.dataEndpoint ? { dataEndpoint: bound.dataEndpoint } : {});
    if (schema.status === 'phantom') {
      return {
        status: 'phantom',
        databaseId: probe.databaseId,
        ...(probe.name ? { name: probe.name } : {}),
        ...(probe.ownerId ? { ownerId: probe.ownerId } : {})
      };
    }
    const unanswered = bound.endpoints ? await unansweredHosts(bound.endpoints) : [];
    return unanswered.length ? { ...probe, unanswered } : probe;
  }
  }
}

type Step = (next: NextBuilder) => NextStep;

const SCHEMA_SHOW: Step = (next) => next(['schema', 'show'], 'See the tables and fields as they are now');
const DB_STATUS: Step = (next) => next(['db', 'status'], 'See the state of the database of this directory');
const DB_LIST: Step = (next) => next(['db', 'list'], 'See the databases this account has');
const DB_CREATE: Step = (next) => next(['db', 'create', placeholder('database_name')], 'Create a database for this directory');
const DB_USE: Step = (next) => next(['db', 'use', placeholder('name-or-id')], 'Bind this directory to a database you already have');
const DB_DELETE: Step = (next) => next(['db', 'delete', placeholder('name-or-id')], 'Delete a database the account no longer needs');
const DB_RECREATE: Step = (next) => next(['db', 'recreate', placeholder('database_name')], 'Bind this directory to a new database in place of one that is gone or not yours');
const WHOAMI: Step = (next) => next(['whoami'], 'See which account the command ran as');
const STATUS: Step = (next) => next(['status'], 'See whether the backend answers');

/** The steps `steps` gives, built for the run of `ctx`. */
const steps = (...list: Step[]) => (ctx: CommandContext): NextStep[] => list.map((step) => step((words, why) => ctx.next(words, why)));

const signIn = (why: string) => (ctx: CommandContext): NextStep[] =>
  ctx.globals.as === undefined
    ? signInSteps(openPersonSession(ctx)).map((step) => ({ ...step, why }))
    : agentSteps((words, reason, options) => ctx.next(words, reason, options), String(ctx.globals.as), 'renew', ctx.interactive);

/** The codes whose step is the sign-in of the run's session (`login`, or the repair of an incomplete context), which no fixed words can name. */
export const SESSION_STEP_CODES: ReadonlySet<ToolFailureCode> = new Set<ToolFailureCode>(['signed-out', 'step-up-required']);

/**
 * With no app in the project, db codegen cannot generate the app's SDK: the CLI's own codegen generates an ORM client
 * from the endpoint the failure names, into the project. Its output is given in full, because codegen writes relative
 * to the directory the shell is in, which --cwd does not change. Codegen signs in as no one, so the step has no --as.
 */
const generateWithoutApp = (ctx: CommandContext, failure: ToolFailure): NextStep[] => {
  const endpoint = failure.context?.appEndpoint;
  return [
    ctx.next(
      ['codegen', '--endpoint', typeof endpoint === 'string' ? endpoint : placeholder('app-endpoint'), '--orm', '--output', path.join(ctx.cwd, 'codegen')],
      "This project has no app, so db codegen cannot write the app's SDK: this generates an ORM client from the database's API into ./codegen instead",
      AS_PERSON
    )
  ];
};

/** The name of the unbound database of this account that holds the name a provision asked for, when the tool found one. */
const heldName = (failure: ToolFailure): string | undefined => {
  const held = failure.context?.heldBy as { databaseName?: unknown } | undefined;
  return typeof held?.databaseName === 'string' ? held.databaseName : undefined;
};

/** Whether a failure refuses rules the call wrote: the tools name the rule of each problem. */
const refusesRules = (failure: ToolFailure): boolean =>
  Array.isArray(failure.context?.problems) && failure.context.problems.some((problem: { rule?: unknown }) => typeof problem?.rule === 'number');

/**
 * The commands only the CLI knows that help after a failure (sign-in, status,
 * the db commands), for every failure code the tools have. They go with the
 * calls a tool suggests, so an entry never repeats one; an empty list is the
 * decision that the CLI adds none. A new code does not compile until it has an
 * entry.
 */
/**
 * The step that provisions the module a failed build needs, by the code of the backend's error. No command makes a
 * module: the modules plane takes the mutation, with the database id the error gives.
 */
function moduleProvision(ctx: CommandContext, failure: ToolFailure): NextStep[] {
  const { code, database_id: databaseId } = failure.context ?? {};
  if (code !== 'DATA_I18N_MODULE_NOT_PROVISIONED' || typeof databaseId !== 'string') return [];
  return [
    ctx.next(
      [
        'api', 'mutate', 'mutation($i: CreateI18NModuleInput!) { createI18NModule(input: $i) { i18NModule { id } } }',
        '--variables', JSON.stringify({ i: { i18NModule: { databaseId } } }), '--plane', 'modules'
      ],
      'Provision the i18n module of the database, which DataI18n needs; then run the same command again'
    )
  ];
}

export const FAILURE_NEXT: Record<ToolFailureCode, (ctx: CommandContext, failure: ToolFailure, command: string) => NextStep[]> = {
  'invalid-input': (ctx, failure, command) => [
    ...(refusesRules(failure) ? [ctx.next(['help', 'rules'], 'Read the shape of a rule: its type, privileges, role and data')] : []),
    ...(command === 'blueprint apply' ? [ctx.next(['help', 'blueprint-shape'], 'Read every key of a blueprint, after a valid example')] : []),
    ctx.next([...command.split(' '), '--schema'], 'See every input property')
  ],
  'query-too-large': steps(),
  'not-found': steps(),
  'name-taken': (ctx, failure) => {
    const held = heldName(failure);
    return held ? [ctx.next(['db', 'use', held], 'Bind this directory to the database of yours that has this name')] : [];
  },
  conflict: steps(),
  'no-rows-changed': steps(),
  partial: steps(SCHEMA_SHOW),
  'permission-denied': steps(WHOAMI),
  'read-only': steps(WHOAMI),
  unsupported: steps(),
  'plan-required': steps(),
  'limit-reached': steps(DB_LIST, DB_DELETE),
  'signed-out': signIn('Sign in'),
  'step-up-required': signIn('Sign in again: this change needs a fresh sign-in'),
  'app-signed-out': (ctx) => appSignInSteps(ctx, undefined, "Sign in to the app with the person's own email and password, for a database they created"),
  'not-bound': steps(DB_USE, DB_LIST),
  'no-backend': (ctx) => [CONFIGURE_BACKEND((words, why) => ctx.next(words, why))],
  'missing-credentials': steps(DB_USE, DB_LIST),
  'backend-unreachable': steps(STATUS),
  'backend-error': steps(),
  'account-mismatch': steps(WHOAMI, DB_RECREATE),
  'db-missing': steps(DB_RECREATE, DB_LIST),
  'db-suspended': steps(DB_STATUS),
  'database-unavailable': steps(DB_STATUS),
  'app-missing': generateWithoutApp,
  'schema-unresolved': steps(DB_RECREATE, DB_STATUS),
  'binding-live': steps(DB_STATUS),
  'binding-changed': steps(DB_STATUS),
  'binding-not-saved': steps(DB_STATUS),
  'binding-write-failed': steps(DB_USE),
  'reprovision-not-allowed': steps(DB_STATUS),
  'pending-other': steps(),
  'provision-pending': steps(),
  'provision-stuck': steps(DB_STATUS),
  'ticket-lost': steps(),
  'rate-limited': steps(),
  unverified: steps(),
  // The tool made its plan again at apply and it is not the approved one: the dry run shows the new plan and its step.
  'not-approved': (ctx) => [ctx.followUp(['--dry-run'], { why: 'Show the plan again', drop: ['yes', 'approve'] })],
  'plan-changed': (ctx) => [ctx.followUp(['--dry-run'], { why: 'Show the new plan to the person', drop: ['yes', 'approve'] })],
  'person-required': (ctx) => [ctx.followUp([], { why: `The person reviews and confirms this in their own terminal (in ${ctx.cwd})`, drop: ['yes', 'approve', 'dry-run', 'json', 'format', 'no-input', 'tty'] })],
  failed: moduleProvision
};

/**
 * The codes whose step from the CLI is the likelier fix, so it comes before the calls the tool suggests: a name a
 * database of this account holds is most often the database the person made, which they bind with db use.
 */
const CLI_STEPS_FIRST: ReadonlySet<ToolFailureCode> = new Set<ToolFailureCode>(['name-taken']);

/** The steps after a failure of `command`: the calls the tool suggests, as commands, and the CLI's own commands for its code. */
export function failureNext(failure: ToolFailure, ctx: CommandContext, calls: NextStep[], command: string): NextStep[] {
  const own = FAILURE_NEXT[failure.code](ctx, failure, command);
  return CLI_STEPS_FIRST.has(failure.code) ? [...own, ...calls] : [...calls, ...own];
}

export function databaseNext(state: DatabaseState, session: Session): NextStep[] {
  switch (state.status) {
  case 'unbound':
    return [DB_CREATE(session.next), DB_USE(session.next)];
  case 'invalid':
    return [];
  case 'found':
    return state.unanswered?.length ? [session.next(['db', 'status'], 'Check again once the hosts of the database answer')] : [SCHEMA_SHOW(session.next)];
  case 'phantom':
    return [DB_RECREATE(session.next)];
  case 'missing':
    return [DB_RECREATE(session.next)];
  case 'suspended':
    return [];
  case 'unreachable':
    return state.cause === 'auth' ? signInSteps(session) : [session.next(['status'], 'Retry once the backend answers')];
  default: {
    const unknown: never = state;
    throw new Error(`Unknown database state ${JSON.stringify(unknown)}.`);
  }
  }
}

/** An ISO timestamp as its UTC date, for text: `2026-12-27`. JSON keeps the full value. */
export const dayOf = (iso: string): string => (Number.isNaN(Date.parse(iso)) ? iso : new Date(iso).toISOString().slice(0, 10));

/** An ISO timestamp as its UTC time of day, for text: `02:03 UTC`. */
export const clockOf = (iso: string): string => (Number.isNaN(Date.parse(iso)) ? iso : `${new Date(iso).toISOString().slice(11, 16)} UTC`);

/** A database as text: its name and the first eight hex digits of its id; the full id stays in JSON and in lists. */
export const databaseLabel = (name: string | null | undefined, id: string): string => (name ? `${name} (${id.slice(0, 8)})` : id);

/** The bound database as the value of a `database` line. */
export function databaseText(state: DatabaseState): string {
  switch (state.status) {
  case 'unbound':
    return 'not bound to this directory';
  case 'invalid':
    return state.problem;
  case 'found':
    return state.unanswered?.length
      ? `${databaseLabel(state.name, state.databaseId)}, created, but not live yet: no answer from ${state.unanswered.map(({ name, endpoint, detail }) => `${name} at ${endpoint} (${detail})`).join(', ')}`
      : `${databaseLabel(state.name, state.databaseId)}, live`;
  case 'phantom':
    return `${databaseLabel(state.name, state.databaseId)}, a phantom: its row exists but its schemas are gone, so nothing can be built or read from it`;
  case 'suspended':
    return `${databaseLabel(state.name, state.databaseId)}, suspended since ${dayOf(state.suspendedAt)}${state.suspendedReason ? ` (${state.suspendedReason})` : ''}. Its data is kept.`;
  case 'missing':
    return `${state.databaseId}, gone: it no longer exists on this backend, or this account lost access to it`;
  case 'unreachable':
    return `${state.databaseId}, state unknown: ${state.detail}`;
  default: {
    const unknown: never = state;
    throw new Error(`Unknown database state ${JSON.stringify(unknown)}.`);
  }
  }
}

const SIGN_IN_FAILURE: Record<SignInErrorKind, { code: CliCode; hint: string; exitCode?: number; retryable?: boolean }> = {
  'invalid-input': { code: 'invalid-input', hint: 'Pass the email and the password.', exitCode: ExitCode.usage },
  'invalid-credentials': { code: 'invalid-credentials', hint: 'Check the email and the password, then retry.', exitCode: ExitCode.signInRequired },
  'second-factor-required': { code: 'second-factor-required', hint: 'Run the same command again with the code of your second factor on stdin and --code-stdin.', exitCode: ExitCode.signInRequired },
  'second-factor-unsupported': { code: 'second-factor-unsupported', hint: 'Sign in through the app, or turn on email codes or an authenticator app for the account.', exitCode: ExitCode.signInRequired },
  refused: { code: 'sign-in-refused', hint: 'The server refused this sign-in, or made no key for it; the message says why. Wait, or ask an administrator.' },
  'rate-limited': { code: 'rate-limited', hint: 'Wait as long as the message says, or a moment, then retry.', retryable: true },
  'backend-unreachable': { code: 'backend-unreachable', hint: 'Check that the backend is running and that the endpoint is right, then retry.', retryable: true },
  'server-error': { code: 'backend-error', hint: 'The backend failed; retry later.', retryable: true }
};

/** The command that signs up at the auth endpoint a refused sign-in went to: `signup` for the backend, `app signup` for the app of a directory. */
export type SignUpCommand = 'signup' | 'app signup';

/** The step that sends the confirmation email of `email` again, with `command`, at the backend `apiEndpoint` names when the run named one. */
export const resendStep = (next: NextBuilder, command: SignUpCommand, email: string, apiEndpoint?: string): NextStep =>
  next([...command.split(' '), ...(apiEndpoint ? ['--api-endpoint', apiEndpoint] : []), '--email', email, '--resend'], 'Send the confirmation email again', AS_PERSON);

/**
 * What helps the account a sign-in was for: the command that signs it up and the step that sends its confirmation
 * email again, and for a password the backend refused, what resets a forgotten one.
 */
export type AccountSteps = {
  command: SignUpCommand;
  resend: NextStep;
  forgotten: { hint: string; next: NextStep[] };
  /** Browser SSO step offered when the account enforces identity-provider sign-in (PRIMARY_AUTH_METHOD_MISMATCH). */
  browser?: NextStep;
};

/**
 * A failed password sign-in (of login, or the fresh one a key for an agent needs) as the error of the command. With
 * `account`, a sign-in the backend refused because the address is not confirmed says where the link is and steps to
 * send it again, a primary-method mismatch points to browser sign-in, and a refused password steps to the reset;
 * neither says whether the address has an account.
 */
export function signInFailed(
  error: SignInError,
  next?: NextStep[],
  account?: AccountSteps,
  options?: { browser?: boolean; ownerEmail?: string }
): CliError {
  const failure = SIGN_IN_FAILURE[error.kind];
  const isBrowser = Boolean(options?.browser || error.flow === 'browser');
  const unconfirmed = !isBrowser && error.code === 'EMAIL_NOT_VERIFIED';
  const methodMismatch = error.code === 'PRIMARY_AUTH_METHOD_MISMATCH';
  const forgotten = !isBrowser && !methodMismatch && account && error.kind === 'invalid-credentials' ? account.forgotten : undefined;
  const own = unconfirmed && account
    ? [account.resend]
    : !isBrowser && methodMismatch && account?.browser
      ? [account.browser]
      : (forgotten?.next ?? []);
  const steps = own.length ? [...own, ...(next ?? [])] : next;
  let hint: string;
  if (unconfirmed) {
    hint = `Give the link of the newest confirmation email to that address to \`${CLI_NAME} ${account?.command ?? 'signup'} --email <email> --confirm\`, which reads it, then sign in again. To have a new link sent, run \`${CLI_NAME} ${account?.command ?? 'signup'} --email <email> --resend\`: the links of earlier emails then stop working.`;
  } else if (methodMismatch) {
    hint = isBrowser
      ? 'The backend reported an authentication method mismatch for this account or app database. Verify which account is signed in, or complete sign-in in the web app.'
      : `This account signs in through a browser identity provider (such as Google), not with email and password. Run \`${account?.browser?.command ?? `${CLI_NAME} login --browser`}\` in a terminal instead.`;
  } else if (isBrowser && error.code === 'NOT_DATABASE_OWNER') {
    const safeOwnerEmail = options?.ownerEmail ? visibleText(options.ownerEmail).replace(/[\r\n\t]+/g, ' ').trim() : '';
    const fallbackCmd = next?.[0]?.command ?? `${CLI_NAME} app login --email <email>`;
    hint = safeOwnerEmail
      ? `Sign in through the browser as the database owner (${safeOwnerEmail}), or sign in with \`${fallbackCmd}\` if that account uses a password.`
      : `Sign in through the browser with the same account that owns this database, or use \`${fallbackCmd}\` if the owner account uses a password.`;
  } else if (isBrowser && error.kind === 'invalid-input') {
    hint = 'Pass a valid provider slug with --provider <slug>, or omit --provider to use the default browser provider.';
  } else if (isBrowser && error.kind === 'invalid-credentials') {
    hint = 'The browser sign-in handoff expired or was rejected. Retry the browser sign-in command in your terminal.';
  } else if (isBrowser && error.kind === 'refused' && /configured sign-in site origin/i.test(error.message)) {
    hint = 'Configure the sign-in site origin or sign in with --email and --password-stdin.';
  } else if (forgotten) {
    hint = `${failure.hint} ${forgotten.hint}`;
  } else {
    hint = failure.hint;
  }
  return new CliError<CliCode>({
    code: failure.code,
    message: error.message,
    hint,
    ...(unconfirmed || methodMismatch ? { exitCode: ExitCode.signInRequired } : failure.exitCode ? { exitCode: failure.exitCode } : {}),
    ...(failure.retryable ? { retryable: true } : {}),
    ...(unconfirmed || methodMismatch ? { userActionRequired: true } : {}),
    ...(error.code ? { details: { serverCode: error.code } } : {}),
    ...(steps ? { next: steps } : {})
  });
}

/** The flags of a command that signs up: the email, how its password arrives, and the one that only sends the confirmation email again. */
export const SIGN_UP_FLAGS = {
  resend: z.boolean().optional().describe('Only send the confirmation email of the account again; no password is read'),
  confirm: z
    .boolean()
    .optional()
    .describe('Only confirm the address, with no browser: the link of the confirmation email and the password of the sign-up are read, from prompts, or with --password-stdin as two lines of stdin, the link first. The link is never a flag value')
};

/** What a sign-up answered: `not-sent` when --resend sent no email, `confirmed` when --confirm confirmed the address. */
export type SignUpData = { email: string; authEndpoint: string; confirmation: 'sent' | 'not-sent' | 'confirmed' };

/**
 * One sign-up at `authEndpoint`, or with `resend` only the confirmation email again. The password comes as every
 * password does: from a prompt, or from stdin with --password-stdin. Nothing is stored: the account signs in after
 * its address is confirmed.
 */
export async function runSignUp(
  ctx: CommandContext,
  input: { email: string; resend?: boolean; confirm?: boolean; password_stdin?: boolean },
  step: { authEndpoint: string; command: SignUpCommand; prompt: string; cause: string; apiEndpoint?: string }
): Promise<SignUpData> {
  const authEndpoint = step.authEndpoint as Endpoint;
  if (input.resend && input.confirm) {
    throw new CliError<CliCode>({ code: 'invalid-input', message: '--resend and --confirm were both given, and a run does one of them.', hint: 'Pass one of the two.', exitCode: ExitCode.usage });
  }
  try {
    if (input.confirm) {
      const { link: mailed, password } = await readConfirmation(ctx, { stdin: input.password_stdin, command: `${step.command} --confirm`, cause: step.cause });
      const link = parseConfirmationLink(mailed);
      if (!link) {
        throw new CliError<CliCode>({
          code: 'invalid-input',
          message: '--confirm reads the link of the confirmation email, and what it read is not one: a link carries email_id and verification_token.',
          hint: 'Copy the whole link from the email.',
          exitCode: ExitCode.usage,
          details: { flag: '--confirm' }
        });
      }
      if (await confirmEmail(authEndpoint, link, password)) return { email: input.email.trim(), authEndpoint, confirmation: 'confirmed' };
      throw new CliError<CliCode>({
        code: 'confirmation-refused',
        message: `The server at ${authEndpoint} did not confirm the address, and does not say why.`,
        cause: 'The password is not the one the account signed up with, or the link was used already, was replaced by a later one, or has expired.',
        hint: `Run \`${CLI_NAME} ${step.command} --email <email> --confirm\` again with the link of the newest email to that address, since a --resend makes the earlier links stop working, and check the password. Else have a new link sent with \`${CLI_NAME} ${step.command} --email <email> --resend\`, wait some seconds for its email, and confirm with that link.`,
        next: [resendStep(ctx.next, step.command, input.email.trim(), step.apiEndpoint)]
      });
    }
    if (input.resend) {
      const sent = await resendConfirmation(authEndpoint, input.email);
      return { email: input.email.trim(), authEndpoint, confirmation: sent ? 'sent' : 'not-sent' };
    }
    const password = await readPassword(ctx, { stdin: input.password_stdin, command: step.command, prompt: step.prompt, cause: step.cause });
    const { email } = await signUp(authEndpoint, input.email, password);
    return { email, authEndpoint, confirmation: 'sent' };
  } catch (error) {
    if (error instanceof SignInError) throw signInFailed(error);
    throw error;
  }
}

/** What a sign-up prints: where the link is, and for a resend that sent nothing, why it may not have. */
export function signUpText(data: SignUpData, resend: boolean | undefined, where: string): string {
  if (data.confirmation === 'confirmed') return `${where} confirmed the address of ${data.email}. The account can sign in now.`;
  if (resend) {
    return data.confirmation === 'sent'
      ? `Sent a new confirmation email to ${data.email}. The links of earlier emails stop working, and the new one can take some seconds to come: give the link of the newest email to --confirm, then sign in.`
      : `${where} sent no confirmation email to ${data.email}: it sends none to an address with no account, to one already confirmed, or shortly after the last one. Try to sign in, or wait a little and send it again.`;
  }
  return `Asked ${where} for an account of ${data.email}. An address that had no account gets a confirmation email: open its link, or give the link to --confirm, then sign in. An address that has one already gets nothing new, and signs in with the password it had.`;
}

async function readStdin(stdin: CommandContext['stdin']): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

export const NO_PROMPT_CAUSE = 'prompts are off, because there is no terminal or --no-input was given';

type Secret = { flag: 'password-stdin' | 'code-stdin' | 'confirm' | 'invite-stdin'; what: string; pipe: string };

const PASSWORD: Secret = { flag: 'password-stdin', what: "the person's password", pipe: '"$PASSWORD"' };
const CODE: Secret = { flag: 'code-stdin', what: 'the code', pipe: '"$CODE"' };

/** A read of two values from stdin, one line each: what the two lines hold, and the shell words of an example pipe. */
export type TwoLines = { holds: string; pipe: string };

type SecretOptions = { stdin: boolean | undefined; command: string; prompt: string; cause: string; two?: TwoLines };

/**
 * A secret, from stdin with its flag or from a prompt on a terminal; never a flag value. `command` names the command in
 * the error, `prompt` is what the prompt asks, and `cause` says what the secret is for. Piped, a value is one line, and
 * `two` reads two; a line more is refused, so it never becomes part of a secret.
 */
async function readSecret(ctx: CommandContext, secret: Secret, { stdin, command, prompt, cause, two }: SecretOptions): Promise<string> {
  const flag = `--${secret.flag}`;
  if (stdin) {
    // A terminal would show the secret as it is typed, and only Ctrl-D would end the read.
    if ((ctx.stdin as { isTTY?: boolean }).isTTY) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: `${flag} reads ${secret.what} from a pipe, and stdin is a terminal, so nothing was read.`,
        hint: `Pipe it in, for example: printf %s ${secret.pipe} | ${CLI_NAME} ${command} ${flag}${ctx.interactive ? `. Or run it without ${flag}, to be asked for it with no echo` : ''}.`,
        exitCode: ExitCode.usage,
        details: { flag },
        ...(ctx.interactive ? { next: [ctx.followUp([], { drop: [secret.flag], why: `Be asked for ${secret.what}, with no echo` })] } : {})
      });
    }
    const value = (await readStdin(ctx.stdin)).replace(/\r?\n$/, '');
    const lines = value.split(/\r?\n/).length;
    if (value && lines <= (two ? 2 : 1)) return value;
    const again = ctx.followUp([], { why: `Run it again with ${two ? `the two lines` : secret.what} piped to stdin` });
    const reads = `${flag} reads ${two ? `two lines from stdin, ${two.holds}` : `${secret.what} from stdin as one line`}`;
    const example = `printf ${two ? `'%s\\n%s' ${two.pipe}` : `%s ${secret.pipe}`} | ${again.command}`;
    throw new CliError<CliCode>({
      code: 'invalid-input',
      message: `${reads}, and stdin ${value ? `held ${lines} lines` : 'was empty'}, so nothing was sent.`,
      ...(value ? {} : { cause: 'A variable that is unset or empty, or an empty file, pipes nothing.' }),
      hint: `Pipe ${two ? 'those two lines' : secret.what} and nothing else, for example: ${example}.`,
      exitCode: ExitCode.usage,
      details: { flag },
      next: [again]
    });
  }
  if (!ctx.interactive) {
    throw new CliError<CliCode>({
      code: 'missing-input',
      message: `"${CLI_NAME} ${command}" needs ${secret.what}, from a prompt or from stdin with ${flag}; it never takes one as a flag value.`,
      cause: `${cause} Nothing was piped, and ${NO_PROMPT_CAUSE}.`,
      hint: `Pipe ${secret.what} into the command and pass ${flag}.`,
      exitCode: ExitCode.usage,
      details: { flag, missing: [flag] },
      next: [ctx.followUp([flag], { why: `Run it again with ${secret.what} piped to stdin` })]
    });
  }
  ctx.stderr.write(`${visibleText(cause)}\n`);
  // The prompt line shows the question's name as a flag, so it is named after the one flag that gives the secret.
  const answers = await ctx.prompter.prompt<Record<string, string | undefined>>({}, [{ type: 'password', name: secret.flag, message: prompt, required: true }]);
  return String(answers[secret.flag] ?? '');
}

const LINK: Secret = { flag: 'confirm', what: 'the link of the confirmation email', pipe: '"$LINK"' };

/**
 * The link of a confirmation email and the password of its sign-up. The link confirms an address, so it arrives as a
 * secret does: from a prompt before the password's, or with --password-stdin as the first line of stdin, the password
 * being the rest.
 */
export async function readConfirmation(ctx: CommandContext, { stdin, command, cause }: { stdin: boolean | undefined; command: string; cause: string }): Promise<{ link: string; password: string }> {
  const prompt = 'Password the account signed up with';
  if (stdin || !ctx.interactive) {
    const piped = await readPassword(ctx, { stdin, command, prompt, cause, two: { holds: 'the link of the confirmation email once (the email may show it twice), then the password', pipe: '"$LINK" "$PASSWORD"' } });
    const end = piped.indexOf('\n');
    if (end < 0) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: '--confirm with --password-stdin reads two lines from stdin, the link of the confirmation email and then the password, and stdin held one.',
        hint: `Pipe both, for example: printf '%s\\n%s' "$LINK" "$PASSWORD" | ${CLI_NAME} ${command} --password-stdin.`,
        exitCode: ExitCode.usage,
        details: { flag: '--confirm' }
      });
    }
    return { link: piped.slice(0, end).replace(/\r$/, ''), password: piped.slice(end + 1) };
  }
  const link = await readSecret(ctx, LINK, { stdin: false, command, prompt: 'Link of the confirmation email', cause });
  return { link, password: await readPassword(ctx, { stdin: false, command, prompt, cause }) };
}

const INVITE: Secret = { flag: 'invite-stdin', what: 'the link of the invite email', pipe: '"$LINK"' };

/** The flag that gives the link of an invite email, which only the invited address is sent. */
export const INVITE_STDIN = {
  invite_stdin: z
    .boolean()
    .optional()
    .meta({ description: 'Read the link of the invite email from stdin; on a terminal it is asked for. With --password-stdin, stdin holds two lines, the link first', 'x-delivery': true })
};

/**
 * The token of the invite the app mailed to `email`, and with `password` the password piped after it. The link arrives
 * as a secret does: from stdin with --invite-stdin, as the first of two lines when the password is piped too, or from a
 * prompt. A link that is no invite link, or that names another address, is refused before anything is sent.
 */
export async function readInvite(
  ctx: CommandContext,
  { email, stdin, password, command, cause }: { email: string; stdin: boolean | undefined; password: boolean | undefined; command: string; cause: string }
): Promise<{ inviteToken: string; password?: string }> {
  const two = stdin && password ? { holds: 'the link of the invite email, then the password', pipe: '"$LINK" "$PASSWORD"' } : undefined;
  const read = await readSecret(ctx, INVITE, { stdin, command, prompt: 'Link of the invite email', cause, two });
  const end = two ? read.indexOf('\n') : -1;
  if (two && end < 0) {
    throw new CliError<CliCode>({
      code: 'invalid-input',
      message: '--invite-stdin with --password-stdin reads two lines from stdin, the link of the invite email and then the password, and stdin held one.',
      hint: `Pipe both, for example: printf '%s\\n%s' "$LINK" "$PASSWORD" | ${CLI_NAME} ${command} --invite-stdin --password-stdin.`,
      exitCode: ExitCode.usage,
      details: { flag: '--invite-stdin' }
    });
  }
  const link = parseInviteLink(two ? read.slice(0, end).replace(/\r$/, '') : read);
  if (!link || (link.email && link.email.toLowerCase() !== email.trim().toLowerCase())) {
    throw new CliError<CliCode>({
      code: 'invalid-input',
      message: link
        ? `The link read is the invite of another address, not of ${email}, so nothing was sent.`
        : 'What was read is not the link of an invite email: a link carries invite_token. Nothing was sent.',
      hint: `Copy the whole link from the invite email the app sent to ${email}.`,
      exitCode: ExitCode.usage,
      details: { flag: '--invite-stdin' }
    });
  }
  return { inviteToken: link.token, ...(two ? { password: read.slice(end + 1) } : {}) };
}

/** The person's password, from stdin with --password-stdin or from a prompt on a terminal; never a flag value. */
export const readPassword = (ctx: CommandContext, options: SecretOptions): Promise<string> =>
  readSecret(ctx, PASSWORD, options);

/** A code the person was sent or shown, from stdin with --code-stdin or from a prompt on a terminal. */
export const readCode = (ctx: CommandContext, options: SecretOptions): Promise<string> =>
  readSecret(ctx, CODE, options);

/** The flag that gives the code of a second factor, on the run after the one that stopped for it. */
// Like --password-stdin, it only says how the code arrives, so the step that adds it applies the plan the person approved.
export const CODE_STDIN = {
  code_stdin: z.boolean().optional().meta({ description: 'Read the code of your second factor from stdin, after a run that stopped for it', 'x-delivery': true })
};

const CODE_FROM: Record<CodeMethod, { prompt: string; where: string }> = {
  email: { prompt: 'Code from your email', where: 'the backend emailed it to you' },
  sms: { prompt: 'Code from your text message', where: 'the backend texted it to you' },
  totp: { prompt: 'Code from your authenticator app, or a backup code', where: 'your authenticator app shows it' }
};

/** Who signs in, where, and for what: a challenge waits under `context` for `authEndpoint`, and `email` signs in. */
export type SignInStep = { store: ConfigStore; context: string; authEndpoint: string; email: string; command: string; prompt: string; cause: string };

/**
 * Run `signIn` with the person's proof: the password (a prompt, or --password-stdin), or with --code-stdin the code of
 * the challenge a run before kept. When the password needs a second factor, a terminal asks for the code and the sign-in
 * goes on; a run without one keeps the challenge in the store (0600) and stops with the step that gives the code.
 */
/**
 * The error of a code run. The backend keeps a challenge until a code finishes it, so a wrong code or no answer leaves
 * it for another try; any other failure ended it, so it is dropped, and a failed sign-in gets the password step.
 */
function codeRunFailed(ctx: CommandContext, step: SignInStep, error: unknown): unknown {
  if (error instanceof SignInError && (error.kind === 'invalid-credentials' || error.kind === 'backend-unreachable')) return error;
  clearSignInChallenge(step.store, step.context, step.authEndpoint);
  if (!(error instanceof SignInError)) return error;
  return signInFailed(error, [ctx.followUp(passwordWords(false), { why: 'Sign in with the password again', drop: ['code-stdin'] })]);
}

export async function withSignInProof<T>(
  ctx: CommandContext,
  flags: { password_stdin?: boolean; code_stdin?: boolean },
  step: SignInStep,
  signIn: (proof: SignInProof) => Promise<T>
): Promise<T> {
  if (flags.password_stdin && flags.code_stdin) {
    throw new CliError<CliCode>({ code: 'invalid-input', message: '--password-stdin and --code-stdin both read stdin, so give one: the password first, then the code on the run it asks for.', exitCode: ExitCode.usage });
  }
  let proof: SignInProof;
  if (flags.code_stdin) {
    const challenge = loadSignInChallenge(step.store, step.context, step.authEndpoint);
    if (!challenge || challenge.email !== step.email.trim()) {
      throw new CliError<CliCode>({
        code: 'missing-input',
        message: `No sign-in of ${step.email.trim()} waits for a code here, so --code-stdin has nothing to finish.`,
        hint: 'Run the command with the password first: it sends a new code, or asks for one from your app.',
        exitCode: ExitCode.usage,
        next: [ctx.followUp(passwordWords(false), { why: 'Sign in with the password first', drop: ['code-stdin'] })]
      });
    }
    proof = { challenge, code: await readCode(ctx, { stdin: true, command: step.command, prompt: CODE_FROM[challenge.method].prompt, cause: step.cause }) };
  } else {
    proof = { password: await readPassword(ctx, { stdin: flags.password_stdin, command: step.command, prompt: step.prompt, cause: step.cause }) };
  }
  try {
    const result = await signIn(proof);
    if ('challenge' in proof) clearSignInChallenge(step.store, step.context, step.authEndpoint);
    return result;
  } catch (error) {
    if ('challenge' in proof) throw codeRunFailed(ctx, step, error);
    if (!(error instanceof SecondFactorRequired)) throw error;
    const { challenge } = error;
    if (ctx.interactive) {
      const code = await readCode(ctx, { stdin: false, command: step.command, prompt: CODE_FROM[challenge.method].prompt, cause: `${step.email.trim()} has a second factor: ${CODE_FROM[challenge.method].where}.` });
      return signIn({ challenge, code });
    }
    saveSignInChallenge(step.store, step.context, challenge);
    throw new CliError<CliCode>({
      code: 'second-factor-required',
      message: `The password of ${challenge.email} was accepted, and the sign-in waits for the code of its second factor: ${CODE_FROM[challenge.method].where}.`,
      hint: 'Run the same command again within 10 minutes, with the code on stdin and --code-stdin.',
      exitCode: ExitCode.signInRequired,
      next: [ctx.followUp(['--code-stdin'], { why: CODE_FROM[challenge.method].prompt, drop: ['password-stdin'] })]
    });
  }
}

const nameInput = (rule: string): z.ZodString => z.string().max(CONTEXT_NAME_MAX, { error: rule }).regex(CONTEXT_NAME_PATTERN, { error: rule });

/** A context name given as input, with its rule in the input schema: it is the stem of a file in the store. */
export const contextNameInput = (): z.ZodString => nameInput(CONTEXT_NAME_RULE);

/** An agent name given as input, with its rule in the input schema. */
export const agentNameInput = (): z.ZodString =>
  nameInput(AGENT_NAME_RULE).refine((name) => !name.endsWith('.json'), { error: AGENT_NAME_RULE }).meta({ not: { pattern: '\\.json$' } });

/** The flag of every command that needs the person's password. */
// It only says how the password arrives, so the step that adds it still applies the plan the person approved.
export const PASSWORD_STDIN = {
  password_stdin: z.boolean().optional().meta({ description: "Read the person's password from stdin; on a terminal it is asked for", 'x-delivery': true })
};

/** The words a step to a command that needs the person's password adds on a run that cannot prompt, where only stdin can give it. */
export const passwordWords = (interactive: boolean): string[] => (interactive ? [] : ['--password-stdin']);

/** What the plan of a change that makes a key needs when the run did not pass the flag (`Planned.needs`). */
export const passwordNeeds = (given: boolean | undefined): { needs?: string[] } => (given ? {} : { needs: passwordWords(false) });

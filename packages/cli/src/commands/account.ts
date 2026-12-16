import { CliError, type CommandContext, ExitCode, type ImmediateCommand, type InputSchema, type NextStep, type NextWord, type ReadCommand, visibleText } from '@agentic-kit/command';
import { answerText, backendFetch, PROJECT_FILE, transportFailure } from '@agentic-kit/db-tools';
import { alignColumns } from '@agentic-kit/harness';
import {
  type AgentIdentity,
  type BackendConfig,
  browserSignIn,
  checkContextName,
  checkedEndpoint,
  ContextInUseError,
  ContextNameError,
  contextNameFor,
  type CredentialCheck,
  EndpointError,
  hostedPagesOrigin,
  keyEndsSoon,
  type KeyRevocation,
  listAgents,
  OperationStoppedError,
  type Plane,
  sessionProblem,
  signIn,
  SignInError,
  type SignInTarget,
  signInTarget,
  signOut
} from '@agentic-kit/session';
import { z } from 'zod';

import type { CliCode } from '../errors';
import {
  type ActiveAccount,
  activeAccount,
  type ActiveBackend,
  activeBackend,
  appSignInSteps,
  AS_PERSON,
  boundAgent,
  boundDatabaseId,
  checkedCredential,
  CLI_NAME,
  clockOf,
  CODE_STDIN,
  configureTools,
  controlPlane,
  type Credential,
  databaseNext,
  type DatabaseState,
  databaseState,
  databaseText,
  dayOf,
  KEY_TEXT,
  NO_PROMPT_CAUSE,
  openCliStore,
  openPersonSession,
  openSession,
  PASSWORD_STDIN,
  passwordWords,
  personOnly,
  planeList,
  rejectedError,
  rejectedWords,
  repairStep,
  resendStep,
  revocationWarning,
  runSignUp,
  type Session,
  SIGN_UP_FLAGS,
  signedOutError,
  signInFailed,
  signInSteps,
  type SignUpData,
  signUpText,
  withSignInProof
} from '../session';
import { sdk, sendTyped } from '../typed';
import { mayWords } from './agents';
import { type AppUser, appUserOf } from './app';
import { contextInUse, ENDPOINT, refuseEndpoints } from './context';

/** Key-value lines, the keys padded to the widest: the layout of whoami and status. */
const pairs = (rows: string[][]): string => alignColumns(rows).join('\n');

export const LoginInput = z
  .object({
    email: z.string().optional().describe('Email of the account (required unless --browser is given)'),
    browser: z.boolean().optional().describe('Sign in through your browser (for example with Google) instead of email and password'),
    provider: z.string().optional().describe('Identity provider slug for --browser (for example google). Default: the provider enabled by the backend'),
    api_endpoint: z
      .string()
      .optional()
      .meta({
        ...ENDPOINT,
        description: 'The api GraphQL endpoint of the backend, for example https://api.example.com/graphql. https, or http for localhost. Default: the backend CONSTRUCTIVE_API_ENDPOINT names, else the backend of the context'
      }),
    ...PASSWORD_STDIN,
    ...CODE_STDIN
  })
  .superRefine(({ api_endpoint: api }, ctx) => {
    if (api !== undefined) refuseEndpoints(ctx, () => checkedEndpoint('api', api));
  })
  .meta({ anyOf: [{ required: ['email'] }, { properties: { browser: { const: true } }, required: ['browser'] }] });

type LoginInput = z.output<typeof LoginInput>;

/** The agent `--as` names, as `whoami` and `status` show it: whose it is is the account; no secret. */
export type AgentView = AgentIdentity;

/** Who is signed in where; `login` and `whoami` return it. `check` is what the backend said of the credential. */

export interface WhoamiData {
  context: string | null;
  apiEndpoint: string | null;
  /** The person: under --as, the agent's owner. */
  account: { userId: string; email?: string };
  credential: ActiveAccount['credential'];
  check: CredentialCheck;
  agent?: AgentView;
  /** Without --as: the agent the project binding names, whose run this is not. */
  projectAgent?: ProjectAgent;
  /** Without --as: whether the email is confirmed, and the second factors that are on. */
  security?: AccountSecurity;
}

/** A second factor of the account: email codes, an authenticator app, or text codes. */
export type SecondFactor = 'email' | 'app' | 'sms';

/** What the backend says of the person's own account, or why that is not known. */
export type AccountSecurity =
  | { status: 'known'; emailConfirmed: boolean; secondFactors: SecondFactor[]; backupCodes: number }
  | { status: 'unknown'; reason: string };

/** One read of the person's own account at the auth plane, with the person's credential; a failed read is `unknown`. */
async function accountSecurity(session: Session, email: string | undefined): Promise<AccountSecurity> {
  const backend = activeBackend(session);
  if (!backend) return { status: 'unknown', reason: 'no backend is chosen' };
  const plane = controlPlane(session);
  const to = { endpoint: backend.authEndpoint, bearer: plane.bearer };
  const [factorsRead, emailsRead] = await Promise.all([
    sendTyped(to, sdk.auth.query.getMfaStatus({ select: { totpEnabled: true, emailMfaEnabled: true, smsMfaEnabled: true, backupCodesCount: true } })),
    sendTyped(to, sdk.auth.email.findMany({ where: { ownerId: { equalTo: plane.userId } }, select: { email: true, isVerified: true, isPrimary: true } }))
  ]);
  const mfa = factorsRead.data?.getMfaStatus;
  const emails = emailsRead.data?.emails?.nodes;
  const errors = [...factorsRead.errors, ...emailsRead.errors];
  if (errors.length > 0 || !mfa || !emails) {
    return { status: 'unknown', reason: errors.length ? transportFailure(errors)?.detail ?? answerText(errors) : 'the backend gave no answer' };
  }
  const own = emails.find((row) => email && String(row.email).toLowerCase() === email.toLowerCase()) ?? emails.find((row) => row.isPrimary);
  const factors: Array<[SecondFactor, boolean | null]> = [['email', mfa.emailMfaEnabled], ['app', mfa.totpEnabled], ['sms', mfa.smsMfaEnabled]];
  return {
    status: 'known',
    emailConfirmed: own?.isVerified === true,
    secondFactors: factors.filter(([, on]) => on === true).map(([factor]) => factor),
    backupCodes: mfa.backupCodesCount ?? 0
  };
}

const FACTOR_WORDS: Record<SecondFactor, string> = { email: 'email codes', app: 'authenticator app', sms: 'text codes' };

/** The rows of whoami and status that say what the account's security is, and what a stored key passes. */
function securityRows(security: AccountSecurity, credential: Credential): string[][] {
  // login makes every key with no second-factor level (API_KEY_MFA_LEVEL), and no backend read gives a key's level.
  const stepUp = credential.kind === 'api-key' && credential.source === 'session' ? [['step-up', 'asks for the password or a code: the key carries no second factor']] : [];
  if (security.status === 'unknown') return [['second factor', `unknown (${security.reason})`], ...stepUp];
  const factors = security.secondFactors.map((factor) => FACTOR_WORDS[factor]).join(', ') || 'none';
  return [
    ['email', security.emailConfirmed ? 'confirmed' : 'not confirmed'],
    ['second factor', `${factors}${security.backupCodes ? `; ${security.backupCodes} backup codes` : ''}`],
    ...stepUp
  ];
}

/** The agent `setup agent` recorded in the project binding, or an entry there that is not an agent name, which is never shown. */
export type ProjectAgent = { name: string } | { invalid: true };

/** The agent of the project, for a run without --as: that run acts as the person, so a program that means to act as the agent must say --as. */
async function projectAgentOf(session: Session, cwd: string): Promise<ProjectAgent | undefined> {
  if (session.agent !== null) return undefined;
  const bound = await boundAgent(cwd);
  switch (bound.status) {
  case 'absent':
    return undefined;
  case 'invalid':
    return { invalid: true };
  case 'valid':
    return { name: bound.value };
  }
}

const projectAgentLine = (agent: ProjectAgent): string =>
  'invalid' in agent
    ? `The agent entry of ${PROJECT_FILE} is not a valid agent name, so it is not shown; this run acts as you.`
    : `${agent.name} is set up here (in ${PROJECT_FILE}), but this run acts as you. Add --as ${agent.name} to act as it.`;

const projectAgentStep = (ctx: CommandContext, command: string, agent: ProjectAgent): NextStep =>
  'invalid' in agent
    ? ctx.next(['setup', 'agent', placeholder('name')], `Name the agent of this project again: it replaces the agent entry of ${PROJECT_FILE}`)
    : ctx.next([command, '--as', agent.name], `Run it as the agent "${agent.name}" of this project, with its own credential`);

const agentOf = (session: Session): AgentView | undefined =>
  session.state.kind === 'signed-in' && session.state.source === 'agent' ? session.state.agent : undefined;

/** Who the agent is, whose, what it may do, and when its token and key end, as key-value rows. */
const agentRows = (agent: AgentView, owner: { userId: string; email?: string }, check: string): string[][] => [
  ['agent', `${agent.name}, for ${owner.email ?? `user ${owner.userId}`}`],
  ['may', mayWords(agent.schemaChanges)],
  ['token', `ends ${clockOf(agent.accessExpiresAt)}`],
  ['key', `ends ${dayOf(agent.keyExpiresAt)}${check}`]
];

/** The warning that a key ends within a week: the person signs in again, or renews the agent's key. */
function keyEndWarning(session: Session, account: ActiveAccount): string | undefined {
  const agent = agentOf(session);
  if (agent) {
    return keyEndsSoon({ expiresAt: agent.keyExpiresAt })
      ? `The key of agent ${agent.name} ends ${dayOf(agent.keyExpiresAt)}. Renew it as yourself: ${CLI_NAME} agent renew ${agent.name}`
      : undefined;
  }
  return account.credential.source === 'session' && keyEndsSoon({ expiresAt: account.credential.expiresAt })
    ? `Your key ends ${dayOf(account.credential.expiresAt)}. Sign in again before then: ${CLI_NAME} login`
    : undefined;
}

function usageError(code: CliCode, message: string, extra: { cause?: string; hint?: string; flag: string; next?: NextStep[] }): CliError {
  return new CliError<CliCode>({ code, message, cause: extra.cause, hint: extra.hint, next: extra.next, exitCode: ExitCode.usage, details: { flag: extra.flag } });
}

const placeholder = (name: string): NextWord => ({ placeholder: name });

/** The backend to sign in to, the context to file the session under (null: the default name), and where the backend came from. */
export interface LoginTarget {
  backend: BackendConfig;
  context: string | null;
  from: string;
  /** This run named the backend itself, by flag or at the prompt, so a next step must name it again. */
  named: boolean;
}

/** An api endpoint that names no backend, as the usage error that says what to pass, or how to add the backend first. */
function endpointProblem(error: EndpointError, endpoint: string, ctx: CommandContext): CliError {
  if (error.reason !== 'not-derivable') {
    return usageError('invalid-input', error.message, { hint: 'Pass the api GraphQL endpoint, for example --api-endpoint https://api.example.com/graphql.', flag: '--api-endpoint' });
  }
  // The layer repeats a --context of this run in every step, so a named context is not written twice.
  const named = ctx.globals.context as string | undefined;
  return usageError('invalid-input', error.message, {
    hint: 'Add the backend with every plane first, then sign in to that context.',
    flag: '--api-endpoint',
    next: [
      ctx.next(['context', 'add', endpoint, '--name', named ?? placeholder('name'), ...(['auth', 'modules', 'agent', 'compute'].flatMap((plane) => [`--${plane}-endpoint`, placeholder('url')]))], 'Add the backend with every plane'),
      ctx.next(['login', ...(named ? [] : ['--context', placeholder('name')]), '--email', placeholder('email'), ...passwordWords(ctx.interactive)], 'Then sign in to it')
    ]
  });
}

/** `--context` checked, without requiring the context to exist: a sign-in may file a new one. */
function contextToFile(ctx: CommandContext): string | null {
  const named = ctx.globals.context as string | undefined;
  if (named === undefined) return null;
  try {
    return checkContextName(named);
  } catch (error) {
    if (!(error instanceof ContextNameError)) throw error;
    throw usageError('invalid-input', error.message, { flag: '--context' });
  }
}

/**
 * Where `login` signs in, as every binary chooses it (`signInTarget`): the backend the session resolves to
 * (CONSTRUCTIVE_API_ENDPOINT, else the context), also when --api-endpoint names its api endpoint; another
 * --api-endpoint is a new backend filed under --context when given; with neither, a prompt.
 */
export async function loginTarget(input: { api_endpoint?: string }, ctx: CommandContext, command: 'login' | 'signup' | 'password reset' = 'login'): Promise<LoginTarget> {
  const store = openCliStore(ctx);
  const context = contextToFile(ctx) ?? undefined;
  const asTarget = (target: Extract<SignInTarget, { kind: 'target' }>, typed: string): LoginTarget => ({
    backend: target.backend,
    context: target.context,
    named: target.from === 'api-endpoint',
    from: target.from === 'api-endpoint' ? typed : target.from === 'environment' ? 'CONSTRUCTIVE_API_ENDPOINT' : `the context "${target.context}"`
  });
  const typedTarget = (api: string, typed: string): LoginTarget => {
    try {
      return asTarget(signInTarget({ store, env: ctx.env, context, api }), typed);
    } catch (error) {
      if (error instanceof EndpointError) throw endpointProblem(error, api, ctx);
      throw error;
    }
  };
  if (input.api_endpoint !== undefined) return typedTarget(input.api_endpoint, '--api-endpoint');
  const resolved = signInTarget({ store, env: ctx.env, context });
  switch (resolved.kind) {
  case 'target':
    return asTarget(resolved, '--api-endpoint');
  case 'unusable':
    // The person's session says why, in the CLI's words: a wrong variable, a conflict, or a context to repair.
    throw signedOutError(openPersonSession(ctx));
  case 'no-backend':
    break;
  default: {
    const unknown: never = resolved;
    throw new Error(`Unknown sign-in target ${JSON.stringify(unknown)}.`);
  }
  }
  if (!ctx.interactive) {
    throw usageError('missing-input', `"${CLI_NAME} ${command}" needs --api-endpoint, because no backend is chosen yet.`, {
      cause: `There is no active context and CONSTRUCTIVE_API_ENDPOINT is not set, and ${NO_PROMPT_CAUSE}.`,
      hint: 'Pass the api GraphQL endpoint of the backend, for example --api-endpoint https://api.example.com/graphql.',
      flag: '--api-endpoint'
    });
  }
  const answers = await ctx.prompter.prompt<{ api_endpoint?: string }>({}, [
    { type: 'text', name: 'api_endpoint', message: 'API GraphQL endpoint (for example https://api.example.com/graphql)', required: true }
  ]);
  return typedTarget(String(answers.api_endpoint ?? ''), 'the prompt');
}

const targetLine = (target: LoginTarget): string => `Signing in to ${target.backend.apiEndpoint} (from ${target.from}).`;

/** What the backend said of the credential, after a comma; nothing when it accepted it, since that is the usual case. */
function checkWords(check: CredentialCheck): string {
  if (check.kind === 'accepted') return ', accepted';
  return `, ${check.kind === 'rejected' ? 'rejected' : 'not checked'} (${check.reason})`;
}

const backendWords = (apiEndpoint: string | null, context: string | null): string =>
  apiEndpoint ? `${apiEndpoint}${context ? ` (context ${context})` : ''}` : 'none';

function credentialWords(credential: WhoamiData['credential']): string {
  const kind = credential.kind === 'api-key' ? 'API key' : 'access token';
  const source = credential.source === 'environment' ? ' from the environment' : '';
  return `${kind}${source}${credential.expiresAt ? `, ends ${dayOf(credential.expiresAt)}` : ''}`;
}

function whoamiText(data: WhoamiData): string {
  const backend: string[] = ['backend', backendWords(data.apiEndpoint, data.context)];
  const rows = data.agent
    ? [...agentRows(data.agent, data.account, checkWords(data.check)), backend]
    : [
      ['account', data.account.email ?? `user ${data.account.userId}`],
      backend,
      ['key', `${credentialWords(data.credential)}${checkWords(data.check)}`],
      ...(data.security ? securityRows(data.security, data.credential) : [])
    ];
  return pairs(data.projectAgent ? [...rows, ['agent', projectAgentLine(data.projectAgent)]] : rows);
}

/** The one line a sign-in prints: who, where, and when the key ends. */
function loginText(data: WhoamiData): string {
  const where = data.context ? ` (context ${data.context})` : data.apiEndpoint ? ` on ${data.apiEndpoint}` : '';
  const ends = data.credential.expiresAt ? ` Key ends ${dayOf(data.credential.expiresAt)}.` : '';
  return `Signed in as ${data.account.email ?? `user ${data.account.userId}`}${where}.${ends}`;
}

/** The context the resolved session belongs to: null for a backend the environment names. */
function sessionContext(session: Session): string | null {
  const { state } = session;
  return state.kind === 'signed-in' || state.kind === 'signed-out' || state.kind === 'issuer-mismatch' ? state.context : session.context;
}

function whoamiData(session: Session, account: ActiveAccount, backend: ActiveBackend | null, check: CredentialCheck): WhoamiData {
  return {
    context: sessionContext(session),
    apiEndpoint: backend?.apiEndpoint ?? null,
    account: { userId: account.userId, ...(account.email ? { email: account.email } : {}) },
    credential: account.credential,
    check,
    ...(agentOf(session) ? { agent: agentOf(session) } : {})
  };
}

const login: ImmediateCommand<typeof LoginInput, WhoamiData> = {
  name: 'login',
  summary: 'Sign in with email and password or through your browser',
  description:
    'Signs in, makes an API key that lasts 30 days, stores it in your store, and makes the backend the active context. ' +
    'Passing --api-endpoint creates or selects that context in one step. ' +
    'Use --browser to sign in through your system browser (for example with Google), or pass --email for email and password sign-in. ' +
    'For password sign-in, the password comes from a prompt on a terminal, or from stdin with --password-stdin, never from a flag. ' +
    'An account with a second factor then needs its code: a terminal asks for it, and a script gives it on the run after, with --code-stdin.',
  effect: 'write',
  immediate: true,
  input: LoginInput,
  examples: [
    { command: `${CLI_NAME} login --api-endpoint https://api.example.com/graphql --browser`, description: 'Sign in through your browser (for example with Google)' },
    { command: `${CLI_NAME} login --api-endpoint https://api.example.com/graphql --email you@example.com`, description: 'On a terminal: the password is prompted' },
    { command: `printf %s "$PASSWORD" | ${CLI_NAME} login --email you@example.com --password-stdin`, description: 'From a script or an agent' },
    { command: `printf %s "$CODE" | ${CLI_NAME} login --email you@example.com --code-stdin`, description: 'The run after, for an account with a second factor' }
  ],
  async run(input, ctx) {
    personOnly(ctx, 'login');
    if (input.provider !== undefined) {
      if (!input.browser) {
        throw usageError('invalid-input', '--provider is used only with --browser.', {
          hint: input.provider.trim()
            ? `Run \`${CLI_NAME} login --browser --provider ${input.provider.trim()}\`.`
            : `Run \`${CLI_NAME} login --browser\`.`,
          flag: '--provider'
        });
      }
      if (!input.provider.trim()) {
        throw usageError('invalid-input', '--provider cannot be empty.', {
          hint: `Pass a provider slug such as --provider google, or omit --provider to use the default browser provider.`,
          flag: '--provider'
        });
      }
    }
    if (input.browser && input.email !== undefined) {
      throw usageError('invalid-input', '--browser cannot be combined with --email.', {
        hint: 'Use --browser on its own in a terminal, or use --email with password sign-in.',
        flag: '--browser'
      });
    }
    if (input.browser && (input.password_stdin || input.code_stdin)) {
      throw usageError('invalid-input', '--browser cannot be combined with --password-stdin or --code-stdin.', {
        hint: 'Use --browser on its own in a terminal, or use --email with --password-stdin.',
        flag: '--browser'
      });
    }
    if (!input.browser && !input.email) {
      throw usageError('missing-input', `"${CLI_NAME} login" needs --email, or pass --browser to sign in through your browser.`, {
        hint: `Pass --email <email>, or run \`${CLI_NAME} login --browser\`.`,
        flag: '--email'
      });
    }
    if (input.browser && input.api_endpoint !== undefined) {
      const checked = await loginTarget(input, ctx);
      if (!hostedPagesOrigin(checked.backend)) {
        throw usageError(
          'invalid-input',
          `Browser sign-in requires a standard Constructive backend (api.<domain>), so "${checked.backend.apiEndpoint}" cannot open a hosted sign-in page.`,
          {
            hint: `Use --email and --password-stdin for a custom endpoint, or pass a standard api.<domain> endpoint.`,
            flag: '--api-endpoint'
          }
        );
      }
    }
    if (input.browser && !ctx.interactive) {
      throw new CliError<CliCode>({
        code: 'person-required',
        message: `"${CLI_NAME} login --browser" opens a browser and must be run by the person in their own terminal.`,
        cause: NO_PROMPT_CAUSE,
        hint: 'Hand the command in meta.next to the person to run in their terminal.',
        exitCode: ExitCode.signInRequired,
        userActionRequired: true,
        next: [
          ctx.followUp([], {
            why: 'Run browser sign-in in your own terminal',
            drop: ['json', 'format', 'no-input', 'tty']
          })
        ]
      });
    }
    const target = await loginTarget(input, ctx);
    const { backend } = target;
    const store = openCliStore(ctx);
    const endpoint = target.named ? ['--api-endpoint', target.backend.apiEndpoint] : [];
    let result;
    if (input.browser) {
      ctx.stderr.write(`${targetLine(target)}\n`);
      try {
        result = await browserSignIn({
          store,
          backend,
          ...(target.context ? { context: target.context } : {}),
          ...(input.provider ? { provider: input.provider.trim() } : {}),
          signal: ctx.signal,
          onUrl: ({ url, displayName, opened }) => {
            const safeName = visibleText(displayName);
            ctx.stderr.write(
              opened
                ? `Opened ${safeName} sign-in in your browser.\n`
                : `Open this URL in your browser to sign in with ${safeName}:\n`
            );
            ctx.stderr.write(`  ${url}\n`);
            ctx.stderr.write('Finish signing in in the browser, then click the return button on the confirmation page to complete CLI login.\n');
          }
        });
      } catch (error) {
        if (error instanceof OperationStoppedError) throw new CliError<CliCode>({ code: 'interrupted', message: error.message, exitCode: ExitCode.interrupted, details: { signedIn: false } });
        if (error instanceof SignInError) throw signInFailed(error, undefined, undefined, { browser: true });
        if (error instanceof ContextInUseError) throw contextInUse(error, ctx, 'Then sign in again');
        throw error;
      }
    } else {
      const email = input.email as string;
      const step = { store, context: target.context ?? contextNameFor(backend), authEndpoint: backend.authEndpoint, email, command: 'login', prompt: 'Password', cause: targetLine(target) };
      try {
        result = await withSignInProof(ctx, input, step, (proof) =>
          signIn({ store, backend, ...(target.context ? { context: target.context } : {}), email, signal: ctx.signal, ...proof })
        );
      } catch (error) {
        if (error instanceof OperationStoppedError) throw new CliError<CliCode>({ code: 'interrupted', message: error.message, exitCode: ExitCode.interrupted, details: { signedIn: false } });
        if (error instanceof SignInError) {
          throw signInFailed(error, undefined, {
            command: 'signup',
            resend: resendStep(ctx.next, 'signup', email, target.named ? target.backend.apiEndpoint : undefined),
            browser: ctx.next(['login', ...endpoint, '--browser'], 'Sign in through your browser (for example with Google)', AS_PERSON),
            forgotten: {
              hint: `If the password is forgotten, \`${CLI_NAME} password reset --email <email>\` has a reset link emailed.`,
              next: [ctx.next(['password', 'reset', ...endpoint, '--email', email], 'Have a reset link emailed, if the password is forgotten', AS_PERSON)]
            }
          });
        }
        if (error instanceof ContextInUseError) throw contextInUse(error, ctx, 'Then sign in again');
        throw error;
      }
    }
    const { session: signedIn, context, previousKey } = result;
    const expiresAt = signedIn.apiKey ? signedIn.apiKeyExpiresAt : signedIn.accessTokenExpiresAt;
    const data: WhoamiData = {
      context,
      apiEndpoint: backend.apiEndpoint,
      account: { userId: signedIn.userId, ...(signedIn.email ? { email: signedIn.email } : {}) },
      credential: { kind: signedIn.apiKey ? 'api-key' : 'access-token', source: 'session', ...(expiresAt ? { expiresAt } : {}) },
      check: { kind: 'accepted' }
    };
    const warnings = [revocationWarning(previousKey, 'the replaced session')].filter((warning): warning is string => !!warning);
    if (ctx.signal.aborted) {
      throw new CliError<CliCode>({
        code: 'interrupted',
        message: [`The sign-in was stored before the stop: ${signedIn.email || signedIn.userId} is signed in under the context "${context}".`, ...warnings].join(' '),
        exitCode: ExitCode.interrupted,
        details: { signedIn: true, context }
      });
    }
    // A directory with a binding keeps it: a script that runs the first step must not make a second database.
    const unbound = (await boundDatabaseId(ctx.cwd, await openSession(ctx))).status === 'absent';
    return {
      data,
      text: loginText(data),
      warnings: warnings.length ? warnings : undefined,
      next: [
        ...(unbound ? [ctx.next(['db', 'create', placeholder('database_name')], 'Create a database for this directory')] : []),
        ctx.next(['status'], 'See the account, the backend and the bound database')
      ]
    };
  }
};

const SignUpInput = z.object({
  email: z.string().describe('Email of the new account'),
  api_endpoint: LoginInput.shape.api_endpoint,
  ...PASSWORD_STDIN,
  ...SIGN_UP_FLAGS
});

type SignUpResult = SignUpData & { apiEndpoint: string };

const signup: ImmediateCommand<typeof SignUpInput, SignUpResult> = {
  name: 'signup',
  summary: 'Create an account with email and password',
  description:
    'Asks the backend for a new account, and stores nothing: the backend emails a confirmation link to the address, and the account signs in with login once the link is opened. ' +
    'The backend is the one login would sign in to: --api-endpoint, else CONSTRUCTIVE_API_ENDPOINT, else the context. ' +
    'The password comes from a prompt on a terminal, or from stdin with --password-stdin, never from a flag. --resend only sends the confirmation email again, and --confirm confirms the address with no browser: it reads the link of that email and then the same password, from prompts or as two lines of stdin with --password-stdin.',
  effect: 'write',
  immediate: true,
  input: SignUpInput,
  examples: [
    { command: `${CLI_NAME} signup --api-endpoint https://api.example.com/graphql --email you@example.com`, description: 'On a terminal: the password is prompted' },
    { command: `printf %s "$PASSWORD" | ${CLI_NAME} signup --api-endpoint https://api.example.com/graphql --email you@example.com --password-stdin`, description: 'From a script or an agent' },
    { command: `${CLI_NAME} signup --api-endpoint https://api.example.com/graphql --email you@example.com --resend`, description: 'Send the confirmation email again' },
    { command: `printf '%s\\n%s' "$LINK" "$PASSWORD" | ${CLI_NAME} signup --api-endpoint https://api.example.com/graphql --email you@example.com --confirm --password-stdin`, description: 'Confirm the address with the link of the email, without a browser' }
  ],
  async run(input, ctx) {
    personOnly(ctx, 'signup', 'creates the account of a person, and an agent has no part in it');
    const target = await loginTarget(input, ctx, 'signup');
    const { backend } = target;
    const signedUp = await runSignUp(ctx, input, {
      authEndpoint: backend.authEndpoint,
      command: 'signup',
      prompt: 'Password for the new account',
      cause: `Signing up at ${backend.apiEndpoint} (from ${target.from}).`,
      ...(target.named ? { apiEndpoint: backend.apiEndpoint } : {})
    });
    // login repeats the backend this run named, by flag or at the prompt, so the step works before any context is stored.
    const endpoint = target.named ? ['--api-endpoint', backend.apiEndpoint] : [];
    return {
      data: { ...signedUp, apiEndpoint: backend.apiEndpoint },
      text: signUpText(signedUp, input.resend, `The backend at ${backend.apiEndpoint}`),
      next: [
        ctx.next(['login', ...endpoint, '--email', signedUp.email, ...passwordWords(ctx.interactive)], signedUp.confirmation === 'confirmed' ? 'Sign in' : 'Sign in, once the link in the confirmation email is opened or given to signup --confirm'),
        ...(input.resend || signedUp.confirmation === 'confirmed' ? [] : [ctx.next(['signup', ...endpoint, '--email', signedUp.email, '--resend'], 'Send the confirmation email again, if none came')])
      ]
    };
  }
};

export interface LogoutData {
  context: string | null;
  signedOut: boolean;
  /** What happened to the API key of the removed session; null when nothing was stored. */
  key: KeyRevocation | null;
  /** The person's agents under the context: each keeps its own key, so a sign-out does not end them. */
  agents?: { name: string; keyExpiresAt?: string }[];
}

/** The agents filed under `context`, which a sign-out leaves live, and the steps that delete them: deleting needs the person signed in. */
function agentsLeft(session: Session, context: string | null, ctx: CommandContext): { agents: LogoutData['agents']; text: string[]; next: NextStep[] } {
  const agents = context ? listAgents({ store: session.store, context }) : [];
  if (!agents.length) return { agents: undefined, text: [], next: [] };
  return {
    agents: agents.map((info) => (info.state === 'unreadable' ? { name: info.name } : { name: info.name, keyExpiresAt: info.keyExpiresAt })),
    text: agents.map((info) =>
      `! Agent ${info.name} keeps its own key${info.state === 'unreadable' ? '' : ` until ${dayOf(info.keyExpiresAt)}`}. To end it, sign in again and run: ${CLI_NAME} agent delete ${info.name}`),
    next: [
      ctx.next(['login', '--email', placeholder('email'), ...passwordWords(ctx.interactive)], 'Sign in again: removing an agent needs the person signed in'),
      ...agents.map((info) => ctx.next(['agent', 'delete', info.name], 'Then delete the agent, which ends its credential'))
    ]
  };
}

const logout: ImmediateCommand<InputSchema, LogoutData> = {
  name: 'logout',
  summary: 'Sign out and revoke the key',
  description:
    'Signs out of the session of --context, else of the active one: it revokes the API key, and removes the stored session even when the key cannot be revoked. ' +
    'A session from the environment has nothing stored to remove.',
  effect: 'write',
  immediate: true,
  async run(_input, ctx) {
    personOnly(ctx, 'logout');
    const session = openPersonSession(ctx);
    const result = await signOut({ store: session.store, session: session.state });
    switch (result.kind) {
    case 'not-signed-in': {
      const where = result.context ? ` to "${result.context}"` : '';
      const left = agentsLeft(session, result.context, ctx);
      return {
        data: { context: result.context, signedOut: false, key: null, ...(left.agents ? { agents: left.agents } : {}) },
        text: [`No one was signed in${where}.`, ...left.text].join('\n'),
        next: left.next.length ? left.next : signInSteps(session)
      };
    }
    case 'from-environment':
      return {
        data: { context: null, signedOut: false, key: null },
        text: 'The session comes from CONSTRUCTIVE_USER_ID and CONSTRUCTIVE_ACCESS_TOKEN, so nothing is stored to remove. Unset those variables to sign out.'
      };
    case 'cleared': {
      const warning = revocationWarning(result.key, 'the removed session');
      const left = agentsLeft(session, result.context, ctx);
      return {
        data: { context: result.context, signedOut: true, key: result.key, ...(left.agents ? { agents: left.agents } : {}) },
        text: [`Signed out of ${result.context}: the session is removed, and ${KEY_TEXT[result.key.kind]}.`, ...left.text].join('\n'),
        warnings: warning ? [warning] : undefined,
        next: left.next.length ? left.next : [ctx.next(['login', '--email', placeholder('email'), ...passwordWords(ctx.interactive)], 'Sign in again')]
      };
    }
    default: {
      const unknown: never = result;
      throw new Error(`Unknown sign-out result ${JSON.stringify(unknown)}.`);
    }
    }
  }
};

const whoami: ReadCommand<InputSchema, WhoamiData> = {
  name: 'whoami',
  summary: 'Show who is signed in',
  description:
    'Asks the backend whether it accepts the credential, and, for the person, whether the email is confirmed and which second factors are on. ' +
    'The key login makes carries no second factor, so db delete, password change and the mfa commands ask for the password or a code. ' +
    'Fails with signed-out (exit 4) when there is no usable credential, or the backend rejects it. Never prints a token.',
  effect: 'read',
  async run(_input, ctx) {
    const { session, check } = await checkedCredential(ctx, await openSession(ctx));
    const account = activeAccount(session);
    if (!account || !check) throw signedOutError(session);
    if (check.kind === 'rejected') throw rejectedError(session, check);
    const projectAgent = await projectAgentOf(session, ctx.cwd);
    const security = session.agent ? undefined : await accountSecurity(session, account.email);
    const data: WhoamiData = { ...whoamiData(session, account, activeBackend(session), check), ...(projectAgent ? { projectAgent } : {}), ...(security ? { security } : {}) };
    const warning = keyEndWarning(session, account);
    return { data, text: whoamiText(data), ...(warning ? { warnings: [warning] } : {}), ...(projectAgent ? { next: [projectAgentStep(ctx, 'whoami', projectAgent)] } : {}) };
  }
};

/** What the backend's server says it runs (GET /version), or why that is not known. */
export type ServerVersion =
  | { status: 'known'; name: string; version: string; commit: string | null }
  | { status: 'unknown'; reason: 'no-version-route' | 'unreachable' | 'bad-answer'; url: string; detail?: string };

/** How status asks the server its version: the fetch and the limit. The tests give it a fetch that reaches no network. */
export const versionRequest: { fetch: typeof fetch; timeoutMs: number } = { fetch: backendFetch(), timeoutMs: 3000 };

/** GET /version beside the api endpoint; it never throws, so status never fails on it. */
async function serverVersion(apiEndpoint: string, signal: AbortSignal | undefined): Promise<ServerVersion> {
  const url = new URL('version', apiEndpoint).href;
  let response: Response;
  try {
    const timeout = AbortSignal.timeout(versionRequest.timeoutMs);
    response = await versionRequest.fetch(url, { headers: { Accept: 'application/json' }, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  } catch {
    return { status: 'unknown', reason: 'unreachable', url };
  }
  if (response.status === 404) return { status: 'unknown', reason: 'no-version-route', url };
  const body: unknown = await response.json().catch((): undefined => undefined);
  const { name, version, commit } = (body ?? {}) as Record<string, unknown>;
  const commitOrNull = commit === null ? null : typeof commit === 'string' ? commit || null : undefined;
  if (response.ok && typeof name === 'string' && typeof version === 'string' && commitOrNull !== undefined) {
    return { status: 'known', name, version, commit: commitOrNull };
  }
  return { status: 'unknown', reason: 'bad-answer', url, detail: response.ok ? 'the body is not { name, version, commit }' : `HTTP ${response.status}` };
}

function serverWords(server: ServerVersion): string {
  if (server.status === 'known') return `${server.name} ${server.version}${server.commit ? ` (commit ${server.commit})` : ''}`;
  return {
    'no-version-route': 'version unknown (no /version route)',
    unreachable: `version unknown (no answer within ${versionRequest.timeoutMs / 1000} s)`,
    'bad-answer': `version unknown (${server.detail})`
  }[server.reason];
}

export interface StatusData {
  context: string | null;
  backend: ActiveBackend | null;
  /** What the backend's server runs; null without a backend. */
  server: ServerVersion | null;
  /** The planes the context lacks; present only for an incomplete context. */
  missingPlanes?: Plane[];
  /** Why the stored session cannot be used, for example one another backend issued. */
  problem?: string;
  signedIn: boolean;
  account: { userId: string; email?: string } | null;
  credential: ActiveAccount['credential'] | null;
  /** What the backend said of the credential, when one is signed in. */
  check: CredentialCheck | null;
  database: DatabaseState;
  /** Under --as: the agent that acts. */
  agent?: AgentView;
  /** Without --as: the agent the project binding names, whose run this is not. */
  projectAgent?: ProjectAgent;
  /** The app user signed in to the app of the bound database; absent with no bound database. */
  app?: AppUser;
  /** For the person signed in: whether the email is confirmed, and the second factors that are on. */
  security?: AccountSecurity;
}

function statusNext(session: Session, data: StatusData): NextStep[] {
  if (data.missingPlanes) return [repairStep(session.store, data.context, session.next)];
  if (!data.signedIn || data.check?.kind === 'rejected') return signInSteps(session);
  return databaseNext(data.database, session);
}

function accountRows(data: StatusData): string[][] {
  const check = data.check ? checkWords(data.check) : '';
  if (data.problem) return [['account', data.account ? `${data.account.email ?? data.account.userId}: ${data.problem}` : data.problem]];
  if (data.agent && data.account) return agentRows(data.agent, data.account, check);
  if (!data.account) return [['account', 'signed out']];
  const source = data.credential.source === 'environment' ? ' (from the environment)' : '';
  return [
    ['account', `${data.account.email ?? data.account.userId}${source}${check}`],
    ...(data.security ? securityRows(data.security, data.credential) : [])
  ];
}

function backendRow(data: StatusData): string[] {
  if (data.backend) {
    return ['backend', `${backendWords(data.backend.apiEndpoint, data.context)}${data.backend.source === 'environment' ? ' (from CONSTRUCTIVE_API_ENDPOINT)' : ''}`];
  }
  return ['backend', data.missingPlanes ? `context ${data.context} lacks the ${planeList(data.missingPlanes)}` : 'none chosen'];
}

function appUserWords({ database, user }: AppUser): string {
  if (!user) return `none signed in to the app of ${database.name}`;
  return `${user.email || user.userId}, on the app of ${database.name}${user.expiresAt ? ` until ${dayOf(user.expiresAt)}` : ''}`;
}

function statusText(data: StatusData): string {
  return pairs([
    backendRow(data),
    ...(data.server ? [['server', serverWords(data.server)]] : []),
    ...accountRows(data),
    ...(data.projectAgent ? [['agent', projectAgentLine(data.projectAgent)]] : []),
    ['database', databaseText(data.database)],
    ...(data.app ? [['app user', appUserWords(data.app)]] : [])
  ]);
}

const status: ReadCommand<InputSchema, StatusData> = {
  name: 'status',
  summary: 'Show the backend, account and database',
  description:
    'Asks the backend once whether it accepts the credential, once about the bound database, and its server which version it runs (GET /version); ' +
    'for the person signed in, also whether the email is confirmed and which second factors are on. ' +
    'Never fails for a missing piece: the data says what is missing, and next names the command for it. Never prints a token.',
  effect: 'read',
  async run(_input, ctx) {
    const opened = await openSession(ctx);
    configureTools(opened);
    const backend = activeBackend(opened);
    const version = backend ? serverVersion(backend.apiEndpoint, ctx.signal) : null;
    const { session, check } = await checkedCredential(ctx, opened);
    const account = activeAccount(session);
    const problem = session.state.kind === 'issuer-mismatch' || session.state.kind === 'invalid-backend' || session.state.kind === 'agent-unusable'
      ? sessionProblem(session.state)
      : check?.kind === 'rejected' && !session.agent ? rejectedWords(session) : null;
    const projectAgent = await projectAgentOf(session, ctx.cwd);
    const app = await appUserOf(session, ctx.cwd);
    const security = account && check?.kind === 'accepted' && !session.agent ? await accountSecurity(session, account.email) : undefined;
    const data: StatusData = {
      context: sessionContext(session),
      backend,
      ...(session.state.kind === 'incomplete-backend' ? { missingPlanes: session.state.missing } : {}),
      ...(problem ? { problem } : {}),
      signedIn: account !== null && check?.kind !== 'rejected',
      account: account ? { userId: account.userId, ...(account.email ? { email: account.email } : {}) } : null,
      credential: account?.credential ?? null,
      check,
      database: await databaseState(ctx.cwd, session),
      server: await version,
      ...(agentOf(session) ? { agent: agentOf(session) } : {}),
      ...(projectAgent ? { projectAgent } : {}),
      ...(app ? { app } : {}),
      ...(security ? { security } : {})
    };
    const warning = account && check?.kind !== 'rejected' ? keyEndWarning(session, account) : undefined;
    return {
      data,
      text: statusText(data),
      ...(warning ? { warnings: [warning] } : {}),
      next: [
        ...statusNext(session, data),
        ...(data.signedIn && data.check?.kind !== 'rejected' && data.database.status === 'unbound'
          ? [ctx.next(['app', 'blueprints'], 'Build a full web app end-to-end: inspect curated blueprints, then run app apply --spec <@app-spec.json> (provisions a site-enabled database automatically)')]
          : []),
        ...(data.projectAgent ? [projectAgentStep(ctx, 'status', data.projectAgent)] : []),
        ...(app?.user ? [ctx.next(['app', 'logout'], 'Sign the app user out of the app of this directory')] : []),
        ...(app && !app.user && data.database.status === 'found'
          ? appSignInSteps(
            ctx,
            session.agent ? undefined : account?.email,
            `Sign in to the app ${app.database.name} as its owner, with the person's own email and password: app members, records, and app deploy act as that sign-in`,
            `Or sign in to the app ${app.database.name} as its database owner through your browser (for Google/SSO accounts)`
          )
          : [])
      ]
    };
  }
};

export const accountCommands = [signup, login, logout, whoami, status];

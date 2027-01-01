import { CliError, type CommandContext, ExitCode, type ImmediateCommand, type NextStep, visibleText } from '@agentic-kit/command';
import { appTokenExpiry, type ProjectApi, projectBindingFromFile, readProjectFile } from '@agentic-kit/db-tools';
import { appAuthEndpoint, appBrowserSignIn, type AppSession, appSignIn, appSignOut, EndpointError, loadAppSession, OperationStoppedError, SignInError } from '@agentic-kit/session';
import { z } from 'zod';

import type { CliCode } from '../errors';
import { activeAccount, type ActiveBackend, activeBackend, AFTER_APP_SIGN_IN, appSignInSteps, AS_PERSON, CLI_NAME, CODE_STDIN, NO_PROMPT_CAUSE, openPersonSession, openSession, PASSWORD_STDIN, passwordWords, personOnly, resendStep, runSignUp, type Session, SIGN_UP_FLAGS, signedOutError, signInFailed, type SignUpData, signUpText, withSignInProof } from '../session';
import { readBoundDatabase } from './bound-database';

function singleLine(text: string): string {
  return visibleText(text).replace(/[\r\n\t]+/g, ' ').trim();
}

async function boundOwnerEmail(session: Session, cwd: string): Promise<string | undefined> {
  const account = activeAccount(session);
  const email = account?.email ? singleLine(account.email) : '';
  if (!email || !session.context) return undefined;
  const file = await readProjectFile(cwd);
  if (file.kind === 'failed') return undefined;
  const binding = projectBindingFromFile(file.value, session.context, session.store);
  if (binding.kind !== 'ok') return undefined;
  const scopeUserId = binding.value.project.scope?.userId;
  if (scopeUserId && scopeUserId !== account?.userId) return undefined;
  return email;
}

/** The app this directory is bound to: its database, the context its sign-in is kept under, and that sign-in, if any. */
export type BoundApp = { database: { id: string; name: string }; api: ProjectApi; context: string; backend: ActiveBackend; signIn: AppSession | null };

/**
 * The app of the database bound to `ctx.cwd`, on the backend of `session`. An app sign-in is kept under a stored
 * context, so a backend the environment gives has none.
 */
export async function boundApp(session: Session, ctx: CommandContext, options: { refreshEndpoints?: boolean } = {}): Promise<BoundApp> {
  const backend = activeBackend(session);
  if (!backend) throw signedOutError(session);
  if (!session.context) {
    throw new CliError<CliCode>({
      code: 'invalid-input',
      message: 'The backend of this run comes from the environment, and an app sign-in is kept under a stored context, so there is none to use.',
      hint: `Unset the CONSTRUCTIVE_* endpoint variables and run "${CLI_NAME} env set <target>" (or "${CLI_NAME} context use <name>").`,
      exitCode: ExitCode.usage
    });
  }
  const { id, name, api } = await readBoundDatabase(ctx, session.context, options.refreshEndpoints ? session : undefined);
  return { database: { id, name }, api, context: session.context, backend, signIn: loadAppSession(session.store, session.context, id) };
}

function boundAppAuthEndpoint(app: BoundApp) {
  try {
    return appAuthEndpoint(app.api);
  } catch (error) {
    if (!(error instanceof EndpointError)) throw error;
    throw new CliError<CliCode>({
      code: 'invalid-input',
      message: error.message,
      hint: 'Bind the directory to a database with a published auth endpoint.',
      exitCode: ExitCode.usage
    });
  }
}

/** The app user signed in to the app of the database bound to a directory, as status shows it; `user` is null when there is none. */
export type AppUser = { database: { id: string; name: string }; user: { userId: string; email: string; expiresAt?: string } | null };

/**
 * The app sign-in of the database bound to `cwd`, for status: null with no stored context, no bound database name, or a
 * binding status reports as not valid. It never throws, so status never fails on it.
 */
export async function appUserOf(session: Session, cwd: string): Promise<AppUser | null> {
  if (!session.context) return null;
  const file = await readProjectFile(cwd);
  if (file.kind === 'failed') return null;
  const binding = projectBindingFromFile(file.value, session.context, session.store);
  if (binding.kind !== 'ok') return null;
  const database = { id: binding.value.databaseId, name: binding.value.api.name };
  let signIn: AppSession | null;
  try {
    signIn = loadAppSession(session.store, session.context, database.id);
  } catch {
    return null;
  }
  const user = signIn ? { userId: signIn.userId, email: signIn.email, ...(signIn.accessTokenExpiresAt ? { expiresAt: signIn.accessTokenExpiresAt } : {}) } : null;
  return { database: { id: database.id, name: database.name }, user };
}

/**
 * `steps`, which act as the user signed in to the app of this directory. With no one signed in to it, or a sign-in the
 * record tools no longer act as, the person's own sign-in to the app comes first, and each step waits for it, since only
 * the person has their password.
 */
export async function afterAppSignIn(ctx: CommandContext, steps: NextStep[]): Promise<NextStep[]> {
  if (!steps.length) return steps;
  const session = openPersonSession(ctx);
  const app = await appUserOf(session, ctx.cwd);
  if (!app || (app.user && appTokenExpiry(app.user.expiresAt).usable)) return steps;
  return [
    ...appSignInSteps(
      ctx,
      activeAccount(session)?.email,
      `Sign in to the app ${app.database.name} as its owner first, with the person's own email and password: the steps after this act as that sign-in`,
      `Or sign in to the app ${app.database.name} as its database owner through your browser (for Google/SSO accounts)`
    ),
    ...steps.map((step) => ({ ...step, when: AFTER_APP_SIGN_IN }))
  ];
}

/** A password the app refused: the app's own reset, and the owner's view of its users. */
const forgottenAppPassword = (ctx: CommandContext) => ({
  hint:
    'The app keeps its own passwords: its forgotPassword on the app-auth plane emails a link to the address, and resetPassword there sets a new password with the token of that link. ' +
    `As the owner, "${CLI_NAME} app members" lists the users of the app.`,
  next: [
    ctx.nextFor('api describe', { name: 'forgotPassword', plane: 'app-auth' }, "Read the app's own password reset"),
    ctx.next(['app', 'members'], 'See the users of the app, as its owner')
  ]
});

const AppLoginInput = z
  .object({
    email: z.string().optional().describe('Email of an account of the app (required unless --browser is given). For a database you created with password login, your Constructive email is its first owner account'),
    browser: z.boolean().optional().describe('Sign in to the app as its database owner through your browser (for Google/SSO accounts without a password)'),
    provider: z.string().optional().describe('Identity provider slug for --browser (for example google). Default: the provider enabled by the backend'),
    ...PASSWORD_STDIN,
    ...CODE_STDIN
  })
  .meta({ anyOf: [{ required: ['email'] }, { properties: { browser: { const: true } }, required: ['browser'] }] });

type AppLoginData = { database: { id: string; name: string }; account: { userId: string; email?: string }; expiresAt?: string };

const appLogin: ImmediateCommand<typeof AppLoginInput, AppLoginData> = {
  name: 'app login',
  summary: 'Sign in to the app of this directory',
  description:
    "Signs in to the app of the database bound to this directory, as one of the app's own users, and keeps the sign-in in your store for that database. " +
    "The records commands, the record tools of mcp, app deploy, app members, and api with --plane app act as that user, under the app's own row rules. " +
    `Use --browser to sign in as the database owner through your system browser (for Google/SSO accounts without a password), or pass --email for email and password sign-in. ` +
    `The app keeps its own accounts: when you created the database with email and password, your Constructive email and password are its first one, as its owner. "${CLI_NAME} app members add" makes a test user with the link of the invite the app mails to its address, to test what a second user sees; "${CLI_NAME} app signup" signs one up as the sign-up page of the app does. ` +
    'For password sign-in, the password comes from a prompt on a terminal, or from stdin with --password-stdin, never from a flag; a second factor, as login takes it.',
  effect: 'write',
  immediate: true,
  input: AppLoginInput,
  examples: [
    { command: `${CLI_NAME} app login --browser`, description: 'Sign in as the database owner through your browser (for Google/SSO accounts)' },
    { command: `printf %s "$APP_PASSWORD" | ${CLI_NAME} app login --email buyer@example.com --password-stdin`, description: 'From a script or an agent' }
  ],
  async run(input, ctx) {
    personOnly(ctx, 'app login', "signs in one of the app's own users, and an agent has no part in it");
    if (input.provider !== undefined) {
      if (!input.browser) {
        throw new CliError<CliCode>({
          code: 'invalid-input',
          message: '--provider is used only with --browser.',
          hint: input.provider.trim()
            ? `Run \`${CLI_NAME} app login --browser --provider ${input.provider.trim()}\`.`
            : `Run \`${CLI_NAME} app login --browser\`.`,
          exitCode: ExitCode.usage,
          details: { flag: '--provider' }
        });
      }
      if (!input.provider.trim()) {
        throw new CliError<CliCode>({
          code: 'invalid-input',
          message: '--provider cannot be empty.',
          hint: 'Pass a provider slug such as --provider google, or omit --provider to use the default browser provider.',
          exitCode: ExitCode.usage,
          details: { flag: '--provider' }
        });
      }
    }
    if (input.browser && input.email !== undefined) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: '--browser cannot be combined with --email.',
        hint: 'Use --browser on its own in a terminal, or use --email with password sign-in.',
        exitCode: ExitCode.usage,
        details: { flag: '--browser' }
      });
    }
    if (input.browser && (input.password_stdin || input.code_stdin)) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: '--browser cannot be combined with --password-stdin or --code-stdin.',
        hint: 'Use --browser on its own in a terminal, or use --email with --password-stdin.',
        exitCode: ExitCode.usage,
        details: { flag: '--browser' }
      });
    }
    if (!input.browser && !input.email) {
      throw new CliError<CliCode>({
        code: 'missing-input',
        message: `"${CLI_NAME} app login" needs --email, or pass --browser to sign in as the database owner through your browser.`,
        hint: `Pass --email <email>, or run \`${CLI_NAME} app login --browser\`.`,
        exitCode: ExitCode.usage,
        details: { flag: '--email' }
      });
    }
    const session = await openSession(ctx);
    const app = await boundApp(session, ctx, { refreshEndpoints: true });
    let signedIn: AppSession;
    if (input.browser) {
      if (!ctx.interactive) {
        throw new CliError<CliCode>({
          code: 'person-required',
          message: `"${CLI_NAME} app login --browser" opens a browser and must be run by the person in their own terminal.`,
          cause: NO_PROMPT_CAUSE,
          hint: 'Hand the command in meta.next to the person to run in their terminal.',
          exitCode: ExitCode.signInRequired,
          userActionRequired: true,
          next: [
            ctx.followUp([], {
              why: `Sign in to the app ${app.database.name} through your browser in your own terminal`,
              drop: ['json', 'format', 'no-input', 'tty']
            })
          ]
        });
      }
      const ownerEmail = await boundOwnerEmail(session, ctx.cwd);
      const safeDbName = singleLine(app.database.name);
      ctx.stderr.write(
        ownerEmail
          ? `Signing in to the app ${safeDbName} as its database owner (currently signed in as ${ownerEmail}) via browser SSO.\n`
          : `Signing in to the app ${safeDbName} as its database owner via browser SSO.\n`
      );
      try {
        signedIn = await appBrowserSignIn({
          store: session.store,
          context: app.context,
          backend: app.backend,
          siteOrigin: 'siteOriginOverride' in session.state ? session.state.siteOriginOverride : undefined,
          database: app.database,
          tenantAuthEndpoint: boundAppAuthEndpoint(app),
          ...(input.provider ? { provider: input.provider.trim() } : {}),
          signal: ctx.signal,
          onUrl: ({ url, displayName, opened }) => {
            const safeName = singleLine(displayName);
            ctx.stderr.write(
              opened
                ? `Opened ${safeName} sign-in in your browser.\n`
                : `Open this URL in your browser to sign in with ${safeName}:\n`
            );
            ctx.stderr.write(`  ${url}\n`);
            ctx.stderr.write('Finish signing in in the browser, then click the return button on the confirmation page to complete app owner login.\n');
          }
        });
      } catch (error) {
        if (error instanceof OperationStoppedError) throw new CliError<CliCode>({ code: 'interrupted', message: error.message, exitCode: ExitCode.interrupted, details: { signedIn: false } });
        if (error instanceof SignInError) {
          const emailFlag = ownerEmail && ownerEmail.startsWith('--') ? [`--email=${ownerEmail}`] : ownerEmail ? ['--email', ownerEmail] : [];
          const passwordFallback = ownerEmail && error.code === 'NOT_DATABASE_OWNER'
            ? [ctx.next(['app', 'login', ...emailFlag], `Or sign in to ${safeDbName} with email and password as ${ownerEmail}`, AS_PERSON)]
            : undefined;
          throw signInFailed(error, passwordFallback, undefined, { browser: true, ownerEmail });
        }
        throw error;
      }
    } else {
      const email = input.email as string;
      const authEndpoint = boundAppAuthEndpoint(app);
      const step = {
        store: session.store,
        context: app.context,
        authEndpoint,
        email,
        command: 'app login',
        prompt: 'App password',
        cause: `the app ${app.database.name}`
      };
      try {
        signedIn = await withSignInProof(ctx, input, step, (proof) => appSignIn({ store: session.store, context: app.context, authEndpoint, database: app.database, email, ...proof }));
      } catch (error) {
        if (error instanceof SignInError) {
          throw signInFailed(error, undefined, {
            command: 'app signup',
            resend: resendStep(ctx.next, 'app signup', email),
            browser: ctx.next(['app', 'login', '--browser'], `Sign in to the app ${app.database.name} as its database owner through your browser (for Google/SSO accounts)`, AS_PERSON),
            forgotten: forgottenAppPassword(ctx)
          });
        }
        throw error;
      }
    }
    const data: AppLoginData = {
      database: app.database,
      account: { userId: signedIn.userId, ...(signedIn.email ? { email: signedIn.email } : {}) },
      ...(signedIn.accessTokenExpiresAt ? { expiresAt: signedIn.accessTokenExpiresAt } : {})
    };
    return {
      data,
      text: `Signed in to the app ${app.database.name} as ${signedIn.email || signedIn.userId}.${data.expiresAt ? ` The sign-in ends ${data.expiresAt}.` : ''}`,
      next: [
        ctx.next(['records', 'add', { placeholder: 'table' }, '--records', { placeholder: 'json' }], 'Add rows as this user', AS_PERSON),
        ctx.next(['records', 'list', { placeholder: 'table' }], 'Read rows as this user', AS_PERSON)
      ]
    };
  }
};

const AppSignUpInput = z.object({
  email: z.string().describe("Email of the new account of the app: one of the app's own users"),
  ...PASSWORD_STDIN,
  ...SIGN_UP_FLAGS
});

type AppSignUpData = SignUpData & { database: { id: string; name: string } };

const appSignup: ImmediateCommand<typeof AppSignUpInput, AppSignUpData> = {
  name: 'app signup',
  summary: 'Add a user to the app of this directory',
  description:
    "Asks the app of the database bound to this directory for a new account, one of the app's own users, as its sign-up page would: a second user to test the row rules with, for example. " +
    'It stores nothing and leaves the app sign-in as it is: sign in as the new user with app login. An app that confirms addresses emails a link to open first; --resend sends it again, and --confirm confirms the address with no browser: it reads that link and then the same password, from prompts or as two lines of stdin with --password-stdin. ' +
    'The password comes from a prompt on a terminal, or from stdin with --password-stdin, never from a flag.',
  effect: 'write',
  immediate: true,
  input: AppSignUpInput,
  examples: [
    { command: `printf %s "$APP_PASSWORD" | ${CLI_NAME} app signup --email second@example.com --password-stdin`, description: 'From a script or an agent' },
    { command: `${CLI_NAME} app signup --email second@example.com --resend`, description: 'Send the confirmation email again' }
  ],
  async run(input, ctx) {
    personOnly(ctx, 'app signup', "creates one of the app's own users with a password of its own, and an agent has no part in it");
    const session = await openSession(ctx);
    const app = await boundApp(session, ctx);
    const signedUp = await runSignUp(ctx, input, {
      authEndpoint: boundAppAuthEndpoint(app),
      command: 'app signup',
      prompt: 'Password for the new app user',
      cause: `Signing up to the app ${app.database.name}.`
    });
    return {
      data: { ...signedUp, database: app.database },
      text: signUpText(signedUp, input.resend, `The app ${app.database.name}`),
      next: [
        ctx.next(['app', 'login', '--email', signedUp.email, ...passwordWords(ctx.interactive)], 'Sign in to the app as this user', AS_PERSON),
        ...(input.resend || signedUp.confirmation === 'confirmed' ? [] : [ctx.next(['app', 'signup', '--email', signedUp.email, '--resend'], 'Send the confirmation email again, if the app sends one and none came', AS_PERSON)])
      ]
    };
  }
};

const appLogout: ImmediateCommand<z.ZodObject<Record<string, never>>, { database: { id: string; name: string }; signedOut: boolean }> = {
  name: 'app logout',
  summary: 'Sign out of the app of this directory',
  description: "Ends the app sign-in of the database bound to this directory on the app's server, and removes it from your store.",
  effect: 'write',
  immediate: true,
  input: z.object({}),
  async run(_input, ctx) {
    personOnly(ctx, 'app logout', "signs the app's own user out of the app of this directory, and an agent has no part in it");
    const session = await openSession(ctx);
    const app = await boundApp(session, ctx);
    const signedOut = app.signIn ? await appSignOut({ store: session.store, context: app.context, authEndpoint: boundAppAuthEndpoint(app), databaseId: app.database.id }) : false;
    return {
      data: { database: app.database, signedOut },
      text: signedOut ? `Signed out of the app ${app.database.name}.` : `No one is signed in to the app ${app.database.name}; nothing changed.`
    };
  }
};

export const appCommands = [appLogin, appSignup, appLogout];

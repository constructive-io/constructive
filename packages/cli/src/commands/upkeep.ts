import { type ChangeCommand, CliError, type CommandContext, ExitCode, type ImmediateCommand, type InputSchema, type Planned } from '@agentic-kit/command';
import { postGraphQL } from '@agentic-kit/db-tools';
import { type Endpoint, parseResetLink, requestPasswordReset, resetPassword, SignInError, signOut } from '@agentic-kit/session';
import { z } from 'zod';

import type { CliCode } from '../errors';
import {
  type ActiveAccount,
  activeAccount,
  activeBackend,
  authStep,
  backendError,
  changeExamples,
  CLI_NAME,
  controlPlane,
  databaseLabel,
  openPersonSession,
  PASSWORD_STDIN,
  passwordWords,
  personOnly,
  type PersonSessionHandle,
  planAccount,
  readCode,
  readPassword,
  SEND_CODE,
  type Session,
  signedOutError,
  signInFailed,
  VERIFY_CODE,
  VERIFY_PASSWORD
} from '../session';
import { LoginInput, loginTarget } from './account';

const ENABLE_EMAIL_CODES = 'mutation EnableEmailCodes { enableEmailMfa(input: {}) { result } }';
const DISABLE_EMAIL_CODES = 'mutation DisableEmailCodes { disableEmailMfa(input: {}) { result } }';
const ENABLE_APP = 'mutation EnableApp { enableTotp(input: {}) { result } }';
const CONFIRM_APP = 'mutation ConfirmApp($input: ConfirmTotpSetupInput!) { confirmTotpSetup(input: $input) { result } }';
const DISABLE_APP = 'mutation DisableApp($input: DisableTotpInput!) { disableTotp(input: $input) { result } }';
const BACKUP_CODES = 'mutation BackupCodes { generateBackupCodes(input: {}) { result } }';
const CHANGE_PASSWORD = 'mutation ChangePassword($input: SetPasswordInput!) { setPassword(input: $input) { result } }';
const SEND_DELETION_TOKEN = 'mutation SendDeletionToken { sendAccountDeletionEmail(input: {}) { result } }';
const DELETE_ACCOUNT = 'mutation DeleteAccount($input: ConfirmDeleteAccountInput!) { confirmDeleteAccount(input: $input) { result } }';
const OWNED_DATABASES = 'query OwnedDatabases($owner: UUID!) { databases(first: 100, where: { ownerId: { equalTo: $owner } }, orderBy: [CREATED_AT_DESC]) { nodes { id name } } }';

/** The person signed in, or the signed-out error with the step that signs in. */
async function personSignedIn(ctx: CommandContext): Promise<{ session: PersonSessionHandle; account: ActiveAccount; who: string }> {
  const session = openPersonSession(ctx);
  const account = activeAccount(session);
  if (!account) throw signedOutError(session);
  return { session, account, who: account.email ?? `user ${account.userId}` };
}

/**
 * A second factor is set up or removed by the person, at their own terminal: it asks for the password or a code, and
 * can show a secret that must never reach an agent or a log. A run that cannot prompt stops before it sends anything.
 */
function atPersonsTerminal(ctx: CommandContext, words: string[]): void {
  if (ctx.interactive) return;
  const command = words.join(' ');
  throw new CliError<CliCode>({
    code: 'person-required',
    message: `"${CLI_NAME} ${command}" is a step for the person, in their own terminal, so nothing changed.`,
    cause: 'It asks for the password or a code at a prompt, and this run cannot ask: it has no terminal, or it runs with --json, --no-input, CI or an agent variable.',
    hint: `Ask the person to run \`${CLI_NAME} ${command}\` in their own terminal.`,
    exitCode: ExitCode.signInRequired,
    userActionRequired: true,
    next: [ctx.next(words, 'The person runs this in their own terminal')]
  });
}

/** A check that did not answer true: the backend's code when it refused, else a wrong password, code or token. */
function accepted(answer: { code: string } | { result: unknown }, what: string, command: string): void {
  if ('result' in answer && answer.result === true) return;
  if ('code' in answer) throw new CliError<CliCode>({ code: 'failed', message: `The backend refused the ${what} (${answer.code}), so nothing changed.` });
  throw new CliError<CliCode>({ code: 'invalid-credentials', message: `The backend did not accept the ${what}, so nothing changed.`, hint: `Check it, then run ${command} again.`, exitCode: ExitCode.signInRequired });
}

/** The result of a change the backend made, or its refusal as the error of the command. */
async function changed(session: Session, query: string, what: string, variables?: Record<string, unknown>): Promise<unknown> {
  const answer = await authStep(session, query, variables);
  if ('code' in answer) throw new CliError<CliCode>({ code: 'failed', message: `The backend refused to ${what} (${answer.code}), so nothing changed.` });
  return answer.result;
}

/** The password, checked by the backend, which makes the stored key fresh for the change that follows. */
async function checkPassword(ctx: CommandContext, session: Session, command: string, cause: string): Promise<void> {
  const password = await readPassword(ctx, { stdin: false, command, prompt: 'Password', cause });
  accepted(await authStep(session, VERIFY_PASSWORD, { input: { password } }), 'password', command);
}

/**
 * Two secrets of one run, the first first: two prompts on a terminal, or with --password-stdin two lines of stdin.
 * `pipe` shows the two variables a script pipes.
 */
async function readTwo(
  ctx: CommandContext,
  { stdin, command, prompts, pipe, cause }: { stdin: boolean | undefined; command: string; prompts: [string, string]; pipe: string; cause: string }
): Promise<[string, string]> {
  if (stdin || !ctx.interactive) {
    const piped = await readPassword(ctx, { stdin, command, prompt: prompts[1], cause, two: { holds: `${prompts[0].toLowerCase()}, then ${prompts[1].toLowerCase()}`, pipe } });
    const end = piped.indexOf('\n');
    if (end < 0) {
      throw new CliError<CliCode>({
        code: 'invalid-input',
        message: `${command} with --password-stdin reads two lines from stdin, ${prompts[0].toLowerCase()} and then ${prompts[1].toLowerCase()}, and stdin held one.`,
        hint: `Pipe both, for example: printf '%s\\n%s' ${pipe} | ${CLI_NAME} ${command} --password-stdin.`,
        exitCode: ExitCode.usage,
        details: { flag: '--password-stdin' }
      });
    }
    return [piped.slice(0, end).replace(/\r$/, ''), piped.slice(end + 1)];
  }
  const first = await readPassword(ctx, { stdin: false, command, prompt: prompts[0], cause });
  return [first, await readPassword(ctx, { stdin: false, command, prompt: prompts[1], cause })];
}

const MethodInput = z.object({
  method: z.enum(['email', 'app']).describe('email: codes the backend emails to the account. app: codes of an authenticator app (TOTP)')
});

type Method = z.output<typeof MethodInput>['method'];

const METHOD_WORDS: Record<Method, string> = { email: 'email codes', app: 'the authenticator app' };

export interface SecondFactorData {
  method: Method;
  on: boolean;
}

/** What the person adds to an authenticator app: the key, in groups to type, and the otpauth link for an app that reads one. */
function appKeyText(secret: string, who: string, apiEndpoint: string): string {
  const key = secret.toUpperCase();
  const issuer = new URL(apiEndpoint).hostname.replace(/^api\./, '');
  const link = `otpauth://totp/${encodeURIComponent(`${issuer}:${who}`)}?secret=${key}&issuer=${encodeURIComponent(issuer)}`;
  return [
    'Add this key to your authenticator app, then type the code it shows. Keep the key secret: it is shown only now.',
    `  key   ${key.match(/.{1,4}/g)!.join(' ')}`,
    `  link  ${link}`,
    ''
  ].join('\n');
}

const mfaAdd: ImmediateCommand<typeof MethodInput, SecondFactorData> = {
  name: 'mfa add',
  summary: 'Turn on a second factor: email codes or an authenticator app',
  description:
    'Turns on a second factor for the person signed in, after the backend checks their password: email codes, or an authenticator app, whose key it shows on the terminal for the person to add, and whose first code turns it on. ' +
    'Only the person runs it, in their own terminal: a run that cannot prompt (no terminal, --json, CI, an agent) stops with person-required (exit 4) and the step to hand to the person. ' +
    'Then a sign-in asks for a code, and db delete can ask for a code by email.',
  effect: 'write',
  immediate: true,
  input: MethodInput,
  positionals: ['method'],
  examples: [
    { command: `${CLI_NAME} mfa add email`, description: 'Turn on email codes: the password is prompted' },
    { command: `${CLI_NAME} mfa add app`, description: 'Turn on an authenticator app: it shows the key, then asks for a code' }
  ],
  async run({ method }, ctx) {
    personOnly(ctx, 'mfa add');
    atPersonsTerminal(ctx, ['mfa', 'add', method]);
    const { session, who } = await personSignedIn(ctx);
    const command = `mfa add ${method}`;
    await checkPassword(ctx, session, command, `Turning on ${METHOD_WORDS[method]} for ${who} needs your password.`);
    if (method === 'email') {
      await changed(session, ENABLE_EMAIL_CODES, 'turn email codes on');
      return { data: { method, on: true }, text: `Email codes are on for ${who}: a sign-in now asks for a code the backend emails you.`, next: [ctx.next(['whoami'], 'See the second factors that are on')] };
    }
    const secret = String(await changed(session, ENABLE_APP, 'start the set-up of an authenticator app'));
    ctx.stderr.write(appKeyText(secret, who, activeBackend(session)!.apiEndpoint));
    // The key waits on the backend until a code confirms it, so a mistyped code gets another try with the same key.
    for (let attempt = 1; ; attempt += 1) {
      const code = await readCode(ctx, { stdin: false, command, prompt: 'Code from your authenticator app', cause: 'The first code of the app turns it on.' });
      const answer = await authStep(session, CONFIRM_APP, { input: { totpValue: code.trim() } });
      if (('result' in answer && answer.result === true) || 'code' in answer || attempt === 3) {
        accepted(answer, 'code of the authenticator app', command);
        break;
      }
      ctx.stderr.write('The backend did not accept the code. Type the code the app shows now.\n');
    }
    return {
      data: { method, on: true },
      text: `The authenticator app is on for ${who}: a sign-in now asks for its code.`,
      next: [ctx.next(['mfa', 'backup-codes'], 'Make backup codes, for a sign-in without the app')]
    };
  }
};

const mfaRemove: ImmediateCommand<typeof MethodInput, SecondFactorData> = {
  name: 'mfa remove',
  summary: 'Turn off a second factor',
  description:
    'Turns off a second factor of the person signed in: email codes, after a code the backend emails, or the authenticator app, after one of its codes. ' +
    'Only the person runs it, in their own terminal: a run that cannot prompt stops with person-required (exit 4) and the step to hand to the person.',
  effect: 'write',
  immediate: true,
  input: MethodInput,
  positionals: ['method'],
  examples: [
    { command: `${CLI_NAME} mfa remove email`, description: 'Turn off email codes: it emails a code, then asks for it' },
    { command: `${CLI_NAME} mfa remove app`, description: 'Turn off the authenticator app: it asks for a code of the app' }
  ],
  async run({ method }, ctx) {
    personOnly(ctx, 'mfa remove');
    atPersonsTerminal(ctx, ['mfa', 'remove', method]);
    const { session, who } = await personSignedIn(ctx);
    const command = `mfa remove ${method}`;
    const off = { data: { method, on: false }, text: `${METHOD_WORDS[method][0].toUpperCase()}${METHOD_WORDS[method].slice(1)} ${method === 'email' ? 'are' : 'is'} off for ${who}.` };
    if (method === 'email') {
      const sent = await authStep(session, SEND_CODE);
      if ('code' in sent && sent.code === 'MFA_METHOD_NOT_ENABLED') return { ...off, text: `Email codes were not on for ${who}, so nothing changed.` };
      if ('code' in sent) throw new CliError<CliCode>({ code: 'failed', message: `The backend refused to email a code (${sent.code}), so nothing changed.` });
      const code = await readCode(ctx, { stdin: false, command, prompt: 'Code from your email', cause: `The backend emailed a code to ${who}.` });
      accepted(await authStep(session, VERIFY_CODE, { input: { code: code.trim() } }), 'code', command);
      await changed(session, DISABLE_EMAIL_CODES, 'turn email codes off');
      return off;
    }
    const code = await readCode(ctx, { stdin: false, command, prompt: 'Code from your authenticator app', cause: 'A code of the app proves it is yours.' });
    const answer = await authStep(session, DISABLE_APP, { input: { totpValue: code.trim() } });
    if ('code' in answer && answer.code === 'TOTP_NOT_ENABLED') return { ...off, text: `The authenticator app was not on for ${who}, so nothing changed.` };
    accepted(answer, 'code of the authenticator app', command);
    return off;
  }
};

const mfaBackupCodes: ImmediateCommand<InputSchema, { count: number }> = {
  name: 'mfa backup-codes',
  summary: 'Make new backup codes for the authenticator app',
  description:
    'Makes new backup codes for the person signed in, after the backend checks their password, and shows them on the terminal only: each works once in place of a code of the authenticator app, and the codes made before stop working. ' +
    'Only the person runs it, in their own terminal: a run that cannot prompt stops with person-required (exit 4) and the step to hand to the person.',
  effect: 'write',
  immediate: true,
  examples: [{ command: `${CLI_NAME} mfa backup-codes`, description: 'Make new backup codes: the password is prompted' }],
  async run(_input, ctx) {
    personOnly(ctx, 'mfa backup-codes');
    atPersonsTerminal(ctx, ['mfa', 'backup-codes']);
    const { session, who } = await personSignedIn(ctx);
    await checkPassword(ctx, session, 'mfa backup-codes', `New backup codes for ${who} need your password.`);
    const codes = String(await changed(session, BACKUP_CODES, 'make backup codes')).split(',').map((code) => code.trim()).filter(Boolean);
    ctx.stderr.write(['Keep these codes secret and safe: they are shown only now.', ...codes.map((code) => `  ${code}`), ''].join('\n'));
    return { data: { count: codes.length }, text: `Made ${codes.length} backup codes for ${who}; the codes made before stop working.` };
  }
};

const PasswordChangeInput = z.object({ ...PASSWORD_STDIN });

const passwordChange: ImmediateCommand<typeof PasswordChangeInput, { email?: string; changed: true }> = {
  name: 'password change',
  summary: 'Change the password of the account signed in',
  description:
    'Checks the current password, then sets the new one. Both come from prompts on a terminal, or with --password-stdin as two lines of stdin, the current one first; never from a flag. ' +
    'Every other sign-in and key of the account ends; the one this computer holds stays.',
  effect: 'write',
  immediate: true,
  input: PasswordChangeInput,
  examples: [
    { command: `${CLI_NAME} password change`, description: 'On a terminal: both passwords are prompted' },
    { command: `printf '%s\\n%s' "$CURRENT_PASSWORD" "$NEW_PASSWORD" | ${CLI_NAME} password change --password-stdin`, description: 'From a script' }
  ],
  async run(input, ctx) {
    personOnly(ctx, 'password change');
    const { session, account, who } = await personSignedIn(ctx);
    const [current, next] = await readTwo(ctx, {
      stdin: input.password_stdin,
      command: 'password change',
      prompts: ['Current password', 'New password'],
      pipe: '"$CURRENT_PASSWORD" "$NEW_PASSWORD"',
      cause: `Changing the password of ${who}.`
    });
    accepted(await authStep(session, VERIFY_PASSWORD, { input: { password: current } }), 'current password', 'password change');
    if ((await changed(session, CHANGE_PASSWORD, 'set the new password', { input: { currentPassword: current, newPassword: next } })) !== true) {
      throw new CliError<CliCode>({ code: 'failed', message: 'The backend did not set the new password, and does not say why, so the password did not change.' });
    }
    return {
      data: { ...(account.email ? { email: account.email } : {}), changed: true },
      text: `Changed the password of ${who}. Every other sign-in and key of the account ended; the one this computer holds stays.`
    };
  }
};

const PasswordResetInput = z.object({
  email: z.string().describe('Email of the account'),
  api_endpoint: LoginInput.shape.api_endpoint,
  confirm: z
    .boolean()
    .optional()
    .describe('Only set the new password, with no browser: the link of the reset email and the new password are read, from prompts, or with --password-stdin as two lines of stdin, the link first. The link is never a flag value'),
  ...PASSWORD_STDIN
});

export interface PasswordResetData {
  email: string;
  authEndpoint: string;
  /** `requested`: the backend emails a link if the address has an account. `reset`: the new password is set. */
  reset: 'requested' | 'reset';
}

const passwordReset: ImmediateCommand<typeof PasswordResetInput, PasswordResetData> = {
  name: 'password reset',
  summary: 'Reset a forgotten password with a link the backend emails',
  description:
    'Needs no sign-in. It asks the backend to email a reset link to the address, and with --confirm sets the new password with that link: the link and the new password come from prompts, or with --password-stdin as two lines of stdin, the link first. ' +
    'The backend is the one login would sign in to: --api-endpoint, else CONSTRUCTIVE_API_ENDPOINT, else the context. A reset ends every sign-in and key of the account.',
  effect: 'write',
  immediate: true,
  input: PasswordResetInput,
  examples: [
    { command: `${CLI_NAME} password reset --api-endpoint https://api.example.com/graphql --email you@example.com`, description: 'Have the reset link emailed' },
    {
      command: `printf '%s\\n%s' "$LINK" "$NEW_PASSWORD" | ${CLI_NAME} password reset --api-endpoint https://api.example.com/graphql --email you@example.com --confirm --password-stdin`,
      description: 'Set the new password with the link of the email, without a browser'
    }
  ],
  async run(input, ctx) {
    personOnly(ctx, 'password reset');
    const target = await loginTarget(input, ctx, 'password reset');
    const authEndpoint = target.backend.authEndpoint as Endpoint;
    const email = input.email.trim();
    // A next step repeats the backend this run named, so it works before any context is stored.
    const endpoint = target.named ? ['--api-endpoint', target.backend.apiEndpoint] : [];
    try {
      if (!input.confirm) {
        await requestPasswordReset(authEndpoint, email);
        return {
          data: { email, authEndpoint, reset: 'requested' },
          text: `Asked the backend at ${target.backend.apiEndpoint} for a password reset of ${email}. If the address has an account, it gets an email with a link: give the link to --confirm with the new password.`,
          next: [ctx.next(['password', 'reset', ...endpoint, '--email', email, '--confirm', ...passwordWords(ctx.interactive)], 'Set the new password with the link of the email')]
        };
      }
      const [mailed, password] = await readTwo(ctx, {
        stdin: input.password_stdin,
        command: 'password reset --confirm',
        prompts: ['Link of the reset email', 'New password'],
        pipe: '"$LINK" "$NEW_PASSWORD"',
        cause: `Resetting a password at ${target.backend.apiEndpoint}: the link decides the account.`
      });
      const link = parseResetLink(mailed);
      if (!link) {
        throw new CliError<CliCode>({
          code: 'invalid-input',
          message: '--confirm reads the link of the reset email, and what it read is not one: a link carries role_id and reset_token.',
          hint: 'Copy the whole link from the email.',
          exitCode: ExitCode.usage,
          details: { flag: '--confirm' }
        });
      }
      if (!(await resetPassword(authEndpoint, link, password))) {
        throw new CliError<CliCode>({
          code: 'reset-refused',
          message: `The server at ${authEndpoint} did not reset the password, and does not say why.`,
          cause: 'The link was used already, was replaced by a later one, or has expired.',
          hint: 'Have a new link sent, and use that one.',
          next: [ctx.next(['password', 'reset', ...endpoint, '--email', email], 'Have a new link sent')]
        });
      }
      return {
        data: { email, authEndpoint, reset: 'reset' },
        text: 'The password of the account the reset link belongs to is reset. Every sign-in and key of that account ended: sign in again with the new password.',
        next: [ctx.next(['login', ...endpoint, '--email', email, ...passwordWords(ctx.interactive)], 'Sign in with the new password')]
      };
    } catch (error) {
      if (error instanceof SignInError) throw signInFailed(error);
      throw error;
    }
  }
};

const AccountDeleteInput = z.object({
  code_stdin: z.boolean().optional().meta({ description: 'Read the token the backend emailed you from stdin, on the run after the one that sent it; on a terminal it is asked for', 'x-delivery': true })
});

type AccountDeletion = Planned & { session: PersonSessionHandle; account: ActiveAccount; who: string };

const accountDelete: ChangeCommand<typeof AccountDeleteInput, { deleted: { userId: string; email?: string }; signedOut: boolean }, AccountDeletion> = {
  name: 'account delete',
  summary: 'Delete the account signed in',
  description:
    'Deletes the account signed in, with a token the backend emails to it: the first run sends the token, and a terminal asks for it; any other run stops (exit 3), and the run after gives the token with --code-stdin. ' +
    'Every sign-in and key of the account ends, and this computer is signed out. It does not delete the databases of the account: the plan names them, to delete first with db delete.',
  effect: 'destructive',
  input: AccountDeleteInput,
  examples: changeExamples('account delete', { plan: 'See what it deletes; nothing changes', scriptNote: 'it emails a token, then says the second step' }),
  async plan(_input, ctx) {
    personOnly(ctx, 'account delete');
    const { session, account, who } = await personSignedIn(ctx);
    const plane = controlPlane(session);
    const response = await postGraphQL<{ databases: { nodes: Array<{ id: string; name: string | null }> } | null }>({
      endpoint: plane.endpoint,
      headers: { Authorization: `Bearer ${plane.bearer}` },
      query: OWNED_DATABASES,
      variables: { owner: account.userId }
    });
    if (response.errors.length > 0) throw backendError(response, 'Listing the databases of the account', session);
    const owned = response.data?.databases?.nodes ?? [];
    const names = owned.map((row) => databaseLabel(row.name ?? '', row.id)).join(', ');
    return {
      plan: {
        title: `Delete the account ${who}`,
        message: [
          `- account  ${who} (${account.userId}), with every sign-in and key of it`,
          '! This cannot be undone.',
          '! It needs a token the backend emails to the account: the first run sends it.',
          ...(owned.length ? [`! This does not delete the ${owned.length === 1 ? 'database' : `${owned.length} databases`} of the account: ${names}. Delete ${owned.length === 1 ? 'it' : 'them'} first with db delete.`] : [])
        ].join('\n'),
        target: { kind: 'account', apiEndpoint: plane.endpoint, account: planAccount(session) }
      },
      session,
      account,
      who
    };
  },
  // The session of the plan, never the one stored now: the token, the deletion and the sign-out are for the planned account.
  async apply(input, { session, account, who }, ctx) {
    if (!input.code_stdin) {
      const sent = await authStep(session, SEND_DELETION_TOKEN);
      if ('code' in sent) throw new CliError<CliCode>({ code: 'failed', message: `The backend refused to email the token (${sent.code}), so nothing was deleted.` });
      const fresh = sent.result === true;
      const waiting = fresh
        ? `Deleting the account ${who} needs the token the backend just emailed to it, so nothing was deleted yet.`
        : `The backend sent no new token to ${who}: it sends none shortly after the last one. The token of the last email still works.`;
      if (!ctx.interactive) {
        throw new CliError<CliCode>({
          code: 'step-up-required',
          message: waiting,
          hint: 'Run the same command again with the token on stdin and --code-stdin.',
          exitCode: ExitCode.approvalRequired,
          next: [ctx.followUp(['--code-stdin'], { why: 'Give the token from the email' })]
        });
      }
      if (!fresh) ctx.stderr.write(`${waiting}\n`);
    }
    const token = await readCode(ctx, { stdin: input.code_stdin, command: 'account delete', prompt: 'Token from the email', cause: `The token is in the email the backend sent to ${who}.` });
    const answer = await authStep(session, DELETE_ACCOUNT, { input: { userId: account.userId, token: token.trim() } });
    if ('code' in answer) throw new CliError<CliCode>({ code: 'failed', message: `The backend refused the deletion (${answer.code}), so nothing was deleted.` });
    if (answer.result !== true) {
      throw new CliError<CliCode>({
        code: 'invalid-credentials',
        message: 'The backend did not accept the token, so nothing was deleted.',
        hint: 'Check it: a later email replaces it. Or run account delete again for a new token.',
        exitCode: ExitCode.signInRequired
      });
    }
    const local = await signOut({ store: session.store, session: session.state });
    return {
      data: { deleted: { userId: account.userId, ...(account.email ? { email: account.email } : {}) }, signedOut: local.kind === 'cleared' },
      text: `Deleted the account ${who}. Every sign-in and key of it ended${local.kind === 'cleared' ? ', and this computer is signed out of it' : ''}.`
    };
  }
};

export const upkeepCommands = [mfaAdd, mfaRemove, mfaBackupCodes, passwordChange, passwordReset, accountDelete];

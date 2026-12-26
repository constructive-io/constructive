import { openStore, OVERRIDE_ENV_VARS } from '@agentic-kit/session';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { PassThrough, Writable } from 'stream';

import { createConstructiveCli } from '../src/cli';
import { jsonArgv } from '../test-utils/argv';
import { storeSignedIn } from '../test-utils/sessions';

const OWNER = 'b0000000-0000-4000-8000-000000000001';
const OTHER = 'b0000000-0000-4000-8000-000000000002';
const EMAIL = 'dev@example.com';
const APP_SECRET = 'jbswy3dpehpk3pxp';
const APP_CODE = '246810';
const BACKUP_CODES = 'aaaa1111,bbbb2222,cccc3333';

/**
 * The auth plane as the local stack answers it (wave 5 experiments): the stored key passes no step-up by itself;
 * verifyPassword makes it fresh, verifyStepUpCode makes it fresh and passes the mfa check; the TOTP code proves itself.
 */
interface Account {
  password: string;
  emailCodes: boolean;
  app: boolean;
  setupSecret?: string;
  backupCodes: number;
  fresh: boolean;
  mfaFresh: boolean;
  sentCode?: string;
  deletionToken?: string;
  resetToken?: string;
  deleted: boolean;
}

let stash: string;
let project: string;
let savedEnv: NodeJS.ProcessEnv;
let server: http.Server;
let endpoint: string;
let account: Account;
let sent: Array<{ op: string; input: Record<string, unknown> | undefined; bearer: string | undefined }>;
/** The operation whose answer the fake loses: it closes the connection once the request has arrived. */
let lose: string | undefined;
/** Runs when a request arrives, before the fake answers it. */
let onRequest: ((op: string) => void) | undefined;

const OPS = [
  'getMfaStatus', 'emails', 'verifyPassword', 'enableEmailMfa', 'disableEmailMfa', 'enableTotp', 'confirmTotpSetup', 'disableTotp',
  'generateBackupCodes', 'sendStepUpCode', 'verifyStepUpCode', 'setPassword', 'sendAccountDeletionEmail', 'confirmDeleteAccount',
  'forgotPassword', 'resetPassword', 'revokeApiKey', 'signOut', 'databases', 'currentUser'
];

const apiError = (code: string, context?: Record<string, unknown>) => ({
  errors: [{ message: code, extensions: { code, class: 'public', ...(context && { context }) } }]
});
const stepUpError = (attribute: string, methods: string[]) => apiError('STEP_UP_REQUIRED', { attribute, methods });

function answer(op: string, input: Record<string, unknown> = {}, variables: Record<string, unknown> = {}): unknown {
  const fresh = (data: unknown) => (account.fresh ? { data } : stepUpError('fresh_auth', ['password']));
  switch (op) {
  case 'getMfaStatus':
    return { data: { getMfaStatus: { totpEnabled: account.app, emailMfaEnabled: account.emailCodes, smsMfaEnabled: false, backupCodesCount: account.backupCodes } } };
  case 'emails':
    return { data: { emails: { nodes: [{ email: EMAIL, isVerified: true, isPrimary: true }] } } };
  case 'currentUser':
    return { data: { currentUser: account.deleted ? null : { id: OWNER } } };
  case 'verifyPassword':
    if (input.password !== account.password) return { data: { verifyPassword: { result: null } } };
    account.fresh = true;
    return { data: { verifyPassword: { result: true } } };
  case 'enableEmailMfa':
    if (account.fresh) account.emailCodes = true;
    return fresh({ enableEmailMfa: { result: true } });
  case 'disableEmailMfa':
    if (!account.mfaFresh) return stepUpError('mfa', ['email_code']);
    account.emailCodes = false;
    return { data: { disableEmailMfa: { result: true } } };
  case 'enableTotp':
    if (account.fresh) account.setupSecret = APP_SECRET;
    return fresh({ enableTotp: { result: APP_SECRET } });
  case 'confirmTotpSetup':
    if (!account.setupSecret || input.totpValue !== APP_CODE) return { data: { confirmTotpSetup: { result: false } } };
    account.app = true;
    return { data: { confirmTotpSetup: { result: true } } };
  case 'disableTotp':
    if (!account.app) return apiError('TOTP_NOT_ENABLED');
    if (input.totpValue !== APP_CODE) return { data: { disableTotp: { result: false } } };
    account.app = false;
    return { data: { disableTotp: { result: true } } };
  case 'generateBackupCodes':
    if (account.fresh) account.backupCodes = 3;
    return fresh({ generateBackupCodes: { result: BACKUP_CODES } });
  case 'sendStepUpCode':
    if (!account.emailCodes) return apiError('MFA_METHOD_NOT_ENABLED');
    account.sentCode = '123456';
    return { data: { sendStepUpCode: { result: 'email' } } };
  case 'verifyStepUpCode':
    if (input.code !== account.sentCode) return { data: { verifyStepUpCode: { result: false } } };
    account.fresh = account.mfaFresh = true;
    return { data: { verifyStepUpCode: { result: true } } };
  case 'setPassword':
    if (!account.fresh) return stepUpError('fresh_auth', ['password']);
    if (input.currentPassword !== account.password) return apiError('INCORRECT_PASSWORD');
    account.password = String(input.newPassword);
    return { data: { setPassword: { result: true } } };
  case 'sendAccountDeletionEmail':
    account.deletionToken = 'feedc0de';
    return { data: { sendAccountDeletionEmail: { result: true } } };
  case 'confirmDeleteAccount':
    if (input.userId !== OWNER || input.token !== account.deletionToken) return { data: { confirmDeleteAccount: { result: false } } };
    account.deleted = true;
    return { data: { confirmDeleteAccount: { result: true } } };
  case 'forgotPassword':
    if (input.email === EMAIL) account.resetToken = 'f00dcafe';
    return { data: { forgotPassword: { clientMutationId: null } } };
  case 'resetPassword':
    if (input.roleId !== OWNER || !account.resetToken || input.resetToken !== account.resetToken) return { data: { resetPassword: { result: false } } };
    account.password = String(input.newPassword);
    delete account.resetToken;
    return { data: { resetPassword: { result: true } } };
  case 'revokeApiKey':
    return account.deleted ? apiError('UNAUTHENTICATED') : { data: { revokeApiKey: { result: true } } };
  case 'databases': {
    // The account sees a first page of 100 databases of others, and owns one more.
    const owned = [{ id: 'd0000000-0000-4000-8000-000000000001', name: 'shop', ownerId: OWNER, createdAt: '2026-12-01T00:00:00Z' }];
    const others = Array.from({ length: 100 }, (_, n) => ({ id: `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`, name: `team-${n}`, ownerId: OTHER, createdAt: '2026-12-02T00:00:00Z' }));
    return { data: { databases: { nodes: (variables.where as { ownerId?: { equalTo?: string } } | undefined)?.ownerId?.equalTo === OWNER ? owned : others } } };
  }
  default:
    return { data: {} };
  }
}

beforeEach(async () => {
  savedEnv = { ...process.env };
  stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-stash-'));
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-project-'));
  process.env.CONSTRUCTIVE_STASH_DIR = stash;
  for (const name of OVERRIDE_ENV_VARS) delete process.env[name];
  account = { password: 'pw', emailCodes: false, app: false, backupCodes: 0, fresh: false, mfaFresh: false, deleted: false };
  sent = [];
  lose = undefined;
  onRequest = undefined;
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { query = '', variables } = JSON.parse(body || '{}');
      const op = OPS.find((name) => new RegExp(`\\b${name}\\b`).test(query)) ?? 'other';
      const input = (variables?.input ?? variables?.i) as Record<string, unknown> | undefined;
      sent.push({ op, input, bearer: req.headers.authorization?.replace(/^Bearer /, '') });
      onRequest?.(op);
      if (op === lose) return void req.socket.destroy();
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(answer(op, input, variables)));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  endpoint = `http://api.localhost:${(server.address() as AddressInfo).port}/graphql`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  process.env = savedEnv;
  fs.rmSync(stash, { recursive: true, force: true });
  fs.rmSync(project, { recursive: true, force: true });
});

const ops = (): string[] => sent.map((request) => request.op).filter((op) => op !== 'currentUser');

function sink() {
  let text = '';
  const stream = new Writable({
    write(chunk, _encoding, done) {
      text += chunk;
      done();
    }
  });
  return { stream, text: () => text };
}

/** A run with no terminal, as an agent or a script makes it: --json, and `input` on stdin. */
async function run(argv: string[], input?: string) {
  const stdout = sink();
  const stderr = sink();
  const stdin = new PassThrough();
  stdin.end(input ?? '');
  const code = await createConstructiveCli().run(jsonArgv(argv), { stdin, stdout: stdout.stream, stderr: stderr.stream, env: process.env, cwd: project });
  const out = stdout.text();
  return { code, out, err: stderr.text(), json: out.trimStart().startsWith('{') ? JSON.parse(out) : undefined };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A run on the person's terminal: each prompt, once it shows on stderr, gets its answer typed. */
async function onTerminal(argv: string[], answers: Array<[string, string]>) {
  let out = '';
  let err = '';
  const stdin = Object.assign(new PassThrough(), { isTTY: true });
  const stdout = Object.assign(new Writable({ write(chunk, _encoding, done) { out += chunk; done(); } }), { isTTY: true });
  const stderr = Object.assign(new Writable({ write(chunk, _encoding, done) { err += chunk; done(); } }), { isTTY: true });
  const running = createConstructiveCli().run(argv, { stdin, stdout, stderr, env: { ...process.env, CI: '' }, cwd: project });
  for (const [prompt, value] of answers) {
    for (let wait = 0; !err.includes(prompt) && wait < 300; wait += 1) await pause(10);
    for (const key of [...value, '\r']) {
      stdin.write(key);
      await pause(2);
    }
  }
  return { code: await running, out, err };
}

async function signIn() {
  const planes = ['auth', 'modules', 'agent', 'compute'].flatMap((plane) => [`--${plane}-endpoint`, endpoint]);
  expect((await run(['context', 'add', endpoint, '--name', 'dev', ...planes])).code).toBe(0);
  await run(['context', 'use', 'dev']);
  storeSignedIn(openStore(stash), 'dev', { userId: OWNER, email: EMAIL, accessToken: 'key', apiKey: 'key', keyId: 'kid', apiKeyExpiresAt: '2099-01-01T00:00:00Z' });
  sent = [];
}

const argvOf = (json: { meta?: { next?: Array<{ argv: string[] }> } }): string[][] => (json.meta?.next ?? []).map((step) => step.argv.slice(1));

describe('whoami and status', () => {
  it('show whether the email is confirmed, the second factors that are on, and that the stored key carries no second factor', async () => {
    await signIn();
    account.emailCodes = true;
    account.backupCodes = 9;

    const whoami = await run(['whoami']);
    expect(whoami.json.data.security).toEqual({ status: 'known', emailConfirmed: true, secondFactors: ['email'], backupCodes: 9 });
    expect(whoami.json.data.credential).toEqual({ kind: 'api-key', source: 'session', expiresAt: '2099-01-01T00:00:00Z' });

    const status = await run(['status']);
    expect(status.json.data.security).toEqual(whoami.json.data.security);
    expect(status.json.data.credential).toEqual(whoami.json.data.credential);

    const STEP_UP = /^step-up +asks for the password or a code: the key carries no second factor$/m;
    const text = await run(['whoami', '--format', 'text']);
    expect(text.out).toMatch(/^email +confirmed$/m);
    expect(text.out).toMatch(/^second factor +email codes; 9 backup codes$/m);
    expect(text.out).toMatch(/^key +API key, ends 2099-01-01, accepted$/m);
    expect(text.out).toMatch(STEP_UP);
    expect((await run(['status', '--format', 'text'])).out).toMatch(STEP_UP);
  });
});

describe('mfa', () => {
  it.each(['add email', 'add app', 'remove email', 'remove app', 'backup-codes'])(
    'mfa %s is the person\'s step at their own terminal: an agent gets exit 4 and the step, and nothing is sent',
    async (words) => {
      await signIn();
      const command = ['mfa', ...words.split(' ')];
      const { code, json } = await run(command);
      expect(code).toBe(4);
      expect(json.error).toMatchObject({ code: 'person-required', userActionRequired: true });
      expect(argvOf(json)).toEqual([command]);
      expect(ops()).toEqual([]);
    }
  );

  it('add email checks the password, then turns email codes on', async () => {
    await signIn();
    const { code, err } = await onTerminal(['mfa', 'add', 'email'], [['Password', 'pw']]);
    expect(code).toBe(0);
    expect(err).toContain('Email codes are on');
    expect(ops()).toEqual(['verifyPassword', 'enableEmailMfa']);
    expect(account.emailCodes).toBe(true);
  });

  it('add email changes nothing when the password is wrong', async () => {
    await signIn();
    const { code } = await onTerminal(['mfa', 'add', 'email'], [['Password', 'wrong']]);
    expect(code).toBe(4);
    expect(ops()).toEqual(['verifyPassword']);
  });

  it('add app shows the key to add, and turns the app on with its first code', async () => {
    await signIn();
    const { code, err } = await onTerminal(['mfa', 'add', 'app'], [['Password', 'pw'], ['Code from your authenticator app', APP_CODE]]);
    expect(code).toBe(0);
    expect(err).toContain(`secret=${APP_SECRET.toUpperCase()}&`);
    expect(ops()).toEqual(['verifyPassword', 'enableTotp', 'confirmTotpSetup']);
    expect(account.app).toBe(true);
  });

  it('remove email sends a code to the email, and turns email codes off with it', async () => {
    await signIn();
    account.emailCodes = true;
    const { code, err } = await onTerminal(['mfa', 'remove', 'email'], [['Code from your email', '123456']]);
    expect(code).toBe(0);
    expect(err).toContain('Email codes are off');
    expect(ops()).toEqual(['sendStepUpCode', 'verifyStepUpCode', 'disableEmailMfa']);
    expect(account.emailCodes).toBe(false);
  });

  it('remove app turns the app off with one of its codes', async () => {
    await signIn();
    account.app = true;
    const { code } = await onTerminal(['mfa', 'remove', 'app'], [['Code from your authenticator app', APP_CODE]]);
    expect(code).toBe(0);
    expect(ops()).toEqual(['disableTotp']);
    expect(account.app).toBe(false);
  });

  it('backup-codes checks the password, then shows the new codes', async () => {
    await signIn();
    const { code, err } = await onTerminal(['mfa', 'backup-codes'], [['Password', 'pw']]);
    expect(code).toBe(0);
    for (const backup of BACKUP_CODES.split(',')) expect(err).toContain(`  ${backup}\n`);
    expect(ops()).toEqual(['verifyPassword', 'generateBackupCodes']);
  });
});

describe('password change', () => {
  it('checks the current password, then sets the new one; both come as two lines of stdin', async () => {
    await signIn();
    const { code, json } = await run(['password', 'change', '--password-stdin'], 'pw\nnew-pw\n');
    expect(code).toBe(0);
    expect(ops()).toEqual(['verifyPassword', 'setPassword']);
    expect(sent.find((request) => request.op === 'setPassword')?.input).toMatchObject({ currentPassword: 'pw', newPassword: 'new-pw' });
    expect(account.password).toBe('new-pw');
    expect(JSON.stringify(json)).not.toContain('new-pw');
  });

  it('changes nothing when the current password is wrong', async () => {
    await signIn();
    const { code, json } = await run(['password', 'change', '--password-stdin'], 'wrong\nnew-pw\n');
    expect(code).toBe(4);
    expect(json.error.code).toBe('invalid-credentials');
    expect(ops()).toEqual(['verifyPassword']);
  });

  it('refuses stdin with one line, before anything is sent', async () => {
    await signIn();
    const { code, json } = await run(['password', 'change', '--password-stdin'], 'pw\n');
    expect(code).toBe(2);
    expect(json.error).toMatchObject({ code: 'invalid-input', details: { flag: '--password-stdin' } });
    expect(ops()).toEqual([]);
  });
});

describe('password reset', () => {
  beforeEach(async () => {
    const flags = ['auth', 'modules', 'agent', 'compute'].flatMap((plane) => [`--${plane}-endpoint`, endpoint]);
    expect((await run(['context', 'add', endpoint, '--name', 'dev', '--use', ...flags])).code).toBe(0);
  });
  const resetLink = (token: string) => `http://app.localhost/reset-password?role_id=${OWNER}&amp;reset_token=${token}`;

  it('asks the backend for the reset email, signed out, and names the --confirm step', async () => {
    const { code, json } = await run(['password', 'reset', '--api-endpoint', endpoint, '--email', EMAIL]);
    expect(code).toBe(0);
    expect(ops()).toEqual(['forgotPassword']);
    expect(sent[0].bearer).toBeUndefined();
    expect(argvOf(json)).toContainEqual(['password', 'reset', '--api-endpoint', endpoint, '--email', EMAIL, '--confirm', '--password-stdin']);
  });

  it('with --confirm, resets the password with the link of the email and the new password', async () => {
    await run(['password', 'reset', '--api-endpoint', endpoint, '--email', EMAIL]);
    const token = account.resetToken!;
    const { code, json } = await run(['password', 'reset', '--api-endpoint', endpoint, '--email', EMAIL, '--confirm', '--password-stdin'], `${resetLink(token)}\nnew-pw\n`);
    expect(code).toBe(0);
    expect(account.password).toBe('new-pw');
    expect(sent.find((request) => request.op === 'resetPassword')?.input).toEqual({ roleId: OWNER, resetToken: token, newPassword: 'new-pw' });
    expect(argvOf(json)[0]).toEqual(expect.arrayContaining(['login', '--email', EMAIL]));
  });

  it('with --confirm, says the account the link belongs to is reset, not the account --email names, which it does not check', async () => {
    await run(['password', 'reset', '--api-endpoint', endpoint, '--email', EMAIL]);
    const { code, err } = await run(
      ['password', 'reset', '--api-endpoint', endpoint, '--email', 'typo@example.com', '--confirm', '--password-stdin', '--format', 'text'],
      `${resetLink(account.resetToken!)}\nnew-pw\n`
    );
    expect(code).toBe(0);
    expect(err).toContain('The password of the account the reset link belongs to is reset.');
    expect(err).not.toContain('The password of typo@example.com');
  });

  it('says a used link is used, and gives the step that sends a new one', async () => {
    await run(['password', 'reset', '--api-endpoint', endpoint, '--email', EMAIL]);
    const link = resetLink(account.resetToken!);
    await run(['password', 'reset', '--api-endpoint', endpoint, '--email', EMAIL, '--confirm', '--password-stdin'], `${link}\nnew-pw\n`);
    const again = await run(['password', 'reset', '--api-endpoint', endpoint, '--email', EMAIL, '--confirm', '--password-stdin'], `${link}\nother-pw\n`);
    expect(again.code).toBe(1);
    expect(again.json.error.code).toBe('reset-refused');
    expect(argvOf(again.json)).toEqual([['password', 'reset', '--api-endpoint', endpoint, '--email', EMAIL]]);
    expect(account.password).toBe('new-pw');
  });
});

describe('account delete', () => {
  it('hard-blocks non-TTY self-approval with person-required (exit 4) when CI break-glass is not set', async () => {
    await signIn();
    const blocked = await run(['account', 'delete', '--yes']);
    expect(blocked.code).toBe(4);
    expect(blocked.json.error).toMatchObject({ code: 'person-required', userActionRequired: true, details: { destructive: true } });
    expect(account.deleted).toBe(false);
  });

  it('plans the deletion, emails a token on the first run, deletes on the run that gives it, and signs this computer out', async () => {
    await signIn();
    process.env.CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL = '1';

    const plan = await run(['account', 'delete', '--dry-run']);
    expect(plan.json.data.plan.message).toContain(`- account  ${EMAIL}`);
    expect(plan.json.data.plan.message).toContain('shop');
    expect(ops()).toEqual(['databases']);

    const first = await run(['account', 'delete', '--yes']);
    expect(first.code).toBe(4);
    expect(first.json.error).toMatchObject({ code: 'step-up-required', userActionRequired: true });
    expect(argvOf(first.json)[0]).toEqual(expect.arrayContaining(['account', 'delete', '--code-stdin']));
    expect(account.deleted).toBe(false);

    const wrong = await run(['account', 'delete', '--yes', '--code-stdin'], 'nope\n');
    expect(wrong.code).toBe(4);
    expect(account.deleted).toBe(false);

    const second = await run(['account', 'delete', '--yes', '--code-stdin'], `${account.deletionToken}\n`);
    expect(second.code).toBe(0);
    expect(account.deleted).toBe(true);
    expect(sent.filter((request) => request.op === 'confirmDeleteAccount').at(-1)?.input).toEqual({ userId: OWNER, token: 'feedc0de' });
    expect((await run(['status'])).json.data.signedIn).toBe(false);
  });

  it('names the databases the account owns, also when it sees a full page of databases of others', async () => {
    await signIn();
    const plan = await run(['account', 'delete', '--dry-run']);
    expect(plan.json.data.plan.message).toContain('the database of the account: shop (d0000000)');
  });

  it('deletes the account of the plan, and leaves a sign-in stored after the plan as it is', async () => {
    await signIn();
    process.env.CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL = '1';
    account.deletionToken = 'feedc0de';
    onRequest = (op) => {
      if (op !== 'currentUser') return;
      onRequest = undefined;
      storeSignedIn(openStore(stash), 'dev', { userId: OTHER, email: 'other@example.com', accessToken: 'other', apiKey: 'other', keyId: 'kid2', apiKeyExpiresAt: '2099-01-01T00:00:00Z' });
    };
    const { code, json } = await run(['account', 'delete', '--yes', '--code-stdin'], 'feedc0de\n');
    expect(code).toBe(0);
    expect(json.data).toEqual({ deleted: { userId: OWNER, email: EMAIL }, signedOut: false });
    expect(sent.filter((request) => request.bearer === 'other')).toEqual([]);
    expect(openStore(stash).getCredentials('dev')?.userId).toBe(OTHER);
  });

  it('says a deletion whose answer was lost may have been made, never that nothing was deleted', async () => {
    await signIn();
    process.env.CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL = '1';
    account.deletionToken = 'feedc0de';
    lose = 'confirmDeleteAccount';
    const { code, json } = await run(['account', 'delete', '--yes', '--code-stdin'], 'feedc0de\n');
    expect(code).toBe(1);
    expect(json.error.message).not.toMatch(/nothing was deleted/);
    expect(json.error).toMatchObject({ message: expect.stringMatching(/may have been applied/), hint: 'Check whether the change was applied before you retry it.', retryable: false });
  });
});

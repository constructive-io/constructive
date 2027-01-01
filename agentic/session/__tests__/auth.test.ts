import { backendRequest, NoAnswerError, withRequestSignal } from '@agentic-kit/db-tools';
import { allCodes, getDefinition } from '@constructive-io/errors';
import { ConfigStore } from 'appstash';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

import { loadSession, openStore, saveSession, storeDirs } from '../src/account-store';
import { confirmEmail, loadSignInChallenge, parseConfirmationLink, parseInviteLink, resendConfirmation, saveSignInChallenge, signIn, type SignInChallenge, signOut, signUp, verifySession } from '../src/auth';
import { BackendUnreachableError, SignInError, signInFailure } from '../src/auth-error';
import { addBackend, BackendConfig, backendFromEndpoints, ContextInUseError, contextNameFor, type Endpoint, removeBackend, selectBackend } from '../src/backend-store';
import { OperationStoppedError } from '../src/operation';
import { resolveSession } from '../src/session';

type Reply = { data?: unknown; errors?: unknown[] } | { status: number; retryAfter?: string } | { redirect: string } | 'hang' | 'reset';

interface Call {
  op: 'signIn' | 'signUp' | 'verifyEmail' | 'sendVerificationEmail' | 'signOut' | 'createApiKey' | 'revokeApiKey' | 'currentUser' | 'sendMfaChallengeCode' | 'completeMfaChallenge';
  bearer?: string;
  variables: any;
}

/** A GraphQL auth endpoint that answers each operation from `replies` and records every call. */
class FakeAuth {
  calls: Call[] = [];
  /** Settles when the connection of each request the fake never answered closes. */
  hung: Promise<unknown>[] = [];
  replies: Partial<Record<Call['op'], (call: Call, n: number) => Reply | Promise<Reply>>> = {};
  private server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', async () => {
      const { query = '', variables } = JSON.parse(body || '{}');
      const op = (['signIn', 'signUp', 'verifyEmail', 'sendVerificationEmail', 'signOut', 'createApiKey', 'revokeApiKey', 'currentUser', 'sendMfaChallengeCode', 'completeMfaChallenge'] as const).find((name) => query.includes(name));
      const bearer = req.headers.authorization?.replace(/^Bearer /, '');
      const call: Call = { op, bearer, variables };
      this.calls.push(call);
      const reply = await (this.replies[op]?.(call, this.calls.filter((c) => c.op === op).length) ?? { data: {} });
      // The operation reached the backend, and the connection drops before its answer.
      if (reply === 'reset') {
        req.socket.destroy();
        return;
      }
      if (reply === 'hang') {
        this.hung.push(new Promise((resolve) => req.socket.once('close', resolve)));
        return;
      }
      if ('redirect' in reply) {
        res.statusCode = 307;
        res.setHeader('location', reply.redirect);
        res.end();
        return;
      }
      if ('status' in reply) {
        res.statusCode = reply.status;
        if (reply.retryAfter) res.setHeader('retry-after', reply.retryAfter);
        res.end('upstream failed');
        return;
      }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(reply));
    });
  });

  endpoint = '';

  async start(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.endpoint = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/graphql`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  backend(): BackendConfig {
    const ep = this.endpoint;
    return backendFromEndpoints({ api: ep, auth: ep, modules: ep, agent: ep, compute: ep });
  }

  context(): string {
    return contextNameFor(this.backend());
  }

  ops(): string[] {
    return this.calls.map((call) => call.op);
  }
}

const signedIn = (userId: string, n: number) => ({
  data: { signIn: { result: { userId, accessToken: `access-${userId}-${n}`, accessTokenExpiresAt: '2030-01-01T00:00:00Z', mfaRequired: false } } }
});
const minted = (n: number) => ({ data: { createApiKey: { result: { apiKey: `key-${n}`, keyId: `kid-${n}`, expiresAt: '2031-01-01T00:00:00Z' } } } });
const revoked = { data: { revokeApiKey: { result: true } } };
const failure = (code: string, message = code) => ({ errors: [{ message, extensions: { code } }] });

let home: string;
let store: ConfigStore;
let auth: FakeAuth;

beforeEach(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-auth-'));
  store = openStore(home);
  auth = new FakeAuth();
  await auth.start();
  auth.replies = {
    signIn: (_call, n) => signedIn('user-1', n),
    createApiKey: (_call, n) => minted(n),
    revokeApiKey: () => revoked
  };
});

afterEach(async () => {
  await auth.stop();
  fs.rmSync(home, { recursive: true, force: true });
});

const login = (password = 'pw', backend = auth.backend()) => signIn({ store, backend, email: ' dev@example.com ', password });

async function signInError(promise: Promise<unknown>): Promise<SignInError> {
  try {
    await promise;
  } catch (error) {
    return error as SignInError;
  }
  throw new Error('expected the sign-in to fail');
}

describe('signIn', () => {
  it('mints a key, then stores the backend, the session and the choice of context', async () => {
    const result = await login();
    expect(auth.ops()).toEqual(['signIn', 'createApiKey', 'signOut']);
    expect(auth.calls[0].variables.input).toEqual({ email: 'dev@example.com', password: 'pw' });
    expect(auth.calls[1].bearer).toBe('access-user-1-1');
    expect(result).toMatchObject({ context: auth.context(), previousKey: { kind: 'absent' } });
    expect(loadSession(store)).toMatchObject({ userId: 'user-1', apiKey: 'key-1', keyId: 'kid-1', issuedFor: auth.backend(), authEndpoint: auth.endpoint });
    expect(store.getCurrentContext()?.name).toBe(auth.context());
  });

  it('ends its sign-in session on the server once the key is made, and stores the key as the bearer', async () => {
    await login();
    const signOut = auth.calls.findIndex((call) => call.op === 'signOut');
    expect(signOut).toBeGreaterThan(auth.ops().indexOf('createApiKey'));
    expect(auth.calls[signOut].bearer).toBe('access-user-1-1');
    expect(loadSession(store)).toMatchObject({ accessToken: 'key-1', accessTokenExpiresAt: '2031-01-01T00:00:00Z', apiKey: 'key-1' });
  });

  it('fails, stores nothing, and still ends its sign-in session when no key can be made', async () => {
    auth.replies.createApiKey = () => failure('API_KEYS_DISABLED', 'keys are off');
    const error = await signInError(login());
    expect(error).toMatchObject({ kind: 'refused', code: 'API_KEYS_DISABLED' });
    expect(error.message).toContain('API_KEYS_DISABLED');
    expect(auth.calls.filter((call) => call.op === 'signOut').map((call) => call.bearer)).toEqual(['access-user-1-1']);
    expect(store.listContexts()).toEqual([]);
    expect(loadSession(store, auth.context())).toBeNull();
  });

  it('asks for a person key that lasts 30 days', async () => {
    await login();
    expect(auth.calls[1].op).toBe('createApiKey');
    expect(auth.calls[1].variables.input.expiresIn).toEqual({ days: 30 });
  });

  it('revokes the key of the session it replaces', async () => {
    await login();
    const second = await login();
    expect(auth.ops()).toEqual(['signIn', 'createApiKey', 'signOut', 'signIn', 'createApiKey', 'revokeApiKey', 'signOut']);
    expect(auth.calls[5].variables.input).toEqual({ keyId: 'kid-1' });
    expect(second.previousKey).toEqual({ kind: 'revoked', keyId: 'kid-1' });
    expect(loadSession(store)).toMatchObject({ apiKey: 'key-2', keyId: 'kid-2' });
  });

  it('revokes the replaced key when sign-ins overlap', async () => {
    await Promise.all([login(), login()]);
    const kept = loadSession(store, auth.context())?.keyId;
    const revoked = auth.calls.filter((call) => call.op === 'revokeApiKey');
    expect(revoked).toHaveLength(1);
    expect(new Set([kept, revoked[0].variables.input.keyId])).toEqual(new Set(['kid-1', 'kid-2']));
  });

  it('revokes the replaced key with that key when another account signs in', async () => {
    await login();
    auth.replies.signIn = (_call, n) => signedIn('user-2', n);
    const second = await login();
    const revoke = auth.calls.find((call) => call.op === 'revokeApiKey');
    expect(revoke).toMatchObject({ bearer: 'key-1', variables: { input: { keyId: 'kid-1' } } });
    expect(second.previousKey).toEqual({ kind: 'revoked', keyId: 'kid-1' });
  });

  it('fails at the key limit and changes nothing: it revokes no key and keeps the stored session', async () => {
    await login();
    auth.replies.createApiKey = (_call, n) => (n === 2 ? failure('API_KEY_LIMIT_REACHED') : minted(n));
    const error = await signInError(login());
    expect(error).toMatchObject({ kind: 'refused', code: 'API_KEY_LIMIT_REACHED' });
    expect(error.message).toContain('sign out of this backend first');
    expect(auth.ops().slice(3)).toEqual(['signIn', 'createApiKey', 'signOut']);
    expect(loadSession(store)).toMatchObject({ apiKey: 'key-1', keyId: 'kid-1' });
  });

  it('fails and keeps the stored session as it was when the same account cannot make a new key', async () => {
    await login();
    const before = loadSession(store);
    auth.replies.createApiKey = () => failure('API_KEYS_DISABLED');
    const error = await signInError(login());
    expect(error).toMatchObject({ kind: 'refused', code: 'API_KEYS_DISABLED' });
    expect(loadSession(store)).toEqual(before);
    expect(auth.ops().slice(3)).toEqual(['signIn', 'createApiKey', 'signOut']);
  });

  it('refuses a redirect, so the password never goes to the URL the server names', async () => {
    const other = new FakeAuth();
    await other.start();
    try {
      auth.replies.signIn = () => ({ redirect: other.endpoint });
      const error = await signInError(login());
      expect(error).toMatchObject({ kind: 'server-error', code: 'HTTP_307' });
      expect(error.message).toContain(`redirect (HTTP 307) to ${other.endpoint}`);
      expect(other.calls).toEqual([]);
      expect(store.listContexts()).toEqual([]);
    } finally {
      await other.stop();
    }
  });

  it.each<[string, Reply | 'unreachable', string]>([
    ['no record (wrong email or password)', { data: { signIn: { result: null } } }, 'invalid-credentials'],
    ['an empty record', { data: { signIn: { result: { userId: null, accessToken: null, mfaRequired: false } } } }, 'invalid-credentials'],
    ['a locked account', failure('ACCOUNT_LOCKED_EXCEED_ATTEMPTS'), 'refused'],
    ['an email that is not verified', failure('EMAIL_NOT_VERIFIED'), 'refused'],
    ['an HTTP 502', { status: 502 }, 'server-error'],
    ['an HTTP 429', { status: 429 }, 'rate-limited'],
    ['a refusal named only in the message text', { errors: [{ message: 'ACCOUNT_LOCKED_EXCEED_ATTEMPTS' }] }, 'server-error'],
    ['a masked server error', failure('INTERNAL_SERVER_ERROR', 'An unexpected error occurred'), 'server-error'],
    ['a closed port', 'unreachable', 'backend-unreachable']
  ])('tells %s apart', async (_name, reply, kind) => {
    let backend = auth.backend();
    if (reply === 'unreachable') {
      await auth.stop();
      backend = auth.backend();
    } else {
      auth.replies.signIn = () => reply;
    }
    const error = await signInError(login('pw', backend));
    expect(error).toBeInstanceOf(SignInError);
    expect(error.kind).toBe(kind);
    expect(error.message).not.toContain('pw');
    expect(store.listContexts()).toEqual([]);
    expect(loadSession(store, auth.context())).toBeNull();
  });

  it('files the session under the context it is given, keeping its name', async () => {
    const result = await signIn({ store, backend: auth.backend(), context: 'dev', email: 'dev@example.com', password: 'pw' });
    expect(result.context).toBe('dev');
    expect(store.getCurrentContext()?.name).toBe('dev');
    expect(loadSession(store, 'dev')).toMatchObject({ userId: 'user-1' });
    expect(store.loadContext(auth.context())).toBeNull();
  });

  it('rejects empty credentials without a network call', async () => {
    const error = await signInError(signIn({ store, backend: auth.backend(), email: ' ', password: 'pw' }));
    expect(error.kind).toBe('invalid-input');
    expect(auth.calls).toEqual([]);
  });
});

describe('signIn checks the store before it changes anything on a backend', () => {
  it('refuses a context that holds credentials it did not write, and sends nothing', async () => {
    store.createContext('custom', { endpoint: auth.endpoint, targets: {} });
    store.setCredentials('custom', { token: 'a-token-another-tool-stored' });
    await expect(signIn({ store, backend: auth.backend(), context: 'custom', email: 'dev@example.com', password: 'pw' })).rejects.toThrow(ContextInUseError);
    expect(auth.calls).toEqual([]);
    expect(store.getCredentials('custom')).toMatchObject({ token: 'a-token-another-tool-stored' });
  });

  it.each([
    ['the same account', 'user-1'],
    ['another account', 'user-2']
  ])('stores the new session before it revokes the key it replaces (%s)', async (_case, userId) => {
    await login();
    auth.replies.signIn = (_call, n) => signedIn(userId, n);
    let storedAtRevoke: unknown;
    auth.replies.revokeApiKey = () => {
      storedAtRevoke = loadSession(store)?.keyId;
      return revoked;
    };
    await login();
    expect(storedAtRevoke).toBe('kid-2');
  });
});

describe('a context that holds a session of another backend', () => {
  it('is refused by addBackend with the session kept, and is replaced by signIn, which stores the new session before it revokes that key', async () => {
    const other = new FakeAuth();
    await other.start();
    let storedAtRevoke: unknown;
    other.replies.revokeApiKey = () => {
      storedAtRevoke = loadSession(store, 'custom');
      return revoked;
    };
    try {
      selectBackend(store, addBackend(store, other.backend(), 'custom').name);
      saveSession(store, { userId: 'user-1', email: 'e', accessToken: 'old-key', apiKey: 'old-key', keyId: 'kid-old', signedInAt: 1, issuedFor: other.backend() }, 'custom');
      expect(() => addBackend(store, auth.backend(), 'custom')).toThrow(ContextInUseError);
      expect(() => removeBackend(store, 'custom')).toThrow(ContextInUseError);
      expect(loadSession(store, 'custom')).toMatchObject({ keyId: 'kid-old', issuedFor: other.backend() });
      expect(store.loadContext('custom')?.targets.api.endpoint).toBe(other.endpoint);

      const result = await signIn({ store, backend: auth.backend(), context: 'custom', email: 'dev@example.com', password: 'pw' });
      expect(result.previousKey).toEqual({ kind: 'revoked', keyId: 'kid-old' });
      expect(other.calls).toEqual([expect.objectContaining({ op: 'revokeApiKey', bearer: 'old-key' })]);
      expect(storedAtRevoke).toMatchObject({ apiKey: 'key-1', issuedFor: auth.backend() });
      expect(loadSession(store, 'custom')).toMatchObject({ apiKey: 'key-1', issuedFor: auth.backend() });
    } finally {
      await other.stop();
    }
  });
});

describe('signUp and resendConfirmation', () => {
  const at = () => auth.endpoint as Endpoint;

  it('asks the auth endpoint for the account with the trimmed email and the password, with no credential, and stores nothing', async () => {
    auth.replies.signUp = () => ({ data: { signUp: { clientMutationId: null } } });
    await expect(signUp(at(), ' new@example.com ', 'pw')).resolves.toEqual({ email: 'new@example.com' });
    expect(auth.calls).toEqual([{ op: 'signUp', bearer: undefined, variables: { input: { email: 'new@example.com', password: 'pw' } } }]);
    expect(loadSession(store, auth.context())).toBeNull();
  });

  it('gives a refused sign-up as a sign-in error that names the sign-up, and rejects empty input without a network call', async () => {
    auth.replies.signUp = () => failure('ACCOUNT_EXISTS');
    const error = await signInError(signUp(at(), 'new@example.com', 'pw'));
    expect(error).toMatchObject({ kind: 'refused', code: 'ACCOUNT_EXISTS', message: expect.stringContaining('refused the sign-up') });
    auth.calls = [];
    expect((await signInError(signUp(at(), 'new@example.com', ''))).kind).toBe('invalid-input');
    expect((await signInError(resendConfirmation(at(), ' '))).kind).toBe('invalid-input');
    expect(auth.calls).toEqual([]);
  });

  it('says whether the backend sent the confirmation email again', async () => {
    auth.replies.sendVerificationEmail = (call) => ({ data: { sendVerificationEmail: { result: call.variables.input.email === 'new@example.com' } } });
    await expect(resendConfirmation(at(), 'new@example.com')).resolves.toBe(true);
    await expect(resendConfirmation(at(), 'done@example.com')).resolves.toBe(false);
  });

  const EMAIL_ID = '0f0e0d0c-0000-4000-8000-000000000001';


  it('reads the token and the address of an invite link, and nothing from a link with no invite token', () => {
    expect(parseInviteLink(' https://app.example.com/signup?invite_token=t%2B1&email=you%2Btest%40example.com&type=app ')).toEqual({ token: 't+1', email: 'you+test@example.com' });
    expect(parseInviteLink('https://app.example.com/signup?invite_token=tok-html&amp;type=app')).toEqual({ token: 'tok-html' });
    expect(parseInviteLink(`https://app.example.com/verify-email?email_id=${EMAIL_ID}&verification_token=tok`)).toBeNull();
    expect(parseInviteLink('tok')).toBeNull();
  });
  it('reads the address id and the token of a confirmation link, including HTML-escaped &amp;, and nothing from a value that is not one', () => {
    expect(parseConfirmationLink(` https://app.example.com/verify-email?email_id=${EMAIL_ID}&verification_token=t%2B1&type=sign_up `)).toEqual({ emailId: EMAIL_ID, token: 't+1' });
    expect(parseConfirmationLink(`https://app.example.com/verify-email?email_id=${EMAIL_ID}&amp;verification_token=tok-html&amp;type=sign_up`)).toEqual({ emailId: EMAIL_ID, token: 'tok-html' });
    expect(parseConfirmationLink(`https://app.example.com/verify-email?email_id=${EMAIL_ID}`)).toBeNull();
    expect(parseConfirmationLink('https://app.example.com/verify-email?email_id=me&verification_token=t')).toBeNull();
    expect(parseConfirmationLink('t+1')).toBeNull();
  });

  it('confirms the address of a link with the password of the sign-up, with no credential, and says when the backend confirmed nothing', async () => {
    auth.replies.verifyEmail = (call) => ({ data: { verifyEmail: { result: call.variables.input.password === 'pw' } } });
    await expect(confirmEmail(at(), { emailId: EMAIL_ID, token: 't' }, 'pw')).resolves.toBe(true);
    expect(auth.calls).toEqual([{ op: 'verifyEmail', bearer: undefined, variables: { input: { emailId: EMAIL_ID, token: 't', password: 'pw' } } }]);
    await expect(confirmEmail(at(), { emailId: EMAIL_ID, token: 't' }, 'other')).resolves.toBe(false);
    expect(loadSession(store, auth.context())).toBeNull();
  });

  it('gives a refused confirmation as a sign-in error that names it, and asks nothing without a password', async () => {
    auth.replies.verifyEmail = () => failure('PASSWORD_REQUIRED');
    const error = await signInError(confirmEmail(at(), { emailId: EMAIL_ID, token: 't' }, 'pw'));
    expect(error).toMatchObject({ code: 'PASSWORD_REQUIRED', message: expect.stringContaining('confirmation of the email') });
    auth.calls = [];
    expect((await signInError(confirmEmail(at(), { emailId: EMAIL_ID, token: 't' }, ''))).kind).toBe('invalid-input');
    expect(auth.calls).toEqual([]);
  });
});

describe('a code of the backend error registry, as the answer to a sign-in', () => {
  const endpoint = 'http://auth.example.test/graphql';
  const defined = allCodes().map((code) => ({ code, ...getDefinition(code) }));
  const refusals = defined.filter((def) => def.class === 'public' && def.http >= 400 && def.http < 500 && def.http !== 408);

  it.each(refusals.map((def) => [def.code, def.http]))('%s (HTTP %i) is a refusal in the registry\'s words, with the code only beside them', (code) => {
    const error = signInFailure(failure(code), endpoint, 200);
    expect(error.kind).not.toBe('server-error');
    expect(error.message).not.toContain(code);
    expect(error.message).not.toContain('backend logs');
    expect(error.code).toBe(code);
  });

  it.each(defined.filter((def) => def.class === 'internal').map((def) => [def.code]))('%s is a failure of the backend', (code) => {
    expect(signInFailure(failure(code), endpoint, 200).kind).toBe('server-error');
  });
});

describe('the server error text', () => {
  const leak = 'permission denied for table example_data.sessions';

  it('never reaches a message: a sign-in failure and a failed revoke name the code only', async () => {
    auth.replies.signIn = () => failure('SOME_SERVER_CODE', leak);
    const error = await signInError(login());
    expect(error.message).toContain('SOME_SERVER_CODE');
    expect(error.message).not.toContain('example_data');

    auth.replies.revokeApiKey = () => failure('NOT_OWNER', leak);
    selectBackend(store, addBackend(store, auth.backend()).name);
    saveSession(store, { userId: 'user-1', email: 'e', accessToken: 'k', apiKey: 'k', keyId: 'kid-1', signedInAt: 1, issuedFor: auth.backend() });
    const out = await signOut({ store, session: resolveSession({ store, env: {} }) });
    expect(out).toMatchObject({ kind: 'cleared', key: { kind: 'failed', reason: expect.stringContaining('NOT_OWNER') } });
    expect(JSON.stringify(out)).not.toContain('example_data');
  });
});

describe('signIn with a second factor', () => {
  const challenged = (totpEnabled: boolean): Reply => ({
    data: { signIn: { result: { userId: 'user-1', accessToken: null, mfaRequired: true, mfaChallengeToken: 'challenge-1', totpEnabled } } }
  });
  const sent = { data: { sendMfaChallengeCode: { result: true } } };
  const accepted = { data: { completeMfaChallenge: { result: { outUserId: 'user-1', accessToken: 'access-mfa', accessTokenExpiresAt: '2030-01-01T00:00:00Z', deviceApprovalRequired: false } } } };
  const notAccepted: Reply = { data: { completeMfaChallenge: { result: { outUserId: null, accessToken: null, accessTokenExpiresAt: null, deviceApprovalRequired: null } } } };

  beforeEach(() => {
    auth.replies.signIn = () => challenged(false);
    auth.replies.sendMfaChallengeCode = () => sent;
    auth.replies.completeMfaChallenge = (call) => (call.variables.input.totpCode === '123456' ? accepted : notAccepted);
  });

  it('stops after the password with the challenge and the code it had sent, storing nothing; the code completes that sign-in', async () => {
    const stopped = (await signInError(login())) as SignInError & { challenge: SignInChallenge };
    expect(stopped).toMatchObject({ kind: 'second-factor-required', challenge: { authEndpoint: auth.endpoint, email: 'dev@example.com', userId: 'user-1', token: 'challenge-1', method: 'email' } });
    expect(auth.calls.at(-1)).toMatchObject({ op: 'sendMfaChallengeCode', variables: { input: { userId: 'user-1', mfaChallengeToken: 'challenge-1', mfaMethod: 'email' } } });
    expect(store.listContexts()).toEqual([]);

    const result = await signIn({ store, backend: auth.backend(), email: 'dev@example.com', challenge: stopped.challenge, code: '123456' });

    expect(auth.calls.find((call) => call.op === 'completeMfaChallenge')?.variables.input).toMatchObject({ userId: 'user-1', mfaChallengeToken: 'challenge-1', totpCode: '123456', mfaMethod: 'email' });
    expect(auth.calls.find((call) => call.op === 'createApiKey')?.bearer).toBe('access-mfa');
    expect(loadSession(store, result.context)).toMatchObject({ userId: 'user-1', apiKey: 'key-1' });
    expect(auth.calls.at(-1)).toMatchObject({ op: 'signOut', bearer: 'access-mfa' });
  });

  it.each<[string, () => void, SignInChallenge['method'], string[]]>([
    ['an authenticator app, sending nothing', () => (auth.replies.signIn = () => challenged(true)), 'totp', []],
    ['a text message when email codes are off', () => (auth.replies.sendMfaChallengeCode = (call) => (call.variables.input.mfaMethod === 'email' ? failure('MFA_METHOD_NOT_ENABLED') : sent)), 'sms', ['email', 'sms']]
  ])('takes the code from %s', async (_name, arrange, method, sentBy) => {
    arrange();
    expect(await signInError(login())).toMatchObject({ kind: 'second-factor-required', challenge: { method } });
    expect(auth.calls.filter((call) => call.op === 'sendMfaChallengeCode').map((call) => call.variables.input.mfaMethod)).toEqual(sentBy);
  });

  it('says so when the account has only a factor no code gives, such as a security key', async () => {
    auth.replies.sendMfaChallengeCode = () => failure('MFA_METHOD_NOT_ENABLED');
    expect(await signInError(login())).toMatchObject({ kind: 'second-factor-unsupported' });
  });

  it('stores nothing and makes no key when the backend does not accept the code', async () => {
    const { challenge } = (await signInError(login())) as SignInError & { challenge: SignInChallenge };
    const error = await signInError(signIn({ store, backend: auth.backend(), email: 'dev@example.com', challenge, code: '000000' }));
    expect(error.kind).toBe('invalid-credentials');
    expect(auth.ops()).not.toContain('createApiKey');
    expect(store.listContexts()).toEqual([]);
  });

  it('sends a challenge only to the auth endpoint that issued it, for its own email', async () => {
    const { challenge } = (await signInError(login())) as SignInError & { challenge: SignInChallenge };
    const before = auth.calls.length;
    for (const proof of [{ challenge: { ...challenge, authEndpoint: 'http://127.0.0.1:1/graphql' }, email: 'dev@example.com' }, { challenge, email: 'other@example.com' }]) {
      expect((await signInError(signIn({ store, backend: auth.backend(), email: proof.email, challenge: proof.challenge, code: '123456' }))).kind).toBe('invalid-input');
    }
    expect(auth.calls.length).toBe(before);
  });

  it('keeps a challenge for a second run only in the store, with mode 0600, and gives it back for its context', async () => {
    const { challenge } = (await signInError(login())) as SignInError & { challenge: SignInChallenge };
    saveSignInChallenge(store, 'local', challenge);
    expect(loadSignInChallenge(store, 'local', challenge.authEndpoint)).toEqual(challenge);
    expect(loadSignInChallenge(store, 'other', challenge.authEndpoint)).toBeNull();
    const dir = path.join(storeDirs(store).cache, 'sign-in');
    expect(fs.readdirSync(dir).map((name) => fs.statSync(path.join(dir, name)).mode & 0o777)).toEqual([0o600]);
  });
});

describe('signOut', () => {
  const session = () => ({ userId: 'user-1', email: 'dev@example.com', accessToken: 'token', apiKey: 'k', keyId: 'kid-1', signedInAt: 1, issuedFor: auth.backend() });
  const out = (env: NodeJS.ProcessEnv = {}) => signOut({ store, session: resolveSession({ store, env }) });

  it('revokes the key at its issuer and clears the session', async () => {
    selectBackend(store, addBackend(store, auth.backend()).name);
    saveSession(store, session());
    await expect(out()).resolves.toEqual({ kind: 'cleared', context: auth.context(), key: { kind: 'revoked', keyId: 'kid-1' } });
    expect(auth.calls[0]).toMatchObject({ op: 'revokeApiKey', bearer: 'k' });
    expect(store.getCredentials(auth.context())).toBeNull();
  });

  it('does not revoke or clear a replacement when signing out of a stale session', async () => {
    selectBackend(store, addBackend(store, auth.backend()).name);
    saveSession(store, session());
    const stale = resolveSession({ store, env: {} });
    saveSession(store, { ...session(), accessToken: 'new-token', apiKey: 'new-key', keyId: 'new-id' });

    await expect(signOut({ store, session: stale })).resolves.toEqual({ kind: 'not-signed-in', context: auth.context() });
    expect(auth.calls).toEqual([]);
    expect(loadSession(store)?.keyId).toBe('new-id');
  });

  it('says the key was not revoked when the server does not confirm the revoke', async () => {
    auth.replies.revokeApiKey = () => ({ data: { revokeApiKey: { result: false } } });
    selectBackend(store, addBackend(store, auth.backend()).name);
    saveSession(store, session());
    expect(await out()).toMatchObject({ kind: 'cleared', key: { kind: 'failed', keyId: 'kid-1', reason: expect.stringContaining('did not confirm') } });
  });

  it('says the key was revoked or ended already when the backend refuses it as the bearer of its own revoke', async () => {
    auth.replies.revokeApiKey = () => failure('UNAUTHENTICATED');
    selectBackend(store, addBackend(store, auth.backend()).name);
    saveSession(store, session());
    expect(await out()).toEqual({ kind: 'cleared', context: auth.context(), key: { kind: 'already-ended', keyId: 'kid-1' } });
  });

  it('clears the session and says why when the revoke fails', async () => {
    auth.replies.revokeApiKey = () => failure('FORBIDDEN', 'not yours');
    selectBackend(store, addBackend(store, auth.backend()).name);
    saveSession(store, session());
    const warn = jest.spyOn(console, 'warn');
    const result = await out();
    expect(result).toMatchObject({ kind: 'cleared', key: { kind: 'failed', keyId: 'kid-1', reason: expect.stringContaining('FORBIDDEN') } });
    expect(store.getCredentials(auth.context())).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('revokes at the issuer the credential records, never at the auth plane the context names now', async () => {
    const other = new FakeAuth();
    await other.start();
    try {
      selectBackend(store, addBackend(store, other.backend(), 'custom').name);
      saveSession(store, session(), 'custom');
      expect(resolveSession({ store, env: {} })).toMatchObject({ kind: 'issuer-mismatch', issuedFor: auth.backend() });
      await expect(out()).resolves.toEqual({ kind: 'cleared', context: 'custom', key: { kind: 'revoked', keyId: 'kid-1' } });
      expect(auth.calls).toEqual([expect.objectContaining({ op: 'revokeApiKey', bearer: 'k' })]);
      expect(other.calls).toEqual([]);
    } finally {
      await other.stop();
    }
  });

  it('sends nothing for a credential with no recorded issuer, clears it, and says the key was not revoked', async () => {
    selectBackend(store, addBackend(store, auth.backend()).name);
    saveSession(store, { ...session(), issuedFor: undefined });
    const result = await out();
    expect(result).toMatchObject({ kind: 'cleared', key: { kind: 'failed', keyId: 'kid-1', reason: expect.stringContaining('did not record the auth endpoint that issued it') } });
    expect(store.getCredentials(auth.context())).toBeNull();
    expect(auth.calls).toEqual([]);
  });

  it('clears the session of a context that lacks a plane, revoking at its issuer', async () => {
    store.createContext('partial', { endpoint: auth.endpoint, targets: { api: { endpoint: auth.endpoint } } });
    store.setCurrentContext('partial');
    saveSession(store, session());
    await expect(out()).resolves.toEqual({ kind: 'cleared', context: 'partial', key: { kind: 'revoked', keyId: 'kid-1' } });
    expect(store.getCredentials('partial')).toBeNull();
  });

  it('reports a session with no key as cleared with the key absent', async () => {
    selectBackend(store, addBackend(store, auth.backend()).name);
    saveSession(store, { ...session(), apiKey: undefined, keyId: undefined });
    await expect(out()).resolves.toEqual({ kind: 'cleared', context: auth.context(), key: { kind: 'absent' } });
  });

  it('is not-signed-in when nothing is stored', async () => {
    await expect(out()).resolves.toEqual({ kind: 'not-signed-in', context: null });
    expect(auth.calls).toEqual([]);
  });

  it('rejects an incomplete endpoint override and keeps the stored session', async () => {
    selectBackend(store, addBackend(store, auth.backend()).name);
    saveSession(store, session());
    await expect(out({ CONSTRUCTIVE_API_ENDPOINT: 'https://api.example.com/graphql' })).rejects.toThrow('CONSTRUCTIVE_AUTH_ENDPOINT');
    expect(store.getCredentials(auth.context())).not.toBeNull();
    expect(auth.calls).toEqual([]);
  });

  it('removes nothing for a session from the environment, and leaves the stored one alone', async () => {
    selectBackend(store, addBackend(store, auth.backend()).name);
    saveSession(store, session());
    const env = {
      CONSTRUCTIVE_USER_ID: 'env-user',
      CONSTRUCTIVE_ACCESS_TOKEN: 'env-token',
      CONSTRUCTIVE_API_ENDPOINT: 'https://records.example.com/api',
      CONSTRUCTIVE_AUTH_ENDPOINT: 'https://identity.example.com/auth',
      CONSTRUCTIVE_MODULES_ENDPOINT: 'https://services.example.com/modules',
      CONSTRUCTIVE_AGENT_ENDPOINT: 'https://services.example.com/agent',
      CONSTRUCTIVE_COMPUTE_ENDPOINT: 'https://services.example.com/compute'
    };
    await expect(out(env)).resolves.toEqual({ kind: 'from-environment' });
    expect(store.getCredentials(auth.context())).not.toBeNull();
    expect(auth.calls).toEqual([]);
  });
});

describe('verifySession', () => {
  const signedIn = () => {
    selectBackend(store, addBackend(store, auth.backend()).name);
    saveSession(store, { userId: 'user-1', email: 'e', accessToken: 'token', apiKey: 'key', keyId: 'kid', signedInAt: 1, issuedFor: auth.backend() });
    const session = resolveSession({ store, env: {} });
    if (session.kind !== 'signed-in') throw new Error(`expected signed-in, got ${session.kind}`);
    return session;
  };

  it.each<[string, Reply | 'unreachable', string]>([
    ['the credential works', { data: { currentUser: { id: 'user-1' } } }, 'accepted'],
    ['the server rejects it', failure('UNAUTHENTICATED', 'expired'), 'rejected'],
    ['the server answers HTTP 401', { status: 401 }, 'rejected'],
    ['the server sees no user', { data: { currentUser: null } }, 'rejected'],
    ['the credential belongs to someone else', { data: { currentUser: { id: 'user-2' } } }, 'rejected'],
    ['the server fails', { status: 502 }, 'unchecked'],
    ['the server has another error', failure('INTERNAL_SERVER_ERROR', 'boom'), 'unchecked'],
    ['the backend is down', 'unreachable', 'unchecked']
  ])('says %s', async (_name, reply, kind) => {
    const session = signedIn();
    if (reply === 'unreachable') await auth.stop();
    else auth.replies.currentUser = () => reply;
    const check = await verifySession(session);
    expect(check.kind).toBe(kind);
    if (reply !== 'unreachable') expect(auth.calls.at(-1)).toMatchObject({ op: 'currentUser', bearer: 'key' });
  });
});

describe('the request time limit', () => {
  const limit = backendRequest.timeLimitMs;
  beforeEach(() => {
    backendRequest.timeLimitMs = 300;
  });
  afterEach(() => {
    backendRequest.timeLimitMs = limit;
  });

  it('ends the key mint and the key revoke at the limit, and closes their connections', async () => {
    auth.replies.createApiKey = () => 'hang';
    const signingIn = login();

    const other = openStore(fs.mkdtempSync(path.join(home, 'other-')));
    selectBackend(other, addBackend(other, auth.backend()).name);
    saveSession(other, { userId: 'u', email: 'e', accessToken: 't', keyId: 'kid', apiKey: 'k', signedInAt: 1, issuedFor: auth.backend() });
    auth.replies.revokeApiKey = () => 'hang';
    const signingOut = signOut({ store: other, session: resolveSession({ store: other, env: {} }) });

    const [result, out] = await Promise.all([signInError(signingIn), signingOut]);
    expect(result).toMatchObject({ kind: 'backend-unreachable', message: expect.stringContaining('nothing came within 0.3 s') });
    expect(result.message).toContain('The backend may have made the key all the same');
    expect(loadSession(store, auth.context())).toBeNull();
    expect(out).toMatchObject({ kind: 'cleared', key: { kind: 'failed', reason: expect.stringContaining('nothing came within 0.3 s') } });
    await Promise.all(auth.hung);
  });
});

describe('a request whose answer was lost', () => {
  const lost = (reason: 'time-limit' | 'cut', change: boolean) =>
    new BackendUnreachableError('http://auth.test/graphql', new NoAnswerError(reason, reason === 'cut' ? 'the connection closed before the whole answer arrived' : 'nothing came within 40 s', true, change)).message;

  it('says the change may have been applied when the request was a change, and asks for a check before a retry', () => {
    expect(lost('time-limit', true)).toBe('The server at http://auth.test/graphql did not answer: nothing came within 40 s. The change it asked for may have been applied all the same: check before you retry.');
    expect(lost('cut', true)).toBe('The server at http://auth.test/graphql closed the connection before its answer was complete. The change it asked for may have been applied all the same: check before you retry.');
    expect(lost('time-limit', false)).toBe('The server at http://auth.test/graphql did not answer: nothing came within 40 s. Check that it is running, then retry.');
  });
});

describe('a sign-in that is stopped, or whose key answer is lost', () => {
  const stoppable = (controller: AbortController, on: ConfigStore = store) =>
    withRequestSignal(controller.signal, () => signIn({ store: on, backend: auth.backend(), email: 'dev@example.com', password: 'pw', signal: controller.signal }));

  it('stores nothing when stopped while the key is made, ends its sign-in all the same, and says a key may exist', async () => {
    const controller = new AbortController();
    auth.replies.createApiKey = () => {
      controller.abort();
      return 'hang';
    };
    const error = await signInError(stoppable(controller));
    expect(error).toBeInstanceOf(OperationStoppedError);
    expect(error.message).toMatch(/^The sign-in was stopped while the backend made its API key, so nothing was stored\. The backend may have made the key all the same/);
    expect(error.message).toContain('The sign-in was ended.');
    expect(auth.ops()).toEqual(['signIn', 'createApiKey', 'signOut']);
    expect(store.listContexts()).toEqual([]);
  });

  it('revokes the new key and ends its sign-in when stopped after the key is made, before anything is stored', async () => {
    const controller = new AbortController();
    // The stop comes once the key's answer is in, as signIn reads the context it is about to write.
    const stopping = new Proxy(store, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (prop === 'loadContext') return (...args: Parameters<ConfigStore['loadContext']>) => (auth.ops().includes('createApiKey') && controller.abort(), target.loadContext(...args));
        return typeof value === 'function' ? value.bind(target) : value;
      }
    });
    const error = await signInError(stoppable(controller, stopping));
    expect(error).toBeInstanceOf(OperationStoppedError);
    expect(error.message).toBe('The sign-in was stopped before it was stored, so nothing was stored. The new key was revoked again. The sign-in was ended.');
    expect(auth.calls.map((call) => (call.op === 'revokeApiKey' ? `revokeApiKey ${call.variables.input.keyId}` : call.op))).toEqual(['signIn', 'createApiKey', 'revokeApiKey kid-1', 'signOut']);
    expect(store.listContexts()).toEqual([]);
  });

  it('ends its password sign-in all the same when stopped right after the session is stored', async () => {
    const controller = new AbortController();
    const stopping = new Proxy(store, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (prop === 'setCredentials') return (...args: Parameters<ConfigStore['setCredentials']>) => (target.setCredentials(...args), controller.abort());
        return typeof value === 'function' ? value.bind(target) : value;
      }
    });
    const result = await stoppable(controller, stopping);
    expect(result.session.userId).toBe(loadSession(store, auth.context())?.userId);
    expect(auth.ops()).toEqual(['signIn', 'createApiKey', 'signOut']);
  });

  it('says the answer was lost and a key may exist when the connection drops after the key request, and stores nothing', async () => {
    auth.replies.createApiKey = () => 'reset';
    const error = await signInError(login());
    expect(error.kind).toBe('backend-unreachable');
    expect(error.message).toMatch(/^The sign-in to \S+ worked, but the answer to the request that makes its API key was lost \(.+\), so nothing was stored\. The backend may have made the key all the same/);
    expect(error.message).not.toContain('no API key could be made');
    expect(loadSession(store, auth.context())).toBeNull();
  });

  it('says the sign-in could not be ended when its sign-out fails as well, never that it was ended', async () => {
    auth.replies.createApiKey = () => ({ status: 500 });
    auth.replies.signOut = () => ({ status: 503 });
    const error = await signInError(login());
    expect(error.message).not.toContain('the sign-in was ended');
    expect(error.message).toMatch(/The sign-in could not be ended \(.+\); it ends by itself when its session expires\.$/);
  });
});

describe('a backend that limits requests', () => {
  it('is rate-limited at the key step too, and says how long it asks to wait', async () => {
    auth.replies.createApiKey = () => ({ status: 429, retryAfter: '7' });
    const error = await signInError(login());
    expect(error).toMatchObject({ kind: 'rate-limited', message: expect.stringContaining('it asks to wait 7 seconds') });
    expect(loadSession(store, auth.context())).toBeNull();
  });
});

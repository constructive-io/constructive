import type { Request } from 'express';

import { formatError } from '../../middleware/format-error';
import {
  createStepUpProofPlugin,
  type StepUpProofArgs,
  type StepUpProofVerifier,
  turnstileVerifier,
  verifyStepUpProof
} from '../step-up-proof-plugin';

jest.mock('@constructive-io/captcha', () => ({
  verifyTurnstileToken: jest.fn()
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { verifyTurnstileToken } = require('@constructive-io/captcha') as { verifyTurnstileToken: jest.Mock };

type Statement = { text: string; values?: unknown[] };

const userId = '0192f0c4-1d2e-7c3a-9b4d-5e6f7a8b9c0d';
const sessionId = '0192f0c4-1d2e-7c3a-9b4d-5e6f7a8b9c0e';
const siteKey = 'site-key';

const signedIn = {
  role: 'authenticated',
  'jwt.claims.user_id': userId,
  'jwt.claims.session_id': sessionId,
  'jwt.claims.origin': 'https://app.example.test'
};

const request = (overrides: Record<string, unknown> = {}): Request =>
  ({
    api: { authSettings: { privateSchema: 'tenant_auth_private', enableCaptcha: false, captchaSiteKey: siteKey } },
    clientIp: '203.0.113.7',
    get: (name: string) => (name.toLowerCase() === 'host' ? 'app.example.test:443' : undefined),
    ...overrides
  }) as unknown as Request;

const database = (stamped: unknown = true) => {
  const statements: Statement[] = [];
  const tx: { query: (statement: Statement) => Promise<{ rows: unknown[] }>; withTransaction: <T>(cb: (inner: unknown) => Promise<T>) => Promise<T> } = {
    query: async (statement: Statement) => {
      statements.push(statement);
      return { rows: statement.text.includes('stamp_session_proof') ? [{ stamped }] : [] };
    },
    withTransaction: (cb) => cb(tx)
  };
  const settingsSeen: Array<Record<string, string> | null> = [];
  const withPgClient: StepUpProofArgs['withPgClient'] = async (pgSettings, cb) => {
    settingsSeen.push(pgSettings);
    return cb(tx as never);
  };
  return { statements, settingsSeen, withPgClient };
};

const args = (
  db: ReturnType<typeof database>,
  overrides: Partial<StepUpProofArgs> = {}
): StepUpProofArgs => ({
  input: { method: 'turnstile', token: 'a-token' },
  withPgClient: db.withPgClient,
  pgSettings: signedIn,
  req: request(),
  ...overrides
});

const accepts: StepUpProofVerifier = async () => true;
const refuses: StepUpProofVerifier = async () => false;

const stampOf = (db: ReturnType<typeof database>): Statement | undefined =>
  db.statements.find((statement) => statement.text.includes('stamp_session_proof'));

describe('verifyStepUpProof', () => {
  it('records the method on the session once its verifier accepts the token', async () => {
    const db = database();
    const verify = jest.fn(accepts);

    await expect(verifyStepUpProof(args(db), { turnstile: verify })).resolves.toEqual({
      clientMutationId: null,
      verified: true
    });

    expect(verify).toHaveBeenCalledWith('a-token', expect.anything());
    expect(stampOf(db)).toEqual({
      text: 'SELECT tenant_auth_private.stamp_session_proof($1) AS stamped',
      values: ['turnstile']
    });
  });

  it('calls the procedure with the request claims and without the request role', async () => {
    const db = database();
    await verifyStepUpProof(args(db), { turnstile: accepts });

    // No role is handed to the pool, and none is set in the transaction.
    expect(db.settingsSeen).toEqual([null]);
    const [setConfig] = db.statements;
    const applied = Object.fromEntries(JSON.parse(setConfig.values?.[0] as string));
    expect(applied).toEqual({
      'jwt.claims.user_id': userId,
      'jwt.claims.session_id': sessionId,
      'jwt.claims.origin': 'https://app.example.test'
    });
    expect(db.statements.indexOf(setConfig)).toBeLessThan(db.statements.indexOf(stampOf(db) as Statement));
  });

  it('quotes the schema it was given', async () => {
    const db = database();
    const req = request({ api: { authSettings: { privateSchema: 'tenant-1"; DROP' } } });
    await verifyStepUpProof(args(db, { req }), { turnstile: accepts });
    expect(stampOf(db)?.text).toBe('SELECT "tenant-1""; DROP".stamp_session_proof($1) AS stamped');
  });

  it('records nothing when the verifier refuses the token', async () => {
    const db = database();
    await expect(verifyStepUpProof(args(db), { turnstile: refuses })).rejects.toMatchObject({
      extensions: { code: 'STEP_UP_PROOF_FAILED' }
    });
    expect(db.statements).toEqual([]);
  });

  it.each([['a truthy string', 'yes'], ['an object', { outcome: 'accepted' }], ['undefined', undefined]])(
    'records nothing when the verifier answers %s instead of true',
    async (_label, answer) => {
      const db = database();
      const verify = (async () => answer) as unknown as StepUpProofVerifier;
      await expect(verifyStepUpProof(args(db), { turnstile: verify })).rejects.toMatchObject({
        extensions: { code: 'STEP_UP_PROOF_FAILED' }
      });
      expect(db.statements).toEqual([]);
    }
  );

  it('records nothing when the verifier throws', async () => {
    const db = database();
    const verify: StepUpProofVerifier = async () => {
      throw new Error('siteverify is down');
    };
    await expect(verifyStepUpProof(args(db), { turnstile: verify })).rejects.toThrow('siteverify is down');
    expect(db.statements).toEqual([]);
  });

  it.each([
    ['no user', { ...signedIn, 'jwt.claims.user_id': '' }],
    ['no session', { role: 'authenticated', 'jwt.claims.user_id': userId }],
    ['no settings at all', null]
  ])('refuses a caller with %s before the token is looked at', async (_label, pgSettings) => {
    const db = database();
    const verify = jest.fn(accepts);
    await expect(
      verifyStepUpProof(args(db, { pgSettings: pgSettings as Record<string, string> | null }), { turnstile: verify })
    ).rejects.toMatchObject({ extensions: { code: 'UNAUTHENTICATED' } });
    expect(verify).not.toHaveBeenCalled();
    expect(db.statements).toEqual([]);
  });

  it.each([
    ['a method with no verifier', 'totp'],
    ['password, which the database verifies itself', 'password'],
    ['a name every object inherits', 'constructor'],
    ['another inherited name', 'toString'],
    ['__proto__', '__proto__']
  ])('refuses %s', async (_label, method) => {
    const db = database();
    const verify = jest.fn(accepts);
    await expect(
      verifyStepUpProof(args(db, { input: { method, token: 'a-token' } }), { turnstile: verify })
    ).rejects.toMatchObject({ extensions: { code: 'STEP_UP_METHOD_INVALID' } });
    expect(verify).not.toHaveBeenCalled();
    expect(db.statements).toEqual([]);
  });

  it.each([
    ['a missing method', { token: 'a-token' }],
    ['an empty method', { method: '', token: 'a-token' }],
    ['a method that is not a string', { method: ['turnstile'], token: 'a-token' }],
    ['an overlong method', { method: 'm'.repeat(65), token: 'a-token' }],
    ['a missing token', { method: 'turnstile' }],
    ['an empty token', { method: 'turnstile', token: '' }],
    ['a token that is not a string', { method: 'turnstile', token: { value: 'a-token' } }],
    ['no input', null]
  ])('refuses %s', async (_label, input) => {
    const db = database();
    const verify = jest.fn(accepts);
    await expect(
      verifyStepUpProof(args(db, { input: input as StepUpProofArgs['input'] }), { turnstile: verify })
    ).rejects.toMatchObject({ extensions: { code: 'BAD_USER_INPUT' } });
    expect(verify).not.toHaveBeenCalled();
    expect(db.statements).toEqual([]);
  });

  it('refuses a database whose auth schema did not resolve', async () => {
    const db = database();
    const verify = jest.fn(accepts);
    const req = request({ api: { authSettings: {} } });
    await expect(verifyStepUpProof(args(db, { req }), { turnstile: verify })).rejects.toMatchObject({
      extensions: { code: 'STEP_UP_METHOD_INVALID' }
    });
    expect(verify).not.toHaveBeenCalled();
    expect(db.statements).toEqual([]);
  });

  it.each([[false], [null], ['true']])(
    'fails when the procedure answers %p instead of true',
    async (stamped) => {
      const db = database(stamped);
      await expect(verifyStepUpProof(args(db), { turnstile: accepts })).rejects.toThrow(
        'stamp_session_proof did not record the proof'
      );
    }
  );

  it('lets the procedure refusal through, so an API key session or a foreign origin is refused by the database', async () => {
    const db = database();
    const withPgClient: StepUpProofArgs['withPgClient'] = async () => {
      throw Object.assign(new Error('STEP_UP_SESSION_INVALID'), { code: 'P0001' });
    };
    await expect(verifyStepUpProof(args(db, { withPgClient }), { turnstile: accepts })).rejects.toThrow(
      'STEP_UP_SESSION_INVALID'
    );
  });
});

describe('the turnstile verifier', () => {
  const settings = { secretKey: 'secret', siteKey, expectedHostnames: ['example.test'] };

  beforeEach(() => verifyTurnstileToken.mockReset());

  it('accepts a token Turnstile accepts, held to the routed host and the client address', async () => {
    verifyTurnstileToken.mockResolvedValue({ outcome: 'accepted' });
    await expect(turnstileVerifier(settings)('a-token', request())).resolves.toBe(true);
    expect(verifyTurnstileToken).toHaveBeenCalledWith('a-token', {
      secretKey: 'secret',
      expectedHostname: 'app.example.test',
      expectedHostnames: ['example.test'],
      remoteip: '203.0.113.7'
    });
  });

  it.each([['rejected'], ['hostname'], ['unreachable'], ['malformed'], ['token_missing']])(
    'refuses a token Turnstile answers %s for (an invalid, replayed or wrong-host token)',
    async (reason) => {
      verifyTurnstileToken.mockResolvedValue({ outcome: 'refused', reason });
      await expect(turnstileVerifier(settings)('a-token', request())).resolves.toBe(false);
    }
  );

  it('refuses a token accepted under a testing key, which checks for no human', async () => {
    verifyTurnstileToken.mockResolvedValue({ outcome: 'accepted', testingKey: true });
    await expect(turnstileVerifier(settings)('a-token', request())).resolves.toBe(false);
    await expect(turnstileVerifier({ ...settings, testingKeyProof: false })('a-token', request())).resolves.toBe(false);
  });

  it('accepts under a testing key only when the server opts in', async () => {
    verifyTurnstileToken.mockResolvedValue({ outcome: 'accepted', testingKey: true });
    await expect(turnstileVerifier({ ...settings, testingKeyProof: true })('a-token', request())).resolves.toBe(true);
  });

  it('still refuses a rejected token when the server opts in to testing keys', async () => {
    verifyTurnstileToken.mockResolvedValue({ outcome: 'refused', reason: 'rejected', testingKey: true });
    await expect(turnstileVerifier({ ...settings, testingKeyProof: true })('a-token', request())).resolves.toBe(false);
  });

  it('refuses without asking Turnstile when the server holds no secret', async () => {
    await expect(turnstileVerifier({ siteKey })('a-token', request())).resolves.toBe(false);
    await expect(turnstileVerifier({ siteKey, secretKey: '  ' })('a-token', request())).resolves.toBe(false);
    expect(verifyTurnstileToken).not.toHaveBeenCalled();
  });

  it('refuses without asking Turnstile when the realm has no site key', async () => {
    const req = request({ api: { authSettings: { privateSchema: 'tenant_auth_private' } } });
    await expect(turnstileVerifier(settings)('a-token', req)).resolves.toBe(false);
    expect(verifyTurnstileToken).not.toHaveBeenCalled();
  });

  it('refuses without asking Turnstile when the realm names a widget this server holds no secret for', async () => {
    const req = request({ api: { authSettings: { privateSchema: 'tenant_auth_private', captchaSiteKey: 'other' } } });
    await expect(turnstileVerifier(settings)('a-token', req)).resolves.toBe(false);
    expect(verifyTurnstileToken).not.toHaveBeenCalled();
  });

  it('does not need enable_captcha: the gate on sign-up and the human proof are separate switches', async () => {
    verifyTurnstileToken.mockResolvedValue({ outcome: 'accepted' });
    await expect(turnstileVerifier(settings)('a-token', request())).resolves.toBe(true);
  });
});

it.each([
  ['a refused proof', { turnstile: refuses }, 'STEP_UP_PROOF_FAILED'],
  ['an unknown method', {}, 'STEP_UP_METHOD_INVALID']
])('reports %s to the client as a public refusal, not a server error', async (_label, verifiers, code) => {
  const error = await verifyStepUpProof(args(database()), verifiers as Record<string, StepUpProofVerifier>).catch(
    (thrown) => thrown
  );
  const formatted = formatError(error);
  expect(formatted.extensions).toMatchObject({ code, class: 'public' });
  expect(formatted.message).not.toMatch(/unexpected|internal/i);
});

it('builds the plugin from the server captcha settings', () => {
  expect(createStepUpProofPlugin({ secretKey: 'secret', siteKey }).name).toBe('StepUpProofPlugin');
});

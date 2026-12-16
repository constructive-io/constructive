import { Logger } from '@pgpmjs/logger';
import type { Request } from 'express';

import {
  stepUpCaptchaSiteKeyFor,
  verifyStepUpProof,
  type VerifyStepUpProofArgs} from '../step-up-proof-plugin';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SECRET = 'test-secret';
const SITE_KEY = '0x4AAAAAAAsite-key-of-this-server';
const HOST = 'app.tenant.example';
const USER_ID = '0192f0c4-1d2e-7c3a-9b4d-5e6f7a8b9c0d';
const SESSION_ID = '0192f0c4-1d2e-7c3a-9b4d-5e6f7a8b9c0e';
const ORIGIN = 'https://tenant.example';

type Outbound = { url: string; secret: string | null; response: string | null; remoteip: string | null };
type Statement = { text: string; values?: unknown[] };

const settings = (overrides: Record<string, unknown> = {}) => ({
  secretKey: SECRET,
  siteKey: SITE_KEY,
  ...overrides
});

const request = ({
  token = 'good-token',
  captchaSiteKey = SITE_KEY,
  host = HOST,
  clientIp = '203.0.113.10'
}: { token?: string; captchaSiteKey?: string | null; host?: string; clientIp?: string | null } = {}): Request =>
  ({
    get: (name: string) =>
      name === 'host' ? host : name === 'x-captcha-token' ? token : undefined,
    clientIp: clientIp ?? undefined,
    api: { authSettings: { enableCaptcha: true, captchaSiteKey } },
    constructive: {
      useModule: async (name: string) =>
        name === 'authSurface' ? { privateSchema: 'tenant_auth_private' } : undefined
    }
  }) as unknown as Request;

const pgSettings = (overrides: Record<string, string> = {}): Record<string, string> => ({
  role: 'authenticated',
  'jwt.claims.user_id': USER_ID,
  'jwt.claims.session_id': SESSION_ID,
  'jwt.claims.origin': ORIGIN,
  ...overrides
});

interface FakeTx {
  query(statement: Statement): Promise<{ rows: Array<Record<string, unknown>> }>;
  withTransaction<T>(cb: (client: FakeTx) => Promise<T>): Promise<T>;
}

const fakeDb = (stamped = true) => {
  const settingsArgs: Array<Record<string, string> | null> = [];
  const statements: Statement[] = [];
  const withPgClient: VerifyStepUpProofArgs['withPgClient'] = async (pgSettingsArg, cb) => {
    settingsArgs.push(pgSettingsArg);
    const tx: FakeTx = {
      query: async (statement: Statement) => {
        statements.push(statement);
        if (statement.text.includes('stamp_session_proof')) return { rows: [{ stamped }] };
        return { rows: [] };
      },
      withTransaction: async <T>(next: (client: FakeTx) => Promise<T>): Promise<T> => next(tx)
    };
    return cb(tx);
  };
  return { settingsArgs, statements, withPgClient };
};

const stubFetch = (
  answer: (token: string | null) => Record<string, unknown>
): { calls: Outbound[]; restore: () => void } => {
  const calls: Outbound[] = [];
  const spy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url !== SITEVERIFY_URL) throw new Error(`unexpected outbound request to ${url}`);
    const params = new URLSearchParams(String(init?.body));
    const token = params.get('response');
    calls.push({
      url,
      secret: params.get('secret'),
      response: token,
      remoteip: params.get('remoteip')
    });
    return new Response(JSON.stringify(answer(token)), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  });
  return { calls, restore: () => spy.mockRestore() };
};

const accepted = (extra: Record<string, unknown> = {}) => ({
  success: true,
  hostname: HOST,
  ...extra
});

const rejected = () => ({ success: false, 'error-codes': ['invalid-input-response'] });

const codeOf = async (promise: Promise<unknown>): Promise<string | undefined> =>
  promise.then(
    (): string | undefined => undefined,
    (error: Error & { code?: string; extensions?: { code?: string } }): string | undefined =>
      error.code ?? error.extensions?.code
  );

describe('verifyStepUpProof', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('verifies a turnstile token and stamps the method on the request claims without the request role', async () => {
    const fetch = stubFetch(() => accepted());
    const db = fakeDb();
    const req = request();

    await expect(
      verifyStepUpProof({
        req,
        settings: settings(),
        input: { method: 'turnstile', token: 'good-token' },
        pgSettings: pgSettings(),
        withPgClient: db.withPgClient
      })
    ).resolves.toEqual({ verified: true });

    expect(fetch.calls).toEqual([
      {
        url: SITEVERIFY_URL,
        secret: SECRET,
        response: 'good-token',
        remoteip: '203.0.113.10'
      }
    ]);
    expect(db.settingsArgs).toEqual([null]);
    const applied = db.statements.find((statement) => statement.text.includes('set_config'));
    expect(applied?.values).toEqual([
      JSON.stringify([
        ['jwt.claims.user_id', USER_ID],
        ['jwt.claims.session_id', SESSION_ID],
        ['jwt.claims.origin', ORIGIN]
      ])
    ]);
    const stamp = db.statements.find((statement) => statement.text.includes('stamp_session_proof'));
    expect(stamp?.text).toContain('tenant_auth_private.stamp_session_proof($1)');
    expect(stamp?.values).toEqual(['turnstile']);
  });

  it('stamps nothing when the token is invalid', async () => {
    const fetch = stubFetch(() => rejected());
    const db = fakeDb();

    await expect(
      codeOf(
        verifyStepUpProof({
          req: request(),
          settings: settings(),
          input: { method: 'turnstile', token: 'bad-token' },
          pgSettings: pgSettings(),
          withPgClient: db.withPgClient
        })
      )
    ).resolves.toBe('CAPTCHA_FAILED');
    expect(fetch.calls).toHaveLength(1);
    expect(db.statements.some((statement) => statement.text.includes('stamp_session_proof'))).toBe(false);
  });

  it('refuses a reused token and stamps only once', async () => {
    const spent = new Set<string>();
    const fetch = stubFetch((token) => {
      if (token && !spent.has(token)) {
        spent.add(token);
        return accepted();
      }
      return { success: false, 'error-codes': ['timeout-or-duplicate'] };
    });
    const db = fakeDb();
    const args = (): VerifyStepUpProofArgs => ({
      req: request(),
      settings: settings(),
      input: { method: 'turnstile', token: 'once-token' },
      pgSettings: pgSettings(),
      withPgClient: db.withPgClient
    });

    await expect(verifyStepUpProof(args())).resolves.toEqual({ verified: true });
    await expect(codeOf(verifyStepUpProof(args()))).resolves.toBe('CAPTCHA_FAILED');
    expect(fetch.calls).toHaveLength(2);
    expect(db.statements.filter((statement) => statement.text.includes('stamp_session_proof'))).toHaveLength(1);
  });

  it('refuses a token from the wrong host and stamps nothing', async () => {
    const fetch = stubFetch(() => accepted({ hostname: 'evil.example' }));
    const db = fakeDb();

    await expect(
      codeOf(
        verifyStepUpProof({
          req: request({ host: 'app.tenant.example' }),
          settings: settings(),
          input: { method: 'turnstile', token: 'good-token' },
          pgSettings: pgSettings(),
          withPgClient: db.withPgClient
        })
      )
    ).resolves.toBe('CAPTCHA_FAILED');
    expect(fetch.calls).toHaveLength(1);
    expect(db.statements.some((statement) => statement.text.includes('stamp_session_proof'))).toBe(false);
  });

  it('refuses a token for a foreign widget before calling the verifier and stamps nothing', async () => {
    const fetch = stubFetch(() => accepted());
    const db = fakeDb();
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await expect(
      codeOf(
        verifyStepUpProof({
          req: request({ captchaSiteKey: '0x4AAAAAAAanother-realm-key' }),
          settings: settings(),
          input: { method: 'turnstile', token: 'good-token' },
          pgSettings: pgSettings(),
          withPgClient: db.withPgClient
        })
      )
    ).resolves.toBe('CAPTCHA_FAILED');
    expect(fetch.calls).toEqual([]);
    expect(String(error.mock.calls[0][0])).toContain('site-key-foreign');
    expect(db.statements.some((statement) => statement.text.includes('stamp_session_proof'))).toBe(false);
  });

  it('refuses and logs a testing-key verdict by default, and stamps when the option allows it', async () => {
    const testingAnswer = () => accepted({ hostname: 'example.com', metadata: { result_with_testing_key: true } });
    const fetch = stubFetch(testingAnswer);
    const db = fakeDb();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const base = (): Omit<VerifyStepUpProofArgs, 'settings'> => ({
      req: request(),
      input: { method: 'turnstile', token: 'good-token' },
      pgSettings: pgSettings(),
      withPgClient: db.withPgClient
    });

    await expect(codeOf(verifyStepUpProof({ ...base(), settings: settings() }))).resolves.toBe('CAPTCHA_FAILED');
    expect(fetch.calls).toHaveLength(1);
    expect(db.statements.some((statement) => statement.text.includes('stamp_session_proof'))).toBe(false);

    await expect(
      verifyStepUpProof({ ...base(), settings: settings({ allowTestingKey: true }) })
    ).resolves.toEqual({ verified: true });
    expect(fetch.calls).toHaveLength(2);
    expect(db.statements.filter((statement) => statement.text.includes('stamp_session_proof'))).toHaveLength(1);
    expect(warn).toHaveBeenCalled();
  });

  it.each(['totp', 'toString', 'constructor'])(
    'refuses an unknown method (%s) before verifying and stamps nothing',
    async (method) => {
      const fetch = stubFetch(() => accepted());
      const db = fakeDb();

      await expect(
        codeOf(
          verifyStepUpProof({
            req: request(),
            settings: settings(),
            input: { method, token: 'good-token' },
            pgSettings: pgSettings(),
            withPgClient: db.withPgClient
          })
        )
      ).resolves.toBe('CAPTCHA_FAILED');
      expect(fetch.calls).toEqual([]);
      expect(db.statements).toEqual([]);
    }
  );

  it('allows only one verification per request state and stamps at most once', async () => {
    const fetch = stubFetch(() => accepted());
    const db = fakeDb();
    const requestState = {};
    const base = {
      req: request(),
      settings: settings(),
      pgSettings: pgSettings(),
      withPgClient: db.withPgClient,
      requestState
    };

    await expect(
      verifyStepUpProof({ ...base, input: { method: 'turnstile', token: 'first-token' } })
    ).resolves.toEqual({ verified: true });
    await expect(
      codeOf(verifyStepUpProof({ ...base, input: { method: 'turnstile', token: 'second-token' } }))
    ).resolves.toBe('CAPTCHA_FAILED');
    expect(fetch.calls).toHaveLength(1);
    expect(db.statements.filter((statement) => statement.text.includes('stamp_session_proof'))).toHaveLength(1);
  });

  it('refuses a signed-out caller before verifying and stamps nothing', async () => {
    const fetch = stubFetch(() => accepted());
    const db = fakeDb();

    await expect(
      codeOf(
        verifyStepUpProof({
          req: request(),
          settings: settings(),
          input: { method: 'turnstile', token: 'good-token' },
          pgSettings: { role: 'anonymous' },
          withPgClient: db.withPgClient
        })
      )
    ).resolves.toBe('UNAUTHENTICATED');
    expect(fetch.calls).toEqual([]);
    expect(db.statements).toEqual([]);
  });

  it('exposes the realm site key only when this server can verify the widget', () => {
    expect(stepUpCaptchaSiteKeyFor(request(), settings())).toBe(SITE_KEY);
    expect(stepUpCaptchaSiteKeyFor(request(), settings({ allowTestingKey: true }))).toBe(SITE_KEY);
    expect(stepUpCaptchaSiteKeyFor(request(), { siteKey: SITE_KEY })).toBeNull();
    expect(stepUpCaptchaSiteKeyFor(request({ captchaSiteKey: 'foreign-key' }), settings())).toBeNull();
    expect(stepUpCaptchaSiteKeyFor(request({ captchaSiteKey: null }), settings())).toBeNull();
    expect(
      stepUpCaptchaSiteKeyFor(
        { ...request(), api: { authSettings: { enableCaptcha: false, captchaSiteKey: SITE_KEY } } } as Request,
        settings()
      )
    ).toBeNull();
    expect(stepUpCaptchaSiteKeyFor(undefined, settings())).toBeNull();
  });

  it('refuses and logs when the server has no captcha secret', async () => {
    const fetch = stubFetch(() => accepted());
    const db = fakeDb();
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await expect(
      codeOf(
        verifyStepUpProof({
          req: request(),
          settings: { siteKey: SITE_KEY },
          input: { method: 'turnstile', token: 'good-token' },
          pgSettings: pgSettings(),
          withPgClient: db.withPgClient
        })
      )
    ).resolves.toBe('CAPTCHA_FAILED');
    expect(fetch.calls).toEqual([]);
    expect(String(error.mock.calls[0][0])).toContain('missing-secret');
    expect(db.statements.some((statement) => statement.text.includes('stamp_session_proof'))).toBe(false);
  });
});

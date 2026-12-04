/**
 * The captcha gate through the real server. The Turnstile siteverify service
 * is replaced at `fetch`, the server's only way to it.
 */

import { Server } from '@constructive-io/graphql-server';
import path from 'path';
import type { PgTestClient } from 'pgsql-test';
import type supertest from 'supertest';

import { getConnections, seed } from '../src';

jest.setTimeout(60000);

const sharedSeedRoot = path.join(__dirname, '..', '..', '..', '__fixtures__', 'seed');
const localSeeds = path.join(__dirname, '..', '__fixtures__', 'seed');
const pgpmWorkspace = path.join(sharedSeedRoot, '..', '..');
const schemas = ['simple-pets-public', 'simple-pets-pets-public'];
const metaSchemas = [
  'catalog_private',
  'routing_public',
  'apps_public',
  'metaschema_public',
  'metaschema_modules_public'
];

const HOST = 'app.test.constructive.io';
const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SECRET = 'test-secret';
/** The `captcha_site_key` row of the seed, which is the realm's site key. */
const SITE_KEY = 'site-key';
const TOKEN = 'X-Captcha-Token';
const ID = '00000000-0000-4000-8000-000000000001';

const SIGN_UP_FIELD = 'signUp(input: { email: "new@example.com", password: "password" }) { result { accessToken } }';
const SIGN_UP = `mutation SignUp { ${SIGN_UP_FIELD} }`;
const SIGN_IN = 'mutation SignIn { signIn(input: { email: "user@example.com", password: "password" }) { result { accessToken } } }';

/** Every gated mutation, with the name its stand-in records when it runs. */
const GATED: Array<[field: string, selection: string, recorded: string]> = [
  ['signUp', SIGN_UP_FIELD, 'sign_up'],
  ['forgotPassword', 'forgotPassword(input: { email: "user@example.com" }) { result }', 'forgot_password'],
  ['requestMagicLink', 'requestMagicLink(input: { email: "new@example.com" }) { result }', 'request_magic_link'],
  ['sendSmsOtp', 'sendSmsOtp(input: { phone: "+15555550100" }) { result }', 'send_sms_otp'],
  ['sendVerificationEmail', 'sendVerificationEmail(input: { email: "user@example.com" }) { result }', 'send_verification_email']
];

const NOT_GATED: Array<[field: string, selection: string, recorded: string]> = [
  ['signUpMagicLink', 'signUpMagicLink(input: { token: "t" }) { result }', 'sign_up_magic_link'],
  ['signUpSms', 'signUpSms(input: { phone: "+15555550100", code: "123456" }) { result }', 'sign_up_sms'],
  [
    'resetPassword',
    `resetPassword(input: { roleId: "${ID}", resetToken: "t", newPassword: "password" }) { result }`,
    'reset_password'
  ],
  ['verifyEmail', `verifyEmail(input: { emailId: "${ID}", token: "t" }) { result }`, 'verify_email'],
  ['signInSmsOtp', 'signInSmsOtp(input: { phone: "+15555550100", code: "123456" }) { result }', 'sign_in_sms_otp'],
  ['signInMagicLink', 'signInMagicLink(input: { token: "t" }) { result }', 'sign_in_magic_link'],
  [
    'sendMfaChallengeCode',
    `sendMfaChallengeCode(input: { userId: "${ID}", mfaChallengeToken: "t", mfaMethod: "email" }) { result }`,
    'send_mfa_challenge_code'
  ]
];

const codes = (res: supertest.Response): string[] => 
  (res.body?.errors ?? []).map((e: { extensions?: { code?: string } }) => e.extensions?.code);

type CaptchaEnvironment = { CAPTCHA_SECRET_KEY?: string; CAPTCHA_SITE_KEY?: string; CAPTCHA_EXPECTED_HOSTNAMES?: string };

/** A server that can verify for the realm: the secret, and the site key the realm's row names. */
const VERIFYING_SERVER: CaptchaEnvironment = { CAPTCHA_SECRET_KEY: SECRET, CAPTCHA_SITE_KEY: SITE_KEY };

let request: supertest.Agent;
let pg: PgTestClient;
let fetchSpy: jest.SpyInstance;
let verifications: Array<{ secret: string | null; response: string | null }>;
let clientAddresses: Array<string | null>;
let verifierDown: boolean;
let reportedHostname: string;
const saved: CaptchaEnvironment = {
  CAPTCHA_SECRET_KEY: process.env.CAPTCHA_SECRET_KEY,
  CAPTCHA_SITE_KEY: process.env.CAPTCHA_SITE_KEY,
  CAPTCHA_EXPECTED_HOSTNAMES: process.env.CAPTCHA_EXPECTED_HOSTNAMES
};
const teardowns: Array<() => Promise<void>> = [];

const CAPTCHA_VARIABLES: Array<keyof CaptchaEnvironment> = [
  'CAPTCHA_SECRET_KEY',
  'CAPTCHA_SITE_KEY',
  'CAPTCHA_EXPECTED_HOSTNAMES'
];

const setEnvironment = (values: CaptchaEnvironment): void => {
  for (const name of CAPTCHA_VARIABLES) {
    const value = values[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
};

/** The verifier accepts exactly one token, once, as the real service does. */
const stubVerifier = (): jest.SpyInstance => {
  const spent = new Set<string>();
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url !== VERIFY_URL) throw new Error(`unexpected outbound request to ${url}`);
    if (verifierDown) throw new Error('connect ECONNREFUSED');
    const params = new URLSearchParams(String(init?.body));
    const response = params.get('response');
    verifications.push({ secret: params.get('secret'), response });
    clientAddresses.push(params.get('remoteip'));
    const success = params.get('secret') === SECRET && response?.startsWith('good') && !spent.has(response);
    if (success) spent.add(response);
    return new Response(
      JSON.stringify(
        success ? { success: true, hostname: reportedHostname } : { success: false, 'error-codes': ['invalid-input-response'] }
      ),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  });
};

const startServer = async (env: CaptchaEnvironment): Promise<void> => {
  // The service and the handler caches are keyed by host, so a new server on
  // this host would answer with the previous server's database and gate.
  await Server.closeCaches();
  fetchSpy?.mockRestore();
  setEnvironment(env);
  const suite = await getConnections(
    {
      schemas,
      authRole: 'anonymous',
      server: { useRouting: true, api: { isPublic: true, metaSchemas } }
    },
    [
      seed.pgpm(pgpmWorkspace),
      seed.sqlfile([
        path.join(sharedSeedRoot, 'app-schemas', 'simple-pets', 'schema.sql'),
        path.join(sharedSeedRoot, 'scoped', 'test-data.sql'),
        path.join(localSeeds, 'auth-cookie', 'schema.sql'),
        path.join(localSeeds, 'captcha', 'schema.sql')
      ])
    ]
  );
  ({ request, pg } = suite);
  teardowns.push(suite.teardown);
  fetchSpy = stubVerifier();
};

const post = (query: string, headers: Record<string, string> = {}, operationName?: string) => {
  let req = request.post('/graphql').set('Host', HOST);
  for (const [name, value] of Object.entries(headers)) {
    req = req.set(name, value);
  }
  return req.send({ query, operationName });
};

const gatedCalls = async (): Promise<string[]> => {
  const { rows } = await pg.query<{ name: string }>(
    'SELECT name FROM "simple-pets-auth-private".gated_calls ORDER BY id'
  );
  return rows.map((row) => row.name);
};

const clearGatedCalls = async (): Promise<void> => {
  await pg.query('DELETE FROM "simple-pets-auth-private".gated_calls');
};

/**
 * grafserv gives a refusal status 200 only to a client that accepts
 * `application/json`, which is what the SDK sends. Any other `Accept`, or
 * none, gets 400. `post` sends none unless a test sets it, so 400 is the
 * default here. The code is in the body either way.
 */
const expectRefused = async (res: supertest.Response, code = 'CAPTCHA_REQUIRED', status = 400) => {
  expect(res.status).toBe(status);
  expect(codes(res)).toEqual([code]);
  expect(res.body.data ?? null).toBeNull();
  expect(await gatedCalls()).toEqual([]);
};

beforeEach(async () => {
  verifications = [];
  clientAddresses = [];
  verifierDown = false;
  // A token is solved on the page this host serves, so that is what the verifier reports.
  reportedHostname = HOST;
  await clearGatedCalls();
});

afterEach(() => clearGatedCalls());

afterAll(async () => {
  fetchSpy?.mockRestore();
  setEnvironment(saved);
  for (const teardown of teardowns) {
    await teardown();
  }
});

describe('captcha gate on a server with a verification secret', () => {
  beforeAll(() => startServer(VERIFYING_SERVER));

  it('serves this host with the tenant auth settings that turn captcha on', async () => {
    const res = await post(SIGN_IN);

    // `SameSite=Strict` is the fixture row's value; the built-in default is Lax.
    const cookies = ([] as string[]).concat((res.headers['set-cookie'] as unknown as string[] | string) ?? []);
    expect(cookies.find((c) => c.startsWith('constructive_session='))).toMatch(/SameSite=Strict/);
  });

  describe.each(GATED)('%s', (_field, selection, recorded) => {
    it('is refused without a token', async () => {
      const res = await post(`mutation { ${selection} }`);

      await expectRefused(res);
      expect(verifications).toEqual([]);
    });

    it('runs with a token the verifier accepts', async () => {
      const token = `good-${recorded}`;
      const res = await post(`mutation { ${selection} }`, { [TOKEN]: token });

      expect(res.body.errors).toBeUndefined();
      expect(await gatedCalls()).toEqual([recorded]);
      expect(verifications).toEqual([{ secret: SECRET, response: token }]);
    });
  });

  describe.each(NOT_GATED)('%s is not gated', (_field, selection, recorded) => {
    it('runs without a token', async () => {
      const res = await post(`mutation { ${selection} }`);

      expect(res.body.errors).toBeUndefined();
      expect(await gatedCalls()).toEqual([recorded]);
      expect(verifications).toEqual([]);
    });
  });

  describe('the HTTP status of a refusal', () => {
    it('is 400 when the client sends no Accept header', async () => {
      await expectRefused(await post(SIGN_UP), 'CAPTCHA_REQUIRED', 400);
    });

    it('is 200 when the client accepts application/json', async () => {
      await expectRefused(await post(SIGN_UP, { Accept: 'application/json' }), 'CAPTCHA_REQUIRED', 200);
    });

    it('is also 200 for a refused token, so the client learns that the token failed', async () => {
      await expectRefused(await post(SIGN_UP, { Accept: 'application/json', [TOKEN]: 'bad-token' }), 'CAPTCHA_FAILED', 200);
    });
  });

  describe('the host a token was solved on, and the address it came from', () => {
    it('accepts a token the verifier reports as solved on the host the request was sent to', async () => {
      const res = await post(SIGN_UP, { [TOKEN]: 'good-own-host' });

      expect(res.body.errors).toBeUndefined();
      expect(await gatedCalls()).toEqual(['sign_up']);
    });

    it('refuses a token the verifier reports as solved on another host', async () => {
      reportedHostname = 'evil.example';

      await expectRefused(await post(SIGN_UP, { [TOKEN]: 'good-other-host' }), 'CAPTCHA_FAILED');
      expect(verifications).toEqual([{ secret: SECRET, response: 'good-other-host' }]);
    });

    it('refuses a token the verifier reports as solved on a subdomain of this host', async () => {
      reportedHostname = `auth.${HOST}`;

      await expectRefused(await post(SIGN_UP, { [TOKEN]: 'good-subdomain-host' }), 'CAPTCHA_FAILED');
    });

    it('sends the address the request came from to the verifier as remoteip', async () => {
      await post(SIGN_UP, { [TOKEN]: 'good-address' });

      expect(clientAddresses).toEqual([expect.stringMatching(/^(::ffff:)?127\.0\.0\.1$|^::1$/)]);
    });
  });

  describe('signUp without a token is refused', () => {
    it('when the operation is named after the field', async () => {
      await expectRefused(await post(`mutation signUp { ${SIGN_UP_FIELD} }`, {}, 'signUp'));
    });

    it('when the operation has another name', async () => {
      await expectRefused(await post(`mutation Harmless { ${SIGN_UP_FIELD} }`, {}, 'Harmless'));
    });

    it('when no operationName is sent', async () => {
      await expectRefused(await post(SIGN_UP));
    });

    it('when the field is aliased', async () => {
      await expectRefused(await post(`mutation { signIn: ${SIGN_UP_FIELD} }`));
    });

    it('when the field sits in a fragment', async () => {
      await expectRefused(
        await post(`mutation { ...F } fragment F on Mutation { ... on Mutation { ${SIGN_UP_FIELD} } }`)
      );
    });

    it('when it is the selected operation of several', async () => {
      await expectRefused(await post(`${SIGN_IN}\n${SIGN_UP}`, {}, 'SignUp'));
    });

    it('when it follows an ungated mutation in the same operation', async () => {
      const res = await post(
        `mutation { signIn(input: { email: "user@example.com", password: "password" }) { result { accessToken } } ${SIGN_UP_FIELD} }`
      );

      await expectRefused(res);
    });

    it('when the document is sent as application/graphql', async () => {
      const res = await request
        .post('/graphql')
        .set('Host', HOST)
        .set('Content-Type', 'application/graphql')
        .send(SIGN_UP);

      await expectRefused(res);
    });

    it('when the request is a batch array', async () => {
      const res = await request
        .post('/graphql')
        .set('Host', HOST)
        .send([{ query: SIGN_UP }, { query: SIGN_UP }]);

      expect(res.body.data).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toContain('session-token');
      expect(await gatedCalls()).toEqual([]);
    });

    it('when the request is a GET, which grafserv refuses before the gate runs', async () => {
      const res = await request.get('/graphql').set('Host', HOST).query({ query: SIGN_UP });

      expect(res.status).toBe(405);
      expect(res.body.errors.map((e: { message: string }) => e.message)).toEqual(['Method not supported, please use POST']);
      expect(res.body.data ?? null).toBeNull();
      expect(await gatedCalls()).toEqual([]);
    });
  });

  it('refuses a token the verifier rejects', async () => {
    const res = await post(SIGN_UP, { [TOKEN]: 'bad-token' });

    await expectRefused(res, 'CAPTCHA_FAILED');
    expect(verifications).toEqual([{ secret: SECRET, response: 'bad-token' }]);
  });

  it('refuses when the verifier cannot be reached', async () => {
    verifierDown = true;

    await expectRefused(await post(SIGN_UP, { [TOKEN]: 'good-unreachable' }), 'CAPTCHA_FAILED');
  });

  it('refuses one token spent on two gated fields, with the failure code and not a request for a token', async () => {
    const res = await post(`mutation { a: ${SIGN_UP_FIELD} b: ${SIGN_UP_FIELD} }`, { [TOKEN]: 'good-twice' });

    await expectRefused(res, 'CAPTCHA_FAILED');
    expect(verifications).toEqual([]);
  });

  it('refuses two gated fields sent without a token the same way', async () => {
    const res = await post(`mutation { a: ${SIGN_UP_FIELD} b: ${SIGN_UP_FIELD} }`);

    await expectRefused(res, 'CAPTCHA_FAILED');
    expect(verifications).toEqual([]);
  });

  it('accepts one token for a sign-up the document selects twice, which runs once', async () => {
    const res = await post(`mutation { ${SIGN_UP_FIELD} ...F } fragment F on Mutation { ${SIGN_UP_FIELD} }`, {
      [TOKEN]: 'good-twice-selected'
    });

    expect(res.body.errors).toBeUndefined();
    expect(await gatedCalls()).toEqual(['sign_up']);
    expect(verifications).toEqual([{ secret: SECRET, response: 'good-twice-selected' }]);
  });

  it('refuses a token the verifier has already accepted', async () => {
    const first = await post(SIGN_UP, { [TOKEN]: 'good-replayed' });
    expect(first.body.errors).toBeUndefined();

    const second = await post(SIGN_UP, { [TOKEN]: 'good-replayed' });
    expect(codes(second)).toEqual(['CAPTCHA_FAILED']);
    expect(await gatedCalls()).toEqual(['sign_up']);
  });

  describe('requests that are not gated need no token', () => {
    it('a mutation that is not gated', async () => {
      const res = await post(SIGN_IN);

      expect(res.body.data.signIn.result.accessToken).toBe('session-token');
      expect(verifications).toEqual([]);
    });

    it('a query whose operation is named signUp', async () => {
      const res = await post('query signUp { __typename }', {}, 'signUp');

      expect(res.body).toEqual({ data: { __typename: 'Query' } });
    });

    it('an ungated mutation aliased to a gated name', async () => {
      const res = await post(
        'mutation { signUp: signIn(input: { email: "user@example.com", password: "password" }) { result { accessToken } } }'
      );

      expect(res.body.data.signUp.result.accessToken).toBe('session-token');
    });

    it('the selected operation, when a gated one sits unselected beside it', async () => {
      const res = await post(`${SIGN_IN}\n${SIGN_UP}`, {}, 'SignIn');

      expect(res.body.data.signIn.result.accessToken).toBe('session-token');
      expect(await gatedCalls()).toEqual([]);
    });
  });
});

describe('captcha gate on a server with no verification secret', () => {
  beforeAll(() => startServer({ CAPTCHA_SITE_KEY: SITE_KEY }));

  it('refuses a token the verifier would accept, without calling the verifier', async () => {
    await expectRefused(await post(SIGN_UP, { [TOKEN]: 'good-no-secret' }), 'CAPTCHA_FAILED');
    expect(verifications).toEqual([]);
  });
});

describe("captcha gate on a server whose site key is not the realm's", () => {
  beforeAll(() => startServer({ CAPTCHA_SECRET_KEY: SECRET, CAPTCHA_SITE_KEY: 'another-site-key' }));

  it('refuses a token the verifier would accept, without calling the verifier', async () => {
    await expectRefused(await post(SIGN_UP, { [TOKEN]: 'good-foreign-site-key' }), 'CAPTCHA_FAILED');
    expect(verifications).toEqual([]);
  });

  it('refuses a request without a token too, instead of asking for one', async () => {
    await expectRefused(await post(SIGN_UP), 'CAPTCHA_FAILED');
    expect(verifications).toEqual([]);
  });

  it('lets a call that is not gated run without a token', async () => {
    const res = await post(SIGN_IN);

    expect(res.body.data.signIn.result.accessToken).toBe('session-token');
    expect(verifications).toEqual([]);
  });
});

describe('captcha gate on a server that expects launchql.dev', () => {
  beforeAll(() => startServer({ ...VERIFYING_SERVER, CAPTCHA_EXPECTED_HOSTNAMES: 'launchql.dev' }));

  it('refuses a token the verifier reports from another hostname', async () => {
    reportedHostname = 'example.com';

    const res = await post(SIGN_UP, { [TOKEN]: 'good-other-host' });

    await expectRefused(res, 'CAPTCHA_FAILED');
    expect(verifications).toEqual([{ secret: SECRET, response: 'good-other-host' }]);
  });

  it('runs for a token the verifier reports from a subdomain of it', async () => {
    reportedHostname = 'auth.launchql.dev';
    const res = await post(SIGN_UP, { [TOKEN]: 'good-subdomain' });

    expect(res.body.errors).toBeUndefined();
    expect(await gatedCalls()).toEqual(['sign_up']);
  });
});

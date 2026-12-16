/**
 * The server-verified step-up proof through the real server. The Turnstile
 * siteverify service is replaced at `fetch`, the server's only way to it.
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
const ORIGIN = 'https://example.com';
const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SECRET = 'test-secret';
const SITE_KEY = 'site-key';
const SESSION = { Authorization: 'Bearer session-token', Origin: ORIGIN };
const USER_ID = 'bbbbbbbb-0000-4000-8000-000000000002';
const SESSION_ID = 'cccccccc-0000-4000-8000-000000000002';

const VERIFY = `
  mutation VerifyStepUpProof($method: String!, $token: String!) {
    verifyStepUpProof(input: { method: $method, token: $token }) { verified }
  }
`;

const codes = (res: supertest.Response): string[] =>
  (res.body?.errors ?? []).map((e: { extensions?: { code?: string } }) => e.extensions?.code);

type CaptchaEnvironment = {
  CAPTCHA_SECRET_KEY?: string;
  CAPTCHA_SITE_KEY?: string;
  CAPTCHA_EXPECTED_HOSTNAMES?: string;
  CAPTCHA_ALLOW_TESTING_KEY?: string;
};

const VERIFYING_SERVER: CaptchaEnvironment = {
  CAPTCHA_SECRET_KEY: SECRET,
  CAPTCHA_SITE_KEY: SITE_KEY
};

let request: supertest.Agent;
let pg: PgTestClient;
let fetchSpy: jest.SpyInstance;
let verifications: Array<{ secret: string | null; response: string | null }>;
let spent: Set<string>;
let testingKey: boolean;
const saved: CaptchaEnvironment = {
  CAPTCHA_SECRET_KEY: process.env.CAPTCHA_SECRET_KEY,
  CAPTCHA_SITE_KEY: process.env.CAPTCHA_SITE_KEY,
  CAPTCHA_EXPECTED_HOSTNAMES: process.env.CAPTCHA_EXPECTED_HOSTNAMES,
  CAPTCHA_ALLOW_TESTING_KEY: process.env.CAPTCHA_ALLOW_TESTING_KEY
};
const teardowns: Array<() => Promise<void>> = [];

const CAPTCHA_VARIABLES: Array<keyof CaptchaEnvironment> = [
  'CAPTCHA_SECRET_KEY',
  'CAPTCHA_SITE_KEY',
  'CAPTCHA_EXPECTED_HOSTNAMES',
  'CAPTCHA_ALLOW_TESTING_KEY'
];

const setEnvironment = (values: CaptchaEnvironment): void => {
  for (const name of CAPTCHA_VARIABLES) {
    const value = values[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
};

const stubVerifier = (): jest.SpyInstance =>
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url !== VERIFY_URL) throw new Error(`unexpected outbound request to ${url}`);
    const params = new URLSearchParams(String(init?.body));
    const token = params.get('response');
    verifications.push({ secret: params.get('secret'), response: token });
    const success = params.get('secret') === SECRET && Boolean(token?.startsWith('good')) && !spent.has(token ?? '');
    if (success) spent.add(token ?? '');
    return new Response(
      JSON.stringify(
        success
          ? {
            success: true,
            hostname: HOST,
            ...(testingKey ? { metadata: { result_with_testing_key: true } } : {})
          }
          : { success: false, 'error-codes': ['invalid-input-response'] }
      ),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  });

const startServer = async (env: CaptchaEnvironment): Promise<void> => {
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

const post = (
  query: string,
  variables: Record<string, unknown> = {},
  headers: Record<string, string> = SESSION
) => {
  let req = request.post('/graphql').set('Host', HOST);
  for (const [name, value] of Object.entries(headers)) req = req.set(name, value);
  return req.send({ query, variables });
};

const verify = (method: string, token: string, headers: Record<string, string> = SESSION) =>
  post(VERIFY, { method, token }, headers);

const stampedProofs = async (): Promise<
  Array<{ method: string; user_id: string | null; session_id: string | null; origin: string | null }>
> => {
  const { rows } = await pg.query(
    'SELECT method, user_id::text AS user_id, session_id::text AS session_id, origin FROM "simple-pets-auth-private".stamped_proofs ORDER BY id'
  );
  return rows;
};

const clearStampedProofs = async (): Promise<void> => {
  await pg.query('DELETE FROM "simple-pets-auth-private".stamped_proofs');
};

beforeEach(async () => {
  verifications = [];
  spent = new Set();
  testingKey = false;
  await clearStampedProofs();
});

afterAll(async () => {
  fetchSpy?.mockRestore();
  setEnvironment(saved);
  for (const teardown of teardowns) {
    await teardown();
  }
});

describe('the step-up proof mutation with a verification secret', () => {
  beforeAll(() => startServer(VERIFYING_SERVER));

  it('exposes verifyStepUpProof and not the private stamp procedure as a GraphQL field', async () => {
    const res = await post('{ __type(name: "Mutation") { fields { name } } }', {}, {});
    expect(res.body.errors).toBeUndefined();
    const names = res.body.data.__type.fields.map((field: { name: string }) => field.name);
    expect(names).toContain('verifyStepUpProof');
    expect(names).not.toContain('stampSessionProof');
    expect(names).not.toContain('stamp_session_proof');

    const direct = await post('mutation { stampSessionProof }', {}, SESSION);
    expect(direct.body.errors?.length).toBeGreaterThan(0);
    expect(direct.body.data ?? null).toBeNull();
  });

  it('stamps turnstile on the signed-in caller session with its claims', async () => {
    const res = await verify('turnstile', 'good-token');

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.verifyStepUpProof).toEqual({ verified: true });
    expect(verifications).toEqual([{ secret: SECRET, response: 'good-token' }]);
    expect(await stampedProofs()).toEqual([
      { method: 'turnstile', user_id: USER_ID, session_id: SESSION_ID, origin: ORIGIN }
    ]);
  });

  it('stamps nothing for an invalid token', async () => {
    const res = await verify('turnstile', 'bad-token');

    expect(codes(res)).toEqual(['CAPTCHA_FAILED']);
    expect(res.body.data?.verifyStepUpProof ?? null).toBeNull();
    expect(verifications).toEqual([{ secret: SECRET, response: 'bad-token' }]);
    expect(await stampedProofs()).toEqual([]);
  });

  it('refuses a reused token and stamps only the first time', async () => {
    expect((await verify('turnstile', 'good-once')).body.errors).toBeUndefined();
    const replay = await verify('turnstile', 'good-once');

    expect(codes(replay)).toEqual(['CAPTCHA_FAILED']);
    expect(verifications).toHaveLength(2);
    expect(await stampedProofs()).toEqual([
      { method: 'turnstile', user_id: USER_ID, session_id: SESSION_ID, origin: ORIGIN }
    ]);
  });

  it('refuses an unknown method before calling the verifier and stamps nothing', async () => {
    const res = await verify('totp', 'good-token');

    expect(codes(res)).toEqual(['CAPTCHA_FAILED']);
    expect(verifications).toEqual([]);
    expect(await stampedProofs()).toEqual([]);
  });

  it('refuses a signed-out caller before calling the verifier and stamps nothing', async () => {
    const res = await verify('turnstile', 'good-token', {});

    expect(codes(res)).toEqual(['UNAUTHENTICATED']);
    expect(verifications).toEqual([]);
    expect(await stampedProofs()).toEqual([]);
  });

  it('refuses a token Cloudflare reports with a testing key by default and stamps nothing', async () => {
    testingKey = true;
    const res = await verify('turnstile', 'good-testing');

    expect(codes(res)).toEqual(['CAPTCHA_FAILED']);
    expect(verifications).toHaveLength(1);
    expect(await stampedProofs()).toEqual([]);
  });
});

describe('the step-up proof mutation without a captcha secret', () => {
  beforeAll(() => startServer({ CAPTCHA_SITE_KEY: SITE_KEY }));

  it('refuses before calling the verifier and stamps nothing', async () => {
    const res = await verify('turnstile', 'good-token');

    expect(codes(res)).toEqual(['CAPTCHA_FAILED']);
    expect(verifications).toEqual([]);
    expect(await stampedProofs()).toEqual([]);
  });
});

describe('the step-up proof mutation with testing keys allowed', () => {
  beforeAll(() =>
    startServer({
      CAPTCHA_SECRET_KEY: SECRET,
      CAPTCHA_SITE_KEY: SITE_KEY,
      CAPTCHA_ALLOW_TESTING_KEY: 'true'
    })
  );

  it('stamps a token Cloudflare reports with a testing key when the option allows it', async () => {
    testingKey = true;
    const res = await verify('turnstile', 'good-testing');

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.verifyStepUpProof).toEqual({ verified: true });
    expect(verifications).toHaveLength(1);
    expect(await stampedProofs()).toEqual([
      { method: 'turnstile', user_id: USER_ID, session_id: SESSION_ID, origin: ORIGIN }
    ]);
  });
});

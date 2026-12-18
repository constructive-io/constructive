/**
 * The server-verified step-up proof through the real server. The Turnstile
 * siteverify service is replaced at `fetch`, the server's only way to it.
 *
 * The fixture loads the generated `stamp_session_proof` body and its two
 * grants to `platform_service`; the server connects through a disposable
 * NOBYPASSRLS login that inherits that role and the request roles. The request
 * roles hold no EXECUTE, and the procedure's API key and principal refusals
 * run for real.
 */

import { getEnvOptions } from '@constructive-io/graphql-env';
import { Server } from '@constructive-io/graphql-server';
import { generateCreateUserSQL } from '@pgpmjs/core';
import { randomBytes } from 'crypto';
import path from 'path';
import { pgCache } from 'pg-cache';
import type { PgTestClient } from 'pgsql-test';
import { getConnections as getPgConnections } from 'pgsql-test';
import type supertest from 'supertest';
import supertestAgent from 'supertest';

import { createTestServer, seed } from '../src';

jest.setTimeout(120000);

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
const PLATFORM_LOGIN = 'platform_service';
const USER_ID = 'bbbbbbbb-0000-4000-8000-000000000002';
const OTHER_SESSION_ID = 'cccccccc-0000-4000-8000-000000000009';
const API_KEY_SESSION_ID = 'dddddddd-0000-4000-8000-000000000003';
const PRINCIPAL_SESSION_ID = 'eeeeeeee-0000-4000-8000-000000000004';
const SQL_SESSION_ID = 'cccccccc-0000-4000-8000-000000000008';

const sessionHeaders = (token: string, origin: string | null = ORIGIN) => ({
  Authorization: `Bearer ${token}`,
  ...(origin ? { Origin: origin } : {})
});

const SESSION = sessionHeaders('session-token');
const API_KEY_SESSION = sessionHeaders('api-key-token', null);
const PRINCIPAL_SESSION = sessionHeaders('principal-token');

const VERIFY = `
  mutation VerifyStepUpProof($method: String!, $token: String!) {
    verifyStepUpProof(input: { method: $method, token: $token }) { verified }
  }
`;

const ALIASED_VERIFY = `
  mutation {
    first: verifyStepUpProof(input: { method: "turnstile", token: "good-alias-1" }) { verified }
    second: verifyStepUpProof(input: { method: "turnstile", token: "good-alias-2" }) { verified }
  }
`;

const codes = (res: supertest.Response): string[] =>
  (res.body?.errors ?? []).map((e: { extensions?: { code?: string } }) => e.extensions?.code);

const contexts = (res: supertest.Response): Array<Record<string, unknown>> =>
  (res.body?.errors ?? []).map((e: { extensions?: { context?: Record<string, unknown> } }) => e.extensions?.context ?? {});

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
let db: PgTestClient;
let serviceLogin = '';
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
interface SuiteTeardown {
  stop: () => Promise<void>;
  cleanup: () => Promise<void>;
  teardown: () => Promise<void>;
}
const teardowns: SuiteTeardown[] = [];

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

const grantServiceLogin = async (client: PgTestClient, login: string): Promise<void> => {
  await client.query(`GRANT ${PLATFORM_LOGIN} TO "${login}"`);
  await client.query(`GRANT CONNECT ON DATABASE "${client.config.database}" TO "${login}"`);
  await client.query(`
    DO $grant$
    DECLARE s text;
    BEGIN
      FOR s IN
        SELECT nspname FROM pg_namespace
        WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema'
          AND nspname NOT IN ('constructive_auth_private', 'simple-pets-auth-private')
      LOOP
        EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', s, '${login}');
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO %I', s, '${login}');
        EXECUTE format('GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA %I TO %I', s, '${login}');
      END LOOP;
    END
    $grant$;
  `);
};

const startServer = async (env: CaptchaEnvironment): Promise<void> => {
  await Server.closeCaches();
  fetchSpy?.mockRestore();
  setEnvironment(env);
  const suite = await getPgConnections({}, [
    seed.pgpm(pgpmWorkspace),
    seed.sqlfile([
      path.join(sharedSeedRoot, 'app-schemas', 'simple-pets', 'schema.sql'),
      path.join(sharedSeedRoot, 'scoped', 'test-data.sql'),
      path.join(localSeeds, 'auth-cookie', 'schema.sql'),
      path.join(localSeeds, 'captcha', 'schema.sql')
    ])
  ]);
  ({ pg, db } = suite);
  const suitePg = pg;
  const login = `step_up_service_${randomBytes(8).toString('hex')}`;
  const password = randomBytes(24).toString('base64url');
  serviceLogin = login;
  // A disposable login avoids touching the cluster-wide platform_service role;
  // it inherits that role's grants and the request roles for ordinary schemas.
  await suitePg.query(generateCreateUserSQL(
    login,
    password,
    { anonymous: 'anonymous', authenticated: 'authenticated' },
    { bypassRls: false }
  ));
  let stopServer: (() => Promise<void>) | undefined;
  teardowns.push({
    stop: async () => {
      await stopServer?.();
    },
    cleanup: async () => {
      await suitePg.query(`DROP OWNED BY "${login}"; DROP ROLE "${login}"`);
    },
    teardown: () => suite.teardown()
  });
  await grantServiceLogin(suitePg, login);
  pgCache.delete(suitePg.config.database);
  await pgCache.waitForDisposals();
  const server = await createTestServer(
    getEnvOptions({
      pg: { ...suitePg.config, user: login, password },
      api: {
        isPublic: true,
        metaSchemas,
        exposedSchemas: schemas,
        anonRole: 'anonymous',
        roleName: 'anonymous'
      }
    })
  );
  stopServer = () => server.stop();
  request = supertestAgent.agent(server.httpServer);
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

const sessionRow = async (sessionId: string): Promise<{
  proofs: Record<string, string>;
  expires_at: string;
}> => {
  const { rows } = await pg.query(
    `SELECT proofs, expires_at::text AS expires_at
       FROM constructive_auth_private.sessions WHERE id = $1`,
    [sessionId]
  );
  return rows[0];
};

const proofSessionId = async (token: string): Promise<string> => {
  const { rows } = await pg.query(
    `SELECT session_id::text AS session_id
       FROM constructive_auth_private.session_credentials WHERE token = $1`,
    [token]
  );
  return rows[0].session_id;
};

const auditRows = async (sessionId: string): Promise<Array<{
  login: string;
  user_id: string | null;
  principal_id: string | null;
  origin: string | null;
}>> => {
  const { rows } = await pg.query(
    `SELECT login::text AS login, user_id, principal_id, origin
       FROM constructive_auth_private.proof_audit
      WHERE session_id = $1
      ORDER BY id`,
    [sessionId]
  );
  return rows;
};

const auditCount = async (): Promise<number> => {
  const { rows } = await pg.query('SELECT count(*)::int AS count FROM constructive_auth_private.proof_audit');
  return rows[0].count;
};

beforeEach(async () => {
  await pg.beforeEach();
  await db.beforeEach();
  verifications = [];
  spent = new Set();
  testingKey = false;
});

afterEach(async () => {
  await db.afterEach();
  await pg.afterEach();
});

afterAll(async () => {
  fetchSpy?.mockRestore();
  setEnvironment(saved);
  const failures: unknown[] = [];
  const settle = async (run: () => Promise<void>) => {
    try {
      await run();
    } catch (error) {
      failures.push(error);
    }
  };
  // Stop servers and clean each disposable login while all suite clients are
  // still open; the first suite teardown closes the shared connector.
  for (const entry of teardowns) await settle(() => entry.stop());
  for (const entry of teardowns) await settle(() => entry.cleanup());
  for (const entry of teardowns) await settle(() => entry.teardown());
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, 'step-up suite teardown failed');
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

  it('exposes the realm Turnstile site key for the step-up widget', async () => {
    const res = await post('{ stepUpCaptchaSiteKey }', {}, {});

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data).toEqual({ stepUpCaptchaSiteKey: SITE_KEY });
  });

  it('stamps turnstile on the signed-in caller session as the service login without touching another session or expiry', async () => {
    const sessionId = await proofSessionId('session-token');
    const before = await sessionRow(sessionId);
    const otherBefore = await sessionRow(OTHER_SESSION_ID);

    const res = await verify('turnstile', 'good-token');

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.verifyStepUpProof).toEqual({ verified: true });
    expect(verifications).toEqual([{ secret: SECRET, response: 'good-token' }]);

    const after = await sessionRow(sessionId);
    expect(Object.keys(after.proofs)).toEqual(['turnstile']);
    expect(Number.isNaN(Date.parse(after.proofs.turnstile))).toBe(false);
    expect(after.expires_at).toBe(before.expires_at);
    expect(await sessionRow(OTHER_SESSION_ID)).toEqual(otherBefore);
    expect(await auditRows(sessionId)).toEqual(expect.arrayContaining([
      expect.objectContaining({
        login: serviceLogin,
        user_id: USER_ID,
        principal_id: USER_ID,
        origin: ORIGIN
      })
    ]));
  });

  it('stamps nothing for an invalid token', async () => {
    const sessionId = await proofSessionId('invalid-token-session');
    const res = await verify('turnstile', 'bad-token', sessionHeaders('invalid-token-session'));

    expect(codes(res)).toEqual(['CAPTCHA_FAILED']);
    expect(res.body.data?.verifyStepUpProof ?? null).toBeNull();
    expect(verifications).toEqual([{ secret: SECRET, response: 'bad-token' }]);
    expect((await sessionRow(sessionId)).proofs).toEqual({});
    expect(await auditRows(sessionId)).toEqual([]);
  });

  it('refuses a reused token and stamps only once', async () => {
    const headers = sessionHeaders('replay-token-session');
    const sessionId = await proofSessionId('replay-token-session');
    expect((await verify('turnstile', 'good-once', headers)).body.errors).toBeUndefined();
    const replay = await verify('turnstile', 'good-once', headers);

    expect(codes(replay)).toEqual(['CAPTCHA_FAILED']);
    expect(verifications).toHaveLength(2);
    expect(Object.keys((await sessionRow(sessionId)).proofs)).toEqual(['turnstile']);
    expect(await auditRows(sessionId)).toHaveLength(1);
  });

  it('refuses an unknown method before calling the verifier and stamps nothing', async () => {
    const headers = sessionHeaders('unknown-method-session');
    const sessionId = await proofSessionId('unknown-method-session');
    const res = await verify('totp', 'good-token', headers);

    expect(codes(res)).toEqual(['CAPTCHA_FAILED']);
    expect(verifications).toEqual([]);
    expect((await sessionRow(sessionId)).proofs).toEqual({});
    expect(await auditRows(sessionId)).toEqual([]);
  });

  it('refuses a signed-out caller before calling the verifier and stamps nothing', async () => {
    const before = await auditCount();
    const res = await verify('turnstile', 'good-token', {});

    expect(codes(res)).toEqual(['UNAUTHENTICATED']);
    expect(verifications).toEqual([]);
    expect(await auditCount()).toBe(before);
  });

  it('refuses a token Cloudflare reports with a testing key by default and stamps nothing', async () => {
    testingKey = true;
    const headers = sessionHeaders('testing-key-session');
    const sessionId = await proofSessionId('testing-key-session');
    const res = await verify('turnstile', 'good-testing', headers);

    expect(codes(res)).toEqual(['CAPTCHA_FAILED']);
    expect(verifications).toHaveLength(1);
    expect((await sessionRow(sessionId)).proofs).toEqual({});
    expect(await auditRows(sessionId)).toEqual([]);
  });

  it('refuses an API key session through the procedure and stamps nothing', async () => {
    const res = await verify('turnstile', 'good-token', API_KEY_SESSION);

    expect(codes(res)).toEqual(['FORBIDDEN']);
    expect(contexts(res)).toEqual([{ reason: 'api_key_session' }]);
    expect(verifications).toHaveLength(1);
    expect((await sessionRow(API_KEY_SESSION_ID)).proofs).toEqual({});
    expect(await auditRows(API_KEY_SESSION_ID)).toEqual([]);
  });

  it('refuses a principal caller through the procedure and stamps nothing', async () => {
    const res = await verify('turnstile', 'good-token', PRINCIPAL_SESSION);

    expect(codes(res)).toEqual(['FORBIDDEN']);
    expect(contexts(res)).toEqual([{ reason: 'principal_caller' }]);
    expect(verifications).toHaveLength(1);
    expect((await sessionRow(PRINCIPAL_SESSION_ID)).proofs).toEqual({});
    expect(await auditRows(PRINCIPAL_SESSION_ID)).toEqual([]);
  });

  it('bounds Siteverify to one call per request and stamps at most one aliased field', async () => {
    const headers = sessionHeaders('alias-session-token');
    const sessionId = await proofSessionId('alias-session-token');
    const res = await post(ALIASED_VERIFY, {}, headers);

    expect(verifications).toHaveLength(1);
    expect(codes(res)).toEqual(['CAPTCHA_FAILED']);
    expect(res.body.data.first).toEqual({ verified: true });
    expect(res.body.data.second).toBeNull();
    expect(Object.keys((await sessionRow(sessionId)).proofs)).toEqual(['turnstile']);
    expect(await auditRows(sessionId)).toHaveLength(1);
  });

  it('grants EXECUTE on stamp_session_proof to platform_service only and refuses request roles', async () => {
    const privilege = async (role: string) => (await pg.query(
      `SELECT has_function_privilege($1, 'constructive_auth_private.stamp_session_proof(text)', 'EXECUTE') AS allowed`,
      [role]
    )).rows[0].allowed;

    expect(await privilege(PLATFORM_LOGIN)).toBe(true);
    expect(await privilege('anonymous')).toBe(false);
    expect(await privilege('authenticated')).toBe(false);
    expect(await privilege('authenticated_client')).toBe(false);
    expect(await privilege('administrator')).toBe(false);

    for (const role of ['anonymous', 'authenticated', 'authenticated_client', 'administrator']) {
      await pg.query(`SET LOCAL ROLE "${role}"`);
      await pg.expectError(
        () => pg.query(`SELECT constructive_auth_private.stamp_session_proof('turnstile')`),
        /permission denied/
      );
      await pg.query('RESET ROLE');
    }
    expect((await sessionRow(SQL_SESSION_ID)).proofs).toEqual({});
  });

  it('refuses a service login caller whose principal claim is absent', async () => {
    await pg.query(`SET LOCAL ROLE "${serviceLogin}"`);
    await pg.query(
      `SELECT set_config('jwt.claims.user_id', $1, true),
              set_config('jwt.claims.session_id', $2, true),
              set_config('jwt.claims.origin', $3, true),
              set_config('jwt.claims.principal_id', '', true)`,
      [USER_ID, SQL_SESSION_ID, ORIGIN]
    );
    const error = await pg.expectError(
      () => pg.query(`SELECT constructive_auth_private.stamp_session_proof('turnstile')`),
      /FORBIDDEN/
    );
    await pg.query('RESET ROLE');

    expect(String((error as { detail?: string }).detail)).toContain('principal_caller');
    expect((await sessionRow(SQL_SESSION_ID)).proofs).toEqual({});
    expect(await auditRows(SQL_SESSION_ID)).toEqual([]);
  });
});

describe('the step-up proof mutation without a captcha secret', () => {
  beforeAll(() => startServer({ CAPTCHA_SITE_KEY: SITE_KEY }));

  it('withholds the site key when the server cannot verify it', async () => {
    const res = await post('{ stepUpCaptchaSiteKey }', {}, {});

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data).toEqual({ stepUpCaptchaSiteKey: null });
  });

  it('refuses before calling the verifier and stamps nothing', async () => {
    const sessionId = await proofSessionId('session-token');
    const res = await verify('turnstile', 'good-token');

    expect(codes(res)).toEqual(['CAPTCHA_FAILED']);
    expect(verifications).toEqual([]);
    expect((await sessionRow(sessionId)).proofs).toEqual({});
    expect(await auditRows(sessionId)).toEqual([]);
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
    const sessionId = await proofSessionId('session-token');
    const res = await verify('turnstile', 'good-testing');

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.verifyStepUpProof).toEqual({ verified: true });
    expect(verifications).toHaveLength(1);
    expect(Object.keys((await sessionRow(sessionId)).proofs)).toEqual(['turnstile']);
    expect(await auditRows(sessionId)).toEqual(expect.arrayContaining([
      expect.objectContaining({ login: serviceLogin })
    ]));
  });
});

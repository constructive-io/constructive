/**
 * The server-verified step-up proof through the real server. The Turnstile
 * siteverify service is replaced at `fetch`, the server's only way to it.
 *
 * The server connects as the real NOBYPASSRLS `platform_service` login and the
 * fixture loads the generated `stamp_session_proof` body and its two grants.
 * The request roles hold no EXECUTE, and the procedure's API key and principal
 * refusals run for real.
 */

import { getEnvOptions } from '@constructive-io/graphql-env';
import { Server } from '@constructive-io/graphql-server';
import path from 'path';
import { Client } from 'pg';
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
const PLATFORM_PASSWORD = 'platform-login-test-password';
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

interface PlatformRoleSnapshot {
  exists: boolean;
  attributes?: {
    rolsuper: boolean;
    rolinherit: boolean;
    rolcreaterole: boolean;
    rolcreatedb: boolean;
    rolcanlogin: boolean;
    rolreplication: boolean;
    rolbypassrls: boolean;
  };
  password?: string | null;
  membershipAnonymous?: boolean;
  membershipAuthenticated?: boolean;
}

let platformRoleSnapshot: PlatformRoleSnapshot | null = null;

const adminPgConfig = () => {
  const { pg: config } = getEnvOptions({ pg: { database: 'postgres' } });
  return {
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: 'postgres'
  };
};

/**
 * The role is cluster-wide; remember its pre-test state before the fixture
 * creates it (NOLOGIN) or grantPlatformLogin alters it, so afterAll restores
 * exactly what it found instead of leaving a login behind.
 */
const capturePlatformRole = async (): Promise<void> => {
  if (platformRoleSnapshot) return;
  const client = new Client(adminPgConfig());
  await client.connect();
  try {
    const { rows } = await client.query(
      `SELECT r.rolsuper, r.rolinherit, r.rolcreaterole, r.rolcreatedb,
              r.rolcanlogin, r.rolreplication, r.rolbypassrls, a.rolpassword
         FROM pg_catalog.pg_roles r
         JOIN pg_catalog.pg_authid a ON a.oid = r.oid
        WHERE r.rolname = $1`,
      [PLATFORM_LOGIN]
    );
    if (rows.length === 0) {
      platformRoleSnapshot = { exists: false };
      return;
    }
    const row = rows[0];
    const { rows: memberships } = await client.query(
      `SELECT r.rolname
         FROM pg_catalog.pg_auth_members m
         JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
         JOIN pg_catalog.pg_roles member ON member.oid = m.member
        WHERE member.rolname = $1`,
      [PLATFORM_LOGIN]
    );
    const names = new Set(memberships.map((membership: { rolname: string }) => membership.rolname));
    platformRoleSnapshot = {
      exists: true,
      attributes: {
        rolsuper: row.rolsuper,
        rolinherit: row.rolinherit,
        rolcreaterole: row.rolcreaterole,
        rolcreatedb: row.rolcreatedb,
        rolcanlogin: row.rolcanlogin,
        rolreplication: row.rolreplication,
        rolbypassrls: row.rolbypassrls
      },
      password: row.rolpassword ?? null,
      membershipAnonymous: names.has('anonymous'),
      membershipAuthenticated: names.has('authenticated')
    };
  } finally {
    await client.end();
  }
};

const restorePlatformRole = async (): Promise<void> => {
  const snapshot = platformRoleSnapshot;
  if (!snapshot) return;
  const client = new Client(adminPgConfig());
  await client.connect();
  try {
    if (!snapshot.exists) {
      const { rows: memberships } = await client.query(
        `SELECT r.rolname
           FROM pg_catalog.pg_auth_members m
           JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
           JOIN pg_catalog.pg_roles member ON member.oid = m.member
          WHERE member.rolname = $1`,
        [PLATFORM_LOGIN]
      );
      for (const { rolname } of memberships as Array<{ rolname: string }>) {
        const quoted = `"${rolname.replace(/"/g, '""')}"`;
        await client.query(`REVOKE ${quoted} FROM ${PLATFORM_LOGIN}`);
      }
      try {
        await client.query(`DROP ROLE IF EXISTS ${PLATFORM_LOGIN}`);
      } catch (error) {
        // Another test database can still hold the fixture's grants on this
        // cluster-wide role while its own suite runs. Leave the role in the
        // fixture's original NOLOGIN state instead of failing cleanup or
        // leaving a usable login behind.
        if ((error as { code?: string }).code !== '2BP01') throw error;
        await client.query(
          `ALTER ROLE ${PLATFORM_LOGIN} NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD NULL`
        );
      }
      return;
    }
    const attributes = snapshot.attributes!;
    const flags = [
      attributes.rolsuper ? 'SUPERUSER' : 'NOSUPERUSER',
      attributes.rolinherit ? 'INHERIT' : 'NOINHERIT',
      attributes.rolcreaterole ? 'CREATEROLE' : 'NOCREATEROLE',
      attributes.rolcreatedb ? 'CREATEDB' : 'NOCREATEDB',
      attributes.rolcanlogin ? 'LOGIN' : 'NOLOGIN',
      attributes.rolreplication ? 'REPLICATION' : 'NOREPLICATION',
      attributes.rolbypassrls ? 'BYPASSRLS' : 'NOBYPASSRLS'
    ];
    const password = snapshot.password === null || snapshot.password === undefined
      ? 'PASSWORD NULL'
      : `PASSWORD '${String(snapshot.password).replace(/'/g, "''")}'`;
    await client.query(`ALTER ROLE ${PLATFORM_LOGIN} ${flags.join(' ')} ${password}`);
    for (const [role, had] of [
      ['anonymous', snapshot.membershipAnonymous === true],
      ['authenticated', snapshot.membershipAuthenticated === true]
    ] as const) {
      if (had) await client.query(`GRANT ${role} TO ${PLATFORM_LOGIN}`);
      else await client.query(`REVOKE ${role} FROM ${PLATFORM_LOGIN}`);
    }
  } finally {
    await client.end();
  }
};

/**
 * Create the platform login's database grants the way production does: the
 * login itself is NOBYPASSRLS, inherits the request roles, and gets ordinary
 * schema/table grants everywhere EXCEPT the auth schemas. The only auth-private
 * privilege it holds is the generator's explicit EXECUTE on the procedure.
 */
const cleanupPlatformLogin = async (database: string): Promise<void> => {
  const client = new Client({ ...adminPgConfig(), database });
  await client.connect();
  try {
    await client.query(`DROP OWNED BY ${PLATFORM_LOGIN}`);
    const quoted = `"${database.replace(/"/g, '""')}"`;
    await client.query(`REVOKE ALL ON DATABASE ${quoted} FROM ${PLATFORM_LOGIN}`);
  } finally {
    await client.end();
  }
};

const grantPlatformLogin = async (client: PgTestClient): Promise<void> => {
  await client.query(
    `ALTER ROLE ${PLATFORM_LOGIN} LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '${PLATFORM_PASSWORD}'`
  );
  await client.query(`GRANT anonymous, authenticated TO ${PLATFORM_LOGIN}`);
  await client.query(`GRANT CONNECT ON DATABASE "${client.config.database}" TO ${PLATFORM_LOGIN}`);
  await client.query(`
    DO $grant$
    DECLARE s text;
    BEGIN
      FOR s IN
        SELECT nspname FROM pg_namespace
        WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema'
          AND nspname NOT IN ('constructive_auth_private', 'simple-pets-auth-private')
      LOOP
        EXECUTE format('GRANT USAGE ON SCHEMA %I TO %I', s, '${PLATFORM_LOGIN}');
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO %I', s, '${PLATFORM_LOGIN}');
        EXECUTE format('GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA %I TO %I', s, '${PLATFORM_LOGIN}');
      END LOOP;
    END
    $grant$;
  `);
};

const startServer = async (env: CaptchaEnvironment): Promise<void> => {
  await capturePlatformRole();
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
  const databaseName = String(pg.config.database);
  await grantPlatformLogin(pg);
  pgCache.delete(pg.config.database);
  await pgCache.waitForDisposals();
  const server = await createTestServer(
    getEnvOptions({
      pg: { ...pg.config, user: PLATFORM_LOGIN, password: PLATFORM_PASSWORD },
      api: {
        isPublic: true,
        metaSchemas,
        exposedSchemas: schemas,
        anonRole: 'anonymous',
        roleName: 'anonymous'
      }
    })
  );
  request = supertestAgent.agent(server.httpServer);
  teardowns.push(async () => {
    await server.stop();
    try {
      await cleanupPlatformLogin(databaseName);
    } catch (error) {
      if ((error as { code?: string }).code !== '3D000') throw error;
    } finally {
      await suite.teardown();
    }
  });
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
  try {
    for (const teardown of teardowns) {
      await teardown();
    }
  } finally {
    await restorePlatformRole();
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

  it('exposes the realm Turnstile site key for the step-up widget', async () => {
    const res = await post('{ stepUpCaptchaSiteKey }', {}, {});

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data).toEqual({ stepUpCaptchaSiteKey: SITE_KEY });
  });

  it('stamps turnstile on the signed-in caller session as platform_service without touching another session or expiry', async () => {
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
        login: PLATFORM_LOGIN,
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

  it('refuses a platform_service caller whose principal claim is absent', async () => {
    await pg.query(`SET LOCAL ROLE ${PLATFORM_LOGIN}`);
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
      expect.objectContaining({ login: PLATFORM_LOGIN })
    ]));
  });
});

/**
 * End-to-end GraphQL request & auth failure logging through the real
 * production server process (`NODE_ENV=production LOG_LEVEL=info LOG_FORMAT=json`).
 *
 * Verifies that auth operations (`signUp`, `signIn`, `verifyEmail`), GraphQL
 * parse/validation errors, pre-graphile auth refusals (`UNAUTHENTICATED`),
 * and unexpected internal errors each produce one diagnostic, PII-free
 * structured summary log at the right level, with no `[auth]` trace spam and
 * no false-positive matches against `constructive-cloud` logscan's
 * `DEFAULT_ERROR_RE`.
 *
 * Run tests:
 *   pnpm test -- --testPathPattern=auth-logging.integration
 */

import { type ChildProcess, spawn } from 'child_process';
import { once } from 'events';
import http from 'http';
import net from 'net';
import path from 'path';
import type { PgTestClient } from 'pgsql-test/test-client';

import { getConnections, seed } from '../src';
import { createServerLogin } from '../src/get-connections';

jest.setTimeout(120000);

const sharedSeedRoot = path.join(__dirname, '..', '..', '..', '__fixtures__', 'seed');
const shared = (...segments: string[]) => path.join(sharedSeedRoot, ...segments);
const localSeed = path.join(__dirname, '..', '__fixtures__', 'seed', 'auth-logging', 'schema.sql');
const pgpmWorkspace = path.join(sharedSeedRoot, '..', '..');

const HOST = 'app.test.constructive.io';
const DATABASE_ID = '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9';
const SCHEMAS = ['simple-pets-public', 'simple-pets-pets-public'];
const META_SCHEMAS = [
  'catalog_private',
  'routing_public',
  'apps_public',
  'metaschema_public',
  'metaschema_modules_public'
];

/** Exact anomaly regex from constructive-cloud `test-suites/dashboard/src/cluster/collect.ts:34`. */
const CLOUD_LOGSCAN_ERROR_RE = /(panic:|\bfatal\b|level=error|"level"\s*:\s*"error"|\berror\b|traceback)/i;

const CHILD = `
const [entry, options] = process.argv.slice(1);
const { GraphQLServer } = require(entry);
GraphQLServer(JSON.parse(options));
`;

interface LogEntry {
  timestamp?: string;
  level?: string;
  scope?: string;
  message?: string;
  event?: string;
  requestId?: string;
  host?: string;
  databaseId?: string;
  apiId?: string;
  schemas?: string[];
  authMode?: string;
  userId?: string;
  operationType?: string;
  operationName?: string;
  rootFields?: string[];
  statusCode?: number;
  durationMs?: number;
  outcome?: string;
  errorCodes?: string[];
  errorClass?: string;
  errorId?: string;
  [key: string]: unknown;
}

interface HttpReply {
  status: number;
  body: {
    data?: Record<string, unknown> | null;
    errors?: Array<{ message: string; extensions?: Record<string, unknown> }>;
  };
  raw: string;
}

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Parse concatenated JSON objects emitted by `@pgpmjs/logger` under
 * `LOG_FORMAT=json` (works for both pretty-printed multi-line JSON and NDJSON).
 */
const parseJsonEntries = (text: string): LogEntry[] => {
  const entries: LogEntry[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let start = -1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0 && start !== -1) {
        entries.push(JSON.parse(text.slice(start, i + 1)) as LogEntry);
        start = -1;
      }
    }
  }

  return entries;
};

const httpRequest = (
  port: number,
  reqPath: string,
  method: 'GET' | 'POST',
  bodyObj?: unknown,
  headers: Record<string, string> = {}
): Promise<HttpReply> =>
  new Promise((resolve, reject) => {
    const payload = bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined;
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers: {
          host: HOST,
          accept: 'application/json',
          ...(payload !== undefined
            ? {
              'content-type': 'application/json',
              'content-length': String(Buffer.byteLength(payload))
            }
            : {}),
          ...headers
        }
      },
      res => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', chunk => (raw += chunk));
        res.on('end', () => {
          let body: HttpReply['body'] = {};
          try {
            body = JSON.parse(raw) as HttpReply['body'];
          } catch {
            // plain text responses like /healthz
          }
          resolve({ status: res.statusCode ?? 0, body, raw });
        });
      }
    );
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });

describe('production GraphQL and auth request logging (LOG_LEVEL=info, LOG_FORMAT=json)', () => {
  let pg: PgTestClient;
  let teardown: () => Promise<void>;
  let login: { user: string; password: string } | undefined;
  let child: ChildProcess | undefined;
  let port = 0;
  let stdoutBuf = '';
  let stderrBuf = '';

  const resetLogs = () => {
    stdoutBuf = '';
    stderrBuf = '';
  };

  const captureLogs = async <T>(fn: () => Promise<T>): Promise<{
    result: T;
    stdout: string;
    stderr: string;
    stdoutEntries: LogEntry[];
    stderrEntries: LogEntry[];
  }> => {
    resetLogs();
    const result = await fn();
    // Allow Express res.on('finish') and child process stdout/stderr pipes to flush.
    await sleep(75);
    return {
      result,
      stdout: stdoutBuf,
      stderr: stderrBuf,
      stdoutEntries: parseJsonEntries(stdoutBuf),
      stderrEntries: parseJsonEntries(stderrBuf)
    };
  };

  beforeAll(async () => {
    ({ pg, teardown } = await getConnections(
      {
        schemas: SCHEMAS,
        authRole: 'anonymous',
        server: { useRouting: true, api: { isPublic: true, metaSchemas: META_SCHEMAS } }
      },
      [
        seed.pgpm(pgpmWorkspace),
        seed.sqlfile([
          shared('app-schemas', 'simple-pets', 'schema.sql'),
          shared('scoped', 'test-data.sql'),
          localSeed
        ])
      ]
    ));
    login = await createServerLogin(pg);
    port = await freePort();

    const options = {
      pg: { ...pg.config, user: login.user, password: login.password },
      api: {
        isPublic: true,
        metaSchemas: META_SCHEMAS,
        exposedSchemas: SCHEMAS,
        anonRole: 'anonymous',
        roleName: 'authenticated'
      },
      server: { host: '127.0.0.1', port, strictAuth: false }
    };

    const entry = require.resolve('@constructive-io/graphql-server');
    child = spawn(process.execPath, ['-e', CHILD, entry, JSON.stringify(options)], {
      env: {
        ...process.env,
        NODE_ENV: 'production',
        LOG_LEVEL: 'info',
        LOG_FORMAT: 'json',
        LOG_TIMESTAMP: 'true'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stdout!.setEncoding('utf8');
    child.stderr!.setEncoding('utf8');
    child.stdout!.on('data', (chunk: string) => (stdoutBuf += chunk));
    child.stderr!.on('data', (chunk: string) => (stderrBuf += chunk));

    // Wait for listener readiness and warm up the cold PostGraphile handler build.
    const deadline = Date.now() + 30000;
    let warmed = false;
    while (Date.now() < deadline) {
      try {
        const res = await httpRequest(port, '/graphql', 'POST', { query: '{ __typename }' });
        if (res.status === 200 && res.body.data?.__typename === 'Query') {
          warmed = true;
          break;
        }
      } catch {
        // still starting
      }
      await sleep(100);
    }
    if (!warmed) {
      throw new Error(`Server did not become ready.\nstdout:\n${stdoutBuf}\nstderr:\n${stderrBuf}`);
    }
    await sleep(100);
    resetLogs();
  });

  afterAll(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGKILL');
      await exited;
    }
    if (login) await pg.query(`DROP OWNED BY "${login.user}"; DROP ROLE "${login.user}"`);
    await teardown?.();
  });

  it('logs diagnostic summary for anonymous signUp INVITE_NOT_FOUND without PII or [auth] spam', async () => {
    const { result, stdout, stderr, stdoutEntries, stderrEntries } = await captureLogs(() =>
      httpRequest(
        port,
        '/graphql',
        'POST',
        {
          operationName: 'SignUp',
          query: `
            mutation SignUp($input: SignUpInput!) {
              signUp(input: $input) {
                result { accessToken }
              }
            }
          `,
          variables: {
            input: {
              email: 'invitee-pii@example.com',
              password: 'SuperSecretPassword!99',
              inviteToken: 'bad-room-invite'
            }
          }
        },
        { 'x-request-id': 'req-signup-invite-404' }
      )
    );

    expect(result.status).toBe(200);
    expect(result.body.errors?.[0]?.extensions?.code).toBe('INVITE_NOT_FOUND');

    // No noisy [auth] trace spam and nothing on stderr for an expected public refusal.
    expect(stdoutEntries.filter(e => e.scope === 'auth')).toEqual([]);
    expect(stderrEntries).toEqual([]);

    const summary = stdoutEntries.find(e => e.event === 'graphql_request');
    expect(summary).toMatchObject({
      level: 'info',
      event: 'graphql_request',
      requestId: 'req-signup-invite-404',
      host: HOST,
      databaseId: DATABASE_ID,
      schemas: SCHEMAS,
      authMode: 'anonymous',
      operationType: 'mutation',
      operationName: 'SignUp',
      rootFields: ['signUp'],
      statusCode: 200,
      outcome: 'refused',
      errorCodes: ['INVITE_NOT_FOUND'],
      errorClass: 'public'
    });
    expect(typeof summary?.durationMs).toBe('number');
    expect(summary?.userId).toBeUndefined();
    expect(summary?.errorId).toBeUndefined();

    // Must never leak secrets/PII or trip cloud logscan DEFAULT_ERROR_RE.
    const combined = stdout + stderr;
    expect(combined).not.toContain('invitee-pii@example.com');
    expect(combined).not.toContain('SuperSecretPassword!99');
    expect(combined).not.toContain('bad-room-invite');
    expect(CLOUD_LOGSCAN_ERROR_RE.test(stdout)).toBe(false);
  });

  it('logs diagnostic summary for anonymous signIn EMAIL_NOT_VERIFIED', async () => {
    const { result, stdout, stderr, stdoutEntries, stderrEntries } = await captureLogs(() =>
      httpRequest(
        port,
        '/graphql',
        'POST',
        {
          operationName: 'SignIn',
          query: `
            mutation SignIn($input: SignInInput!) {
              signIn(input: $input) {
                result { accessToken }
              }
            }
          `,
          variables: {
            input: {
              email: 'unverified@example.com',
              password: 'AnotherSecretPassword!42'
            }
          }
        },
        { 'x-request-id': 'req-signin-unverified' }
      )
    );

    expect(result.status).toBe(200);
    expect(result.body.errors?.[0]?.extensions?.code).toBe('EMAIL_NOT_VERIFIED');
    expect(stdoutEntries.filter(e => e.scope === 'auth')).toEqual([]);
    expect(stderrEntries).toEqual([]);

    const summary = stdoutEntries.find(e => e.event === 'graphql_request');
    expect(summary).toMatchObject({
      level: 'info',
      event: 'graphql_request',
      requestId: 'req-signin-unverified',
      host: HOST,
      databaseId: DATABASE_ID,
      authMode: 'anonymous',
      operationType: 'mutation',
      operationName: 'SignIn',
      rootFields: ['signIn'],
      statusCode: 200,
      outcome: 'refused',
      errorCodes: ['EMAIL_NOT_VERIFIED'],
      errorClass: 'public'
    });
    expect(stdout + stderr).not.toContain('unverified@example.com');
    expect(stdout + stderr).not.toContain('AnotherSecretPassword!42');
    expect(CLOUD_LOGSCAN_ERROR_RE.test(stdout)).toBe(false);
  });

  it('logs diagnostic summary for anonymous verifyEmail INVALID_TOKEN', async () => {
    const { result, stdout, stderr, stdoutEntries, stderrEntries } = await captureLogs(() =>
      httpRequest(
        port,
        '/graphql',
        'POST',
        {
          operationName: 'VerifyEmail',
          query: `
            mutation VerifyEmail($input: VerifyEmailInput!) {
              verifyEmail(input: $input) {
                result
              }
            }
          `,
          variables: {
            input: { token: 'expired-verify-token' }
          }
        },
        { 'x-request-id': 'req-verify-invalid' }
      )
    );

    expect(result.status).toBe(200);
    expect(result.body.errors?.[0]?.extensions?.code).toBe('INVALID_TOKEN');
    expect(stdoutEntries.filter(e => e.scope === 'auth')).toEqual([]);
    expect(stderrEntries).toEqual([]);

    const summary = stdoutEntries.find(e => e.event === 'graphql_request');
    expect(summary).toMatchObject({
      level: 'info',
      event: 'graphql_request',
      requestId: 'req-verify-invalid',
      host: HOST,
      databaseId: DATABASE_ID,
      authMode: 'anonymous',
      operationType: 'mutation',
      operationName: 'VerifyEmail',
      rootFields: ['verifyEmail'],
      statusCode: 200,
      outcome: 'refused',
      errorCodes: ['INVALID_TOKEN'],
      errorClass: 'public'
    });
    expect(stdout + stderr).not.toContain('expired-verify-token');
    expect(CLOUD_LOGSCAN_ERROR_RE.test(stdout)).toBe(false);
  });

  it('logs diagnostic summary for successful signIn with X-Constructive-Session-Cookie: omit (Desktop/CLI)', async () => {
    const { result, stdout, stderr, stdoutEntries, stderrEntries } = await captureLogs(() =>
      httpRequest(
        port,
        '/graphql',
        'POST',
        {
          operationName: 'OwnerSignIn',
          query: `
            mutation OwnerSignIn($input: SignInInput!) {
              signIn(input: $input) {
                result { accessToken }
              }
            }
          `,
          variables: {
            input: {
              email: 'owner-pii@example.com',
              password: 'OwnerPassword!77'
            }
          }
        },
        {
          'x-request-id': 'req-signin-omit-ok',
          'X-Constructive-Session-Cookie': 'omit'
        }
      )
    );

    expect(result.status).toBe(200);
    expect(result.body.errors).toBeUndefined();
    expect(stdoutEntries.filter(e => e.scope === 'auth')).toEqual([]);
    expect(stderrEntries).toEqual([]);

    const summary = stdoutEntries.find(e => e.event === 'graphql_request');
    expect(summary).toMatchObject({
      level: 'info',
      event: 'graphql_request',
      requestId: 'req-signin-omit-ok',
      host: HOST,
      databaseId: DATABASE_ID,
      authMode: 'anonymous',
      operationType: 'mutation',
      operationName: 'OwnerSignIn',
      rootFields: ['signIn'],
      statusCode: 200,
      outcome: 'ok'
    });
    expect(summary?.errorCodes).toBeUndefined();
    expect(summary?.errorClass).toBeUndefined();
    expect(stdout + stderr).not.toContain('owner-pii@example.com');
    expect(stdout + stderr).not.toContain('OwnerPassword!77');
    expect(stdout + stderr).not.toContain('session-token');
    expect(CLOUD_LOGSCAN_ERROR_RE.test(stdout)).toBe(false);
  });

  it('logs diagnostic summary for GraphQL parseAndValidate failure without leaking inline literals', async () => {
    const { result, stdout, stderr, stdoutEntries, stderrEntries } = await captureLogs(() =>
      httpRequest(
        port,
        '/graphql',
        'POST',
        {
          operationName: 'BrokenQuery',
          query: 'mutation BrokenQuery { doesNotExist(secret: "InlineSecret!123") }'
        },
        { 'x-request-id': 'req-invalid-field' }
      )
    );

    expect(result.status).toBe(200);
    expect(result.body.errors?.length).toBeGreaterThan(0);
    expect(stdoutEntries.filter(e => e.scope === 'auth')).toEqual([]);
    expect(stderrEntries).toEqual([]);

    const summary = stdoutEntries.find(e => e.event === 'graphql_request');
    expect(summary).toMatchObject({
      level: 'info',
      event: 'graphql_request',
      requestId: 'req-invalid-field',
      host: HOST,
      databaseId: DATABASE_ID,
      authMode: 'anonymous',
      operationType: 'mutation',
      operationName: 'BrokenQuery',
      rootFields: ['doesNotExist'],
      statusCode: 200,
      outcome: 'refused',
      errorClass: 'public'
    });
    expect(summary?.errorCodes?.length).toBeGreaterThan(0);
    expect(stdout + stderr).not.toContain('InlineSecret!123');
    expect(CLOUD_LOGSCAN_ERROR_RE.test(stdout)).toBe(false);
  });

  it('logs internal GraphQL failure at error level with errorId and request correlation', async () => {
    const { result, stdout, stderr, stdoutEntries, stderrEntries } = await captureLogs(() =>
      httpRequest(
        port,
        '/graphql',
        'POST',
        {
          operationName: 'BrokenSignIn',
          query: `
            mutation BrokenSignIn($input: SignInInput!) {
              signIn(input: $input) {
                result { accessToken }
              }
            }
          `,
          variables: {
            input: {
              email: 'broken@example.com',
              password: 'InternalCrashPassword!11'
            }
          }
        },
        { 'x-request-id': 'req-internal-500' }
      )
    );

    expect(result.status).toBe(200);
    expect(result.body.errors?.[0]?.extensions?.code).toBe('INTERNAL_SERVER_ERROR');
    const errorId = result.body.errors?.[0]?.extensions?.errorId as string;
    expect(errorId).toMatch(/^[0-9a-f]{16}$/);

    expect(stdoutEntries.filter(e => e.scope === 'auth')).toEqual([]);
    const summary = stderrEntries.find(e => e.event === 'graphql_request');
    expect(summary).toMatchObject({
      level: 'error',
      event: 'graphql_request',
      requestId: 'req-internal-500',
      host: HOST,
      databaseId: DATABASE_ID,
      authMode: 'anonymous',
      operationType: 'mutation',
      operationName: 'BrokenSignIn',
      rootFields: ['signIn'],
      statusCode: 200,
      outcome: 'failed',
      errorCodes: ['INTERNAL_SERVER_ERROR'],
      errorClass: 'internal',
      errorId
    });
    expect(stdout + stderr).not.toContain('InternalCrashPassword!11');
  });

  it('logs pre-graphile invalid Bearer UNAUTHENTICATED refusal and authenticated Bearer ok with userId', async () => {
    const bad = await captureLogs(() =>
      httpRequest(
        port,
        '/graphql',
        'POST',
        { query: 'query WhoAmI { __typename }', operationName: 'WhoAmI' },
        {
          'x-request-id': 'req-bad-bearer',
          Authorization: 'Bearer secret-invalid-bearer-tok'
        }
      )
    );

    expect(bad.result.status).toBe(200);
    expect(bad.result.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
    expect(bad.stdoutEntries.filter(e => e.scope === 'auth')).toEqual([]);
    expect(bad.stderrEntries).toEqual([]);

    const badSummary = bad.stdoutEntries.find(e => e.event === 'graphql_request');
    expect(badSummary).toMatchObject({
      level: 'info',
      event: 'graphql_request',
      requestId: 'req-bad-bearer',
      host: HOST,
      databaseId: DATABASE_ID,
      authMode: 'bearer',
      statusCode: 200,
      outcome: 'refused',
      errorCodes: ['UNAUTHENTICATED'],
      errorClass: 'public'
    });
    expect(bad.stdout + bad.stderr).not.toContain('secret-invalid-bearer-tok');
    expect(CLOUD_LOGSCAN_ERROR_RE.test(bad.stdout)).toBe(false);

    const good = await captureLogs(() =>
      httpRequest(
        port,
        '/graphql',
        'POST',
        { query: 'query WhoAmI { __typename }', operationName: 'WhoAmI' },
        {
          'x-request-id': 'req-good-bearer',
          Authorization: 'Bearer session-token'
        }
      )
    );

    expect(good.result.status).toBe(200);
    expect(good.result.body.data?.__typename).toBe('Query');
    expect(good.stdoutEntries.filter(e => e.scope === 'auth')).toEqual([]);

    const goodSummary = good.stdoutEntries.find(e => e.event === 'graphql_request');
    expect(goodSummary).toMatchObject({
      level: 'info',
      event: 'graphql_request',
      requestId: 'req-good-bearer',
      host: HOST,
      databaseId: DATABASE_ID,
      authMode: 'bearer',
      userId: 'bbbbbbbb-0000-4000-8000-000000000002',
      operationType: 'query',
      operationName: 'WhoAmI',
      rootFields: ['__typename'],
      statusCode: 200,
      outcome: 'ok'
    });
    expect(good.stdout + good.stderr).not.toContain('session-token');

    // /healthz must stay silent at info level.
    const health = await captureLogs(() => httpRequest(port, '/healthz', 'GET'));
    expect(health.result.status).toBe(200);
    expect(health.stdoutEntries).toEqual([]);
    expect(health.stderrEntries).toEqual([]);
  });
});

/**
 * Kubernetes stops a pod with SIGTERM and kills it once the termination grace
 * period (30 s by default) runs out. The server must keep serving briefly,
 * then refuse new connections, finish the requests it has accepted, release
 * its pools and exit by itself. pg-cache used to end every pool on SIGTERM
 * while the server kept running: new requests failed with "Cannot add to
 * cache after it has been closed", and the process never exited, because the
 * schema listener holds a pool client that pool.end() waits for.
 *
 * Signal handling belongs to the process, so this suite starts the production
 * entry point, GraphQLServer(), in a child process and sends it SIGTERM.
 *
 * Run tests:
 *   pnpm test -- --testPathPattern=graceful-shutdown.integration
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
const pgpmWorkspace = path.join(sharedSeedRoot, '..', '..');
const HOST = 'app.test.constructive.io';
const SCHEMAS = ['simple-pets-public', 'simple-pets-pets-public'];
const META_SCHEMAS = [
  'catalog_private',
  'routing_public',
  'apps_public',
  'metaschema_public',
  'metaschema_modules_public'
];
const DELAY_MS = 1000;

// The child loads the built package, as `cnc server` does. argv: the entry and
// the server options; the shutdown timings come from the environment, as in a
// deployment.
const CHILD = `
const [entry, options] = process.argv.slice(1);
const { GraphQLServer } = require(entry);
GraphQLServer(JSON.parse(options));
`;

interface Reply {
  status?: number;
  connection?: string;
  data?: { connectionLossProbe?: string } | null;
  errors?: unknown;
  error?: string;
}

const probe = (port: number, seconds: number, agent: http.Agent): Promise<Reply> =>
  new Promise(resolve => {
    const body = JSON.stringify({ query: `{ connectionLossProbe(seconds: ${seconds}) }` });
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/graphql',
        method: 'POST',
        agent,
        headers: {
          host: HOST,
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body)
        }
      },
      res => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', chunk => (text += chunk));
        res.on('end', () => {
          let json: { data?: Reply['data']; errors?: unknown };
          try {
            json = JSON.parse(text);
          } catch {
            json = { errors: [text.slice(0, 200)] };
          }
          resolve({
            status: res.statusCode,
            connection: res.headers.connection,
            data: json.data,
            errors: json.errors
          });
        });
      }
    );
    req.on('error', error => resolve({ error: (error as NodeJS.ErrnoException).code ?? error.message }));
    req.end(body);
  });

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

describe('SIGTERM to the production server process', () => {
  let pg: PgTestClient;
  let db: PgTestClient;
  let teardown: () => Promise<void>;
  let login: { user: string; password: string } | undefined;
  let child: ChildProcess | undefined;
  let output = '';

  /** The backend running the in-flight probe, once it is running. */
  const probeBackend = async (): Promise<number> => {
    const deadline = Date.now() + 15000;
    for (;;) {
      const { rows } = await pg.query<{ pid: number }>(`
        SELECT pid FROM pg_stat_activity
        WHERE datname = current_database()
          AND state = 'active'
          AND query LIKE '%connection_loss_probe%'
          AND pid <> pg_backend_pid()
      `);
      if (rows.length > 0) return rows[0].pid;
      if (Date.now() >= deadline) throw new Error('The probe never reached PostgreSQL');
      await sleep(50);
    }
  };

  beforeAll(async () => {
    ({ pg, db, teardown } = await getConnections(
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
          shared('app-schemas', 'simple-pets', 'test-data.sql'),
          path.join(__dirname, '..', '__fixtures__', 'seed', 'connection-loss', 'probe.sql')
        ])
      ]
    ));
    login = await createServerLogin(pg);
  });

  // The seed above is committed, so the child process sees it. `pg` stays in
  // autocommit: inside a transaction pg_stat_activity would be a snapshot and
  // never show the probe the child starts.
  beforeEach(() => db.beforeEach());
  afterEach(() => db.afterEach());

  afterAll(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGKILL');
      await exited;
    }
    if (login) await pg.query(`DROP OWNED BY "${login.user}"; DROP ROLE "${login.user}"`);
    await teardown?.();
  });

  it('serves through the delay, refuses new connections, finishes in-flight requests and exits 0', async () => {
    const port = await freePort();
    const options = {
      pg: { ...pg.config, user: login!.user, password: login!.password },
      api: {
        isPublic: true,
        metaSchemas: META_SCHEMAS,
        exposedSchemas: SCHEMAS,
        anonRole: 'anonymous',
        roleName: 'anonymous'
      },
      server: { host: '127.0.0.1', port }
    };
    const entry = require.resolve('@constructive-io/graphql-server');
    child = spawn(process.execPath, ['-e', CHILD, entry, JSON.stringify(options)], {
      env: {
        ...process.env,
        GRAPHQL_SHUTDOWN_DELAY_MS: String(DELAY_MS),
        GRAPHQL_SHUTDOWN_GRACE_MS: '15000'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stdout!.on('data', chunk => (output += chunk));
    child.stderr!.on('data', chunk => (output += chunk));
    const exited = once(child, 'exit');

    // Wait for the listener and the API's first schema build.
    let ready: Reply = {};
    for (let attempt = 0; attempt < 240 && ready.data?.connectionLossProbe !== 'done'; attempt += 1) {
      if (child.exitCode !== null) break;
      ready = await probe(port, 0, new http.Agent());
      if (ready.data?.connectionLossProbe !== 'done') await sleep(250);
    }
    expect({ ready, output: ready.data ? '' : output.slice(-3000) }).toMatchObject({
      ready: { status: 200, data: { connectionLossProbe: 'done' } }
    });

    const inFlight = probe(port, 3, new http.Agent({ keepAlive: true }));
    await probeBackend();
    const signalledAt = Date.now();
    child.kill('SIGTERM');

    // Load balancers may still route here during the delay: keep serving.
    await sleep(200);
    expect(await probe(port, 0, new http.Agent())).toMatchObject({
      status: 200,
      data: { connectionLossProbe: 'done' }
    });

    // After the delay, new connections are refused...
    await sleep(Math.max(0, signalledAt + DELAY_MS + 300 - Date.now()));
    expect(await probe(port, 0, new http.Agent())).toEqual({ error: 'ECONNREFUSED' });

    // ...while the request already running finishes and closes its connection.
    expect(await inFlight).toMatchObject({
      status: 200,
      connection: 'close',
      data: { connectionLossProbe: 'done' }
    });

    // Then the process releases its pools and exits on its own.
    const [code, signal] = await exited;
    expect({ code, signal, output: code === 0 ? '' : output.slice(-3000) }).toEqual({
      code: 0,
      signal: null,
      output: ''
    });
    expect(Date.now() - signalledAt).toBeLessThan(DELAY_MS + 10000);
  });
});

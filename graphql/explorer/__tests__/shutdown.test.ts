/**
 * `cnc explorer` runs beside the GraphQL server (in deployments, as a second
 * container of the same pod), so it must stop on SIGTERM too instead of
 * running until it is killed. pg-cache's SIGTERM handler used to keep it
 * alive: it closed the pools, and the HTTP listener kept the process running.
 *
 * This suite starts the built explorer in a child process and signals it. It
 * needs no database: /healthz does not query one.
 */

import { type ChildProcess, spawn } from 'child_process';
import { once } from 'events';
import fs from 'fs';
import http from 'http';
import net from 'net';
import path from 'path';

jest.setTimeout(60000);

const ENTRY = path.join(__dirname, '..', 'dist', 'index.js');
const DELAY_MS = 500;

// argv: the built entry and the explorer options; the shutdown timings come
// from the environment, as in a deployment.
const CHILD = `
const [entry, options] = process.argv.slice(1);
const { GraphQLExplorer } = require(entry);
GraphQLExplorer(JSON.parse(options));
`;

interface Reply {
  status?: number;
  error?: string;
}

const healthz = (port: number): Promise<Reply> =>
  new Promise(resolve => {
    http
      .get({ host: '127.0.0.1', port, path: '/healthz', agent: new http.Agent() }, res => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode }));
      })
      .on('error', error => resolve({ error: (error as NodeJS.ErrnoException).code ?? error.message }));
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

describe('SIGTERM to the explorer process', () => {
  let child: ChildProcess | undefined;
  let output = '';

  beforeAll(() => {
    if (!fs.existsSync(ENTRY)) {
      throw new Error(
        `${ENTRY} is missing. This suite runs the built explorer in a child process: ` +
          'run `pnpm --filter @constructive-io/graphql-explorer build` first.'
      );
    }
  });

  afterAll(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGKILL');
      await exited;
    }
  });

  it('serves through the delay, then refuses new connections and exits 0', async () => {
    const port = await freePort();
    const options = { server: { host: '127.0.0.1', port } };
    child = spawn(process.execPath, ['-e', CHILD, ENTRY, JSON.stringify(options)], {
      env: {
        ...process.env,
        GRAPHQL_SHUTDOWN_DELAY_MS: String(DELAY_MS),
        GRAPHQL_SHUTDOWN_GRACE_MS: '2000'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stdout!.on('data', chunk => (output += chunk));
    child.stderr!.on('data', chunk => (output += chunk));
    const exited = once(child, 'exit');

    let ready: Reply = {};
    for (let attempt = 0; attempt < 300 && ready.status !== 200; attempt += 1) {
      if (child.exitCode !== null) break;
      ready = await healthz(port);
      if (ready.status !== 200) await sleep(100);
    }
    expect({ ready, output: ready.status === 200 ? '' : output.slice(-3000) }).toEqual({
      ready: { status: 200 },
      output: ''
    });

    const signalledAt = Date.now();
    child.kill('SIGTERM');

    // Still serving during the delay...
    await sleep(100);
    expect(await healthz(port)).toEqual({ status: 200 });

    // ...then new connections are refused and the process exits on its own.
    await sleep(Math.max(0, signalledAt + DELAY_MS + 300 - Date.now()));
    expect(await healthz(port)).toEqual({ error: 'ECONNREFUSED' });
    const [code, signal] = await exited;
    expect({ code, signal, output: code === 0 ? '' : output.slice(-3000) }).toEqual({
      code: 0,
      signal: null,
      output: ''
    });
    expect(Date.now() - signalledAt).toBeLessThan(DELAY_MS + 5000);
  });
});

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

import type { ProjectFile } from '../src/project-file';

/** A GraphQL answer, sent with HTTP 200 unless it gives another `status`. */
export type GraphQLAnswer = { data?: unknown; errors?: unknown[]; status?: number };

/** A request the fake backend saw: the Host header and the GraphQL document. */
export type SeenRequest = { host: string; query: string; variables: Record<string, unknown> };

export type FakeBackend = {
  /** `http://<host>:<port>/graphql`; `*.localhost` hosts reach this server too. */
  endpoint(host?: string): string;
  requests: SeenRequest[];
  close(): Promise<void>;
};

// Tests close one backend and start another mid-test; reusing the port keeps the endpoints file of the project,
// which carries the data plane URL, valid across the restart. The first server of a process takes a random port.
let reusablePort: number | undefined;

/** A GraphQL backend on localhost that answers each request with `answer`. */
export async function startFakeBackend(answer: (request: SeenRequest) => GraphQLAnswer): Promise<FakeBackend> {
  const requests: SeenRequest[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}') as { query?: string; variables?: Record<string, unknown> };
      const request = { host: req.headers.host ?? '', query: parsed.query ?? '', variables: parsed.variables ?? {} };
      requests.push(request);
      const { status, ...sent } = answer(request);
      res.statusCode = status ?? 200;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(sent));
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(reusablePort ?? 0, '127.0.0.1', () => resolve());
  }).catch(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });
  const { port } = server.address() as AddressInfo;
  reusablePort = port;
  return {
    endpoint: (host = 'api.localhost') => `http://${host}:${port}/graphql`,
    requests,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/**
 * Close `backend` and start another for the rest of a test. `refresh` runs with the new backend so a fixture that
 * carries its port (the endpoints file) is written again: the replacement reuses the port when it can, but a listener
 * that took it would leave the fixture stale.
 */
export async function restartFakeBackend(
  backend: FakeBackend,
  answer: (request: SeenRequest) => GraphQLAnswer,
  refresh: (next: FakeBackend) => void,
): Promise<FakeBackend> {
  await backend.close();
  const next = await startFakeBackend(answer);
  refresh(next);
  return next;
}

export const DATABASE_ID = '019a1d47-5c2e-7a1b-8f00-112233445566';

/** Bind `cwd` to a database, as provisioning writes the binding. */
export function writeBinding(cwd: string, file: ProjectFile): void {
  mkdirSync(path.join(cwd, '.constructive'), { recursive: true });
  writeFileSync(path.join(cwd, '.constructive', 'project.json'), JSON.stringify(file));
}

/** The answers every bound project needs: the binding probe and the app_public schema. */
export function projectAnswer(query: string, ownerId: string): GraphQLAnswer | undefined {
  if (/ProbeDatabase/.test(query)) {
    return { data: { databases: { nodes: [{ id: DATABASE_ID, name: 'mydb', ownerId, hash: 'h', suspendedAt: null, suspendedReason: null }] } } };
  }
  if (/schemas/.test(query)) return { data: { schemas: { nodes: [{ id: 'schema-1', name: 'app_public' }] } } };
  return undefined;
}

/** The endpoints file provisioning writes, with the data plane on the fake backend; the tests write it themselves. */
export function writeEndpointsFile(cwd: string, appEndpoint: string): void {
  const auth = appEndpoint.replace('api-mydb.', 'auth-mydb.');
  const admin = appEndpoint.replace('api-mydb.', 'admin-mydb.');
  const storage = appEndpoint.replace('api-mydb.', 'storage-mydb.');
  const context = {
    name: 'local',
    endpoint: appEndpoint,
    targets: {
      app: { endpoint: appEndpoint, kind: 'graphql', tags: ['role:data', 'sdk:app'] },
      auth: { endpoint: auth, kind: 'graphql', tags: ['role:auth', 'sdk:auth'] },
      admin: { endpoint: admin, kind: 'graphql', tags: ['role:admin', 'sdk:admin'] },
      storage: { endpoint: storage, kind: 'graphql', tags: ['role:storage'] },
    },
    metadata: { databaseName: 'mydb' },
  };
  const file = path.join(cwd, 'packages', 'app', '.constructive', 'endpoints', 'local.json');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(context));
}

/** Remove the endpoints file of a project, for a test of a binding without one. */
export function removeEndpointsFile(cwd: string): void {
  rmSync(path.join(cwd, 'packages', 'app', '.constructive', 'endpoints'), { recursive: true, force: true });
}

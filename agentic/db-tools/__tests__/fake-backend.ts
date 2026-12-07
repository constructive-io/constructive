import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

import type { ToolsHost } from '../src/host';
import type { ProjectFile } from '../src/project-file';
import type { HostProjectStore, StoredProject } from '../src/project-store';
import type { HostEndpointStore } from '../src/run-codegen/endpoint-store';
import { type AppEntry, appEntry, derivePlaneEndpoints } from '../src/run-codegen/endpoints';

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

const storedProjects = new Map<string, StoredProject>();

/** An in-memory project store: the project links a host keeps in projects.json. The map is the backing state. */
export function memoryProjectStore(projects = storedProjects): HostProjectStore {
  return {
    listProjects: () => [...projects.values()],
    getProject: (id) => projects.get(id) ?? null,
    upsertProject: (id, entry) => {
      const current = projects.get(id) ?? { id, name: 'project', apis: [] };
      const next = { ...current, ...entry, id } as StoredProject;
      projects.set(id, next);
      return next;
    },
    removeProject: (id) => projects.delete(id),
  };
}

/** Forget every project link, for a test of a folder whose project has none. */
export function clearProjects(): void {
  storedProjects.clear();
}

/**
 * Write the project file of `cwd`. Test fixtures may still pass the pre-store shape: the helper translates it into
 * the folder id plus the shared-store link provisioning now writes, so each test keeps its arrange step small.
 */
export function writeBinding(cwd: string, file: ProjectFile | Record<string, unknown>): void {
  const raw = file as Record<string, unknown>;
  const database = raw.database as { id?: string; name?: string } | undefined;
  const clean = { ...raw };
  delete clean.database;
  delete clean.backend;
  const projectId = typeof clean.id === 'string' ? clean.id : randomUUID();
  if (database?.id) {
    memoryProjectStore().upsertProject(projectId, {
      name: database.name ?? 'project',
      apis: [{ network: 'localnet', app: database.id }],
    });
    clean.id = projectId;
  }
  mkdirSync(path.join(cwd, '.constructive'), { recursive: true });
  writeFileSync(path.join(cwd, '.constructive', 'project.json'), JSON.stringify(clean));
}

/** The answers every bound project needs: the binding probe and the app_public schema. */
export function projectAnswer(query: string, ownerId: string): GraphQLAnswer | undefined {
  if (/ProbeDatabase/.test(query)) {
    return { data: { databases: { nodes: [{ id: DATABASE_ID, name: 'mydb', ownerId, hash: 'h', suspendedAt: null, suspendedReason: null }] } } };
  }
  if (/schemas/.test(query)) return { data: { schemas: { nodes: [{ id: 'schema-1', name: 'app_public' }] } } };
  return undefined;
}

/** The app entry provisioning stores, with its data plane on the fake backend. */
export function storedApp(appEndpoint: string, databaseName = 'mydb', id = DATABASE_ID): AppEntry {
  const control = appEndpoint.replace(/^(https?:\/\/)[^.]+\./, '$1api.');
  const targets = derivePlaneEndpoints(control, databaseName);
  targets.app.endpoint = appEndpoint;
  return appEntry(id, databaseName, 'ME', targets);
}

/** An in-memory endpoint store: the apps a host keeps in its network context. The array is the backing state. */
export function memoryEndpointStore(apps: AppEntry[], location = 'contexts/localnet.json'): HostEndpointStore {
  return {
    upsertApp: (_network, app) => {
      const index = apps.findIndex((entry) => entry.id === app.id);
      if (index === -1) apps.push(app);
      else apps[index] = app;
    },
    removeApp: (_network, id) => {
      const index = apps.findIndex((entry) => entry.id === id);
      if (index !== -1) apps.splice(index, 1);
    },
    getApp: (_network, query) => {
      const app = query.id !== undefined ? apps.find((entry) => entry.id === query.id) : apps.find((entry) => entry.name === query.name);
      return app ? { app, location } : null;
    },
    listApps: () => [...apps],
  };
}

// The app a test's project is bound to, as the shared store holds it. `writeEndpointsFile` replaces it, so a test
// keeps its call shape while the endpoints come from the store and never from the project folder.
const storedApps: AppEntry[] = [];

/** Record the app entry of the bound database, with its data plane on the fake backend. */
export function writeEndpointsFile(_cwd: string, appEndpoint: string, databaseName = 'mydb', databaseId = DATABASE_ID): void {
  storedApps.splice(0, storedApps.length, storedApp(appEndpoint, databaseName, databaseId));
}

/** Empty the store, for a test of a binding whose app is not stored. */
export function clearEndpoints(): void {
  storedApps.length = 0;
}

/** The endpoint members a test host needs, reading the app `writeEndpointsFile` recorded. */
export function testEndpointHost(): Pick<ToolsHost, 'endpointNetwork' | 'endpointStore' | 'projectStore'> {
  return {
    endpointNetwork: () => 'localnet',
    endpointStore: () => memoryEndpointStore(storedApps),
    projectStore: () => memoryProjectStore(),
  };
}

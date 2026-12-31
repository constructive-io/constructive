import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

import { META_CONTRACT_REQUIREMENTS, META_OPTIONAL_CAPABILITIES } from '@constructive-io/data';
import { Kind, type OperationDefinitionNode, parse } from 'graphql';

import type { ToolsHost } from '../src/host';
import type { ProjectFile } from '../src/project-file';
import type { HostProjectStore, ProjectApi, StoredProject } from '../src/project-store';

/** A GraphQL answer, sent with HTTP 200 unless it gives another `status`. */
export type GraphQLAnswer = { data?: unknown; errors?: unknown[]; status?: number };

/** A request the fake backend saw: the Host header and the GraphQL document. */
export type SeenRequest = { host: string; query: string; variables: Record<string, unknown>; authorization?: string };

export function tenantMetaAnswer(query: string, tables: unknown[]): GraphQLAnswer | undefined {
  if (/\bquery ConstructiveMetaContract\b/.test(query)) {
    return { data: {
      ...Object.fromEntries(Object.entries(META_CONTRACT_REQUIREMENTS).map(([alias, { typeName, fields }]) => [
        alias,
        { name: typeName, fields: [...fields, ...(alias === 'metaField' ? ['columnName'] : []), ...(alias in META_OPTIONAL_CAPABILITIES
          ? META_OPTIONAL_CAPABILITIES[alias as keyof typeof META_OPTIONAL_CAPABILITIES].fields
          : [])].map((name) => ({ name })) },
      ])),
      metaFileField: null,
      metaStorageUpload: null,
    } };
  }
  if (/\bquery ConstructiveMeta\b/.test(query)) return { data: { _meta: { tables } } };
}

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
      const request = { host: req.headers.host ?? '', query: parsed.query ?? '', variables: parsed.variables ?? {}, authorization: req.headers.authorization };
      requests.push(request);
      // The liveness probe every bound app answers, so a fake that models the data plane does not read as a phantom.
      const answered = /^\s*\{\s*__typename\s*\}\s*$/.test(request.query)
        ? { data: { __typename: 'Query' } }
        : /\bapis\(/.test(request.query) && /\bserviceUrl\b/.test(request.query)
          ? { data: { apis: { nodes: publishedApis.get((request.variables.where as { databaseId?: { equalTo?: string } })?.databaseId?.equalTo) ?? [] } } }
          : answer(request);
      const { status, ...sent } = answered;
      res.statusCode = status ?? 200;
      res.setHeader('content-type', 'application/json');
      // The client's agent keeps an open connection for the next request to the same port. The next server on this
      // port (reusablePort) would get that connection of a closed server, and the request fails with "socket hang up".
      res.setHeader('connection', 'close');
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
 * carries its port (the project entry's endpoints) is written again: the replacement reuses the port when it can, but
 * a listener that took it would leave the fixture stale.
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

const EMPTY_CONNECTION: Record<string, unknown> = { nodes: [], edges: [], totalCount: 0, pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null } };

/**
 * What a server answers when it holds nothing: every root field the document asks for, a connection as an empty list
 * and any other field as null. A fake answers this for what it does not model, as the backend would.
 */
export function emptyAnswer(query: string): GraphQLAnswer {
  const operation = parse(query).definitions.find((definition): definition is OperationDefinitionNode => definition.kind === Kind.OPERATION_DEFINITION);
  const roots = (operation?.selectionSet.selections ?? []).flatMap((field) => {
    if (field.kind !== Kind.FIELD) return [];
    const connection = field.selectionSet?.selections.some((inner) => inner.kind === Kind.FIELD && (inner.name.value === 'nodes' || inner.name.value === 'edges'));
    return [[(field.alias ?? field.name).value, connection ? EMPTY_CONNECTION : null]];
  });
  return { data: Object.fromEntries(roots) };
}

export const DATABASE_ID = '019a1d47-5c2e-7a1b-8f00-112233445566';
export const OWNER_ID = 'ME';
export const NETWORK = 'localnet';

const storedProjects = new Map<string, StoredProject>();
const publishedApis = new Map<string, ReturnType<typeof publishedApiRows>>();

export const PUBLISHED_DATA_ENDPOINT = 'http://records.localhost:3000/query';
export const PUBLISHED_AUTH_ENDPOINT = 'https://identity.example.test/sign-in';
export const PUBLISHED_ADMIN_ENDPOINT = 'https://management.example.test/query';
export const PUBLISHED_STORAGE_ENDPOINT = 'https://objects.example.test/operations';

export function publishedApiRows(appEndpoint = PUBLISHED_DATA_ENDPOINT) {
  return [
    { name: 'api', serviceUrl: appEndpoint },
    { name: 'auth', serviceUrl: PUBLISHED_AUTH_ENDPOINT },
    { name: 'admin', serviceUrl: PUBLISHED_ADMIN_ENDPOINT },
    { name: 'storage', serviceUrl: PUBLISHED_STORAGE_ENDPOINT },
  ];
}

const emptyProject = (id: string): StoredProject => ({
  id,
  name: 'project',
  createdAt: 0,
  scope: { userId: OWNER_ID, network: NETWORK },
  apis: [],
});

/** An in-memory project store: the entries a host keeps in projects.json. The map is the backing state. */
export function memoryProjectStore(projects = storedProjects): HostProjectStore {
  return {
    listProjects: () => [...projects.values()],
    getProject: (id) => projects.get(id) ?? null,
    upsertProject: (id, entry) => {
      const current = projects.get(id) ?? emptyProject(id);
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
  publishedApis.clear();
}

/** The database entry provisioning stores, with its data plane on the fake backend. */
export function storedApi(appEndpoint: string, databaseName = 'mydb', id = DATABASE_ID, network = NETWORK): ProjectApi {
  return {
    app: id,
    name: databaseName,
    network,
    endpoints: [
      { name: 'app', kind: 'graphql', url: appEndpoint, tags: ['role:data', 'sdk:app'] },
      { name: 'auth', kind: 'graphql', url: PUBLISHED_AUTH_ENDPOINT, tags: ['role:auth', 'sdk:auth'] },
      { name: 'admin', kind: 'graphql', url: PUBLISHED_ADMIN_ENDPOINT, tags: ['role:admin', 'sdk:admin'] },
      { name: 'storage', kind: 'graphql', url: PUBLISHED_STORAGE_ENDPOINT, tags: ['role:storage'] },
    ],
  };
}

/** The project id of the folder binding, if any. */
function projectIdOf(cwd: string): string | undefined {
  try {
    const file = JSON.parse(readFileSync(path.join(cwd, '.constructive', 'project.json'), 'utf8')) as { id?: unknown };
    return typeof file.id === 'string' ? file.id : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Write the project file of `cwd`. A `database` in the input is a shorthand for the store link: the helper writes
 * the folder id plus the shared-store entry provisioning writes, so each test keeps its arrange step small.
 */
export function writeBinding(cwd: string, file: ProjectFile | Record<string, unknown>): void {
  const raw = file as Record<string, unknown>;
  const database = raw.database as { id?: string; name?: string } | undefined;
  const clean = { ...raw };
  delete clean.database;
  const projectId = typeof clean.id === 'string' ? clean.id : randomUUID();
  if (database?.id) {
    const name = database.name ?? 'project';
    const store = memoryProjectStore();
    const existing = store.getProject(projectId);
    // A link without endpoints. A test that needs a data
    // plane calls writeEndpointsFile once its backend is up.
    const api: ProjectApi = { network: NETWORK, app: database.id, name, endpoints: [] };
    store.upsertProject(projectId, {
      name: existing?.name ?? name,
      apis: [...(existing?.apis ?? []).filter((entry) => entry.network !== NETWORK), api],
      scope: existing?.scope ?? { userId: OWNER_ID, network: NETWORK },
      createdAt: existing?.createdAt ?? 0,
    });
    clean.id = projectId;
  }
  mkdirSync(path.join(cwd, '.constructive'), { recursive: true });
  writeFileSync(path.join(cwd, '.constructive', 'project.json'), JSON.stringify(clean));
}

/** Record the endpoints of the bound database, with its data plane on the fake backend. */
export function writeEndpointsFile(cwd: string, appEndpoint: string, databaseName = 'mydb', databaseId = DATABASE_ID): void {
  const projectId = projectIdOf(cwd);
  if (!projectId) return;
  const store = memoryProjectStore();
  const existing = store.getProject(projectId);
  const api = storedApi(appEndpoint, databaseName, databaseId);
  publishedApis.set(databaseId, publishedApiRows(appEndpoint));
  store.upsertProject(projectId, {
    name: existing?.name ?? databaseName,
    apis: [...(existing?.apis ?? []).filter((entry) => entry.network !== NETWORK), api],
    scope: existing?.scope ?? { userId: OWNER_ID, network: NETWORK },
    createdAt: existing?.createdAt ?? 0,
  });
}

/** Empty the endpoints of the bound project, for a test of a binding whose entry has none. */
export function clearEndpoints(): void {
  for (const [id, project] of storedProjects) storedProjects.set(id, { ...project, apis: [] });
}

/** The host members a test needs, reading the project entries this module records. */
export function testEndpointHost(): Pick<ToolsHost, 'endpointNetwork' | 'projectStore'> {
  return {
    endpointNetwork: () => NETWORK,
    projectStore: () => memoryProjectStore(),
  };
}

/** The physical name of the app_public schema of the bound database, which the backend gives it. */
export const APP_PUBLIC_PHYSICAL = 'pool-1a2b3c4d-app-public';

/** The binding probe, told from the schema read's hash lookup by the owner it selects. */
export const isDatabaseProbe = (query: string): boolean => /query DatabaseQuery\b/.test(query) && /\bownerId\b/.test(query);

/** The answers every bound project needs: the binding probe and the app_public schema. */
export function projectAnswer(query: string, ownerId: string): GraphQLAnswer | undefined {
  if (isDatabaseProbe(query)) {
    return { data: { databases: { nodes: [{ id: DATABASE_ID, name: 'mydb', ownerId, hash: 'h', suspendedAt: null, suspendedReason: null }] } } };
  }
  if (/schemas/.test(query)) {
    return {
      data: {
        schemas: {
          nodes: [
            { id: 'schema-1', name: 'app_public', schemaName: APP_PUBLIC_PHYSICAL },
            { id: 'schema-users', name: 'users_public', schemaName: 'pool-1a2b3c4d-users-public' },
          ],
        },
      },
    };
  }
  return undefined;
}

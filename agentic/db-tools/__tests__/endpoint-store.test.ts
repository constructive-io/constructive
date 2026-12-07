import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import { appstashEndpointStore, InvalidAppContextError } from '../src/run-codegen/endpoint-store';
import { type AppEntry, appEntry, derivePlaneEndpoints } from '../src/run-codegen/endpoints';

type Stored = {
  name: string;
  endpoint: string;
  targets: Record<string, { endpoint: string }>;
  apps?: AppEntry[];
  createdAt?: string;
  updatedAt?: string;
};

/** appstash's context store, reduced to the methods the registry uses. */
function memoryStore() {
  const contexts = new Map<string, Stored>();
  const store = {
    loadContext: (name: string) => contexts.get(name) ?? null,
    upsertContextApp: (name: string, app: AppEntry) => {
      const context = contexts.get(name);
      if (!context) throw new Error(`No context named "${name}" is stored`);
      const apps = [...(context.apps ?? [])];
      const index = apps.findIndex((entry) => entry.id === app.id);
      if (index === -1) apps.push(app);
      else apps[index] = app;
      context.apps = apps;
      return context;
    },
    removeContextApp: (name: string, id: string) => {
      const context = contexts.get(name);
      if (!context) throw new Error(`No context named "${name}" is stored`);
      context.apps = (context.apps ?? []).filter((entry) => entry.id !== id);
      return context;
    },
  };
  const seed = (name: string, extra: Partial<Stored> = {}) => {
    contexts.set(name, {
      name,
      endpoint: 'http://api.localhost:3000/graphql',
      targets: {
        api: { endpoint: 'http://api.localhost:3000/graphql' },
        auth: { endpoint: 'http://auth.localhost:3000/graphql' },
        modules: { endpoint: 'http://modules.localhost:3000/graphql' },
        agent: { endpoint: 'http://agent.localhost:3000/graphql' },
        compute: { endpoint: 'http://compute.localhost:3000/graphql' },
      },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      ...extra,
    });
  };
  return { store, contexts, seed };
}

const app = (databaseName = 'myapp', id = 'd0000000-0000-4000-8000-000000000001') =>
  appEntry(id, databaseName, 'u1', derivePlaneEndpoints('http://api.localhost:3000/graphql', databaseName));

let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(path.join(tmpdir(), 'endpoint-store-'));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

test('adds an app to its network context, keyed by database id', () => {
  const { store, contexts, seed } = memoryStore();
  seed('localnet');
  const endpoints = appstashEndpointStore(store as never, { contextPath: (name) => path.join(cwd, 'contexts', `${name}.json`) });

  endpoints.upsertApp('localnet', app());

  expect(contexts.get('localnet')?.apps).toEqual([app()]);
});

test('replaces an app with the same id instead of appending it', () => {
  const { store, seed } = memoryStore();
  seed('localnet');
  const endpoints = appstashEndpointStore(store as never);
  endpoints.upsertApp('localnet', app());

  endpoints.upsertApp('localnet', app('renamed'));

  expect(endpoints.getApp('localnet', { id: app().id })?.app).toEqual(app('renamed'));
});

test('keeps the other apps of a network when one is upserted', () => {
  const { store, seed } = memoryStore();
  seed('localnet');
  const endpoints = appstashEndpointStore(store as never);
  const other = app('other', 'd0000000-0000-4000-8000-000000000002');
  endpoints.upsertApp('localnet', app());
  endpoints.upsertApp('localnet', other);

  expect(endpoints.getApp('localnet', { id: app().id })?.app).toEqual(app());
  expect(endpoints.getApp('localnet', { id: other.id })?.app).toEqual(other);
});

test('lists the apps of one network context for project cleanup', () => {
  const { store, seed } = memoryStore();
  seed('localnet');
  seed('devnet');
  const endpoints = appstashEndpointStore(store as never);
  const other = app('other', 'd0000000-0000-4000-8000-000000000002');
  endpoints.upsertApp('localnet', app());
  endpoints.upsertApp('localnet', other);
  endpoints.upsertApp('devnet', app('devapp', 'd0000000-0000-4000-8000-000000000003'));

  expect(endpoints.listApps('localnet')).toEqual([app(), other]);
  expect(endpoints.listApps('missingnet')).toEqual([]);
});

test('reads an app by id or by name', () => {
  const { store, seed } = memoryStore();
  seed('localnet');
  const endpoints = appstashEndpointStore(store as never, { contextPath: (name) => `contexts/${name}.json` });
  endpoints.upsertApp('localnet', app());

  expect(endpoints.getApp('localnet', { id: app().id })).toEqual({ app: app(), location: 'contexts/localnet.json' });
  expect(endpoints.getApp('localnet', { name: 'myapp' })).toEqual({ app: app(), location: 'contexts/localnet.json' });
  expect(endpoints.getApp('localnet', { id: 'missing' })).toBeNull();
  expect(endpoints.getApp('localnet', { name: 'missing' })).toBeNull();
});

test('returns no app when the network context is not stored', () => {
  const { store } = memoryStore();
  const endpoints = appstashEndpointStore(store as never);

  expect(endpoints.getApp('localnet', { id: app().id })).toBeNull();
});

test('removes an app by id and leaves the others', () => {
  const { store, seed } = memoryStore();
  seed('localnet');
  const endpoints = appstashEndpointStore(store as never);
  const other = app('other', 'd0000000-0000-4000-8000-000000000002');
  endpoints.upsertApp('localnet', app());
  endpoints.upsertApp('localnet', other);

  endpoints.removeApp('localnet', app().id);

  expect(endpoints.getApp('localnet', { id: app().id })).toBeNull();
  expect(endpoints.getApp('localnet', { id: other.id })?.app).toEqual(other);
});

test('refuses an app entry without an id, a name, or endpoints', () => {
  const { store, seed } = memoryStore();
  seed('localnet');
  const endpoints = appstashEndpointStore(store as never);
  const broken = { ...app(), id: '' };

  expect(() => endpoints.upsertApp('localnet', broken)).toThrow(InvalidAppContextError);
  expect(() => endpoints.upsertApp('localnet', { ...app(), endpoints: [] })).toThrow(/endpoints is not a non-empty list/);
});

test('refuses a stored app entry that is not the shape an app takes', () => {
  const { store, seed } = memoryStore();
  seed('localnet', { apps: [{ id: app().id, name: 'myapp' } as never] });
  const endpoints = appstashEndpointStore(store as never, { contextPath: (name) => `contexts/${name}.json` });

  expect(() => endpoints.getApp('localnet', { id: app().id })).toThrow(/contexts\/localnet.json is not valid: endpoints is not a non-empty list/);
});

test('reports the context path when the network has no context file', () => {
  const { store } = memoryStore();
  const endpoints = appstashEndpointStore(store as never, { contextPath: (name) => `contexts/${name}.json` });

  expect(() => endpoints.upsertApp('localnet', app())).toThrow(/contexts\/localnet.json/);
});

import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import { appContextName, appstashEndpointStore, isAppContextName } from '../src/run-codegen/endpoint-store';
import { derivePlaneEndpoints, endpointContext } from '../src/run-codegen/endpoints';

type Stored = { name: string; endpoint: string; targets: Record<string, { endpoint: string }>; createdAt?: string; updatedAt?: string };

function memoryStore() {
  const contexts = new Map<string, Stored>();
  const store = {
    createContext: (name: string, options: { endpoint: string; targets?: Record<string, { endpoint: string }> }) => {
      const context = { name, endpoint: options.endpoint, targets: options.targets ?? {}, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
      contexts.set(name, context);
      return context;
    },
    loadContext: (name: string) => contexts.get(name) ?? null,
    listContexts: () => [...contexts.values()].map(({ createdAt: _createdAt, updatedAt: _updatedAt, ...context }) => context)
  };
  return { store, contexts };
}


const contextFor = (databaseName: string, environment: string) => endpointContext(environment, databaseName, derivePlaneEndpoints('http://api.localhost:3000/graphql', databaseName));

let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(path.join(tmpdir(), 'endpoint-store-'));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

test('names only lowercase endpoint contexts as app contexts', () => {
  expect(isAppContextName('app_myapp.local')).toBe(true);
  expect(isAppContextName('appx_myapp.local')).toBe(false);
  expect(isAppContextName('APP_myapp.local')).toBe(false);
  expect(appContextName('MyApp', 'LOCAL')).toBe('app_myapp.local');
});

test('saves a complete app context and loads its export shape', async () => {
  const { store, contexts } = memoryStore();
  const endpoints = appstashEndpointStore(store as never, { contextPath: (name) => path.join(cwd, 'contexts', `${name}.json`) });
  const context = contextFor('myapp', 'local');
  endpoints.save(context);

  expect(store.loadContext('app_myapp.local')).toMatchObject({
    endpoint: 'http://api-myapp.localhost:3000/graphql',
    targets: {
      app: { endpoint: 'http://api-myapp.localhost:3000/graphql' },
      auth: { endpoint: 'http://auth-myapp.localhost:3000/graphql' },
      admin: { endpoint: 'http://admin-myapp.localhost:3000/graphql' },
      storage: { endpoint: 'http://storage-myapp.localhost:3000/graphql' }
    }
  });
  expect(contexts.get('app_myapp.local')?.createdAt).toBe('2026-01-01T00:00:00.000Z');
  const loaded = endpoints.load('myapp', 'local');
  expect(loaded?.context).not.toHaveProperty('createdAt');
  expect(loaded?.context).not.toHaveProperty('updatedAt');
  expect(loaded?.context.metadata).toEqual({ databaseName: 'myapp' });
});

test('saving the same app context again overwrites it like appstash does', () => {
  const { store, contexts } = memoryStore();
  const endpoints = appstashEndpointStore(store as never);
  endpoints.save(contextFor('myapp', 'local'));
  endpoints.save(endpointContext('local', 'myapp', derivePlaneEndpoints('http://api.example.com/graphql', 'myapp')));

  expect(contexts.size).toBe(1);
  expect(store.loadContext('app_myapp.local')?.endpoint).toBe('http://api-myapp.example.com/graphql');
});

test('refuses to save a context without exactly the four app targets', () => {
  const { store } = memoryStore();
  const endpoints = appstashEndpointStore(store as never);
  const context = contextFor('myapp', 'local');
  const broken = { ...context, targets: { app: context.targets.app } } as unknown as typeof context;

  expect(() => endpoints.save(broken)).toThrow('targets has no auth, admin, storage target');
  expect(store.loadContext('app_myapp.local')).toBeNull();
});

test('replaces a malformed app-shaped context instead of refusing', () => {
  const malformed = [
    {
      app: { endpoint: 'http://api-myapp.localhost/graphql' },
      auth: { endpoint: 'http://auth-myapp.localhost/graphql' },
      admin: { endpoint: 'http://admin-myapp.localhost/graphql' },
    },
    {
      app: { endpoint: 'http://api-myapp.localhost/graphql' },
      auth: { endpoint: 'http://auth-myapp.localhost/graphql' },
      admin: { endpoint: 'http://admin-myapp.localhost/graphql' },
      storage: { endpoint: 'http://storage-myapp.localhost/graphql' },
      future: { endpoint: 'http://future-myapp.localhost/graphql' },
    },
  ];
  for (const targets of malformed) {
    const { store, contexts } = memoryStore();
    store.createContext('app_myapp.local', { endpoint: 'http://api-myapp.localhost/graphql', targets });
    const endpoints = appstashEndpointStore(store as never);

    expect(() => endpoints.save(contextFor('myapp', 'local'))).not.toThrow();
    expect(Object.keys(contexts.get('app_myapp.local')?.targets ?? {}).sort()).toEqual([
      'admin',
      'app',
      'auth',
      'storage',
    ]);
  }
});

test('refuses to overwrite a foreign record without a target object', () => {
  for (const targets of [undefined, 'not targets', ['app']]) {
    const { store, contexts } = memoryStore();
    contexts.set('app_taken.local', {
      name: 'app_taken.local',
      endpoint: 'http://api.example.com/graphql',
      targets,
    } as never);
    const endpoints = appstashEndpointStore(store as never);

    expect(() => endpoints.save(contextFor('taken', 'local'))).toThrow('is stored already and is not an app context');
    expect(contexts.get('app_taken.local')?.endpoint).toBe('http://api.example.com/graphql');
  }
});

test('replaces a corrupt record under the app context name', () => {
  const contexts = new Map<string, Stored>();
  contexts.set('app_myapp.local', { corrupt: true } as never);
  const store = {
    createContext: (name: string, options: { endpoint: string; targets?: Record<string, { endpoint: string }> }) => {
      const context = {
        name,
        endpoint: options.endpoint,
        targets: options.targets ?? {},
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      };
      contexts.set(name, context);
      return context;
    },
    loadContext: (name: string) => {
      const record = contexts.get(name);
      if (record && (record as { corrupt?: boolean }).corrupt) {
        throw new Error(`Malformed JSON in contexts/${name}.json: Unexpected token`);
      }
      return record ?? null;
    },
    listContexts: () => [...contexts.values()],
  };
  const endpoints = appstashEndpointStore(store as never);

  expect(() => endpoints.save(contextFor('myapp', 'local'))).not.toThrow();
  expect(contexts.get('app_myapp.local')?.endpoint).toBe('http://api-myapp.localhost:3000/graphql');
});

test('refuses to overwrite a stored backend context under an app context name', async () => {
  const { store } = memoryStore();
  store.createContext('app_taken.local', { endpoint: 'http://api.example.com/graphql', targets: {
    api: { endpoint: 'http://api.example.com/graphql' },
    auth: { endpoint: 'http://auth.example.com/graphql' },
    modules: { endpoint: 'http://modules.example.com/graphql' },
    agent: { endpoint: 'http://agent.example.com/mcp' },
    compute: { endpoint: 'http://compute.example.com/mcp' }
  } });
  const endpoints = appstashEndpointStore(store as never);
  const context = contextFor('taken', 'local');

  expect(() => endpoints.save(context)).toThrow('is stored already and is not an app context');
  expect(store.loadContext('app_taken.local')?.targets.api.endpoint).toBe('http://api.example.com/graphql');
});

test('refuses a context name longer than one hundred characters', async () => {
  const endpoints = appstashEndpointStore(memoryStore().store as never);
  const database = 'a'.repeat(63);
  const environment = 'e'.repeat(33);
  expect(() => appContextName(database, environment)).toThrow(/101 characters long/);
  expect(() => endpoints.save(contextFor(database, environment))).toThrow(/101 characters long/);
});

test('lists the stored environments of one database', async () => {
  const { store } = memoryStore();
  const endpoints = appstashEndpointStore(store as never);
  for (const [database, environment] of [['myapp', 'local'], ['myapp', 'prod'], ['other', 'qa']] as const) {
    endpoints.save(contextFor(database, environment));
  }
  expect(endpoints.environments('myapp')).toEqual(['local', 'prod']);
});

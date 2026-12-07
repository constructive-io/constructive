import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { configureHost } from '../src/host';
import { readAppEndpoints } from '../src/run-codegen/app-endpoints';
import type { HostEndpointStore } from '../src/run-codegen/endpoint-store';
import { appEntry, contextNameError, derivePlaneEndpoints, endpointContextFromApp, endpointsCacheFromApp, type EndpointTargets } from '../src/run-codegen/endpoints';
import { getEndpointsTool } from '../src/tools/get-endpoints';
import { DATABASE_ID, memoryEndpointStore, memoryProjectStore, writeBinding } from './fake-backend';

describe('derivePlaneEndpoints', () => {
  it('swaps the first host label for the per-database vhost of each plane, with no request', () => {
    expect(derivePlaneEndpoints('http://api.localhost/graphql', 'myapp')).toEqual({
      app: { endpoint: 'http://api-myapp.localhost/graphql', kind: 'graphql', tags: ['role:data', 'sdk:app'] },
      auth: { endpoint: 'http://auth-myapp.localhost/graphql', kind: 'graphql', tags: ['role:auth', 'sdk:auth'] },
      admin: { endpoint: 'http://admin-myapp.localhost/graphql', kind: 'graphql', tags: ['role:admin', 'sdk:admin'] },
      storage: { endpoint: 'http://storage-myapp.localhost/graphql', kind: 'graphql', tags: ['role:storage'] },
    });
  });

  it('keeps the protocol, the port, and the path of the control endpoint', () => {
    const targets = derivePlaneEndpoints('https://api.example.com:8443/graphql', 'myapp');

    expect(targets.app.endpoint).toBe('https://api-myapp.example.com:8443/graphql');
    expect(targets.storage.endpoint).toBe('https://storage-myapp.example.com:8443/graphql');
  });

  it('never copies userinfo, query or fragment of the control endpoint into a target', () => {
    const targets = derivePlaneEndpoints('http://user:secret@api.example.com/graphql?token=abc#frag', 'myapp');

    for (const target of Object.values(targets)) {
      expect(target.endpoint).not.toContain('user');
      expect(target.endpoint).not.toContain('secret');
      expect(target.endpoint).not.toContain('token');
      expect(target.endpoint).not.toContain('#');
    }
    expect(targets.app.endpoint).toBe('http://api-myapp.example.com/graphql');
  });

  it('throws when the api endpoint is not a URL', () => {
    expect(() => derivePlaneEndpoints('not a url', 'myapp')).toThrow();
  });

  it('refuses a host that takes no per-database vhost instead of returning the control endpoint as a plane', () => {
    expect(() => derivePlaneEndpoints('http://127.0.0.1:3000/graphql', 'myapp')).toThrow(/takes no per-database vhost/);
  });

  it('keeps a control endpoint that already carries the database vhost', () => {
    expect(derivePlaneEndpoints('http://api-myapp.localhost/graphql', 'myapp').app.endpoint).toBe('http://api-myapp.localhost/graphql');
  });
});

describe('readAppEndpoints', () => {
  const ENTRY = appEntry(DATABASE_ID, 'myapp', undefined, derivePlaneEndpoints('http://api.localhost/graphql', 'myapp'));

  it('keeps the project-endpoint call shape Constructive Desktop uses', async () => {
    const getApp = jest.fn((_network: string, query: { id?: string; name?: string }) =>
      query.id === DATABASE_ID ? { app: ENTRY, location: 'contexts/localnet.json' } : null,
    );
    const store: HostEndpointStore = { upsertApp: () => {}, removeApp: () => {}, listApps: () => [ENTRY], getApp };

    const result = await readAppEndpoints('/project', 'localnet', store, { binding: { id: DATABASE_ID } });

    if (result.kind !== 'ok') throw new Error(result.failure.message);
    expect(result.value.context.targets.app.endpoint).toBe('http://api-myapp.localhost/graphql');
    expect(getApp).toHaveBeenCalledWith('localnet', { id: DATABASE_ID });
  });
});

describe('get_endpoints', () => {
  let cwd: string;
  const ENTRY = appEntry(DATABASE_ID, 'myapp', undefined, derivePlaneEndpoints('http://api.localhost/graphql', 'myapp'));
  const storeOf = (overrides: Partial<HostEndpointStore> = {}): HostEndpointStore => ({
    upsertApp: () => {},
    removeApp: () => {},
    listApps: () => [ENTRY],
    getApp: (_network, query) =>
      (query.id === ENTRY.id || query.name === ENTRY.name) ? { app: ENTRY, location: 'contexts/localnet.json' } : null,
    ...overrides,
  });

  const host = (store: HostEndpointStore | null = storeOf(), network: string | null = 'localnet') =>
    configureHost({
      account: () => null,
      backendConfig: () => ({ apiEndpoint: 'http://api.localhost/graphql' }),
      endpointNetwork: () => network,
      projectStore: () => memoryProjectStore(),
      ...(store ? { endpointStore: () => store } : {}),
    });

  beforeEach(() => {
    cwd = mkdtempSync(path.join(os.tmpdir(), 'db-tools-endpoints-'));
    writeBinding(cwd, { database: { id: DATABASE_ID, name: 'myapp' } } as never);
    host();
  });

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it('lists every target without a filter', async () => {
    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(true);
    expect(result.details.endpoints).toHaveLength(4);
    expect(result.details.network).toBe('localnet');
    expect(result.details.location).toBe('contexts/localnet.json');
  });

  it('filters by a tag, a bare tag key, a name and a kind', async () => {
    const byTag = await getEndpointsTool.execute({ tags: ['role:data'] }, { cwd });
    const byKey = await getEndpointsTool.execute({ tags: ['role'] }, { cwd });
    const byName = await getEndpointsTool.execute({ name: 'auth' }, { cwd });
    const byAny = await getEndpointsTool.execute({ anyTags: ['role:admin', 'role:storage'] }, { cwd });

    expect(byTag.details.endpoints?.map((target) => target.name)).toEqual(['app']);
    expect(byKey.details.endpoints).toHaveLength(4);
    expect(byName.details.endpoints?.map((target) => target.name)).toEqual(['auth']);
    expect(byAny.details.endpoints?.map((target) => target.name)).toEqual(['admin', 'storage']);
    const byKind = await getEndpointsTool.execute({ kind: 'graphql' }, { cwd });
    expect(byKind.details.endpoints).toHaveLength(4);
  });

  it('answers an empty list with its line when nothing matches', async () => {
    const result = await getEndpointsTool.execute({ tags: ['role:nothing'] }, { cwd });

    expect(result.details.success).toBe(true);
    expect(result.details.endpoints).toEqual([]);
    expect(result.content[0]).toEqual({ type: 'text', text: 'No endpoint matches this query.' });
  });

  it('fails not-bound when the directory has no binding', async () => {
    rmSync(path.join(cwd, '.constructive'), { recursive: true, force: true });

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({
      code: 'not-bound',
      message: 'This directory is not bound to a database yet (no project id in .constructive/project.json).',
      hint: 'Create or bind a database for this directory (the person approves it), then retry.',
    });
  });

  it('fails not-bound when the chosen network has no app for the binding', async () => {
    host(storeOf({ getApp: () => null }));

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({ code: 'not-bound', message: 'No app is stored for 019a1d47-5c2e-7a1b-8f00-112233445566 in the localnet network context.' });
  });

  it('adds the rebind hint when the stored app entry is invalid', async () => {
    host(storeOf({
      getApp: () => {
        throw new Error('The app entry in contexts/localnet.json is not valid: endpoints is not a non-empty list.');
      },
    }));

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({
      code: 'failed',
      message: 'The app entry in contexts/localnet.json is not valid: endpoints is not a non-empty list.',
      hint: 'Call provision_database to bind the database again.',
    });
  });

  it('reads another app by name from the chosen network', async () => {
    const other = appEntry('d0000000-0000-4000-8000-000000000002', 'other', undefined, derivePlaneEndpoints('http://api.localhost/graphql', 'other'));
    const getApp = jest.fn((_network: string, query: { id?: string; name?: string }) =>
      query.name === 'other' ? { app: other, location: 'contexts/localnet.json' } : null,
    );
    host({ upsertApp: () => {}, removeApp: () => {}, listApps: () => [], getApp });

    const result = await getEndpointsTool.execute({ app: 'other' }, { cwd });

    expect(result.details.success).toBe(true);
    expect(result.details.endpoints?.find((target) => target.name === 'app')?.endpoint).toBe('http://api-other.localhost/graphql');
    expect(getApp).toHaveBeenCalledWith('localnet', { name: 'other' });
  });

  it('reads an explicitly selected app even when the project binding is malformed', async () => {
    const other = appEntry('d0000000-0000-4000-8000-000000000002', 'other', undefined, derivePlaneEndpoints('http://api.localhost/graphql', 'other'));
    writeBinding(cwd, { database: { id: 'not a database id', name: 'myapp' } } as never);
    host({ upsertApp: () => {}, removeApp: () => {}, listApps: () => [], getApp: (_network, query) => (query.name === 'other' ? { app: other, location: 'contexts/localnet.json' } : null) });

    const result = await getEndpointsTool.execute({ app: 'other' }, { cwd });

    expect(result.details.success).toBe(true);
    expect(result.details.endpoints?.find((target) => target.name === 'app')?.endpoint).toBe('http://api-other.localhost/graphql');
  });

  it('fails when the named app is not stored', async () => {
    const result = await getEndpointsTool.execute({ app: 'other' }, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({ code: 'not-bound', message: 'No app named other is stored in the localnet network context.' });
  });

  it('reads the bound database by id when the binding carries no name', async () => {
    writeBinding(cwd, { database: { id: DATABASE_ID } } as never);
    const getApp = jest.fn(() => ({ app: ENTRY, location: 'contexts/localnet.json' }));
    host({ upsertApp: () => {}, removeApp: () => {}, listApps: () => [], getApp });

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(true);
    expect(getApp).toHaveBeenCalledWith('localnet', { id: DATABASE_ID });
  });

  it('fails when the host has no shared store', async () => {
    host(null);

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure?.message).toContain('no shared store for app endpoints');
  });

  it('fails with its own message when no network context is chosen', async () => {
    host(storeOf(), null);

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure?.message).toBe(
      'No network context is chosen, so the app context of the bound database cannot be read. Choose a backend context, or pass a network name.',
    );
  });

  it('fails hard when the project has no database on the network the input names', async () => {
    const getApp = jest.fn((): null => null);
    host({ ...storeOf(), getApp });

    const result = await getEndpointsTool.execute({ network: 'devnet' }, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({
      code: 'not-bound',
      message: expect.stringContaining('has no database for the "devnet" network'),
    });
    expect(getApp).not.toHaveBeenCalled();
  });

  it('refuses a network that would name a path, before reading the store', async () => {
    const getApp = jest.fn((): null => null);
    host({ ...storeOf(), getApp });

    const result = await getEndpointsTool.execute({ network: '../other' }, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({ code: 'invalid-input' });
    expect(result.failure?.message).toContain('is not a valid context name');
    expect(getApp).not.toHaveBeenCalled();
  });

  it('keeps writes made through one memory store visible through the next accessor', () => {
    const apps = [ENTRY];
    memoryEndpointStore(apps).upsertApp('localnet', appEntry('d0000000-0000-4000-8000-000000000002', 'other', undefined, derivePlaneEndpoints('http://api.localhost/graphql', 'other')));

    expect(memoryEndpointStore(apps).getApp('localnet', { name: 'other' })?.app.name).toBe('other');
    memoryEndpointStore(apps).removeApp('localnet', ENTRY.id);
    expect(memoryEndpointStore(apps).getApp('localnet', { id: ENTRY.id })).toBeNull();
  });
});

describe('endpointContextFromApp', () => {
  it('builds the target map a build reads, named for the network', () => {
    const targets: EndpointTargets = derivePlaneEndpoints('http://api.localhost/graphql', 'myapp');
    const entry = appEntry(DATABASE_ID, 'myapp', undefined, targets);
    const context = endpointContextFromApp(entry, 'localnet');

    expect(context.name).toBe('localnet');
    expect(context.metadata).toEqual({ databaseName: 'myapp' });
    expect(context.targets.auth.endpoint).toBe('http://auth-myapp.localhost/graphql');
  });

  it('refuses an entry that lacks a target the app reads', () => {
    const entry = appEntry(DATABASE_ID, 'myapp', undefined, derivePlaneEndpoints('http://api.localhost/graphql', 'myapp'));
    entry.endpoints = entry.endpoints.filter((endpoint) => endpoint.name !== 'storage');

    expect(() => endpointContextFromApp(entry, 'localnet')).toThrow(/has no storage endpoint/);
  });
});

describe('contextNameError', () => {
  it.each(['localnet', 'devnet', 'a.b-c_d', '0'])('accepts %s', (name) => {
    expect(contextNameError(name)).toBeNull();
  });

  it.each(['', '.', '..', 'a/b', 'a\\b', 'a\0b'])('refuses %j', (name) => {
    expect(contextNameError(name)).toContain('is not a valid context name');
  });
});

describe('endpointsCacheFromApp', () => {
  const entry = appEntry(DATABASE_ID, 'myapp', undefined, derivePlaneEndpoints('http://api.localhost/graphql', 'myapp'));

  it('writes the binding metadata the template cache reader accepts', () => {
    const cache = endpointsCacheFromApp(entry, 'localnet');

    expect(cache.name).toBe('localnet');
    expect(cache.endpoint).toBe('http://api-myapp.localhost/graphql');
    expect(cache.metadata).toEqual({ databaseId: DATABASE_ID, network: 'localnet' });
    expect(Object.keys(cache.targets).sort()).toEqual(['admin', 'app', 'auth', 'storage']);
  });

  it('refuses an entry that lacks a target the app reads', () => {
    const incomplete = appEntry(DATABASE_ID, 'myapp', undefined, derivePlaneEndpoints('http://api.localhost/graphql', 'myapp'));
    incomplete.endpoints = incomplete.endpoints.filter((endpoint) => endpoint.name !== 'admin');

    expect(() => endpointsCacheFromApp(incomplete, 'localnet')).toThrow(/has no admin endpoint/);
  });
});

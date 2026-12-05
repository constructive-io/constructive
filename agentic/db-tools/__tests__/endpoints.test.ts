import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { configureHost } from '../src/host';
import { appEntry, derivePlaneEndpoints, endpointContext, endpointEnvironment, endpointsFile, writeEndpointContextAtomic } from '../src/run-codegen/endpoints';
import { getEndpointsTool } from '../src/tools/get-endpoints';
import { DATABASE_ID, writeBinding } from './fake-backend';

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

describe('endpointEnvironment and endpointsFile', () => {
  it.each([
    ['http://api.localhost/graphql', 'local'],
    ['http://api.localhost:3000/graphql', 'local'],
    ['http://127.0.0.1:4000/graphql', 'local'],
    ['https://api.launchql.dev/graphql', 'prod'],
    ['https://api.staging.launchql.dev/graphql', 'staging.launchql.dev'],
    ['https://api.constructive.io/graphql', 'constructive.io'],
    ['https://api.staging.constructive.io/graphql', 'staging.constructive.io'],
  ])('%s is the environment %s', (endpoint, environment) => {
    expect(endpointEnvironment(endpoint)).toBe(environment);
    expect(endpointsFile(environment)).toBe(`.constructive/endpoints/${environment}.json`);
  });

  it('a host-supplied environment name always wins over the endpoint host', () => {
    expect(endpointEnvironment('http://api.localhost/graphql', 'local')).toBe('local');
    expect(endpointEnvironment('https://api.constructive.io/graphql', 'prod')).toBe('prod');
    expect(endpointEnvironment('http://api.localhost/graphql', 'staging')).toBe('staging');
  });

  it('lower-cases a host-supplied name, the form the store and the endpoints file use', () => {
    expect(endpointEnvironment('http://api.localhost/graphql', 'QA')).toBe('qa');
    expect(endpointEnvironment('https://api.constructive.io/graphql', 'Prod')).toBe('prod');
  });
});

describe('writeEndpointContextAtomic', () => {
  const context = endpointContext('local', 'myapp', derivePlaneEndpoints('http://api.localhost/graphql', 'myapp'));

  it('refuses to write through a link that leaves the project', async () => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'db-tools-endpoints-write-'));
    const outside = mkdtempSync(path.join(os.tmpdir(), 'db-tools-endpoints-outside-'));
    try {
      mkdirSync(path.join(cwd, 'packages', 'app'), { recursive: true });
      symlinkSync(outside, path.join(cwd, 'packages', 'app', '.constructive'));

      await expect(writeEndpointContextAtomic(path.join(cwd, 'packages', 'app'), context, cwd)).rejects.toThrow(/links outside the project/);
      expect(existsSync(path.join(outside, 'endpoints', 'local.json'))).toBe(false);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('refuses to write when packages/app itself links out of the project', async () => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'db-tools-endpoints-write-'));
    const outside = mkdtempSync(path.join(os.tmpdir(), 'db-tools-endpoints-outside-'));
    try {
      mkdirSync(path.join(cwd, 'packages'), { recursive: true });
      symlinkSync(outside, path.join(cwd, 'packages', 'app'));

      await expect(writeEndpointContextAtomic(path.join(cwd, 'packages', 'app'), context, cwd)).rejects.toThrow(/links outside the project/);
      expect(existsSync(path.join(outside, '.constructive', 'endpoints', 'local.json'))).toBe(false);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe('get_endpoints', () => {
  let cwd: string;
  const CONTEXT = {
    name: 'local',
    endpoint: 'http://api-myapp.localhost/graphql',
    targets: {
      app: { endpoint: 'http://api-myapp.localhost/graphql', kind: 'graphql', tags: ['role:data', 'sdk:app'] },
      auth: { endpoint: 'http://auth-myapp.localhost/graphql', kind: 'graphql', tags: ['role:auth', 'sdk:auth'] },
      admin: { endpoint: 'http://admin-myapp.localhost/graphql', kind: 'graphql', tags: ['role:admin', 'sdk:admin'] },
      storage: { endpoint: 'http://storage-myapp.localhost/graphql', kind: 'graphql', tags: ['role:storage'] },
    },
    metadata: { databaseName: 'myapp' },
  };

  const writeContext = (content: unknown = CONTEXT) => {
    const file = path.join(cwd, 'packages', 'app', '.constructive', 'endpoints', 'local.json');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  };

  beforeEach(() => {
    cwd = mkdtempSync(path.join(os.tmpdir(), 'db-tools-endpoints-'));
    configureHost({
      account: () => null,
      backendConfig: () => ({ apiEndpoint: 'http://api.localhost/graphql' }),
    });
    writeBinding(cwd, { database: { id: DATABASE_ID, name: 'myapp' } } as never);
    writeContext();
  });

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it('lists every target without a filter', async () => {
    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(true);
    expect(result.details.endpoints).toHaveLength(4);
    expect(result.details.environment).toBe('local');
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

  it('fails not-bound with the rebind hint when the file is missing', async () => {
    rmSync(path.join(cwd, 'packages', 'app'), { recursive: true, force: true });

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({
      code: 'not-bound',
      message: 'No endpoints file for local in packages/app.',
      hint: 'Call provision_database to bind the database again.',
    });
  });

  it('fails not-bound for an unbound directory that still holds an endpoints file', async () => {
    rmSync(path.join(cwd, '.constructive', 'project.json'));

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({
      code: 'not-bound',
      message: 'This directory is not bound to a database.',
      hint: 'Call provision_database to bind the database again.',
    });
  });

  it('fails with the file and the reason when the file does not parse', async () => {
    writeContext('{ not json');

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure?.message).toContain('.constructive/endpoints/local.json');
    expect(result.failure?.message).toMatch(/does not parse/);
  });

  it('fails with the file and the reason when a target is not of its shape', async () => {
    writeContext({ ...CONTEXT, targets: { app: { kind: 'graphql' } } });

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure?.message).toContain('targets.app.endpoint is not a string');
  });

  it('honors an explicit env over the backend one', async () => {
    const result = await getEndpointsTool.execute({ env: 'constructive.io' }, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure?.message).toContain('No endpoints file for constructive.io');
  });

  it('the host-supplied environment name wins over the endpoint host', async () => {
    configureHost({
      account: () => null,
      backendConfig: () => ({ apiEndpoint: 'http://api.localhost/graphql', environment: 'prod' }),
    });

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure?.message).toContain('No endpoints file for prod');
  });

  it('refuses a file written for another database instead of serving the old one', async () => {
    writeBinding(cwd, { database: { id: 'd0000000-0000-4000-8000-000000000001', name: 'renamed' } } as never);

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({
      code: 'not-bound',
      hint: 'Call provision_database to bind the database again.',
    });
    expect(result.failure?.message).toContain('is for database myapp');
    expect(result.failure?.message).toContain('renamed');
  });

  it('serves the file when the binding names the same database', async () => {
    writeBinding(cwd, { database: { id: 'd0000000-0000-4000-8000-000000000001', name: 'myapp' } } as never);

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(true);
    expect(result.details.endpoints).toHaveLength(4);
  });

  it('serves the app entry of the chosen network before the project file', async () => {
    writeBinding(cwd, { database: { id: DATABASE_ID, name: 'myapp' } } as never);
    const targets = derivePlaneEndpoints('http://api.localhost/graphql', 'myapp');
    targets.app.endpoint = 'http://api-myapp.localhost:3999/graphql';
    const entry = appEntry(DATABASE_ID, 'myapp', undefined, targets);
    configureHost({
      account: () => null,
      backendConfig: () => ({ apiEndpoint: 'http://api.localhost/graphql' }),
      endpointNetwork: () => 'localnet',
      endpointStore: () => ({
        upsertApp: () => {},
        removeApp: () => {},
        listApps: () => [entry],
        getApp: () => ({ app: entry, location: 'contexts/localnet.json' }),
      }),
    });

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(true);
    expect(result.details.file).toBe('contexts/localnet.json');
    expect(result.details.endpoints?.find((target) => target.name === 'app')?.endpoint).toBe(targets.app.endpoint);
  });

  it('reads another app by name from the chosen network', async () => {
    writeBinding(cwd, { database: { id: DATABASE_ID, name: 'myapp' } } as never);
    const other = appEntry('d0000000-0000-4000-8000-000000000002', 'other', undefined, derivePlaneEndpoints('http://api.localhost/graphql', 'other'));
    const getApp = jest.fn((_network: string, query: { id?: string; name?: string }) =>
      query.name === 'other' ? { app: other, location: 'contexts/localnet.json' } : null,
    );
    configureHost({
      account: () => null,
      backendConfig: () => ({ apiEndpoint: 'http://api.localhost/graphql' }),
      endpointNetwork: () => 'localnet',
      endpointStore: () => ({ upsertApp: () => {}, removeApp: () => {}, listApps: () => [other], getApp }),
    });

    const result = await getEndpointsTool.execute({ app: 'other' }, { cwd });

    expect(result.details.success).toBe(true);
    expect(result.details.endpoints?.find((target) => target.name === 'app')?.endpoint).toBe('http://api-other.localhost/graphql');
    expect(getApp).toHaveBeenCalledWith('localnet', { name: 'other' });
  });

  it('does not fall back to the project file when the chosen network has no app', async () => {
    writeBinding(cwd, { database: { id: DATABASE_ID, name: 'myapp' } } as never);
    configureHost({
      account: () => null,
      backendConfig: () => ({ apiEndpoint: 'http://api.localhost/graphql' }),
      endpointNetwork: () => 'localnet',
      endpointStore: () => ({ upsertApp: () => {}, removeApp: () => {}, listApps: () => [], getApp: () => null }),
    });

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({ code: 'not-bound', message: 'No app is stored for myapp in the localnet network context.' });
  });

  it('adds the rebind hint when the stored app entry is invalid', async () => {
    writeBinding(cwd, { database: { id: DATABASE_ID, name: 'myapp' } } as never);
    configureHost({
      account: () => null,
      backendConfig: () => ({ apiEndpoint: 'http://api.localhost/graphql' }),
      endpointNetwork: () => 'localnet',
      endpointStore: () => ({
        upsertApp: () => {},
        removeApp: () => {},
        listApps: () => [],
        getApp: () => {
          throw new Error('The app entry in contexts/localnet.json is not valid: endpoints is not a non-empty list.');
        },
      }),
    });

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({
      code: 'failed',
      message: 'The app entry in contexts/localnet.json is not valid: endpoints is not a non-empty list.',
      hint: 'Call provision_database to bind the database again.',
    });
  });

  it('reads the bound database by id when the binding carries no name', async () => {
    writeBinding(cwd, { database: { id: DATABASE_ID } } as never);
    const entry = appEntry(DATABASE_ID, 'myapp', undefined, derivePlaneEndpoints('http://api.localhost/graphql', 'myapp'));
    const getApp = jest.fn(() => ({ app: entry, location: 'contexts/localnet.json' }));
    configureHost({
      account: () => null,
      backendConfig: () => ({ apiEndpoint: 'http://api.localhost/graphql' }),
      endpointNetwork: () => 'localnet',
      endpointStore: () => ({ upsertApp: () => {}, removeApp: () => {}, listApps: () => [entry], getApp }),
    });

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(true);
    expect(getApp).toHaveBeenCalledWith('localnet', { id: DATABASE_ID });
  });

  it('refuses to read another app without the shared store', async () => {
    const result = await getEndpointsTool.execute({ app: 'other' }, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure?.message).toContain('needs the shared store');
  });
});

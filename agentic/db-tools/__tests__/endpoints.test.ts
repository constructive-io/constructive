import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { configureHost } from '../src/host';
import { endpointEnvironment, endpointsFile, type EndpointRouteRow, targetsFromRows } from '../src/run-codegen/endpoints';
import { getEndpointsTool } from '../src/tools/get-endpoints';

const row = (api: string, over: Partial<EndpointRouteRow> = {}): EndpointRouteRow => ({
  path: '/',
  priority: 0,
  isActive: true,
  targetApi: { name: api, isPublished: true },
  domain: { hostname: `${api}-myapp.localhost` },
  ...over,
});

describe('targetsFromRows', () => {
  it('maps the live API names to the file targets, with /graphql under the route path', () => {
    const targets = targetsFromRows([row('api'), row('auth'), row('admin'), row('storage'), row('config'), row('usage')], 'http://api.localhost/graphql');

    expect(targets).toEqual({
      app: { endpoint: 'http://api-myapp.localhost/graphql', kind: 'graphql', tags: ['role:data', 'sdk:app'] },
      auth: { endpoint: 'http://auth-myapp.localhost/graphql', kind: 'graphql', tags: ['role:auth', 'sdk:auth'] },
      admin: { endpoint: 'http://admin-myapp.localhost/graphql', kind: 'graphql', tags: ['role:admin', 'sdk:admin'] },
      storage: { endpoint: 'http://storage-myapp.localhost/graphql', kind: 'graphql', tags: ['role:storage'] },
    });
  });

  it('keeps inactive routes and unpublished APIs out, and the highest priority route wins', () => {
    const targets = targetsFromRows([
      row('api', { isActive: false, domain: { hostname: 'api-stale.localhost' } }),
      row('auth', { targetApi: { name: 'auth', isPublished: false }, domain: { hostname: 'auth-stale.localhost' } }),
      row('api', { priority: 1 }),
      row('auth'),
    ], 'http://api.localhost/graphql');

    expect(targets.app?.endpoint).toBe('http://api-myapp.localhost/graphql');
    expect(targets.auth?.endpoint).toBe('http://auth-myapp.localhost/graphql');
    expect(JSON.stringify(targets)).not.toContain('stale');
  });

  it('takes the protocol of the control endpoint and appends /graphql under a non-root route path', () => {
    const targets = targetsFromRows([row('api', { path: '/data' })], 'https://api.example.com/graphql');

    expect(targets.app?.endpoint).toBe('https://api-myapp.localhost/data/graphql');
  });
});

describe('endpointEnvironment and endpointsFile', () => {
  it.each([
    ['http://api.localhost/graphql', 'local'],
    ['http://api.localhost:3000/graphql', 'local'],
    ['https://api.constructive.io/graphql', 'constructive.io'],
    ['https://api.staging.constructive.io/graphql', 'staging.constructive.io'],
  ])('%s is the environment %s', (endpoint, environment) => {
    expect(endpointEnvironment(endpoint)).toBe(environment);
    expect(endpointsFile(environment)).toBe(`.constructive/endpoints/${environment}.json`);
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
});

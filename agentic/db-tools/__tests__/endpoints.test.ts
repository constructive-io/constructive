import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { configureHost, type ToolsHost } from '../src/host';
import type { ProjectApi } from '../src/project-store';
import {
  contextNameError,
  endpointContextFromApi,
  endpointsCacheFromApi,
  endpointsFromApiRows,
  projectApiEntry,
} from '../src/run-codegen/endpoints';
import { getEndpointsTool } from '../src/tools/get-endpoints';
import {
  clearProjects, DATABASE_ID, memoryProjectStore, PUBLISHED_ADMIN_ENDPOINT, PUBLISHED_AUTH_ENDPOINT,
  PUBLISHED_DATA_ENDPOINT, PUBLISHED_STORAGE_ENDPOINT, publishedApiRows, storedApi, writeBinding, writeEndpointsFile,
} from './fake-backend';

describe('endpointsFromApiRows', () => {
  it('maps published API names to app targets without changing the service URLs', () => {
    expect(endpointsFromApiRows(publishedApiRows(), 'myapp')).toEqual({
      app: { endpoint: PUBLISHED_DATA_ENDPOINT, kind: 'graphql', tags: ['role:data', 'sdk:app'] },
      auth: { endpoint: PUBLISHED_AUTH_ENDPOINT, kind: 'graphql', tags: ['role:auth', 'sdk:auth'] },
      admin: { endpoint: PUBLISHED_ADMIN_ENDPOINT, kind: 'graphql', tags: ['role:admin', 'sdk:admin'] },
      storage: { endpoint: PUBLISHED_STORAGE_ENDPOINT, kind: 'graphql', tags: ['role:storage'] },
    });
  });

  it('names all required endpoints when none are published', () => {
    expect(() => endpointsFromApiRows([], 'myapp')).toThrow('myapp has no published app, auth, admin, storage endpoint');
  });

  it('refuses an unsafe serviceUrl instead of rewriting it', () => {
    expect(() => endpointsFromApiRows(publishedApiRows('http://user:secret@example.test/query?token=abc#frag'), 'myapp'))
      .toThrow('unsafe serviceUrl for its api API');
  });

  it('refuses ambiguous published API rows', () => {
    const rows = publishedApiRows();
    expect(() => endpointsFromApiRows([...rows, rows[0]], 'myapp')).toThrow('multiple published api APIs');
  });

  it('prefers api to app when both are published, regardless of row ordering', () => {
    const app = { name: 'app', serviceUrl: 'https://app.example.test/data' };
    const rows = publishedApiRows();
    expect(endpointsFromApiRows([app, ...rows], 'myapp').app.endpoint).toBe(PUBLISHED_DATA_ENDPOINT);
    expect(endpointsFromApiRows([...rows, app], 'myapp').app.endpoint).toBe(PUBLISHED_DATA_ENDPOINT);
    expect(endpointsFromApiRows([app, ...rows.slice(1)], 'myapp').app.endpoint).toBe(app.serviceUrl);
    expect(() => endpointsFromApiRows([...rows, app, app], 'myapp')).toThrow('multiple published app APIs');
  });

  it('retains other named service URLs without requiring optional URLs that are not published yet', () => {
    const reports = 'https://billing.example.test/reports';
    const targets = endpointsFromApiRows([
      ...publishedApiRows(),
      { name: 'reports', serviceUrl: reports },
      { name: 'usage', serviceUrl: null },
    ], 'myapp');
    const api = projectApiEntry('localnet', DATABASE_ID, 'myapp', targets);

    expect(endpointContextFromApi(api).targets.reports?.endpoint).toBe(reports);
    expect(api.endpoints.some(({ name }) => name === 'usage')).toBe(false);
  });

  it('refuses an unsafe URL on an optional published API', () => {
    expect(() => endpointsFromApiRows([...publishedApiRows(), { name: 'usage', serviceUrl: 'file:///tmp/usage' }], 'myapp'))
      .toThrow('unsafe serviceUrl for its usage API');
  });
});

describe('the entry a database is stored as', () => {
  it('carries the four published endpoints', () => {
    const api = projectApiEntry('localnet', DATABASE_ID, 'myapp', endpointsFromApiRows(publishedApiRows(), 'myapp'));

    expect(api).toEqual({
      network: 'localnet',
      app: DATABASE_ID,
      name: 'myapp',
      endpoints: [
        { name: 'app', kind: 'graphql', url: PUBLISHED_DATA_ENDPOINT, tags: ['role:data', 'sdk:app'] },
        { name: 'auth', kind: 'graphql', url: PUBLISHED_AUTH_ENDPOINT, tags: ['role:auth', 'sdk:auth'] },
        { name: 'admin', kind: 'graphql', url: PUBLISHED_ADMIN_ENDPOINT, tags: ['role:admin', 'sdk:admin'] },
        { name: 'storage', kind: 'graphql', url: PUBLISHED_STORAGE_ENDPOINT, tags: ['role:storage'] },
      ],
    });
  });
});

describe('get_endpoints', () => {
  let cwd: string;

  const base = (extra: Partial<ToolsHost> = {}): ToolsHost => ({
    account: () => null,
    backendConfig: () => ({ apiEndpoint: 'http://api.localhost/graphql' }),
    endpointNetwork: () => 'localnet',
    projectStore: () => memoryProjectStore(),
    ...extra,
  });

  const host = (extra: Partial<ToolsHost> = {}) => configureHost(base(extra));

  beforeEach(() => {
    clearProjects();
    cwd = mkdtempSync(path.join(os.tmpdir(), 'db-tools-endpoints-'));
    writeBinding(cwd, { database: { id: DATABASE_ID, name: 'myapp' } });
    writeEndpointsFile(cwd, 'http://api-myapp.localhost:3000/graphql', 'myapp', DATABASE_ID);
    host();
  });

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it('lists every endpoint the entry embeds, without a filter', async () => {
    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(true);
    expect(result.details.endpoints).toHaveLength(4);
    expect(result.details.network).toBe('localnet');
    expect(result.details.location).toContain('projects.json');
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

  it('fails not-bound when the directory has no binding, naming the folder it read, since a command acts on the folder it runs in', async () => {
    rmSync(path.join(cwd, '.constructive'), { recursive: true, force: true });

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({
      code: 'not-bound',
      message: `No database is linked to ${cwd}: it has no project id in .constructive/project.json.`,
      hint: 'A command acts on the database linked to the folder it runs in, so run it in the folder of the project, or link this folder to a database (the person approves it), then retry.',
    });
  });

  it('fails not-bound when the chosen network has no database in the project entry', async () => {
    const projectId = (JSON.parse(readFileSync(path.join(cwd, '.constructive', 'project.json'), 'utf8')) as { id: string }).id;
    memoryProjectStore().upsertProject(projectId, {
      apis: [{ network: 'devnet', app: DATABASE_ID, name: 'myapp', endpoints: [] }],
    });
    host();

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({
      code: 'not-bound',
      message: expect.stringContaining('has no database for the "localnet" network'),
    });
  });

  it('reads another database by name from the project entries', async () => {
    const other: ProjectApi = storedApi('http://api-other.localhost:3000/graphql', 'other', 'd0000000-0000-4000-8000-000000000002');
    memoryProjectStore().upsertProject('project-other', {
      name: 'other-project',
      apis: [other],
      scope: { userId: 'ME', network: 'localnet' },
      createdAt: 0,
    });
    host();

    const result = await getEndpointsTool.execute({ app: 'other' }, { cwd });

    expect(result.details.success).toBe(true);
    expect(result.details.endpoints?.find((target) => target.name === 'app')?.endpoint).toBe('http://api-other.localhost:3000/graphql');
  });

  it('reads an explicitly selected database by id even when the project binding is malformed', async () => {
    const other: ProjectApi = storedApi('http://api-other.localhost:3000/graphql', 'other', 'd0000000-0000-4000-8000-000000000002');
    memoryProjectStore().upsertProject('project-other', {
      name: 'other-project',
      apis: [other],
      scope: { userId: 'ME', network: 'localnet' },
      createdAt: 0,
    });
    writeBinding(cwd, { id: 'not a project id', database: { id: 'not a database id', name: 'myapp' } } as never);
    host();

    const result = await getEndpointsTool.execute({ app: 'd0000000-0000-4000-8000-000000000002' }, { cwd });

    expect(result.details.success).toBe(true);
    expect(result.details.endpoints?.find((target) => target.name === 'app')?.endpoint).toBe('http://api-other.localhost:3000/graphql');
  });

  it('fails when the named database is not stored', async () => {
    const result = await getEndpointsTool.execute({ app: 'other' }, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({ code: 'not-bound', message: 'No app named or with the ID other is stored for the localnet network.' });
  });

  it('fails when the host has no shared project store', async () => {
    configureHost(base({ projectStore: undefined }));

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure?.message).toContain('no shared project store');
  });

  it('fails with its own message when no network context is chosen', async () => {
    configureHost(base({ endpointNetwork: () => null }));

    const result = await getEndpointsTool.execute({}, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure?.message).toBe(
      'No network context is chosen, so the endpoints of the bound database cannot be read. Choose a backend context, or pass a network name.',
    );
  });

  it('fails hard when the project has no database on the network the input names', async () => {
    const result = await getEndpointsTool.execute({ network: 'devnet' }, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({
      code: 'not-bound',
      message: expect.stringContaining('has no database for the "devnet" network'),
    });
  });

  it('refuses a network that would name a path, before reading the store', async () => {
    const result = await getEndpointsTool.execute({ network: '../other' }, { cwd });

    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({ code: 'invalid-input' });
    expect(result.failure?.message).toContain('is not a valid context name');
  });
});

describe('endpointContextFromApi', () => {
  const api: ProjectApi = projectApiEntry('localnet', DATABASE_ID, 'myapp', endpointsFromApiRows(publishedApiRows(), 'myapp'));

  it('builds the target map a build reads, named for the network', () => {
    const context = endpointContextFromApi(api, 'localnet');

    expect(context.name).toBe('localnet');
    expect(context.metadata).toEqual({ databaseName: 'myapp' });
    expect(context.targets.auth.endpoint).toBe(PUBLISHED_AUTH_ENDPOINT);
  });

  it('refuses an entry that lacks a target the app reads', () => {
    const incomplete: ProjectApi = { ...api, endpoints: api.endpoints.filter((endpoint) => endpoint.name !== 'storage') };

    expect(() => endpointContextFromApi(incomplete, 'localnet')).toThrow(/has no storage endpoint/);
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

describe('endpointsCacheFromApi', () => {
  const api: ProjectApi = projectApiEntry('localnet', DATABASE_ID, 'myapp', endpointsFromApiRows(publishedApiRows(), 'myapp'));

  it('writes the binding metadata the template cache reader accepts', () => {
    const cache = endpointsCacheFromApi(api, 'localnet');

    expect(cache.name).toBe('localnet');
    expect(cache.endpoint).toBe(PUBLISHED_DATA_ENDPOINT);
    expect(cache.metadata).toEqual({ databaseId: DATABASE_ID, network: 'localnet' });
    expect(Object.keys(cache.targets).sort()).toEqual(['admin', 'app', 'auth', 'storage']);
  });

  it('refuses an entry that lacks a target the app reads', () => {
    const incomplete: ProjectApi = { ...api, endpoints: api.endpoints.filter((endpoint) => endpoint.name !== 'admin') };

    expect(() => endpointsCacheFromApi(incomplete, 'localnet')).toThrow(/has no admin endpoint/);
  });
});

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The network boundary: requestDatabase on the api client, the ticket read and
// the lookup by name on the modules client, and the ownership probe.
const mockRequestDatabase = jest.fn();
const mockFindTicket = jest.fn();
const mockListOwn = jest.fn();

jest.mock('@constructive-io/sdk', () => ({
  api: {
    FetchAdapter: jest.fn(),
    createClient: () => ({
      api: { findMany: () => ({ unwrap: async () => ({ apis: { nodes: publishedApiRows() } }) }) },
      mutation: { requestDatabase: (...args: unknown[]) => ({ unwrap: () => mockRequestDatabase(...args) }) },
    }),
  },
  modules: {
    createClient: () => ({
      databaseProvisionModule: {
        findOne: (args: { id: string }) => ({ unwrap: () => mockFindTicket(args.id) }),
        findMany: (args: unknown) => ({ unwrap: () => mockListOwn(args) }),
      },
    }),
  },
}));
jest.mock('../src/db-probe', () => ({
  ...jest.requireActual('../src/db-probe'),
  probeDatabase: jest.fn(),
  awaitTenantEndpoints: jest.fn(),
}));

import type { RunCommand } from '../src/app-workspace';
import { awaitTenantEndpoints, probeDatabase } from '../src/db-probe';
import { configureHost } from '../src/host';
import type { ProjectFile } from '../src/project-file';
import { createProvisionDatabaseTool, createReplaceDatabaseTool } from '../src/tools/provision-database';
import { memoryProjectStore, publishedApiRows, testEndpointHost } from './fake-backend';
import { writeBinding } from './fake-backend';

const mockProbe = probeDatabase as jest.MockedFunction<typeof probeDatabase>;
const mockAwaitTenantEndpoints = awaitTenantEndpoints as jest.MockedFunction<typeof awaitTenantEndpoints>;
const API = 'http://api.localhost:3000/graphql';

const pending = (id: string) => ({ id, status: 'pending', bootstrapStatus: 'pending', databaseId: null as string | null });
const completed = (id: string, databaseId: string) => ({
  id,
  status: 'completed',
  bootstrapStatus: 'completed',
  databaseId,
});
const ticketRead = (ticket: unknown) => ({ databaseProvisionModule: ticket });
const requested = (ticket: unknown) => ({ requestDatabase: { result: ticket } });
const graphqlError = (message: string) =>
  Object.assign(new Error(`GraphQL Error: ${message}`), { errors: [{ message }] });

const record = (fields: Partial<{ id: string; name: string; api: string; user: string; attempts: number }> = {}) => ({
  ticketId: fields.id ?? 'a0000000-0000-4000-8000-000000000001',
  databaseName: fields.name ?? 'myapp',
  apiEndpoint: fields.api ?? API,
  userId: fields.user ?? 'b0000000-0000-4000-8000-000000000001',
  attempts: fields.attempts ?? 1,
});

let cwd: string;
const bindingPath = () => path.join(cwd, '.constructive', 'project.json');
const bindingText = () => (existsSync(bindingPath()) ? readFileSync(bindingPath(), 'utf8') : '');
const binding = (): ProjectFile => (existsSync(bindingPath()) ? JSON.parse(bindingText()) : {});
const storedDatabase = () => (binding().id ? memoryProjectStore().getProject(binding().id!)?.apis.find((api) => api.network === 'localnet')?.app : undefined);
const writeProject = (file: ProjectFile) => writeBinding(cwd, file);

// No packages/app, so the prewarm only tries a template clone, which this
// runner refuses: nothing touches the network or the disk outside cwd.
const refuse: RunCommand = async () => ({ ok: false, out: 'not run in tests' });
const provision = (name: string, exec: RunCommand = refuse) =>
  createProvisionDatabaseTool(exec).execute({ database_name: name }, { cwd });

beforeEach(() => {
  cwd = mkdtempSync(path.join(os.tmpdir(), 'db-tools-provision-'));
  mockRequestDatabase.mockReset();
  mockFindTicket.mockReset();
  mockListOwn.mockReset();
  mockListOwn.mockResolvedValue({ databaseProvisionModules: { nodes: [] } });
  mockProbe.mockReset();
  mockProbe.mockImplementation(async ({ databaseId }) => ({ status: 'found', databaseId, ownerId: 'b0000000-0000-4000-8000-000000000001' }));
  mockAwaitTenantEndpoints.mockReset();
  mockAwaitTenantEndpoints.mockResolvedValue({ status: 'answering' });
  configureHost({
    account: () => ({ userId: 'b0000000-0000-4000-8000-000000000001', accessToken: 'account-token', apiKey: 'account-api-key' }),
    backendConfig: () => ({ apiEndpoint: API, modulesEndpoint: 'http://modules.localhost:3000/graphql' }),
    provisionPollDeadlineMs: 1,
    ...testEndpointHost(),
  });
});

afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

// An SDK error for an answer that says the sign-in has ended.
const signedOutError = (code: string) =>
  Object.assign(new Error(`GraphQL Error: ${code}`), { errors: [{ message: code, extensions: { code, class: 'public' } }] });

describe('provision_database when the sign-in has ended', () => {
  it('a request answered NOT_AUTHENTICATED is signed-out', async () => {
    mockRequestDatabase.mockRejectedValue(signedOutError('NOT_AUTHENTICATED'));

    const result = await provision('myapp');

    expect(result.details).toMatchObject({ success: false, code: 'signed-out' });
  });

  it('a recorded ticket whose read is refused is signed-out, and stays recorded', async () => {
    writeProject({ agent: 'keep', pending: record() });
    mockFindTicket.mockRejectedValue(signedOutError('UNAUTHENTICATED'));

    const result = await provision('myapp');

    expect(mockRequestDatabase).not.toHaveBeenCalled();
    expect(result.details).toMatchObject({ success: false, code: 'signed-out' });
    expect(result.details.message).toMatch(/a0000000-0000-4000-8000-000000000001/);
    expect(binding().pending?.ticketId).toBe('a0000000-0000-4000-8000-000000000001');
  });

  it("puts the host's sign-in step before the step that keeps waiting, each as its own sentence", async () => {
    configureHost({
      ...testEndpointHost(),
      account: () => ({ userId: 'b0000000-0000-4000-8000-000000000001', accessToken: 'account-token' }),
      backendConfig: () => ({ apiEndpoint: API, modulesEndpoint: 'http://modules.localhost:3000/graphql' }),
      signInHint: 'Run the sign-in again.',
    });
    writeProject({ pending: record() });
    mockFindTicket.mockRejectedValue(signedOutError('UNAUTHENTICATED'));

    const result = await provision('myapp');

    expect(result.failure?.hint).toBe("Run the sign-in again. Then try again with the same name to keep waiting on it. Don't change the name: that starts a second database.");
  });
});

describe('provision_database pending tickets', () => {
  it('tells the host the database and each stage it waits in, so a host can show a slow provision going on', async () => {
    const heard: string[] = [];
    configureHost({
      ...testEndpointHost(),
      account: () => ({ userId: 'b0000000-0000-4000-8000-000000000001', accessToken: 'account-token', apiKey: 'account-api-key' }),
      backendConfig: () => ({ apiEndpoint: API, modulesEndpoint: 'http://modules.localhost:3000/graphql' }),
      provisionProgress: (database, stage) => heard.push(`${database} ${stage}`),
    });
    mockRequestDatabase.mockResolvedValue(requested(pending('a0000000-0000-4000-8000-000000000001')));
    mockFindTicket.mockResolvedValue(ticketRead(completed('a0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001')));

    const result = await provision('myapp');

    expect(result.details).toMatchObject({ success: true });
    expect(heard).toEqual(['myapp queued']);
  });

  it('records the ticket with its backend and account when it stops waiting, and changes nothing else', async () => {
    writeProject({ agent: 'keep' });
    mockRequestDatabase.mockResolvedValue(requested(pending('a0000000-0000-4000-8000-000000000001')));
    mockFindTicket.mockResolvedValue(ticketRead(pending('a0000000-0000-4000-8000-000000000001')));

    const result = await provision('myapp');

    expect(result.details).toMatchObject({ success: false, pending: true, ticketId: 'a0000000-0000-4000-8000-000000000001' });
    expect(result.details.message).toMatch(/try again with the same name, "myapp"/);
    expect(binding()).toEqual({ agent: 'keep', pending: record() });
  });

  it('resumes the recorded ticket for the same name, backend and account, and clears it once bound', async () => {
    writeProject({ agent: 'keep', pending: record() });
    mockFindTicket.mockResolvedValue(ticketRead(completed('a0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001')));

    const result = await provision('myapp');

    expect(mockRequestDatabase).not.toHaveBeenCalled();
    expect(mockFindTicket).toHaveBeenCalledWith('a0000000-0000-4000-8000-000000000001');
    expect(result.details).toMatchObject({ success: true, resumed: true, databaseId: 'd0000000-0000-4000-8000-000000000001' });
    expect(binding()).toMatchObject({ agent: 'keep' });
    expect(storedDatabase()).toBe('d0000000-0000-4000-8000-000000000001');
  });

  it('names a failed ticket, not its stored text, and clears the record', async () => {
    writeProject({ agent: 'keep', pending: record() });
    mockFindTicket.mockResolvedValue(
      ticketRead({ ...pending('a0000000-0000-4000-8000-000000000001'), status: 'failed', errorMessage: 'provision job crashed' }),
    );

    const result = await provision('myapp');

    expect(mockRequestDatabase).not.toHaveBeenCalled();
    expect(result.details.success).toBe(false);
    expect(result.details.message).toMatch(/the backend's provisioning job failed \(ticket a0000000-0000-4000-8000-000000000001\)/);
    expect(result.details.message).not.toMatch(/provision job crashed/);
    expect(binding()).toEqual({ agent: 'keep' });
  });

  it('keeps the record when the backend cannot be reached, rather than requesting again', async () => {
    writeProject({ agent: 'keep', pending: record() });
    mockFindTicket.mockRejectedValue(new TypeError('fetch failed'));

    const result = await provision('myapp');

    expect(mockRequestDatabase).not.toHaveBeenCalled();
    expect(result.details).toMatchObject({ success: false, pending: true, ticketId: 'a0000000-0000-4000-8000-000000000001' });
    expect(binding().pending?.attempts).toBe(2);
  });

  it('clears the record and fails clearly when reading the ticket gets an answer that is an error', async () => {
    writeProject({ agent: 'keep', pending: record() });
    mockFindTicket.mockRejectedValue(graphqlError('jwt expired'));

    const result = await provision('myapp');

    expect(mockRequestDatabase).not.toHaveBeenCalled();
    expect(result.details.pending).toBeUndefined();
    expect(result.details.message).toMatch(/a0000000-0000-4000-8000-000000000001 could not be read: the backend answered with an error without a public code/);
    expect(binding()).toEqual({ agent: 'keep' });
  });

  it.each([
    ['another backend', { api: 'http://api.example.test/graphql' }],
    ['another account', { user: 'b0000000-0000-4000-8000-000000000002' }],
  ])('never follows a ticket recorded for %s', async (_case, fields) => {
    writeProject({ pending: record(fields) });
    mockRequestDatabase.mockResolvedValue(requested(completed('a0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000002')));

    const result = await provision('myapp');

    expect(mockFindTicket).not.toHaveBeenCalledWith('a0000000-0000-4000-8000-000000000001');
    expect(mockRequestDatabase).toHaveBeenCalledTimes(1);
    expect(result.details).toMatchObject({ success: true, databaseId: 'd0000000-0000-4000-8000-000000000002' });
    expect(result.details.resumed).toBeUndefined();
  });

  it('does not bind a database the signed-in account does not own', async () => {
    writeProject({ agent: 'keep', pending: record() });
    mockFindTicket.mockResolvedValue(ticketRead(completed('a0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001')));
    mockProbe.mockResolvedValue({ status: 'found', databaseId: 'd0000000-0000-4000-8000-000000000001', ownerId: 'b0000000-0000-4000-8000-000000000002' });

    const result = await provision('myapp');

    expect(result.details.success).toBe(false);
    expect(result.details.message).toMatch(/isn't owned by the signed-in account, so it was not bound/);
    expect(binding()).toEqual({ agent: 'keep' });
  });

  it('writes into the project file as it is when the provision ends, keeping edits made meanwhile', async () => {
    writeProject({ agent: 'keep' });
    mockRequestDatabase.mockImplementation(async () => {
      writeProject({ agent: 'added-while-waiting' });
      return requested(completed('a0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000002'));
    });

    await provision('myapp');

    expect(binding()).toMatchObject({ agent: 'added-while-waiting' });
    expect(storedDatabase()).toBe('d0000000-0000-4000-8000-000000000002');
  });

  it('resumes a recorded ticket without writing the account bearer', async () => {
    writeProject({ pending: record() });
    mockFindTicket.mockResolvedValue(ticketRead(completed('a0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001')));

    const result = await provision('myapp');

    expect(result.details).toMatchObject({ success: true, resumed: true });
    expect(storedDatabase()).toBe('d0000000-0000-4000-8000-000000000001');
    expect(bindingText()).not.toMatch(/account-token|account-api-key/);
    expect(binding()).not.toHaveProperty('pending');
  });

  it('starts the install while the database is built, and a retry joins it instead of starting a second one', async () => {
    // A composed app with no node_modules: the prewarm installs it, and this
    // install never finishes.
    const appDir = path.join(cwd, 'packages', 'app');
    mkdirSync(path.join(appDir, '.constructive'), { recursive: true });
    writeFileSync(path.join(appDir, '.constructive', 'compose.json'), '{}');
    writeFileSync(path.join(appDir, 'pnpm-lock.yaml'), "lockfileVersion: '9.0'\n");
    writeFileSync(path.join(appDir, 'package.json'), '{}');
    const installs: string[] = [];
    const hangingInstall: RunCommand = (cmd, args) => {
      installs.push([cmd, ...args].join(' '));
      return new Promise(() => {});
    };
    // The backend has not made the database yet.
    mockRequestDatabase.mockResolvedValue(requested(pending('a0000000-0000-4000-8000-000000000001')));
    mockFindTicket.mockResolvedValue(ticketRead(pending('a0000000-0000-4000-8000-000000000001')));

    const first = await provision('myapp', hangingInstall);
    const second = await provision('myapp', hangingInstall);

    expect(first.details.pending).toBe(true);
    expect(second.details.pending).toBe(true);
    expect(installs).toEqual(['pnpm install --frozen-lockfile --prefer-offline']);
    expect(existsSync(path.join(appDir, 'node_modules'))).toBe(false);
  });

  it('preserves with_site in suggested retry calls when provision_database or replace_database fails or stays pending', async () => {
    const takenError = Object.assign(new Error('GraphQL Error: UNIQUE_VIOLATION'), {
      errors: [{ message: 'already exists', extensions: { code: 'UNIQUE_VIOLATION', class: 'public' } }],
    });
    mockRequestDatabase.mockRejectedValueOnce(takenError);
    const created = await createProvisionDatabaseTool(refuse).execute(
      { database_name: 'my-app-site', with_site: true },
      { cwd },
    );
    expect(created.details).toMatchObject({ success: false, code: 'name-taken' });
    expect(created.failure?.calls).toEqual([
      expect.objectContaining({ tool: 'provision_database', input: { with_site: true }, choose: ['database_name'] }),
    ]);

    mockRequestDatabase.mockRejectedValueOnce(takenError);
    const replaced = await createReplaceDatabaseTool(refuse).execute(
      { database_name: 'my-app-site', with_site: true },
      { cwd },
    );
    expect(replaced.details).toMatchObject({ success: false, code: 'name-taken' });
    expect(replaced.failure?.calls).toEqual([
      expect.objectContaining({ tool: 'replace_database', input: { with_site: true }, choose: ['database_name'] }),
    ]);

    mockRequestDatabase.mockResolvedValueOnce(requested(pending('a0000000-0000-4000-8000-000000000009')));
    mockFindTicket.mockResolvedValueOnce(ticketRead(pending('a0000000-0000-4000-8000-000000000009')));
    const waiting = await createReplaceDatabaseTool(refuse).execute(
      { database_name: 'my-app-site-2', with_site: true },
      { cwd },
    );
    expect(waiting.details).toMatchObject({ success: false, pending: true });
    expect(waiting.failure?.code).toBe('provision-pending');
    expect(waiting.failure?.calls).toEqual([
      expect.objectContaining({ tool: 'replace_database', input: { database_name: 'my-app-site-2', with_site: true } }),
    ]);
  });

  it('classifies DOMAIN_ALREADY_CLAIMED failed tickets as name-taken and SUBDOMAIN_LABEL_RESERVED as invalid-input', async () => {
    const claimedTicket = {
      id: 'a0000000-0000-4000-8000-000000000011',
      status: 'failed',
      bootstrapStatus: null as string | null,
      databaseId: null as string | null,
      errorMessage: '[run] DOMAIN_ALREADY_CLAIMED',
      bootstrapError: null as string | null,
    };
    mockRequestDatabase.mockResolvedValueOnce(requested(claimedTicket));
    mockFindTicket.mockResolvedValueOnce(ticketRead(claimedTicket));
    mockListOwn.mockResolvedValueOnce({ databaseProvisionModules: { nodes: [] } });

    const claimed = await createProvisionDatabaseTool(refuse).execute(
      { database_name: 'fundraise', with_site: true },
      { cwd },
    );
    expect(claimed.details).toMatchObject({ success: false, code: 'name-taken' });
    expect(claimed.failure?.message).toMatch(/already taken/i);
    expect(claimed.failure?.calls).toEqual([
      expect.objectContaining({ tool: 'provision_database', input: { with_site: true }, choose: ['database_name'] }),
    ]);

    const reservedTicket = {
      id: 'a0000000-0000-4000-8000-000000000012',
      status: 'failed',
      bootstrapStatus: null as string | null,
      databaseId: null as string | null,
      errorMessage: '[run] SUBDOMAIN_LABEL_RESERVED',
      bootstrapError: null as string | null,
    };
    mockRequestDatabase.mockResolvedValueOnce(requested(reservedTicket));
    mockFindTicket.mockResolvedValueOnce(ticketRead(reservedTicket));

    const reserved = await createProvisionDatabaseTool(refuse).execute(
      { database_name: 'admin', with_site: true },
      { cwd },
    );
    expect(reserved.details).toMatchObject({ success: false, code: 'invalid-input' });
    expect(reserved.failure?.message).toContain('SUBDOMAIN_LABEL_RESERVED');
    expect(reserved.failure?.calls).toEqual([
      expect.objectContaining({ tool: 'provision_database', input: { with_site: true }, choose: ['database_name'] }),
    ]);

    // Owner-bootstrap failures must never be misclassified as name-taken even if bootstrapError matches unique violation.
    const bootstrapFailedTicket = {
      id: 'a0000000-0000-4000-8000-000000000013',
      status: 'completed',
      bootstrapStatus: 'failed',
      databaseId: 'd0000000-0000-4000-8000-000000000013',
      errorMessage: null as string | null,
      bootstrapError: 'duplicate key value violates unique constraint "users_pkey"',
    };
    mockRequestDatabase.mockResolvedValueOnce(requested(bootstrapFailedTicket));
    mockFindTicket.mockResolvedValueOnce(ticketRead(bootstrapFailedTicket));
    const bootstrapFailed = await createProvisionDatabaseTool(refuse).execute(
      { database_name: 'boot-fail-db', with_site: true },
      { cwd },
    );
    expect(bootstrapFailed.details).toMatchObject({ success: false, code: 'failed' });
    expect(bootstrapFailed.details).not.toHaveProperty('heldBy');
  });
});

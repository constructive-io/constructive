import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const mockRequestDatabase = jest.fn();
const mockFindTicket = jest.fn();
const mockListOwn = jest.fn();

jest.mock('@constructive-io/sdk', () => ({
  api: {
    FetchAdapter: jest.fn(),
    createClient: (config: unknown) => ({
      api: { findMany: () => ({ unwrap: async () => ({ apis: { nodes: publishedApiRows() } }) }) },
      database: jest.requireActual('@constructive-io/sdk').api.createClient(config).database,
      mutation: {
        requestDatabase: (...args: unknown[]) => ({ unwrap: () => mockRequestDatabase(...args) }),
      },
      schema: {
        findMany: () => ({
          execute: async () => ({
            ok: true,
            data: { schemas: { nodes: [{ id: 'schema-1', name: 'app_public' }] } },
          }),
        }),
      },
    }),
  },
  auth: { createClient: jest.fn() },
  modules: {
    createClient: () => ({
      databaseProvisionModule: {
        findOne: (args: { id: string }) => ({ unwrap: () => mockFindTicket(args.id) }),
        findMany: (args: unknown) => ({ unwrap: () => mockListOwn(args) }),
      },
    }),
  },
}));

jest.mock('../src/graphql-http', () => ({
  ...jest.requireActual('../src/graphql-http'),
  postGraphQL: jest.fn(),
}));

import type { RunCommand } from '../src/app-workspace';
import { resolveProjectContext } from '../src/context';
import { type HttpGraphQLResponse, NoAnswerError, postGraphQL, withRequestSignal } from '../src/graphql-http';
import { configureHost } from '../src/host';
import type { ProjectFile } from '../src/project-file';
import { provisionFromTool } from '../src/provision-database/provision';
import { memoryProjectStore, PUBLISHED_AUTH_ENDPOINT, PUBLISHED_DATA_ENDPOINT, publishedApiRows, testEndpointHost } from './fake-backend';

const mockPost = postGraphQL as jest.MockedFunction<typeof postGraphQL>;

const API = 'http://api.localhost:3000/graphql';
const MODULES = 'http://modules.localhost:3000/graphql';
const USER_ID = 'b0000000-0000-4000-8000-000000000001';
const DB_ID = 'd0000000-0000-4000-8000-000000000001';
const TICKET_ID = 'a0000000-0000-4000-8000-000000000001';

const completedTicket = {
  id: TICKET_ID,
  status: 'completed',
  bootstrapStatus: 'completed',
  databaseId: DB_ID,
};

const controlPlaneFound = (): HttpGraphQLResponse<unknown> => ({
  httpStatus: 200,
  data: { databases: { nodes: [{ id: DB_ID, name: 'myapp', ownerId: USER_ID, hash: 'h1', suspendedAt: null }] } },
  errors: [],
});

const dataPlane200 = (): HttpGraphQLResponse<unknown> => ({
  httpStatus: 200,
  data: { __typename: 'Query' },
  errors: [],
});

const dataPlane404 = (): HttpGraphQLResponse<unknown> => ({
  httpStatus: 404,
  data: null,
  errors: [{ message: 'HTTP 404: Not Found', extensions: { code: 'HTTP_ERROR', httpStatus: 404 } }],
});

const refuse: RunCommand = async () => ({ ok: false, out: 'not run in tests' });

let cwd: string;
const bindingPath = () => path.join(cwd, '.constructive', 'project.json');
const binding = (): ProjectFile => (existsSync(bindingPath()) ? JSON.parse(readFileSync(bindingPath(), 'utf8')) : {});

beforeEach(() => {
  cwd = mkdtempSync(path.join(os.tmpdir(), 'db-tools-readiness-'));
  mockRequestDatabase.mockReset();
  mockFindTicket.mockReset();
  mockListOwn.mockReset();
  mockListOwn.mockResolvedValue({ databaseProvisionModules: { nodes: [] } });
  mockPost.mockReset();
  configureHost({
    account: () => ({ userId: USER_ID, accessToken: 'account-token' }),
    backendConfig: () => ({ apiEndpoint: API, modulesEndpoint: MODULES }),
    provisionPollDeadlineMs: 1,
    dataPlaneDeadlineMs: 2_500,
    ...testEndpointHost(),
  });
});

afterEach(() => {
  rmSync(cwd, { recursive: true, force: true });
});

describe('provisionFromTool data-plane readiness', () => {
  it('waits through transient 404, 404, 200 responses and binds the database', async () => {
    mockRequestDatabase.mockResolvedValue({ requestDatabase: { result: completedTicket } });
    const dataResponses = [dataPlane404(), dataPlane404(), dataPlane200()];
    let dataCalls = 0;
    mockPost.mockImplementation(async ({ endpoint }) => {
      if (endpoint === API) return controlPlaneFound();
      if (endpoint !== PUBLISHED_DATA_ENDPOINT) return dataPlane200();
      dataCalls += 1;
      return dataResponses.shift() ?? dataPlane200();
    });

    const result = await provisionFromTool({ databaseName: 'myapp' }, { cwd }, refuse);

    expect(result.failure).toBeUndefined();
    expect(result.details.success).toBe(true);
    expect(result.details.databaseId).toBe(DB_ID);
    expect(dataCalls).toBe(3);
    expect(binding().id).toBeDefined();
    expect(memoryProjectStore().getProject(binding().id!)?.apis[0]?.app).toBe(DB_ID);
  });

  it('returns a retryable pending error without a recreate hint when 404 persists, then binds on re-run', async () => {
    configureHost({
      account: () => ({ userId: USER_ID, accessToken: 'account-token' }),
      backendConfig: () => ({ apiEndpoint: API, modulesEndpoint: MODULES }),
      provisionPollDeadlineMs: 1,
      dataPlaneDeadlineMs: 100,
      ...testEndpointHost(),
    });
    mockRequestDatabase.mockResolvedValue({ requestDatabase: { result: completedTicket } });
    mockFindTicket.mockResolvedValue({ databaseProvisionModule: completedTicket });
    mockPost.mockImplementation(async ({ endpoint }) => {
      if (endpoint === API) return controlPlaneFound();
      return dataPlane404();
    });

    const first = await provisionFromTool({ databaseName: 'myapp' }, { cwd }, refuse);

    expect(first.details.success).toBe(false);
    expect(first.details.pending).toBe(true);
    expect(first.details.databaseId).toBe(DB_ID);
    expect(first.details.ticketId).toBe(TICKET_ID);
    expect(first.failure).toMatchObject({
      code: 'provision-pending',
      retryable: true,
    });
    expect(first.failure?.message).toMatch(/is created,.*not routing yet/i);
    expect(first.failure?.message).toMatch(/re-run the same command/i);
    const serialized = JSON.stringify(first);
    expect(serialized).not.toMatch(/recreate|replace_database|phantom/i);
    expect(binding().pending?.ticketId).toBe(TICKET_ID);

    // Once routing propagates, re-running the same command resumes the ticket and binds without requesting a second DB.
    mockPost.mockImplementation(async ({ endpoint }) => {
      if (endpoint === API) return controlPlaneFound();
      return dataPlane200();
    });

    const second = await provisionFromTool({ databaseName: 'myapp' }, { cwd }, refuse);

    expect(second.failure).toBeUndefined();
    expect(second.details.success).toBe(true);
    expect(second.details.databaseId).toBe(DB_ID);
    expect(mockRequestDatabase).toHaveBeenCalledTimes(1);
    expect(binding().pending).toBeUndefined();
  });

  it('does not bind while the auth host is unreachable, though the data API answers, and says which host it waits for', async () => {
    const heard: string[] = [];
    configureHost({
      account: () => ({ userId: USER_ID, accessToken: 'account-token' }),
      backendConfig: () => ({ apiEndpoint: API, modulesEndpoint: MODULES }),
      provisionPollDeadlineMs: 1,
      dataPlaneDeadlineMs: 100,
      provisionProgress: (database, stage) => heard.push(`${database} ${stage}`),
      ...testEndpointHost(),
    });
    mockRequestDatabase.mockResolvedValue({ requestDatabase: { result: completedTicket } });
    mockFindTicket.mockResolvedValue({ databaseProvisionModule: completedTicket });
    mockPost.mockImplementation(async ({ endpoint }) => {
      if (endpoint === API) return controlPlaneFound();
      if (endpoint === PUBLISHED_AUTH_ENDPOINT) {
        return { httpStatus: null, data: null, errors: [{ message: 'getaddrinfo ENOTFOUND identity.example.test', extensions: { code: 'NETWORK' } }] };
      }
      return dataPlane200();
    });

    const first = await provisionFromTool({ databaseName: 'myapp' }, { cwd }, refuse);

    expect(first.details).toMatchObject({ success: false, pending: true, databaseId: DB_ID });
    expect(first.failure).toMatchObject({ code: 'provision-pending', retryable: true });
    expect(first.failure?.message).toContain(`Still waiting for auth at ${PUBLISHED_AUTH_ENDPOINT}`);
    expect(first.failure?.message).not.toContain(PUBLISHED_DATA_ENDPOINT);
    expect(heard).toContain('myapp routing');
    expect(binding().id).toBeUndefined();
    expect(binding().pending?.ticketId).toBe(TICKET_ID);

    // A refusal by the auth API itself shows the host is serving.
    mockPost.mockImplementation(async ({ endpoint }) => {
      if (endpoint === API) return controlPlaneFound();
      if (endpoint === PUBLISHED_AUTH_ENDPOINT) {
        return { httpStatus: 401, data: null, errors: [{ message: 'sign in', extensions: { code: 'UNAUTHENTICATED' } }] };
      }
      return dataPlane200();
    });

    const second = await provisionFromTool({ databaseName: 'myapp' }, { cwd }, refuse);

    expect(second.failure).toBeUndefined();
    expect(second.details).toMatchObject({ success: true, databaseId: DB_ID });
    expect(mockRequestDatabase).toHaveBeenCalledTimes(1);
  });

  it('resolveProjectContext tolerates transient 404, 404, 200 within the grace period', async () => {
    mockRequestDatabase.mockResolvedValue({ requestDatabase: { result: completedTicket } });
    mockPost.mockImplementation(async ({ endpoint }) => {
      if (endpoint === API) return controlPlaneFound();
      return dataPlane200();
    });
    const provisioned = await provisionFromTool({ databaseName: 'myapp' }, { cwd }, refuse);
    expect(provisioned.details.success).toBe(true);

    const graceResponses = [dataPlane404(), dataPlane404(), dataPlane200()];
    let graceCalls = 0;
    mockPost.mockImplementation(async ({ endpoint }) => {
      if (endpoint === API) return controlPlaneFound();
      graceCalls += 1;
      return graceResponses.shift() ?? dataPlane200();
    });

    const resolved = await resolveProjectContext(cwd);

    expect(resolved.context).not.toBeNull();
    expect(resolved.context?.schemaId).toBe('schema-1');
    expect(graceCalls).toBe(3);
  });

  it('saves the pending ticket when cancelled during the data-plane probe so re-run binds instead of hitting name-taken', async () => {
    const controller = new AbortController();
    mockRequestDatabase.mockResolvedValue({ requestDatabase: { result: completedTicket } });
    mockFindTicket.mockResolvedValue({ databaseProvisionModule: completedTicket });
    mockPost.mockImplementation(async ({ endpoint }) => {
      if (endpoint === API) return controlPlaneFound();
      controller.abort();
      throw new NoAnswerError('stopped', 'the request was stopped', true, false);
    });

    const cancelled = await withRequestSignal(controller.signal, () =>
      provisionFromTool({ databaseName: 'myapp' }, { cwd }, refuse),
    );

    expect(cancelled.details.success).toBe(false);
    expect(cancelled.details.pending).toBe(true);
    expect(cancelled.failure).toMatchObject({ code: 'provision-pending', retryable: true });
    expect(binding().pending?.ticketId).toBe(TICKET_ID);

    mockPost.mockImplementation(async ({ endpoint }) => {
      if (endpoint === API) return controlPlaneFound();
      return dataPlane200();
    });

    const resumed = await provisionFromTool({ databaseName: 'myapp' }, { cwd }, refuse);
    expect(resumed.failure).toBeUndefined();
    expect(resumed.details.success).toBe(true);
    expect(resumed.details.databaseId).toBe(DB_ID);
    expect(mockRequestDatabase).toHaveBeenCalledTimes(1);
  });
});

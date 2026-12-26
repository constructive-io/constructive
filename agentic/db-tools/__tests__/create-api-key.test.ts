import type { HarnessToolContext } from '@agentic-kit/harness';

jest.mock('../src/context', () => ({
  resolveProjectContext: jest.fn(),
  resolveDataToken: jest.fn(),
}));
jest.mock('../src/host', () => ({ getHost: jest.fn() }));
jest.mock('@constructive-io/sdk', () => ({ auth: { createClient: jest.fn() } }));

import { auth } from '@constructive-io/sdk';

import { resolveDataToken, resolveProjectContext } from '../src/context';
import { getHost } from '../src/host';
import {
  createApiKeyTool,
  describeScope,
  toEnvVar,
} from '../src/tools/create-api-key';

const AUTH_ENDPOINT = 'https://tenant-identity.example.test/sign-in';

const mockResolve = resolveProjectContext as jest.MockedFunction<typeof resolveProjectContext>;
const mockToken = resolveDataToken as jest.MockedFunction<typeof resolveDataToken>;
const mockGetHost = getHost as jest.MockedFunction<typeof getHost>;
const mockCreateClient = auth.createClient as jest.Mock;

const PLAINTEXT = 'cnc_live_sk_super_secret_value';
const MINTED = {
  ok: true,
  data: { createApiKey: { result: { apiKey: PLAINTEXT, keyId: 'key-1', expiresAt: '2026-11-01' } } },
  errors: [] as { message: string }[],
};
const STEP_UP = {
  ok: false,
  data: undefined as unknown,
  errors: [{ message: 'STEP_UP_REQUIRED', extensions: { code: 'STEP_UP_REQUIRED', class: 'public', context: { attribute: 'fresh_auth', methods: ['password'] } } }],
};

const refusedMint = (context?: Record<string, unknown>) => ({
  ok: false,
  data: undefined as unknown,
  errors: [{ message: 'STEP_UP_REQUIRED', extensions: { code: 'STEP_UP_REQUIRED', class: 'public', ...(context ? { context } : {}) } }],
});

function makeClient(
  mintResults: unknown[],
  existingPrincipal: unknown = null,
  existingScopeRow: unknown = null,
) {
  const createApiKey = jest.fn();
  for (const result of mintResults) {
    createApiKey.mockReturnValueOnce({ execute: async (): Promise<unknown> => result });
  }
  return {
    principal: {
      findFirst: jest.fn().mockReturnValue({
        unwrap: async (): Promise<unknown> => ({ principal: existingPrincipal }),
      }),
    },
    principalEntity: {
      findFirst: jest.fn().mockReturnValue({
        unwrap: async (): Promise<unknown> => ({ principalEntity: existingScopeRow }),
      }),
    },
    mutation: {
      createApiKey,
      createPrincipal: jest.fn().mockReturnValue({
        execute: async (): Promise<unknown> => ({ ok: true, data: { createPrincipal: { result: 'prin-1' } } }),
      }),
    },
  };
}

function makeHost(overrides: Record<string, unknown> = {}) {
  return {
    account: (): null => null,
    backendConfig: (): null => null,
    deliverSecret: jest.fn(async (): Promise<void> => undefined),
    requestStepUp: jest.fn(async (): Promise<boolean> => true),
    ...overrides,
  };
}

const ctx: HarnessToolContext = { cwd: '/tmp/project' };

function run(params: Record<string, unknown>) {
  return createApiKeyTool.execute(params as never, ctx);
}

function useContext(overrides: { authEndpoint?: string } = {}) {
  mockResolve.mockResolvedValue({
    context: {
      databaseId: 'db-1',
      databaseName: 'demo',
      apiEndpoint: 'http://api.localhost:6464/graphql',
      authEndpoint: AUTH_ENDPOINT,
      ...overrides,
    },
    reason: '',
  } as never);
}

const realFetch = global.fetch;

afterEach(() => {
  jest.clearAllMocks();
  global.fetch = realFetch;
});

describe('helpers', () => {
  it('derives the env var name', () => {
    expect(toEnvVar('deploy bot')).toBe('DEPLOY_BOT_API_KEY');
    expect(toEnvVar('  CI API key ')).toBe('CI_API_KEY');
  });

  it('summarizes scope', () => {
    expect(describeScope(['a'], true)).toBe('scoped to 1 entity, read-only');
    expect(describeScope(undefined, false)).toMatch(/unscoped/);
  });
});

describe('create_api_key execute', () => {
  it('refuses a project that has no published auth endpoint before getting a token', async () => {
    useContext({ authEndpoint: undefined });

    const result = await run({ key_name: 'deploy bot' });

    expect(result.failure?.message).toContain('no published app auth endpoint');
    expect(mockToken).not.toHaveBeenCalled();
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('refuses before any client call when the host cannot deliver secrets', async () => {
    useContext();
    mockGetHost.mockReturnValue(makeHost({ deliverSecret: undefined }) as never);
    const result = await run({ key_name: 'deploy bot' });
    expect(result.details.success).toBe(false);
    expect(result.details.message).toMatch(/cannot deliver secrets/);
    expect(mockToken).not.toHaveBeenCalled();
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it('returns the needs-auth prompt without a data token', async () => {
    useContext();
    mockGetHost.mockReturnValue(makeHost() as never);
    mockToken.mockResolvedValue({
      reason: 'Not signed in to the app database yet.',
      failure: { code: 'app-signed-out', message: 'Not signed in to the app database yet.' },
    });
    const result = await run({ key_name: 'deploy bot' });
    expect(result.details).toMatchObject({ success: false, needsAuth: true });
    expect(result.failure?.code).toBe('app-signed-out');
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  const refusedCreate = (...messages: string[]) => ({
    ok: false,
    data: undefined as unknown,
    errors: messages.map((message) => ({ message, extensions: { code: 'BAD_USER_INPUT' } })),
  });

  const clientRefusingCreate = (refusal: unknown) => {
    const client = makeClient([MINTED]);
    client.mutation.createPrincipal.mockReturnValue({ execute: async (): Promise<unknown> => refusal });
    mockCreateClient.mockReturnValue(client);
    return client;
  };

  const unknownField = (field: string) =>
    `Variable "$input" got invalid value; Field "${field}" is not defined by type "CreatePrincipalInput".`;

  it.each<[string, Record<string, unknown>, string[], string]>([
    ['entity ids', { entity_ids: ['e-1'] }, ['entityIds'], 'no entityIds on createPrincipal'],
    ['read-only', { read_only: true }, ['isReadOnly'], 'no isReadOnly on createPrincipal'],
    ['both', { entity_ids: ['e-1'], read_only: true }, ['entityIds', 'isReadOnly'], 'no entityIds, isReadOnly on createPrincipal'],
  ])('fails explicit, and never retries wider, when the backend cannot scope by %s', async (_what, scope, fields, named) => {
    useContext();
    mockGetHost.mockReturnValue(makeHost() as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = clientRefusingCreate(refusedCreate(...fields.map(unknownField)));

    const result = await run({ key_name: 'scoped key', ...scope });
    expect(result.failure).toMatchObject({ code: 'unsupported', message: expect.stringContaining(named) });
    expect(result.failure?.message).toMatch(/No key was minted/);
    expect(client.mutation.createPrincipal).toHaveBeenCalledTimes(1);
    expect(client.mutation.createApiKey).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['another refusal of a scoped create', { entity_ids: ['e-1'] }, 'Variable "$input" got invalid value; Expected type "UUID".'],
    ['an unknown field of an unscoped create', {}, unknownField('entityIds')],
  ])('keeps %s as the backend failure', async (_what, scope, message) => {
    useContext();
    mockGetHost.mockReturnValue(makeHost() as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = clientRefusingCreate(refusedCreate(message));

    const result = await run({ key_name: 'k', ...scope });
    expect(result.failure?.code).not.toBe('unsupported');
    expect(result.failure?.message).toMatch(/^createPrincipal failed: /);
    expect(client.mutation.createApiKey).not.toHaveBeenCalled();
  });

  it('mints nothing when the create names no principal', async () => {
    useContext();
    mockGetHost.mockReturnValue(makeHost() as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = clientRefusingCreate({ ok: true, data: { createPrincipal: { result: null } } });

    const result = await run({ key_name: 'k' });
    expect(result.failure?.code).toBe('no-rows-changed');
    expect(client.mutation.createApiKey).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, unknown>, Record<string, unknown>]>([
    ['an unscoped key', {}, { name: 'k' }],
    ['a scoped, read-only key', { entity_ids: ['e-1'], read_only: true }, { name: 'k', entityIds: ['e-1'], isReadOnly: true }],
  ])('creates the principal of %s with the flat input', async (_what, scope, input) => {
    useContext();
    mockGetHost.mockReturnValue(makeHost() as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = makeClient([MINTED]);
    mockCreateClient.mockReturnValue(client);

    await run({ key_name: 'k', ...scope });
    expect(client.mutation.createPrincipal).toHaveBeenCalledWith({ input }, { select: { result: true } });
  });

  it('reads the refusal of an older server through the generated client, in one request', async () => {
    useContext();
    mockGetHost.mockReturnValue(makeHost() as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const { auth: generated } = jest.requireActual('@constructive-io/sdk');
    mockCreateClient.mockImplementationOnce(generated.createClient);
    const sent: { query: string; variables: unknown }[] = [];
    global.fetch = jest.fn(async (url: unknown, init: { body: string }) => {
      expect(String(url)).toBe(AUTH_ENDPOINT);
      const body = JSON.parse(init.body);
      sent.push(body);
      const reply = /createPrincipal\(/.test(body.query)
        ? { errors: [{ message: unknownField('entityIds') }] }
        : /principalEntity/i.test(body.query)
          ? { data: { principalEntities: { nodes: [] as unknown[] } } }
          : { data: { principals: { nodes: [] as unknown[] } } };
      return new Response(JSON.stringify(reply), { status: 200 });
    }) as never;

    const result = await run({ key_name: 'k', entity_ids: ['e-1'] });
    expect(result.failure?.code).toBe('unsupported');
    const creates = sent.filter((request) => /createPrincipal\(/.test(request.query));
    expect(creates).toHaveLength(1);
    expect(creates[0].variables).toEqual({ input: { name: 'k', entityIds: ['e-1'] } });
    expect(sent.some((request) => request.query.includes('__type('))).toBe(false);
  });

  it('refuses to reuse an existing principal for a scoped key', async () => {
    useContext();
    mockGetHost.mockReturnValue(makeHost() as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = makeClient([MINTED], { id: 'prin-row', name: 'bot', userId: 'prin-user' });
    mockCreateClient.mockReturnValue(client);

    const result = await run({ key_name: 'k', principal_name: 'bot', entity_ids: ['e-1'] });
    expect(result.details.success).toBe(false);
    expect(result.details.message).toMatch(/already exists/);
    expect(client.mutation.createApiKey).not.toHaveBeenCalled();
  });

  it('reuses an existing principal only after verifying it is unscoped', async () => {
    useContext();
    mockGetHost.mockReturnValue(makeHost() as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = makeClient([MINTED], {
      id: 'prin-row',
      name: 'bot',
      userId: 'prin-user',
      isReadOnly: false,
    });
    mockCreateClient.mockReturnValue(client);

    const result = await run({ key_name: 'k', principal_name: 'bot' });
    expect(result.details.success).toBe(true);
    expect(result.details.principalId).toBe('prin-user');
    expect(client.principalEntity.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { principalId: { equalTo: 'prin-row' } } }),
    );
    expect(client.mutation.createApiKey.mock.calls[0][0].input.principalId).toBe('prin-user');
  });

  it('refuses to reuse an entity-scoped principal for an unscoped key', async () => {
    useContext();
    mockGetHost.mockReturnValue(makeHost() as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = makeClient(
      [MINTED],
      { id: 'prin-row', name: 'bot', userId: 'prin-user', isReadOnly: false },
      { id: 'pe-1' },
    );
    mockCreateClient.mockReturnValue(client);

    const result = await run({ key_name: 'k', principal_name: 'bot' });
    expect(result.details.success).toBe(false);
    expect(result.details.message).toMatch(/narrower scope/);
    expect(client.mutation.createApiKey).not.toHaveBeenCalled();
  });

  it('refuses to reuse a read-only principal for an unscoped key', async () => {
    useContext();
    mockGetHost.mockReturnValue(makeHost() as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = makeClient([MINTED], { id: 'prin-row', name: 'bot', userId: 'prin-user', isReadOnly: true });
    mockCreateClient.mockReturnValue(client);

    const result = await run({ key_name: 'k', principal_name: 'bot' });
    expect(result.details.success).toBe(false);
    expect(result.details.message).toMatch(/narrower scope/);
    expect(client.mutation.createApiKey).not.toHaveBeenCalled();
  });

  it('mints, delivers the secret out of band, and keeps it out of the result', async () => {
    useContext();
    const host = makeHost();
    mockGetHost.mockReturnValue(host as never);
    mockToken.mockResolvedValue({ token: 'tok', userId: 'u1' });
    const client = makeClient([MINTED]);
    mockCreateClient.mockReturnValue(client);

    const result = await run({ key_name: 'deploy bot', expires_in_days: 30 });
    expect(result.details).toMatchObject({
      success: true,
      keyId: 'key-1',
      envVar: 'DEPLOY_BOT_API_KEY',
      expiresAt: '2026-11-01',
      principalId: 'prin-1',
      principalName: 'deploy bot',
    });
    expect(host.deliverSecret).toHaveBeenCalledWith({
      databaseId: 'db-1',
      cwd: '/tmp/project',
      envVar: 'DEPLOY_BOT_API_KEY',
      plaintext: PLAINTEXT,
      keyId: 'key-1',
      expiresAt: '2026-11-01',
    });
    expect(JSON.stringify(result)).not.toContain(PLAINTEXT);
    const mintInput = client.mutation.createApiKey.mock.calls[0][0].input;
    expect(mintInput).toMatchObject({ principalId: 'prin-1', keyName: 'deploy bot', expiresIn: { days: 30 } });
    expect(mintInput).not.toHaveProperty('accessLevel');
  });

  it('retries exactly once after a successful step-up', async () => {
    useContext();
    const host = makeHost();
    mockGetHost.mockReturnValue(host as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = makeClient([STEP_UP, MINTED]);
    mockCreateClient.mockReturnValue(client);

    const result = await run({ key_name: 'deploy bot' });
    expect(result.details.success).toBe(true);
    expect(host.requestStepUp).toHaveBeenCalledTimes(1);
    expect(host.requestStepUp).toHaveBeenCalledWith({
      databaseId: 'db-1',
      databaseName: 'demo',
      authEndpoint: AUTH_ENDPOINT,
    });
    expect(client.mutation.createApiKey).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(result)).not.toContain(PLAINTEXT);
  });

  it('instructs instead of retrying when the host lacks the step-up hook', async () => {
    useContext();
    mockGetHost.mockReturnValue(makeHost({ requestStepUp: undefined }) as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = makeClient([STEP_UP]);
    mockCreateClient.mockReturnValue(client);

    const result = await run({ key_name: 'deploy bot' });
    expect(result.details.success).toBe(false);
    expect(result.failure).toMatchObject({ code: 'step-up-required', message: expect.stringContaining('attribute fresh_auth, met by password'), hint: expect.stringMatching(/sign in again/i) });
    expect(client.mutation.createApiKey).toHaveBeenCalledTimes(1);
  });

  it.each<[string, Record<string, unknown>]>([
    ['can ask for a password', {}],
    ['cannot ask for a password', { requestStepUp: undefined }]
  ])('fails without the password dialog for a refusal that a password cannot meet, on a host that %s', async (_what, hostWithout) => {
    useContext();
    const host = makeHost(hostWithout);
    mockGetHost.mockReturnValue(host as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = makeClient([refusedMint({ attribute: 'mfa', methods: ['totp'] }), MINTED]);
    mockCreateClient.mockReturnValue(client);

    const result = await run({ key_name: 'deploy bot' });
    expect(result.failure).toEqual({
      code: 'step-up-required',
      message: 'Creating this key needs a recent sign-in of the app user (attribute mfa, met by totp). Signing in again with your password alone will not meet it, so this host did not ask for one. No key was minted.',
      hint: 'The person must meet it with the method the message names, then retry.'
    });
    if (host.requestStepUp) expect(host.requestStepUp).not.toHaveBeenCalled();
    expect(client.mutation.createApiKey).toHaveBeenCalledTimes(1);
    expect(host.deliverSecret).not.toHaveBeenCalled();
  });

  it('opens the password dialog once for a refusal that names no attribute', async () => {
    useContext();
    const host = makeHost();
    mockGetHost.mockReturnValue(host as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = makeClient([refusedMint(), MINTED]);
    mockCreateClient.mockReturnValue(client);

    const result = await run({ key_name: 'deploy bot' });
    expect(result.details.success).toBe(true);
    expect(host.requestStepUp).toHaveBeenCalledTimes(1);
    expect(client.mutation.createApiKey).toHaveBeenCalledTimes(2);
  });

  it.each<[string, unknown, string]>([
    ['no attribute', refusedMint(), 'Creating this key needs a recent sign-in of the app user, and this host cannot ask for one.'],
    ['a password', STEP_UP, 'Creating this key needs a recent sign-in of the app user (attribute fresh_auth, met by password), and this host cannot ask for one.']
  ])('keeps telling the person to sign in again in the app when the refusal names %s', async (_what, mint, message) => {
    useContext();
    const host = makeHost({ requestStepUp: undefined });
    mockGetHost.mockReturnValue(host as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = makeClient([mint]);
    mockCreateClient.mockReturnValue(client);

    const result = await run({ key_name: 'deploy bot' });
    expect(result.failure).toEqual({
      code: 'step-up-required',
      message,
      hint: 'Sign in again in the app (verify your password), then retry.'
    });
    expect(client.mutation.createApiKey).toHaveBeenCalledTimes(1);
  });

  it('fails without minting when the user declines step-up', async () => {
    useContext();
    const host = makeHost({ requestStepUp: jest.fn(async () => false) });
    mockGetHost.mockReturnValue(host as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    const client = makeClient([STEP_UP, MINTED]);
    mockCreateClient.mockReturnValue(client);

    const result = await run({ key_name: 'deploy bot' });
    expect(result.details.success).toBe(false);
    expect(result.details.message).toMatch(/not completed/);
    expect(result.details.message).toContain('attribute fresh_auth, met by password');
    expect(client.mutation.createApiKey).toHaveBeenCalledTimes(1);
    expect(host.deliverSecret).not.toHaveBeenCalled();
  });

  it('keeps the plaintext out of failure results too', async () => {
    useContext();
    const host = makeHost({
      deliverSecret: jest.fn(async () => {
        throw new Error('env write failed');
      }),
    });
    mockGetHost.mockReturnValue(host as never);
    mockToken.mockResolvedValue({ token: 'tok' });
    mockCreateClient.mockReturnValue(makeClient([MINTED]));

    const result = await run({ key_name: 'deploy bot' });
    expect(result.details.success).toBe(false);
    expect(JSON.stringify(result)).not.toContain(PLAINTEXT);
  });
});

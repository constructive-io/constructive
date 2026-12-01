const mockCacheGet = jest.fn();
const mockCacheGraphileInstance = jest.fn();
const mockCreateGraphileInstance = jest.fn();
const mockMakeIntrospectionWiring = jest.fn();
const mockCreateGrafastCacheLimitsPreset = jest.fn();

jest.mock('graphile-cache', () => ({
  cacheGraphileInstance: mockCacheGraphileInstance,
  createGraphileInstance: mockCreateGraphileInstance,
  disposeUncachedEntry: jest.requireActual('graphile-cache').disposeUncachedEntry,
  graphileCache: {
    get: mockCacheGet,
    delete: jest.fn(),
    clear: jest.fn()
  }
}));

jest.mock('@pgpmjs/server-utils', () => ({
  svcCache: { delete: jest.fn(), clear: jest.fn() }
}));

jest.mock('graphile-settings', () => ({
  createConstructivePreset: jest.fn(() => ({})),
  createGrafastCacheLimitsPreset: mockCreateGrafastCacheLimitsPreset
}));

jest.mock('../../middleware/graphile-introspection', () => ({
  makeIntrospectionWiring: mockMakeIntrospectionWiring
}));

jest.mock('../../middleware/api', () => ({
  getApiConfig: jest.fn(),
  isApiError: (result: { errorHtml?: unknown } | null | undefined) =>
    !!result && typeof result.errorHtml === 'string'
}));

jest.mock('@constructive-io/graphql-env', () => ({
  ...jest.requireActual('@constructive-io/graphql-env'),
  getEnvOptions: jest.fn(jest.requireActual('@constructive-io/graphql-env').getEnvOptions)
}));

import * as graphqlEnv from '@constructive-io/graphql-env';
import type { ConstructiveOptions } from '@constructive-io/graphql-types';
import { Logger } from '@pgpmjs/logger';
import type { Request, Response as ExpressResponse } from 'express';
import { readFileSync } from 'fs';
import type { GraphileConfig } from 'graphile-config';
import { DocumentNode, ExecutionResult, Kind, ObjectTypeDefinitionNode, parse } from 'graphql';
import http from 'http';
import type { AddressInfo } from 'net';
import { join } from 'path';

import { verifyCaptchaToken } from '../../captcha/providers';
import { graphile } from '../../middleware/graphile';
import { CAPTCHA_PROTECTED_FIELDS, protectedMutationFields } from '../captcha-plugin';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SECRET = 'test-secret';
const SIGN_UP = parse('mutation { signUp { result { accessToken } } }');

const schemaPath = join(__dirname, '..', '..', '..', '..', '..', 'sdk', 'constructive-sdk', 'schemas', 'auth.graphql');

const schemaMutationFields = (): string[] => {
  const mutation = parse(readFileSync(schemaPath, 'utf8')).definitions.find(
    (def): def is ObjectTypeDefinitionNode =>
      def.kind === Kind.OBJECT_TYPE_DEFINITION && def.name.value === 'Mutation'
  );
  return mutation?.fields?.map((field) => field.name.value) ?? [];
};

const stopped = (field: string): string[] => protectedMutationFields(parse(`mutation { ${field} }`));

describe('the fields the gate stops', () => {
  it('are all Mutation fields of the auth schema', () => {
    const missing = [...CAPTCHA_PROTECTED_FIELDS].filter((name) => !schemaMutationFields().includes(name));

    expect(missing).toEqual([]);
  });

  it('are the fields that create an account or send a message, and no others', () => {
    expect([...CAPTCHA_PROTECTED_FIELDS].sort()).toEqual(
      ['forgotPassword', 'requestMagicLink', 'sendSmsOtp', 'sendVerificationEmail', 'signUp'].sort()
    );
  });

  it.each([
    'signIn',
    'signInSmsOtp',
    'signInMagicLink',
    'signUpMagicLink',
    'signUpSms',
    'resetPassword',
    'verifyEmail',
    'sendMfaChallengeCode'
  ])('lets %s through without a token', (field) => {
    expect(stopped(field)).toEqual([]);
  });
});

type Outbound = { url: string; secret: string | null; response: string | null };

type GateCall = { enableCaptcha?: boolean; token?: string; document?: DocumentNode };

/**
 * The plugin's `execute` hook, typed by what this test hands it: a plain
 * async `next` and an event built here. grafserv type-checks the hook where
 * the plugin declares it.
 */
type Execute = (
  next: () => Promise<ExecutionResult>,
  event: { args: { document: DocumentNode; operationName?: string; requestContext: object } }
) => Promise<ExecutionResult>;

const siteverifyAnswer = (success: boolean, hostname = 'example.com'): Promise<Response> =>
  Promise.resolve(
    new Response(
      JSON.stringify(
        success ? { success: true, hostname } : { success: false, 'error-codes': ['invalid-input-response'] }
      ),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )
  );

const gate = async (
  plugin: GraphileConfig.Plugin,
  { enableCaptcha = true, token, document = SIGN_UP }: GateCall = {}
) => {
  let executed: ExecutionResult | undefined;
  const req = {
    get: (name: string) => (name === 'x-captcha-token' ? token : undefined),
    api: { authSettings: { enableCaptcha } }
  };
  const result = await (plugin.grafast.middleware.execute as Execute)(
    async () => {
      executed = { data: { signUp: { result: { accessToken: 'session-token' } } } };
      return executed;
    },
    { args: { document, requestContext: { expressv4: { req } } } }
  );

  return {
    codes: (result.errors ?? []).map((error) => error.extensions?.code),
    ran: executed !== undefined
  };
};

const gateBuiltFor = async (options: ConstructiveOptions): Promise<GraphileConfig.Plugin> => {
  mockCreateGraphileInstance.mockClear();
  const request = {
    requestId: 'request-id',
    svc_key: 'service-key',
    api: { tenantPool: {}, anonRole: 'anonymous', roleName: 'authenticated', schema: ['app_public'] },
    get: (): undefined => undefined
  } as unknown as Request;
  await graphile(options)(request, { headersSent: false } as unknown as ExpressResponse, jest.fn());

  const { preset } = mockCreateGraphileInstance.mock.calls[0][0];
  return preset.plugins.find((plugin: GraphileConfig.Plugin) => plugin.name === 'CaptchaPlugin');
};

describe('the captcha gate', () => {
  const realFetch = globalThis.fetch;
  let outbound: Outbound[];
  let siteverify: (token: string | null, init?: RequestInit) => Promise<Response>;
  let withSecret: GraphileConfig.Plugin;
  let withoutSecret: GraphileConfig.Plugin;
  let expectingLaunchql: GraphileConfig.Plugin;

  beforeAll(async () => {
    mockCacheGet.mockReturnValue(undefined);
    mockCacheGraphileInstance.mockResolvedValue(undefined);
    mockCreateGraphileInstance.mockResolvedValue({ handler: jest.fn() });
    mockMakeIntrospectionWiring.mockReturnValue({ presets: [], pgService: {} });
    mockCreateGrafastCacheLimitsPreset.mockReturnValue({});

    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const params = new URLSearchParams(String(init?.body));
      outbound.push({ url, secret: params.get('secret'), response: params.get('response') });
      if (url !== SITEVERIFY_URL) throw new Error(`unexpected outbound request to ${url}`);
      return siteverify(params.get('response'), init);
    });

    withSecret = await gateBuiltFor({ captcha: { secretKey: SECRET } });
    withoutSecret = await gateBuiltFor({});
    expectingLaunchql = await gateBuiltFor({
      captcha: { secretKey: SECRET, expectedHostnames: ['launchql.dev'] }
    });
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    outbound = [];
    siteverify = async (token) => siteverifyAnswer(token?.startsWith('good') ?? false);
  });

  describe('with one sign-up', () => {
    it('refuses without a token, before it calls the verifier', async () => {
      expect(await gate(withSecret)).toEqual({ codes: ['CAPTCHA_REQUIRED'], ran: false });
      expect(outbound).toEqual([]);
    });

    it('lets the mutation run for a token the verifier accepts', async () => {
      expect(await gate(withSecret, { token: 'good-token' })).toEqual({ codes: [], ran: true });
      expect(outbound).toEqual([{ url: SITEVERIFY_URL, secret: SECRET, response: 'good-token' }]);
    });

    it('refuses a token the verifier rejects', async () => {
      expect(await gate(withSecret, { token: 'bad-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      expect(outbound).toEqual([{ url: SITEVERIFY_URL, secret: SECRET, response: 'bad-token' }]);
    });

    it('refuses when the verifier cannot be reached', async () => {
      siteverify = async () => {
        throw new Error('connect ECONNREFUSED');
      };

      expect(await gate(withSecret, { token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      expect(outbound).toHaveLength(1);
    });

    it('refuses when the server has no secret, without calling the verifier', async () => {
      expect(await gate(withoutSecret, { token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      expect(outbound).toEqual([]);
    });

    it('refuses every token on a server that still sets only RECAPTCHA_SECRET_KEY', async () => {
      const plugin = await gateBuiltFor({ captcha: graphqlEnv.getGraphQLEnvVars({ RECAPTCHA_SECRET_KEY: 'old-secret' }).captcha });

      expect(await gate(plugin, { token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      expect(outbound).toEqual([]);
    });

    it('skips the check when the tenant has it off', async () => {
      expect(await gate(withSecret, { enableCaptcha: false })).toEqual({ codes: [], ran: true });
      expect(outbound).toEqual([]);
    });

    it('logs a rejected token at warn with the verifier error code, and keeps a missing token unlogged', async () => {
      const info = jest.spyOn(Logger.prototype, 'info').mockImplementation(() => undefined);
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const debug = jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);

      try {
        expect(await gate(withSecret)).toEqual({ codes: ['CAPTCHA_REQUIRED'], ran: false });
        expect(info).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
        expect(debug).not.toHaveBeenCalled();

        expect(await gate(withSecret, { token: 'bad-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
        expect(warn).toHaveBeenCalledTimes(1);
        const line = String(warn.mock.calls[0][0]);
        expect(line).toContain('invalid-input-response');
        expect(line).not.toContain(SECRET);
        expect(line).not.toContain('bad-token');
        expect(debug).not.toHaveBeenCalled();
        expect(error).not.toHaveBeenCalled();
      } finally {
        info.mockRestore();
        warn.mockRestore();
        error.mockRestore();
        debug.mockRestore();
      }
    });

    describe('on a server that expects launchql.dev', () => {
      it('refuses a token the verifier reports from another hostname', async () => {
        siteverify = async () => siteverifyAnswer(true, 'example.com');

        expect(await gate(expectingLaunchql, { token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      });

      it('lets the mutation run for a token the verifier reports from a subdomain', async () => {
        siteverify = async () => siteverifyAnswer(true, 'auth.launchql.dev');

        expect(await gate(expectingLaunchql, { token: 'good-token' })).toEqual({ codes: [], ran: true });
      });

      it('answers with the code, and not a thrown message, when the list holds an entry that is not a string', async () => {
        const plugin = await gateBuiltFor({
          captcha: { secretKey: SECRET, expectedHostnames: ['launchql.dev', 42] as unknown as string[] }
        });

        expect(await gate(plugin, { token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      });
    });
  });

  describe('with a document that selects sign-up more than once', () => {
    it('lets one token cover a sign-up selected directly and in a fragment, which GraphQL runs once', async () => {
      const document = parse(
        'mutation { signUp { result { accessToken } } ...F } fragment F on Mutation { signUp { result { accessToken } } }'
      );

      expect(await gate(withSecret, { token: 'good-token', document })).toEqual({ codes: [], ran: true });
      expect(outbound).toHaveLength(1);
    });

    it('refuses one token for two sign-ups under aliases, which GraphQL runs twice', async () => {
      const document = parse(
        'mutation { a: signUp { result { accessToken } } b: signUp { result { accessToken } } }'
      );

      expect(await gate(withSecret, { token: 'good-token', document })).toEqual({ codes: ['CAPTCHA_REQUIRED'], ran: false });
      expect(outbound).toEqual([]);
    });
  });

  describe('how the server hands the gate its settings', () => {
    it('builds the gate with the captcha settings a caller passes as a server option', async () => {
      const plugin = await gateBuiltFor({ captcha: { secretKey: 'caller-secret' } });

      expect(await gate(plugin, { token: 'good-token' })).toEqual({ codes: [], ran: true });
      expect(outbound).toEqual([{ url: SITEVERIFY_URL, secret: 'caller-secret', response: 'good-token' }]);
    });

    it('reads nothing from the environment while it handles a request', async () => {
      const readOptions = jest.mocked(graphqlEnv.getEnvOptions);
      const readsBefore = readOptions.mock.calls.length;

      expect(await gate(withSecret, { token: 'good-token' })).toEqual({ codes: [], ran: true });
      expect(readOptions.mock.calls.length).toBe(readsBefore);
    });
  });

  describe('checking a token', () => {
    const check = () => verifyCaptchaToken('good-token', { secretKey: SECRET });

    it('accepts a token the verifier answers success for', async () => {
      expect(await check()).toEqual({ outcome: 'accepted' });
      expect(outbound).toEqual([{ url: SITEVERIFY_URL, secret: SECRET, response: 'good-token' }]);
    });

    it('refuses with the verifier error codes when the answer is a rejection', async () => {
      siteverify = async () => siteverifyAnswer(false);

      expect(await check()).toEqual({ outcome: 'refused', reason: 'rejected', detail: 'invalid-input-response' });
    });

    it('refuses without a request when the secret is not set', async () => {
      expect(await verifyCaptchaToken('good-token')).toEqual({ outcome: 'refused', reason: 'missing-secret' });
      expect(await verifyCaptchaToken('good-token', {})).toEqual({ outcome: 'refused', reason: 'missing-secret' });
      expect(outbound).toEqual([]);
    });

    it('refuses when the service answers with an error status', async () => {
      siteverify = async () => new Response('upstream unavailable', { status: 503 });

      expect(await check()).toEqual({ outcome: 'refused', reason: 'unreachable', detail: 'HTTP 503' });
    });

    it('refuses a redirect without following it to the target', async () => {
      let targetRequests = 0;
      const target = http.createServer((_req, res) => {
        targetRequests += 1;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ success: true, hostname: 'example.com' }));
      });
      await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
      const targetPort = (target.address() as AddressInfo).port;

      const stub = http.createServer((_req, res) => {
        res.writeHead(307, { location: `http://127.0.0.1:${targetPort}/sink` });
        res.end();
      });
      await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve));
      const stubPort = (stub.address() as AddressInfo).port;

      try {
        siteverify = (_token, init) => realFetch(`http://127.0.0.1:${stubPort}/siteverify`, init);

        expect(await check()).toEqual({ outcome: 'refused', reason: 'unreachable', detail: 'HTTP 307' });
        expect(targetRequests).toBe(0);
      } finally {
        await new Promise<void>((resolve) => stub.close(() => resolve()));
        await new Promise<void>((resolve) => target.close(() => resolve()));
      }
    });

    it.each([
      ['a body that is not JSON', async () => new Response('<html>login</html>', { status: 200 })],
      ['a JSON body that is not an object', async () => new Response('true', { status: 200 })],
      ['an object without a boolean success', async () => new Response('{"hostname":"example.com"}', { status: 200 })]
    ])('refuses an answer it cannot read: %s', async (_case, answer) => {
      siteverify = answer;

      expect(await check()).toEqual({ outcome: 'refused', reason: 'malformed' });
    });

    it('refuses, instead of throwing, when the answer cannot be read after it arrived', async () => {
      siteverify = async () =>
        ({
          ok: true,
          json: async () =>
            Object.defineProperty({}, 'success', {
              get() {
                throw new Error('unreadable field');
              }
            })
        }) as Response;

      expect(await check()).toEqual({ outcome: 'refused', reason: 'malformed' });
    });

    describe('with a list of expected hostnames', () => {
      const reportedFrom = async (hostname: string, expectedHostnames: unknown) => {
        siteverify = async () => siteverifyAnswer(true, hostname);

        return verifyCaptchaToken('good-token', { secretKey: SECRET, expectedHostnames: expectedHostnames as string[] });
      };

      it.each([
        ['auth.launchql.dev', ['launchql.dev']],
        ['launchql.dev', ['launchql.dev']],
        ['x.auth.launchql.dev', ['auth.launchql.dev']],
        ['app.constructive.sh', ['launchql.dev', 'constructive.sh']],
        ['AUTH.LaunchQL.dev', ['launchql.dev']],
        ['my-app-1.launchql.dev', ['my-app-1.launchql.dev']],
        ['localhost', ['localhost']]
      ])('accepts a token the verifier reports from %s when the list is %j', async (hostname, list) => {
        expect(await reportedFrom(hostname, list)).toEqual({ outcome: 'accepted' });
      });

      it.each([
        ['example.com', ['launchql.dev']],
        ['evillaunchql.dev', ['launchql.dev']],
        ['launchql.dev.attacker.example', ['launchql.dev']],
        ['launchql.dev', ['auth.launchql.dev']],
        ['auth.launchql.dev.', ['launchql.dev']],
        ['launchql.dev.', ['launchql.dev']]
      ])('refuses a token the verifier reports from %s when the list is %j', async (hostname, list) => {
        expect(await reportedFrom(hostname, list)).toEqual({ outcome: 'refused', reason: 'hostname', detail: hostname });
      });

      it('accepts a token from any host when the list is empty, which means no hostname rule by design', async () => {
        expect(await reportedFrom('example.com', [])).toEqual({ outcome: 'accepted' });
      });

      it.each([
        ['is empty', ['launchql.dev', '']],
        ['is blank', ['launchql.dev', ' ']],
        ['is not a string', ['launchql.dev', 42]],
        ['has a leading dot', ['.launchql.dev']],
        ['has a trailing dot', ['launchql.dev.']],
        ['is a bare wildcard', ['*.']],
        ['has a wildcard prefix', ['*.launchql.dev']],
        ['includes a port', ['launchql.dev:443']],
        ['includes a scheme', ['https://launchql.dev']],
        ['includes a path', ['launchql.dev/login']],
        ['is joined by semicolons', ['launchql.dev;constructive.sh']],
        ['contains consecutive dots', ['launchql..dev']],
        ['starts a label with a hyphen', ['-launchql.dev']],
        ['ends a label with a hyphen', ['launchql-.dev']],
        ['contains spaces', ['launchql.dev constructive.sh']]
      ])('refuses a token with hostname-list when an entry %s', async (_case, expectedHostnames) => {
        expect(await reportedFrom('auth.launchql.dev', expectedHostnames)).toEqual({
          outcome: 'refused',
          reason: 'hostname-list'
        });
      });

      it('refuses even a matching trailing-dot hostname when the entry has a trailing dot', async () => {
        expect(await reportedFrom('launchql.dev.', ['launchql.dev.'])).toEqual({
          outcome: 'refused',
          reason: 'hostname-list'
        });
      });

      it.each([
        ['its only entry is empty', ['']],
        ['it is one hostname and not a list', 'launchql.dev'],
        ['it is a number', 5]
      ])('refuses a token from any host when the list is not a list of hostnames because %s', async (_case, expectedHostnames) => {
        expect(await reportedFrom('auth.launchql.dev', expectedHostnames)).toEqual({
          outcome: 'refused',
          reason: 'hostname-list'
        });
      });

      it.each([
        ['blank', ''],
        ['spaces only', '   '],
        ['commas only', ',,'],
        ['trailing comma', 'launchql.dev,']
      ])('refuses every token when CAPTCHA_EXPECTED_HOSTNAMES is %s', async (_case, raw) => {
        const settings = graphqlEnv.getGraphQLEnvVars({
          CAPTCHA_SECRET_KEY: SECRET,
          CAPTCHA_EXPECTED_HOSTNAMES: raw
        }).captcha;
        siteverify = async () => siteverifyAnswer(true, 'auth.launchql.dev');

        expect(await verifyCaptchaToken('good-token', settings)).toEqual({
          outcome: 'refused',
          reason: 'hostname-list'
        });
      });

      it('refuses a token whose answer reports no hostname when the list is ["launchql.dev"]', async () => {
        siteverify = async () => new Response('{"success":true}', { status: 200 });

        expect(await verifyCaptchaToken('good-token', { secretKey: SECRET, expectedHostnames: ['launchql.dev'] })).toEqual({
          outcome: 'refused',
          reason: 'hostname'
        });
      });
    });
  });
});

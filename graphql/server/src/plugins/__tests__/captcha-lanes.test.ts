const mockCacheGet = jest.fn();
const mockCacheGraphileInstance = jest.fn();
const mockCreateGraphileInstance = jest.fn();
const mockMakeIntrospectionWiring = jest.fn();
const mockCreateGrafastCacheLimitsPreset = jest.fn();

jest.mock('graphile-cache', () => ({
  cacheGraphileInstance: mockCacheGraphileInstance,
  createGraphileInstance: mockCreateGraphileInstance,
  disposeUncachedEntry: jest.requireActual('graphile-cache').disposeUncachedEntry,
  cacheEvents: { onEviction: jest.fn() },
  graphileCache: {
    get: mockCacheGet,
    delete: jest.fn(),
    clear: jest.fn()
  }
}));

jest.mock('@pgpmjs/server-utils', () => ({
  svcCache: { delete: jest.fn(), clear: jest.fn() },
  trustProxy: jest.requireActual('@pgpmjs/server-utils').trustProxy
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

import type { AuthSettings } from '@constructive-io/express-context';
import * as graphqlEnv from '@constructive-io/graphql-env';
import type { ConstructiveOptions } from '@constructive-io/graphql-types';
import { Logger } from '@pgpmjs/logger';
import { trustProxy } from '@pgpmjs/server-utils';
import { createHash } from 'crypto';
import { once } from 'events';
import express, { type Request, type Response as ExpressResponse } from 'express';
import { readFileSync } from 'fs';
import type { GraphileConfig } from 'graphile-config';
import { DocumentNode, ExecutionResult, Kind, ObjectTypeDefinitionNode, parse } from 'graphql';
import http from 'http';
import { join } from 'path';
import supertest from 'supertest';

import { widgetOf } from '../../captcha/providers';
import { graphile } from '../../middleware/graphile';
import { CAPTCHA_PROTECTED_FIELDS, protectedMutationFields } from '../captcha-plugin';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SECRET = 'test-secret';
const SITE_KEY = '0x4AAAAAAAsite-key-of-this-server';
const DEFAULT_HOST = 'app.tenant.example';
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

type Outbound = { url: string; secret: string | null; response: string | null; remoteip: string | null };

type GateCall = {
  authSettings?: AuthSettings;
  token?: string;
  document?: DocumentNode;
  hostname?: string;
  clientIp?: string | null;
};

/**
 * The plugin's `execute` hook, typed by what this test hands it: a plain
 * async `next` and an event built here. grafserv type-checks the hook where
 * the plugin declares it.
 */
type Execute = (
  next: () => Promise<ExecutionResult>,
  event: { args: { document: DocumentNode; operationName?: string; requestContext: object } }
) => Promise<ExecutionResult>;

const siteverifyAnswer = (success: boolean, hostname = DEFAULT_HOST): Promise<Response> =>
  Promise.resolve(
    new Response(
      JSON.stringify(
        success ? { success: true, hostname } : { success: false, 'error-codes': ['invalid-input-response'] }
      ),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )
  );

const REALM_WITH_SERVER_KEY: AuthSettings = { enableCaptcha: true, captchaSiteKey: SITE_KEY };

/**
 * Without `authSettings` the realm has the check on and the server's site
 * key. Passing it lets a test name an absent key. `clientIp: null` is a
 * request that carries no client IP.
 */
const gate = async (
  plugin: GraphileConfig.Plugin,
  {
    authSettings = REALM_WITH_SERVER_KEY,
    token,
    document = SIGN_UP,
    hostname = DEFAULT_HOST,
    clientIp = '203.0.113.10' as string | null
  }: GateCall = {}
) => {
  let executed: ExecutionResult | undefined;
  const req = {
    get: (name: string) => (name === 'x-captcha-token' ? token : name === 'host' ? hostname : undefined),
    clientIp: clientIp ?? undefined,
    api: { authSettings }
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

/**
 * Sends one gated sign-up to the gate as a real request, on an app that
 * trusts every peer the way a deployed server does. The headers reach the
 * gate as Express reads them, so a case can send `X-Forwarded-Host`.
 */
const gateOverHttp = async (
  plugin: GraphileConfig.Plugin,
  headers: Record<string, string>
): Promise<{ codes: unknown[]; ran: boolean }> => {
  let executed: ExecutionResult | undefined;
  const app = express();
  trustProxy(app, true);
  app.post('/graphql', async (req: Request, res: ExpressResponse) => {
    req.api = { authSettings: REALM_WITH_SERVER_KEY } as Request['api'];
    const result = await (plugin.grafast.middleware.execute as Execute)(
      async () => {
        executed = { data: { signUp: { result: { accessToken: 'session-token' } } } };
        return executed;
      },
      { args: { document: SIGN_UP, requestContext: { expressv4: { req } } } }
    );
    res.json(result);
  });
  const listener = http.createServer(app).listen(0, '127.0.0.1');
  await once(listener, 'listening');

  const answer = await supertest(listener).post('/graphql').set(headers).send();
  await new Promise((resolve) => listener.close(resolve));

  return {
    codes: ((answer.body as ExecutionResult).errors ?? []).map((error) => error.extensions?.code),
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
  let outbound: Outbound[];
  let siteverify: (token: string | null, init?: RequestInit) => Promise<Response>;
  let withSecret: GraphileConfig.Plugin;
  let withoutSecret: GraphileConfig.Plugin;
  let expectingLaunchql: GraphileConfig.Plugin;

  beforeAll(async () => {
    mockCacheGet.mockReturnValue(undefined);
    mockCacheGraphileInstance.mockResolvedValue(undefined);
    mockCreateGraphileInstance.mockResolvedValue({ handler: jest.fn() });
    mockMakeIntrospectionWiring.mockReturnValue({ pgService: {}, pgMultipassIntrospection: true, plugins: [] });
    mockCreateGrafastCacheLimitsPreset.mockReturnValue({});

    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const params = new URLSearchParams(String(init?.body));
      outbound.push({
        url,
        secret: params.get('secret'),
        response: params.get('response'),
        remoteip: params.get('remoteip')
      });
      if (url !== SITEVERIFY_URL) throw new Error(`unexpected outbound request to ${url}`);
      return siteverify(params.get('response'), init);
    });

    withSecret = await gateBuiltFor({ captcha: { secretKey: SECRET, siteKey: SITE_KEY } });
    withoutSecret = await gateBuiltFor({ captcha: { siteKey: SITE_KEY } });
    expectingLaunchql = await gateBuiltFor({
      captcha: { secretKey: SECRET, siteKey: SITE_KEY, expectedHostnames: ['launchql.dev'] }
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
      expect(outbound).toEqual([
        { url: SITEVERIFY_URL, secret: SECRET, response: 'good-token', remoteip: '203.0.113.10' }
      ]);
    });

    it('passes the hostname of the request to the verifier as the host a token must come from', async () => {
      siteverify = async () => siteverifyAnswer(true, 'tenant-42.app.constructive.io');

      expect(await gate(withSecret, { token: 'good-token', hostname: 'tenant-42.app.constructive.io' })).toEqual({
        codes: [],
        ran: true
      });
      siteverify = async () => siteverifyAnswer(true, 'example.com');

      expect(await gate(withSecret, { token: 'good-token', hostname: 'tenant-42.app.constructive.io' })).toEqual({
        codes: ['CAPTCHA_FAILED'],
        ran: false
      });
    });

    it('omits remoteip when the request carries no client IP', async () => {
      await gate(withSecret, { token: 'good-token', clientIp: null });

      expect(outbound[0].remoteip).toBeNull();
    });

    /** Silences the three log levels for one test. Restores only its own spies: the suite's `fetch` spy must survive. */
    const captureLogs = () => {
      const silent = (): void => undefined;
      const info = jest.spyOn(Logger.prototype, 'info').mockImplementation(silent);
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(silent);
      const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(silent);
      return {
        info,
        warn,
        error,
        restore: () => {
          info.mockRestore();
          warn.mockRestore();
          error.mockRestore();
        }
      };
    };

    it.each([
      ['a blank key', ''],
      ['a null key', null],
      ['an undefined key', undefined],
      ['a whitespace key', '   ']
    ])('refuses, at error level and without calling the verifier, when the realm has %s', async (_case, captchaSiteKey) => {
      const logs = captureLogs();

      try {
        expect(
          await gate(withSecret, {
            token: 'good-token',
            authSettings: { enableCaptcha: true, captchaSiteKey }
          })
        ).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
        expect(outbound).toEqual([]);
        expect(logs.error).toHaveBeenCalledTimes(1);
        expect(String(logs.error.mock.calls[0][0])).toContain('site-key-missing');
        expect(logs.warn).not.toHaveBeenCalled();
        expect(logs.info).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });

    it('refuses, at error level and without calling the verifier, a request with no token when the realm has a blank key', async () => {
      const logs = captureLogs();

      try {
        expect(await gate(withSecret, { authSettings: { enableCaptcha: true, captchaSiteKey: '' } })).toEqual({
          codes: ['CAPTCHA_FAILED'],
          ran: false
        });
        expect(outbound).toEqual([]);
        expect(logs.error).toHaveBeenCalledTimes(1);
        expect(String(logs.error.mock.calls[0][0])).toContain('site-key-missing');
        expect(logs.warn).not.toHaveBeenCalled();
        expect(logs.info).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });

    it('refuses a token whose widget belongs to a site key this server does not verify for, and logs no raw key', async () => {
      const logs = captureLogs();
      const foreignKey = '0x4AAAAAAAanother-site-key';

      try {
        expect(
          await gate(withSecret, {
            token: 'good-token',
            authSettings: { enableCaptcha: true, captchaSiteKey: foreignKey }
          })
        ).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
        expect(outbound).toEqual([]);
        expect(logs.error).toHaveBeenCalledTimes(1);
        const line = String(logs.error.mock.calls[0][0]);
        expect(line).toContain('site-key-foreign');
        expect(line).not.toContain(foreignKey);
        expect(line).not.toContain(SITE_KEY);
        expect(logs.warn).not.toHaveBeenCalled();
        expect(logs.info).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });

    it('accepts the realm site key when it differs from the server setting only in surrounding whitespace', async () => {
      expect(
        await gate(withSecret, {
          token: 'good-token',
          authSettings: { enableCaptcha: true, captchaSiteKey: `  ${SITE_KEY}  ` }
        })
      ).toEqual({ codes: [], ran: true });
    });

    it('refuses, with and without a token and without calling the verifier, on a server that has no site key setting while the realm has one', async () => {
      const logs = captureLogs();
      const plugin = await gateBuiltFor({ captcha: { secretKey: SECRET } });

      try {
        expect(await gate(plugin, { token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
        expect(await gate(plugin)).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
        expect(outbound).toEqual([]);
        expect(logs.error).toHaveBeenCalledTimes(2);
        const line = String(logs.error.mock.calls[0][0]);
        expect(line).toContain('site-key-foreign');
        expect(line).toContain('server=unset');
        expect(line).not.toContain(SITE_KEY);
        expect(logs.warn).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });

    const testingKeyAnswer = (success: boolean): Promise<Response> =>
      Promise.resolve(
        new Response(
          JSON.stringify(
            success
              ? { success: true, hostname: 'example.com', metadata: { result_with_testing_key: true } }
              : { success: false, 'error-codes': ['timeout-or-duplicate'], metadata: { result_with_testing_key: true } }
          ),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );
    const FOREIGN_HOST = 'tenant-42.app.constructive.io';

    it('lets a token from any host through, and warns on each call, when Cloudflare reports a testing key', async () => {
      siteverify = async () => testingKeyAnswer(true);
      const logs = captureLogs();

      try {
        expect(await gate(expectingLaunchql, { token: 'good-token', hostname: FOREIGN_HOST })).toEqual({ codes: [], ran: true });
        expect(await gate(expectingLaunchql, { token: 'good-token', hostname: FOREIGN_HOST })).toEqual({ codes: [], ran: true });

        expect(logs.warn).toHaveBeenCalledTimes(2);
        expect(logs.warn.mock.calls.map((call) => String(call[0]))).toEqual([
          expect.stringContaining('testing key'),
          expect.stringContaining('testing key')
        ]);
        expect(String(logs.warn.mock.calls[0][0])).toContain('does not check for bots');
      } finally {
        logs.restore();
      }
    });

    it('still refuses a token Cloudflare does not accept when it reports a testing key, and warns', async () => {
      siteverify = async () => testingKeyAnswer(false);
      const logs = captureLogs();

      try {
        expect(await gate(expectingLaunchql, { token: 'good-token', hostname: FOREIGN_HOST })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
        expect(logs.warn).toHaveBeenCalledTimes(2);
        expect(String(logs.warn.mock.calls[0][0])).toContain('testing key');
        expect(String(logs.warn.mock.calls[1][0])).toContain('rejected');
      } finally {
        logs.restore();
      }
    });

    it('applies the hostname rule when the answer reports no testing key, whatever the site key setting', async () => {
      const testKey = '1x00000000000000000000AA';
      const plugin = await gateBuiltFor({
        captcha: { secretKey: SECRET, siteKey: testKey, expectedHostnames: ['launchql.dev'] }
      });
      siteverify = async () => siteverifyAnswer(true, 'example.com');

      expect(
        await gate(plugin, { token: 'good-token', authSettings: { enableCaptcha: true, captchaSiteKey: testKey } })
      ).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
    });

    it('does not warn about a testing key when Cloudflare reports none', async () => {
      siteverify = async () => siteverifyAnswer(true, 'app.launchql.dev');
      const logs = captureLogs();

      try {
        expect(await gate(expectingLaunchql, { token: 'good-token' })).toEqual({ codes: [], ran: true });
        expect(logs.warn).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });

    it('refuses a token the verifier rejects', async () => {
      expect(await gate(withSecret, { token: 'bad-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      expect(outbound).toEqual([
        { url: SITEVERIFY_URL, secret: SECRET, response: 'bad-token', remoteip: '203.0.113.10' }
      ]);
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

    it('refuses, at error level and without calling the verifier, a request with no token on a server that has no secret', async () => {
      const logs = captureLogs();

      try {
        expect(await gate(withoutSecret)).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
        expect(outbound).toEqual([]);
        expect(logs.error).toHaveBeenCalledTimes(1);
        expect(String(logs.error.mock.calls[0][0])).toContain('missing-secret');
        expect(logs.warn).not.toHaveBeenCalled();
        expect(logs.info).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });

    it('refuses every token on a server that still sets RECAPTCHA_SECRET_KEY and no CAPTCHA_SECRET_KEY', async () => {
      const plugin = await gateBuiltFor({
        captcha: graphqlEnv.getGraphQLEnvVars({ RECAPTCHA_SECRET_KEY: 'old-secret', CAPTCHA_SITE_KEY: SITE_KEY }).captcha
      });

      expect(await gate(plugin, { token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      expect(outbound).toEqual([]);
    });

    it('skips the check when the tenant has it off', async () => {
      expect(
        await gate(withSecret, { authSettings: { enableCaptcha: false, captchaSiteKey: SITE_KEY } })
      ).toEqual({ codes: [], ran: true });
      expect(outbound).toEqual([]);
    });

    it('skips the site key check too when the tenant has it off and has no site key', async () => {
      const logs = captureLogs();

      try {
        expect(
          await gate(withSecret, { authSettings: { enableCaptcha: false, captchaSiteKey: null } })
        ).toEqual({ codes: [], ran: true });
        expect(outbound).toEqual([]);
        expect(logs.error).not.toHaveBeenCalled();
        expect(logs.warn).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });

    it('reads no site key for a document with no gated field, so a realm without one can still sign in', async () => {
      const logs = captureLogs();
      const plugin = await gateBuiltFor({ captcha: { secretKey: SECRET } });

      try {
        expect(
          await gate(plugin, {
            document: parse('mutation { signIn(input: { email: "user@example.com", password: "pw" }) { result { accessToken } } }'),
            authSettings: { enableCaptcha: true, captchaSiteKey: null }
          })
        ).toEqual({ codes: [], ran: true });
        expect(outbound).toEqual([]);
        expect(logs.error).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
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

      it('lets the mutation run for a token solved on a host in the list although the request came from another host, because the two rules are alternatives', async () => {
        siteverify = async () => siteverifyAnswer(true, 'launchql.dev');

        expect(await gate(expectingLaunchql, { token: 'good-token', hostname: 'app.other.example' })).toEqual({
          codes: [],
          ran: true
        });
      });

      it('refuses a token solved on a subdomain of the request host, because the request host rule is an exact match', async () => {
        siteverify = async () => siteverifyAnswer(true, `auth.${DEFAULT_HOST}`);

        expect(await gate(expectingLaunchql, { token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      });

      it.each([
        ['is not a string', ['launchql.dev', 42]],
        ['is empty', ['']],
        ['has a wildcard prefix', ['*.launchql.dev']],
        ['includes a port', ['launchql.dev:443']],
        ['is a bare string and not a list', 'launchql.dev']
      ])('refuses every token with the code, and not a thrown message, when an entry in the list %s', async (_case, expectedHostnames) => {
        const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        const plugin = await gateBuiltFor({
          captcha: { secretKey: SECRET, siteKey: SITE_KEY, expectedHostnames: expectedHostnames as string[] }
        });

        try {
          expect(await gate(plugin, { token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
          expect(outbound).toEqual([]);
          expect(error).toHaveBeenCalledTimes(1);
          expect(String(error.mock.calls[0][0])).toContain('hostname-list');
        } finally {
          error.mockRestore();
        }
      });

      it.each([
        ['blank', ''],
        ['spaces only', '   '],
        ['commas only', ',,'],
        ['trailing comma', 'launchql.dev,']
      ])('refuses every token when CAPTCHA_EXPECTED_HOSTNAMES is %s, as the environment parser hands it on', async (_case, raw) => {
        const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        const plugin = await gateBuiltFor({
          captcha: graphqlEnv.getGraphQLEnvVars({
            CAPTCHA_SECRET_KEY: SECRET,
            CAPTCHA_SITE_KEY: SITE_KEY,
            CAPTCHA_EXPECTED_HOSTNAMES: raw
          }).captcha
        });

        try {
          expect(await gate(plugin, { token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
          expect(outbound).toEqual([]);
          expect(error).toHaveBeenCalledTimes(1);
          expect(String(error.mock.calls[0][0])).toContain('hostname-list');
        } finally {
          error.mockRestore();
        }
      });
    });

    describe('on a server that trusts its proxy', () => {
      const HOST = 'app.test.constructive.io';
      const FORWARDED_HOST = 'solved-elsewhere.example';
      const solveOn = (hostname: string): void => {
        siteverify = async () => siteverifyAnswer(true, hostname);
      };

      it('refuses a token solved on the host of an X-Forwarded-Host header the caller sent, and accepts one solved on the Host header', async () => {
        const headers = { host: HOST, 'x-forwarded-host': FORWARDED_HOST, 'x-captcha-token': 'good-token' };
        solveOn(FORWARDED_HOST);

        expect(await gateOverHttp(withSecret, headers)).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
        solveOn(HOST);

        expect(await gateOverHttp(withSecret, headers)).toEqual({ codes: [], ran: true });
      });

      it('refuses a token solved on another host when the first entry of X-Forwarded-Host is empty and no hostname list is set, so that header cannot drop the host rule', async () => {
        const logs = captureLogs();
        solveOn(FORWARDED_HOST);

        try {
          expect(
            await gateOverHttp(withSecret, { host: HOST, 'x-forwarded-host': ',x', 'x-captcha-token': 'good-token' })
          ).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
          expect(outbound).toHaveLength(1);
          expect(logs.warn).toHaveBeenCalledTimes(1);
          expect(String(logs.warn.mock.calls[0][0])).toContain('hostname:');
        } finally {
          logs.restore();
        }
      });

      it('accepts a token solved on the host of a Host header that carries a port', async () => {
        solveOn('localhost');

        expect(await gateOverHttp(withSecret, { host: 'localhost:3000', 'x-captcha-token': 'good-token' })).toEqual({
          codes: [],
          ran: true
        });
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

    it.each([
      [
        2,
        'mutation { a: signUp { result { accessToken } } b: signUp { result { accessToken } } }'
      ],
      [
        3,
        'mutation { signUp { result { accessToken } } forgotPassword(input: { email: "user@example.com" }) { result } requestMagicLink(input: { email: "new@example.com" }) { result } }'
      ]
    ])('refuses %i gated fields in one operation with CAPTCHA_FAILED, with or without a token, and warns with the count', async (count, query) => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      try {
        expect(await gate(withSecret, { token: 'good-token', document: parse(query) })).toEqual({
          codes: ['CAPTCHA_FAILED'],
          ran: false
        });
        expect(await gate(withSecret, { document: parse(query) })).toEqual({
          codes: ['CAPTCHA_FAILED'],
          ran: false
        });
        expect(outbound).toEqual([]);
        expect(error).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledTimes(2);
        for (const call of warn.mock.calls) {
          expect(String(call[0])).toContain(`${count} gated fields in one operation`);
          expect(String(call[0])).not.toContain(`${count + 1} gated fields`);
        }
      } finally {
        warn.mockRestore();
        error.mockRestore();
      }
    });
  });

  describe('how the server hands the gate its settings', () => {
    it('builds the gate with the captcha settings a caller passes as a server option', async () => {
      const plugin = await gateBuiltFor({ captcha: { secretKey: 'caller-secret', siteKey: SITE_KEY } });

      expect(await gate(plugin, { token: 'good-token' })).toEqual({ codes: [], ran: true });
      expect(outbound).toEqual([
        { url: SITEVERIFY_URL, secret: 'caller-secret', response: 'good-token', remoteip: '203.0.113.10' }
      ]);
    });

    it('reads nothing from the environment while it handles a request', async () => {
      const readOptions = jest.mocked(graphqlEnv.getEnvOptions);
      const readsBefore = readOptions.mock.calls.length;

      expect(await gate(withSecret, { token: 'good-token' })).toEqual({ codes: [], ran: true });
      expect(readOptions.mock.calls.length).toBe(readsBefore);
    });
  });

  describe('the site key a realm names', () => {
    const sha256Prefix = (value: string): string => createHash('sha256').update(value).digest('hex').slice(0, 12);

    it.each([
      ['no auth settings', undefined],
      ['no captchaSiteKey', {}],
      ['a null captchaSiteKey', { captchaSiteKey: null }],
      ['a blank captchaSiteKey', { captchaSiteKey: '   ' }]
    ])('is reported missing when the realm has %s', (_case, authSettings) => {
      expect(widgetOf(authSettings, { siteKey: SITE_KEY })).toEqual({
        outcome: 'refused',
        reason: 'site-key-missing'
      });
    });

    it('is the realm key, trimmed, when it equals the server key', () => {
      expect(widgetOf({ captchaSiteKey: `  ${SITE_KEY}  ` }, { siteKey: `  ${SITE_KEY}  ` })).toEqual({
        outcome: 'accepted',
        siteKey: SITE_KEY
      });
    });

    it('names both keys by SHA-256 prefix and never in raw form when the server holds a different key', () => {
      const serverKey = '0x4AAAAAAAanother-server-key';
      const result = widgetOf({ captchaSiteKey: SITE_KEY }, { siteKey: serverKey });

      expect(result).toEqual({
        outcome: 'refused',
        reason: 'site-key-foreign',
        detail: `realm=sha256:${sha256Prefix(SITE_KEY)} server=sha256:${sha256Prefix(serverKey)}`
      });
      expect(JSON.stringify(result)).not.toContain(SITE_KEY);
      expect(JSON.stringify(result)).not.toContain(serverKey);
    });

    it.each([
      ['a blank key', '   '],
      ['no key', undefined]
    ])('names the server key as unset when the server holds %s', (_case, serverKey) => {
      expect(widgetOf({ captchaSiteKey: SITE_KEY }, { siteKey: serverKey })).toEqual({
        outcome: 'refused',
        reason: 'site-key-foreign',
        detail: `realm=sha256:${sha256Prefix(SITE_KEY)} server=unset`
      });
    });

    it('is compared exactly, so a key that differs from the server key in one character is foreign', () => {
      const near = `${SITE_KEY.slice(0, -1)}z`;

      expect(widgetOf({ captchaSiteKey: near }, { siteKey: SITE_KEY }).outcome).toBe('refused');
    });
  });
});

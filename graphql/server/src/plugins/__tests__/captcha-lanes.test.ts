/**
 * The captcha gate, the way grafserv and the verification service see it.
 *
 * The lane set is read against the auth schema the server exposes: a gated
 * name must be a `Mutation` field, and the fields it stops and lets through
 * are the ones their input decides. A field that takes an address or a phone
 * sends something to it, so it is gated. A field that takes a mailed token or
 * a texted code spends what the user already holds, so it is not.
 *
 * The gate itself is called with the document and the request grafserv hands
 * it. Turnstile's siteverify service is replaced at `fetch`, the server's
 * only way to it, and every outbound request is recorded whatever its host.
 */
import { readFileSync } from 'fs';
import { DocumentNode, ExecutionResult, Kind, ObjectTypeDefinitionNode,parse } from 'graphql';
import { join } from 'path';

import { verifyCaptchaToken } from '../../captcha/providers';
import { CAPTCHA_PROTECTED_FIELDS, CaptchaPlugin, protectedMutationFields } from '../captcha-plugin';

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

  it.each(['signIn', 'signUpMagicLink', 'signUpSms', 'resetPassword', 'sendMfaChallengeCode'])(
    'lets %s through without a token',
    (field) => {
      expect(stopped(field)).toEqual([]);
    }
  );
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

const execute = CaptchaPlugin.grafast.middleware.execute as Execute;

/** One answer from Turnstile's siteverify service. */
const siteverifyAnswer = (success: boolean, hostname = 'example.com'): Promise<Response> =>
  Promise.resolve(
    new Response(
      JSON.stringify(
        success ? { success: true, hostname } : { success: false, 'error-codes': ['invalid-input-response'] }
      ),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )
  );

/** One sign-up through the gate as grafserv calls it: what came back and whether the mutation ran. */
const gate = async ({ enableCaptcha = true, token, document = SIGN_UP }: GateCall = {}) => {
  let executed: ExecutionResult | undefined;
  const req = {
    get: (name: string) => (name === 'x-captcha-token' ? token : undefined),
    api: { authSettings: { enableCaptcha } }
  };
  const result = await execute(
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

describe('the captcha gate', () => {
  let outbound: Outbound[];
  /** The verifier's answer for one token, until a test replaces it. */
  let siteverify: (token: string | null) => Promise<Response>;
  const saved = {
    secret: process.env.CAPTCHA_SECRET_KEY,
    oldSecret: process.env.RECAPTCHA_SECRET_KEY,
    hostnames: process.env.CAPTCHA_EXPECTED_HOSTNAMES
  };

  beforeAll(() => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const params = new URLSearchParams(String(init?.body));
      outbound.push({ url, secret: params.get('secret'), response: params.get('response') });
      if (url !== SITEVERIFY_URL) throw new Error(`unexpected outbound request to ${url}`);
      return siteverify(params.get('response'));
    });
  });

  afterAll(() => {
    jest.restoreAllMocks();
    for (const [name, value] of Object.entries({
      CAPTCHA_SECRET_KEY: saved.secret,
      RECAPTCHA_SECRET_KEY: saved.oldSecret,
      CAPTCHA_EXPECTED_HOSTNAMES: saved.hostnames
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  beforeEach(() => {
    process.env.CAPTCHA_SECRET_KEY = SECRET;
    delete process.env.RECAPTCHA_SECRET_KEY;
    delete process.env.CAPTCHA_EXPECTED_HOSTNAMES;
    outbound = [];
    siteverify = async (token) => siteverifyAnswer(token?.startsWith('good') ?? false);
  });

  describe('with one sign-up', () => {
    it('refuses without a token, before it calls the verifier', async () => {
      expect(await gate()).toEqual({ codes: ['CAPTCHA_REQUIRED'], ran: false });
      expect(outbound).toEqual([]);
    });

    it('lets the mutation run for a token the verifier accepts', async () => {
      expect(await gate({ token: 'good-token' })).toEqual({ codes: [], ran: true });
      expect(outbound).toEqual([{ url: SITEVERIFY_URL, secret: SECRET, response: 'good-token' }]);
    });

    it('refuses a token the verifier rejects', async () => {
      expect(await gate({ token: 'bad-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      expect(outbound).toEqual([{ url: SITEVERIFY_URL, secret: SECRET, response: 'bad-token' }]);
    });

    it('refuses when the verifier cannot be reached', async () => {
      siteverify = async () => {
        throw new Error('connect ECONNREFUSED');
      };

      expect(await gate({ token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      expect(outbound).toHaveLength(1);
    });

    it('refuses when CAPTCHA_SECRET_KEY is not set, without calling the verifier', async () => {
      delete process.env.CAPTCHA_SECRET_KEY;

      expect(await gate({ token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      expect(outbound).toEqual([]);
    });

    it('no longer takes its secret from RECAPTCHA_SECRET_KEY', async () => {
      delete process.env.CAPTCHA_SECRET_KEY;
      process.env.RECAPTCHA_SECRET_KEY = 'old-secret';

      expect(await gate({ token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      expect(outbound).toEqual([]);
    });

    it('skips the check when the tenant has it off', async () => {
      expect(await gate({ enableCaptcha: false })).toEqual({ codes: [], ran: true });
      expect(outbound).toEqual([]);
    });

    describe('with CAPTCHA_EXPECTED_HOSTNAMES=launchql.dev', () => {
      beforeEach(() => {
        process.env.CAPTCHA_EXPECTED_HOSTNAMES = 'launchql.dev';
      });

      it('refuses a token the verifier reports from another hostname', async () => {
        siteverify = async () => siteverifyAnswer(true, 'example.com');

        expect(await gate({ token: 'good-token' })).toEqual({ codes: ['CAPTCHA_FAILED'], ran: false });
      });

      it('lets the mutation run for a token the verifier reports from a subdomain', async () => {
        siteverify = async () => siteverifyAnswer(true, 'auth.launchql.dev');

        expect(await gate({ token: 'good-token' })).toEqual({ codes: [], ran: true });
      });
    });
  });

  describe('with a document that selects sign-up more than once', () => {
    it('lets one token cover a sign-up selected directly and in a fragment, which GraphQL runs once', async () => {
      const document = parse(
        'mutation { signUp { result { accessToken } } ...F } fragment F on Mutation { signUp { result { accessToken } } }'
      );

      expect(await gate({ token: 'good-token', document })).toEqual({ codes: [], ran: true });
      expect(outbound).toHaveLength(1);
    });

    it('refuses one token for two sign-ups under aliases, which GraphQL runs twice', async () => {
      const document = parse(
        'mutation { a: signUp { result { accessToken } } b: signUp { result { accessToken } } }'
      );

      expect(await gate({ token: 'good-token', document })).toEqual({ codes: ['CAPTCHA_REQUIRED'], ran: false });
      expect(outbound).toEqual([]);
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

    it.each([
      ['a body that is not JSON', async () => new Response('<html>login</html>', { status: 200 })],
      ['a JSON body that is not an object', async () => new Response('true', { status: 200 })],
      ['an object without a boolean success', async () => new Response('{"hostname":"example.com"}', { status: 200 })]
    ])('refuses an answer it cannot read: %s', async (_case, answer) => {
      siteverify = answer;

      expect(await check()).toEqual({ outcome: 'refused', reason: 'malformed' });
    });

    describe('with a list of expected hostnames', () => {
      const reportedFrom = async (hostname: string, expectedHostnames: string[]) => {
        siteverify = async () => siteverifyAnswer(true, hostname);

        return verifyCaptchaToken('good-token', { secretKey: SECRET, expectedHostnames });
      };

      it.each([
        ['auth.launchql.dev', ['launchql.dev']],
        ['launchql.dev', ['launchql.dev']],
        ['x.auth.launchql.dev', ['auth.launchql.dev']],
        ['app.constructive.sh', ['launchql.dev', 'constructive.sh']],
        ['AUTH.LaunchQL.dev', ['launchql.dev']]
      ])('accepts a token the verifier reports from %s when the list is %j', async (hostname, list) => {
        expect(await reportedFrom(hostname, list)).toEqual({ outcome: 'accepted' });
      });

      it.each([
        ['example.com', ['launchql.dev']],
        ['evillaunchql.dev', ['launchql.dev']],
        ['launchql.dev', ['auth.launchql.dev']]
      ])('refuses a token the verifier reports from %s when the list is %j', async (hostname, list) => {
        expect(await reportedFrom(hostname, list)).toEqual({ outcome: 'refused', reason: 'hostname', detail: hostname });
      });

      it.each([[['launchql.dev']], [['']]])(
        'refuses a token whose answer reports no hostname when the list is %j',
        async (list) => {
          siteverify = async () => new Response('{"success":true}', { status: 200 });

          expect(await verifyCaptchaToken('good-token', { secretKey: SECRET, expectedHostnames: list })).toEqual({
            outcome: 'refused',
            reason: 'hostname'
          });
        }
      );
    });
  });
});

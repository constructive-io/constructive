/**
 * Passkey registration and sign-in through the real server: routing resolves
 * the tenant's WebAuthn policy, WebauthnPlugin verifies a software
 * authenticator's responses against it, and the tenant's procedures (fixture
 * stand-ins with the generated grants) hold the ceremony state.
 */

import path from 'path';
import type { PgTestClient } from 'pgsql-test/test-client';
import type supertest from 'supertest';

import { getConnections, seed } from '../src';
import { createSoftwareAuthenticator } from './webauthn-authenticator';

jest.setTimeout(60000);

const sharedSeedRoot = path.join(__dirname, '..', '..', '..', '__fixtures__', 'seed');
const localSeedRoot = path.join(__dirname, '..', '__fixtures__', 'seed');
const pgpmWorkspace = path.join(sharedSeedRoot, '..', '..');
const schemas = ['simple-pets-public', 'simple-pets-pets-public'];
const metaSchemas = [
  'catalog_private',
  'routing_public',
  'apps_public',
  'metaschema_public',
  'metaschema_modules_public'
];

const HOST = 'app.test.constructive.io';
const ORIGIN = 'https://example.com';
const SESSION = { Authorization: 'Bearer session-token' };
const MFA_SESSION = { Authorization: 'Bearer mfa-user-session-token' };
const MFA_USER_ID = 'bbbbbbbb-0000-4000-8000-000000000003';

const codeOf = (res: { body: { errors?: Array<{ extensions?: { code?: string } }> } }) =>
  res.body.errors?.[0]?.extensions?.code;

const REGISTER_BEGIN = `mutation { webauthnRegisterBegin(input: {}) { options webauthnUserId } }`;
const REGISTER_FINISH = `
  mutation ($response: JSON!, $webauthnUserId: String!) {
    webauthnRegisterFinish(input: { response: $response, webauthnUserId: $webauthnUserId, name: "laptop" }) {
      credentialId
    }
  }
`;
const SIGN_IN_BEGIN = `mutation { webauthnSignInBegin(input: {}) { options challengeId } }`;
const SIGN_IN_FINISH = `
  mutation ($response: JSON!, $challengeId: UUID!) {
    webauthnSignInFinish(input: { response: $response, challengeId: $challengeId }) {
      accessToken accessTokenExpiresAt userId
      mfaRequired mfaChallengeToken
    }
  }
`;

const STEP_UP_BEGIN = `mutation { webauthnStepUpBegin(input: {}) { options challengeId } }`;
const STEP_UP_FINISH = `
  mutation ($response: JSON!, $challengeId: UUID!) {
    webauthnStepUpFinish(input: { response: $response, challengeId: $challengeId }) {
      verified
    }
  }
`;

describe('WebAuthn over GraphQL', () => {
  let pg: PgTestClient;
  let db: PgTestClient;
  let request: supertest.Agent;
  let teardown: () => Promise<void>;

  const post = (query: string, variables: Record<string, unknown> = {}, headers: Record<string, string> = {}) => {
    let req = request.post('/graphql').set('Host', HOST);
    for (const [name, value] of Object.entries(headers)) req = req.set(name, value);
    return req.send({ query, variables });
  };

  beforeAll(async () => {
    ({ pg, db, request, teardown } = await getConnections(
      {
        schemas,
        authRole: 'anonymous',
        server: { useRouting: true, api: { isPublic: true, metaSchemas } }
      },
      [
        seed.pgpm(pgpmWorkspace),
        seed.sqlfile([
          path.join(sharedSeedRoot, 'app-schemas', 'simple-pets', 'schema.sql'),
          path.join(sharedSeedRoot, 'scoped', 'test-data.sql'),
          path.join(localSeedRoot, 'auth-cookie', 'schema.sql'),
          path.join(localSeedRoot, 'webauthn', 'schema.sql')
        ])
      ]
    ));
  });

  afterAll(async () => {
    await teardown();
  });

  beforeEach(async () => {
    await pg.beforeEach();
    await db.beforeEach();
  });

  afterEach(async () => {
    await db.afterEach();
    await pg.afterEach();
  });

  const register = async (session = SESSION, userVerified = false) => {
    const authenticator = await createSoftwareAuthenticator();
    const begin = await post(REGISTER_BEGIN, {}, session);
    expect(begin.body.errors).toBeUndefined();
    const { options, webauthnUserId } = begin.body.data.webauthnRegisterBegin;
    const response = await authenticator.registration(options, ORIGIN, userVerified);
    const finish = await post(REGISTER_FINISH, { response, webauthnUserId }, session);
    expect(finish.body.errors).toBeUndefined();
    return { authenticator, credentialId: finish.body.data.webauthnRegisterFinish.credentialId as string };
  };

  const beginSignIn = async () => {
    const begin = await post(SIGN_IN_BEGIN);
    expect(begin.body.errors).toBeUndefined();
    return begin.body.data.webauthnSignInBegin as { options: any; challengeId: string };
  };

  it('exposes the passkey ceremony as GraphQL mutations', async () => {
    const res = await post('{ __type(name: "Mutation") { fields { name } } }');
    const names = res.body.data.__type.fields.map((f: { name: string }) => f.name);
    expect(names).toEqual(expect.arrayContaining([
      'webauthnRegisterBegin',
      'webauthnRegisterFinish',
      'webauthnSignInBegin',
      'webauthnSignInFinish',
      'webauthnStepUpBegin',
      'webauthnStepUpFinish'
    ]));
  });

  it('builds options from the tenant policy, not the client', async () => {
    const begin = await post(REGISTER_BEGIN, {}, SESSION);
    const { options } = begin.body.data.webauthnRegisterBegin;
    expect(options.rp).toEqual({ id: 'example.com', name: 'Example' });
    expect(options.authenticatorSelection).toMatchObject({ residentKey: 'required', userVerification: 'preferred' });
    expect(options.timeout).toBe(300_000);
  });

  it('refuses to begin a registration without a session', async () => {
    const res = await post(REGISTER_BEGIN);
    expect(codeOf(res)).toBe('UNAUTHENTICATED');
  });

  it('persists user verification from the registration response', async () => {
    const { credentialId } = await register(SESSION, true);
    const { rows } = await pg.query(
      'SELECT user_verified FROM "simple-pets-auth-private".webauthn_credentials WHERE id = $1',
      [credentialId]
    );
    expect(rows).toEqual([{ user_verified: true }]);
  });

  it('registers a passkey, then signs in anonymously and sets the session cookie', async () => {
    const { authenticator, credentialId } = await register();
    expect(credentialId).toEqual(expect.any(String));

    const { options, challengeId } = await beginSignIn();
    expect(options.rpId).toBe('example.com');
    const response = await authenticator.assertion(options, ORIGIN, 1);
    const finish = await post(SIGN_IN_FINISH, { response, challengeId });
    expect(finish.body.errors).toBeUndefined();
    expect(finish.body.data.webauthnSignInFinish).toMatchObject({
      accessToken: 'session-token',
      userId: 'bbbbbbbb-0000-4000-8000-000000000002'
    });
    const cookies = ([] as string[]).concat(finish.headers['set-cookie'] ?? []);
    expect(cookies.some((c) => c.startsWith('constructive_session=session-token'))).toBe(true);
  });

  it('consumes a sign-in challenge once', async () => {
    const { authenticator } = await register();
    const { options, challengeId } = await beginSignIn();
    const response = await authenticator.assertion(options, ORIGIN, 1);
    expect((await post(SIGN_IN_FINISH, { response, challengeId })).body.errors).toBeUndefined();
    const replay = await post(SIGN_IN_FINISH, { response, challengeId });
    expect(codeOf(replay)).toBe('WEBAUTHN_SIGN_IN_CHALLENGE_NOT_FOUND_OR_EXPIRED');
  });

  it('signs in an MFA-enrolled user directly with a user-verified assertion', async () => {
    const { authenticator } = await register(MFA_SESSION);
    const { options, challengeId } = await beginSignIn();
    const response = await authenticator.assertion({ ...options, userVerification: 'required' }, ORIGIN, 1);
    const finish = await post(SIGN_IN_FINISH, { response, challengeId });
    expect(finish.body.errors).toBeUndefined();
    expect(finish.body.data.webauthnSignInFinish).toMatchObject({
      accessToken: 'mfa-user-session-token',
      userId: MFA_USER_ID,
      mfaRequired: false,
      mfaChallengeToken: null
    });
  });

  it('returns an MFA challenge, not a session, for an assertion without user verification', async () => {
    const { authenticator } = await register(MFA_SESSION, true);
    const { options, challengeId } = await beginSignIn();
    const response = await authenticator.assertion(options, ORIGIN, 1);
    const finish = await post(SIGN_IN_FINISH, { response, challengeId });
    expect(finish.body.errors).toBeUndefined();
    expect(finish.body.data.webauthnSignInFinish).toEqual({
      accessToken: null,
      accessTokenExpiresAt: null,
      userId: MFA_USER_ID,
      mfaRequired: true,
      mfaChallengeToken: 'passkey-mfa-challenge'
    });
    const cookies = ([] as string[]).concat(finish.headers['set-cookie'] ?? []);
    expect(cookies.some((c) => c.startsWith('constructive_session='))).toBe(false);
  });

  it('rejects an assertion from an origin outside the policy', async () => {
    const { authenticator } = await register();
    const { options, challengeId } = await beginSignIn();
    const response = await authenticator.assertion(options, 'https://evil.example', 1);
    const res = await post(SIGN_IN_FINISH, { response, challengeId });
    expect(codeOf(res)).toBe('WEBAUTHN_VERIFICATION_FAILED');
    expect(res.body.data?.webauthnSignInFinish ?? null).toBeNull();
  });

  it('rejects an assertion for a different challenge', async () => {
    const { authenticator } = await register();
    const first = await beginSignIn();
    const second = await beginSignIn();
    const response = await authenticator.assertion(first.options, ORIGIN, 1);
    const res = await post(SIGN_IN_FINISH, { response, challengeId: second.challengeId });
    expect(codeOf(res)).toBe('WEBAUTHN_VERIFICATION_FAILED');
  });

  describe('step-up', () => {
    const beginStepUp = async () => {
      const begin = await post(STEP_UP_BEGIN, {}, SESSION);
      expect(begin.body.errors).toBeUndefined();
      return begin.body.data.webauthnStepUpBegin as { options: any; challengeId: string };
    };

    it('marks the signed-in session verified after a user-verified tap, without minting a session', async () => {
      const { authenticator } = await register();
      const { options, challengeId } = await beginStepUp();
      // Whatever the tenant's sign-in policy says, a step-up asks for the PIN or biometric.
      expect(options.userVerification).toBe('required');
      const response = await authenticator.assertion(options, ORIGIN, 1);
      const finish = await post(STEP_UP_FINISH, { response, challengeId }, SESSION);
      expect(finish.body.errors).toBeUndefined();
      expect(finish.body.data.webauthnStepUpFinish).toEqual({ verified: true });
      const cookies = ([] as string[]).concat(finish.headers['set-cookie'] ?? []);
      expect(cookies.some((c) => c.startsWith('constructive_session='))).toBe(false);
    });

    it('refuses a tap that did not verify the user', async () => {
      const { authenticator } = await register();
      const { options, challengeId } = await beginStepUp();
      const response = await authenticator.assertion({ ...options, userVerification: 'preferred' }, ORIGIN, 1);
      const res = await post(STEP_UP_FINISH, { response, challengeId }, SESSION);
      expect(codeOf(res)).toBe('WEBAUTHN_VERIFICATION_FAILED');
      expect(res.body.data?.webauthnStepUpFinish ?? null).toBeNull();
    });

    it('refuses an assertion from an origin outside the policy', async () => {
      const { authenticator } = await register();
      const { options, challengeId } = await beginStepUp();
      const response = await authenticator.assertion(options, 'https://evil.example', 1);
      const res = await post(STEP_UP_FINISH, { response, challengeId }, SESSION);
      expect(codeOf(res)).toBe('WEBAUTHN_VERIFICATION_FAILED');
    });

    it('consumes the challenge once', async () => {
      const { authenticator } = await register();
      const { options, challengeId } = await beginStepUp();
      const response = await authenticator.assertion(options, ORIGIN, 1);
      expect((await post(STEP_UP_FINISH, { response, challengeId }, SESSION)).body.errors).toBeUndefined();
      const replay = await post(STEP_UP_FINISH, { response, challengeId }, SESSION);
      expect(codeOf(replay)).toBe('WEBAUTHN_SIGN_IN_CHALLENGE_NOT_FOUND_OR_EXPIRED');
    });

    it('refuses to begin or finish without a session', async () => {
      expect(codeOf(await post(STEP_UP_BEGIN))).toBe('UNAUTHENTICATED');
      const { authenticator } = await register();
      const { options, challengeId } = await beginStepUp();
      const response = await authenticator.assertion(options, ORIGIN, 1);
      const res = await post(STEP_UP_FINISH, { response, challengeId });
      expect(codeOf(res)).toBe('UNAUTHENTICATED');
    });
  });

  it('rejects a sign-counter regression', async () => {
    const { authenticator } = await register();
    const first = await beginSignIn();
    const ok = await post(SIGN_IN_FINISH, {
      response: await authenticator.assertion(first.options, ORIGIN, 5),
      challengeId: first.challengeId
    });
    expect(ok.body.errors).toBeUndefined();
    const second = await beginSignIn();
    const res = await post(SIGN_IN_FINISH, {
      response: await authenticator.assertion(second.options, ORIGIN, 3),
      challengeId: second.challengeId
    });
    expect(codeOf(res)).toBe('WEBAUTHN_VERIFICATION_FAILED');
  });

  it('refuses an assertion from a passkey the tenant never registered', async () => {
    const stranger = await createSoftwareAuthenticator();
    const { options, challengeId } = await beginSignIn();
    const response = await stranger.assertion(options, ORIGIN, 1);
    const res = await post(SIGN_IN_FINISH, { response, challengeId });
    expect(codeOf(res)).toBe('WEBAUTHN_CREDENTIAL_NOT_FOUND');
  });

  it('persists against the challenge it verified when two registrations are pending', async () => {
    const first = await createSoftwareAuthenticator();
    const second = await createSoftwareAuthenticator();
    const a = (await post(REGISTER_BEGIN, {}, SESSION)).body.data.webauthnRegisterBegin;
    const b = (await post(REGISTER_BEGIN, {}, SESSION)).body.data.webauthnRegisterBegin;

    const responseA = await first.registration(a.options, ORIGIN);
    const finishA = await post(REGISTER_FINISH, { response: responseA, webauthnUserId: a.webauthnUserId }, SESSION);
    expect(finishA.body.errors).toBeUndefined();

    const replay = await post(REGISTER_FINISH, { response: responseA, webauthnUserId: a.webauthnUserId }, SESSION);
    expect(codeOf(replay)).toBe('WEBAUTHN_VERIFICATION_FAILED');

    const responseB = await second.registration(b.options, ORIGIN);
    const finishB = await post(REGISTER_FINISH, { response: responseB, webauthnUserId: b.webauthnUserId }, SESSION);
    expect(finishB.body.errors).toBeUndefined();
    expect(finishB.body.data.webauthnRegisterFinish.credentialId).not.toBe(
      finishA.body.data.webauthnRegisterFinish.credentialId
    );
  });

  it('rejects a registration response from an origin outside the policy', async () => {
    const authenticator = await createSoftwareAuthenticator();
    const begin = await post(REGISTER_BEGIN, {}, SESSION);
    const { options, webauthnUserId } = begin.body.data.webauthnRegisterBegin;
    const response = await authenticator.registration(options, 'https://evil.example');
    const res = await post(REGISTER_FINISH, { response, webauthnUserId }, SESSION);
    expect(codeOf(res)).toBe('WEBAUTHN_VERIFICATION_FAILED');
  });
});

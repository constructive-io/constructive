import '../middleware/types';

import type { TurnstileVerdict } from '@constructive-io/captcha';
import type { ConstructiveError } from '@constructive-io/errors';
import { errors } from '@constructive-io/errors';
import type { AuthSurface } from '@constructive-io/express-context';
import type { CaptchaOptions } from '@constructive-io/graphql-types';
import { Logger } from '@pgpmjs/logger';
import { QuoteUtils } from '@pgsql/quotes';
import type { Request } from 'express';
import { context as grafastContext, lambda, object, type Step } from 'grafast';
import type { GraphileConfig } from 'graphile-config';
import { extendSchema, gql } from 'graphile-utils';

import { verifyRequestCaptcha, widgetOf } from '../captcha/providers';

/**
 * Server-verified step-up proofs (constructive-planning#2657).
 *
 * A signed-in caller has solved a Turnstile check. This plugin verifies the
 * token with Cloudflare and then asks the tenant's private
 * `stamp_session_proof(method)` to record the proof on the caller's own
 * session. The procedure reads the session and origin from the request's
 * claims, so the mutation never takes a session or identity argument.
 *
 * Only methods in the server-side verifier map are accepted. The database
 * also refuses methods that are not marked server-verified, so a mistake in
 * this map cannot stamp a method Cloudflare did not verify.
 */

const log = new Logger('captcha');

interface PgClient {
  query(opts: { text: string; values?: unknown[] }): Promise<{ rows: Array<Record<string, unknown>> }>;
  withTransaction<T>(cb: (tx: PgClient) => Promise<T>): Promise<T>;
}

type WithPgClient = <T>(pgSettings: Record<string, string> | null, cb: (client: PgClient) => Promise<T>) => Promise<T>;

interface StepUpRequestContext {
  req?: Request;
  /**
   * One request may send several aliased verifyStepUpProof fields. Claim this
   * slot synchronously before the outbound call so only one reaches Siteverify.
   */
  verificationStarted?: boolean;
}

const CONTEXT_KEY = 'constructiveStepUpProof';

/**
 * Per-HTTP-request state. Grafast may build the resolver context for each
 * aliased field separately, so key the state by the Express request itself
 * rather than a single context object.
 */
const requestStates = new WeakMap<Request, StepUpRequestContext>();

const requestStateFor = (req: Request | undefined): StepUpRequestContext | undefined => {
  if (!req) return undefined;
  let state = requestStates.get(req);
  if (!state) {
    state = { req };
    requestStates.set(req, state);
  }
  return state;
};

const getExpressRequest = (
  requestContext: Partial<Grafast.RequestContext> | undefined
): Request | undefined => (requestContext as { expressv4?: { req?: Request } })?.expressv4?.req;

const fail = (code: string, message: string): never => {
  const error = new Error(message) as Error & { extensions?: Record<string, unknown> };
  error.extensions = { code };
  throw error;
};

/** Apply settings transaction-locally, as the other verifier lanes do. */
const applySettings = async (tx: PgClient, entries: Array<[string, string]>): Promise<void> => {
  if (entries.length === 0) return;
  await tx.query({
    text: 'SELECT set_config(el->>0, el->>1, true) FROM json_array_elements($1::json) el',
    values: [JSON.stringify(entries)]
  });
};

/**
 * The verifier lane uses the connection's own login with the request's claims
 * but without its request role. The private stamp procedure is granted only
 * to the server lane, so the request lane cannot execute it directly.
 */
const verifierSettings = (pgSettings: Record<string, string> | null): Array<[string, string]> =>
  Object.entries(pgSettings ?? {}).filter(([key]) => key !== 'role');

const withVerifierLane = <T>(
  withPgClient: WithPgClient,
  pgSettings: Record<string, string> | null,
  cb: (tx: PgClient) => Promise<T>
): Promise<T> =>
    withPgClient(null, (client) =>
      client.withTransaction(async (tx) => {
        await applySettings(tx, verifierSettings(pgSettings));
        return cb(tx);
      })
    );

export type StepUpProofVerification =
  | { outcome: 'accepted'; verdict: Extract<TurnstileVerdict, { outcome: 'accepted' }> }
  | { outcome: 'refused'; error: ConstructiveError };

export type StepUpProofVerifier = (
  req: Request,
  settings: CaptchaOptions | undefined,
  token: string
) => Promise<StepUpProofVerification>;

/** The methods the server knows how to verify. One entry: Turnstile. */
export const STEP_UP_PROOF_VERIFIERS: Readonly<Record<string, StepUpProofVerifier>> = {
  turnstile: async (req, settings, token) =>
    verifyRequestCaptcha({
      req,
      authSettings: req.api?.authSettings,
      settings,
      token,
      consequence: 'refusing the step-up proof'
    })
};

export interface VerifyStepUpProofInput {
  method?: unknown;
  token?: unknown;
}

export interface VerifyStepUpProofArgs {
  req?: Request;
  settings?: CaptchaOptions;
  input?: VerifyStepUpProofInput | null;
  pgSettings: Record<string, string> | null;
  withPgClient: WithPgClient;
  requestState?: StepUpRequestContext;
}

export interface VerifyStepUpProofResult {
  verified: true;
}

/**
 * Verify a step-up token and stamp the method on the caller's own session.
 * Kept outside the GraphQL wiring so the refusals and the lane are testable.
 */
export const verifyStepUpProof = async ({
  req,
  settings,
  input,
  pgSettings,
  withPgClient,
  requestState
}: VerifyStepUpProofArgs): Promise<VerifyStepUpProofResult> => {
  const userId = pgSettings?.['jwt.claims.user_id'];
  if (!userId) {
    return fail('UNAUTHENTICATED', 'a signed-in session is required');
  }

  const method = input?.method;
  const token = input?.token;
  if (typeof method !== 'string' || !method) {
    return fail('BAD_USER_INPUT', 'method and token are required');
  }
  if (typeof token !== 'string') {
    return fail('BAD_USER_INPUT', 'method and token are required');
  }

  const verifier = Object.hasOwn(STEP_UP_PROOF_VERIFIERS, method)
    ? STEP_UP_PROOF_VERIFIERS[method]
    : undefined;
  if (!verifier) {
    return fail('CAPTCHA_FAILED', 'the step-up proof method is not supported');
  }
  if (!req) {
    log.error('[captcha] the step-up proof request is missing its HTTP context; refusing');
    throw errors.CAPTCHA_FAILED();
  }
  const state = requestState ?? requestStateFor(req);
  if (state?.verificationStarted) {
    log.warn('[captcha] refused a second step-up proof verification in one request');
    return fail('CAPTCHA_FAILED', 'only one step-up proof verification is allowed per request');
  }
  if (state) state.verificationStarted = true;

  const verification = await verifier(req, settings, token);
  if (verification.outcome === 'refused') {
    throw verification.error;
  }

  if (verification.verdict.testingKey && settings?.allowTestingKey !== true) {
    log.warn('[captcha] testing-key: refusing the step-up proof because CAPTCHA_ALLOW_TESTING_KEY is not enabled');
    throw errors.CAPTCHA_FAILED();
  }

  const surface = (await req.constructive?.useModule('authSurface')) as AuthSurface | undefined;
  if (!surface?.privateSchema) {
    log.error('[captcha] the tenant has no auth surface to stamp a step-up proof; refusing');
    throw errors.CAPTCHA_FAILED();
  }

  const stamp = QuoteUtils.quoteQualifiedIdentifier(surface.privateSchema, 'stamp_session_proof');
  const stamped = await withVerifierLane(withPgClient, pgSettings, async (tx) => {
    const { rows } = await tx.query({
      text: `SELECT ${stamp}($1) AS stamped`,
      values: [method]
    });
    return rows[0]?.stamped;
  });

  if (stamped !== true) {
    log.error('[captcha] stamp_session_proof did not stamp the caller session; refusing');
    throw errors.CAPTCHA_FAILED();
  }

  return { verified: true };
};

/**
 * The realm's public Turnstile site key for the step-up modal, or null when
 * this server cannot verify that realm's widget (captcha off, missing or
 * foreign site key, or no secret). The key is public; the secret never leaves
 * the server.
 */
export const stepUpCaptchaSiteKeyFor = (
  req: Request | undefined,
  settings?: CaptchaOptions
): string | null => {
  const authSettings = req?.api?.authSettings;
  if (!authSettings?.enableCaptcha) return null;
  const widget = widgetOf(authSettings, settings);
  if (widget.outcome !== 'accepted') return null;
  if (!settings?.secretKey?.trim()) return null;
  return widget.siteKey;
};

interface ResolvedArgs {
  input: VerifyStepUpProofInput | null;
  withPgClient: WithPgClient;
  pgSettings: Record<string, string> | null;
  stepUp?: StepUpRequestContext;
}

interface ResolvedSiteKeyArgs {
  stepUp?: StepUpRequestContext;
}

const resolveArgs = (fieldArgs: any): Step<ResolvedArgs> =>
  object({
    input: fieldArgs.getRaw('input'),
    withPgClient: (grafastContext() as any).get('withPgClient'),
    pgSettings: (grafastContext() as any).get('pgSettings'),
    stepUp: (grafastContext() as any).get(CONTEXT_KEY)
  }) as unknown as Step<ResolvedArgs>;

const resolveSiteKeyArgs = (): Step<ResolvedSiteKeyArgs> =>
  object({
    stepUp: (grafastContext() as any).get(CONTEXT_KEY)
  }) as unknown as Step<ResolvedSiteKeyArgs>;

const STEP_UP_PROOF_GQL = gql`
  input VerifyStepUpProofInput {
    clientMutationId: String
    """The method the server should verify. Only server-verified methods are accepted."""
    method: String!
    """The token the client received from the widget for that method."""
    token: String!
  }

  type VerifyStepUpProofPayload {
    """True once the proof is stamped on the caller's session."""
    verified: Boolean!
  }

  extend type Query {
    """The realm's public Turnstile site key when this server can verify its step-up widget."""
    stepUpCaptchaSiteKey: String
  }

  extend type Mutation {
    """Verify a step-up proof and stamp it on the signed-in caller's session."""
    verifyStepUpProof(input: VerifyStepUpProofInput!): VerifyStepUpProofPayload
  }
`;

export const createStepUpProofPlugin = (settings?: CaptchaOptions): GraphileConfig.Plugin => ({
  ...extendSchema(() => ({
    typeDefs: STEP_UP_PROOF_GQL,
    plans: {
      Query: {
        stepUpCaptchaSiteKey() {
          return lambda(resolveSiteKeyArgs(), async ({ stepUp }: ResolvedSiteKeyArgs) =>
            stepUpCaptchaSiteKeyFor(stepUp?.req, settings)
          );
        }
      },
      Mutation: {
        verifyStepUpProof(_$mutation: any, fieldArgs: any) {
          return lambda(resolveArgs(fieldArgs), async ({ input, withPgClient, pgSettings, stepUp }: ResolvedArgs) =>
            verifyStepUpProof({
              req: stepUp?.req,
              settings,
              input,
              pgSettings,
              withPgClient,
              requestState: stepUp
            })
          );
        }
      }
    }
  })),
  name: 'StepUpProofPlugin',
  version: '0.0.0',
  description: 'Verifies a step-up proof token and stamps it on the signed-in caller session.',
  grafast: {
    middleware: {
      prepareArgs(next, event) {
        const req = getExpressRequest(event.args.requestContext);
        const ctx = requestStateFor(req) ?? { req };
        (event.args.contextValue as unknown as Record<string, unknown>)[CONTEXT_KEY] = ctx;
        return next();
      }
    }
  }
});

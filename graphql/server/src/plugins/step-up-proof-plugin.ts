import '../middleware/types'; // for Request type

import { verifyTurnstileToken } from '@constructive-io/captcha';
import type { ConstructiveError } from '@constructive-io/errors';
import { errors } from '@constructive-io/errors';
import type { CaptchaOptions } from '@constructive-io/graphql-types';
import { Logger } from '@pgpmjs/logger';
import { QuoteUtils } from '@pgsql/quotes';
import type { Request } from 'express';
import { context as grafastContext, lambda, object, type Step } from 'grafast';
import type { GraphileConfig } from 'graphile-config';
import { extendSchema, gql } from 'graphile-utils';
import { GraphQLError } from 'graphql';

import { logRefusal, routedHostOf, widgetOf } from '../captcha/providers';

const log = new Logger('step-up-proof');

const CONTEXT_KEY = 'constructiveStepUpProof';

type PgClient = {
  query: (opts: { text: string; values?: unknown[] }) => Promise<{ rows: any[] }>;
  withTransaction: <T>(cb: (tx: PgClient) => Promise<T>) => Promise<T>;
};
type WithPgClient = <T>(pgSettings: Record<string, string> | null, cb: (client: PgClient) => Promise<T>) => Promise<T>;

const getExpressRequest = (
  requestContext: Partial<Grafast.RequestContext> | undefined
): Request | undefined => (requestContext as { expressv4?: { req?: Request } })?.expressv4?.req;

const refuse = (error: ConstructiveError): never => {
  throw new GraphQLError(error.message, { extensions: error.toExtensions() });
};

/**
 * A verifier answers one question: did the token prove what its method
 * claims? It reads nothing from the database and stamps nothing. `true` is
 * the only answer that lets the proof be recorded.
 */
export type StepUpProofVerifier = (token: string, req: Request) => Promise<boolean>;

/**
 * The Turnstile verifier holds a token to the same rules as the captcha gate:
 * the realm's widget must be the one this server holds the secret for, and
 * the token must have been solved on the host the request was routed on.
 * Turnstile spends a token on its first siteverify, so a replayed token is
 * rejected there.
 */
export const turnstileVerifier = (settings?: CaptchaOptions): StepUpProofVerifier => async (token, req) => {
  const widget = widgetOf(req.api?.authSettings, settings);
  if (widget.outcome === 'refused') {
    logRefusal(widget.reason, 'refusing the step-up proof', widget.detail);
    return false;
  }
  if (!settings?.secretKey?.trim()) {
    logRefusal('missing-secret', 'refusing the step-up proof');
    return false;
  }

  const verdict = await verifyTurnstileToken(token, {
    secretKey: settings.secretKey,
    expectedHostname: routedHostOf(req),
    expectedHostnames: settings.expectedHostnames,
    remoteip: req.clientIp
  });
  if (verdict.outcome === 'refused') {
    logRefusal(verdict.reason, 'refusing the step-up proof', verdict.detail);
    return false;
  }
  // A testing secret accepts any token, so its answer says nothing about a human.
  if (verdict.testingKey && settings.testingKeyProof !== true) {
    log.warn(
      '[step-up-proof] testing-key: CAPTCHA_SECRET_KEY is a Turnstile testing key, which accepts any token. Refusing the step-up proof; set CAPTCHA_TESTING_KEY_PROOF=true to accept it in a test environment.'
    );
    return false;
  }
  if (verdict.testingKey) {
    log.warn('[step-up-proof] testing-key: recording a proof under a Turnstile testing key (CAPTCHA_TESTING_KEY_PROOF).');
  }
  return true;
};

/**
 * The methods this server can verify, by the name of their `step_up_methods`
 * row. Adding a method is one entry here and one row marked `server_verified`
 * in the tenant: the database refuses to record a method without that mark,
 * so an entry here cannot forge a proof the database verifies itself.
 */
export const stepUpProofVerifiers = (settings?: CaptchaOptions): Record<string, StepUpProofVerifier> => ({
  turnstile: turnstileVerifier(settings)
});

/**
 * `stamp_session_proof` is revoked from every request role. It runs as the
 * connection's own login, carrying the request's `jwt.claims.*` but never its
 * `role`, so the proof lands on the caller's own session and no SQL caller
 * can reach the procedure.
 */
const stampSessionProof = (
  withPgClient: WithPgClient,
  pgSettings: Record<string, string> | null,
  privateSchema: string,
  method: string
): Promise<boolean> =>
  withPgClient(null, (client) =>
    client.withTransaction(async (tx) => {
      const entries = Object.entries(pgSettings ?? {}).filter(([key]) => key !== 'role');
      if (entries.length > 0) {
        await tx.query({
          text: 'SELECT set_config(el->>0, el->>1, true) FROM json_array_elements($1::json) el',
          values: [JSON.stringify(entries)]
        });
      }
      const { rows } = await tx.query({
        text: `SELECT ${QuoteUtils.quoteQualifiedIdentifier(privateSchema, 'stamp_session_proof')}($1) AS stamped`,
        values: [method]
      });
      return rows[0]?.stamped === true;
    })
  );

export interface StepUpProofArgs {
  input: Record<string, unknown> | null;
  withPgClient: WithPgClient;
  pgSettings: Record<string, string> | null;
  req: Request | undefined;
}

const resolveArgs = (fieldArgs: any): Step<StepUpProofArgs> =>
  object({
    input: fieldArgs.getRaw('input'),
    withPgClient: (grafastContext() as any).get('withPgClient'),
    pgSettings: (grafastContext() as any).get('pgSettings'),
    req: (grafastContext() as any).get(CONTEXT_KEY)
  }) as unknown as Step<StepUpProofArgs>;

const MAX_METHOD_LENGTH = 64;

/**
 * Check the proof, then record it. The order is the whole point: nothing is
 * stamped unless the method's verifier answered `true` for this token.
 */
export const verifyStepUpProof = async (
  { input, withPgClient, pgSettings, req }: StepUpProofArgs,
  verifiers: Record<string, StepUpProofVerifier>
): Promise<{ clientMutationId: string | null; verified: true }> => {
  if (!pgSettings?.['jwt.claims.user_id'] || !pgSettings['jwt.claims.session_id']) {
    refuse(errors.UNAUTHENTICATED());
  }
  const method = input?.method;
  const token = input?.token;
  if (typeof method !== 'string' || !method || method.length > MAX_METHOD_LENGTH) {
    return refuse(errors.BAD_USER_INPUT());
  }
  if (typeof token !== 'string' || !token) {
    return refuse(errors.BAD_USER_INPUT());
  }

  const privateSchema = req?.api?.authSettings?.privateSchema;
  // Own-property lookup: `constructor` or `toString` must not find a verifier.
  const verify = Object.prototype.hasOwnProperty.call(verifiers, method) ? verifiers[method] : undefined;
  if (!req || !privateSchema || !verify) {
    return refuse(errors.STEP_UP_METHOD_INVALID());
  }

  if ((await verify(token, req)) !== true) {
    return refuse(errors.STEP_UP_PROOF_FAILED());
  }

  const stamped = await stampSessionProof(withPgClient, pgSettings, privateSchema, method);
  if (!stamped) throw new Error('stamp_session_proof did not record the proof');

  log.info(`[step-up-proof] Verified method=${method}`);
  const clientMutationId = input?.clientMutationId;
  return { clientMutationId: typeof clientMutationId === 'string' ? clientMutationId : null, verified: true };
};

export const createStepUpProofPlugin = (
  settings?: CaptchaOptions,
  verifiers: Record<string, StepUpProofVerifier> = stepUpProofVerifiers(settings)
): GraphileConfig.Plugin => ({
  ...extendSchema(() => ({
    typeDefs: gql`
      input VerifyStepUpProofInput {
        clientMutationId: String
        """The step-up method the token proves, as listed by stepUpOptions with serverVerified true."""
        method: String!
        """What the method's challenge handed the client, e.g. a Turnstile token."""
        token: String!
      }

      type VerifyStepUpProofPayload {
        clientMutationId: String
        verified: Boolean!
      }

      extend type Mutation {
        """
        Verify a step-up proof the server checks itself and record it on the
        caller's session. The action that asked for the proof can then be retried.
        """
        verifyStepUpProof(input: VerifyStepUpProofInput!): VerifyStepUpProofPayload
      }
    `,
    plans: {
      Mutation: {
        verifyStepUpProof(_$mutation: any, fieldArgs: any) {
          return lambda(resolveArgs(fieldArgs), (args: StepUpProofArgs) => verifyStepUpProof(args, verifiers));
        }
      }
    }
  })),
  name: 'StepUpProofPlugin',
  version: '0.0.0',
  description: 'Verifies the step-up proofs the server checks itself and records them on the caller\'s session.',
  grafast: {
    middleware: {
      prepareArgs(next, event) {
        const req = getExpressRequest(event.args.requestContext);
        (event.args.contextValue as unknown as Record<string, unknown>)[CONTEXT_KEY] = req;
        return next();
      }
    }
  }
});

import '../middleware/types'; // for Request type

import type { ConstructiveError } from '@constructive-io/errors';
import { errors } from '@constructive-io/errors';
import { getEnvOptions } from '@constructive-io/graphql-env';
import { Logger } from '@pgpmjs/logger';
import type { Request } from 'express';
import type { GraphileConfig } from 'graphile-config';
import type { DocumentNode, ExecutionResult, SelectionSetNode } from 'graphql';
import { getOperationAST, GraphQLError, Kind } from 'graphql';

import { CaptchaRefusal, verifyCaptchaToken } from '../captcha/providers';

const log = new Logger('captcha');

/** Header the client sends the captcha token in. */
const CAPTCHA_HEADER = 'x-captcha-token';

/**
 * Mutation fields that need a verified captcha token when the tenant's
 * `enable_captcha` is on: the ones an anonymous caller can use to create an
 * account or to make the server send an email or an SMS. A field that spends
 * a mailed token or a texted code is not listed, and neither is sign-in or
 * the MFA lanes.
 */
export const CAPTCHA_PROTECTED_FIELDS: ReadonlySet<string> = new Set([
  'signUp',
  'forgotPassword',
  'requestMagicLink',
  'sendSmsOtp',
  'sendVerificationEmail'
]);

/**
 * What the server log says about a refused token. The client gets the same
 * code for every reason, so the log is where an operator tells them apart.
 */
const REFUSAL_LOG: Record<CaptchaRefusal, { level: 'error' | 'warn' | 'debug'; message: string }> = {
  'missing-secret': {
    level: 'error',
    message: 'enable_captcha is true but CAPTCHA_SECRET_KEY is not set; refusing the request'
  },
  unreachable: { level: 'error', message: 'could not reach the Turnstile siteverify service; refusing the request' },
  malformed: { level: 'error', message: 'could not read the Turnstile siteverify answer; refusing the request' },
  hostname: {
    level: 'warn',
    message: 'the token comes from a hostname outside CAPTCHA_EXPECTED_HOSTNAMES; refusing the request'
  },
  rejected: { level: 'debug', message: 'verification failed' }
};

/** The response for a refused request: no data, the registered error. */
const refuse = (error: ConstructiveError): ExecutionResult => ({
  errors: [new GraphQLError(error.message, { extensions: error.toExtensions() })]
});

/**
 * The protected root fields of the mutation that will execute, one entry per
 * field: the operation `operationName` selects, with its fragments followed.
 * An alias, the operation's own name and the document's other operations play
 * no part. Selections that share a response key are one field, as GraphQL runs
 * them: a sign-up written directly and again in a fragment is one sign-up,
 * while two aliases are two. `@skip`/`@include` are not evaluated, so a
 * conditional field counts.
 */
export const protectedMutationFields = (
  document: DocumentNode,
  operationName?: string | null
): string[] => {
  const operation = getOperationAST(document, operationName);
  if (operation?.operation !== 'mutation') return [];

  const fields = new Map<string, string>();
  const seenFragments = new Set<string>();
  const walk = (selectionSet: SelectionSetNode): void => {
    for (const selection of selectionSet.selections) {
      if (selection.kind === Kind.FIELD) {
        const { name, alias } = selection;
        if (CAPTCHA_PROTECTED_FIELDS.has(name.value)) fields.set(alias?.value ?? name.value, name.value);
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        walk(selection.selectionSet);
      } else if (!seenFragments.has(selection.name.value)) {
        seenFragments.add(selection.name.value);
        const fragment = document.definitions.find(
          (def) => def.kind === Kind.FRAGMENT_DEFINITION && def.name.value === selection.name.value
        );
        if (fragment?.kind === Kind.FRAGMENT_DEFINITION) walk(fragment.selectionSet);
      }
    }
  };
  walk(operation.selectionSet);
  return [...fields.values()];
};

const getExpressRequest = (
  requestContext: Partial<Grafast.RequestContext> | undefined
): Request | undefined => (requestContext as { expressv4?: { req?: Request } })?.expressv4?.req;

/**
 * CaptchaPlugin — with the tenant's `enable_captcha` on, a mutation in
 * `CAPTCHA_PROTECTED_FIELDS` executes only for a request whose
 * `X-Captcha-Token` Cloudflare Turnstile accepts.
 *
 * The check wraps grafast's `execute`, so it sees the document grafserv
 * parsed and the operation about to run. An Express middleware in front of
 * grafserv cannot do this: grafserv reads the request body itself, so
 * `req.body` is not there to inspect, and the operation name a client sends
 * says nothing about the fields that run. A refusal is returned as the
 * operation's result rather than thrown: grafserv reports a throw from here
 * as a bare message, without the error's code.
 */
export const CaptchaPlugin: GraphileConfig.Plugin = {
  name: 'CaptchaPlugin',
  version: '0.0.0',
  description: 'Requires a verified CAPTCHA token for the mutations that create an account or send a message when the tenant enables it.',

  grafast: {
    middleware: {
      async execute(next, event) {
        const { args } = event;
        const req = getExpressRequest(args.requestContext);

        if (req?.api?.authSettings?.enableCaptcha && args.document) {
          const fields = protectedMutationFields(args.document, args.operationName);
          if (fields.length > 0) {
            const token = req.get(CAPTCHA_HEADER);
            // A token is good for one action, so it cannot cover several.
            if (!token || fields.length > 1) return refuse(errors.CAPTCHA_REQUIRED());

            // The settings are read here and not when the server starts, so a
            // request that carries no token never pays for the lookup.
            const verdict = await verifyCaptchaToken(token, getEnvOptions().captcha);
            if (verdict.outcome === 'refused') {
              const { level, message } = REFUSAL_LOG[verdict.reason];
              log[level](`[captcha] ${message}${verdict.detail ? `: ${verdict.detail}` : ''}`);
              return refuse(errors.CAPTCHA_FAILED());
            }

            log.info(`[captcha] Verified for field=${fields[0]}`);
          }
        }

        return next();
      }
    }
  }
};

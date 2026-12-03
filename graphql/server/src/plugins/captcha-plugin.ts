import '../middleware/types'; // for Request type

import { verifyTurnstileToken } from '@constructive-io/captcha';
import type { ConstructiveError } from '@constructive-io/errors';
import { errors } from '@constructive-io/errors';
import type { CaptchaOptions } from '@constructive-io/graphql-types';
import { Logger } from '@pgpmjs/logger';
import type { Request } from 'express';
import type { GraphileConfig } from 'graphile-config';
import type { DocumentNode, ExecutionResult, SelectionSetNode } from 'graphql';
import { getOperationAST, GraphQLError, Kind } from 'graphql';

import { CaptchaRefusal, widgetOf } from '../captcha/providers';

const log = new Logger('captcha');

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
 * The sentence logged for each reason. The log line starts with the reason
 * itself, so one grep finds every refusal of a kind across servers.
 */
const REFUSAL_LOG: Record<CaptchaRefusal, { level: 'error' | 'warn'; message: string }> = {
  token_missing: { level: 'warn', message: 'the token is blank or longer than Turnstile allows' },
  'missing-secret': { level: 'error', message: 'enable_captcha is true but CAPTCHA_SECRET_KEY is not set' },
  'site-key-missing': { level: 'error', message: 'enable_captcha is true but the realm has no captcha_site_key' },
  'site-key-foreign': {
    level: 'error',
    message: "the realm's captcha_site_key is not the CAPTCHA_SITE_KEY this server verifies for"
  },
  unreachable: { level: 'error', message: 'could not reach the Turnstile siteverify service' },
  malformed: { level: 'error', message: 'could not read the Turnstile siteverify answer' },
  hostname: {
    level: 'warn',
    message: 'the token was solved on a host that is neither the host of this request nor under CAPTCHA_EXPECTED_HOSTNAMES'
  },
  'hostname-list': { level: 'error', message: 'CAPTCHA_EXPECTED_HOSTNAMES is not a list of valid hostnames' },
  rejected: { level: 'warn', message: 'Turnstile rejected the token' }
};

const logRefusal = (reason: CaptchaRefusal, detail?: string): void => {
  const { level, message } = REFUSAL_LOG[reason];
  log[level](`[captcha] ${reason}: ${message}${detail ? `: ${detail}` : ''}; refusing the request`);
};

/** The response for a refused request: no data, the registered error. */
const refuse = (error: ConstructiveError): ExecutionResult => ({
  errors: [new GraphQLError(error.message, { extensions: error.toExtensions() })]
});

/**
 * `@skip` and `@include` are not evaluated, so a conditional field counts.
 * That can only refuse a document too early. Evaluating them here would
 * repeat the variable coercion GraphQL does, and a mistake in it would let a
 * gated field run without a token.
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
 * The check wraps grafast's `execute`, so it sees the document grafserv
 * parsed and the operation about to run. An Express middleware in front of
 * grafserv cannot do this: grafserv reads the request body itself, so
 * `req.body` is not there to inspect, and the operation name a client sends
 * says nothing about the fields that run. A refusal is returned as the
 * operation's result rather than thrown: grafserv reports a throw from here
 * as a bare message, without the error's code.
 */
export const createCaptchaPlugin = (settings?: CaptchaOptions): GraphileConfig.Plugin => ({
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
            const widget = widgetOf(req.api.authSettings, settings);
            if (widget.outcome === 'refused') {
              logRefusal(widget.reason, widget.detail);
              return refuse(errors.CAPTCHA_FAILED());
            }

            // A token is good for one action, so an operation with several gated
            // fields can never pass. Asking for a token would send the client
            // to solve a check that cannot let the request through.
            if (fields.length > 1) {
              log.warn(`[captcha] ${fields.length} gated fields in one operation; refusing the request`);
              return refuse(errors.CAPTCHA_FAILED());
            }

            const token = req.get(CAPTCHA_HEADER);
            if (!token) return refuse(errors.CAPTCHA_REQUIRED());

            const verdict = await verifyTurnstileToken(token, {
              secretKey: settings?.secretKey,
              expectedHostname: req.hostname,
              expectedHostnames: settings?.expectedHostnames,
              siteKey: widget.siteKey,
              remoteip: req.clientIp
            });
            if (verdict.outcome === 'refused') {
              logRefusal(verdict.reason, verdict.detail);
              return refuse(errors.CAPTCHA_FAILED());
            }

            log.info(`[captcha] Verified for field=${fields[0]}`);
          }
        }

        return next();
      }
    }
  }
});

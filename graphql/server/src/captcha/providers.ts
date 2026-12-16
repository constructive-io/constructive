import { type TurnstileRefusal, type TurnstileVerdict, verifyTurnstileToken } from '@constructive-io/captcha';
import type { ConstructiveError } from '@constructive-io/errors';
import { errors } from '@constructive-io/errors';
import type { AuthSettings } from '@constructive-io/express-context';
import type { CaptchaOptions } from '@constructive-io/graphql-types';
import { Logger } from '@pgpmjs/logger';
import { createHash } from 'crypto';
import type { Request } from 'express';

export type WidgetRefusal = 'site-key-missing' | 'site-key-foreign';

/** The site key of the widget a realm's page must render, or the reason the server cannot verify for that realm. */
export type WidgetResolution =
  | { outcome: 'accepted'; siteKey: string }
  | { outcome: 'refused'; reason: WidgetRefusal; detail?: string };

/** Why the server refused a token or a realm's widget. The client gets one code for all of them, `CAPTCHA_FAILED`. */
export type CaptchaRefusal = TurnstileRefusal | WidgetRefusal;

const log = new Logger('captcha');

/** The sentence logged for each reason. */
const REFUSAL: Record<CaptchaRefusal, { level: 'error' | 'warn'; message: string }> = {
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

/**
 * `consequence` says what the server did about the refusal, because the gate
 * and the challenge page refuse differently. The line starts with the reason,
 * so one grep finds every refusal of a kind across servers.
 */
export const logRefusal = (reason: CaptchaRefusal, consequence: string, detail?: string): void => {
  const { level, message } = REFUSAL[reason];
  log[level](`[captcha] ${reason}: ${message}${detail ? `: ${detail}` : ''}; ${consequence}`);
};

const KEY_FINGERPRINT_LENGTH = 12;

const fingerprint = (key: string): string => createHash('sha256').update(key).digest('hex').slice(0, KEY_FINGERPRINT_LENGTH);

/**
 * A Turnstile secret key belongs to one widget, and a widget has one site
 * key. The server holds a single secret key, so it can verify a token only
 * from the widget whose site key is `settings.siteKey`. A realm that names
 * another site key is refused here, before its token is sent anywhere.
 *
 * A refusal names both keys by SHA-256 prefix only, because the detail goes
 * to the server log and a log line must never carry a key. A site key and a
 * secret key look alike there, and a realm admin types the realm's key.
 */
export const widgetOf = (
  authSettings: Pick<AuthSettings, 'captchaSiteKey'> | undefined,
  settings?: CaptchaOptions
): WidgetResolution => {
  const realmKey = typeof authSettings?.captchaSiteKey === 'string' ? authSettings.captchaSiteKey.trim() : '';
  if (!realmKey) {
    return { outcome: 'refused', reason: 'site-key-missing' };
  }

  const serverKey = typeof settings?.siteKey === 'string' ? settings.siteKey.trim() : '';
  if (realmKey !== serverKey) {
    return {
      outcome: 'refused',
      reason: 'site-key-foreign',
      detail: `realm=sha256:${fingerprint(realmKey)} server=${serverKey ? `sha256:${fingerprint(serverKey)}` : 'unset'}`
    };
  }

  return { outcome: 'accepted', siteKey: realmKey };
};

/**
 * The host the api middleware routed the request on, which is the `Host`
 * header without its port. It is not `req.hostname`. On a server that trusts
 * its proxy, Express takes `req.hostname` from `X-Forwarded-Host`, which the
 * caller writes. A value whose first entry is empty, as `,x`, leaves no host.
 */
export const routedHostOf = (req: Pick<Request, 'get'>): string =>
  (req.get('host') || '').toLowerCase().replace(/:\d+$/, '');

export type RequestCaptchaOutcome =
  | { outcome: 'accepted'; verdict: Extract<TurnstileVerdict, { outcome: 'accepted' }> }
  | { outcome: 'refused'; error: ConstructiveError };

export interface RequestCaptchaInput {
  req: Pick<Request, 'get' | 'clientIp'>;
  authSettings?: Pick<AuthSettings, 'captchaSiteKey'>;
  settings?: CaptchaOptions;
  token?: string;
  /** What the server does after a refusal, in the log line's trailing clause. */
  consequence: string;
  /** A caller-specific refusal that runs after the settings checks and before the token check. */
  beforeTokenCheck?: () => ConstructiveError | undefined;
}

/**
 * The realm widget, the server secret and one token against this request:
 * the checks both the anonymous gate and the step-up proof need. Refusals are
 * logged here with the caller's consequence, so every caller names the same
 * reason and never logs a key or token.
 */
export const verifyRequestCaptcha = async ({
  req,
  authSettings,
  settings,
  token,
  consequence,
  beforeTokenCheck
}: RequestCaptchaInput): Promise<RequestCaptchaOutcome> => {
  const widget = widgetOf(authSettings, settings);
  if (widget.outcome === 'refused') {
    logRefusal(widget.reason, consequence, widget.detail);
    return { outcome: 'refused', error: errors.CAPTCHA_FAILED() };
  }

  if (!settings?.secretKey?.trim()) {
    logRefusal('missing-secret', consequence);
    return { outcome: 'refused', error: errors.CAPTCHA_FAILED() };
  }

  const early = beforeTokenCheck?.();
  if (early) return { outcome: 'refused', error: early };

  if (!token) {
    return { outcome: 'refused', error: errors.CAPTCHA_REQUIRED() };
  }

  const verdict = await verifyTurnstileToken(token, {
    secretKey: settings.secretKey,
    expectedHostname: routedHostOf(req),
    expectedHostnames: settings.expectedHostnames,
    remoteip: req.clientIp
  });

  if (verdict.testingKey) {
    log.warn(
      '[captcha] testing-key: CAPTCHA_SECRET_KEY is a Turnstile testing key. It does not check for bots, and the hostname rule is skipped for its tokens.'
    );
  }

  if (verdict.outcome === 'refused') {
    logRefusal(verdict.reason, consequence, verdict.detail);
    return { outcome: 'refused', error: errors.CAPTCHA_FAILED() };
  }

  return { outcome: 'accepted', verdict };
};

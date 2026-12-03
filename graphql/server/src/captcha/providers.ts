import type { TurnstileRefusal } from '@constructive-io/captcha';
import type { AuthSettings } from '@constructive-io/express-context';
import type { CaptchaOptions } from '@constructive-io/graphql-types';
import { createHash } from 'crypto';

export type WidgetRefusal = 'site-key-missing' | 'site-key-foreign';

/** The site key of the widget a realm's page must render, or the reason the server cannot verify for that realm. */
export type WidgetResolution =
  | { outcome: 'accepted'; siteKey: string }
  | { outcome: 'refused'; reason: WidgetRefusal; detail?: string };

/** Why the server refused a token or a realm's widget. The client gets one code for all of them, `CAPTCHA_FAILED`. */
export type CaptchaRefusal = TurnstileRefusal | WidgetRefusal;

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

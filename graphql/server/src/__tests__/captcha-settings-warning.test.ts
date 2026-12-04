import { TURNSTILE_TEST_SITE_KEYS } from '@constructive-io/captcha';
import type { ConstructiveOptions } from '@constructive-io/graphql-types';
import { Logger } from '@pgpmjs/logger';
import { svcCache } from '@pgpmjs/server-utils';
import { graphileCache } from 'graphile-cache';

import { Server } from '../server';

const CAPTCHA_SETTINGS = ['CAPTCHA_SECRET_KEY', 'CAPTCHA_SITE_KEY'] as const;
const SAVED_SETTINGS = CAPTCHA_SETTINGS.map((name) => [name, process.env[name]] as const);

const servers: Server[] = [];

/**
 * Builds a server without listening on it, and returns each startup warning
 * that names a captcha setting. Port 1 refuses every connection, so nothing
 * the constructor touches can reach a database.
 */
const captchaStartupWarnings = (captcha: ConstructiveOptions['captcha']): string[] => {
  const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  try {
    servers.push(
      new Server({ pg: { host: '127.0.0.1', port: 1, database: 'captcha_settings_warning_test' }, captcha })
    );
    return warn.mock.calls.map((call) => String(call[0])).filter((line) => CAPTCHA_SETTINGS.some((name) => line.includes(name)));
  } finally {
    warn.mockRestore();
  }
};

describe('the captcha settings warning at server start', () => {
  beforeEach(() => {
    for (const name of CAPTCHA_SETTINGS) delete process.env[name];
  });

  afterEach(async () => {
    for (const server of servers.splice(0)) await server.close();
    svcCache.clear();
    graphileCache.clear();
  });

  afterAll(() => {
    for (const [name, value] of SAVED_SETTINGS) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it('warns once, naming both settings, when the server has neither', () => {
    const warnings = captchaStartupWarnings(undefined);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('CAPTCHA_SECRET_KEY');
    expect(warnings[0]).toContain('CAPTCHA_SITE_KEY');
  });

  it.each([
    ['only the secret key', { secretKey: 'a-secret' }, 'CAPTCHA_SITE_KEY', 'CAPTCHA_SECRET_KEY'],
    ['only the site key', { siteKey: 'a-site-key' }, 'CAPTCHA_SECRET_KEY', 'CAPTCHA_SITE_KEY']
  ])('warns once, naming only the missing one, when the server has %s', (_case, captcha, missing, present) => {
    const warnings = captchaStartupWarnings(captcha);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(missing);
    expect(warnings[0]).not.toContain(present);
  });

  it('does not warn when the server has both', () => {
    expect(captchaStartupWarnings({ secretKey: 'a-secret', siteKey: 'a-site-key' })).toEqual([]);
  });

  it.each([
    ['an empty secret key', { secretKey: '', siteKey: 'a-site-key' }, 'CAPTCHA_SECRET_KEY'],
    ['a whitespace site key', { secretKey: 'a-secret', siteKey: '   ' }, 'CAPTCHA_SITE_KEY']
  ])('treats %s as unset', (_case, captcha, missing) => {
    const warnings = captchaStartupWarnings(captcha);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(missing);
  });

  it.each([...TURNSTILE_TEST_SITE_KEYS])('warns once that the site key %s is one Cloudflare publishes for testing', (siteKey) => {
    const warnings = captchaStartupWarnings({ secretKey: 'a-secret', siteKey });

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('CAPTCHA_SITE_KEY');
    expect(warnings[0]).toContain('testing');
    expect(warnings[0]).toContain('does not check for bots');
    expect(warnings[0]).not.toContain('hostname rule');
  });

  it('warns for a test site key with surrounding whitespace', () => {
    const warnings = captchaStartupWarnings({ secretKey: 'a-secret', siteKey: '  1x00000000000000000000AA  ' });

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('testing');
  });
});

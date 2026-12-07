import { once } from 'node:events';
import http from 'node:http';
import { runInNewContext } from 'node:vm';

import { Logger } from '@pgpmjs/logger';
import { svcCache } from '@pgpmjs/server-utils';
import { createHash } from 'crypto';
import type { Express } from 'express';
import request from 'supertest';

import { Server } from '../server';

const REALM_ON = 'app.test.constructive.io';
const REALM_OFF = 'off.test.constructive.io';
const DATABASE_ID = '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9';
const SITE_KEY = 'site-key-of-the-realm';
const OTHER_SITE_KEY = 'site-key-of-another-widget';
const TOKEN = 'a-token+with/chars=';
const TURNSTILE_API = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const DONE_LINE = 'Check complete. You can close this window.';

/**
 * The policy the plan names, directive for directive. It is written out here
 * and not imported, so a change to the server's copy fails this file.
 */
const CSP =
  "default-src 'none'; script-src 'self' https://challenges.cloudflare.com; " +
  'frame-src https://challenges.cloudflare.com; connect-src https://challenges.cloudflare.com; ' +
  "style-src 'self'; frame-ancestors 'none'";

type AuthSettings = { enableCaptcha?: boolean; captchaSiteKey?: string | null };

let server: Server;
let listener: http.Server;

const route = (host: string, authSettings: AuthSettings): void => {
  svcCache.set(host, { apiId: 'app-api', databaseId: DATABASE_ID, isPublic: true, authSettings } as never);
};

const get = (path: string, host = REALM_ON) => request(listener).get(path).set('Host', host);

/** The three things the server sends for the check window, with the name each carries in a test's title. */
const PARTS = [
  ['the page', '/captcha'],
  ['the script', '/captcha.js'],
  ['the style sheet', '/captcha.css']
] as const;

/** The rules of the style sheet as the server serves it, one selector and body each. */
const stylesheetRules = async (): Promise<Array<{ selector: string; body: string }>> =>
  [...(await get('/captcha.css')).text.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((match) => ({ selector: match[1].trim(), body: match[2] }));

/**
 * Builds a server for `siteKey` and serves the requests of the test from it on
 * a loopback address. With `secretKey` null, the server cannot verify.
 *
 * `request(app)` would listen on every interface instead. On macOS that
 * listener can be given a port another process already holds on loopback, and
 * the request then reaches that process. Port 1 refuses every connection, so
 * a request that tried the database would fail loudly.
 */
const startServer = async (
  siteKey = SITE_KEY,
  trustsProxy = false,
  secretKey: string | null = 'page-test-secret'
): Promise<void> => {
  server = new Server({
    pg: { host: '127.0.0.1', port: 1, database: 'captcha_page_route_test' },
    ...(trustsProxy && { server: { trustProxy: true } }),
    captcha: { siteKey, ...(secretKey && { secretKey }) }
  });
  listener = http.createServer((server as unknown as { app: Express }).app).listen(0, '127.0.0.1');
  await once(listener, 'listening');
};

const stopServer = async (): Promise<void> => {
  await new Promise<void>((resolve) => listener.close(() => resolve()));
  await server.close();
};

type Turnstile = { render: jest.Mock; reset: jest.Mock; remove: jest.Mock };

const fakeTurnstile = (): Turnstile => {
  const turnstile = { render: jest.fn(), reset: jest.fn(), remove: jest.fn() };
  turnstile.render.mockReturnValue('widget-id');
  return turnstile;
};

type ScriptEffects = {
  turnstile: Turnstile;
  navigatedTo: string[];
  reloads: () => number;
  notice: { hidden: boolean; textContent: string };
  mount: { hidden: boolean };
  prompt: { hidden: boolean };
  status: { hidden: boolean };
  retry: { hidden: boolean; click: () => void };
  widgetOptions: () => Record<string, (...args: unknown[]) => void>;
  setTurnstile: (next: Turnstile) => void;
  fireDomContentLoaded: () => void;
};

/** Runs the served script against a stand-in page and browser. `turnstile` is null when its script has not loaded. */
const runScript = (script: string, turnstile: Turnstile | null = fakeTurnstile()): ScriptEffects => {
  const navigatedTo: string[] = [];
  let reloaded = 0;
  const notice = { hidden: true, textContent: '' };
  const clickListeners: Array<() => void> = [];
  const domReadyListeners = new Set<() => void>();
  const retry = {
    hidden: true,
    addEventListener: (type: string, listener: () => void) => {
      if (type === 'click') clickListeners.push(listener);
    },
    click: () => clickListeners.forEach((listener) => listener())
  };
  const mount = {
    hidden: false,
    getAttribute: (name: string) => (name === 'data-sitekey' ? SITE_KEY : null)
  };
  const elements: Record<string, object> = {
    captcha: mount,
    notice,
    prompt: { hidden: false },
    status: { hidden: false },
    retry
  };
  const window: Record<string, unknown> = {
    location: {
      set href(url: string) {
        navigatedTo.push(url);
      },
      reload: () => {
        reloaded += 1;
      }
    }
  };
  if (turnstile) window.turnstile = turnstile;
  runInNewContext(script, {
    document: {
      getElementById: (id: string) => elements[id],
      addEventListener: (type: string, listener: () => void) => {
        if (type === 'DOMContentLoaded') domReadyListeners.add(listener);
      },
      removeEventListener: (type: string, listener: () => void) => {
        if (type === 'DOMContentLoaded') domReadyListeners.delete(listener);
      }
    },
    window,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval
  });
  return {
    turnstile: turnstile ?? fakeTurnstile(),
    navigatedTo,
    reloads: () => reloaded,
    notice,
    mount,
    prompt: elements.prompt as { hidden: boolean },
    status: elements.status as { hidden: boolean },
    retry: retry as { hidden: boolean; click: () => void },
    widgetOptions: () => (window.turnstile as Turnstile).render.mock.calls[0][1],
    setTurnstile: (next: Turnstile) => {
      window.turnstile = next;
    },
    fireDomContentLoaded: () => {
      [...domReadyListeners].forEach((listener) => listener());
    }
  };
};

describe('the challenge page', () => {
  const saved = { secret: process.env.CAPTCHA_SECRET_KEY, oldSecret: process.env.RECAPTCHA_SECRET_KEY };

  beforeAll(() => {
    process.env.CAPTCHA_SECRET_KEY = 'secret-must-stay-on-the-server';
    process.env.RECAPTCHA_SECRET_KEY = 'old-secret-must-stay-on-the-server';
  });

  afterAll(() => {
    for (const [name, value] of Object.entries({ CAPTCHA_SECRET_KEY: saved.secret, RECAPTCHA_SECRET_KEY: saved.oldSecret })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  beforeEach(async () => {
    await startServer();
    route(REALM_ON, { enableCaptcha: true, captchaSiteKey: SITE_KEY });
  });

  afterEach(async () => {
    await stopServer();
    svcCache.clear();
  });

  /** Silences `error` and `warn` for one test and hands back what they were called with. Restores only its own spies. */
  const captureLogs = () => {
    const silent = (): void => undefined;
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation(silent);
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(silent);
    return {
      error,
      warn,
      lines: (): string[] => error.mock.calls.map((call) => String(call[0])),
      restore: () => {
        error.mockRestore();
        warn.mockRestore();
      }
    };
  };

  it('answers 200 with HTML that carries the site key the server verifies for', async () => {
    const res = await get('/captcha');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.text).toContain(`data-sitekey="${SITE_KEY}"`);
  });

  it.each(PARTS)('sends on %s the policy the plan names, exactly', async (_what, path) => {
    const res = await get(path);

    expect(res.headers['content-security-policy']).toBe(CSP);
  });

  it.each(PARTS)('lets no cache store %s and lets it name no referrer', async (_what, path) => {
    const res = await get(path);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it('loads its own script without defer ahead of Turnstile, and has nothing inline that the policy blocks', async () => {
    const res = await get('/captcha');

    const tags = [...res.text.matchAll(/<script\b([^>]*)>/g)].map((match) => match[1]);
    const sources = tags.map((attrs) => /\bsrc="([^"]*)"/.exec(attrs)?.[1]);
    expect(sources).toEqual(['/captcha.js', TURNSTILE_API]);
    expect(tags[0]).not.toMatch(/\bdefer\b/);
    expect(tags[1]).toMatch(/\bdefer\b/);
    expect(res.text.indexOf('</main>')).toBeLessThan(res.text.indexOf('<script src="/captcha.js">'));
    expect(res.text).not.toMatch(/<style\b|\sstyle="|<iframe\b|\son[a-z]+="/i);
  });

  it('loads the Turnstile script from the one host the policy names', async () => {
    const res = await get('/captcha');

    const hosts = [...res.text.matchAll(/\bsrc="(https?:\/\/[^"/]+)/g)].map((match) => match[1]);
    expect(hosts).toEqual(['https://challenges.cloudflare.com']);
  });

  it.each(PARTS)('holds no secret on %s', async (_what, path) => {
    const res = await get(path);

    expect(res.text).not.toContain('secret-must-stay-on-the-server');
    expect(res.text).not.toContain('old-secret-must-stay-on-the-server');
  });

  it('escapes a site key that would otherwise end its attribute', async () => {
    const hostileKey = 'k"><script>alert(1)</script>';
    await stopServer();
    await startServer(hostileKey);
    route(REALM_ON, { enableCaptcha: true, captchaSiteKey: hostileKey });

    const res = await get('/captcha');

    expect(res.status).toBe(200);
    expect(res.text).toContain('data-sitekey="k&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"');
    expect(res.text).not.toContain('<script>alert(1)');
  });

  it('answers 200 with JavaScript on /captcha.js', async () => {
    const res = await get('/captcha.js');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/javascript/);
    expect(res.text).toContain('turnstile.render');
  });

  it('carries a Retry control, hidden until the script shows it', async () => {
    const res = await get('/captcha');

    expect(res.text).toContain('<button id="retry" type="button" hidden>Retry</button>');
  });

  it('offers a Cancel that hands a cancel to the app, and needs no script to do it', async () => {
    const res = await get('/captcha');

    expect(res.text).toContain('<a id="cancel" href="constructive://captcha?cancelled">Cancel</a>');
  });

  it('links one style sheet, from this origin and ahead of both scripts', async () => {
    const res = await get('/captcha');

    const links = [...res.text.matchAll(/<link\b[^>]*>/g)].map((match) => match[0]);
    expect(links).toEqual(['<link rel="stylesheet" href="/captcha.css">']);
    expect(res.text.indexOf(links[0])).toBeLessThan(res.text.indexOf('<script src="/captcha.js">'));
    expect(res.text).toContain('<meta name="color-scheme" content="light dark">');
  });

  it('answers 200 with a style sheet on /captcha.css that loads nothing of its own and names no key', async () => {
    const res = await get('/captcha.css');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/css/);
    expect(res.text).not.toMatch(/@import|url\(/i);
    expect(res.text).not.toContain(SITE_KEY);
  });

  it('says it is checking from the start, inside the one place that also holds the widget and the retry line', async () => {
    const res = await get('/captcha');

    const start = res.text.indexOf('<div id="stage">');
    const end = res.text.indexOf('</div>\n</main>');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const stage = res.text.slice(start, end);
    expect(stage).toContain(
      '<p id="status" role="status"><span class="spinner" aria-hidden="true"></span>Checking&hellip;</p>'
    );
    for (const id of ['captcha', 'notice', 'retry']) expect(stage).toContain(`id="${id}"`);
  });

  it('keeps the space of the instruction while it is hidden, so the title and the place below it do not move', async () => {
    const rules = (await stylesheetRules()).filter((rule) => /#prompt\[hidden\]/.test(rule.selector));

    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule.body).not.toMatch(/display:\s*none/);
    expect(rules.some((rule) => /visibility:\s*hidden/.test(rule.body))).toBe(true);
  });

  it('hides the box and the checking line completely once the script hides them', async () => {
    const rules = await stylesheetRules();
    const ids = ['captcha', 'status', 'notice', 'retry'];

    // For each element, the bodies of its hidden rules that leave it displayed. Empty means hidden for good.
    const stillShown = Object.fromEntries(
      ids.map((id) => {
        const own = rules.filter((rule) => new RegExp(`#${id}\\[hidden\\]`).test(rule.selector));
        return [
          id,
          own.length === 0
            ? ['no rule']
            : own.filter((rule) => !/display:\s*none/.test(rule.body)).map((rule) => rule.body)
        ];
      })
    );

    expect(stillShown).toEqual({ captcha: [], status: [], notice: [], retry: [] });
  });

  describe('on a realm with the check off', () => {
    beforeEach(() => {
      route(REALM_OFF, { enableCaptcha: false, captchaSiteKey: SITE_KEY });
    });

    it.each(PARTS)('answers 404 on %s, uncached, with no site key, no page policy and nothing logged', async (_what, path) => {
      const logs = captureLogs();

      try {
        const res = await get(path, REALM_OFF);

        expect(res.status).toBe(404);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.text).not.toContain(SITE_KEY);
        expect(res.headers['content-security-policy']).toBeUndefined();
        expect(res.headers['referrer-policy']).toBeUndefined();
        expect(logs.error).not.toHaveBeenCalled();
        expect(logs.warn).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });
  });

  describe.each([
    ['no site key', { enableCaptcha: true }],
    ['a null site key', { enableCaptcha: true, captchaSiteKey: null }],
    ['a blank site key', { enableCaptcha: true, captchaSiteKey: '   ' }]
  ])('on a realm with the check on and %s', (_what, authSettings) => {
    beforeEach(() => {
      route(REALM_OFF, authSettings);
    });

    it.each(PARTS)('answers 404 on %s, uncached, with no page policy, and logs site-key-missing at error', async (_what, path) => {
      const logs = captureLogs();

      try {
        const res = await get(path, REALM_OFF);

        expect(res.status).toBe(404);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.text).not.toContain(SITE_KEY);
        expect(res.headers['content-security-policy']).toBeUndefined();
        expect(res.headers['referrer-policy']).toBeUndefined();
        expect(logs.lines()).toEqual([expect.stringContaining('[captcha] site-key-missing:')]);
        expect(logs.lines()[0]).toContain(`answering 404 on GET ${path} for ${REALM_OFF}`);
        expect(logs.warn).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });
  });

  describe('on a realm with the check on and a site key the server does not verify for', () => {
    beforeEach(() => {
      route(REALM_OFF, { enableCaptcha: true, captchaSiteKey: OTHER_SITE_KEY });
    });

    it.each(PARTS)('answers 404 on %s, uncached, sends neither site key, and logs site-key-foreign at error without either key', async (_what, path) => {
      const logs = captureLogs();

      try {
        const res = await get(path, REALM_OFF);

        expect(res.status).toBe(404);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.text).not.toContain(OTHER_SITE_KEY);
        expect(res.text).not.toContain(SITE_KEY);
        expect(res.headers['content-security-policy']).toBeUndefined();
        expect(res.headers['referrer-policy']).toBeUndefined();

        expect(logs.lines()).toEqual([expect.stringContaining('[captcha] site-key-foreign:')]);
        const line = logs.lines()[0];
        expect(line).toContain(`answering 404 on GET ${path} for ${REALM_OFF}`);
        expect(line).toContain(`realm=sha256:${createHash('sha256').update(OTHER_SITE_KEY).digest('hex').slice(0, 12)}`);
        expect(line).toContain(`server=sha256:${createHash('sha256').update(SITE_KEY).digest('hex').slice(0, 12)}`);
        expect(line).not.toContain(OTHER_SITE_KEY);
        expect(line).not.toContain(SITE_KEY);
        expect(logs.warn).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });
  });

  describe('on a server that trusts its proxy', () => {
    const FORWARDED_HOST = 'other.example';

    beforeEach(async () => {
      await stopServer();
      await startServer(SITE_KEY, true);
      route(REALM_ON, { enableCaptcha: true, captchaSiteKey: '   ' });
    });

    it('names the host of the Host header, and not of X-Forwarded-Host, in the 404 line for a realm with a blank site key', async () => {
      const logs = captureLogs();

      try {
        const res = await get('/captcha').set('X-Forwarded-Host', FORWARDED_HOST);

        expect(res.status).toBe(404);
        expect(logs.lines()).toEqual([expect.stringContaining('[captcha] site-key-missing:')]);
        expect(logs.lines()[0]).toContain(`answering 404 on GET /captcha for ${REALM_ON}`);
        expect(logs.lines()[0]).not.toContain(FORWARDED_HOST);
        expect(logs.warn).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });
  });

  describe('on a server that has no secret', () => {
    beforeEach(async () => {
      await stopServer();
      // The server merges the environment into its options.
      const secret = process.env.CAPTCHA_SECRET_KEY;
      delete process.env.CAPTCHA_SECRET_KEY;
      try {
        await startServer(SITE_KEY, false, null);
      } finally {
        process.env.CAPTCHA_SECRET_KEY = secret;
      }
      route(REALM_ON, { enableCaptcha: true, captchaSiteKey: SITE_KEY });
    });

    it.each(PARTS)('answers 404 on %s, uncached, sends no site key, and logs missing-secret at error', async (_what, path) => {
      const logs = captureLogs();

      try {
        const res = await get(path);

        expect(res.status).toBe(404);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.text).not.toContain(SITE_KEY);
        expect(logs.lines()).toEqual([expect.stringContaining('[captcha] missing-secret:')]);
        expect(logs.lines()[0]).toContain(`answering 404 on GET ${path} for ${REALM_ON}`);
        expect(logs.warn).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });
  });

  describe('its script', () => {
    let script: string;

    beforeEach(async () => {
      script = (await get('/captcha.js')).text;
    });

    it('renders the widget with the site key of the page', () => {
      const { turnstile, navigatedTo } = runScript(script);

      expect(turnstile.render).toHaveBeenCalledTimes(1);
      const [mount, options] = turnstile.render.mock.calls[0];
      expect(mount.getAttribute('data-sitekey')).toBe(SITE_KEY);
      expect(options.sitekey).toBe(SITE_KEY);
      expect(turnstile.reset).not.toHaveBeenCalled();
      expect(navigatedTo).toEqual([]);
    });

    it('renders the widget hidden until it needs a click, so most people never see it', () => {
      const { widgetOptions } = runScript(script);

      expect(widgetOptions().appearance).toBe('interaction-only');
    });

    it('shows the checking line until the widget asks for a click, and keeps it hidden once the token is handed off', () => {
      const { status, widgetOptions } = runScript(script);

      expect(status.hidden).toBe(false);
      widgetOptions()['before-interactive-callback']();
      expect(status.hidden).toBe(true);

      widgetOptions().callback(TOKEN);
      widgetOptions()['before-interactive-callback']();
      expect(status.hidden).toBe(true);
    });

    it('hides the checking line when the widget passes with no click, so no line keeps turning after the check is done', () => {
      const { status, widgetOptions } = runScript(script);

      widgetOptions().callback(TOKEN);

      expect(status.hidden).toBe(true);
    });

    it('hides the widget and the checking line under the retry line, and brings both back when the widget resets', () => {
      jest.useFakeTimers();
      try {
        const { turnstile, mount, prompt, status, widgetOptions } = runScript(script);

        widgetOptions()['error-callback']('600010');
        expect(mount.hidden).toBe(true);
        expect(status.hidden).toBe(true);
        expect(prompt.hidden).toBe(true);

        jest.advanceTimersByTime(2000);
        expect(turnstile.reset).toHaveBeenCalledTimes(1);
        expect(mount.hidden).toBe(false);
        expect(status.hidden).toBe(false);
        expect(prompt.hidden).toBe(false);
      } finally {
        jest.useRealTimers();
      }
    });

    it('leaves the widget and the checking line hidden once it stops and shows Retry', () => {
      jest.useFakeTimers();
      try {
        const { mount, status, retry, widgetOptions } = runScript(script);

        for (let attempt = 0; attempt < 4; attempt += 1) {
          widgetOptions()['error-callback']('600010');
          jest.advanceTimersByTime(2000);
        }

        expect(retry.hidden).toBe(false);
        expect(mount.hidden).toBe(true);
        expect(status.hidden).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });

    it('hides Retry again when a reset works after one that failed', () => {
      jest.useFakeTimers();
      try {
        const { turnstile, retry, widgetOptions } = runScript(script);
        turnstile.reset.mockImplementationOnce(() => {
          throw new Error('no such widget');
        });

        // The first reset fails, so the page stops and shows Retry.
        widgetOptions()['error-callback']('600010');
        jest.advanceTimersByTime(2000);
        expect(retry.hidden).toBe(false);

        // The next error gets a reset that works, so the page is checking again.
        widgetOptions()['error-callback']('600010');
        jest.advanceTimersByTime(2000);

        expect(turnstile.reset).toHaveBeenCalledTimes(2);
        expect(retry.hidden).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });

    it('hides the widget and the checking line when the Turnstile script fails to load', () => {
      jest.useFakeTimers();
      try {
        const { mount, status, retry, fireDomContentLoaded } = runScript(script, null);

        fireDomContentLoaded();

        expect(retry.hidden).toBe(false);
        expect(mount.hidden).toBe(true);
        expect(status.hidden).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });

    it('hands a solved token to the app as a URL, then shows a done line in place of the instruction and removes the widget', () => {
      const { turnstile, navigatedTo, notice, prompt, widgetOptions } = runScript(script);

      widgetOptions().callback(TOKEN);

      expect(navigatedTo).toEqual([`constructive://captcha?token=${encodeURIComponent(TOKEN)}`]);
      expect(notice.hidden).toBe(false);
      expect(notice.textContent).not.toBe('');
      expect(prompt.hidden).toBe(true);
      expect(turnstile.reset).not.toHaveBeenCalled();
      expect(turnstile.remove).toHaveBeenCalledTimes(1);
      expect(turnstile.remove).toHaveBeenCalledWith('widget-id');
    });

    it('hands off exactly once: a page left 30 seconds after one solve schedules nothing and ignores a second token', () => {
      jest.useFakeTimers();
      try {
        const { turnstile, navigatedTo, widgetOptions } = runScript(script);

        widgetOptions().callback('first-token');
        jest.advanceTimersByTime(30_000);
        widgetOptions().callback('second-token');

        expect(navigatedTo).toEqual(['constructive://captcha?token=first-token']);
        expect(turnstile.reset).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('shows a retry line, waits, and then resets the widget when the widget reports an error', () => {
      jest.useFakeTimers();
      try {
        const { turnstile, navigatedTo, notice, widgetOptions } = runScript(script);

        widgetOptions()['error-callback']('600010');

        expect(notice.hidden).toBe(false);
        expect(notice.textContent).not.toBe('');
        expect(navigatedTo).toEqual([]);
        expect(turnstile.reset).not.toHaveBeenCalled();

        jest.advanceTimersByTime(5000);

        expect(turnstile.reset).toHaveBeenCalledTimes(1);
        expect(turnstile.reset).toHaveBeenCalledWith('widget-id');
      } finally {
        jest.useRealTimers();
      }
    });

    it('caps automatic resets at three, then stops and shows Retry', () => {
      jest.useFakeTimers();
      try {
        const { turnstile, notice, prompt, retry, reloads, widgetOptions } = runScript(script);

        expect(widgetOptions().retry).toBe('never');

        for (let attempt = 1; attempt <= 3; attempt += 1) {
          widgetOptions()['error-callback']('600010');
          expect(retry.hidden).toBe(true);
          expect(prompt.hidden).toBe(true);
          jest.advanceTimersByTime(2000);
          expect(turnstile.reset).toHaveBeenCalledTimes(attempt);
          expect(prompt.hidden).toBe(false);
        }

        widgetOptions()['error-callback']('600010');
        jest.advanceTimersByTime(60_000);

        expect(turnstile.reset).toHaveBeenCalledTimes(3);
        expect(prompt.hidden).toBe(true);
        expect(notice.hidden).toBe(false);
        expect(notice.textContent).not.toBe('');
        expect(retry.hidden).toBe(false);
        expect(reloads()).toBe(0);

        retry.click();
        expect(reloads()).toBe(1);
      } finally {
        jest.useRealTimers();
      }
    });

    it('keeps the done line and Retry hidden if a late widget error fires after hand-off', () => {
      jest.useFakeTimers();
      try {
        const { turnstile, notice, prompt, retry, widgetOptions } = runScript(script);

        widgetOptions().callback(TOKEN);
        const doneLine = notice.textContent;

        for (let i = 0; i < 4; i += 1) {
          widgetOptions()['error-callback']('600010');
        }
        jest.advanceTimersByTime(10_000);

        expect(notice.hidden).toBe(false);
        expect(notice.textContent).toBe(doneLine);
        expect(prompt.hidden).toBe(true);
        expect(retry.hidden).toBe(true);
        expect(turnstile.reset).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    // Cloudflare reports an expired token and an unsolved interactive challenge through these two callbacks.
    const END_OF_CHALLENGE = [
      ['the token expires (`expired-callback`)', 'expired-callback'],
      ['an interactive challenge goes unsolved in time (`timeout-callback`)', 'timeout-callback']
    ];
    it.each(END_OF_CHALLENGE)('leaves Retry hidden and the instruction in place when %s, and itself reloads and resets nothing', (_what, callback) => {
      jest.useFakeTimers();
      try {
        const { turnstile, navigatedTo, notice, prompt, retry, reloads, widgetOptions } = runScript(script);

        widgetOptions()[callback]?.();

        expect(retry.hidden).toBe(true);
        expect(prompt.hidden).toBe(false);
        expect(notice.hidden).toBe(true);
        expect(navigatedTo).toEqual([]);
        expect(turnstile.reset).not.toHaveBeenCalled();
        expect(turnstile.remove).not.toHaveBeenCalled();

        // Short of the time limit of the checking line, which has a test of its own.
        jest.advanceTimersByTime(29_000);

        expect(reloads()).toBe(0);
        expect(retry.hidden).toBe(true);
        expect(turnstile.reset).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it.each(END_OF_CHALLENGE)('leaves the reset that an earlier widget error scheduled in place when %s', (_what, callback) => {
      jest.useFakeTimers();
      try {
        const { turnstile, notice, retry, widgetOptions } = runScript(script);

        widgetOptions()['error-callback']('600010');
        widgetOptions()[callback]?.();
        jest.advanceTimersByTime(5000);

        expect(turnstile.reset).toHaveBeenCalledTimes(1);
        expect(turnstile.reset).toHaveBeenCalledWith('widget-id');
        expect(notice.hidden).toBe(true);
        expect(retry.hidden).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });

    it.each(END_OF_CHALLENGE)('leaves the done line and the hidden Retry as they are when %s after a hand-off', (_what, callback) => {
      const { turnstile, navigatedTo, notice, prompt, retry, widgetOptions } = runScript(script);

      widgetOptions().callback(TOKEN);
      widgetOptions()[callback]?.();

      expect(notice.hidden).toBe(false);
      expect(notice.textContent).toBe(DONE_LINE);
      expect(prompt.hidden).toBe(true);
      expect(retry.hidden).toBe(true);
      expect(navigatedTo).toHaveLength(1);
      expect(turnstile.reset).not.toHaveBeenCalled();
    });

    it('shows the checking line again when a click challenge times out, because the widget then starts over without a click', () => {
      const { navigatedTo, notice, prompt, retry, status, widgetOptions } = runScript(script);

      widgetOptions()['before-interactive-callback']();
      widgetOptions()['timeout-callback']?.();

      expect(status.hidden).toBe(false);
      expect(prompt.hidden).toBe(false);
      expect(notice.hidden).toBe(true);
      expect(retry.hidden).toBe(true);
      expect(navigatedTo).toEqual([]);
    });

    it('keeps the checking line hidden when a click challenge times out after the hand-off', () => {
      const { status, widgetOptions } = runScript(script);

      widgetOptions()['before-interactive-callback']();
      widgetOptions().callback(TOKEN);
      widgetOptions()['timeout-callback']?.();

      expect(status.hidden).toBe(true);
    });

    it('stops and shows Retry when the checking line stays for thirty seconds with no word from the widget', () => {
      jest.useFakeTimers();
      try {
        const { turnstile, mount, notice, retry, status, reloads } = runScript(script);

        jest.advanceTimersByTime(29_999);
        expect(retry.hidden).toBe(true);
        expect(status.hidden).toBe(false);

        jest.advanceTimersByTime(1);
        expect(retry.hidden).toBe(false);
        expect(notice.hidden).toBe(false);
        expect(status.hidden).toBe(true);
        expect(mount.hidden).toBe(true);
        expect(turnstile.reset).not.toHaveBeenCalled();
        expect(reloads()).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });

    it('sets no time limit while the widget waits for a click', () => {
      jest.useFakeTimers();
      try {
        const { retry, widgetOptions } = runScript(script);

        jest.advanceTimersByTime(20_000);
        widgetOptions()['before-interactive-callback']();
        jest.advanceTimersByTime(120_000);

        expect(retry.hidden).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });

    it('gives the checking line a full thirty seconds again each time it comes back', () => {
      jest.useFakeTimers();
      try {
        const { retry, widgetOptions } = runScript(script);

        jest.advanceTimersByTime(20_000);
        widgetOptions()['before-interactive-callback']();
        widgetOptions()['timeout-callback']?.();
        jest.advanceTimersByTime(29_999);
        expect(retry.hidden).toBe(true);

        jest.advanceTimersByTime(1);
        expect(retry.hidden).toBe(false);
      } finally {
        jest.useRealTimers();
      }
    });

    it('counts the time limit again after an automatic reset', () => {
      jest.useFakeTimers();
      try {
        const { retry, widgetOptions } = runScript(script);

        jest.advanceTimersByTime(20_000);
        widgetOptions()['error-callback']('600010');
        jest.advanceTimersByTime(2000);
        jest.advanceTimersByTime(29_999);
        expect(retry.hidden).toBe(true);

        jest.advanceTimersByTime(1);
        expect(retry.hidden).toBe(false);
      } finally {
        jest.useRealTimers();
      }
    });

    it('sets no time limit once the token is handed off', () => {
      jest.useFakeTimers();
      try {
        const { notice, retry, widgetOptions } = runScript(script);

        widgetOptions().callback(TOKEN);
        jest.advanceTimersByTime(120_000);

        expect(retry.hidden).toBe(true);
        expect(notice.textContent).toBe(DONE_LINE);
      } finally {
        jest.useRealTimers();
      }
    });

    it('does not reset a widget it already removed when a retry succeeds before the pause ends', () => {
      jest.useFakeTimers();
      try {
        const { turnstile, navigatedTo, notice, widgetOptions } = runScript(script);

        widgetOptions()['error-callback']('600010');
        widgetOptions().callback(TOKEN);
        jest.advanceTimersByTime(5000);

        expect(navigatedTo).toHaveLength(1);
        expect(turnstile.remove).toHaveBeenCalledWith('widget-id');
        expect(turnstile.reset).not.toHaveBeenCalled();
        expect(notice.textContent).not.toBe('The check could not finish. Wait a moment, then try again.');
      } finally {
        jest.useRealTimers();
      }
    });

    it('shows a retry line with a Retry control and hides the prompt when the Turnstile script fails to load', () => {
      jest.useFakeTimers();
      try {
        const { turnstile, navigatedTo, reloads, notice, prompt, retry, fireDomContentLoaded } = runScript(script, null);

        fireDomContentLoaded();

        expect(turnstile.render).not.toHaveBeenCalled();
        expect(prompt.hidden).toBe(true);
        expect(notice.hidden).toBe(false);
        expect(notice.textContent).not.toBe('');
        expect(navigatedTo).toEqual([]);
        expect(retry.hidden).toBe(false);
        expect(reloads()).toBe(0);
      } finally {
        jest.useRealTimers();
      }
    });

    it('waits up to fifteen seconds for a stalled Turnstile script, then hides the prompt and shows Retry', () => {
      jest.useFakeTimers();
      try {
        const { navigatedTo, reloads, notice, prompt, retry } = runScript(script, null);

        jest.advanceTimersByTime(14_900);
        expect(prompt.hidden).toBe(false);
        expect(retry.hidden).toBe(true);

        jest.advanceTimersByTime(100);
        expect(prompt.hidden).toBe(true);
        expect(notice.hidden).toBe(false);
        expect(notice.textContent).not.toBe('');
        expect(retry.hidden).toBe(false);
        expect(navigatedTo).toEqual([]);

        jest.advanceTimersByTime(30_000);
        expect(reloads()).toBe(0);

        retry.click();
        expect(reloads()).toBe(1);
      } finally {
        jest.useRealTimers();
      }
    });

    it('renders the widget if Turnstile arrives during the fifteen-second wait', () => {
      jest.useFakeTimers();
      try {
        const { notice, prompt, retry, setTurnstile } = runScript(script, null);
        const late = fakeTurnstile();

        jest.advanceTimersByTime(3000);
        setTurnstile(late);
        jest.advanceTimersByTime(200);

        expect(late.render).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(20_000);
        expect(prompt.hidden).toBe(false);
        expect(notice.hidden).toBe(true);
        expect(retry.hidden).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });

    it('hides the prompt and shows Retry when turnstile.render throws', () => {
      const broken = fakeTurnstile();
      broken.render.mockImplementation(() => {
        throw new Error('render failed');
      });

      const { navigatedTo, reloads, notice, prompt, retry } = runScript(script, broken);

      expect(prompt.hidden).toBe(true);
      expect(notice.hidden).toBe(false);
      expect(notice.textContent).not.toBe('');
      expect(retry.hidden).toBe(false);
      expect(navigatedTo).toEqual([]);
      expect(reloads()).toBe(0);

      retry.click();
      expect(reloads()).toBe(1);
    });

    it.each([
      ['undefined', undefined],
      ['null', null]
    ])('hides the prompt and shows Retry when turnstile.render returns %s', (_label, emptyWidget) => {
      const broken = fakeTurnstile();
      broken.render.mockReturnValue(emptyWidget);

      const { navigatedTo, reloads, notice, prompt, retry } = runScript(script, broken);

      expect(prompt.hidden).toBe(true);
      expect(notice.hidden).toBe(false);
      expect(notice.textContent).not.toBe('');
      expect(retry.hidden).toBe(false);
      expect(navigatedTo).toEqual([]);
      expect(reloads()).toBe(0);

      retry.click();
      expect(reloads()).toBe(1);
    });

    it('reloads the page when the user clicks Retry, and never by itself', () => {
      jest.useFakeTimers();
      try {
        const { reloads, retry, fireDomContentLoaded } = runScript(script, null);
        fireDomContentLoaded();
        jest.advanceTimersByTime(30_000);

        expect(reloads()).toBe(0);

        retry.click();

        expect(reloads()).toBe(1);
      } finally {
        jest.useRealTimers();
      }
    });

    it('keeps Retry hidden while the widget can render', () => {
      const { retry } = runScript(script);

      expect(retry.hidden).toBe(true);
    });
  });
});

import { Server } from '@constructive-io/graphql-server';
import path from 'path';
import type { PgTestClient } from 'pgsql-test/test-client';
import type supertest from 'supertest';

import { getConnections, seed } from '../src';

jest.setTimeout(60000);

const sharedSeedRoot = path.join(__dirname, '..', '..', '..', '__fixtures__', 'seed');
const localSeeds = path.join(__dirname, '..', '__fixtures__', 'seed');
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
const DATABASE_ID = '80a2eaaf-f77e-4bfe-8506-df929ef1b8d9';
const SETTINGS = '"simple-pets-auth-private".app_settings_auth';
const SITE_KEY = 'site-key-of-the-realm';
const OTHER_SITE_KEY = 'site-key-of-another-widget';

/** The policy the plan names, written out so a change to the server's copy fails here. */
const CSP =
  "default-src 'none'; script-src 'self' https://challenges.cloudflare.com; " +
  'frame-src https://challenges.cloudflare.com; connect-src https://challenges.cloudflare.com; ' +
  "style-src 'self'; frame-ancestors 'none'";

describe('the challenge page', () => {
  let pg: PgTestClient;
  let request: supertest.Agent;
  let teardown: () => Promise<void>;
  const savedCaptchaEnvironment = {
    CAPTCHA_SECRET_KEY: process.env.CAPTCHA_SECRET_KEY,
    CAPTCHA_SITE_KEY: process.env.CAPTCHA_SITE_KEY
  };

  const get = (path: string, host = HOST) => request.get(path).set('Host', host);

  const setCheck = async (enableCaptcha: boolean, captchaSiteKey: string | null): Promise<void> => {
    await pg.query(`UPDATE ${SETTINGS} SET enable_captcha = $1, captcha_site_key = $2`, [
      enableCaptcha,
      captchaSiteKey
    ]);
    const listener = new Server({ pg: pg.config, api: { isPublic: true } });
    try {
      await listener.flush(DATABASE_ID);
    } finally {
      await listener.close();
    }
  };

  beforeAll(async () => {
    // The server verifies for SITE_KEY, and the realm's row names the same key.
    process.env.CAPTCHA_SECRET_KEY = 'secret-must-stay-on-the-server';
    process.env.CAPTCHA_SITE_KEY = SITE_KEY;
    ({ pg, request, teardown } = await getConnections(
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
          path.join(localSeeds, 'auth-cookie', 'schema.sql'),
          path.join(localSeeds, 'captcha', 'schema.sql')
        ])
      ]
    ));
    await setCheck(true, SITE_KEY);
  });

  afterAll(async () => {
    for (const [name, value] of Object.entries(savedCaptchaEnvironment)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await teardown();
  });

  describe('on a realm with the check on', () => {
    it('answers 200 with HTML that carries the site key of the realm', async () => {
      const res = await get('/captcha');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/^text\/html/);
      expect(res.text).toContain(`data-sitekey="${SITE_KEY}"`);
      expect(res.text).not.toContain(OTHER_SITE_KEY);
    });

    it('answers 200 with JavaScript from /captcha.js', async () => {
      const res = await get('/captcha.js');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/^text\/javascript/);
      expect(res.text).toContain('turnstile.render');
    });

    it('answers 200 with CSS from /captcha.css, and names no key', async () => {
      const res = await get('/captcha.css');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/^text\/css/);
      expect(res.text).not.toContain(SITE_KEY);
    });

    it.each([
      ['the page', '/captcha'],
      ['the script', '/captcha.js'],
      ['the style sheet', '/captcha.css']
    ])('sends on %s the policy the plan names, exactly', async (_what, path) => {
      const res = await get(path);

      expect(res.headers['content-security-policy']).toBe(CSP);
    });

    it.each([
      ['the page', '/captcha'],
      ['the script', '/captcha.js'],
      ['the style sheet', '/captcha.css']
    ])('lets no cache store %s and lets it name no referrer', async (_what, path) => {
      const res = await get(path);

      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
    });

    it('loads Turnstile and its own script, and has nothing inline that the policy blocks', async () => {
      const res = await get('/captcha');

      const sources = [...res.text.matchAll(/<script\b([^>]*)>/g)].map((match) => /\bsrc="([^"]*)"/.exec(match[1])?.[1]);
      expect(sources).toEqual(['/captcha.js', 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit']);
      expect(res.text).not.toMatch(/<style\b|\sstyle="|<iframe\b|\son[a-z]+="/i);
      expect(res.text).toContain('<a id="cancel" href="constructive://captcha?cancelled">Cancel</a>');
    });

    it('holds no secret', async () => {
      for (const res of [await get('/captcha'), await get('/captcha.js'), await get('/captcha.css')]) {
        expect(res.text).not.toContain('secret-must-stay-on-the-server');
      }
    });
  });

  describe('when the realm turns the check off', () => {
    beforeAll(async () => {
      await setCheck(false, SITE_KEY);
    });

    afterAll(async () => {
      await setCheck(true, SITE_KEY);
    });

    it.each([
      ['the page', '/captcha'],
      ['the script', '/captcha.js'],
      ['the style sheet', '/captcha.css']
    ])('answers 404 on %s, and sends no site key', async (_what, path) => {
      const res = await get(path);

      expect(res.status).toBe(404);
      expect(res.text).not.toContain(SITE_KEY);
      expect(res.headers['content-security-policy']).toBeUndefined();
    });
  });

  describe('when the realm has the check on and no site key', () => {
    beforeAll(async () => {
      await setCheck(true, null);
    });

    afterAll(async () => {
      await setCheck(true, SITE_KEY);
    });

    it('answers 404 on the page', async () => {
      expect((await get('/captcha')).status).toBe(404);
    });
  });

  it('answers 404 once the realm changes to a site key the server does not verify for, and 200 again once it changes back', async () => {
    await setCheck(true, OTHER_SITE_KEY);
    const foreign = await get('/captcha');

    expect(foreign.status).toBe(404);
    expect(foreign.headers['cache-control']).toBe('no-store');
    expect(foreign.text).not.toContain(OTHER_SITE_KEY);
    expect(foreign.text).not.toContain(SITE_KEY);

    await setCheck(true, SITE_KEY);
    const res = await get('/captcha');

    expect(res.status).toBe(200);
    expect(res.text).toContain(`data-sitekey="${SITE_KEY}"`);
    expect(res.text).not.toContain(OTHER_SITE_KEY);
  });

  it('answers 404 on a host that resolves to no API', async () => {
    expect((await get('/captcha', 'nothing-here.test.constructive.io')).status).toBe(404);
  });

  it('answers 404 on POST /captcha, which is not a route', async () => {
    const res = await request.post('/captcha').set('Host', HOST).send({});

    expect([404, 405]).toContain(res.status);
  });
});

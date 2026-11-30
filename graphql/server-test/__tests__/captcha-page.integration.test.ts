/**
 * The challenge page through the real server, a real database and the routing
 * that resolves a host to its realm: 200 with the site key of that realm when
 * the check is on, and 404 when it is off or the realm has no site key.
 *
 * A realm's captcha settings live in its database, and this suite has one
 * database. So the realm is moved from one state to the next the way an
 * operator would change it, and the server is told to drop what it cached
 * for the realm, as it is on a schema change.
 */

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
const OTHER_SITE_KEY = 'site-key-set-later';

/** The policy the plan names, written out so a change to the server's copy fails here. */
const CSP =
  "default-src 'none'; script-src 'self' https://challenges.cloudflare.com; " +
  'frame-src https://challenges.cloudflare.com; connect-src https://challenges.cloudflare.com; ' +
  "style-src 'self'; frame-ancestors 'none'";

describe('the challenge page', () => {
  let pg: PgTestClient;
  let request: supertest.Agent;
  let teardown: () => Promise<void>;
  const savedSecret = process.env.CAPTCHA_SECRET_KEY;

  const get = (path: string, host = HOST) => request.get(path).set('Host', host);

  /** Sets the captcha settings of the realm, then makes the server drop what it cached for the realm. */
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
    process.env.CAPTCHA_SECRET_KEY = 'secret-must-stay-on-the-server';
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
    if (savedSecret === undefined) delete process.env.CAPTCHA_SECRET_KEY;
    else process.env.CAPTCHA_SECRET_KEY = savedSecret;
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

    it.each([
      ['the page', '/captcha'],
      ['the script', '/captcha.js']
    ])('sends on %s the policy the plan names, exactly', async (_what, path) => {
      const res = await get(path);

      expect(res.headers['content-security-policy']).toBe(CSP);
    });

    it.each([
      ['the page', '/captcha'],
      ['the script', '/captcha.js']
    ])('lets no cache store %s and lets it name no referrer', async (_what, path) => {
      const res = await get(path);

      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
    });

    it('loads Turnstile and its own script, and has nothing inline that the policy blocks', async () => {
      const res = await get('/captcha');

      const sources = [...res.text.matchAll(/<script\b([^>]*)>/g)].map((match) => /\bsrc="([^"]*)"/.exec(match[1])?.[1]);
      expect(sources).toEqual(['https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', '/captcha.js']);
      expect(res.text).not.toMatch(/<style\b|\sstyle="|<iframe\b|\son[a-z]+="/i);
    });

    it('holds no secret', async () => {
      for (const res of [await get('/captcha'), await get('/captcha.js')]) {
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
      ['the script', '/captcha.js']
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

  it('carries the site key the realm has now, once the server drops its cache', async () => {
    await setCheck(true, OTHER_SITE_KEY);

    const res = await get('/captcha');

    expect(res.status).toBe(200);
    expect(res.text).toContain(`data-sitekey="${OTHER_SITE_KEY}"`);
    expect(res.text).not.toContain(SITE_KEY);
  });

  it('answers 404 on a host that resolves to no API', async () => {
    expect((await get('/captcha', 'nothing-here.test.constructive.io')).status).toBe(404);
  });

  it('answers 404 on POST /captcha, which is not a route', async () => {
    const res = await request.post('/captcha').set('Host', HOST).send({});

    expect([404, 405]).toContain(res.status);
  });
});

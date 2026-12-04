import http from 'http';
import type { AddressInfo } from 'net';

import {
  TURNSTILE_ERROR_CODES,
  TURNSTILE_MAX_TOKEN_LENGTH,
  TURNSTILE_SITEVERIFY_URL,
  verifyTurnstileToken
} from '../src';

const SECRET = 'test-secret';

type CapturedRequest = {
  url: string;
  method?: string;
  redirect?: RequestRedirect;
  secret: string | null;
  response: string | null;
  remoteip: string | null;
};

const jsonResponse = (payload: unknown, status = 200): Response =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' }
  });

describe('verifyTurnstileToken', () => {
  const realFetch = globalThis.fetch;
  let captured: CapturedRequest[];
  let responder: (req: CapturedRequest, init?: RequestInit) => Promise<Response>;

  beforeEach(() => {
    captured = [];
    responder = async () => jsonResponse({ success: true, hostname: 'app.example.com' });
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const params = new URLSearchParams(String(init?.body));
      const entry: CapturedRequest = {
        url,
        method: init?.method,
        redirect: init?.redirect,
        secret: params.get('secret'),
        response: params.get('response'),
        remoteip: params.get('remoteip')
      };
      captured.push(entry);
      return responder(entry, init);
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('local validation before any network request', () => {
    it.each([
      ['empty string', ''],
      ['whitespace only', '   \t\n '],
      ['over 2048 chars', 'a'.repeat(TURNSTILE_MAX_TOKEN_LENGTH + 1)],
      ['non-string', undefined as unknown as string]
    ])('refuses %s token with token_missing without calling fetch', async (_label, token) => {
      expect(await verifyTurnstileToken(token, { secretKey: SECRET })).toEqual({
        outcome: 'refused',
        reason: 'token_missing'
      });
      expect(captured).toEqual([]);
    });

    it('accepts a token at the 2048-char boundary', async () => {
      const maxToken = 'a'.repeat(TURNSTILE_MAX_TOKEN_LENGTH);

      expect(await verifyTurnstileToken(maxToken, { secretKey: SECRET })).toEqual({ outcome: 'accepted' });
      expect(captured).toHaveLength(1);
      expect(captured[0].response).toBe(maxToken);
    });

    it('sends a token with surrounding whitespace trimmed', async () => {
      expect(await verifyTurnstileToken('  good-token\t', { secretKey: SECRET })).toEqual({ outcome: 'accepted' });
      expect(captured).toHaveLength(1);
      expect(captured[0].response).toBe('good-token');
    });

    it.each([
      ['omitted options', undefined],
      ['empty options', {}],
      ['empty secret', { secretKey: '' }],
      ['whitespace secret', { secretKey: '   ' }]
    ])('refuses %s with missing-secret without calling fetch', async (_label, options) => {
      expect(await verifyTurnstileToken('good-token', options)).toEqual({
        outcome: 'refused',
        reason: 'missing-secret'
      });
      expect(captured).toEqual([]);
    });
  });

  describe('siteverify request and transport handling', () => {
    it('posts secret, response, and optional remoteip with redirect manual', async () => {
      expect(
        await verifyTurnstileToken('good-token', { secretKey: SECRET, remoteip: '203.0.113.10' })
      ).toEqual({ outcome: 'accepted' });

      expect(captured).toEqual([
        {
          url: TURNSTILE_SITEVERIFY_URL,
          method: 'POST',
          redirect: 'manual',
          secret: SECRET,
          response: 'good-token',
          remoteip: '203.0.113.10'
        }
      ]);
    });

    it('omits remoteip when unset or blank', async () => {
      expect(await verifyTurnstileToken('good-token', { secretKey: SECRET, remoteip: '   ' })).toEqual({
        outcome: 'accepted'
      });
      expect(captured[0].remoteip).toBeNull();
    });

    it('cancels unread res.body on non-2xx before refusing', async () => {
      const cancel = jest.fn(async (): Promise<void> => undefined);
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3]));
        },
        cancel
      });
      responder = async () => new Response(stream, { status: 503 });

      expect(await verifyTurnstileToken('good-token', { secretKey: SECRET })).toEqual({
        outcome: 'refused',
        reason: 'unreachable',
        detail: 'HTTP 503'
      });
      expect(cancel).toHaveBeenCalledTimes(1);
    });

    it('still refuses cleanly when cancelling a non-2xx body throws', async () => {
      const stream = new ReadableStream({
        cancel() {
          return Promise.reject(new Error('already closed'));
        }
      });
      responder = async () => new Response(stream, { status: 502 });

      expect(await verifyTurnstileToken('good-token', { secretKey: SECRET })).toEqual({
        outcome: 'refused',
        reason: 'unreachable',
        detail: 'HTTP 502'
      });
    });

    it('refuses a redirect without following it to the target', async () => {
      let targetHits = 0;
      const target = http.createServer((_req, res) => {
        targetHits += 1;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ success: true, hostname: 'app.example.com' }));
      });
      await new Promise<void>((resolve) => target.listen(0, '127.0.0.1', resolve));
      const targetPort = (target.address() as AddressInfo).port;

      const stub = http.createServer((_req, res) => {
        res.writeHead(307, { location: `http://127.0.0.1:${targetPort}/sink` });
        res.end('redirecting');
      });
      await new Promise<void>((resolve) => stub.listen(0, '127.0.0.1', resolve));
      const stubPort = (stub.address() as AddressInfo).port;

      try {
        responder = (_req, init) => realFetch(`http://127.0.0.1:${stubPort}/siteverify`, init);

        expect(await verifyTurnstileToken('good-token', { secretKey: SECRET })).toEqual({
          outcome: 'refused',
          reason: 'unreachable',
          detail: 'HTTP 307'
        });
        expect(targetHits).toBe(0);
      } finally {
        await new Promise<void>((resolve) => stub.close(() => resolve()));
        await new Promise<void>((resolve) => target.close(() => resolve()));
      }
    });

    it('enforces timeout across response headers and body read', async () => {
      const sockets = new Set<http.ServerResponse>();
      const stalledBody = http.createServer((_req, res) => {
        sockets.add(res);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.write('{"success":');
      });
      await new Promise<void>((resolve) => stalledBody.listen(0, '127.0.0.1', resolve));
      const port = (stalledBody.address() as AddressInfo).port;

      try {
        let headersReceived = false;
        responder = async (_req, init) => {
          const res = await realFetch(`http://127.0.0.1:${port}/siteverify`, init);
          headersReceived = true;
          return res;
        };

        const verdict = await verifyTurnstileToken('good-token', { secretKey: SECRET, timeoutMs: 80 });
        expect(headersReceived).toBe(true);
        expect(verdict).toEqual({ outcome: 'refused', reason: 'unreachable' });
      } finally {
        for (const res of sockets) res.destroy();
        await new Promise<void>((resolve) => stalledBody.close(() => resolve()));
      }
    });

    it('honors a caller AbortSignal combined via AbortSignal.any', async () => {
      const pendingResponses: http.ServerResponse[] = [];
      const slowServer = http.createServer((_req, res) => {
        pendingResponses.push(res);
      });
      await new Promise<void>((resolve) => slowServer.listen(0, '127.0.0.1', resolve));
      const port = (slowServer.address() as AddressInfo).port;

      try {
        responder = (_req, init) => realFetch(`http://127.0.0.1:${port}/siteverify`, init);
        const controller = new AbortController();
        setTimeout(() => controller.abort(new Error('caller cancelled')), 40);
        const startedAt = Date.now();

        const verdict = await verifyTurnstileToken('good-token', {
          secretKey: SECRET,
          signal: controller.signal,
          timeoutMs: 5000
        });

        expect(verdict).toEqual({ outcome: 'refused', reason: 'unreachable' });
        // The same verdict arrives at the 5 s timeout, so only the time it took proves the caller's signal ended the wait.
        expect(Date.now() - startedAt).toBeLessThan(2500);
      } finally {
        for (const res of pendingResponses) res.destroy();
        await new Promise<void>((resolve) => slowServer.close(() => resolve()));
      }
    });

    it('refuses immediately when the caller AbortSignal is already aborted', async () => {
      const controller = new AbortController();
      controller.abort();

      expect(
        await verifyTurnstileToken('good-token', { secretKey: SECRET, signal: controller.signal })
      ).toEqual({ outcome: 'refused', reason: 'unreachable' });
      expect(captured).toEqual([]);
    });

    it.each([
      ['non-JSON body', async () => new Response('<html>bad</html>', { status: 200 })],
      ['JSON primitive', async () => new Response('true', { status: 200 })],
      ['missing boolean success', async () => new Response('{"hostname":"app.example.com"}', { status: 200 })],
      ['string success of "true"', async () => jsonResponse({ success: 'true' })],
      ['numeric success of 1', async () => jsonResponse({ success: 1 })],
      ['string success of "false"', async () => jsonResponse({ success: 'false' })],
      [
        'throwing getter on parsed body',
        async () =>
          ({
            ok: true,
            json: async () =>
              Object.defineProperty({}, 'success', {
                get() {
                  throw new Error('boom');
                }
              })
          }) as Response
      ]
    ])('refuses %s as malformed', async (_label, makeResponse) => {
      responder = makeResponse;

      expect(await verifyTurnstileToken('good-token', { secretKey: SECRET })).toEqual({
        outcome: 'refused',
        reason: 'malformed'
      });
    });
  });

  describe('error-codes allowlist', () => {
    it.each([...TURNSTILE_ERROR_CODES])('preserves documented error code %s in detail', async (code) => {
      responder = async () => jsonResponse({ success: false, 'error-codes': [code] });

      expect(await verifyTurnstileToken('bad-token', { secretKey: SECRET })).toEqual({
        outcome: 'refused',
        reason: 'rejected',
        detail: code
      });
    });

    it.each([
      ['an undocumented code', ['unexpected-vendor-code'], 'unknown'],
      ['several undocumented codes', ['foo', 'bar\ninjected'], 'unknown, unknown'],
      ['a mix of documented and undocumented codes', ['invalid-input-response', 'secret-echo', 'timeout-or-duplicate'], 'invalid-input-response, unknown, timeout-or-duplicate'],
      ['non-string entries', [42, null], 'unknown, unknown'],
      ['empty array', [], 'unknown'],
      ['missing error-codes', undefined, 'unknown']
    ])('sanitizes %s', async (_label, errorCodes, expectedDetail) => {
      responder = async () =>
        jsonResponse(errorCodes === undefined ? { success: false } : { success: false, 'error-codes': errorCodes });

      expect(await verifyTurnstileToken('bad-token', { secretKey: SECRET })).toEqual({
        outcome: 'refused',
        reason: 'rejected',
        detail: expectedDetail
      });
    });
  });

  describe('Rule H hostname check', () => {
    it('accepts exact case-insensitive match against expectedHostname', async () => {
      responder = async () => jsonResponse({ success: true, hostname: 'Auth.Tenant.Example' });

      expect(
        await verifyTurnstileToken('good-token', {
          secretKey: SECRET,
          expectedHostname: 'auth.tenant.example'
        })
      ).toEqual({ outcome: 'accepted' });
    });

    it.each([
      ['different host', 'evil.example'],
      ['subdomain of expectedHostname', 'sub.auth.tenant.example'],
      ['trailing dot', 'auth.tenant.example.'],
      ['empty hostname', '']
    ])('refuses %s against expectedHostname alone', async (_label, hostname) => {
      responder = async () => jsonResponse({ success: true, hostname });

      expect(
        await verifyTurnstileToken('good-token', {
          secretKey: SECRET,
          expectedHostname: 'auth.tenant.example'
        })
      ).toEqual({
        outcome: 'refused',
        reason: 'hostname',
        ...(hostname && { detail: hostname })
      });
    });

    it.each([
      ['auth.launchql.dev', ['launchql.dev']],
      ['launchql.dev', ['launchql.dev']],
      ['x.auth.launchql.dev', ['auth.launchql.dev']],
      ['app.constructive.sh', ['launchql.dev', 'constructive.sh']],
      ['AUTH.LaunchQL.dev', ['launchql.dev']],
      ['localhost', ['localhost']]
    ])('accepts %s against expectedHostnames %j', async (hostname, expectedHostnames) => {
      responder = async () => jsonResponse({ success: true, hostname });

      expect(
        await verifyTurnstileToken('good-token', { secretKey: SECRET, expectedHostnames })
      ).toEqual({ outcome: 'accepted' });
    });

    it.each([
      ['example.com', ['launchql.dev']],
      ['evillaunchql.dev', ['launchql.dev']],
      ['launchql.dev.attacker.example', ['launchql.dev']],
      ['launchql.dev', ['auth.launchql.dev']],
      ['auth.launchql.dev.', ['launchql.dev']]
    ])('refuses %s against expectedHostnames %j', async (hostname, expectedHostnames) => {
      responder = async () => jsonResponse({ success: true, hostname });

      expect(
        await verifyTurnstileToken('good-token', { secretKey: SECRET, expectedHostnames })
      ).toEqual({ outcome: 'refused', reason: 'hostname', detail: hostname });
    });

    it('accepts when either expectedHostname OR expectedHostnames matches', async () => {
      responder = async () => jsonResponse({ success: true, hostname: 'custom.customer.io' });
      expect(
        await verifyTurnstileToken('good-token', {
          secretKey: SECRET,
          expectedHostname: 'custom.customer.io',
          expectedHostnames: ['launchql.dev']
        })
      ).toEqual({ outcome: 'accepted' });

      responder = async () => jsonResponse({ success: true, hostname: 'auth.launchql.dev' });
      expect(
        await verifyTurnstileToken('good-token', {
          secretKey: SECRET,
          expectedHostname: 'custom.customer.io',
          expectedHostnames: ['launchql.dev']
        })
      ).toEqual({ outcome: 'accepted' });

      responder = async () => jsonResponse({ success: true, hostname: 'attacker.example' });
      expect(
        await verifyTurnstileToken('good-token', {
          secretKey: SECRET,
          expectedHostname: 'custom.customer.io',
          expectedHostnames: ['launchql.dev']
        })
      ).toEqual({ outcome: 'refused', reason: 'hostname', detail: 'attacker.example' });
    });

    it('accepts any host when neither expectedHostname nor expectedHostnames is set', async () => {
      responder = async () => jsonResponse({ success: true, hostname: 'any.example' });

      expect(await verifyTurnstileToken('good-token', { secretKey: SECRET, expectedHostnames: [] })).toEqual({
        outcome: 'accepted'
      });
    });

    describe('a testing key', () => {
      const TESTING_KEY = { metadata: { result_with_testing_key: true } };

      it('skips the hostname rule for an answer that reports one, and says so in the verdict', async () => {
        responder = async () => jsonResponse({ success: true, hostname: 'example.com', ...TESTING_KEY });

        expect(
          await verifyTurnstileToken('good-token', {
            secretKey: SECRET,
            expectedHostname: 'auth.tenant.example',
            expectedHostnames: ['launchql.dev']
          })
        ).toEqual({ outcome: 'accepted', testingKey: true });
      });

      it('still refuses an unsuccessful answer that reports one, and says so in the verdict', async () => {
        responder = async () => jsonResponse({ success: false, 'error-codes': ['timeout-or-duplicate'], ...TESTING_KEY });

        expect(await verifyTurnstileToken('good-token', { secretKey: SECRET, expectedHostname: 'auth.tenant.example' })).toEqual({
          outcome: 'refused',
          reason: 'rejected',
          detail: 'timeout-or-duplicate',
          testingKey: true
        });
      });

      it('applies the hostname rule as usual to a token that reports none', async () => {
        responder = async () => jsonResponse({ success: true, hostname: 'example.com', metadata: { result_with_testing_key: false } });

        expect(await verifyTurnstileToken('good-token', { secretKey: SECRET, expectedHostname: 'auth.tenant.example' })).toEqual({
          outcome: 'refused',
          reason: 'hostname',
          detail: 'example.com'
        });
      });

      it.each([
        ['the string "true"', 'true'],
        ['the number 1', 1],
        ['the string "1"', '1'],
        ['an object', {}],
        ['null', null]
      ])('applies the hostname rule as usual when result_with_testing_key is %s', async (_label, value) => {
        responder = async () => jsonResponse({ success: true, hostname: 'example.com', metadata: { result_with_testing_key: value } });

        expect(await verifyTurnstileToken('good-token', { secretKey: SECRET, expectedHostname: 'auth.tenant.example' })).toEqual({
          outcome: 'refused',
          reason: 'hostname',
          detail: 'example.com'
        });
      });
    });

    it.each([
      ['single empty entry', ['']],
      ['whitespace entry', ['   ']],
      ['trailing empty entry', ['launchql.dev', '']],
      ['non-string entry', ['launchql.dev', 42]],
      ['leading dot', ['.launchql.dev']],
      ['trailing dot', ['launchql.dev.']],
      ['bare wildcard', ['*.']],
      ['wildcard prefix', ['*.launchql.dev']],
      ['port', ['launchql.dev:443']],
      ['scheme', ['https://launchql.dev']],
      ['path', ['launchql.dev/login']],
      ['semicolon join', ['launchql.dev;constructive.sh']],
      ['consecutive dots', ['launchql..dev']],
      ['label starting with a hyphen', ['-launchql.dev']],
      ['label ending with a hyphen', ['launchql-.dev']],
      ['embedded space', ['launchql.dev constructive.sh']],
      ['non-array string', 'launchql.dev'],
      ['number', 5],
      ['object', { hostname: 'launchql.dev' }]
    ])('refuses with hostname-list before any request when expectedHostnames has %s', async (_label, badList) => {
      expect(
        await verifyTurnstileToken('good-token', {
          secretKey: SECRET,
          expectedHostname: 'app.example.com',
          expectedHostnames: badList as unknown as string[]
        })
      ).toEqual({ outcome: 'refused', reason: 'hostname-list' });
      expect(captured).toEqual([]);
    });

    it('refuses a successful answer that reports no hostname while a list is set, without echoing a hostname', async () => {
      responder = async () => jsonResponse({ success: true });

      expect(
        await verifyTurnstileToken('good-token', { secretKey: SECRET, expectedHostnames: ['launchql.dev'] })
      ).toEqual({ outcome: 'refused', reason: 'hostname' });
    });
  });
});

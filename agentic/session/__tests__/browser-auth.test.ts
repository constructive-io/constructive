import { withRequestSignal } from '@agentic-kit/db-tools';
import { ConfigStore } from 'appstash';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as net from 'net';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

import { loadSession, openStore } from '../src/account-store';
import { loadAppSession } from '../src/app-session';
import { SignInError, signInFailure } from '../src/auth-error';
import { BackendConfig, backendFromEndpoints, Endpoint, hostedPagesOrigin } from '../src/backend-store';
import {
  appBrowserSignIn,
  browserLaunchSpec,
  browserSignIn,
  createPkcePair,
  fetchSignInOptions,
  providerStartUrl,
  windowsCmdFallbackSpec
} from '../src/browser-auth';
import { OperationStoppedError } from '../src/operation';

type Reply = { data?: unknown; errors?: unknown[]; _status?: number; _rawBody?: string };

interface Call {
  op: string;
  query: string;
  bearer?: string;
  variables: any;
}

class FakeBrowserAuth {
  calls: Call[] = [];
  replies: Record<string, (call: Call, n: number) => Reply> = {};
  private server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { query = '', variables } = JSON.parse(body || '{}');
      const op =
        [
          'signInOptions',
          'mintTenantOwnerHandoff',
          'requestDeviceApproval',
          'exchangeNativeHandoff',
          'refreshAccessToken',
          'createApiKey',
          'revokeApiKey',
          'signOut',
          'emails'
        ].find((name) => query.includes(name)) ?? 'unknown';
      const bearer = req.headers.authorization?.replace(/^Bearer /, '');
      const call: Call = { op, query, bearer, variables };
      this.calls.push(call);
      const count = this.calls.filter((c) => c.op === op).length;
      const reply = this.replies[op]?.(call, count) ?? { data: {} };
      res.statusCode = reply._status ?? 200;
      res.setHeader('content-type', 'application/json');
      if (reply._rawBody !== undefined) {
        res.end(reply._rawBody);
        return;
      }
      const { _status, _rawBody, ...payload } = reply;
      void _status;
      void _rawBody;
      res.end(JSON.stringify(payload));
    });
  });

  endpoint = '';

  async start(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.endpoint = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/graphql`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  backend(): BackendConfig {
    const ep = this.endpoint;
    return backendFromEndpoints({ api: ep, auth: ep, modules: ep, agent: ep, compute: ep });
  }
}

async function getUrl(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      })
      .on('error', reject);
  });
}

describe('browser-auth', () => {
  let home: string;
  let store: ConfigStore;
  let fake: FakeBrowserAuth;

  beforeEach(async () => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-browser-auth-'));
    store = openStore(home);
    fake = new FakeBrowserAuth();
    await fake.start();
    fake.replies = {
      signInOptions: () => ({
        data: {
          signInOptions: {
            allowPasswordSignIn: true,
            allowIdentitySignIn: true,
            identityProviders: [{ slug: 'google', kind: 'oidc', display_name: 'Google' }],
            nativeSignUpHandoff: true
          }
        }
      }),
      exchangeNativeHandoff: (_call, n) => ({
        data: {
          exchangeNativeHandoff: {
            result: {
              userId: 'u-sso-1',
              accessToken: `handoff-token-${n}`,
              accessTokenExpiresAt: '2030-01-01T00:00:00Z'
            }
          }
        }
      }),
      emails: () => ({
        data: {
          emails: {
            nodes: [{ email: 'sso@example.com', isPrimary: true }]
          }
        }
      }),
      createApiKey: (_call, n) => ({
        data: {
          createApiKey: {
            result: {
              apiKey: `key-${n}`,
              keyId: `kid-${n}`,
              expiresAt: '2031-01-01T00:00:00Z'
            }
          }
        }
      }),
      revokeApiKey: () => ({ data: { revokeApiKey: { result: true } } }),
      signOut: () => ({ data: { signOut: { clientMutationId: null } } })
    };
  });

  afterEach(async () => {
    await fake.stop();
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('creates valid 43-char RFC 7636 S256 PKCE pairs', () => {
    const { verifier, challenge } = createPkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
  });

  it('derives hostedPagesOrigin for standard plane grids and returns null otherwise', () => {
    expect(hostedPagesOrigin(backendFromEndpoints({ api: 'https://api.example.com/graphql' }))).toBe(
      'https://app.example.com'
    );
    expect(hostedPagesOrigin(backendFromEndpoints({ api: 'http://api.localhost/graphql' }))).toBe(
      'http://app.localhost'
    );
    expect(hostedPagesOrigin(fake.backend())).toBeNull();
  });

  it('builds /auth/start URL with provider, native_redirect_uri, and code_challenge', () => {
    const built = new URL(
      providerStartUrl('https://app.example.com', {
        provider: 'google',
        redirectUri: 'http://127.0.0.1:42424/auth/callback',
        challenge: 'A'.repeat(43)
      })
    );
    expect(built.origin).toBe('https://app.example.com');
    expect(built.pathname).toBe('/auth/start');
    expect(built.searchParams.get('provider')).toBe('google');
    expect(built.searchParams.get('native_redirect_uri')).toBe('http://127.0.0.1:42424/auth/callback');
    expect(built.searchParams.get('code_challenge')).toBe('A'.repeat(43));
  });

  it('completes loopback handoff, verifies PKCE challenge, mints 30-day API key, and revokes previous key on re-login', async () => {
    let seenUrl = '';
    const openBrowser = async (startUrl: string) => {
      seenUrl = startUrl;
      const parsed = new URL(startUrl);
      const redirectUri = parsed.searchParams.get('native_redirect_uri')!;
      const cb = new URL(redirectUri);
      cb.searchParams.set('code', 'one-time-code-1');
      const res = await getUrl(cb.toString());
      expect(res.status).toBe(200);
      expect(res.body).toContain('Return to your terminal');
      return true;
    };

    const first = await browserSignIn({
      store,
      backend: fake.backend(),
      context: 'sso.test',
      siteOrigin: 'https://app.example.com',
      openBrowser
    });

    const parsedStart = new URL(seenUrl);
    expect(parsedStart.searchParams.get('provider')).toBe('google');
    const sentChallenge = parsedStart.searchParams.get('code_challenge')!;
    const exchangeCall = fake.calls.find((c) => c.op === 'exchangeNativeHandoff')!;
    expect(exchangeCall.variables.input.code).toBe('one-time-code-1');
    expect(createHash('sha256').update(exchangeCall.variables.input.codeVerifier).digest('base64url')).toBe(
      sentChallenge
    );

    expect(first.context).toBe('sso.test');
    expect(first.session).toMatchObject({
      userId: 'u-sso-1',
      email: 'sso@example.com',
      apiKey: 'key-1',
      keyId: 'kid-1'
    });
    expect(loadSession(store, 'sso.test')).toMatchObject({
      userId: 'u-sso-1',
      email: 'sso@example.com',
      apiKey: 'key-1'
    });
    expect(fake.calls.map((c) => c.op)).toEqual([
      'signInOptions',
      'exchangeNativeHandoff',
      'emails',
      'createApiKey',
      'signOut'
    ]);

    const second = await browserSignIn({
      store,
      backend: fake.backend(),
      context: 'sso.test',
      siteOrigin: 'https://app.example.com',
      openBrowser
    });
    expect(second.previousKey).toEqual({ kind: 'revoked', keyId: 'kid-1' });
    expect(loadSession(store, 'sso.test')?.keyId).toBe('kid-2');
  });

  it('stores nothing when the browser callback returns an error and does not trust query error as serverCode', async () => {
    await expect(
      browserSignIn({
        store,
        backend: fake.backend(),
        context: 'sso.test',
        siteOrigin: 'https://app.example.com',
        openBrowser: async (startUrl) => {
          const redirectUri = new URL(startUrl).searchParams.get('native_redirect_uri')!;
          await getUrl(`${redirectUri}?error=ACCOUNT_DISABLED`);
          return true;
        }
      })
    ).rejects.toMatchObject({
      name: 'SignInError',
      kind: 'refused',
      code: undefined,
      flow: 'browser',
      message: expect.stringContaining('ACCOUNT_DISABLED')
    });
    expect(loadSession(store, 'sso.test')).toBeNull();
  });

  it('prevents loopback ?error= from forging PRIMARY_AUTH_METHOD_MISMATCH or EMAIL_NOT_VERIFIED and strips ANSI escapes', async () => {
    for (const forged of ['PRIMARY_AUTH_METHOD_MISMATCH', 'EMAIL_NOT_VERIFIED']) {
      await expect(
        browserSignIn({
          store,
          backend: fake.backend(),
          context: 'sso.test',
          siteOrigin: 'https://app.example.com',
          openBrowser: async (startUrl) => {
            const redirectUri = new URL(startUrl).searchParams.get('native_redirect_uri')!;
            await getUrl(`${redirectUri}?error=${encodeURIComponent(forged)}`);
            return true;
          }
        })
      ).rejects.toMatchObject({ name: 'SignInError', kind: 'refused', code: undefined, flow: 'browser' });
    }

    let caught: unknown;
    try {
      await browserSignIn({
        store,
        backend: fake.backend(),
        context: 'sso.test',
        siteOrigin: 'https://app.example.com',
        openBrowser: async (startUrl) => {
          const redirectUri = new URL(startUrl).searchParams.get('native_redirect_uri')!;
          await getUrl(`${redirectUri}?error=${encodeURIComponent('\x1b[31mFAKE_RED\x1b]0;PWN\x07\x1b[0m')}`);
          return true;
        }
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(SignInError);
    expect((caught as SignInError).code).toBeUndefined();
    expect((caught as SignInError).message).toContain('FAKE_RED');
    expect((caught as SignInError).message).not.toContain('\x1b');
    expect((caught as SignInError).message).not.toContain('\x07');
  });

  it('stops cleanly and closes the loopback listener on AbortSignal', async () => {
    const controller = new AbortController();
    await expect(
      browserSignIn({
        store,
        backend: fake.backend(),
        context: 'sso.test',
        siteOrigin: 'https://app.example.com',
        signal: controller.signal,
        openBrowser: async () => {
          setTimeout(() => controller.abort(), 20);
          return true;
        }
      })
    ).rejects.toBeInstanceOf(OperationStoppedError);
  });

  it('fails with invalid-input when an unknown provider slug is requested', async () => {
    await expect(
      browserSignIn({
        store,
        backend: fake.backend(),
        context: 'sso.test',
        provider: 'github',
        siteOrigin: 'https://app.example.com',
        openBrowser: async () => true
      })
    ).rejects.toMatchObject({ name: 'SignInError', kind: 'invalid-input' });
  });

  it('maps PRIMARY_AUTH_METHOD_MISMATCH to kind refused instead of invalid-input', () => {
    const err = signInFailure(
      { errors: [{ message: 'mismatch', extensions: { code: 'PRIMARY_AUTH_METHOD_MISMATCH' } }] },
      fake.endpoint,
      200
    );
    expect(err).toBeInstanceOf(SignInError);
    expect(err.kind).toBe('refused');
    expect(err.code).toBe('PRIMARY_AUTH_METHOD_MISMATCH');
  });

  it('completes appBrowserSignIn via platform SSO -> mintTenantOwnerHandoff -> tenant exchangeNativeHandoff(refresh_token) -> refreshAccessToken', async () => {
    const tenant = new FakeBrowserAuth();
    await tenant.start();
    const dbId = 'd0000000-0000-4000-8000-000000000099';
    try {
      fake.replies.mintTenantOwnerHandoff = () => ({
        data: {
          mintTenantOwnerHandoff: {
            code: 'tenant-code-1',
            userId: 'u-sso-1',
            mfaRequired: false,
            mfaSetupRequired: false,
            deviceApprovalRequired: false
          }
        }
      });
      tenant.replies.exchangeNativeHandoff = () => ({
        data: {
          exchangeNativeHandoff: {
            result: {
              userId: 'u-sso-1',
              accessToken: 'tenant-refresh-1'
            }
          }
        }
      });
      tenant.replies.refreshAccessToken = () => ({
        data: {
          refreshAccessToken: {
            result: {
              accessToken: 'tenant-access-1',
              accessExpiresAt: '2030-06-01T00:00:00Z',
              principalUserId: null
            }
          }
        }
      });

      const appSession = await appBrowserSignIn({
        store,
        context: 'sso.test',
        backend: fake.backend(),
        database: { id: dbId, name: 'myapp' },
        siteOrigin: 'https://app.example.com',
        tenantAuthEndpoint: tenant.endpoint as Endpoint,
        openBrowser: async (startUrl) => {
          const redirectUri = new URL(startUrl).searchParams.get('native_redirect_uri')!;
          await getUrl(`${redirectUri}?code=platform-code-1`);
          return true;
        }
      });

      expect(appSession).toEqual({
        databaseId: dbId,
        databaseName: 'myapp',
        userId: 'u-sso-1',
        email: 'sso@example.com',
        accessToken: 'tenant-access-1',
        accessTokenExpiresAt: '2030-06-01T00:00:00Z'
      });
      expect(loadAppSession(store, 'sso.test', dbId)).toEqual(appSession);

      // Verify platform handoff PKCE challenge matches tenant exchange verifier
      const mintCall = fake.calls.find((c) => c.op === 'mintTenantOwnerHandoff')!;
      expect(mintCall.bearer).toBe('handoff-token-1');
      expect(mintCall.variables.input.databaseId).toBe(dbId);
      const tenantExchange = tenant.calls.find((c) => c.op === 'exchangeNativeHandoff')!;
      expect(tenantExchange.variables.input.code).toBe('tenant-code-1');
      expect(tenantExchange.variables.input.credentialKind).toBe('refresh_token');
      expect(
        createHash('sha256').update(tenantExchange.variables.input.codeVerifier).digest('base64url')
      ).toBe(mintCall.variables.input.codeChallenge);
      // Temporary platform session was signed out in finally
      expect(fake.calls.map((c) => c.op)).toEqual([
        'signInOptions',
        'exchangeNativeHandoff',
        'emails',
        'mintTenantOwnerHandoff',
        'signOut'
      ]);
      expect(tenant.calls.map((c) => c.op)).toEqual(['exchangeNativeHandoff', 'refreshAccessToken']);
    } finally {
      await tenant.stop();
    }
  });

  it('builds a safe Windows browser launch spec that does not split query ampersands via cmd.exe', () => {
    const url = 'https://app.example.com/auth/start?provider=google&native_redirect_uri=http%3A%2F%2F127.0.0.1%3A9999%2Fauth%2Fcallback&code_challenge=abc';
    const win = browserLaunchSpec(url, 'win32', { PATH: 'C:\\Windows' });
    expect(win.bin).toBe('powershell.exe');
    expect(win.args).toContain('Start-Process -FilePath $env:CONSTRUCTIVE_AUTH_URL');
    expect(win.env?.CONSTRUCTIVE_AUTH_URL).toBe(url);
    expect(browserLaunchSpec(url, 'darwin')).toEqual({ bin: 'open', args: [url] });
    expect(browserLaunchSpec(url, 'linux')).toEqual({ bin: 'xdg-open', args: [url] });
  });

  it('ends the temporary platform session via afterStop and throws OperationStoppedError when signal aborts during appBrowserSignIn', async () => {
    const tenant = new FakeBrowserAuth();
    await tenant.start();
    const controller = new AbortController();
    const dbId = 'd0000000-0000-4000-8000-000000000098';
    try {
      fake.replies.mintTenantOwnerHandoff = () => {
        controller.abort();
        return { errors: [{ message: 'aborted during tenant handoff' }] };
      };
      await expect(
        withRequestSignal(controller.signal, () =>
          appBrowserSignIn({
            store,
            context: 'sso.test',
            backend: fake.backend(),
            database: { id: dbId, name: 'myapp' },
            siteOrigin: 'https://app.example.com',
            tenantAuthEndpoint: tenant.endpoint as Endpoint,
            signal: controller.signal,
            openBrowser: async (startUrl) => {
              const redirectUri = new URL(startUrl).searchParams.get('native_redirect_uri')!;
              await getUrl(`${redirectUri}?code=handoff-code-2`);
              return true;
            }
          })
        )
      ).rejects.toBeInstanceOf(OperationStoppedError);
      expect(fake.calls.map((c) => c.op)).toContain('signOut');
    } finally {
      await tenant.stop();
    }
  });

  it('throws OperationStoppedError when signal aborts an in-flight mintTenantOwnerHandoff request directly', async () => {
    const tenant = new FakeBrowserAuth();
    await tenant.start();
    const slow = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const { query = '' } = JSON.parse(body || '{}');
        if (query.includes('mintTenantOwnerHandoff')) {
          setTimeout(() => {
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ data: { mintTenantOwnerHandoff: null } }));
          }, 5000).unref();
          return;
        }
        res.setHeader('content-type', 'application/json');
        if (query.includes('signInOptions')) {
          res.end(JSON.stringify({
            data: {
              signInOptions: {
                allowPasswordSignIn: true,
                allowIdentitySignIn: true,
                identityProviders: [{ slug: 'google', kind: 'oidc', display_name: 'Google' }],
                nativeSignUpHandoff: true
              }
            }
          }));
          return;
        }
        if (query.includes('exchangeNativeHandoff')) {
          res.end(JSON.stringify({
            data: { exchangeNativeHandoff: { result: { userId: 'u-sso-1', accessToken: 'temp-1' } } }
          }));
          return;
        }
        if (query.includes('emails')) {
          res.end(JSON.stringify({ data: { emails: { nodes: [{ email: 'sso@example.com', isPrimary: true }] } } }));
          return;
        }
        res.end(JSON.stringify({ data: { signOut: { clientMutationId: null } } }));
      });
    });
    await new Promise<void>((resolve) => slow.listen(0, '127.0.0.1', resolve));
    const slowEp = `http://127.0.0.1:${(slow.address() as AddressInfo).port}/graphql`;
    const slowBackend = backendFromEndpoints({ api: slowEp, auth: slowEp, modules: slowEp, agent: slowEp, compute: slowEp });
    const controller = new AbortController();
    const dbId = 'd0000000-0000-4000-8000-000000000095';
    try {
      await expect(
        appBrowserSignIn({
          store,
          context: 'sso.test',
          backend: slowBackend,
          database: { id: dbId, name: 'myapp' },
          siteOrigin: 'https://app.example.com',
          tenantAuthEndpoint: tenant.endpoint as Endpoint,
          signal: controller.signal,
          openBrowser: async (startUrl) => {
            const redirectUri = new URL(startUrl).searchParams.get('native_redirect_uri')!;
            await getUrl(`${redirectUri}?code=slow-code-1`);
            setTimeout(() => controller.abort(), 50);
            return true;
          }
        })
      ).rejects.toBeInstanceOf(OperationStoppedError);
    } finally {
      slow.closeAllConnections();
      await new Promise((resolve) => slow.close(resolve));
      await tenant.stop();
    }
  });

  it('does not send a tenant refresh_token as HTTP Bearer to signOut when refreshAccessToken fails', async () => {
    const tenant = new FakeBrowserAuth();
    await tenant.start();
    const dbId = 'd0000000-0000-4000-8000-000000000097';
    try {
      fake.replies.mintTenantOwnerHandoff = () => ({
        data: {
          mintTenantOwnerHandoff: {
            code: 'tenant-code-2',
            userId: 'u-sso-1',
            mfaRequired: false,
            mfaSetupRequired: false,
            deviceApprovalRequired: false
          }
        }
      });
      tenant.replies.exchangeNativeHandoff = () => ({
        data: {
          exchangeNativeHandoff: {
            result: {
              userId: 'u-sso-1',
              accessToken: 'tenant-refresh-only'
            }
          }
        }
      });
      tenant.replies.refreshAccessToken = () => ({
        errors: [{ message: 'refresh failed' }]
      });
      await expect(
        appBrowserSignIn({
          store,
          context: 'sso.test',
          backend: fake.backend(),
          database: { id: dbId, name: 'myapp' },
          siteOrigin: 'https://app.example.com',
          tenantAuthEndpoint: tenant.endpoint as Endpoint,
          openBrowser: async (startUrl) => {
            const redirectUri = new URL(startUrl).searchParams.get('native_redirect_uri')!;
            await getUrl(`${redirectUri}?code=handoff-code-3`);
            return true;
          }
        })
      ).rejects.toThrow();
      expect(tenant.calls.map((c) => c.op)).toEqual(['exchangeNativeHandoff', 'refreshAccessToken']);
      expect(fake.calls.map((c) => c.op)).toContain('signOut');
    } finally {
      await tenant.stop();
    }
  });

  it('throws OperationStoppedError when signal aborts an in-flight mintTenantOwnerHandoff request directly', async () => {
    const tenant = new FakeBrowserAuth();
    await tenant.start();
    const slow = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const { query = '' } = JSON.parse(body || '{}');
        if (query.includes('mintTenantOwnerHandoff')) {
          setTimeout(() => {
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ data: { mintTenantOwnerHandoff: null } }));
          }, 5000).unref();
          return;
        }
        res.setHeader('content-type', 'application/json');
        if (query.includes('signInOptions')) {
          res.end(JSON.stringify({
            data: {
              signInOptions: {
                allowPasswordSignIn: true,
                allowIdentitySignIn: true,
                identityProviders: [{ slug: 'google', kind: 'oidc', display_name: 'Google' }],
                nativeSignUpHandoff: true
              }
            }
          }));
          return;
        }
        if (query.includes('exchangeNativeHandoff')) {
          res.end(JSON.stringify({
            data: { exchangeNativeHandoff: { result: { userId: 'u-sso-1', accessToken: 'temp-1' } } }
          }));
          return;
        }
        if (query.includes('emails')) {
          res.end(JSON.stringify({ data: { emails: { nodes: [{ email: 'sso@example.com', isPrimary: true }] } } }));
          return;
        }
        res.end(JSON.stringify({ data: { signOut: { clientMutationId: null } } }));
      });
    });
    await new Promise<void>((resolve) => slow.listen(0, '127.0.0.1', resolve));
    const slowEp = `http://127.0.0.1:${(slow.address() as AddressInfo).port}/graphql`;
    const slowBackend = backendFromEndpoints({ api: slowEp, auth: slowEp, modules: slowEp, agent: slowEp, compute: slowEp });
    const controller = new AbortController();
    const dbId = 'd0000000-0000-4000-8000-000000000095';
    try {
      await expect(
        appBrowserSignIn({
          store,
          context: 'sso.test',
          backend: slowBackend,
          database: { id: dbId, name: 'myapp' },
          siteOrigin: 'https://app.example.com',
          tenantAuthEndpoint: tenant.endpoint as Endpoint,
          signal: controller.signal,
          openBrowser: async (startUrl) => {
            const redirectUri = new URL(startUrl).searchParams.get('native_redirect_uri')!;
            await getUrl(`${redirectUri}?code=slow-code-1`);
            setTimeout(() => controller.abort(), 50);
            return true;
          }
        })
      ).rejects.toBeInstanceOf(OperationStoppedError);
    } finally {
      slow.closeAllConnections();
      await new Promise((resolve) => slow.close(resolve));
      await tenant.stop();
    }
  });

  it('falls back cleanly on HTTP 400 unknown signInOptions and unknown nativeSignUpHandoff errors', async () => {
    fake.replies.signInOptions = () => ({
      _status: 400,
      errors: [{ message: 'Cannot query field "signInOptions" on type "Query".' }]
    });
    expect(await fetchSignInOptions(fake.endpoint as Endpoint)).toBeNull();

    fake.calls = [];
    fake.replies.signInOptions = (call) => {
      if (call.query.includes('nativeSignUpHandoff')) {
        return {
          _status: 400,
          errors: [{ message: 'Cannot query field "nativeSignUpHandoff" on type "SignInOptionsRecord".' }]
        };
      }
      return {
        data: {
          signInOptions: {
            allowPasswordSignIn: true,
            allowIdentitySignIn: true,
            identityProviders: [{ slug: 'google', kind: 'oidc', display_name: 'Google' }]
          }
        }
      };
    };
    const legacy = await fetchSignInOptions(fake.endpoint as Endpoint);
    expect(legacy).toEqual({
      password: true,
      identity: true,
      providers: [{ slug: 'google', kind: 'oidc', displayName: 'Google' }],
      nativeSignUpHandoff: false
    });
    expect(fake.calls.filter((c) => c.op === 'signInOptions')).toHaveLength(2);
  });

  it('treats signInOptions: null as empty providers rather than legacy fallback, trims provider slugs, and rejects empty requested provider', async () => {
    fake.replies.signInOptions = () => ({ data: { signInOptions: null } });
    const opts = await fetchSignInOptions(fake.endpoint as Endpoint);
    expect(opts).toEqual({ password: false, identity: false, providers: [], nativeSignUpHandoff: false });
    await expect(
      browserSignIn({
        store,
        backend: fake.backend(),
        context: 'sso.test',
        provider: 'nonexistent-idp',
        siteOrigin: 'https://app.example.com',
        openBrowser: async () => true
      })
    ).rejects.toMatchObject({ name: 'SignInError', kind: 'refused', flow: 'browser' });

    fake.replies.signInOptions = () => ({
      data: {
        signInOptions: {
          allowPasswordSignIn: true,
          allowIdentitySignIn: true,
          identityProviders: [
            { slug: '   ', kind: 'oidc', display_name: 'Blank' },
            { slug: ' google ', kind: ' oidc ', display_name: ' \x1b[31mGoogle\x1b]0;PWN\x07\x1b[0m ' }
          ],
          nativeSignUpHandoff: true
        }
      }
    });
    expect(await fetchSignInOptions(fake.endpoint as Endpoint)).toEqual({
      password: true,
      identity: true,
      providers: [{ slug: 'google', kind: 'oidc', displayName: 'Google' }],
      nativeSignUpHandoff: true
    });

    for (const blank of ['', '   ']) {
      await expect(
        browserSignIn({
          store,
          backend: fake.backend(),
          context: 'sso.test',
          provider: blank,
          siteOrigin: 'https://app.example.com',
          openBrowser: async () => true
        })
      ).rejects.toMatchObject({ name: 'SignInError', kind: 'invalid-input', flow: 'browser' });
    }
  });

  it('handles JSON null body, HTTP 401/403 without errors array, and mfaSetupRequired in mintTenantOwnerHandoff', async () => {
    const tenant = new FakeBrowserAuth();
    await tenant.start();
    const dbId = 'd0000000-0000-4000-8000-000000000096';
    const runAppSso = () =>
      appBrowserSignIn({
        store,
        context: 'sso.test',
        backend: fake.backend(),
        database: { id: dbId, name: 'myapp' },
        siteOrigin: 'https://app.example.com',
        tenantAuthEndpoint: tenant.endpoint as Endpoint,
        openBrowser: async (startUrl) => {
          const redirectUri = new URL(startUrl).searchParams.get('native_redirect_uri')!;
          await getUrl(`${redirectUri}?code=platform-code-x`);
          return true;
        }
      });
    try {
      fake.replies.mintTenantOwnerHandoff = () => ({ _rawBody: 'null' });
      await expect(runAppSso()).rejects.toMatchObject({
        name: 'SignInError',
        kind: 'server-error',
        flow: 'browser'
      });

      fake.replies.mintTenantOwnerHandoff = () => ({ _status: 401, _rawBody: JSON.stringify({ error: 'Unauthorized' }) });
      await expect(runAppSso()).rejects.toMatchObject({
        name: 'SignInError',
        kind: 'server-error',
        code: 'HTTP_401',
        flow: 'browser'
      });

      fake.replies.mintTenantOwnerHandoff = () => ({
        data: {
          mintTenantOwnerHandoff: {
            code: null,
            userId: 'u-sso-1',
            mfaRequired: false,
            mfaSetupRequired: true,
            deviceApprovalRequired: false
          }
        }
      });
      await expect(runAppSso()).rejects.toMatchObject({
        name: 'SignInError',
        kind: 'second-factor-unsupported',
        flow: 'browser',
        message: 'The app database requires setting up a second factor before issuing an owner session. Complete setup in the app UI and retry.'
      });
    } finally {
      await tenant.stop();
    }
  });

  it('preserves percent-encoded URLs without doubling % in Windows cmd fallback spec', () => {
    const url = providerStartUrl('https://app.example.com', {
      provider: 'google',
      redirectUri: 'http://127.0.0.1:42424/auth/callback',
      challenge: 'abc_DEF-123'
    });
    const fallback = windowsCmdFallbackSpec(url);
    expect(fallback.bin).toBe('cmd');
    expect(fallback.args.slice(0, 3)).toEqual(['/c', 'start', '']);
    expect(fallback.args[3]).toContain('^&native_redirect_uri=http%3A%2F%2F127.0.0.1%3A42424%2Fauth%2Fcallback^&code_challenge=abc_DEF-123');
    expect(fallback.args[3]).not.toContain('%%');

    const withMeta = windowsCmdFallbackSpec('https://app.example.com/a?x=1&y=2|3<4>5^6');
    expect(withMeta.args[3]).toBe('https://app.example.com/a?x=1^&y=2^|3^<4^>5^^6');
  });

  it('hardens loopback callback against non-origin targets, whitespace codes, duplicate callbacks, and abort-before-wait race', async () => {
    const rawHttpRequest = (port: number, requestTarget: string, hostHeader = `127.0.0.1:${port}`): Promise<{ status: number; headers: string; body: string }> =>
      new Promise((resolve, reject) => {
        const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
          socket.write(`GET ${requestTarget} HTTP/1.1\r\nHost: ${hostHeader}\r\nConnection: close\r\n\r\n`);
        });
        let raw = '';
        socket.on('data', (chunk) => (raw += chunk.toString()));
        socket.on('end', () => {
          const [head, body = ''] = raw.split('\r\n\r\n');
          const status = Number(head.split(' ')[1] ?? 0);
          resolve({ status, headers: head.toLowerCase(), body });
        });
        socket.on('error', reject);
      });

    let duplicateStatus = 0;
    let duplicateBody = '';
    let schemeRelStatus = 0;
    let absTargetStatus = 0;
    let rebindHostStatus = 0;
    let blankCodeStatus = 0;
    let doneHeaders = '';

    const result = await browserSignIn({
      store,
      backend: fake.backend(),
      context: 'sso.test',
      siteOrigin: 'https://app.example.com',
      openBrowser: async (startUrl) => {
        const redirectUri = new URL(startUrl).searchParams.get('native_redirect_uri')!;
        const port = Number(new URL(redirectUri).port);

        // DNS rebinding via mismatched Host header must be rejected (HTTP 400)
        rebindHostStatus = (await rawHttpRequest(port, '/auth/callback?code=pwn-rebind', `attacker.example:${port}`)).status;

        // Non-origin targets must be rejected (HTTP 400) and never accepted
        schemeRelStatus = (await rawHttpRequest(port, '//evil.com/auth/callback?code=pwn-scheme-rel')).status;
        absTargetStatus = (await rawHttpRequest(port, 'http://evil.com/auth/callback?code=pwn-abs')).status;

        // Whitespace-only code must return 404 and keep waiting
        blankCodeStatus = (await getUrl(`${redirectUri}?code=%20%20%20`)).status;

        // First valid callback succeeds with trimmed code and strict security headers
        const firstRaw = await rawHttpRequest(port, '/auth/callback?code=%20good-code-1%20');
        expect(firstRaw.status).toBe(200);
        doneHeaders = firstRaw.headers;

        // Second/late callback receives 409 plain text (not DONE_PAGE 200)
        const secondRes = await getUrl(`${redirectUri}?code=late-code-2`);
        duplicateStatus = secondRes.status;
        duplicateBody = secondRes.body;
        return true;
      }
    });

    expect(rebindHostStatus).toBe(400);
    expect(schemeRelStatus).toBe(400);
    expect(absTargetStatus).toBe(400);
    expect(blankCodeStatus).toBe(404);
    expect(doneHeaders).toContain('referrer-policy: no-referrer');
    expect(doneHeaders).toContain('x-frame-options: deny');
    expect(doneHeaders).toContain('x-content-type-options: nosniff');
    expect(doneHeaders).toContain('content-security-policy:');
    expect(duplicateStatus).toBe(409);
    expect(duplicateBody).not.toContain('Return to your terminal');
    const exchangeCall = fake.calls.find((c) => c.op === 'exchangeNativeHandoff')!;
    expect(exchangeCall.variables.input.code).toBe('good-code-1');
    expect(result.session.userId).toBe('u-sso-1');

    // Race: callback arrives during openBrowser() AND signal aborts before listener.wait()
    fake.calls = [];
    const controller = new AbortController();
    await expect(
      browserSignIn({
        store,
        backend: fake.backend(),
        context: 'sso.test',
        siteOrigin: 'https://app.example.com',
        signal: controller.signal,
        openBrowser: async (startUrl) => {
          const redirectUri = new URL(startUrl).searchParams.get('native_redirect_uri')!;
          await getUrl(`${redirectUri}?code=unconsumed-code`);
          controller.abort();
          return true;
        }
      })
    ).rejects.toBeInstanceOf(OperationStoppedError);
    expect(fake.calls.filter((c) => c.op === 'exchangeNativeHandoff')).toHaveLength(0);
  });

  it('persists deviceToken, triggers requestDeviceApproval, and forwards deviceToken on device-approval retry', async () => {
    const tenant = new FakeBrowserAuth();
    await tenant.start();
    const dbId = 'd0000000-0000-4000-8000-000000000077';
    try {
      const mintInputs: Array<Record<string, unknown>> = [];
      let deviceApproved = false;
      let approvalRequested: Record<string, unknown> | null = null;

      fake.replies.mintTenantOwnerHandoff = (call) => {
        const input = (call.variables.input ?? {}) as Record<string, unknown>;
        mintInputs.push(input);
        if (!deviceApproved || input.deviceToken !== 'dev-tok-77') {
          return {
            data: {
              mintTenantOwnerHandoff: {
                code: null,
                userId: 'u-sso-1',
                mfaRequired: false,
                mfaSetupRequired: false,
                deviceApprovalRequired: true,
                mfaChallengeToken: null as string | null,
                deviceToken: 'dev-tok-77'
              }
            }
          };
        }
        return {
          data: {
            mintTenantOwnerHandoff: {
              code: 'tenant-approved-code-77',
              userId: 'u-sso-1',
              mfaRequired: false,
              mfaSetupRequired: false,
              deviceApprovalRequired: false,
              mfaChallengeToken: null as string | null,
              deviceToken: 'dev-tok-77'
            }
          }
        };
      };

      tenant.replies.requestDeviceApproval = (call) => {
        approvalRequested = (call.variables.input ?? {}) as Record<string, unknown>;
        return { data: { requestDeviceApproval: { result: true } } };
      };
      tenant.replies.exchangeNativeHandoff = () => ({
        data: { exchangeNativeHandoff: { result: { userId: 'u-sso-1', accessToken: 'tenant-rt-77' } } }
      });
      tenant.replies.refreshAccessToken = () => ({
        data: {
          refreshAccessToken: {
            result: {
              accessToken: 'tenant-at-77',
              accessTokenExpiresAt: '2030-01-01T00:00:00Z'
            }
          }
        }
      });

      const autoApproveBrowser = async (startUrl: string) => {
        const redirectUri = new URL(startUrl).searchParams.get('native_redirect_uri')!;
        await getUrl(`${redirectUri}?code=platform-code-77`);
        return true;
      };

      // First attempt: server requires device approval; CLI saves deviceToken and triggers approval email.
      await expect(
        appBrowserSignIn({
          store,
          context: 'sso.test',
          backend: fake.backend(),
          database: { id: dbId, name: 'myapp' },
          siteOrigin: 'https://app.example.com',
          tenantAuthEndpoint: tenant.endpoint as Endpoint,
          openBrowser: autoApproveBrowser
        })
      ).rejects.toMatchObject({ kind: 'refused', message: expect.stringContaining('approval email was sent') });

      expect(mintInputs).toHaveLength(1);
      expect(mintInputs[0].deviceToken).toBeUndefined();
      expect(approvalRequested).toEqual({ userId: 'u-sso-1', deviceToken: 'dev-tok-77' });

      // Owner approves device out-of-band, then retries app login --browser: CLI forwards dev-tok-77.
      deviceApproved = true;
      const session = await appBrowserSignIn({
        store,
        context: 'sso.test',
        backend: fake.backend(),
        database: { id: dbId, name: 'myapp' },
        siteOrigin: 'https://app.example.com',
        tenantAuthEndpoint: tenant.endpoint as Endpoint,
        openBrowser: autoApproveBrowser
      });

      expect(mintInputs).toHaveLength(2);
      expect(mintInputs[1].deviceToken).toBe('dev-tok-77');
      expect(session.accessToken).toBe('tenant-at-77');
    } finally {
      await tenant.stop();
    }
  });

  describe('generated owner handoff operations', () => {
    const dbId = 'd0000000-0000-4000-8000-000000000055';
    let tenant: FakeBrowserAuth;

    beforeEach(async () => {
      tenant = new FakeBrowserAuth();
      await tenant.start();
    });

    afterEach(() => tenant.stop());

    const approvalRequired = () => ({
      data: {
        mintTenantOwnerHandoff: {
          code: null as string | null,
          userId: 'u-sso-1',
          mfaRequired: false,
          mfaSetupRequired: false,
          deviceApprovalRequired: true,
          deviceToken: 'dev-tok-55'
        }
      }
    });

    const signIn = () =>
      appBrowserSignIn({
        store,
        context: 'sso.test',
        backend: fake.backend(),
        database: { id: dbId, name: 'myapp' },
        siteOrigin: 'https://app.example.com',
        tenantAuthEndpoint: tenant.endpoint as Endpoint,
        openBrowser: async (startUrl) => {
          const redirectUri = new URL(startUrl).searchParams.get('native_redirect_uri')!;
          await getUrl(`${redirectUri}?code=platform-code-55`);
          return true;
        }
      });

    it('mints with the platform bearer and requests approval on the tenant realm without one', async () => {
      fake.replies.mintTenantOwnerHandoff = approvalRequired;
      tenant.replies.requestDeviceApproval = () => ({ data: { requestDeviceApproval: { result: true } } });

      await expect(signIn()).rejects.toMatchObject({ message: expect.stringContaining('approval email was sent') });

      const mint = fake.calls.find((c) => c.op === 'mintTenantOwnerHandoff')!;
      expect(mint.bearer).toBe('handoff-token-1');
      expect(mint.variables).toEqual({ input: { databaseId: dbId, codeChallenge: expect.any(String) } });
      expect(mint.query).not.toContain('mfaChallengeToken');
      expect(fake.calls.find((c) => c.op === 'signInOptions')!.bearer).toBeUndefined();
      expect(tenant.calls.map((c) => [c.op, c.bearer])).toEqual([['requestDeviceApproval', undefined]]);
      expect(fake.calls.map((c) => c.op)).not.toContain('requestDeviceApproval');
    });

    it.each<[string, Reply]>([
      ['answers false', { data: { requestDeviceApproval: { result: false } } }],
      ['refuses', { errors: [{ message: 'RATE_LIMITED' }] }],
      ['fails', { _status: 500, _rawBody: 'oops' }],
      ['answers no JSON', { _rawBody: '<html>' }]
    ])('does not claim an approval email was sent when the tenant %s', async (_what, reply) => {
      fake.replies.mintTenantOwnerHandoff = approvalRequired;
      tenant.replies.requestDeviceApproval = () => reply;

      await expect(signIn()).rejects.toMatchObject({
        kind: 'refused',
        message: 'The app database requires device approval by email before issuing an owner session. Approve this device and retry.'
      });
    });
  });
});

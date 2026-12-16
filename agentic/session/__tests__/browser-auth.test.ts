import { withRequestSignal } from '@agentic-kit/db-tools';
import { ConfigStore } from 'appstash';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

import { loadSession, openStore } from '../src/account-store';
import { loadAppSession } from '../src/app-session';
import { SignInError, signInFailure } from '../src/auth-error';
import { BackendConfig, backendFromEndpoints, Endpoint, hostedPagesOrigin } from '../src/backend-store';
import { appBrowserSignIn, browserLaunchSpec, browserSignIn, createPkcePair, providerStartUrl } from '../src/browser-auth';
import { OperationStoppedError } from '../src/operation';

type Reply = { data?: unknown; errors?: unknown[] };

interface Call {
  op: string;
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
          'exchangeNativeHandoff',
          'refreshAccessToken',
          'createApiKey',
          'revokeApiKey',
          'signOut',
          'emails'
        ].find((name) => query.includes(name)) ?? 'unknown';
      const bearer = req.headers.authorization?.replace(/^Bearer /, '');
      const call: Call = { op, bearer, variables };
      this.calls.push(call);
      const count = this.calls.filter((c) => c.op === op).length;
      const reply = this.replies[op]?.(call, count) ?? { data: {} };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(reply));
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

  it('stores nothing when the browser callback returns an error', async () => {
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
    ).rejects.toMatchObject({ name: 'SignInError', kind: 'refused', code: 'ACCOUNT_DISABLED' });
    expect(loadSession(store, 'sso.test')).toBeNull();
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

  it('ends the temporary platform session via afterStop even when the caller signal aborts during appBrowserSignIn', async () => {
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
      ).rejects.toThrow();
      expect(fake.calls.map((c) => c.op)).toContain('signOut');
    } finally {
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
});

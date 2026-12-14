import { ConfigStore } from 'appstash';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';

import { openStore, saveSession, storeDirs } from '../src/account-store';
import { appAuthEndpoint, appEndpoint, appSignIn, appSignOut } from '../src/app-session';
import { SignInError } from '../src/auth-error';
import { addBackend, type BackendConfig, backendFromEndpoints, EndpointError, selectBackend } from '../src/backend-store';
import { sessionToolsHost } from '../src/tools-host';

const DATABASE = { id: 'd0000000-0000-4000-8000-000000000001', name: 'shop' };
const OTHER = { databaseId: 'd0000000-0000-4000-8000-000000000002', databaseName: 'other' };

type Call = { host: string; op: 'signIn' | 'signOut'; bearer?: string };

let home: string;
let store: ConfigStore;
let server: http.Server;
let calls: Call[];
let password: string;
let backend: BackendConfig;

beforeEach(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-app-'));
  store = openStore(home);
  calls = [];
  password = 'app-pw';
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const { query = '', variables } = JSON.parse(body || '{}');
      const op = query.includes('signOut') ? 'signOut' : 'signIn';
      calls.push({ host: String(req.headers.host).split(':')[0], op, bearer: req.headers.authorization?.replace(/^Bearer /, '') });
      res.setHeader('content-type', 'application/json');
      if (op === 'signOut') return res.end(JSON.stringify({ data: { signOut: { clientMutationId: null } } }));
      const ok = variables?.input?.password === password;
      res.end(JSON.stringify({ data: { signIn: { result: ok ? { userId: 'app-user-1', accessToken: 'app-token', accessTokenExpiresAt: '2030-01-01T00:00:00Z', mfaRequired: false } : null } } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '::', resolve));
  const port = (server.address() as AddressInfo).port;
  const at = (plane: string) => `http://${plane}.localhost:${port}/graphql`;
  backend = backendFromEndpoints({ api: at('api'), auth: at('auth'), modules: at('modules'), agent: at('agent'), compute: at('compute') });
  addBackend(store, backend, 'local');
  selectBackend(store, 'local');
  saveSession(store, { userId: 'person-1', email: 'dev@example.com', accessToken: 'person-token', signedInAt: 1, issuedFor: backend }, 'local');
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(home, { recursive: true, force: true });
});

const host = () => sessionToolsHost({ signInHint: 'Sign in.', env: { CONSTRUCTIVE_STASH_DIR: home } as never });

describe('an app sign-in', () => {
  it("signs in to the database's own auth plane, keeps the sign-in only for its owner, and gives its token for that database only", async () => {
    const session = await appSignIn({ store, context: 'local', backend, database: DATABASE, email: ' buyer@example.com ', password });

    expect(calls).toEqual([{ host: 'auth-shop.localhost', op: 'signIn', bearer: undefined }]);
    expect(session).toMatchObject({ databaseId: DATABASE.id, userId: 'app-user-1', email: 'buyer@example.com' });
    const file = path.join(storeDirs(store).cache, 'apps', 'local', `${DATABASE.id}.json`);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(await host().previewToken({ databaseId: DATABASE.id, databaseName: DATABASE.name })).toEqual({
      accessToken: 'app-token',
      userId: 'app-user-1',
      email: 'buyer@example.com',
      accessTokenExpiresAt: '2030-01-01T00:00:00Z'
    });
    expect(await host().previewToken(OTHER)).toBeNull();
  });

  it("ends the app's session on its server when it signs out, and then no token is given", async () => {
    await appSignIn({ store, context: 'local', backend, database: DATABASE, email: 'buyer@example.com', password });

    expect(await appSignOut({ store, context: 'local', backend, databaseId: DATABASE.id })).toBe(true);

    expect(calls.at(-1)).toEqual({ host: 'auth-shop.localhost', op: 'signOut', bearer: 'app-token' });
    expect(await host().previewToken({ databaseId: DATABASE.id, databaseName: DATABASE.name })).toBeNull();
    expect(await appSignOut({ store, context: 'local', backend, databaseId: DATABASE.id })).toBe(false);
  });

  it('never lends the person app sign-in to an agent host (--as)', async () => {
    await appSignIn({ store, context: 'local', backend, database: DATABASE, email: 'buyer@example.com', password: 'app-pw' });
    const agentHost = sessionToolsHost({ signInHint: 'sign in', context: 'local', env: { CONSTRUCTIVE_STASH_DIR: home } as never, agent: 'helper' });
    expect(await agentHost.previewToken!({ databaseId: DATABASE.id, databaseName: DATABASE.name })).toBeNull();
  });

  it('stores nothing when the app refuses the email or the password', async () => {
    password = 'other';
    await expect(appSignIn({ store, context: 'local', backend, database: DATABASE, email: 'buyer@example.com', password: 'app-pw' })).rejects.toMatchObject({
      kind: 'invalid-credentials'
    } satisfies Partial<SignInError>);
    expect(await host().previewToken({ databaseId: DATABASE.id, databaseName: DATABASE.name })).toBeNull();
  });
});

describe('the endpoints of an app', () => {
  it('keep the query string of the auth endpoint on the auth plane of the app', () => {
    const configured = backendFromEndpoints({ api: 'https://api.example.com/graphql', auth: 'https://auth.example.com/graphql?tenant=a' });
    expect(appAuthEndpoint(configured, 'shop')).toBe('https://auth-shop.example.com/graphql?tenant=a');
    expect(appEndpoint(configured, 'shop', 'admin')).toBe('https://admin-shop.example.com/graphql');
  });

  it.each(['api', 'auth', 'admin', 'usage', 'storage'] as const)('refuse the %s plane of a backend on bare localhost, whose derived host is not this machine', (plane) => {
    const bare = 'http://localhost:3000/graphql';
    const local = backendFromEndpoints({ api: bare, auth: bare, modules: bare, agent: bare, compute: bare });
    expect(() => appEndpoint(local, 'shop', plane)).toThrow(EndpointError);
  });

  it('refuse a backend on an IP address, which has no host label to replace', () => {
    const ip = 'http://127.0.0.1:3000/graphql';
    const local = backendFromEndpoints({ api: ip, auth: ip, modules: ip, agent: ip, compute: ip });
    expect(() => appEndpoint(local, 'shop', 'api')).toThrow(EndpointError);
    expect(() => appAuthEndpoint(local, 'shop')).toThrow(EndpointError);
  });
});

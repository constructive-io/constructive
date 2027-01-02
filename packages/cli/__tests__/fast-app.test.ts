import { deployStaticApp, type LiveMetaTable, readBuildRecord, runSubcommand, writeBuildRecord } from '@agentic-kit/fast-app';
import {
  addBackend,
  backendFromEndpoints,
  openStore,
  OVERRIDE_ENV_VARS,
  selectBackend,
  SignInError,
  storeDirs
} from '@agentic-kit/session';
import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { PassThrough, Writable } from 'stream';
import { gzipSync } from 'zlib';

import { publishedApiRows, tenantMetaAnswer } from '../../../agentic/db-tools/__tests__/fake-backend';
import { createConstructiveCli } from '../src/cli';
import { fastAppMcpTools } from '../src/commands/fast-app';
import { signInFailed } from '../src/session';
import { jsonArgv } from '../test-utils/argv';
import { writeBinding } from '../test-utils/binding';
import { storeSignedIn } from '../test-utils/sessions';

jest.mock('@agentic-kit/fast-app', () => {
  const actual = jest.requireActual<typeof import('@agentic-kit/fast-app')>('@agentic-kit/fast-app');
  return {
    ...actual,
    deployStaticApp: jest.fn(actual.deployStaticApp),
    runSubcommand: jest.fn(actual.runSubcommand)
  };
});

function makeTarEntry(name: string, content: Buffer): Buffer {
  const header = Buffer.alloc(512, 0);
  header.write(name, 0, Math.min(name.length, 100), 'utf8');
  header.write('0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(`${content.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header.write('00000000000\0', 136, 12, 'ascii');
  header.write('        ', 148, 8, 'ascii');
  header[156] = '0'.charCodeAt(0);
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  let sum = 0;
  for (let i = 0; i < 512; i += 1) sum += header[i];
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  const pad = (512 - (content.length % 512)) % 512;
  return Buffer.concat([header, content, Buffer.alloc(pad, 0)]);
}

describe('headless fast-app CLI commands', () => {
  let stash: string;
  let project: string;
  let baseEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    stash = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-fastapp-stash-'));
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-fastapp-proj-'));
    baseEnv = { ...process.env, CONSTRUCTIVE_STASH_DIR: stash };
    for (const name of OVERRIDE_ENV_VARS) delete baseEnv[name];
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(stash, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  });

  async function run(argv: string[], extraEnv: NodeJS.ProcessEnv = {}, stdinText = '') {
    let out = '';
    let err = '';
    const stdout = new Writable({ write(chunk, _enc, done) { out += chunk; done(); } });
    const stderr = new Writable({ write(chunk, _enc, done) { err += chunk; done(); } });
    const stdin = new PassThrough();
    stdin.end(stdinText);
    const code = await createConstructiveCli().run(jsonArgv(argv), {
      stdin,
      stdout,
      stderr,
      env: { ...baseEnv, ...extraEnv },
      cwd: project
    });
    return { code, out, err, json: out.trimStart().startsWith('{') ? JSON.parse(out) : undefined };
  }

  it('serves bundled AppSpec JSON Schema via app spec-schema even in an empty project', async () => {
    const res = await run(['app', 'spec-schema']);
    expect(res.code).toBe(0);
    expect(res.json.data.source).toBe('bundled');
    expect(res.json.data.schema.$id).toBe('urn:constructive:app-spec:v1');
  });

  it('lists curated blueprints via app blueprints', async () => {
    const res = await run(['app', 'blueprints']);
    expect(res.code).toBe(0);
    expect(res.json.data.blueprints.map((b: { slug: string }) => b.slug).sort()).toEqual([
      'agent', 'agentic_crm', 'data_room', 'fundraise'
    ]);
  });

  it('validates a valid AppSpec file via app plan and rejects invalid ones with path errors', async () => {
    const specFile = path.join(project, 'app-spec.json');
    fs.writeFileSync(specFile, JSON.stringify({
      version: 1,
      name: 'Issue Tracker',
      backend: {
        kind: 'custom',
        entities: [
          {
            name: 'issues',
            access: 'shared',
            fields: [
              { name: 'title', type: 'text', required: true },
              { name: 'state', type: 'text', enum: ['open', 'closed'] }
            ]
          }
        ]
      }
    }));

    const ok = await run(['app', 'plan', '--spec', '@app-spec.json']);
    expect(ok.code).toBe(0);
    expect(ok.json.data.summary.tables).toEqual(['issues']);

    const bad = await run(['app', 'plan', '--spec', '{"version":1,"name":"","backend":{"kind":"custom","entities":[]}}']);
    expect(bad.code).toBe(2);
    expect(bad.json.error.code).toBe('invalid-input');
    expect(bad.json.error.details.errors.length).toBeGreaterThan(0);
  });

  it('fails loudly with actionable pnpm install fix when pnpm is missing from PATH', async () => {
    const emptyBin = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-no-pnpm-'));
    try {
      const res = await run(['app', 'init', '--yes'], { PATH: emptyBin });
      expect(res.code).toBe(1);
      expect(res.json.error.code).toBe('unsupported');
      expect(res.json.error.message).toContain('pnpm');
      expect(res.json.error.hint).toContain('corepack');
    } finally {
      fs.rmSync(emptyBin, { recursive: true, force: true });
    }
  });

  it('unpacks an Option B pre-composed archive into packages/app via app init --no-install --yes', async () => {
    const archive = path.join(project, 'template.tgz');
    const tgz = gzipSync(Buffer.concat([
      makeTarEntry('package.json', Buffer.from('{"name":"app","scripts":{"build":"echo ok"}}\n')),
      makeTarEntry('src/app/page.tsx', Buffer.from('export default function Home() { return null; }\n')),
      Buffer.alloc(1024, 0)
    ]));
    fs.writeFileSync(archive, tgz);

    const res = await run(['app', 'init', '--archive', archive, '--no-install', '--yes']);
    expect(res.code).toBe(0);
    expect(res.json.data.mode).toBe('option-b-archive');
    expect(res.json.data.framework).toBe('nextjs');
    expect(res.json.data.outDir).toBe('out');
    expect(fs.existsSync(path.join(project, 'packages', 'app', 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(project, 'packages', 'app', 'scripts', 'gen', 'app-spec.schema.json'))).toBe(true);
    expect(fs.existsSync(path.join(project, '.constructive', 'build.json'))).toBe(true);
  });

  it('lists supported React frameworks via app frameworks', async () => {
    const res = await run(['app', 'frameworks']);
    expect(res.code).toBe(0);
    expect(res.json.data.frameworks.map((f: { id: string; outDir: string }) => `${f.id}:${f.outDir}`)).toEqual([
      'nextjs:out',
      'vite:dist',
      'tanstack:dist'
    ]);
  });

  it('scaffolds a Vite fast-app archive and records framework/outDir in build.json', async () => {
    const archive = path.join(project, 'vite-template.tgz');
    const tgz = gzipSync(Buffer.concat([
      makeTarEntry('package.json', Buffer.from('{"name":"app","dependencies":{"vite":"^8.0.0","react-router":"^7.0.0"},"scripts":{"build":"vite build"}}\n')),
      makeTarEntry('.constructive/compose.json', Buffer.from('{"template":"vite/app","framework":"vite","outDir":"dist"}\n')),
      Buffer.alloc(1024, 0)
    ]));
    fs.writeFileSync(archive, tgz);

    const res = await run(['app', 'init', '--framework', 'vite', '--archive', archive, '--no-install', '--yes']);
    expect(res.code).toBe(0);
    expect(res.json.data.framework).toBe('vite');
    expect(res.json.data.outDir).toBe('dist');
    const buildJson = JSON.parse(fs.readFileSync(path.join(project, '.constructive', 'build.json'), 'utf8'));
    expect(buildJson.framework).toBe('vite');
    expect(buildJson.outDir).toBe('dist');
  });

  async function startFakeControlPlane(handler: (query: string, variables?: Record<string, unknown>, requestPath?: string) => unknown) {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const { query = '', variables = {} } = JSON.parse(body || '{}');
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(handler(query, variables, req.url)));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const ep = `http://127.0.0.1:${port}/graphql`;
    const store = openStore(stash);
    const backend = backendFromEndpoints({ api: ep, auth: ep, modules: ep, agent: ep, compute: ep });
    selectBackend(store, addBackend(store, backend, 'fake.test').name);
    storeSignedIn(store, 'fake.test');
    return {
      ep,
      store,
      close: async () => {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
    };
  }

  function bindDatabase(id: string, name: string, endpoint = 'https://records.example.test/query', storageEndpoint?: string) {
    const endpoints = publishedApiRows(endpoint).map(({ name, serviceUrl }) => ({
      name: name === 'api' ? 'app' : name,
      kind: 'graphql',
      url: name === 'storage' && storageEndpoint ? storageEndpoint : serviceUrl
    }));
    writeBinding(project, { database: { id, name }, endpoints }, 'fake.test', stash);
  }

  function saveAppOwnerSession(store: ReturnType<typeof openStore>, id: string, name: string, expiresAt?: string) {
    const file = path.join(storeDirs(store).cache, 'apps', 'fake.test', `${id}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({
        databaseId: id,
        databaseName: name,
        userId: 'u1',
        email: 'dev@example.com',
        accessToken: 'app-owner-token',
        ...(expiresAt ? { accessTokenExpiresAt: expiresAt } : {})
      })
    );
  }

  async function deployReceipt(
    args: string[],
    publish: boolean,
    activation = { published: publish, unchanged: false },
    verification: Partial<Awaited<ReturnType<typeof deployStaticApp>>> = {}
  ) {
    const fake = await startFakeControlPlane((query) => {
      if (query.includes('currentUser')) return { data: { currentUser: { id: 'u1' } } };
      return { data: { siteSurfaceModules: { nodes: [{ id: 'sm-1' }] } } };
    });
    try {
      const dbId = 'd0000000-0000-4000-8000-000000000010';
      bindDatabase(dbId, 'demoapp', fake.ep);
      saveAppOwnerSession(fake.store, dbId, 'demoapp', new Date(Date.now() + 3_600_000).toISOString());
      const generated = writeBuildRecord(project, { steps: { generate: 'done' } });
      const previousReceipt = writeBuildRecord(project, {
        deployRevision: generated.revision,
        lastCommitId: 'live-commit',
        steps: { deploy: 'done' }
      });
      const deploy = jest.mocked(deployStaticApp);
      deploy.mockResolvedValueOnce({
        site: { siteId: 'site-1', siteName: 'demoapp', siteUrl: 'https://demo.example.test', changes: [], extraSites: [] },
        mode: 'cas',
        deploy: {
          commitId: 'release-commit',
          storeId: 'store-1',
          releaseId: 'release-1',
          files: 1,
          uploaded: 1,
          skipped: 0,
          bytesUploaded: 1,
          published: activation.published,
          previewUrl: null,
          unchanged: activation.unchanged,
          manifest: { files: {}, file_count: 1, total_bytes: 1 }
        },
        ...verification
      });

      const res = await run(['app', 'deploy', '--yes', ...args]);
      if (!verification.corsChecks?.some(({ ok }) => !ok)) {
        expect(res.json).toMatchObject({ data: { commitId: 'release-commit' } });
        expect(res.code).toBe(0);
      }
      expect(deploy).toHaveBeenLastCalledWith(expect.objectContaining({
        publish,
        authEndpoint: publishedApiRows(fake.ep).find(({ name }) => name === 'auth')?.serviceUrl
      }));
      return { receipt: readBuildRecord(project), previousReceipt, warnings: res.json.meta?.warnings, res };
    } finally {
      await fake.close();
    }
  }

  it('does not stamp prebuilt bundles with the current generation', async () => {
    jest.mocked(runSubcommand).mockClear();
    const { receipt } = await deployReceipt(['--skip-build'], true);
    expect(runSubcommand).not.toHaveBeenCalled();
    expect(receipt).toMatchObject({ revision: 1, lastCommitId: 'release-commit', steps: { deploy: 'done' } });
    expect(receipt).not.toHaveProperty('deployRevision');
  });

  it('does not stamp a built bundle when it is not published live', async () => {
    jest.mocked(runSubcommand).mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    const { receipt } = await deployReceipt(['--no-publish'], false);
    expect(runSubcommand).toHaveBeenLastCalledWith('pnpm', ['run', 'build'], expect.any(Object));
    expect(receipt).toMatchObject({ revision: 1, lastCommitId: 'release-commit', steps: { deploy: 'done' } });
    expect(receipt).not.toHaveProperty('deployRevision');
  });

  it('preserves the successful build receipt when activation is superseded', async () => {
    jest.mocked(runSubcommand).mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    const { receipt, previousReceipt, warnings } = await deployReceipt([], true, { published: false, unchanged: false });
    expect(receipt).toEqual(previousReceipt);
    expect(warnings).toContain('Activation was skipped because a newer release was already committed.');
  });

  it('records an unchanged release as completed when publishing is requested', async () => {
    jest.mocked(runSubcommand).mockResolvedValueOnce({ code: 0, stdout: '', stderr: '' });
    const { receipt, warnings } = await deployReceipt([], true, { published: false, unchanged: true });
    expect(receipt).toMatchObject({ revision: 1, deployRevision: 1, steps: { deploy: 'done' } });
    expect(warnings).toBeUndefined();
  });

  it('records a failed deploy and reports each failing CORS preflight', async () => {
    const origin = 'https://demo.example.test';
    const { receipt, res } = await deployReceipt(['--skip-build'], true, undefined, {
      corsChecks: [
        { name: 'auth', endpoint: 'https://auth.example.test/query', origin, ok: false, status: 405, allowOrigin: null },
        { name: 'storage', endpoint: 'https://storage.example.test/query', origin, ok: false, status: 200, allowOrigin: 'https://other.example.test' }
      ]
    });
    expect(receipt).toMatchObject({ lastCommitId: 'release-commit', steps: { deploy: 'failed' } });
    expect(res.code).toBe(1);
    expect(res.json.error.code).toBe('backend-error');
    expect(res.json.error.message).toContain('OPTIONS auth endpoint https://auth.example.test/query from https://demo.example.test: HTTP 405, missing Access-Control-Allow-Origin');
    expect(res.json.error.message).toContain('OPTIONS storage endpoint https://storage.example.test/query from https://demo.example.test: HTTP 200, Access-Control-Allow-Origin: "https://other.example.test"');
  });

  it('warns when the backend-reported origin redirected and the final origin was added', async () => {
    const reported = 'http://internal.example.test';
    const finalOrigin = 'https://demo.example.test';
    const { res, warnings } = await deployReceipt(['--skip-build'], true, undefined, {
      originMismatch: { reported, final: finalOrigin },
      liveCheck: { url: finalOrigin, finalOrigin, ok: true, status: 200 },
      origins: [{ surface: 'app data', status: 'added', added: [finalOrigin], origins: [finalOrigin] }]
    });
    expect(res.json.data.originMismatch).toEqual({ reported, final: finalOrigin });
    expect(warnings).toContain(`The backend reported ${reported}, but the site redirected to ${finalOrigin}. The final origin was added to the allowed origins.`);
  });

  function mockSmokeRequests(fail = false) {
    return jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (init?.method === 'OPTIONS') {
        return fail
          ? new Response(null, { status: 405 })
          : new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type, authorization' } });
      }
      return String(url).endsWith('/.well-known/constructive/config.json')
        ? Response.json({ targets: { app: { endpoint: 'https://data.example.test/query' } } })
        : new Response('<h1>Demo</h1>');
    });
  }

  it.each([false, true])('app smoke checks the deployed URL and its discovered API (failed = %s)', async (fail) => {
    mockSmokeRequests(fail);
    const res = await run(['app', 'smoke', '--site', 'https://demo.example.test', '--skip-signup']);
    if (fail) {
      expect(res.code).toBe(1);
      expect(res.json.error).toMatchObject({ code: 'backend-error', message: expect.stringContaining('OPTIONS data endpoint https://data.example.test/query') });
    } else {
      expect(res.code).toBe(0);
      expect(res.json.data).toMatchObject({ ok: true, finalOrigin: 'https://demo.example.test', corsChecks: [{ name: 'data', ok: true }] });
    }
  });

  it.each([undefined, 'https://demo.example.test/path'])('uses the bound APIs for the recorded site (%s)', async (site) => {
    const fake = await startFakeControlPlane(() => ({ data: {} }));
    try {
      const fetch = mockSmokeRequests();
      const dbId = 'd0000000-0000-4000-8000-000000000010';
      bindDatabase(dbId, 'demoapp', fake.ep);
      writeBuildRecord(project, { siteUrl: 'https://demo.example.test' });
      const res = await run(['app', 'smoke', '--skip-signup', ...(site ? ['--site', site] : [])]);
      expect(res.code).toBe(0);
      expect(res.json.data).toMatchObject({ requestedUrl: site ?? 'https://demo.example.test', corsChecks: [{ name: 'data', endpoint: fake.ep }, { name: 'auth' }, { name: 'storage' }] });
      expect(fetch.mock.calls.some(([url]) => String(url).endsWith('/.well-known/constructive/config.json'))).toBe(false);
    } finally {
      await fake.close();
    }
  });

  it('discovers the explicit site’s APIs instead of using the bound database for another origin', async () => {
    const fake = await startFakeControlPlane(() => ({ data: {} }));
    try {
      const fetch = mockSmokeRequests();
      bindDatabase('d0000000-0000-4000-8000-000000000010', 'demoapp', fake.ep);
      writeBuildRecord(project, { siteUrl: 'https://demo.example.test' });
      const res = await run(['app', 'smoke', '--site', 'https://other.example.test', '--skip-signup']);
      expect(res.code).toBe(0);
      expect(res.json.data.corsChecks).toEqual([expect.objectContaining({ endpoint: 'https://data.example.test/query', ok: true })]);
      expect(fetch).toHaveBeenCalledWith('https://other.example.test/.well-known/constructive/config.json', expect.anything());
    } finally {
      await fake.close();
    }
  });

  it('requires a site when there is no recorded deploy', async () => {
    const res = await run(['app', 'smoke', '--skip-signup']);
    expect(res.code).toBe(2);
    expect(res.json.error).toMatchObject({ code: 'missing-input' });
  });

  it('exposes the smoke_app write tool and checks the deployed site', async () => {
    mockSmokeRequests();
    const tool = fastAppMcpTools.find(({ name }) => name === 'smoke_app');
    expect(tool?.effect).toBe('write');
    const result = await tool?.execute({ site: 'https://demo.example.test', skip_signup: true }, { cwd: project });
    expect(result).toMatchObject({ details: { ok: true, finalOrigin: 'https://demo.example.test' } });
  });

  it.each([
    ['provisions an app site when the database only has its locked account site', false, 'provisioned-1'],
    ['reuses the app site beside the locked account site', true, 'app-1']
  ])('app deploy %s', async (_label, hasAppSite, deployedSiteId) => {
    const accountSite = { id: 'account-1', name: 'demoapp', isLocked: true, bucketId: null as string | null };
    const appSite = { id: 'app-1', name: 'demoapp-ab12', isLocked: false, bucketId: 'bucket-1' };
    const provisioned: unknown[] = [];
    const uploadedTo: unknown[] = [];
    const sitePaths: Array<string | undefined> = [];
    const fake = await startFakeControlPlane((query, variables, requestPath) => {
      const input = variables?.input as { siteId?: string; files?: unknown[] } | undefined;
      if (query.includes('currentUser')) return { data: { currentUser: { id: 'u1' } } };
      if (query.includes('siteSurfaceModules')) return { data: { siteSurfaceModules: { nodes: [{ id: 'sm-1' }] } } };
      if (query.includes('siteReleases')) return { errors: [{ message: 'Cannot query field "commitId" on type "SiteRelease".' }] };
      if (query.includes('uploadSiteFiles')) {
        uploadedTo.push({ siteId: input?.siteId, requestPath });
        return { data: { uploadSiteFiles: { files: input?.files?.map(() => ({ uploadUrl: null as string | null, deduplicated: true, pending: false })) } } };
      }
      if (query.includes('sitesProvisionStaticSite')) {
        provisioned.push(input);
        return {
          data: {
            sitesProvisionStaticSite: {
              result: { id: 'route-1', targetSiteId: 'provisioned-1', domain: { hostname: 'app.example.test' } }
            }
          }
        };
      }
      if (query.includes('sitesSiteOrigin')) return { data: { sitesSiteOrigin: 'https://app.example.test' } };
      if (/\bsites\b/.test(query)) {
        sitePaths.push(requestPath);
        return { data: { sites: { nodes: hasAppSite ? [accountSite, appSite] : [accountSite] } } };
      }
      return { data: {} };
    });
    try {
      const dbId = 'd0000000-0000-4000-8000-000000000010';
      bindDatabase(dbId, 'demoapp', fake.ep, new URL('/storage/tickets', fake.ep).href);
      saveAppOwnerSession(fake.store, dbId, 'demoapp', new Date(Date.now() + 3_600_000).toISOString());
      const outDir = path.join(project, 'site');
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, 'index.html'), '<h1>demo</h1>');

      const res = await run(['app', 'deploy', '--yes', '--skip-build', '--skip-live-check', '--out-dir', outDir]);
      expect(res.json).toMatchObject({ data: { site: { siteId: deployedSiteId, extraSites: [] } } });
      expect(res.code).toBe(0);
      expect(uploadedTo).toEqual([{ siteId: deployedSiteId, requestPath: '/storage/tickets' }]);
      expect(new Set(sitePaths)).toEqual(new Set(['/graphql']));
      expect(provisioned).toHaveLength(hasAppSite ? 0 : 1);
      expect(readBuildRecord(project)).toMatchObject({ siteId: deployedSiteId });
    } finally {
      await fake.close();
    }
  });

  it('fails fast in app deploy --dry-run with app-signed-out (exit 4) when missing or expired app owner login', async () => {
    const fake = await startFakeControlPlane((query) => {
      if (query.includes('currentUser')) return { data: { currentUser: { id: 'u1' } } };
      return { data: { siteSurfaceModules: { nodes: [{ id: 'sm-1' }] } } };
    });
    const dbId = 'd0000000-0000-4000-8000-000000000010';
    bindDatabase(dbId, 'demoapp');
    try {
      const missing = await run(['app', 'deploy', '--skip-build', '--dry-run']);
      expect(missing.code).toBe(4);
      expect(missing.json.error.code).toBe('app-signed-out');
      expect(missing.json.error.userActionRequired).toBe(true);
      expect(missing.json.meta.next[0].argv.slice(0, 3)).toEqual(['constructive', 'app', 'login']);
      expect(missing.json.meta.next[1].argv).toEqual(['constructive', 'app', 'login', '--browser']);

      const appBrowserNonInteractive = await run(['app', 'login', '--browser']);
      expect(appBrowserNonInteractive.code).toBe(4);
      expect(appBrowserNonInteractive.json.error.code).toBe('person-required');
      expect(appBrowserNonInteractive.json.error.userActionRequired).toBe(true);
      expect(appBrowserNonInteractive.json.meta.next[0].argv).toEqual(['constructive', 'app', 'login', '--browser']);

      saveAppOwnerSession(fake.store, dbId, 'demoapp', '2020-01-01T00:00:00Z');
      const expired = await run(['app', 'deploy', '--skip-build', '--dry-run']);
      expect(expired.code).toBe(4);
      expect(expired.json.error.code).toBe('app-signed-out');
      expect(expired.json.error.message).toContain('expired');
    } finally {
      await fake.close();
    }
  });

  it('fails fast in app deploy --dry-run and app apply --dry-run when bound database lacks site hosting, suggesting db recreate --with-site', async () => {
    const fake = await startFakeControlPlane((query) => {
      if (query.includes('currentUser')) return { data: { currentUser: { id: 'u1' } } };
      if (query.includes('siteSurfaceModules')) return { data: { siteSurfaceModules: { nodes: [] } } };
      return { data: {} };
    });
    const dbId = 'd0000000-0000-4000-8000-000000000011';
    bindDatabase(dbId, 'nosite');
    saveAppOwnerSession(fake.store, dbId, 'nosite', '2099-01-01T00:00:00Z');
    try {
      const deployRes = await run(['app', 'deploy', '--skip-build', '--dry-run']);
      expect(deployRes.code).toBe(1);
      expect(deployRes.json.error.code).toBe('unsupported');
      expect(deployRes.json.meta.next[0].argv).toEqual(['constructive', 'db', 'recreate', 'nosite-site', '--with-site']);

      const spec = JSON.stringify({
        version: 1,
        name: 'Demo',
        backend: {
          kind: 'custom',
          entities: [{ name: 'items', fields: [{ name: 'title', type: 'text', required: true }] }]
        }
      });
      const applyRes = await run(['app', 'apply', '--spec', spec, '--skip-init', '--dry-run']);
      expect(applyRes.code).toBe(1);
      expect(applyRes.json.error.code).toBe('unsupported');
      expect(applyRes.json.meta.next[0].argv).toEqual(['constructive', 'db', 'recreate', 'nosite-site', '--with-site']);
    } finally {
      await fake.close();
    }
  });

  it('returns person-required (exit 4) for non-interactive login --browser and guides PRIMARY_AUTH_METHOD_MISMATCH to login --browser', async () => {
    const fake = await startFakeControlPlane((query) => {
      if (query.includes('signIn')) {
        return { errors: [{ message: 'mismatch', extensions: { code: 'PRIMARY_AUTH_METHOD_MISMATCH' } }] };
      }
      return { data: {} };
    });
    try {
      const browserRes = await run(['login', '--browser']);
      expect(browserRes.code).toBe(4);
      expect(browserRes.json.error.code).toBe('person-required');
      expect(browserRes.json.error.userActionRequired).toBe(true);
      expect(browserRes.json.meta.next[0].argv).toContain('--browser');

      const mismatch = await run(['login', '--email', 'sso@example.com', '--password-stdin'], {}, 'pw\n');
      expect(mismatch.code).toBe(4);
      expect(mismatch.json.error.code).toBe('sign-in-refused');
      expect(mismatch.json.error.details.serverCode).toBe('PRIMARY_AUTH_METHOD_MISMATCH');
      expect(mismatch.json.error.hint).toContain('login --browser');
      expect(mismatch.json.meta.next[0].argv).toEqual(['constructive', 'login', '--browser']);
    } finally {
      await fake.close();
    }
  });

  it('supports context add --use to add and activate a context in one step', async () => {
    const res = await run(['context', 'add', 'https://api.example.test/graphql', '--name', 'example.test', '--use', '--auth-endpoint', 'https://id.example.test/sign-in', '--modules-endpoint', 'https://services.example.test/modules', '--agent-endpoint', 'https://services.example.test/agent', '--compute-endpoint', 'https://services.example.test/compute']);
    expect(res.code).toBe(0);
    expect(res.json.data).toMatchObject({ name: 'example.test', current: true });
    expect(res.json.meta.next[0].argv.slice(0, 2)).toEqual(['constructive', 'login']);
  });

  it('switches active environments via env / env set and smart context use without repeating --api-endpoint', async () => {
    const envFile = path.join(project, 'environments.json');
    fs.writeFileSync(
      envFile,
      JSON.stringify({
        environments: [{ name: 'preview', label: 'Preview', endpoints: { api: 'https://api.preview.example.test/graphql', auth: 'https://id.example.test/sign-in', modules: 'https://services.example.test/modules', agent: 'https://services.example.test/agent', compute: 'https://services.example.test/compute' } }]
      })
    );

    const before = await run(['env'], { CONSTRUCTIVE_ENVIRONMENTS: envFile });
    expect(before.code).toBe(0);
    expect(before.json.data.active).toMatchObject({ source: 'none', name: null, apiEndpoint: null });
    expect(before.json.data.environments.map((e: { name: string }) => e.name)).toEqual(['preview']);

    const setDomain = await run(['env', 'set', 'example.test']);
    expect(setDomain.code).toBe(1);
    expect(setDomain.json.error.code).toBe('not-found');

    const setAlias = await run(['env', 'set', 'preview', '--name', 'staging'], { CONSTRUCTIVE_ENVIRONMENTS: envFile });
    expect(setAlias.code).toBe(0);
    expect(setAlias.json.data).toMatchObject({ name: 'staging', current: true, apiEndpoint: 'https://api.preview.example.test/graphql' });
    expect(setAlias.json.meta.next[0].argv).not.toContain('--api-endpoint');

    const setProfile = await run(['env', 'set', 'preview'], { CONSTRUCTIVE_ENVIRONMENTS: envFile });
    expect(setProfile.code).toBe(0);
    expect(setProfile.json.data).toMatchObject({
      name: 'preview',
      current: true,
      apiEndpoint: 'https://api.preview.example.test/graphql'
    });

    const after = await run(['env'], { CONSTRUCTIVE_ENVIRONMENTS: envFile });
    expect(after.code).toBe(0);
    expect(after.json.data.active).toMatchObject({
      source: 'context',
      name: 'preview',
      apiEndpoint: 'https://api.preview.example.test/graphql',
      signedIn: false
    });

    const overrideUrl = 'https://api.override.test/graphql';
    const overridden = await run(['env'], { CONSTRUCTIVE_API_ENDPOINT: overrideUrl, CONSTRUCTIVE_AUTH_ENDPOINT: overrideUrl, CONSTRUCTIVE_MODULES_ENDPOINT: overrideUrl, CONSTRUCTIVE_AGENT_ENDPOINT: overrideUrl, CONSTRUCTIVE_COMPUTE_ENDPOINT: overrideUrl });
    expect(overridden.code).toBe(0);
    expect(overridden.json.data.active).toMatchObject({
      source: 'environment',
      apiEndpoint: 'https://api.override.test/graphql'
    });

    const setLocal = await run(['env', 'set', 'localnet']);
    expect(setLocal.code).toBe(1);
    expect(setLocal.json.error.code).toBe('not-found');

    const typo = await run(['set', 'env', 'example.test']);
    expect(typo.code).toBe(2);
    expect(typo.json.error.code).toBe('unknown-command');
    expect(typo.json.error.hint).toContain('env set');

    const smartUse = await run(['context', 'use', 'PREVIEW'], { CONSTRUCTIVE_ENVIRONMENTS: envFile });
    expect(smartUse.code).toBe(0);
    expect(smartUse.json.data).toMatchObject({ name: 'preview', current: true, apiEndpoint: 'https://api.preview.example.test/graphql' });

    const missing = await run(['context', 'use', 'nonexistent']);
    expect(missing.code).toBe(1);
    expect(missing.json.error.code).toBe('not-found');
  });

  it('fails closed on site-hosting preflight GraphQL errors instead of returning a deploy/apply plan', async () => {
    const fake = await startFakeControlPlane((query) => {
      if (query.includes('currentUser')) return { data: { currentUser: { id: 'u1' } } };
      if (query.includes('siteSurfaceModules')) {
        return { errors: [{ message: 'modules plane unavailable' }] };
      }
      return { data: {} };
    });
    const dbId = 'd0000000-0000-4000-8000-000000000012';
    bindDatabase(dbId, 'brokenmod');
    saveAppOwnerSession(fake.store, dbId, 'brokenmod', '2099-01-01T00:00:00Z');
    try {
      const deployRes = await run(['app', 'deploy', '--skip-build', '--dry-run']);
      expect(deployRes.code).toBe(1);
      expect(deployRes.json.error.code).toBe('backend-error');
    } finally {
      await fake.close();
    }
  });

  it('guards login --browser before backend target lookup, maps invalid ports to exit 2, redacts override userinfo, warns on env set override, and preserves local app verify', async () => {
    const freshBrowser = await run(['login', '--browser']);
    expect(freshBrowser.code).toBe(4);
    expect(freshBrowser.json.error.code).toBe('person-required');
    expect(freshBrowser.json.error.userActionRequired).toBe(true);

    const badPort = await run(['env', 'set', 'example.test:99999']);
    expect(badPort.code).toBe(1);
    expect(badPort.json.error.code).toBe('not-found');

    const userinfoEnv = await run(['env'], {
      CONSTRUCTIVE_API_ENDPOINT: 'https://user:supersecret@api.override.test/graphql'
    });
    expect(userinfoEnv.code).toBe(2);
    expect(userinfoEnv.json.error.code).toBe('invalid-override');
    expect(userinfoEnv.json.error.details?.variable).toBe('CONSTRUCTIVE_API_ENDPOINT');
    expect(userinfoEnv.out).not.toContain('supersecret');

    addBackend(openStore(stash), backendFromEndpoints({ api: 'https://records.example.test/api', auth: 'https://id.example.test/sign-in', modules: 'https://services.example.test/modules', agent: 'https://services.example.test/agent', compute: 'https://services.example.test/compute' }), 'second.example.test');
    const envSetUnderOverride = await run(['env', 'set', 'second.example.test'], {
      CONSTRUCTIVE_API_ENDPOINT: 'https://api.override.test/graphql'
    });
    expect(envSetUnderOverride.code).toBe(0);
    expect(envSetUnderOverride.json.meta.warnings?.[0]).toContain('CONSTRUCTIVE_API_ENDPOINT');
    expect(envSetUnderOverride.json.meta.next).toEqual([
      expect.objectContaining({ argv: ['constructive', 'env'] })
    ]);

    // When CONSTRUCTIVE_API_ENDPOINT matches a signed-in stored backend, env aligns with status (source: 'context', signedIn: true).
    const store = openStore(stash);
    const matchingBackend = backendFromEndpoints({ api: 'https://api.match.test/graphql', auth: 'https://auth.match.test/graphql', modules: 'https://modules.match.test/graphql', agent: 'https://agent.match.test/graphql', compute: 'https://compute.match.test/graphql' });
    selectBackend(store, addBackend(store, matchingBackend, 'match.test').name);
    storeSignedIn(store, 'match.test');
    const matchedEnv = await run(['env'], {
      CONSTRUCTIVE_API_ENDPOINT: matchingBackend.apiEndpoint,
      CONSTRUCTIVE_AUTH_ENDPOINT: matchingBackend.authEndpoint,
      CONSTRUCTIVE_MODULES_ENDPOINT: matchingBackend.modulesEndpoint,
      CONSTRUCTIVE_AGENT_ENDPOINT: matchingBackend.agentEndpoint,
      CONSTRUCTIVE_COMPUTE_ENDPOINT: matchingBackend.computeEndpoint
    });
    expect(matchedEnv.code).toBe(0);
    expect(matchedEnv.json.data.active).toMatchObject({
      source: 'context',
      name: 'match.test',
      apiEndpoint: 'https://api.match.test/graphql',
      signedIn: true
    });

    // Local app verify must succeed even when --context names a nonexistent context.
    fs.mkdirSync(path.join(project, 'packages', 'app'), { recursive: true });
    fs.writeFileSync(path.join(project, 'packages', 'app', 'package.json'), '{"name":"app"}\n');
    const localVerify = await run(['app', 'verify', '--skip-typecheck', '--skip-routes', '--skip-cdp', '--context', 'nonexistent']);
    expect(localVerify.code).toBe(0);
    expect(localVerify.json.ok).toBe(true);
  });

  it('enforces red-team hardening across deploy ordering, SSO flags, env/context overrides, and usage error mapping', async () => {
    // 1. Conflicting/empty SSO flags exit 2 invalid-input (never silently ignored).
    const browserWithEmail = await run(['login', '--browser', '--email', 'wanted@example.test']);
    expect(browserWithEmail.code).toBe(2);
    expect(browserWithEmail.json.error.code).toBe('invalid-input');

    const emptyProvider = await run(['login', '--browser', '--provider', '']);
    expect(emptyProvider.code).toBe(2);
    expect(emptyProvider.json.error.code).toBe('invalid-input');

    const passwordEmptyProvider = await run(['login', '--email', 'a@b.test', '--provider', '', '--password-stdin'], {}, 'pw\n');
    expect(passwordEmptyProvider.code).toBe(2);
    expect(passwordEmptyProvider.json.error.code).toBe('invalid-input');

    const nonGridBrowser = await run(['login', '--browser', '--api-endpoint', 'https://custom.corp.test/graphql']);
    expect(nonGridBrowser.code).toBe(2);
    expect(nonGridBrowser.json.error.code).toBe('invalid-input');

    const appBrowserWithEmail = await run(['app', 'login', '--browser', '--email', 'a@b.test']);
    expect(appBrowserWithEmail.code).toBe(2);
    expect(appBrowserWithEmail.json.error.code).toBe('invalid-input');

    const appEmptyProvider = await run(['app', 'login', '--browser', '--provider', '   ']);
    expect(appEmptyProvider.code).toBe(2);
    expect(appEmptyProvider.json.error.code).toBe('invalid-input');

    // 2. context use rejects URLs, accepts mixed-case stored names and warns on env overrides.
    const urlUse = await run(['context', 'use', 'https://api.urluse.example.test/graphql']);
    expect(urlUse.code).toBe(1);
    expect(urlUse.json.error.code).toBe('not-found');
    addBackend(openStore(stash), backendFromEndpoints({ api: 'http://localhost:3000/api', auth: 'http://localhost:3000/auth', modules: 'http://localhost:3000/modules', agent: 'http://localhost:3000/agent', compute: 'http://localhost:3000/compute' }), 'localnet');

    const caseUse = await run(['context', 'use', 'LocalNet'], { CONSTRUCTIVE_API_ENDPOINT: 'https://api.override.test/graphql' });
    expect(caseUse.code).toBe(0);
    expect(caseUse.json.data).toMatchObject({ name: 'localnet' });
    expect(caseUse.json.meta.warnings?.[0]).toContain('unset CONSTRUCTIVE_API_ENDPOINT');

    const emptyOverrideWarn = await run(['env', 'set', 'localnet'], { CONSTRUCTIVE_API_ENDPOINT: '' });
    expect(emptyOverrideWarn.code).toBe(0);
    expect(emptyOverrideWarn.json.meta.warnings?.[0]).toContain('unset CONSTRUCTIVE_API_ENDPOINT');

    const envDropCtx = await run(['env', '--context', 'nonexistent']);
    expect(envDropCtx.code).toBe(0);
    expect(envDropCtx.json.meta.next[0].argv).not.toContain('--context');

    // 3. Usage error mapping for missing spec files, invalid CONSTRUCTIVE_APP_FRAMEWORK, and empty app verify.
    const missingSpec = await run(['app', 'plan', '--spec', '@does-not-exist.json']);
    expect(missingSpec.code).toBe(2);
    expect(missingSpec.json.error.code).toBe('invalid-input');

    const emptySpecPath = await run(['app', 'plan', '--spec', '@']);
    expect(emptySpecPath.code).toBe(2);
    expect(emptySpecPath.json.error.code).toBe('invalid-input');

    const badFwEnv = await run(['app', 'init', '--dry-run'], { CONSTRUCTIVE_APP_FRAMEWORK: 'remix' });
    expect(badFwEnv.code).toBe(2);
    expect(badFwEnv.json.error.code).toBe('invalid-override');
    expect(badFwEnv.json.error.details?.variable).toBe('CONSTRUCTIVE_APP_FRAMEWORK');

    const emptyVerify = await run(['app', 'verify', '--skip-typecheck', '--skip-routes', '--skip-cdp']);
    expect(emptyVerify.code).toBe(2);
    expect(emptyVerify.json.error.code).toBe('invalid-input');

    // 4. db recreate --name suggests --database-name.
    const recreateSyn = await run(['db', 'recreate', '--name', 'foo-site', '--with-site', '--dry-run']);
    expect(recreateSyn.code).toBe(2);
    expect(recreateSyn.json.error.details?.suggestions).toContain('--database-name');

    // 5. app deploy fails fast on non-site DB BEFORE app-signed-out, sanitizes suggested DB name,
    // rejects --as <agent>, and uses shared backendError classification on modules errors.
    let mode: 'no-site' | 'tls-expired' | 'forbidden' | 'unauth' = 'no-site';
    const fake = await startFakeControlPlane((query) => {
      if (query.includes('currentUser')) return { data: { currentUser: { id: 'u1' } } };
      if (query.includes('siteSurfaceModules')) {
        if (mode === 'tls-expired') {
          return { errors: [{ message: 'upstream TLS certificate expired', extensions: { code: 'INTERNAL_SERVER_ERROR', class: 'internal' } }] };
        }
        if (mode === 'forbidden') {
          return { errors: [{ message: 'denied', extensions: { code: 'FORBIDDEN' } }] };
        }
        if (mode === 'unauth') {
          return { errors: [{ message: 'bad token', extensions: { code: 'UNAUTHENTICATED' } }] };
        }
        return { data: { siteSurfaceModules: { nodes: [] } } };
      }
      return { data: {} };
    });
    const dbId = 'd0000000-0000-4000-8000-000000000019';
    bindDatabase(dbId, '123.app');
    try {
      // No app owner session stored! Must still fail with unsupported (not app-signed-out) and sanitized DB name.
      const deployNoSiteNoAppLogin = await run(['app', 'deploy', '--skip-build', '--dry-run']);
      expect(deployNoSiteNoAppLogin.code).toBe(1);
      expect(deployNoSiteNoAppLogin.json.error.code).toBe('unsupported');
      expect(deployNoSiteNoAppLogin.json.meta.next[0].argv).toEqual(['constructive', 'db', 'recreate', 'app-123-app-site', '--with-site']);

      // --as agent must be rejected by personOnly on app deploy.
      const deployAsAgent = await run(['app', 'deploy', '--as', 'helper', '--skip-build', '--dry-run']);
      expect(deployAsAgent.code).toBe(2);
      expect(deployAsAgent.json.error.code).toBe('invalid-input');

      mode = 'tls-expired';
      const tlsErr = await run(['app', 'deploy', '--skip-build', '--dry-run']);
      expect(tlsErr.code).toBe(1);
      expect(tlsErr.json.error.code).toBe('backend-error');

      mode = 'forbidden';
      const forbErr = await run(['app', 'deploy', '--skip-build', '--dry-run']);
      expect(forbErr.code).toBe(1);
      expect(forbErr.json.error.code).toBe('permission-denied');

      mode = 'unauth';
      const unauthErr = await run(['app', 'deploy', '--skip-build', '--dry-run']);
      expect(unauthErr.code).toBe(4);
      expect(unauthErr.json.error.code).toBe('signed-out');
      expect(unauthErr.json.meta.next.some((s: { argv: string[] }) => s.argv.includes('--browser'))).toBe(true);

      // Corrupted .constructive/project.json must fail app apply --dry-run with invalid-binding (exit 2).
      fs.writeFileSync(path.join(project, '.constructive', 'project.json'), '{broken json!!!');
      const spec = JSON.stringify({
        version: 1,
        name: 'Demo',
        backend: { kind: 'custom', entities: [{ name: 'items', fields: [{ name: 'title', type: 'text', required: true }] }] }
      });
      const badBinding = await run(['app', 'apply', '--spec', spec, '--skip-init', '--dry-run']);
      expect(badBinding.code).toBe(2);
      expect(badBinding.json.error.code).toBe('invalid-binding');
    } finally {
      await fake.close();
    }
  });

  it('derives a deterministic suffixed default DB name in app apply --dry-run and preserves explicit --database-name', async () => {
    const fake = await startFakeControlPlane((query) => {
      if (query.includes('currentUser')) return { data: { currentUser: { id: 'u1' } } };
      return { data: {} };
    });
    const spec = JSON.stringify({
      version: 1,
      name: 'Fundraise',
      backend: { kind: 'blueprint', slug: 'fundraise' }
    });
    try {
      const first = await run(['app', 'apply', '--spec', spec, '--skip-init', '--skip-generate', '--dry-run']);
      expect(first.code).toBe(0);
      const match = /provision "(fundraise-[0-9a-f]{6})" with static site hosting enabled/.exec(first.json.data.plan.message);
      expect(match).not.toBeNull();

      // Identical across repeat --dry-run in the same directory so --approve <planId> stays deterministic.
      const second = await run(['app', 'apply', '--spec', spec, '--skip-init', '--skip-generate', '--dry-run']);
      expect(second.code).toBe(0);
      expect(second.json.data.planId).toBe(first.json.data.planId);
      expect(second.json.data.plan.message).toBe(first.json.data.plan.message);

      // Explicit --database-name is used verbatim.
      const explicit = await run(['app', 'apply', '--spec', spec, '--database-name', 'my-custom-raise', '--skip-init', '--skip-generate', '--dry-run']);
      expect(explicit.code).toBe(0);
      expect(explicit.json.data.plan.message).toContain('provision "my-custom-raise" with static site hosting enabled');

      // Whitespace or >55-char explicit --database-name is rejected during planning (exit 2).
      const blankName = await run(['app', 'apply', '--spec', spec, '--database-name', '   ', '--skip-init', '--skip-generate', '--dry-run']);
      expect(blankName.code).toBe(2);
      expect(blankName.json.error.code).toBe('invalid-input');

      const overlongExplicit = await run(['app', 'apply', '--spec', spec, '--database-name', 'a'.repeat(56), '--skip-init', '--skip-generate', '--dry-run']);
      expect(overlongExplicit.code).toBe(2);
      expect(overlongExplicit.json.error.code).toBe('invalid-input');

      // Underscores and overlong names are sanitized into DNS-safe subdomain labels (<= 55 chars so storage-<db> <= 63).
      const longSpec = JSON.stringify({
        version: 1,
        name: 'my_very_long_blueprint_name_for_admin_subdomains_1234567890',
        backend: { kind: 'custom', entities: [{ name: 'items', fields: [{ name: 'title', type: 'text', required: true }] }] }
      });
      const sanitized = await run(['app', 'apply', '--spec', longSpec, '--skip-init', '--skip-generate', '--dry-run']);
      expect(sanitized.code).toBe(0);
      const longMatch = /provision "([a-z0-9-]+)" with static site hosting enabled/.exec(sanitized.json.data.plan.message);
      expect(longMatch).not.toBeNull();
      expect(longMatch![1]).not.toContain('_');
      expect(longMatch![1].length).toBeLessThanOrEqual(55);

      // Plan target binds apiEndpoint and account so switching backends invalidates --approve <planId>.
      expect(explicit.json.data.plan.target).toMatchObject({
        kind: 'workspace',
        apiEndpoint: expect.any(String),
        account: expect.any(Object)
      });
    } finally {
      await fake.close();
    }
  });

  it('surfaces name-taken and a --database-name retry step when app apply hits DOMAIN_ALREADY_CLAIMED', async () => {
    const fake = await startFakeControlPlane((query) => {
      if (query.includes('currentUser')) return { data: { currentUser: { id: 'u1' } } };
      if (query.includes('databaseProvisionModules')) {
        return { data: { databaseProvisionModules: { nodes: [] } } };
      }
      if (query.includes('requestDatabase')) {
        return {
          data: {
            requestDatabase: {
              result: {
                id: 'req-claimed-1',
                status: 'failed',
                bootstrapStatus: null,
                databaseId: null,
                errorMessage: 'DOMAIN_ALREADY_CLAIMED',
                bootstrapError: null
              }
            }
          }
        };
      }
      return { data: {} };
    });
    const spec = JSON.stringify({
      version: 1,
      name: 'Fundraise',
      backend: { kind: 'blueprint', slug: 'fundraise' }
    });
    try {
      const failed = await run(['app', 'apply', '--spec', spec, '--database-name', 'fundraise', '--skip-init', '--skip-generate', '--yes']);
      expect(failed.code).toBe(1);
      expect(failed.json.error.code).toBe('name-taken');
      expect(failed.json.error.hint).toContain('--database-name');
      expect(failed.json.meta.next).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            argv: expect.arrayContaining(['constructive', 'app', 'apply', '--database-name', '<new-name>'])
          })
        ])
      );
    } finally {
      await fake.close();
    }
  });

  it('offers a new name, then binding the database of this account that holds the name, when app apply finds one', async () => {
    const held = { id: 'a0000000-0000-4000-8000-000000000009', status: 'completed', bootstrapStatus: 'completed', databaseId: 'd0000000-0000-4000-8000-000000000009', errorMessage: null as string | null, bootstrapError: null as string | null };
    let requested = false;
    const fake = await startFakeControlPlane((query) => {
      if (query.includes('currentUser')) return { data: { currentUser: { id: 'u1' } } };
      if (query.includes('databaseProvisionModules')) return { data: { databaseProvisionModules: { nodes: requested ? [held] : [] } } };
      if (query.includes('requestDatabase')) {
        requested = true;
        return { data: { requestDatabase: null }, errors: [{ message: 'That value already exists.', extensions: { code: 'UNIQUE_VIOLATION', class: 'public' } }] };
      }
      if (query.includes('databases')) return { data: { databases: { nodes: [{ id: held.databaseId, name: 'fundraise', ownerId: 'u1', createdAt: null }] } } };
      return { data: {} };
    });
    const spec = JSON.stringify({ version: 1, name: 'Fundraise', backend: { kind: 'blueprint', slug: 'fundraise' } });
    try {
      const failed = await run(['app', 'apply', '--spec', spec, '--database-name', 'fundraise', '--skip-init', '--skip-generate', '--yes']);
      expect(failed.code).toBe(1);
      expect(failed.json.error.code).toBe('name-taken');
      expect(failed.json.error.hint).toMatch(/^Choose an unused database name and re-run with --database-name <new-name>, or bind this directory to that database/);
      // Another name first: the database that holds this one may lack the site hosting app apply needs.
      expect(failed.json.meta.next.slice(0, 2).map((step: { argv: string[] }) => step.argv.slice(1, 4))).toEqual([
        ['app', 'apply', '--spec'],
        ['db', 'use', 'fundraise']
      ]);
      expect(failed.json.meta.next[0].argv).toEqual(expect.arrayContaining(['--database-name', '<new-name>']));
    } finally {
      await fake.close();
    }
  });

  it('offers the same command again first when the name may be held by a database this account requested a while ago', async () => {
    const ticket = (id: string, errorMessage: string) => ({ id, status: 'failed', bootstrapStatus: 'pending', databaseId: null as string | null, errorMessage, bootstrapError: null as string | null });
    const refused = ticket('a0000000-0000-4000-8000-000000000002', '[run] duplicate key value violates unique constraint "database_schema_hash_key"');
    const earlier = { ...ticket('a0000000-0000-4000-8000-000000000001', '[run] out of shared memory'), createdAt: new Date(Date.now() - 25 * 60_000).toISOString(), updatedAt: new Date(Date.now() - 20 * 60_000).toISOString() };
    const fake = await startFakeControlPlane((query) => {
      if (query.includes('currentUser')) return { data: { currentUser: { id: 'u1' } } };
      if (query.includes('databaseProvisionModules')) return { data: { databaseProvisionModules: { nodes: [refused, earlier] } } };
      if (query.includes('requestDatabase')) return { data: { requestDatabase: { result: refused } } };
      return { data: {} };
    });
    const spec = JSON.stringify({ version: 1, name: 'Fundraise', backend: { kind: 'blueprint', slug: 'fundraise' } });
    try {
      const failed = await run(['app', 'apply', '--spec', spec, '--database-name', 'fundraise', '--skip-init', '--skip-generate', '--yes']);
      expect(failed.json.error.code).toBe('name-taken');
      expect(failed.json.error.hint).toMatch(/try again with the same name in a minute/);
      const [again, renamed] = failed.json.meta.next as Array<{ argv: string[] }>;
      expect(again.argv).toEqual(expect.arrayContaining(['app', 'apply', '--database-name', 'fundraise']));
      expect(renamed.argv).toEqual(expect.arrayContaining(['--database-name', '<new-name>']));
    } finally {
      await fake.close();
    }
  });

  it('gives a shell-safe owner-email hint for browser NOT_DATABASE_OWNER errors', () => {
    const err = new SignInError('refused', 'Only the owner of this database can sign in to its app session.', 'NOT_DATABASE_OWNER', { flow: 'browser' });
    const quotedStep = {
      command: "constructive app login --email 'owner;id@example.com'",
      argv: ['constructive', 'app', 'login', '--email', 'owner;id@example.com'],
      why: 'Or sign in with email and password'
    };
    const withOwner = signInFailed(err, [quotedStep], undefined, { browser: true, ownerEmail: 'owner;id@example.com\n\u001b[31m' });
    expect(withOwner.hint).toContain("constructive app login --email 'owner;id@example.com'");
    expect(withOwner.hint).not.toContain('\n');
    expect(withOwner.hint).not.toContain('\u001b');

    const withoutOwner = signInFailed(err, undefined, undefined, { browser: true });
    expect(withoutOwner.hint).toContain('same account that owns this database');
    expect(withoutOwner.hint).toContain('constructive app login --email <email>');
  });

  describe('spec.seed execution in app apply and app seed', () => {
    const SEED_DB_ID = 'd0000000-0000-4000-8000-000000000099';
    const SEED_DB_NAME = 'seeded-tracker';

    const SEED_SPEC = JSON.stringify({
      version: 1,
      name: 'Seeded Tracker',
      backend: {
        kind: 'custom',
        entities: [
          { name: 'projects', fields: [{ name: 'title', type: 'text', required: true }] },
          {
            name: 'tasks',
            fields: [{ name: 'name', type: 'text', required: true }],
            belongsTo: [{ field: 'project_id', to: 'projects' }]
          }
        ]
      },
      seed: {
        projects: [{ title: 'Alpha' }],
        tasks: [{ project_id: '@projects[0]', name: 'First task' }]
      }
    });

    const seedTables: LiveMetaTable[] = [
      {
        name: 'projects',
        fields: [
          { name: 'id' },
          { name: 'ownerId', isNotNull: true, hasDefault: false },
          { name: 'title' }
        ],
        constraints: { primaryKey: { name: 'projects_pkey', fields: [{ name: 'id' }] }, unique: [], foreignKey: [] },
        inflection: { tableType: 'Project', createInputType: 'CreateProjectInput' },
        query: { all: 'projects', create: 'createProject' }
      },
      {
        name: 'tasks',
        fields: [
          { name: 'id' },
          { name: 'projectId' },
          { name: 'ownerId', isNotNull: true, hasDefault: false },
          { name: 'name' }
        ],
        constraints: { primaryKey: { name: 'tasks_pkey', fields: [{ name: 'id' }] }, unique: [], foreignKey: [] },
        inflection: { tableType: 'Task', createInputType: 'CreateTaskInput' },
        query: { all: 'tasks', create: 'createTask' }
      }
    ];

    async function startFakeSeedEnvironment() {
      const queries: Array<{ query: string; variables: Record<string, unknown> }> = [];
      let idSeq = 0;
      const insertedRows: Array<Record<string, unknown>> = [];

      const fake = await startFakeControlPlane((query, variables = {}) => {
        queries.push({ query, variables });
        if (query.includes('currentUser')) {
          return { data: { currentUser: { id: 'u1' } } };
        }
        if (query.includes('siteSurfaceModules')) {
          return { data: { siteSurfaceModules: { nodes: [{ id: 'sm-1', databaseId: SEED_DB_ID }] } } };
        }
        if (query.includes('serviceUrl')) {
          return { data: { apis: { nodes: publishedApiRows(fake.ep) } } };
        }
        const meta = tenantMetaAnswer(query, seedTables);
        if (meta) return meta;
        if (query.includes('tables(') || query.includes('tables {')) {
          return { data: { tables: { nodes: [] } } };
        }
        if (query.includes('schemas(') || query.includes('schemas {')) {
          return {
            data: {
              schemas: {
                nodes: [{ id: 'sch-1', name: 'app_public', schemaName: 'app_public', isPublicSchema: true }]
              }
            }
          };
        }
        if (query.includes('database(') || query.includes('databases(')) {
          return {
            data: {
              database: { id: SEED_DB_ID, name: SEED_DB_NAME, ownerId: 'u1' },
              databases: { nodes: [{ id: SEED_DB_ID, name: SEED_DB_NAME, ownerId: 'u1' }] }
            }
          };
        }
        if (query.includes('createBlueprint(')) {
          return {
            data: {
              createBlueprint: { blueprint: { id: 'bp-1', name: 'seeded_tracker' } }
            }
          };
        }
        if (query.includes('constructBlueprint(')) {
          return {
            data: {
              constructBlueprint: { result: 'bpc-1' }
            }
          };
        }
        if (query.includes('blueprintConstruction')) {
          const node = {
            id: 'bpc-1',
            status: 'constructed',
            tableMap: { projects: 't-1', tasks: 't-2' }
          };
          return {
            data: {
              blueprintConstruction: node,
              blueprintConstructions: { nodes: [node] }
            }
          };
        }
        if (query.includes('query SeedCounts')) {
          return { data: { c0: { totalCount: 0 }, c1: { totalCount: 0 } } };
        }
        if (query.includes('mutation Seed')) {
          const data: Record<string, unknown> = {};
          for (const [alias, input] of Object.entries(variables)) {
            const entry = input as Record<string, Record<string, unknown>>;
            const model = Object.keys(entry)[0];
            const id = `${model}-${++idSeq}`;
            insertedRows.push({ model, id, ...entry[model] });
            data[alias] = { [model]: { id } };
          }
          return { data };
        }
        return { data: {} };
      });

      bindDatabase(SEED_DB_ID, SEED_DB_NAME, fake.ep);

      return {
        ...fake,
        queries,
        insertedRows
      };
    }

    it('returns seed: pending with app login then app seed in next when no app sign-in exists', async () => {
      const fake = await startFakeSeedEnvironment();
      try {
        // Pre-populate stale seed receipts from a different database to verify rebinding clears them.
        writeBuildRecord(project, {
          databaseId: 'd0000000-0000-4000-8000-000000000088',
          databaseName: 'old-db',
          seeded: { projects: ['old-p-1'], tasks: ['old-t-1'] },
          steps: { seed: 'done' }
        });

        const res = await run(['app', 'apply', '--spec', SEED_SPEC, '--skip-init', '--skip-generate', '--yes']);
        expect(res.json.error).toBeUndefined();
        expect(res.code).toBe(0);
        expect(res.json.data.seed).toBe('pending');
        expect(fake.insertedRows).toHaveLength(0);

        const nextCommands = (res.json.meta.next as Array<{ command: string }>).map((step) => step.command);
        const loginIdx = nextCommands.findIndex((cmd) => cmd.includes('app login'));
        const seedIdx = nextCommands.findIndex((cmd) => cmd.includes('app seed'));
        expect(loginIdx).toBeGreaterThanOrEqual(0);
        expect(seedIdx).toBeGreaterThan(loginIdx);

        const build = readBuildRecord(project);
        expect(build?.steps.seed).toBe('pending');

        // Follow the recommended next steps (sign in, then run `app seed` without --spec).
        saveAppOwnerSession(fake.store, SEED_DB_ID, SEED_DB_NAME, '2099-01-01T00:00:00Z');
        const followUp = await run(['app', 'seed', '--yes']);
        expect(followUp.json.error).toBeUndefined();
        expect(followUp.code).toBe(0);
        expect(followUp.json.data.inserted).toBe(2);
      } finally {
        await fake.close();
      }
    });

    it('runs spec.seed with a stored app session, records landed IDs, and does not duplicate rows on re-run', async () => {
      const fake = await startFakeSeedEnvironment();
      try {
        saveAppOwnerSession(fake.store, SEED_DB_ID, SEED_DB_NAME, '2099-01-01T00:00:00Z');

        const first = await run(['app', 'apply', '--spec', SEED_SPEC, '--skip-init', '--skip-generate', '--yes']);
        expect(first.code).toBe(0);
        expect(first.json.data.seed).toEqual({
          status: 'done',
          inserted: 2,
          tables: ['projects', 'tasks'],
          skipped: []
        });
        expect(fake.insertedRows).toEqual([
          { model: 'project', id: 'project-1', title: 'Alpha', ownerId: expect.any(String) },
          { model: 'task', id: 'task-2', projectId: 'project-1', name: 'First task', ownerId: expect.any(String) }
        ]);

        const build = readBuildRecord(project);
        expect(build?.steps.seed).toBe('done');
        expect(build?.seeded).toEqual({
          projects: ['project-1'],
          tasks: ['task-2']
        });

        // Re-running app apply must not double-insert any rows.
        const second = await run(['app', 'apply', '--spec', SEED_SPEC, '--skip-init', '--skip-generate', '--yes']);
        expect(second.code).toBe(0);
        expect(second.json.data.seed).toEqual({
          status: 'done',
          inserted: 0,
          tables: [],
          skipped: []
        });
        expect(fake.insertedRows).toHaveLength(2);
      } finally {
        await fake.close();
      }
    });

    it('runs only the seed step via app seed and refuses cleanly without an app sign-in', async () => {
      const fake = await startFakeSeedEnvironment();
      try {
        const specPath = path.join(project, 'app-spec.json');
        fs.writeFileSync(specPath, SEED_SPEC);

        // Without app sign-in: exits with signInRequired and lists app login then app seed.
        const signedOut = await run(['app', 'seed', '--spec', '@app-spec.json', '--yes']);
        expect(signedOut.code).toBe(4);
        expect(signedOut.json.error.code).toBe('app-signed-out');
        const outNext = (signedOut.json.meta.next as Array<{ command: string }>).map((step) => step.command);
        expect(outNext.some((cmd) => cmd.includes('app login'))).toBe(true);
        expect(outNext.some((cmd) => cmd.includes('app seed'))).toBe(true);

        // With app sign-in: runs only seed (no blueprint creation).
        saveAppOwnerSession(fake.store, SEED_DB_ID, SEED_DB_NAME, '2099-01-01T00:00:00Z');

        const seeded = await run(['app', 'seed', '--spec', '@app-spec.json', '--yes']);
        expect(seeded.json.error).toBeUndefined();
        expect(seeded.code).toBe(0);
        expect(seeded.json.data.inserted).toBe(2);
        expect(seeded.json.data.tables).toEqual(['projects', 'tasks']);
        expect(fake.queries.some((q) => q.query.includes('constructBlueprint'))).toBe(false);

        // Re-running app seed is idempotent.
        const again = await run(['app', 'seed', '--spec', '@app-spec.json', '--yes']);
        expect(again.code).toBe(0);
        expect(again.json.data.inserted).toBe(0);
        expect(fake.insertedRows).toHaveLength(2);
      } finally {
        await fake.close();
      }
    });
  });
});

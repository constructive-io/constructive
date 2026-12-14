import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import {
  assertToolchain,
  type AuthSiteApi,
  BUNDLED_APP_SPEC_SCHEMA,
  collectStaticFiles,
  CURATED_BLUEPRINTS,
  defaultPutRouteFile,
  deploySiteByRoute,
  discoverAppRoutes,
  ensureAppOrigins,
  ensureAuthSite,
  listCuratedBlueprints,
  loadAppSpecSchemaWithSource,
  type OriginsBackend,
  planAppSpec,
  readBuildRecord,
  type SiteRow,
  supportsCasSiteReleases,
  ToolchainError,
  unpackTemplateTarball,
  withProjectLock,
  writeAppEnvLocal,
  writeBuildRecord
} from '../src';

function makeTarEntry(name: string, content: Buffer, typeflag = '0'): Buffer {
  const header = Buffer.alloc(512, 0);
  header.write(name, 0, Math.min(name.length, 100), 'utf8');
  header.write('0000644\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(`${content.length.toString(8).padStart(11, '0')}\0`, 124, 12, 'ascii');
  header.write('00000000000\0', 136, 12, 'ascii');
  header.write('        ', 148, 8, 'ascii');
  header[156] = typeflag.charCodeAt(0);
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');

  let checksum = 0;
  for (let i = 0; i < 512; i += 1) checksum += header[i];
  header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');

  const pad = (512 - (content.length % 512)) % 512;
  return Buffer.concat([header, content, Buffer.alloc(pad, 0)]);
}

function makeTgz(entries: Array<{ name: string; content?: string; typeflag?: string }>): Buffer {
  const chunks = entries.map((e) =>
    makeTarEntry(e.name, Buffer.from(e.content ?? '', 'utf8'), e.typeflag ?? '0')
  );
  chunks.push(Buffer.alloc(1024, 0));
  return gzipSync(Buffer.concat(chunks));
}

describe('@agentic-kit/fast-app', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(path.join(os.tmpdir(), 'fast-app-test-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  describe('toolchain preflight', () => {
    it('fails loudly with actionable fix when Node is older than 22.19.0', () => {
      expect(() => assertToolchain({ nodeVersion: '20.18.0', requirePnpm: false })).toThrow(
        ToolchainError
      );
      try {
        assertToolchain({ nodeVersion: '20.18.0', requirePnpm: false });
      } catch (err) {
        const te = err as ToolchainError;
        expect(te.code).toBe('node-too-old');
        expect(te.fix).toContain('22.19.0');
      }
    });

    it('fails loudly with actionable fix when pnpm is missing from PATH (Ben Holfeld regression)', () => {
      const emptyBin = mkdtempSync(path.join(tmp, 'empty-bin-'));
      try {
        assertToolchain({ env: { PATH: emptyBin } });
        throw new Error('expected assertToolchain to throw');
      } catch (err) {
        expect(err).toBeInstanceOf(ToolchainError);
        const te = err as ToolchainError;
        expect(te.code).toBe('pnpm-missing');
        expect(te.message).toContain('pnpm');
        expect(te.fix).toContain('corepack');
      }
    });
  });

  describe('AppSpec schema loader & planner', () => {
    it('never throws "No AppSpec schema" even in an empty project with no template checkout', async () => {
      const loaded = await loadAppSpecSchemaWithSource(tmp, { env: {} });
      expect(loaded.source).toBe('bundled');
      expect(loaded.schema).toEqual(BUNDLED_APP_SPEC_SCHEMA);
    });

    it('prefers project packages/app/scripts/gen/app-spec.schema.json when present', async () => {
      const customPath = path.join(tmp, 'packages', 'app', 'scripts', 'gen', 'app-spec.schema.json');
      mkdirSync(path.dirname(customPath), { recursive: true });
      writeFileSync(customPath, JSON.stringify({ ...BUNDLED_APP_SPEC_SCHEMA, title: 'ProjectCopy' }));
      const loaded = await loadAppSpecSchemaWithSource(tmp, { env: {} });
      expect(loaded.source).toBe('project');
      expect(loaded.schema.title).toBe('ProjectCopy');
    });

    it('lists all 4 curated blueprints with their tables', () => {
      const list = listCuratedBlueprints();
      expect(list.map((b) => b.slug).sort()).toEqual(['agent', 'agentic_crm', 'data_room', 'fundraise']);
      expect(Object.keys(CURATED_BLUEPRINTS)).toHaveLength(4);
      for (const bp of list) {
        expect(bp.tables.length).toBeGreaterThan(0);
      }
    });

    it('validates and translates a custom AppSpec into blueprint tables and relations', async () => {
      const plan = await planAppSpec(tmp, {
        version: 1,
        name: 'Task Tracker',
        tagline: 'Team tasks and projects',
        backend: {
          kind: 'custom',
          entities: [
            {
              name: 'projects',
              access: 'shared',
              fields: [{ name: 'title', type: 'text', required: true }]
            },
            {
              name: 'tasks',
              access: 'private',
              belongsTo: [{ field: 'project_id', to: 'projects', onDelete: 'cascade' }],
              fields: [
                { name: 'title', type: 'text', required: true },
                { name: 'status', type: 'text', enum: ['todo', 'doing', 'done'] }
              ]
            }
          ]
        },
        seed: {
          projects: [{ title: 'Launch' }]
        }
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      expect(plan.schemaSource).toBe('bundled');
      expect(plan.summary.tables).toEqual(['projects', 'tasks']);
      expect(plan.summary.relationsCount).toBe(1);
      expect(plan.summary.seedRows).toBe(1);
      expect(plan.blueprintDefinition.tables).toHaveLength(2);
    });

    it('refuses entities named like module tables in the app API before provisioning (constructive-planning#2666)', async () => {
      const entity = (name: string) => ({
        name,
        fields: [{ name: 'label', type: 'text' }]
      });
      const plan = await planAppSpec(tmp, {
        version: 1,
        name: 'Shared Uploads',
        tagline: 'Upload and share spreadsheets',
        // `emails` is an auth-API table: no API serves it beside the app's tables.
        backend: { kind: 'custom', entities: [entity('files'), entity('buckets'), entity('emails')] }
      });

      expect(plan.ok).toBe(false);
      if (!('errors' in plan)) return;
      expect(plan.errors).toEqual([
        {
          path: 'backend.entities[0].name',
          message:
            '"files" is a table the platform already serves in the app\'s API; rename the entity for what it holds, such as "team_files"'
        },
        {
          path: 'backend.entities[1].name',
          message:
            '"buckets" is a table the platform already serves in the app\'s API; rename the entity for what it holds, such as "team_buckets"'
        }
      ]);
    });

    it('reports structured path errors on an invalid AppSpec', async () => {
      const plan = await planAppSpec(tmp, { version: 1, name: '', backend: { kind: 'custom', entities: [] } });
      expect(plan.ok).toBe(false);
      if (!('errors' in plan)) return;
      expect(plan.errors.length).toBeGreaterThan(0);
      expect(plan.formattedErrors.length).toBeGreaterThan(0);
    });
  });

  describe('Option B template tarball unpacker', () => {
    it('unpacks valid archive and verifies SHA-256', () => {
      const tgz = makeTgz([
        { name: 'package.json', content: '{"name":"app"}\n' },
        { name: 'src/app/page.tsx', content: 'export default function Page() { return null; }\n' }
      ]);
      const archive = path.join(tmp, 'template.tgz');
      writeFileSync(archive, tgz);
      const expectedSha256 = createHash('sha256').update(tgz).digest('hex');

      const dest = path.join(tmp, 'out');
      const res = unpackTemplateTarball(archive, dest, { expectedSha256 });
      expect(res.sha256).toBe(expectedSha256);
      expect(res.filesWritten).toBe(2);
      expect(readFileSync(path.join(dest, 'package.json'), 'utf8')).toContain('"app"');
    });

    it('rejects zip-slip path traversal and symlinks', () => {
      const zipSlip = path.join(tmp, 'slip.tgz');
      writeFileSync(zipSlip, makeTgz([{ name: '../escape.txt', content: 'pwn' }]));
      expect(() => unpackTemplateTarball(zipSlip, path.join(tmp, 'out1'))).toThrow(/traversal/i);

      const sym = path.join(tmp, 'sym.tgz');
      writeFileSync(sym, makeTgz([{ name: 'link', content: '', typeflag: '2' }]));
      expect(() => unpackTemplateTarball(sym, path.join(tmp, 'out2'))).toThrow(/symlink/i);
    });
  });

  describe('ensureAuthSite', () => {
    it('provisions an app site, sets canonical URL, and deletes only the placeholder site', async () => {
      const calls: string[] = [];
      const placeholder: SiteRow = {
        id: 'site-placeholder',
        name: 'mydb',
        isPublished: false,
        hasBucket: false,
        metadata: null,
        hostnames: []
      };
      const api: AuthSiteApi = {
        listSites: async () => [placeholder],
        provisionSite: async (name) => {
          calls.push(`provision:${name}`);
          return { siteId: 'site-app', hostname: `${name}.localhost` };
        },
        createCanonicalUrl: async (siteId, url) => {
          calls.push(`canonical:${siteId}:${url}`);
        },
        updateCanonicalUrl: async () => {
          calls.push('update-canonical');
        },
        deleteSite: async (siteId) => {
          calls.push(`delete:${siteId}`);
        }
      };

      const res = await ensureAuthSite(api, {
        bound: null,
        databaseName: 'mydb',
        newSiteName: () => 'tracker-abcd',
        siteUrl: (hostname) => `http://${hostname}`
      });

      expect(res.siteId).toBe('site-app');
      expect(res.siteName).toBe('tracker-abcd');
      expect(res.siteUrl).toBe('http://tracker-abcd.localhost');
      expect(calls).toEqual([
        'provision:tracker-abcd',
        'canonical:site-app:http://tracker-abcd.localhost',
        'delete:site-placeholder'
      ]);
    });
  });

  describe('ensureAppOrigins', () => {
    it('additively updates cors_settings and storage_module origins and refreshes server', async () => {
      let corsOrigins = ['http://existing.example'];
      let storageOriginsList = ['http://existing.example'];
      let refreshed = false;

      const backend: OriginsBackend = {
        corsRow: async () => ({ id: 'cors-1', allowedOrigins: corsOrigins }),
        createCorsRow: async () => {},
        updateCorsRow: async (_id, next) => {
          corsOrigins = next;
        },
        storageModules: async () => [{ id: 'sm-1', scope: 'app', allowedOrigins: storageOriginsList }],
        setStorageOrigins: async (_id, next) => {
          storageOriginsList = next;
        },
        refreshServer: async () => {
          refreshed = true;
          return { status: 'refreshed' };
        }
      };

      const findings = await ensureAppOrigins(backend, {
        preview: 'http://localhost:3000',
        site: 'http://tracker-abcd.localhost',
        dashboard: 'http://dashboard.localhost'
      });

      expect(refreshed).toBe(true);
      expect(corsOrigins).toEqual([
        'http://existing.example',
        'http://localhost:3000',
        'http://tracker-abcd.localhost'
      ]);
      expect(storageOriginsList).toEqual([
        'http://existing.example',
        'http://localhost:3000',
        'http://tracker-abcd.localhost',
        'http://dashboard.localhost'
      ]);
      expect(findings.every((f) => f.status === 'added')).toBe(true);
    });
  });

  describe('project state, locking, env, and route discovery', () => {
    it('persists build checkpoints, writes .env.local without secrets, discovers routes, and enforces project lock', async () => {
      writeBuildRecord(tmp, { databaseName: 'mydb', steps: { init: 'done' } });
      writeBuildRecord(tmp, { siteUrl: 'http://app.localhost', steps: { deploy: 'done' } });
      const rec = readBuildRecord(tmp);
      expect(rec?.databaseName).toBe('mydb');
      expect(rec?.steps).toEqual({ init: 'done', deploy: 'done' });

      const envFile = writeAppEnvLocal(tmp, {
        databaseName: 'mydb',
        appEndpoint: 'http://api-mydb.localhost/graphql',
        authEndpoint: 'http://auth-mydb.localhost/graphql'
      });
      const envText = readFileSync(envFile, 'utf8');
      expect(envText).toContain('NEXT_PUBLIC_APP_ENDPOINT=http://api-mydb.localhost/graphql');
      expect(envText).not.toContain('Bearer');

      mkdirSync(path.join(tmp, 'packages', 'app', 'src', 'app', '(app)', 'tasks', '[id]'), { recursive: true });
      mkdirSync(path.join(tmp, 'packages', 'app', 'src', 'app', 'sign-in'), { recursive: true });
      writeFileSync(path.join(tmp, 'packages', 'app', 'src', 'app', '(app)', 'page.tsx'), '');
      writeFileSync(path.join(tmp, 'packages', 'app', 'src', 'app', '(app)', 'tasks', 'page.tsx'), '');
      writeFileSync(path.join(tmp, 'packages', 'app', 'src', 'app', '(app)', 'tasks', '[id]', 'page.tsx'), '');
      writeFileSync(path.join(tmp, 'packages', 'app', 'src', 'app', 'sign-in', 'page.tsx'), '');
      expect(discoverAppRoutes(tmp)).toEqual(['/', '/sign-in', '/tasks']);

      await withProjectLock(tmp, async () => {
        expect(existsSync(path.join(tmp, '.constructive', '.lock'))).toBe(true);
        await expect(withProjectLock(tmp, async () => {})).rejects.toThrow(/already running/i);
      });
      expect(existsSync(path.join(tmp, '.constructive', '.lock'))).toBe(false);
    });
  });

  describe('route-based static site deploy & capability detection', () => {
    it('detects CAS release support from SiteRelease introspection', async () => {
      expect(
        await supportsCasSiteReleases(async () => ({
          __type: { fields: [{ name: 'id' }, { name: 'commitId' }] }
        }))
      ).toBe(true);

      expect(
        await supportsCasSiteReleases(async () => ({
          __type: { fields: [{ name: 'id' }, { name: 'manifest' }] }
        }))
      ).toBe(false);

      expect(
        await supportsCasSiteReleases(async () => {
          throw new Error('introspection disabled');
        })
      ).toBe(false);
    });

    it('uploads changed static files via uploadSiteFiles, skips dotfiles & deduplicated files, and waits for confirmation', async () => {
      const outDir = path.join(tmp, 'out');
      mkdirSync(path.join(outDir, 'assets'), { recursive: true });
      mkdirSync(path.join(outDir, '.well-known'), { recursive: true });
      writeFileSync(path.join(outDir, 'index.html'), '<html>ok</html>', 'utf8');
      writeFileSync(path.join(outDir, 'assets', 'app.js'), 'console.log(1);', 'utf8');
      writeFileSync(path.join(outDir, '.well-known', 'security.txt'), 'hidden', 'utf8');

      const collected = await collectStaticFiles(outDir);
      expect(collected.map((f) => f.key)).toEqual(['assets/app.js', 'index.html']);

      const putKeys: string[] = [];
      let initialAttempt = 0;
      let checkRound = 0;

      const result = await deploySiteByRoute({
        api: async (_query, variables) => {
          const input = variables.input as {
            siteId: string;
            checkOnly?: boolean;
            files: Array<{ route: string }>;
          };
          if (!input.checkOnly) {
            initialAttempt += 1;
            if (initialAttempt === 1) {
              throw new Error('STORAGE_BUCKET_NOT_RECONCILED: bucket has not yet been reconciled');
            }
            return {
              uploadSiteFiles: {
                files: input.files.map((f) =>
                  f.route === 'assets/app.js'
                    ? {
                        uploadUrl: null,
                        uploadHeaders: null,
                        fileId: 'f-js',
                        key: f.route,
                        logicalKey: f.route,
                        deduplicated: true,
                        pending: false
                      }
                    : {
                        uploadUrl: `https://storage.example/${f.route}`,
                        uploadHeaders: { 'content-type': 'text/html' },
                        fileId: 'f-html',
                        key: f.route,
                        logicalKey: f.route,
                        deduplicated: false,
                        pending: true
                      }
                )
              }
            };
          }
          checkRound += 1;
          return {
            uploadSiteFiles: {
              files: input.files.map((f) => ({
                uploadUrl: null as string | null,
                uploadHeaders: null as Record<string, string> | null,
                fileId: 'f-html',
                key: f.route,
                logicalKey: f.route,
                deduplicated: checkRound >= 2,
                pending: checkRound < 2
              }))
            }
          };
        },
        siteId: 'site-1',
        outDir,
        confirmPollMs: 5,
        bucketReconcilePollMs: 5,
        putFile: async (file) => {
          putKeys.push(file.key);
        }
      });

      expect(initialAttempt).toBe(2);
      expect(putKeys).toEqual(['index.html']);
      expect(checkRound).toBe(2);
      expect(result.files).toBe(2);
      expect(result.uploaded).toBe(1);
      expect(result.skipped).toBe(1);
      expect(result.published).toBe(true);
      expect(result.manifest.file_count).toBe(2);
      expect(result.commitId).toHaveLength(16);
    });

    it('retries transient gateway 404s on PUT but fails immediately on 403', async () => {
      const filePath = path.join(tmp, 'hello.html');
      writeFileSync(filePath, '<html>ok</html>', 'utf8');
      const staticFile = {
        key: 'hello.html',
        absPath: filePath,
        size: 15,
        contentHash: createHash('sha256').update('<html>ok</html>').digest('hex'),
        contentType: 'text/html'
      };
      const ticket = {
        uploadUrl: 'http://s3.localhost/bucket/key',
        uploadHeaders: { 'content-type': 'text/html' },
        fileId: 'f1',
        key: 'originals/1',
        logicalKey: 'hello.html',
        deduplicated: false,
        pending: false
      };

      let calls = 0;
      await defaultPutRouteFile(staticFile, ticket, undefined, {
        retryDelaysMs: [1, 1, 1],
        fetchImpl: (async () => {
          calls += 1;
          if (calls < 3) {
            return new Response('<html>Not Found</html>', {
              status: 404,
              headers: { 'content-type': 'text/html' }
            });
          }
          return new Response('', { status: 200 });
        }) as typeof fetch
      });
      expect(calls).toBe(3);

      let forbiddenCalls = 0;
      await expect(
        defaultPutRouteFile(staticFile, ticket, undefined, {
          retryDelaysMs: [1, 1, 1],
          fetchImpl: (async () => {
            forbiddenCalls += 1;
            return new Response('<Error><Code>AccessDenied</Code></Error>', {
              status: 403,
              headers: { 'content-type': 'application/xml' }
            });
          }) as typeof fetch
        })
      ).rejects.toThrow(/HTTP 403/);
      expect(forbiddenCalls).toBe(1);
    });
  });
});

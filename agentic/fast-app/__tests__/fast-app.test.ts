import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import {
  APP_FRAMEWORKS,
  type AppOrigins,
  assertToolchain,
  type AuthSiteApi,
  BUNDLED_APP_SPEC_SCHEMA,
  collectStaticFiles,
  createSiteDeployClients,
  CURATED_BLUEPRINTS,
  defaultPutRouteFile,
  deploySiteByRoute,
  detectAppFramework,
  detectAppOutDir,
  discoverAppRoutes,
  doctorReport,
  ensureAppOrigins,
  ensureAuthSite,
  generateApp,
  initAppProject,
  listAppFrameworks,
  listCuratedBlueprints,
  loadAppSpecSchemaWithSource,
  type OriginsBackend,
  parseAppFramework,
  planAppSpec,
  probeLiveSite,
  readBuildRecord,
  requestRouteUploadTickets,
  resolveZeroConfigTemplateArchive,
  runAppDoctor,
  type SiteRow,
  supportsCasSiteReleases,
  ToolchainError,
  tryDownloadReleaseArchive,
  unpackTemplateTarball,
  withProjectLock,
  writeBuildRecord
} from '../src';
import { mockApiClient, mockStorageClient } from './mock-deploy-clients';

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
      const dataRoomEntity = CURATED_BLUEPRINTS.data_room.entity_types?.find((e) => e.prefix === 'data_room');
      expect(dataRoomEntity?.agents).toEqual([
        {
          has_agents: true,
          has_participants: true,
          has_resources: true,
          has_runs: true,
          has_attachments: true
        }
      ]);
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
      expect(plan.blueprintDefinition.tables).toEqual([
        expect.objectContaining({
          table_name: 'projects',
          policies: [expect.objectContaining({ $type: 'AuthzAppMembership', data: {} })]
        }),
        expect.objectContaining({
          table_name: 'tasks',
          policies: [expect.objectContaining({ $type: 'AuthzAppMemberOwner', data: { owner_field: 'owner_id' } })]
        })
      ]);
    });

    it('plans organization access for custom tables and inherits it for their link table', async () => {
      const plan = await planAppSpec(tmp, {
        version: 1,
        name: 'Team Projects',
        backend: {
          kind: 'custom',
          entities: ['projects', 'labels'].map((name) => ({
            name,
            access: { scope: 'org' },
            fields: [{ name: 'title', type: 'text' }]
          })),
          links: [{ name: 'project_labels', between: ['projects', 'labels'] }]
        },
        ui: { workspace: { scope: 'org' } }
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      expect(plan.blueprintDefinition.entity_types).toBeUndefined();
      const policy = expect.objectContaining({
        $type: 'AuthzEntityMembership',
        data: { entity_field: 'entity_id', entity_type: 'org' }
      });
      expect(plan.blueprintDefinition.tables).toEqual([
        ...['projects', 'labels'].map((table_name) => expect.objectContaining({
          table_name,
          nodes: expect.arrayContaining([{ $type: 'DataOwnershipInEntity', data: { entity_field: 'entity_id' } }]),
          policies: [policy]
        })),
        expect.objectContaining({
          table_name: 'project_labels',
          nodes: expect.arrayContaining([{
            $type: 'DataInheritFromParent',
            data: { parent_fk_field: 'project_id', parent_table: 'projects', fields: ['entity_id'] }
          }]),
          fields: expect.arrayContaining([{ name: 'entity_id', type: 'uuid', is_required: true }]),
          policies: [policy]
        })
      ]);
    });

    it('provisions one organization bucket for scoped uploads in a custom app', async () => {
      const plan = await planAppSpec(tmp, {
        version: 1,
        name: 'Team Projects',
        backend: {
          kind: 'custom',
          entities: ['projects', 'labels'].map((name) => ({
            name,
            access: { scope: 'org' },
            fields: [{ name: 'attachment', type: 'file' }, { name: 'cover', type: 'image' }]
          }))
        }
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      expect(plan.blueprintDefinition.tables).toEqual(['projects', 'labels'].map((table_name) => expect.objectContaining({
        table_name,
        nodes: expect.arrayContaining(['attachment', 'cover'].map((field) => ({
          $type: 'DataFileRef',
          data: { field, storage: { scope: 'org' }, bucket: 'org-files', is_public: false }
        })))
      })));
      expect(plan.blueprintDefinition.entity_types).toEqual([{
        prefix: 'org',
        storage: [{
          buckets: [{
            name: 'org-files',
            is_public: false,
            tags: ['org-files', 'default'],
            description: expect.any(String)
          }]
        }]
      }]);
    });

    it('plans organization access for a curated blueprint extension', async () => {
      const plan = await planAppSpec(tmp, {
        version: 1,
        name: 'Team CRM',
        backend: {
          kind: 'blueprint',
          slug: 'agentic_crm',
          extend: {
            entities: [{
              name: 'campaigns',
              access: { scope: 'org' },
              fields: [{ name: 'title', type: 'text' }, { name: 'attachment', type: 'file' }]
            }]
          }
        }
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      expect(plan.blueprintDefinition.entity_types).toBeUndefined();
      expect(plan.blueprintDefinition.tables).toContainEqual(expect.objectContaining({
        table_name: 'campaigns',
        nodes: expect.arrayContaining([
          { $type: 'DataOwnershipInEntity', data: { entity_field: 'entity_id' } },
          {
            $type: 'DataFileRef',
            data: { field: 'attachment', storage: { scope: 'org' }, bucket: 'attachments', is_public: false }
          }
        ]),
        policies: [expect.objectContaining({
          $type: 'AuthzEntityMembership',
          data: { entity_field: 'entity_id', entity_type: 'org' }
        })]
      }));
    });

    it('adds scoped upload storage alongside existing curated entity types', async () => {
      const plan = await planAppSpec(tmp, {
        version: 1,
        name: 'Team Data Room',
        backend: {
          kind: 'blueprint',
          slug: 'data_room',
          extend: {
            entities: [{
              name: 'resources',
              access: { scope: 'org' },
              fields: [{ name: 'attachment', type: 'file' }]
            }]
          }
        }
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      expect(plan.blueprintDefinition.entity_types).toEqual([
        ...CURATED_BLUEPRINTS.data_room.entity_types,
        expect.objectContaining({ prefix: 'org' })
      ]);
    });

    it.each([
      ['bad_scope', 'has no "bad_scope" scope'],
      ['app', 'every app member is "shared" access, not a scope']
    ])('refuses table access with scope %s', async (scope, message) => {
      const plan = await planAppSpec(tmp, {
        version: 1,
        name: 'Team Projects',
        backend: {
          kind: 'custom',
          entities: [{
            name: 'projects',
            access: { scope },
            fields: [{ name: 'title', type: 'text' }]
          }]
        }
      });

      expect(plan.ok).toBe(false);
      if (!('errors' in plan)) return;
      const accessPath = 'backend.entities[0].access';
      expect(plan.errors).toEqual([{ path: accessPath, message: expect.stringContaining(message) }]);
      expect(plan.formattedErrors).toContain(`- ${accessPath}:`);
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

    it('wires DataOwnershipInEntity and AuthzEntityMembership for org-scoped entities and links (constructive-planning#2753 2.1)', async () => {
      const plan = await planAppSpec(tmp, {
        version: 1,
        name: 'Team Chat',
        backend: {
          kind: 'custom',
          entities: [
            {
              name: 'channels',
              access: { scope: 'org' },
              fields: [
                { name: 'name', type: 'text', required: true },
                { name: 'avatar', type: 'image' }
              ]
            },
            {
              name: 'members',
              access: { scope: 'org' },
              fields: [{ name: 'display_name', type: 'text', required: true }]
            }
          ],
          links: [{ between: ['channels', 'members'] }]
        },
        ui: {
          workspace: { scope: 'org' }
        }
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      const tables = plan.blueprintDefinition.tables as Array<{
        table_name: string;
        nodes: unknown[];
        policies: Array<{ $type: string; data?: Record<string, unknown> }>;
      }>;
      const channels = tables.find((t) => t.table_name === 'channels');
      expect(channels).toBeDefined();
      expect(channels!.nodes).toContainEqual({
        $type: 'DataOwnershipInEntity',
        data: { entity_field: 'entity_id' }
      });
      expect(channels!.nodes).toContainEqual({
        $type: 'DataFileRef',
        data: {
          field: 'avatar',
          storage: { scope: 'org' },
          bucket: 'org-files',
          is_public: false
        }
      });
      expect(channels!.policies).toEqual([
        {
          $type: 'AuthzEntityMembership',
          data: { entity_field: 'entity_id', entity_type: 'org' },
          permissive: true,
          policy_role: 'authenticated',
          privileges: ['select', 'insert', 'update', 'delete']
        }
      ]);

      const link = tables.find((t) => t.table_name === 'channel_members');
      expect(link).toBeDefined();
      expect(link!.policies).toEqual([
        {
          $type: 'AuthzEntityMembership',
          data: { entity_field: 'entity_id', entity_type: 'org' },
          permissive: true,
          policy_role: 'authenticated',
          privileges: ['select', 'insert', 'update', 'delete']
        }
      ]);
      expect(plan.blueprintDefinition.entity_types).toEqual([
        expect.objectContaining({
          prefix: 'org',
          storage: [
            expect.objectContaining({
              buckets: [expect.objectContaining({ name: 'org-files', is_public: false })]
            })
          ]
        })
      ]);
    });

    it('rejects unsupported access scopes, workspace scopes, and entity_id clashes loudly (constructive-planning#2753 2.1)', async () => {
      const badScope = await planAppSpec(tmp, {
        version: 1,
        name: 'Bad Scope',
        backend: {
          kind: 'custom',
          entities: [
            {
              name: 'notes',
              access: { scope: 'app' },
              fields: [{ name: 'body', type: 'text' }]
            },
            {
              name: 'items',
              access: { scope: 'unknown_scope' },
              fields: [{ name: 'title', type: 'text' }]
            },
            {
              name: 'channels',
              access: { scope: 'org' },
              fields: [
                { name: 'entity_id', type: 'uuid' },
                { name: 'name', type: 'text' }
              ]
            }
          ]
        },
        ui: {
          workspace: { scope: 'app' }
        }
      });

      expect(badScope.ok).toBe(false);
      if (!('errors' in badScope)) return;
      const paths = badScope.errors.map((e) => e.path);
      expect(paths).toContain('backend.entities[0].access');
      expect(paths).toContain('backend.entities[1].access');
      expect(paths).toContain('backend.entities[2].access');
      expect(paths).toContain('ui.workspace.scope');
    });

    it('supports explicit optional belongsTo with onDelete cascade for self-references (constructive-planning#2753 2.2)', async () => {
      const plan = await planAppSpec(tmp, {
        version: 1,
        name: 'Threaded Chat',
        backend: {
          kind: 'custom',
          entities: [
            {
              name: 'channels',
              fields: [{ name: 'name', type: 'text', required: true }]
            },
            {
              name: 'messages',
              fields: [{ name: 'body', type: 'text', required: true }],
              belongsTo: [
                { field: 'channel_id', to: 'channels', onDelete: 'cascade' },
                { field: 'thread_root_id', to: 'messages', onDelete: 'cascade', required: false }
              ]
            }
          ]
        }
      });

      expect(plan.ok).toBe(true);
      if (!plan.ok) return;
      const relations = plan.blueprintDefinition.relations as Array<{
        field_name: string;
        target_table: string;
        delete_action: string;
        is_required: boolean;
      }>;
      expect(relations).toEqual([
        expect.objectContaining({
          field_name: 'channel_id',
          target_table: 'channels',
          delete_action: 'c',
          is_required: true
        }),
        expect.objectContaining({
          field_name: 'thread_root_id',
          target_table: 'messages',
          delete_action: 'c',
          is_required: false
        })
      ]);
    });

    it('rejects set_null with required: true and contradictory belongsTo/fields required flags (constructive-planning#2753 2.2)', async () => {
      const bad = await planAppSpec(tmp, {
        version: 1,
        name: 'Bad Keys',
        backend: {
          kind: 'custom',
          entities: [
            {
              name: 'messages',
              fields: [
                { name: 'body', type: 'text', required: true },
                { name: 'reply_to_id', type: 'uuid', required: true }
              ],
              belongsTo: [
                { field: 'parent_id', to: 'messages', onDelete: 'set_null', required: true },
                { field: 'reply_to_id', to: 'messages', onDelete: 'cascade', required: false }
              ]
            }
          ]
        }
      });

      expect(bad.ok).toBe(false);
      if (!('errors' in bad)) return;
      expect(bad.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: 'backend.entities[0].belongsTo[0].required' }),
          expect.objectContaining({ path: 'backend.entities[0].belongsTo[1].required' })
        ])
      );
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
    it('provisions a site and returns the backend-resolved origin without client URL guessing', async () => {
      const calls: string[] = [];
      const api: AuthSiteApi = {
        listSites: async () => [],
        provisionSite: async (name) => {
          calls.push(`provision:${name}`);
          return { siteId: 'site-app', origin: `https://${name}.sites.example.com` };
        }
      };

      const res = await ensureAuthSite(api, {
        bound: null,
        newSiteName: () => 'tracker-abcd'
      });

      expect(res.siteId).toBe('site-app');
      expect(res.siteName).toBe('tracker-abcd');
      expect(res.siteUrl).toBe('https://tracker-abcd.sites.example.com');
      expect(calls).toEqual(['provision:tracker-abcd']);
    });

    it('reuses an existing site and returns its backend-resolved origin', async () => {
      const existing: SiteRow = {
        id: 'site-existing',
        name: 'tracker-1234',
        isLocked: false,
        bucketId: 'bucket-1',
        origin: 'https://tracker-1234.sites.example.com'
      };
      const api: AuthSiteApi = {
        listSites: async () => [existing],
        provisionSite: async () => {
          throw new Error('should not provision');
        }
      };

      const res = await ensureAuthSite(api, {
        bound: { siteId: 'site-existing' },
        newSiteName: () => 'tracker-new'
      });

      expect(res.siteId).toBe('site-existing');
      expect(res.siteUrl).toBe('https://tracker-1234.sites.example.com');
      expect(res.changes).toEqual([]);
    });

    it('throws when an existing site has no backend-resolved origin', async () => {
      const api: AuthSiteApi = {
        listSites: async () => [{ id: 'site-1', name: 'unrouted', isLocked: false, bucketId: 'bucket-1', origin: null }],
        provisionSite: async () => {
          throw new Error('should not provision');
        }
      };

      await expect(
        ensureAuthSite(api, { bound: null, newSiteName: () => 'tracker-new' })
      ).rejects.toThrow(/no backend-resolved origin/);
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

  describe('project state, locking, and route discovery', () => {
    it('persists build checkpoints, discovers routes, and enforces project lock', async () => {
      writeBuildRecord(tmp, { databaseName: 'mydb', steps: { init: 'done' } });
      writeBuildRecord(tmp, { siteUrl: 'http://app.localhost', steps: { deploy: 'done' } });
      const rec = readBuildRecord(tmp);
      expect(rec?.databaseName).toBe('mydb');
      expect(rec?.steps).toEqual({ init: 'done', deploy: 'done' });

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

    it('guards non-object build.json and non-object steps in readBuildRecord and writeBuildRecord', () => {
      const buildFile = path.join(tmp, '.constructive', 'build.json');
      mkdirSync(path.dirname(buildFile), { recursive: true });

      for (const corrupt of ['"not-an-object"', 'null', '[1, 2, 3]', '42', 'true']) {
        writeFileSync(buildFile, corrupt, 'utf8');
        expect(readBuildRecord(tmp)).toBeNull();
        const next = writeBuildRecord(tmp, { databaseName: 'clean-db', steps: { init: 'done' } });
        expect(next.version).toBe(1);
        expect(next.databaseName).toBe('clean-db');
        expect(next.steps).toEqual({ init: 'done' });
        expect(Object.keys(next)).not.toContain('0');
        const persisted = JSON.parse(readFileSync(buildFile, 'utf8')) as Record<string, unknown>;
        expect(persisted).not.toHaveProperty('0');
        expect(persisted.databaseName).toBe('clean-db');
        expect(persisted.steps).toEqual({ init: 'done' });
      }

      // A plain object with corrupted non-object steps must not spread string indices into steps.
      writeFileSync(buildFile, JSON.stringify({ version: 1, databaseName: 'mydb', steps: 'corrupt' }), 'utf8');
      const repaired = writeBuildRecord(tmp, { steps: { deploy: 'done' } });
      expect(repaired.databaseName).toBe('mydb');
      expect(repaired.steps).toEqual({ deploy: 'done' });
      expect(repaired.steps).not.toHaveProperty('0');
    });

    it('replaces the receipt without altering an open reader’s snapshot', () => {
      const initial = writeBuildRecord(tmp, { steps: { init: 'done' } });
      const fd = openSync(path.join(tmp, '.constructive', 'build.json'), 'r');
      try {
        writeBuildRecord(tmp, { steps: { provision: 'done' } });
        expect(JSON.parse(readFileSync(fd, 'utf8'))).toMatchObject(initial);
        expect(readBuildRecord(tmp)?.steps).toEqual({ init: 'done', provision: 'done' });
      } finally {
        closeSync(fd);
      }
    });

    it('hides a verdict stamped with a different generation', () => {
      const buildFile = path.join(tmp, '.constructive', 'build.json');
      mkdirSync(path.dirname(buildFile), { recursive: true });
      writeFileSync(buildFile, JSON.stringify({ version: 1, revision: 2, verifyRevision: 1, steps: { verify: 'done' } }));
      expect(readBuildRecord(tmp)?.steps).toEqual({});
    });

    it('records a late upload without marking the newer output deployed', () => {
      const uploaded = writeBuildRecord(tmp, { steps: { generate: 'done' } });
      const current = writeBuildRecord(tmp, { steps: { generate: 'done' } });
      writeBuildRecord(tmp, {
        deployRevision: uploaded.revision,
        siteUrl: 'https://app.example',
        lastCommitId: 'upload-id',
        steps: { deploy: 'done' }
      });
      expect(readBuildRecord(tmp)).toMatchObject({
        revision: current.revision,
        siteUrl: 'https://app.example',
        lastCommitId: 'upload-id',
        steps: { generate: 'done' }
      });
      expect(readBuildRecord(tmp)?.steps.deploy).toBeUndefined();

      writeBuildRecord(tmp, { deployRevision: current.revision, steps: { deploy: 'done' } });
      writeBuildRecord(tmp, { deployRevision: uploaded.revision, steps: { deploy: 'failed' } });
      expect(readBuildRecord(tmp)).toMatchObject({ deployRevision: current.revision, steps: { deploy: 'done' } });
    });

    it('waits for a competing receipt writer before recording a published upload', async () => {
      const lock = path.join(tmp, '.constructive', 'build.json.lock');
      writeBuildRecord(tmp, { steps: { verify: 'done' } });
      const child = spawn(process.execPath, ['-e', `
        const { mkdirSync, rmdirSync } = require('node:fs');
        mkdirSync(process.argv[1]);
        process.stdout.write('locked');
        setTimeout(() => rmdirSync(process.argv[1]), 300);
      `, lock]);
      const exited = once(child, 'exit');
      try {
        await Promise.race([
          once(child.stdout, 'data'),
          exited.then(([code]) => { throw new Error(`Receipt lock helper exited early (${code})`); })
        ]);
        expect(existsSync(lock)).toBe(true);
        writeBuildRecord(tmp, { siteUrl: 'https://app.example', steps: { deploy: 'done' } });
        expect(readBuildRecord(tmp)).toMatchObject({
          siteUrl: 'https://app.example',
          steps: { verify: 'done', deploy: 'done' }
        });
      } finally {
        child.kill();
        await exited;
      }
    });
  });

  describe('probeLiveSite', () => {
    it('stops immediately on pre-aborted signal, mid-fetch abort, and retry-sleep abort', async () => {
      const preAborted = new AbortController();
      preAborted.abort();
      let preCalls = 0;
      const preRes = await probeLiveSite('http://site.example/', preAborted.signal, {
        attempts: 5,
        gapMs: 5_000,
        fetchImpl: (async () => {
          preCalls += 1;
          return new Response('<html>ok</html>', { status: 200 });
        }) as typeof fetch
      });
      expect(preRes).toEqual({ url: 'http://site.example/', ok: false, status: null, error: 'aborted' });
      expect(preCalls).toBe(0);

      // Abort during in-flight fetch: stops immediately without retrying.
      const fetchAbort = new AbortController();
      let inflightCalls = 0;
      const inflightRes = await probeLiveSite('http://site.example/', fetchAbort.signal, {
        attempts: 5,
        gapMs: 5_000,
        fetchImpl: ((_input: string | URL | Request, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            inflightCalls += 1;
            init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {
              once: true
            });
            setTimeout(() => fetchAbort.abort(), 10);
          })) as typeof fetch
      });
      expect(inflightRes).toEqual({ url: 'http://site.example/', ok: false, status: null, error: 'aborted' });
      expect(inflightCalls).toBe(1);

      // Abort during retry sleep: cancels timer promptly instead of waiting out gapMs.
      const sleepAbort = new AbortController();
      let sleepCalls = 0;
      const started = Date.now();
      const sleepRes = await probeLiveSite('http://site.example/', sleepAbort.signal, {
        attempts: 5,
        gapMs: 10_000,
        fetchImpl: (async () => {
          sleepCalls += 1;
          setTimeout(() => sleepAbort.abort(), 15);
          return new Response('server error', { status: 500 });
        }) as typeof fetch
      });
      expect(sleepRes).toEqual({ url: 'http://site.example/', ok: false, status: null, error: 'aborted' });
      expect(sleepCalls).toBe(1);
      expect(Date.now() - started).toBeLessThan(2_000);
    });

    it('resets lastStatus to null when later attempts fail with a network error after HTTP 500', async () => {
      let attempt = 0;
      const res = await probeLiveSite('http://site.example/', undefined, {
        attempts: 3,
        gapMs: 1,
        fetchImpl: (async () => {
          attempt += 1;
          if (attempt === 1) return new Response('err', { status: 500 });
          throw new TypeError('fetch failed');
        }) as typeof fetch
      });
      expect(attempt).toBe(3);
      expect(res).toEqual({ url: 'http://site.example/', ok: false, status: null, error: 'fetch failed' });
    });

    it('rejects HTTP 200 with an empty response body and succeeds once real HTML is returned', async () => {
      const empty = await probeLiveSite('http://site.example/', undefined, {
        attempts: 2,
        gapMs: 1,
        fetchImpl: (async () => new Response('', { status: 200 })) as typeof fetch
      });
      expect(empty).toEqual({ url: 'http://site.example/', ok: false, status: 200, error: 'empty response body' });

      let calls = 0;
      const recovered = await probeLiveSite('http://site.example/', undefined, {
        attempts: 3,
        gapMs: 1,
        fetchImpl: (async () => {
          calls += 1;
          return calls === 1
            ? new Response('   \n', { status: 200 })
            : new Response('<!doctype html><html><body>Hello</body></html>', { status: 200 });
        }) as typeof fetch
      });
      expect(calls).toBe(2);
      expect(recovered).toEqual({ url: 'http://site.example/', ok: true, status: 200 });
    });
  });

  describe('app doctor & doctorReport', () => {
    const origins: AppOrigins = { preview: 'http://localhost:3000', site: null, dashboard: null };

    it('reports needs-fix (not waiting-for-server) when --check-only sees refused preflight', async () => {
      const direct = doctorReport({
        origins,
        before: [{ origin: 'http://localhost:3000', endpoint: 'api', allowed: false }],
        findings: [],
        after: [],
        checkOnly: true
      });
      expect(direct.verdict).toBe('needs-fix');
      expect(direct.text).not.toContain('waiting-for-server');
      expect(direct.text).not.toContain('The backend lists every origin');
      expect(direct.text).toContain('--check-only');

      // Also without explicit checkOnly flag when findings is empty (ensureAppOrigins never ran).
      const implicit = doctorReport({
        origins,
        before: [{ origin: 'http://localhost:3000', endpoint: 'api', allowed: false }],
        findings: [],
        after: []
      });
      expect(implicit.verdict).toBe('needs-fix');

      // When fix: true DID run ensureAppOrigins and refreshed, refused preflight is waiting-for-server.
      const stale = doctorReport({
        origins,
        before: [{ origin: 'http://localhost:3000', endpoint: 'api', allowed: false }],
        findings: [
          {
            surface: 'app data',
            status: 'ok',
            added: [],
            origins: ['http://localhost:3000'],
            refresh: { status: 'refreshed' }
          }
        ],
        after: [{ origin: 'http://localhost:3000', endpoint: 'api', allowed: false }]
      });
      expect(stale.verdict).toBe('waiting-for-server');

      // End-to-end runAppDoctor({ fix: false }) with refused preflight must not touch backend or say waiting-for-server.
      const originalFetch = globalThis.fetch;
      let backendTouched = false;
      const backend: OriginsBackend = {
        corsRow: async () => {
          backendTouched = true;
          return null;
        },
        createCorsRow: async () => {
          backendTouched = true;
        },
        updateCorsRow: async () => {
          backendTouched = true;
        },
        storageModules: async () => {
          backendTouched = true;
          return [];
        },
        setStorageOrigins: async () => {
          backendTouched = true;
        },
        refreshServer: async () => {
          backendTouched = true;
          return { status: 'refreshed' };
        }
      };
      globalThis.fetch = (async () => new Response(null, { status: 204 })) as typeof fetch;
      try {
        const result = await runAppDoctor({
          backend,
          endpoints: { api: 'http://api.example/graphql' },
          origins,
          fix: false
        });
        expect(backendTouched).toBe(false);
        expect(result.before).toEqual([
          { origin: 'http://localhost:3000', endpoint: 'api', allowed: false }
        ]);
        expect(result.verdict).toBe('needs-fix');
        expect(result.text).not.toContain('The backend lists every origin');
        expect(result.text).toContain('without --check-only');
      } finally {
        globalThis.fetch = originalFetch;
      }
    });

    it('reports unreachable (not healthy or fixed) when only some endpoints fail to answer', async () => {
      const partial = doctorReport({
        origins,
        before: [
          { origin: 'http://localhost:3000', endpoint: 'api', allowed: null },
          { origin: 'http://localhost:3000', endpoint: 'auth', allowed: true }
        ],
        findings: [],
        after: [],
        checkOnly: true
      });
      expect(partial.verdict).toBe('unreachable');
      expect(partial.text).not.toContain('Browser access is fine.');
      expect(partial.text).toContain('no answer from api');

      // Even after a CORS repair, a still-unreachable endpoint must not report fixed.
      const partialAfterFix = doctorReport({
        origins,
        before: [
          { origin: 'http://localhost:3000', endpoint: 'api', allowed: null },
          { origin: 'http://localhost:3000', endpoint: 'auth', allowed: false }
        ],
        findings: [
          {
            surface: 'app data',
            status: 'added',
            added: ['http://localhost:3000'],
            origins: ['http://localhost:3000'],
            refresh: { status: 'refreshed' }
          }
        ],
        after: [
          { origin: 'http://localhost:3000', endpoint: 'api', allowed: null },
          { origin: 'http://localhost:3000', endpoint: 'auth', allowed: true }
        ]
      });
      expect(partialAfterFix.verdict).toBe('unreachable');

      // End-to-end runAppDoctor with api unreachable and auth allowed.
      const originalFetch = globalThis.fetch;
      const noopBackend: OriginsBackend = {
        corsRow: async () => ({ id: 'c1', allowedOrigins: ['http://localhost:3000'] }),
        createCorsRow: async () => {},
        updateCorsRow: async () => {},
        storageModules: async () => [],
        setStorageOrigins: async () => {},
        refreshServer: async () => ({ status: 'refreshed' })
      };
      globalThis.fetch = (async (input: string | URL | Request) => {
        const target = String(input);
        if (target.includes('api.example')) throw new TypeError('fetch failed');
        return new Response(null, {
          status: 204,
          headers: { 'access-control-allow-origin': 'http://localhost:3000' }
        });
      }) as typeof fetch;
      try {
        const res = await runAppDoctor({
          backend: noopBackend,
          endpoints: {
            api: 'http://api.example/graphql',
            auth: 'http://auth.example/graphql'
          },
          origins,
          fix: false
        });
        expect(res.before).toEqual([
          { origin: 'http://localhost:3000', endpoint: 'api', allowed: null },
          { origin: 'http://localhost:3000', endpoint: 'auth', allowed: true }
        ]);
        expect(res.verdict).toBe('unreachable');
        expect(res.text).not.toContain('Browser access is fine.');
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  describe('route-based static site deploy & capability detection', () => {
    it('detects CAS release support by reading a release through the generated client', async () => {
      const queries: string[] = [];
      expect(
        await supportsCasSiteReleases(mockApiClient((query) => {
          queries.push(query);
          return { siteReleases: { nodes: [] as unknown[] } };
        }))
      ).toBe(true);
      expect(queries).toHaveLength(1);
      expect(queries[0]).toContain('siteReleases');
      expect(queries[0]).toContain('commitId');
      expect(queries[0]).not.toContain('__type');

      expect(
        await supportsCasSiteReleases(mockApiClient(() => {
          throw new Error('Cannot query field "commitId" on type "SiteRelease".');
        }))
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
        api: mockStorageClient(async (_query, variables) => {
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
        }),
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

    it('requests upload tickets with the generated storage operation', async () => {
      const seen: Array<{ query: string; variables: Record<string, unknown> }> = [];
      const file = { key: 'index.html', absPath: '/out/index.html', size: 4, contentHash: 'a'.repeat(64), contentType: 'text/html' };
      const ticket = {
        uploadUrl: 'https://storage.example/signed?x=1',
        uploadHeaders: { 'x-amz-meta-upload-id': 'f-1' },
        fileId: 'f-1',
        key: 'index.html',
        logicalKey: 'index.html',
        deduplicated: false,
        pending: true
      };

      const tickets = await requestRouteUploadTickets(
        mockStorageClient((query, variables) => {
          seen.push({ query, variables });
          return { uploadSiteFiles: { files: [ticket] } };
        }),
        'site-1',
        [file]
      );

      // The signed URL and headers are the backend's, passed through untouched.
      expect(tickets).toEqual([ticket]);
      expect(seen).toHaveLength(1);
      expect(seen[0].query).toContain('mutation UploadSiteFiles($input: UploadSiteFileBulkInput!)');
      expect(seen[0].variables).toEqual({
        input: {
          siteId: 'site-1',
          files: [{ contentHash: file.contentHash, contentType: 'text/html', size: 4, route: 'index.html', filename: 'index.html' }]
        }
      });
    });

    it('names the files whose routes the backend refuses', async () => {
      const files = ['ok.html', 'bad name.html'].map((key) => ({
        key, absPath: `/out/${key}`, size: 1, contentHash: 'b'.repeat(64), contentType: 'text/html'
      }));
      const api = mockStorageClient((_query, variables) => {
        const input = variables.input as { files: Array<{ route: string }> };
        if (input.files.some((f) => f.route.includes(' '))) throw new Error('INVALID_KEY: route has unsupported characters');
        return { uploadSiteFiles: { files: input.files.map((f) => ({ logicalKey: f.route, deduplicated: true })) } };
      });

      await expect(requestRouteUploadTickets(api, 'site-1', files)).rejects.toThrow(
        'The site cannot serve "bad name.html": rename it with letters, digits, "-", "_" or ".", then deploy again.'
      );
    });

    it('sends deploy requests to the published endpoints with the bearer and the caller signal', async () => {
      const calls: Array<{ url: string; authorization: string | null; signal: AbortSignal | undefined }> = [];
      const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({
          url: String(input),
          authorization: new Headers(init?.headers).get('authorization'),
          signal: init?.signal ?? undefined
        });
        return new Response(JSON.stringify({ data: { siteReleases: { nodes: [] }, uploadSiteFiles: { files: [] } } }), {
          headers: { 'content-type': 'application/json' }
        });
      }) as typeof fetch;
      const controller = new AbortController();
      const clients = createSiteDeployClients({
        dataEndpoint: 'https://api.example.test/graphql',
        storageEndpoint: 'https://uploads.example.test/tickets',
        bearer: 'owner-token',
        signal: controller.signal,
        fetchFn
      });

      await clients.api.siteRelease.findMany({ first: 1, select: { id: true } }).unwrap();
      await clients.storage.mutation
        .uploadSiteFiles({ input: { siteId: 'site-1', files: [] } }, { select: { files: { select: { logicalKey: true } } } })
        .unwrap();
      expect(calls.map((call) => [call.url, call.authorization])).toEqual([
        ['https://api.example.test/graphql', 'Bearer owner-token'],
        ['https://uploads.example.test/tickets', 'Bearer owner-token']
      ]);

      controller.abort();
      await expect(
        clients.api.siteRelease.findMany({ first: 1, select: { id: true } }).unwrap()
      ).rejects.toThrow();
      expect(calls).toHaveLength(2);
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

  describe('multi-framework support & zero-config template resolution', () => {
    it('enumerates and parses supported React frameworks and detects framework/outDir', () => {
      expect(APP_FRAMEWORKS).toEqual(['nextjs', 'vite', 'tanstack']);
      expect(listAppFrameworks().map((f) => `${f.id}:${f.defaultOutDir}`)).toEqual([
        'nextjs:out',
        'vite:dist',
        'tanstack:dist'
      ]);
      expect(parseAppFramework('vite')).toBe('vite');
      expect(parseAppFramework('TANSTACK')).toBe('tanstack');
      expect(parseAppFramework(undefined)).toBe('nextjs');
      expect(() => parseAppFramework('svelte')).toThrow(/Unsupported app framework/);

      const viteDir = path.join(tmp, 'vite-app');
      mkdirSync(path.join(viteDir, '.constructive'), { recursive: true });
      writeFileSync(
        path.join(viteDir, '.constructive', 'compose.json'),
        JSON.stringify({ template: 'vite/app', framework: 'vite', outDir: 'dist' })
      );
      expect(detectAppFramework(viteDir)).toBe('vite');
      expect(detectAppOutDir(viteDir)).toBe('dist');

      const tanstackDir = path.join(tmp, 'tanstack-app');
      mkdirSync(tanstackDir, { recursive: true });
      writeFileSync(
        path.join(tanstackDir, 'package.json'),
        JSON.stringify({ dependencies: { '@tanstack/react-router': '^1.171.0', vite: '^8.0.0' } })
      );
      expect(detectAppFramework(tanstackDir)).toBe('tanstack');
      expect(detectAppOutDir(tanstackDir)).toBe('dist');
    });

    it('does not write .env.local during generation and discovers STATIC_ROUTES for Vite/TanStack apps', async () => {
      const appDir = path.join(tmp, 'packages', 'app');
      mkdirSync(path.join(appDir, 'src'), { recursive: true });
      writeFileSync(
        path.join(appDir, 'package.json'),
        JSON.stringify({ dependencies: { react: '^19.0.0', 'react-router': '^7.0.0', vite: '^8.0.0' } })
      );
      writeFileSync(
        path.join(appDir, 'src', 'routes.generated.tsx'),
        'export const STATIC_ROUTES: readonly string[] = [\n  \'/\',\n  \'/deals\',\n  \'/deals/view\',\n  \'/sign-in\'\n];\n'
      );

      await generateApp(tmp, {
        endpoints: {
          databaseName: 'crm',
          appEndpoint: 'https://records.example.test/query',
          authEndpoint: 'https://identity.example.test/query'
        },
        skipMetaFetch: true,
        skipCodegen: true,
        skipResources: true
      });
      expect(existsSync(path.join(appDir, '.env.local'))).toBe(false);

      const routes = discoverAppRoutes(tmp);
      expect(routes).toEqual(expect.arrayContaining(['/', '/deals', '/deals/view', '/sign-in', '/access', '/account']));
    });

    it('invokes Option A scripts/compose.ts with --template <fw>/app --out <appDir> --no-install --force', async () => {
      const fakeRepo = path.join(tmp, 'sandbox-templates');
      const capturedArgsFile = path.join(tmp, 'captured-args.json');
      mkdirSync(path.join(fakeRepo, 'scripts'), { recursive: true });
      writeFileSync(
        path.join(fakeRepo, 'scripts', 'compose.ts'),
        `import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
writeFileSync(${JSON.stringify(capturedArgsFile)}, JSON.stringify(args));
const outIdx = args.indexOf('--out');
const outDir = args[outIdx + 1];
mkdirSync(path.join(outDir, '.constructive'), { recursive: true });
writeFileSync(path.join(outDir, 'package.json'), JSON.stringify({ name: 'app', dependencies: { vite: '^8.0.0', 'react-router': '^7.0.0' } }));
writeFileSync(path.join(outDir, '.constructive', 'compose.json'), JSON.stringify({ template: 'vite/app', framework: 'vite', outDir: 'dist' }));
`
      );

      const proj = path.join(tmp, 'proj-option-a');
      const result = await initAppProject(proj, {
        framework: 'vite',
        templateDir: fakeRepo,
        install: false,
        skipToolchainCheck: true,
        env: { ...process.env, CONSTRUCTIVE_STASH_DIR: path.join(tmp, 'stash-a') }
      });

      const captured = JSON.parse(readFileSync(capturedArgsFile, 'utf8')) as string[];
      expect(captured).toEqual([
        '--template',
        'vite/app',
        '--out',
        path.join(proj, 'packages', 'app'),
        '--no-install',
        '--force'
      ]);
      expect(result.mode).toBe('option-a-compose');
      expect(result.framework).toBe('vite');
      expect(result.outDir).toBe('dist');
    });

    it('downloads, verifies SHA-256, and caches zero-config GitHub Release archives', async () => {
      const tgz = makeTgz([
        { name: 'package.json', content: '{"name":"app","dependencies":{"@tanstack/react-router":"^1.171.0","vite":"^8.0.0"}}\n' },
        { name: '.constructive/compose.json', content: '{"template":"tanstack/app","framework":"tanstack","outDir":"dist"}\n' }
      ]);
      const sha256 = createHash('sha256').update(tgz).digest('hex');
      const stashDir = path.join(tmp, 'stash-remote');
      const env = { ...process.env, CONSTRUCTIVE_STASH_DIR: stashDir };
      let fetchCalls = 0;

      const mockFetch = (async (input: string | URL) => {
        fetchCalls += 1;
        const url = String(input);
        if (url.endsWith('/tanstack-app.meta.json')) {
          return new Response(JSON.stringify({ sha256, template: 'tanstack/app', framework: 'tanstack', outDir: 'dist' }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          });
        }
        if (url.endsWith('/tanstack-app.tgz')) {
          return new Response(new Uint8Array(tgz), { status: 200 });
        }
        return new Response('not found', { status: 404 });
      }) as typeof fetch;

      const first = await tryDownloadReleaseArchive('tanstack', { env, fetchImpl: mockFetch });
      expect(first).not.toBeNull();
      expect(first?.mode).toBe('option-b-remote-release');
      expect(first?.sha256).toBe(sha256);
      expect(fetchCalls).toBe(2);

      // Second resolution hits the local cache with zero network calls.
      const second = await resolveZeroConfigTemplateArchive('tanstack', {
        env,
        fetchImpl: (async () => {
          throw new Error('should not fetch when cached');
        }) as typeof fetch
      });
      expect(second.mode).toBe('option-b-archive');
      expect(second.sha256).toBe(sha256);

      // End-to-end initAppProject without --archive or --template-dir uses the cache seamlessly.
      const proj = path.join(tmp, 'proj-zero-config');
      const initRes = await initAppProject(proj, {
        framework: 'tanstack',
        install: false,
        skipToolchainCheck: true,
        env
      });
      expect(initRes.framework).toBe('tanstack');
      expect(initRes.outDir).toBe('dist');
      expect(existsSync(path.join(proj, 'packages', 'app', 'package.json'))).toBe(true);
    });
  });
});

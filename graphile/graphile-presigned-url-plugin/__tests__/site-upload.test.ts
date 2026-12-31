import { grafast } from 'grafast';
import { buildSchema, defaultPreset } from 'graphile-build';

import { createPresignedUrlPlugin } from '../src/plugin';
import { clearStorageModuleCache } from '../src/storage-module-cache';

const databaseId = '00000000-0000-0000-0000-000000000001';
const siteId = '00000000-0000-0000-0000-000000000002';

const storageRows = [
  { scope: 'database', key: 'default', buckets_table: 'buckets', files_table: 'file' },
  { scope: 'database', key: 'media', buckets_table: 'media_buckets', files_table: 'mediaFile' },
  { scope: 'platform', key: 'default', buckets_table: 'platform_buckets', files_table: 'platformFile' },
].map((row) => ({
  ...row, buckets_schema: 'storage', files_schema: 'storage', provider: 's3', region: 'us-east-1',
}));

function makeSchema() {
  const pgCodecs: Record<string, unknown> = {};
  const pgRelations: Record<string, unknown> = {};
  for (const row of storageRows) {
    const buckets = {
      name: row.buckets_table,
      extensions: { tags: { storageBuckets: true } },
      attributes: row.scope === 'database' ? { database_id: {} } : {},
    };
    const files = {
      name: row.files_table,
      attributes: { bucket_id: {} },
      extensions: { tags: { storageFiles: true }, pg: { schemaName: 'storage' } },
    };
    pgCodecs[buckets.name] = buckets;
    pgCodecs[files.name] = files;
    pgRelations[files.name] = { bucket: { localAttributes: ['bucket_id'], remoteResource: { codec: buckets } } };
  }
  return buildSchema({
    extends: [defaultPreset],
    plugins: [
      {
        name: 'StorageTestInflection',
        inflection: { add: {
          tableType: (_preset, codec: { name: string }) => codec.name[0].toUpperCase() + codec.name.slice(1),
        } },
      },
      createPresignedUrlPlugin({ credentials: { accessKeyId: 'test', secretAccessKey: 'test' } }),
    ],
  }, { pgRegistry: { pgCodecs, pgRelations } } as GraphileBuild.BuildInput);
}

const siteModule = {
  database_id: databaseId, scope: 'database', storage_key: 'media',
  sites_schema: 'routing-custom', sites_table: 'sites-custom',
};

function makeRequest(siteModules: Record<string, unknown>[], visibleBucket = true) {
  const query = jest.fn(async ({ text }: { text: string; values?: unknown[] }) => {
    if (text.includes('set_config')) return { rows: [] };
    if (text.includes('current_database_id')) return { rows: [{ id: databaseId }] };
    if (text.includes('function_resolution.storage_modules()')) return { rows: storageRows };
    if (text.includes('function_resolution.site_surface_modules()')) return { rows: siteModules };
    if (text.includes('WHERE s.id')) {
      return { rows: visibleBucket ? [{ physical_name: 'test-bucket' }] : [] };
    }
    throw new Error(`Unexpected SQL: ${text}`);
  });
  const withPgClient = jest.fn(async (_settings, cb) =>
    cb({ withTransaction: (work: (tx: { query: typeof query }) => unknown) => work({ query }) }),
  );
  return { query, contextValue: { withPgClient, pgSettings: { role: 'authenticated' } } };
}

const source = (name: string) => `mutation {
  ${name}(input: {siteId: "${siteId}", files: [], checkOnly: true}) { files { logicalKey } }
}`;

describe('site upload from a storage-only schema', () => {
  const schema = makeSchema();
  beforeEach(() => clearStorageModuleCache());
  afterEach(() => clearStorageModuleCache());

  it.each([
    ['uploadSiteFiles', 'database', 'media', 'media_buckets'],
    ['uploadPlatformSiteFiles', 'platform', 'default', 'platform_buckets'],
  ])('resolves %s using the matching configured storage plane', async (name, scope, key, buckets) => {
    expect(schema.getType('Site')).toBeUndefined();
    const { query, contextValue } = makeRequest([{ ...siteModule, scope, storage_key: key }]);
    expect(await grafast({ schema, source: source(name), contextValue })).toEqual({
      data: { [name]: { files: [] } },
    });
    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringContaining(`FROM "routing-custom"."sites-custom" AS s`),
      values: [siteId],
    }));
    expect(query).toHaveBeenCalledWith(expect.objectContaining({
      text: expect.stringMatching(new RegExp(`JOIN storage\\.${buckets} AS b[\\s\\S]*AND b\\.is_public[\\s\\S]*FOR SHARE OF s`)),
    }));
  });

  it.each([
    [],
    [{ ...siteModule, database_id: 'wrong-database' }],
    [{ ...siteModule, scope: 'platform' }],
    [{ ...siteModule, storage_key: 'not-installed' }],
  ].map((modules) => [modules]))('rejects a missing or mismatched surface (%j)', async (modules) => {
    const { query, contextValue } = makeRequest(modules);
    expect(await grafast({ schema, source: source('uploadSiteFiles'), contextValue })).toMatchObject({
      errors: [{ extensions: { code: 'SITE_UPLOAD_NOT_AUTHORIZED' } }],
    });
    expect(query.mock.calls.some(([{ text }]) => text.includes('WHERE s.id'))).toBe(false);
  });

  it('rejects a site with no public bucket visible to the request role', async () => {
    const { contextValue } = makeRequest([siteModule], false);
    expect(await grafast({ schema, source: source('uploadSiteFiles'), contextValue })).toMatchObject({
      errors: [{ extensions: { code: 'SITE_UPLOAD_NOT_AUTHORIZED' } }],
    });
  });
});

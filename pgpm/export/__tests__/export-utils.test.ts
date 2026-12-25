/**
 * Unit tests for export-utils.ts
 * 
 * Validates consistency between META_TABLE_CONFIG, META_TABLE_ORDER,
 * and the queryAndParse calls in both export-meta.ts and export-graphql-meta.ts.
 * Also tests shared utility functions.
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import path from 'path';

import {
  addSupabaseSyncChange,
  DB_REQUIRED_EXTENSIONS,
  getDatabaseExportExtensions,
  makeReplacer,
  META_COMMON_FOOTER,
  META_COMMON_HEADER,
  META_TABLE_CONFIG,
  META_TABLE_ORDER,
  META_TABLE_OVERRIDES,
  normalizeOutdir,
  SERVICE_REQUIRED_EXTENSIONS} from '../src/export-utils';

// =============================================================================
// Config / Order consistency
// =============================================================================

describe('META_TABLE_CONFIG and META_TABLE_ORDER consistency', () => {
  it('every key in META_TABLE_ORDER should exist in META_TABLE_CONFIG', () => {
    const configKeys = new Set(Object.keys(META_TABLE_CONFIG));
    const missingFromConfig: string[] = [];

    for (const tableName of META_TABLE_ORDER) {
      if (!configKeys.has(tableName)) {
        missingFromConfig.push(tableName);
      }
    }

    expect(missingFromConfig).toEqual([]);
  });

  it('every key in META_TABLE_CONFIG should exist in META_TABLE_ORDER (no orphaned configs)', () => {
    const orderSet = new Set<string>(META_TABLE_ORDER as unknown as string[]);
    const configKeys = Object.keys(META_TABLE_CONFIG);
    const missingFromOrder: string[] = [];

    for (const key of configKeys) {
      if (!orderSet.has(key)) {
        missingFromOrder.push(key);
      }
    }

    expect(missingFromOrder).toEqual([]);
  });

  it('META_TABLE_ORDER should not have duplicates', () => {
    const seen = new Set<string>();
    const duplicates: string[] = [];

    for (const name of META_TABLE_ORDER) {
      if (seen.has(name)) {
        duplicates.push(name);
      }
      seen.add(name);
    }

    expect(duplicates).toEqual([]);
  });

  it('every config entry should target a supported export schema', () => {
    const validSchemas = [
      'metaschema_public',
      'metaschema_modules_public',
      'catalog_private',
      'routing_public',
      'apps_public'
    ];

    for (const [key, config] of Object.entries(META_TABLE_CONFIG)) {
      expect(validSchemas).toContain(config.schema);
      expect(config.table).toBeTruthy();
    }
  });

  it('config entries should not carry hardcoded `fields` (fully dynamic discovery)', () => {
    for (const [key, config] of Object.entries(META_TABLE_CONFIG)) {
      expect((config as { fields?: unknown }).fields).toBeUndefined();
    }
  });

  it('typeOverrides should only contain valid FieldType values', () => {
    const validFieldTypes: string[] = ['uuid', 'uuid[]', 'text', 'text[]', 'boolean', 'image', 'upload', 'url', 'jsonb', 'jsonb[]', 'int', 'interval', 'timestamptz'];
    for (const [key, config] of Object.entries(META_TABLE_CONFIG)) {
      if (config.typeOverrides) {
        for (const [fieldName, fieldType] of Object.entries(config.typeOverrides)) {
          expect(validFieldTypes).toContain(fieldType);
        }
      }
    }
  });
});

// =============================================================================
// Cross-flow table parity: export-meta.ts and export-graphql-meta.ts
// must query exactly the same set of tables
// =============================================================================

describe('SQL and GraphQL flow table parity', () => {
  let sqlSource: string;
  let gqlSource: string;

  beforeAll(() => {
    sqlSource = readFileSync(join(__dirname, '../src/export-meta.ts'), 'utf-8');
    gqlSource = readFileSync(join(__dirname, '../src/export-graphql-meta.ts'), 'utf-8');
  });

  it('both flows should iterate the generated manifest via META_TABLE_ORDER', () => {
    expect(sqlSource).toContain('META_TABLE_ORDER');
    expect(gqlSource).toContain('META_TABLE_ORDER');
  });

  it('neither flow should have hardcoded per-table queryAndParse calls', () => {
    expect([...sqlSource.matchAll(/queryAndParse\('(\w+)'/g)]).toEqual([]);
    expect([...gqlSource.matchAll(/queryAndParse\('(\w+)'/g)]).toEqual([]);
  });

  it('every override key should exist in the generated manifest config', () => {
    const configKeys = new Set(Object.keys(META_TABLE_CONFIG));
    const orphaned = Object.keys(META_TABLE_OVERRIDES).filter(k => !configKeys.has(k));
    expect(orphaned).toEqual([]);
  });
});

// =============================================================================
// Shared constants
// =============================================================================

describe('Shared constants', () => {
  it('DB_REQUIRED_EXTENSIONS should include core PostgreSQL extensions', () => {
    const expected = ['plpgsql', 'uuid-ossp', 'citext', 'pgcrypto', 'btree_gin', 'btree_gist', 'postgis', 'hstore', 'vector'];
    for (const ext of expected) {
      expect(DB_REQUIRED_EXTENSIONS).toContain(ext);
    }
  });

  it('SERVICE_REQUIRED_EXTENSIONS should include metaschema dependencies', () => {
    expect(SERVICE_REQUIRED_EXTENSIONS).toContain('plpgsql');
    expect(SERVICE_REQUIRED_EXTENSIONS).toContain('metaschema-schema');
    expect(SERVICE_REQUIRED_EXTENSIONS).toContain('metaschema-modules');
    expect(SERVICE_REQUIRED_EXTENSIONS).not.toContain('services');
  });

  it('META_COMMON_HEADER should set session_replication_role', () => {
    expect(META_COMMON_HEADER).toContain('session_replication_role');
  });

  it('META_COMMON_FOOTER should reset session_replication_role', () => {
    expect(META_COMMON_FOOTER).toContain('session_replication_role');
    expect(META_COMMON_FOOTER).toContain('DEFAULT');
  });
});

describe('application export dependencies', () => {
  const row = (content: string, deploy = 'sql/example') => ({ content, deploy });

  it('uses persisted requirements and adds pg_textsearch only for a BM25 index', async () => {
    const gin = row('CREATE INDEX bm25 ON public.docs USING gin (search_tsv);');
    const bm25 = row('CREATE INDEX docs_idx ON public.docs USING bm25 (body);');
    const requirements = await getDatabaseExportExtensions([gin], ['pgpm-supabase', 'pgpm-supabase', 'pg_textsearch', 'pgpm-pg18-shim']);
    expect(requirements[0]).toBe('pgpm-pg18-shim');
    expect(requirements.filter(dep => dep === 'pgpm-supabase')).toHaveLength(1);
    expect(requirements).not.toContain('pg_textsearch');
    const bm25Requirements = await getDatabaseExportExtensions([bm25], []);
    expect(bm25Requirements).toContain('pg_textsearch');
    expect(bm25Requirements[0]).toBe('pg_textsearch');
  });

  it('adds a reversible signup change only to the package that creates the users table', async () => {
    const users = row('CREATE TABLE "app-abc-users-public".users (id uuid PRIMARY KEY);', 'users/table');
    const unrelated = [row('CREATE TABLE public.users (id uuid PRIMARY KEY);')];
    const application = [users];
    const schemas = [{ schema_name: 'app-abc-users-public', name: 'users_public' }];
    await addSupabaseSyncChange([{ rows: unrelated }, { rows: application }], ['pgpm-supabase'], schemas);
    expect(unrelated).toHaveLength(1);
    expect(application).toHaveLength(2);
    expect(application[1]).toMatchObject({
      deps: [users.deploy, 'pgpm-supabase:schemas/supabase_integration/procedures/sync_users'],
      content: expect.stringContaining('sync_users(\'"app-abc-users-public".users\'::regclass)'),
      verify: expect.stringContaining('supabase_sync_users'),
      revert: expect.stringContaining('DROP TRIGGER supabase_sync_users ON auth.users'),
    });
    const { replacer } = makeReplacer({ schemas, name: 'my_app' });
    expect(replacer(application[1].content)).toContain('sync_users(\'"my_app_users_public".users\'::regclass)');
  });
});

// =============================================================================
// normalizeOutdir
// =============================================================================

describe('normalizeOutdir', () => {
  it('should add trailing separator if missing', () => {
    const result = normalizeOutdir('/some/path');
    expect(result).toBe(`/some/path${path.sep}`);
  });

  it('should not double-add trailing separator', () => {
    const result = normalizeOutdir(`/some/path${path.sep}`);
    expect(result).toBe(`/some/path${path.sep}`);
  });

  it('should handle empty string', () => {
    const result = normalizeOutdir('');
    expect(result).toBe(path.sep);
  });
});

// =============================================================================
// makeReplacer
// =============================================================================

describe('makeReplacer', () => {
  it('should replace schema names with snake_case prefixed versions', () => {
    const { replacer } = makeReplacer({
      schemas: [
        { name: 'public', schema_name: 'pets_public' },
        { name: 'private', schema_name: 'pets_private' }
      ],
      name: 'my-extension'
    });

    expect(replacer('pets_public')).toBe('my_extension_public');
    expect(replacer('pets_private')).toBe('my_extension_private');
  });

  it('should replace the extension name placeholder', () => {
    const { replacer } = makeReplacer({
      schemas: [],
      name: 'my-extension'
    });

    expect(replacer('constructive-extension-name')).toBe('my-extension');
  });

  it('should handle multiple replacements in one string', () => {
    const { replacer } = makeReplacer({
      schemas: [
        { name: 'public', schema_name: 'pets_public' }
      ],
      name: 'my-ext'
    });

    const input = 'SELECT * FROM pets_public.users WHERE constructive-extension-name = true';
    const result = replacer(input);
    expect(result).toContain('my_ext_public');
    expect(result).toContain('my-ext');
    expect(result).not.toContain('pets_public');
    expect(result).not.toContain('constructive-extension-name');
  });

  it('should return empty string for empty/falsy input', () => {
    const { replacer } = makeReplacer({ schemas: [], name: 'test' });
    expect(replacer('')).toBe('');
  });

  it('should use schemaPrefix when provided instead of name for schema replacement', () => {
    const { replacer } = makeReplacer({
      schemas: [
        { name: 'auth_public', schema_name: 'pets_auth_public' }
      ],
      name: 'pets-services',
      schemaPrefix: 'pets'
    });

    // Schema replacement should use the schemaPrefix, not name
    expect(replacer('pets_auth_public')).toBe('pets_auth_public');
  });

  it('should return replace array with correct length', () => {
    const { replace } = makeReplacer({
      schemas: [
        { name: 'public', schema_name: 'pets_public' },
        { name: 'private', schema_name: 'pets_private' }
      ],
      name: 'my-ext'
    });

    // 2 schema replacements + 1 extension name replacement
    expect(replace).toHaveLength(3);
    expect(replace[0][0]).toBeInstanceOf(RegExp);
    expect(typeof replace[0][1]).toBe('string');
  });
});

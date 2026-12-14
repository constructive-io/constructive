/**
 * Multipass introspection equivalence.
 *
 * ConstructivePreset turns on PostGraphile's multipass introspection, which
 * fetches only the catalog entries reachable from the exposed schemas. This
 * test builds each API twice, with multipass and with whole-database
 * (single-pass) introspection, and requires the same outcome: the same schema
 * reachable from the root types, or the same build error. An upstream change
 * that makes multipass miss a type, field or relation fails here.
 *
 * Fixtures: the workspace pgpm modules (the platform schemas) and SQL covering
 * constructs multipass has missed before (graphile/crystal#3288) or that CNC
 * tenant schemas use: enum, domain and composite types reached from schemas
 * with no built-in type, deep type indirection, tagged hidden types,
 * smart-tag-only foreign keys, same-named types in different hidden schemas,
 * `@name`-tagged domains, PostGIS and pgvector columns.
 *
 * The schema builds use their own pool and cannot see uncommitted rows, so the
 * fixtures are committed in `beforeAll`; each test still runs inside the test
 * client's transaction hooks.
 */
import type { GraphileConfig } from 'graphile-config';
import {
  buildSchema,
  getNamedType,
  type GraphQLNamedType,
  type GraphQLSchema,
  type GraphQLType,
  isInputObjectType,
  isInterfaceType,
  isObjectType,
  isUnionType,
  lexicographicSortSchema,
  printType
} from 'graphql';
import path from 'path';
import { pgCache } from 'pg-cache';
import { getConnections, PgTestClient, seed } from 'pgsql-test';

import { buildSchemaSDL } from '../src/build-schema';

jest.setTimeout(600000);

const workspaceRoot = path.resolve(__dirname, '..', '..', '..');

const FIXTURE_SQL = `
CREATE SCHEMA mpe_hidden;
CREATE TYPE mpe_hidden.mood AS ENUM ('calm', 'alert');
CREATE DOMAIN mpe_hidden.mood_domain AS mpe_hidden.mood;
CREATE TYPE mpe_hidden.mood_pair AS (first mpe_hidden.mood, second mpe_hidden.mood);

-- No built-in type is reachable from these schemas (graphile/crystal#3288).
CREATE SCHEMA mpe_fn_enum;
CREATE FUNCTION mpe_fn_enum.marker() RETURNS mpe_hidden.mood
  LANGUAGE sql STABLE AS $$ SELECT 'alert'::mpe_hidden.mood $$;
CREATE SCHEMA mpe_fn_enum_array;
CREATE FUNCTION mpe_fn_enum_array.markers() RETURNS mpe_hidden.mood[]
  LANGUAGE sql STABLE AS $$ SELECT ARRAY['calm', 'alert']::mpe_hidden.mood[] $$;
CREATE SCHEMA mpe_fn_domain;
CREATE FUNCTION mpe_fn_domain.marker() RETURNS mpe_hidden.mood_domain
  LANGUAGE sql STABLE AS $$ SELECT 'calm'::mpe_hidden.mood_domain $$;
CREATE SCHEMA mpe_fn_composite;
CREATE FUNCTION mpe_fn_composite.pair() RETURNS mpe_hidden.mood_pair
  LANGUAGE sql STABLE AS $$ SELECT ROW('calm', 'alert')::mpe_hidden.mood_pair $$;
CREATE SCHEMA mpe_tbl_enum;
CREATE TABLE mpe_tbl_enum.feelings (mood mpe_hidden.mood PRIMARY KEY);

-- Several levels of type indirection behind one function.
CREATE SCHEMA mpe_deep_types;
CREATE TYPE mpe_deep_types.level AS ENUM ('low', 'high');
CREATE DOMAIN mpe_deep_types.level_list AS mpe_deep_types.level[];
CREATE TYPE mpe_deep_types.inner_t AS
  (lvl mpe_deep_types.level, lvls mpe_deep_types.level_list, n integer);
CREATE TYPE mpe_deep_types.outer_t AS
  (inner_v mpe_deep_types.inner_t, inners mpe_deep_types.inner_t[], note text);
CREATE SCHEMA mpe_deep;
CREATE FUNCTION mpe_deep.echo_outer(value mpe_deep_types.outer_t) RETURNS mpe_deep_types.outer_t
  LANGUAGE sql IMMUTABLE AS $$ SELECT value $$;

-- A hidden type with smart-comment metadata, reached through a column and a function.
CREATE SCHEMA mpe_shared;
CREATE TYPE mpe_shared.tone AS ENUM ('soft', 'loud');
COMMENT ON TYPE mpe_shared.tone IS E'@name voice_tone\\nTone of a voice';
CREATE SCHEMA mpe_tone;
CREATE TABLE mpe_tone.voices (id integer PRIMARY KEY, tone mpe_shared.tone NOT NULL);
CREATE FUNCTION mpe_tone.pick_tone(hint text) RETURNS mpe_shared.tone
  LANGUAGE sql STABLE AS $$ SELECT (CASE WHEN hint = 'quiet' THEN 'soft' ELSE 'loud' END)::mpe_shared.tone $$;

-- References that exist only as smart tags (no SQL dependency).
CREATE SCHEMA mpe_tag_hidden;
CREATE TABLE mpe_tag_hidden.priority (value text PRIMARY KEY, description text);
COMMENT ON TABLE mpe_tag_hidden.priority IS E'@enum\\nTicket priority';
INSERT INTO mpe_tag_hidden.priority VALUES ('normal', 'Normal'), ('urgent', 'Urgent');
CREATE TABLE mpe_tag_hidden.owner (id integer PRIMARY KEY, name text NOT NULL);
CREATE SCHEMA mpe_tag;
CREATE TABLE mpe_tag.tickets (id integer PRIMARY KEY, priority text NOT NULL);
COMMENT ON TABLE mpe_tag.tickets IS E'@foreignKey (priority) references mpe_tag_hidden.priority (value)';
CREATE TABLE mpe_tag.notes (id integer PRIMARY KEY, owner_id integer NOT NULL);
COMMENT ON TABLE mpe_tag.notes IS E'@foreignKey (owner_id) references mpe_tag_hidden.owner (id)';

-- Same-named types in two hidden schemas, one per API.
CREATE SCHEMA mpe_iso_ta;
CREATE TYPE mpe_iso_ta.status AS ENUM ('open', 'closed');
CREATE SCHEMA mpe_iso_tb;
CREATE TYPE mpe_iso_tb.status AS ENUM ('draft', 'published', 'archived');
CREATE SCHEMA mpe_iso_a;
CREATE TABLE mpe_iso_a.items (id integer PRIMARY KEY, status mpe_iso_ta.status NOT NULL);
CREATE SCHEMA mpe_iso_b;
CREATE TABLE mpe_iso_b.items (id integer PRIMARY KEY, status mpe_iso_tb.status NOT NULL);

-- A tenant-style schema: @name-tagged domain from a hidden schema, PostGIS and
-- pgvector columns (the extensions are installed by the workspace modules).
CREATE DOMAIN mpe_hidden.contact_email AS text CHECK (VALUE ~ '@');
COMMENT ON DOMAIN mpe_hidden.contact_email IS E'@name mpeInternalTypeEmail';
CREATE SCHEMA mpe_ext;
CREATE TABLE mpe_ext.places (
  id integer PRIMARY KEY,
  contact mpe_hidden.contact_email,
  location geometry(Point, 4326),
  embedding vector(3)
);
CREATE FUNCTION mpe_ext.place_contact(place_id integer) RETURNS mpe_hidden.contact_email
  LANGUAGE sql STABLE AS $$ SELECT contact FROM mpe_ext.places WHERE id = place_id $$;
`;

const FIXTURE_APIS = [
  'mpe_fn_enum',
  'mpe_fn_enum_array',
  'mpe_fn_domain',
  'mpe_fn_composite',
  'mpe_tbl_enum',
  'mpe_deep',
  'mpe_tone',
  'mpe_tag',
  'mpe_iso_a',
  'mpe_iso_b',
  'mpe_ext'
];

/** Names of the types reachable from the root types and directives. */
const reachableTypeNames = (schema: GraphQLSchema): string[] => {
  const seen = new Map<string, GraphQLNamedType>();
  const pending: GraphQLNamedType[] = [];
  const visit = (type: GraphQLType | null | undefined): void => {
    if (!type) return;
    const named = getNamedType(type);
    if (seen.has(named.name)) return;
    seen.set(named.name, named);
    pending.push(named);
  };
  visit(schema.getQueryType());
  visit(schema.getMutationType());
  visit(schema.getSubscriptionType());
  for (const directive of schema.getDirectives()) {
    for (const arg of directive.args) visit(arg.type);
  }
  while (pending.length > 0) {
    const type = pending.pop()!;
    if (isObjectType(type) || isInterfaceType(type)) {
      for (const field of Object.values(type.getFields())) {
        visit(field.type);
        for (const arg of field.args) visit(arg.type);
      }
      for (const iface of type.getInterfaces()) visit(iface);
    }
    if (isInterfaceType(type) || isUnionType(type)) {
      for (const possible of schema.getPossibleTypes(type)) visit(possible);
    }
    if (isInputObjectType(type)) {
      for (const field of Object.values(type.getFields())) visit(field.type);
    }
  }
  return [...seen.keys()].sort();
};

/**
 * The printed definition of every reachable type. Whole-database introspection
 * can also emit types that no field references (for example PostGIS geometry
 * subtypes in an extension schema); those are not part of the API and are
 * ignored.
 */
const reachableTypes = (sdl: string): Map<string, string> => {
  const schema = lexicographicSortSchema(buildSchema(sdl));
  return new Map(
    reachableTypeNames(schema).map((name) => [name, printType(schema.getType(name)!)])
  );
};

type Outcome = { types: Map<string, string>; classes: number } | { error: string };

let pg: PgTestClient;
let teardown: () => Promise<void>;
let database: string;
let platformApis: string[];

/** Builds one API and records how many classes the introspection returned. */
const build = async (schemas: string[], multipass: boolean): Promise<Outcome> => {
  let classes = -1;
  const countClasses: GraphileConfig.Plugin = {
    name: 'MultipassEquivalenceClassCountPlugin',
    version: '0.0.0',
    gather: {
      hooks: {
        pgIntrospection_introspection(_info, event) {
          classes = event.introspection.classes.length;
        }
      }
    }
  };
  try {
    const sdl = await buildSchemaSDL({
      database,
      schemas,
      graphile: {
        plugins: [countClasses],
        ...(multipass ? {} : { gather: { pgMultipassIntrospection: false } })
      }
    });
    return { types: reachableTypes(sdl), classes };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
};

beforeAll(async () => {
  ({ pg, teardown } = await getConnections({}, [seed.pgpm(workspaceRoot)]));
  database = pg.config.database;

  const listed = await pg.query<{ nspname: string }>(`
    SELECT nspname FROM pg_catalog.pg_namespace
    WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema'
    ORDER BY nspname
  `);
  platformApis = listed.rows.map((row) => row.nspname);

  await pg.query(FIXTURE_SQL);
});

beforeEach(async () => {
  await pg.beforeEach();
});

afterEach(async () => {
  await pg.afterEach();
});

afterAll(async () => {
  // Release the pg-cache pool created by buildSchemaSDL before the ephemeral
  // database is dropped.
  pgCache.delete(database);
  await pgCache.waitForDisposals();
  await teardown();
});

/**
 * Describes how the multipass build of an API differs from the whole-database
 * build, or returns null when both give the same outcome.
 */
const compareModes = async (schemas: string[]): Promise<object | null> => {
  const api = schemas.join(',');
  const multipass = await build(schemas, true);
  const stock = await build(schemas, false);
  if ('error' in stock || 'error' in multipass) {
    // A schema that cannot be built must fail the same way in both modes.
    const same =
      'error' in stock && 'error' in multipass && stock.error === multipass.error;
    return same
      ? null
      : {
        api,
        multipass: 'error' in multipass ? multipass.error : 'built',
        stock: 'error' in stock ? stock.error : 'built'
      };
  }
  const names = new Set([...multipass.types.keys(), ...stock.types.keys()]);
  const onlyStock = [...names].filter((name) => !multipass.types.has(name));
  const onlyMultipass = [...names].filter((name) => !stock.types.has(name));
  const changed = [...names].filter(
    (name) =>
      multipass.types.has(name) &&
      stock.types.has(name) &&
      multipass.types.get(name) !== stock.types.get(name)
  );
  // ConstructivePreset's default really is multipass: it introspects fewer
  // classes than the whole database (none at all for a function-only API).
  const multipassIntrospected =
    multipass.classes >= 0 && multipass.classes < stock.classes;
  if (onlyStock.length || onlyMultipass.length || changed.length || !multipassIntrospected) {
    return {
      api,
      onlyStock,
      onlyMultipass,
      changed,
      classes: { multipass: multipass.classes, stock: stock.classes }
    };
  }
  return null;
};

describe('multipass introspection equivalence', () => {
  it('covers the workspace pgpm modules', () => {
    expect(platformApis).toEqual(
      expect.arrayContaining(['ctx', 'jwt_public', 'metaschema_public', 'routing_public'])
    );
  });

  it('builds every platform schema the same way with and without multipass', async () => {
    const differences: object[] = [];
    for (const schema of platformApis) {
      const difference = await compareModes([schema]);
      if (difference) differences.push(difference);
    }
    expect(differences).toEqual([]);
  });

  it.each(FIXTURE_APIS)('builds %s the same way with and without multipass', async (schema) => {
    expect(await compareModes([schema])).toBeNull();
  });

  it('keeps fields that reach no built-in type (graphile/crystal#3288)', async () => {
    const outcome = await build(['mpe_fn_enum'], true);
    expect('types' in outcome && outcome.types.get('Query')).toContain('marker: Mood');
  });
});

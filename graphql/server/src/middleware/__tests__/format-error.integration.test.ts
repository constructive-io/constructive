/**
 * A delete that matches no row the caller may delete, run through PostGraphile
 * against PostgreSQL: the row is not there, or row-level security keeps it from
 * the caller. formatError must answer both as NOT_FOUND. This pins the
 * @dataplan/pg error formatError recognises, so an upgrade that rewords it
 * fails here instead of masking the answer again.
 */
import { execute, hookArgs } from 'grafast';
import { type GraphQLError, parse, validate } from 'graphql';
import { getConnections, seed } from 'pgsql-test';
import { postgraphile } from 'postgraphile';
import { makePgService } from 'postgraphile/adaptors/pg';
import { PostGraphileAmberPreset } from 'postgraphile/presets/amber';

import { formatError } from '../format-error';

const SETUP = `
  CREATE SCHEMA app_public;
  CREATE TABLE app_public.notes (id int PRIMARY KEY, hidden boolean NOT NULL);
  INSERT INTO app_public.notes VALUES (1, false), (2, true);
  ALTER TABLE app_public.notes ENABLE ROW LEVEL SECURITY;
  CREATE POLICY notes_visible ON app_public.notes TO anonymous USING (NOT hidden);
  GRANT USAGE ON SCHEMA app_public TO anonymous;
  GRANT SELECT, DELETE ON app_public.notes TO anonymous;
`;

const DELETE_NOTE = 'mutation($id: Int!) { deleteNoteByRowId(input: { rowId: $id }) { note { rowId } } }';

describe('formatError on a delete that matches no row (PostgreSQL)', () => {
  let teardown: () => Promise<void>;
  let pgl: ReturnType<typeof postgraphile>;

  beforeAll(async () => {
    let manager: Awaited<ReturnType<typeof getConnections>>['manager'];
    let pg: Awaited<ReturnType<typeof getConnections>>['pg'];
    ({ pg, teardown, manager } = await getConnections({}, [
      seed.fn(async ({ pg: client }) => {
        await client.query(SETUP);
      })
    ]));
    pgl = postgraphile({
      extends: [PostGraphileAmberPreset],
      disablePlugins: ['NodePlugin'],
      pgServices: [makePgService({ pool: manager.getPool(pg.config), schemas: ['app_public'] })],
      grafast: { context: () => ({ pgSettings: { role: 'anonymous' } }) }
    });
  });

  afterAll(async () => {
    await pgl?.release();
    await teardown();
  });

  /** What a delete of note `id` answers: its data, and each error as raised and as the client receives it. */
  const deleteNote = async (id: number) => {
    const { schema, resolvedPreset } = await pgl.getSchemaResult();
    const document = parse(DELETE_NOTE);
    expect(validate(schema, document)).toEqual([]);
    const args = await hookArgs({ schema, document, variableValues: { id }, resolvedPreset, requestContext: {} });
    const result = await execute(args);
    if (Symbol.asyncIterator in result) throw new Error('expected a single result');
    return {
      data: result.data,
      errors: (result.errors ?? []).map((error: GraphQLError) => ({ raw: error.message, formatted: formatError(error) }))
    };
  };

  it.each([
    ['is not there', 3],
    ['row-level security keeps from the caller', 2]
  ])('answers NOT_FOUND for a row that %s', async (_, id) => {
    const { data, errors } = await deleteNote(id);

    expect(data).toEqual({ deleteNoteByRowId: null });
    expect(errors).toEqual([{
      raw: "No values were deleted in collection 'notes' because no values you can delete were found matching these criteria.",
      formatted: {
        message: 'Not found.',
        locations: [{ line: 1, column: 23 }],
        path: ['deleteNoteByRowId'],
        extensions: { code: 'NOT_FOUND', class: 'public' }
      }
    }]);
  });

  it('deletes a row the caller may delete', async () => {
    const { data, errors } = await deleteNote(1);

    expect(errors).toEqual([]);
    expect(data).toEqual({ deleteNoteByRowId: { note: { rowId: 1 } } });
  });
});

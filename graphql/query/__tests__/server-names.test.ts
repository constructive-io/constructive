import { type FieldNode, type OperationDefinitionNode, parse } from 'graphql';

import { buildPostGraphileCreate, buildPostGraphileUpdate } from '../src/generators/mutations';
import { toPatchFieldName } from '../src/generators/naming-helpers';
import { buildFindOne, buildSelect } from '../src/generators/select';
import type { Table, TableInflection, TableQueryNames } from '../src/types/schema';

const operationOf = (document: string) => parse(document).definitions[0] as OperationDefinitionNode;
const rootOf = (document: string) => (operationOf(document).selectionSet.selections[0] as FieldNode);
const recordFieldOf = (document: string) =>
  rootOf(document).selectionSet!.selections.map((selection) => (selection as FieldNode).name.value).filter((name) => name !== 'clientMutationId');

const table = (name: string, query: Partial<TableQueryNames>, inflection?: Partial<TableInflection>): Table => ({
  name,
  fields: [{ name: 'id', type: { gqlType: 'UUID', isArray: false } }, { name: 'label', type: { gqlType: 'String', isArray: false } }],
  relations: { belongsTo: [], hasOne: [], hasMany: [], manyToMany: [] },
  query: { all: '', one: null, create: null, update: null, delete: null, ...query },
  ...(inflection ? { inflection: inflection as TableInflection } : {}),
});

// Tables s3fabcde and s3_fabcde share the type name S3Fabcde: the type puts a capital after the digit, and each root
// list keeps the casing of its own SQL name. The app API names no single-row root field.
const S3FABCDE = table('S3Fabcde', { all: 's3fabcdes', create: 'createS3Fabcde', update: 'updateS3Fabcde' });
const S3_FABCDE = table('S3Fabcde', { all: 's3Fabcdes', create: 'createS3Fabcde', update: 'updateS3Fabcde' });
const TABLE1 = table('Table1', { all: 'table1s' });
// Root fields named in a way the type name does not give: the classic list name, and a single row read by a unique key.
const THING = table('Thing', { all: 'allThings', one: 'thingByKey', create: 'createThing', update: 'updateThing' });

describe('the names a document uses for a table', () => {
  it.each([
    ['s3fabcde', S3FABCDE, 's3fabcdes'],
    ['s3_fabcde', S3_FABCDE, 's3Fabcdes'],
    ['table1, with the digit at the end', TABLE1, 'table1s'],
  ])('reads %s through the root list the server names', (_name, read, all) => {
    expect(rootOf(buildSelect(read, []).toString()).name.value).toBe(all);
  });

  it('reads one row through the root field the server names even where it differs from the guess only in casing', () => {
    expect(rootOf(buildFindOne(table('DeliveryZone', { all: 'deliveryzones', one: 'deliveryzone' })).toString()).name.value).toBe('deliveryzone');
  });

  it('names the record field of a create or update, its patch and the order type after the type name, not after a root field', () => {
    const select = buildSelect(THING, [], { orderBy: [{ field: 'id', direction: 'asc' }] }).toString();

    expect(recordFieldOf(buildPostGraphileCreate(THING, []).toString())).toEqual(['thing']);
    expect(recordFieldOf(buildPostGraphileUpdate(THING, []).toString())).toEqual(['thing']);
    expect(toPatchFieldName(THING.name, THING)).toBe('thingPatch');
    expect(select).toContain('$orderBy: [ThingsOrderBy!]');
  });

  it('reads the root list the server names even where it differs from the guess only in casing', () => {
    expect(rootOf(buildSelect(table('DeliveryZone', { all: 'deliveryzones' }), []).toString()).name.value).toBe('deliveryzones');
  });

  it('guesses the root list from the type name when the server names none, and not from an inflection fallback', () => {
    const unnamed = table('DeliveryZone', { all: '' }, { allRows: 'allDeliveryZones' });

    expect(rootOf(buildSelect(unnamed, []).toString()).name.value).toBe('deliveryZones');
  });
});

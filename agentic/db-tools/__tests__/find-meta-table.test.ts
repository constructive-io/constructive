import { findMetaTable, type RawMetaTable } from '../src/records/meta';

// People are stored in the SQL table "records"; the GraphQL type Record is stored in "record_entries".
const PERSON: RawMetaTable = { name: 'Person', tableName: 'records', query: { all: 'people', one: 'person' } };
const RECORD: RawMetaTable = { name: 'Record', tableName: 'record_entries', query: { all: 'records', one: 'record' } };

describe('findMetaTable', () => {
  it.each([
    [[PERSON, RECORD]],
    [[RECORD, PERSON]],
  ])('gives a GraphQL name to its own table before an SQL name of another table claims it', (tables) => {
    expect(findMetaTable(tables, 'Record')).toBe(RECORD);
    expect(findMetaTable(tables, 'record_entries')).toBe(RECORD);
    expect(findMetaTable(tables, 'people')).toBe(PERSON);
  });
});

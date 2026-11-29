import { buildPostGraphileDelete, buildPostGraphileUpdate } from '../src/generators/mutations';
import { generateIntrospectionSchema } from '../src/generators/select';
import type { Table } from '../src/types/schema';

const CODE = { name: 'code', type: { gqlType: 'String', isArray: false } };

// A table keyed by "code": PostGraphile names its mutations updateParcelByCode and deleteParcelByCode.
const PARCEL: Table = {
  name: 'Parcel',
  fields: [CODE],
  relations: { belongsTo: [], hasOne: [], hasMany: [], manyToMany: [] },
  query: { all: 'parcels', one: 'parcel', create: 'createParcel', update: 'updateParcelByCode', delete: 'deleteParcelByCode' },
  constraints: { primaryKey: [{ name: 'parcels_pkey', fields: [CODE] }], foreignKey: [], unique: [] },
};

describe('mutation input types', () => {
  it('declares the input type that the update and delete mutations the server reported take', () => {
    expect(buildPostGraphileUpdate(PARCEL, [PARCEL]).toString()).toContain('$input: UpdateParcelByCodeInput!');
    expect(buildPostGraphileDelete(PARCEL, [PARCEL]).toString()).toContain('$input: DeleteParcelByCodeInput!');
  });

  it('gives the delete input the primary key the table is keyed by', () => {
    const { input } = generateIntrospectionSchema([PARCEL]).deleteParcelByCode.properties;

    expect(input.type).toBe('DeleteParcelByCodeInput');
    expect(input.properties).toEqual({ code: { name: 'code', type: 'String', isNotNull: true, isArray: false, isArrayNotNull: false } });
  });

  it('keeps a list-typed key column a list in the delete input', () => {
    const tags = { name: 'tags', type: { gqlType: 'String', isArray: true } };
    const table: Table = { ...PARCEL, fields: [tags], constraints: { primaryKey: [{ name: 'parcels_pkey', fields: [tags] }], foreignKey: [], unique: [] } };
    const { input } = generateIntrospectionSchema([table]).deleteParcelByCode.properties;

    expect(input.properties.tags.isArray).toBe(true);
  });
});

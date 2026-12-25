import { TableModelError } from '@constructive-io/data';
import { buildSchema, graphql } from 'graphql';

import { GraphQLClient } from '../src/graphql-client';

const schema = buildSchema(`
  scalar UUID
  type Interval { seconds: Float minutes: Int hours: Int days: Int months: Int years: Int }
  input UUIDFilter { equalTo: UUID in: [UUID!] }
  input ThingFilter { databaseId: UUIDFilter and: [ThingFilter!] }
  enum ThingOrderBy { ID_ASC ID_DESC }
  type Thing { id: UUID! databaseId: UUID ttl: Interval }
  type PageInfo { hasNextPage: Boolean! hasPreviousPage: Boolean! startCursor: String endCursor: String }
  type ThingConnection { nodes: [Thing!]! totalCount: Int! pageInfo: PageInfo! }
  type Query { things(first: Int, offset: Int, after: String, where: ThingFilter, orderBy: [ThingOrderBy!]): ThingConnection }
`);

const meta: Record<string, unknown> = {
  _meta: {
    tables: [{
      name: 'Thing',
      schemaName: 'metaschema_public',
      query: { all: 'things', one: null, create: null, update: null, delete: null },
      fields: ['id', 'databaseId', 'ttl'].map((name) => ({
        name,
        isPrimaryKey: name === 'id',
        type: { pgType: name === 'ttl' ? 'interval' : 'uuid', gqlType: name === 'ttl' ? 'Interval' : 'UUID', isArray: false }
      })),
      inflection: { tableType: 'Thing', connection: 'ThingConnection', filterType: 'ThingFilter', orderByType: 'ThingOrderBy' }
    }]
  }
};

const rows = [1, 2].map((n) => ({ id: `id-${n}`, databaseId: 'db', ttl: { seconds: n, minutes: 0, hours: 0, days: 0, months: 0, years: 0 } }));

const serve = () => {
  const client = new GraphQLClient({ endpoint: 'http://mock' });
  const lists: Array<Record<string, unknown>> = [];
  const query = jest.spyOn(client, 'query').mockImplementation(async (source, variables) => {
    if (source.includes('query ConstructiveMeta {')) return meta as never;
    const result = await graphql({
      schema,
      source,
      variableValues: variables,
      rootValue: {
        things: (args: { after?: string }) => {
          lists.push(args);
          const index = args.after ? 1 : 0;
          return { nodes: [rows[index]], totalCount: 2, pageInfo: { hasNextPage: index === 0, hasPreviousPage: index === 1, startCursor: null as string | null, endCursor: 'next' } };
        }
      }
    });
    if (result.errors) throw new Error(result.errors.map((error) => error.message).join('; '));
    return JSON.parse(JSON.stringify(result.data)) as never;
  });
  return { client, query, lists };
};

describe('GraphQLClient table reads', () => {
  it('reads every page of a table with the filter and order of its model, reading _meta once', async () => {
    const { client, query, lists } = serve();
    const table = await client.describeTable('metaschema_public', 'Thing');
    await client.describeTable('metaschema_public', 'Thing');

    const found = await client.fetchAllNodes(table, { condition: { databaseId: 'db' }, pageSize: 1 });

    expect(found).toEqual(rows);
    expect(lists).toEqual([
      expect.objectContaining({ first: 1, where: { databaseId: { equalTo: 'db' } }, orderBy: ['ID_ASC'] }),
      expect.objectContaining({ after: 'next' })
    ]);
    expect(query.mock.calls.filter(([source]) => source.includes('query ConstructiveMeta {'))).toHaveLength(1);
  });

  it('matches any value of a list', async () => {
    const { client, lists } = serve();
    const table = await client.describeTable('metaschema_public', 'Thing');

    await client.fetchAllNodes(table, { condition: { databaseId: ['a', 'b'] } });

    expect(lists[0]).toMatchObject({ where: { databaseId: { in: ['a', 'b'] } } });
  });

  it('refuses a table of another schema and a filter the table does not have', async () => {
    const { client } = serve();
    await expect(client.describeTable('routing_public', 'Thing')).rejects.toMatchObject({ code: 'TABLE_NOT_FOUND' });

    const table = await client.describeTable('metaschema_public', 'Thing');
    await expect(client.fetchAllNodes(table, { condition: { domainId: ['a'] } })).rejects.toBeInstanceOf(TableModelError);
  });

  it('leaves out of _meta what an older server does not have', async () => {
    const client = new GraphQLClient({ endpoint: 'http://mock' });
    const sent: string[] = [];
    jest.spyOn(client, 'query').mockImplementation(async (source) => {
      sent.push(source);
      if (source.includes('query ConstructiveMetaContract')) {
        return { queryType: { name: 'Query' }, metaTable: { name: 'MetaTable', fields: [{ name: 'name' }, { name: 'fields' }] } } as never;
      }
      return { _meta: { tables: [] } } as never;
    });

    await expect(client.describeTable('metaschema_public', 'Database')).rejects.toMatchObject({ code: 'TABLE_NOT_FOUND' });

    expect(sent[1]).toContain('name');
    expect(sent[1]).not.toMatch(/\bscope\b/);
  });
});

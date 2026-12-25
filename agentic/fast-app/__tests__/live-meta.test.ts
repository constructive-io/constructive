import { META_CONTRACT_REQUIREMENTS } from '@constructive-io/data';

import { fetchLiveMeta, resolveLiveMetaQuery } from '../src/meta/live-meta';

const endpoint = (name: string) => `https://${name}.example.test/graphql`;
const fields = (...names: string[]) => names.map((name) => ({ name }));
const contract = () => Object.fromEntries(Object.entries(META_CONTRACT_REQUIREMENTS).map(
  ([alias, { typeName, fields: names }]) => [alias, { name: typeName, fields: fields(...names) }],
));

afterEach(() => jest.restoreAllMocks());

it('probes once and reads live metadata using each caller’s token and the served capabilities', async () => {
  const probe = contract();
  probe.metaTable.fields.push(...fields('tableName'));
  probe.metaField.fields.push(...fields('columnName', 'file'));
  const table = { name: 'Post', tableName: 'posts', scope: { scope: 'database' } };
  const fetch = jest.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ data: { ...probe, metaFileField: { name: 'MetaFileField', fields: fields('kind') } } }))
    .mockResolvedValueOnce(Response.json({ data: { _meta: { tables: [table] } } }))
    .mockResolvedValueOnce(Response.json({ data: { _meta: { tables: [] } } }));

  await expect(fetchLiveMeta(endpoint('capabilities'), 'first')).resolves.toEqual([table]);
  await expect(fetchLiveMeta(endpoint('capabilities'), 'second')).resolves.toEqual([]);
  expect(fetch.mock.calls.map(([, request]) => request?.headers)).toEqual([
    expect.objectContaining({ authorization: 'Bearer first' }),
    expect.objectContaining({ authorization: 'Bearer first' }),
    expect.objectContaining({ authorization: 'Bearer second' }),
  ]);
  const queries: string[] = fetch.mock.calls.map(([, request]) => JSON.parse(String(request?.body)).query);
  expect(queries[0]).toContain('query ConstructiveMetaContract');
  expect(queries[1]).toContain('query ConstructiveMeta ');
  expect(queries[1]).toContain('tableName');
  expect(queries[1]).toContain('columnName');
  expect(queries[1]).toMatch(/file\s*\{\s*kind\s*\}/);
  expect(queries[1]).not.toContain('isJunction');
  expect(queries[2]).toBe(queries[1]);
});

it('rejects an incompatible endpoint and retries the failed probe the next time', async () => {
  const incomplete = contract();
  incomplete.metaTable.fields = fields('name');
  const execute = jest.fn()
    .mockResolvedValueOnce({ data: incomplete })
    .mockResolvedValueOnce({ data: contract() });
  const url = endpoint('incompatible');
  await expect(resolveLiveMetaQuery(url, execute)).rejects.toThrow(/must be upgraded.*MetaTable/);
  await expect(resolveLiveMetaQuery(url, execute)).resolves.toContain('query ConstructiveMeta ');
  expect(execute).toHaveBeenCalledTimes(2);
});

it('does not load metadata when the endpoint has no _meta contract', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ data: {} }));
  await expect(fetchLiveMeta(endpoint('unavailable'))).rejects.toThrow(/does not serve a Constructive/);
  expect(fetch).toHaveBeenCalledTimes(1);
});

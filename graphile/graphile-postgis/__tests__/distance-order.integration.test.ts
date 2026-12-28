import { ConnectionFilterPreset } from 'graphile-connection-filter';
import { getConnections, seed } from 'graphile-test';
import { join } from 'path';

import { GraphilePostgisPreset } from '../src/preset';

describe('PostGIS distance ordering', () => {
  let connections: Awaited<ReturnType<typeof getConnections>>;
  const point = { type: 'Point', coordinates: [0, 0] };

  beforeAll(async () => {
    connections = await getConnections({
      schemas: ['knn_test'],
      preset: {
        extends: [ConnectionFilterPreset(), GraphilePostgisPreset],
        schema: { connectionFilterArgumentName: 'filter' },
      },
      useRoot: true,
      authRole: 'postgres',
    }, [seed.sqlfile([join(__dirname, 'distance-order.sql')])]);
  }, 30000);

  beforeEach(async () => {
    await connections.db.beforeEach();
  });

  afterEach(async () => {
    await connections?.db.afterEach();
  });

  afterAll(async () => {
    await connections?.teardown();
  });

  it.each([
    ['geom: { near: $point }', 'GEOM_DISTANCE_ASC, PRIMARY_KEY_DESC', [3, 2, 1]],
    ['geom: { near: $point }', 'PRIMARY_KEY_ASC, GEOM_DISTANCE_DESC', [1, 2, 3]],
    ['geom: { withinDistance: { point: $point, distance: 2 } }', 'GEOM_DISTANCE_ASC, PRIMARY_KEY_ASC', [2, 3]],
    ['geog: { near: $point }', 'GEOG_DISTANCE_DESC, PRIMARY_KEY_DESC', [1, 3, 2]],
    ['and: [{geom: { near: $point }}, {rowId: { greaterThan: 1 }}]', 'GEOM_DISTANCE_ASC, PRIMARY_KEY_DESC', [3, 2]],
    ['and: [{geom: { near: $point }}, {geom: { withinDistance: { point: { type: "Point", coordinates: [3, 0] }, distance: 3 } }}]', 'GEOM_DISTANCE_ASC', [2, 1]],
    ['and: [{geom: { withinDistance: { point: { type: "Point", coordinates: [3, 0] }, distance: 3 } }}, {geom: { near: $point }}]', 'GEOM_DISTANCE_ASC', [2, 1]],
  ])('executes %s ordered by %s', async (filter, orderBy, ids) => {
    const result = await connections.query(`
      query($point: GeoJSON!) {
        allPlaces(filter: { ${filter} }, orderBy: [${orderBy}]) {
          nodes { id: rowId }
        }
      }
    `, { point });
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ allPlaces: { nodes: ids.map((id) => ({ id })) } });
  });

  it.each([['ASC', [2, 1]], ['DESC', [1, 2]]])('keeps the existing column order in %s', async (direction, ids) => {
    const result = await connections.query(`
      { allMarkers(orderBy: GEOM_DISTANCE_${direction}) { nodes { rowId } } }
    `);
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ allMarkers: { nodes: ids.map((rowId) => ({ rowId })) } });
  });

  it('pages through ties with a variable order list', async () => {
    type Page = { allPlaces: { nodes: { rowId: number }[]; pageInfo: { endCursor: string } } };
    const query = `
      query($point: GeoJSON!, $order: [PlaceOrderBy!], $after: Cursor) {
        allPlaces(filter: { geom: { near: $point } }, orderBy: $order, first: 1, after: $after) {
          nodes { rowId }
          pageInfo { endCursor }
        }
      }
    `;
    const order = ['GEOM_DISTANCE_ASC', 'PRIMARY_KEY_DESC'];
    const first = await connections.query<Page>(query, { point, order });
    expect(first.errors).toBeUndefined();
    expect(first.data?.allPlaces.nodes).toEqual([{ rowId: 3 }]);
    const second = await connections.query<Page>(query, {
      point, order, after: first.data?.allPlaces.pageInfo.endCursor,
    });
    expect(second.errors).toBeUndefined();
    expect(second.data?.allPlaces.nodes).toEqual([{ rowId: 2 }]);
  });

  it.each([
    '',
    'filter: { rowId: { equalTo: 1 } }',
    'filter: { geog: { near: { type: "Point", coordinates: [0, 0] } } }',
  ])('requires a reference on the ordered column (%s)', async (filter) => {
    const result = await connections.query(`
      { allPlaces(${filter} orderBy: GEOM_DISTANCE_ASC) { nodes { id: rowId } } }
    `);
    expect(result.errors?.[0]).toMatchObject({
      message: expect.stringContaining('filter.geom.near'),
      extensions: { code: 'BAD_USER_INPUT' },
    });
  });

  it('filters projected geometry and joins spatial relations outside search_path', async () => {
    const result = await connections.query(`
      query($point: GeoJSON!) {
        allPlaces(filter: {
          geom: { intersects: $point, bboxIntersects2D: $point, bboxIntersectsND: $point }
          matchingBounds: { some: { rowId: { equalTo: 1 } } }
          matchingBoundsNd: { some: { rowId: { equalTo: 1 } } }
        }) {
          nodes { id: rowId }
        }
      }
    `, { point: { type: 'Point', coordinates: [1, 0] } });
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ allPlaces: { nodes: [{ id: 2 }] } });
  });

  it.each([[2, [1]], [3, []]])('joins from a spatial domain to a spatial column (place %i)', async (id, ids) => {
    const result = await connections.query(`
      { allBoundaries(filter: {matchingPlaces: {some: {rowId: {equalTo: ${id}}}}}) { nodes { rowId } } }
    `);
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ allBoundaries: { nodes: ids.map((rowId) => ({ rowId })) } });
  });
});

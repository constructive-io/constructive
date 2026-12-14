import { resolve } from 'node:path';

import {
  compileNeighborhood,
  InvalidNeighborhoodError,
  MAX_NODES,
  NeighborhoodRequest,
  NeighborhoodRow,
  toJsonLd,
  WORKS_FOR,
} from '@constructive-io/semantic-graph';
import { getConnections, PgTestClient, seed } from 'pgsql-test';

const alice = 'urn:crm:atlas:person:alice';
const devon = 'urn:crm:atlas:person:devon';
const fieldwork = 'urn:crm:atlas:org:fieldwork';
const secretLab = 'urn:crm:atlas:org:lab';
const request: NeighborhoodRequest = { root: alice, depth: 2, direction: 'both', predicate: WORKS_FOR };

describe('semantic graph compiler', () => {
  it('preserves the resource ID, binds all values, and recognizes the explicit vocabulary alias', () => {
    const query = compileNeighborhood({ ...request, predicate: 'https://schema.org/worksFor' });
    expect(query.text).not.toContain(alice);
    expect(query.values).toEqual([alice, 2, 'both', WORKS_FOR, MAX_NODES]);
  });

  it.each<Partial<NeighborhoodRequest>>([
    { root: 'relative' }, { depth: -1 }, { depth: 5 }, { depth: 1.5 },
    { direction: 'any' }, { predicate: 'http://schema.org/knows' },
  ])('rejects unsupported input: %j', changes => {
    expect(() => compileNeighborhood({ ...request, ...changes })).toThrow(InvalidNeighborhoodError);
  });

  it('exports worksFor as an IRI reference and preserves resource identity', () => {
    expect(toJsonLd([{ iri: alice, kind: 'Person', name: 'Alice Chen', works_for: [fieldwork], truncated: false }]))
      .toEqual({
        '@context': { '@vocab': 'http://schema.org/', worksFor: { '@type': '@id' } },
        '@graph': [{ '@id': alice, '@type': 'Person', name: 'Alice Chen', worksFor: [fieldwork] }],
      });
  });
});

describe('PGPM semantic CRM graph', () => {
  let db: PgTestClient;
  let teardown: () => Promise<void>;

  beforeAll(async () => {
    ({ db, teardown } = await getConnections({}, [seed.pgpm(resolve(__dirname, '../database'))]));
  });
  afterAll(async () => { await teardown?.(); });
  beforeEach(() => db.beforeEach());
  afterEach(() => db.afterEach());

  const read = async (actor: string, changes: Partial<NeighborhoodRequest> = {}) => {
    db.setContext({ role: 'authenticated', 'semantic_crm.actor': actor });
    const { text, values } = compileNeighborhood({ ...request, ...changes });
    const rows = (await db.query(text, values)).rows as NeighborhoodRow[];
    return toJsonLd(rows);
  };

  it('does not recurse through a hidden node to an otherwise visible contact', async () => {
    const member = await read('member');
    expect(member['@graph'].map(node => node['@id'])).toEqual([
      alice, fieldwork, 'urn:crm:atlas:person:kai',
    ]);
    expect(member['@graph'][0].worksFor).toEqual([fieldwork]);
    expect((await read('member', { root: devon }))['@graph']).toHaveLength(1);
    expect((await read('member', { root: secretLab }))['@graph']).toHaveLength(0);
  });

  it('lets the lead follow the extra path without duplicating cyclic visits', async () => {
    const lead = await read('lead', { depth: 4 });
    expect(lead['@graph'].map(node => node['@id'])).toEqual([
      alice, fieldwork, secretLab, devon, 'urn:crm:atlas:person:kai',
    ]);
    expect(lead['@graph'][0].worksFor).toEqual([fieldwork, secretLab]);
    const allowed = new Set(lead['@graph'].map(node => node['@id']));
    for (const node of lead['@graph']) {
      for (const target of node.worksFor ?? []) expect(allowed.has(target)).toBe(true);
    }
  });

  it('does not reuse visibility across viewers or match a different tenant with the same record IDs', async () => {
    expect((await read('lead'))['@graph']).toHaveLength(5);
    expect((await read('guest'))['@graph']).toHaveLength(0);
    expect((await read('guest', { root: 'urn:crm:beacon:person:alice' }))['@graph'].map(node => node.name))
      .toEqual(['Alice Diaz', 'Beacon Works']);
    expect((await read('member'))['@graph']).toHaveLength(3);
    expect((await read(''))['@graph']).toHaveLength(0);
  });

  it('returns only selected nodes and outgoing references at the requested depth', async () => {
    expect((await read('lead', { depth: 0 }))['@graph']).toEqual([
      { '@id': alice, '@type': 'Person', name: 'Alice Chen' },
    ]);
    expect((await read('lead', { direction: 'outgoing' }))['@graph']).toHaveLength(3);
    expect((await read('lead', { direction: 'incoming' }))['@graph']).toHaveLength(1);
    const incoming = await read('member', { root: fieldwork, direction: 'incoming', depth: 1 });
    expect(incoming['@graph'].map(node => node.name)).toEqual(['Fieldwork Studio', 'Alice Chen', 'Kai Reed']);
  });

  it('does not grant writes to a graph viewer', async () => {
    await read('lead');
    await db.expectError(() => db.query("UPDATE semantic_crm.contacts SET first_name = 'Changed'"), { code: '42501' });
  });

  it('caps the returned neighborhood and omits references to excluded nodes', async () => {
    const query = compileNeighborhood({ ...request, depth: 1 });
    const [root, depth, direction, predicate] = query.values;
    db.setContext({ role: 'authenticated', 'semantic_crm.actor': 'lead' });
    const rows = (await db.query(query.text, [root, depth, direction, predicate, 2])).rows as NeighborhoodRow[];
    expect(rows.map(({ iri }) => iri)).toEqual([alice, fieldwork]);
    expect(rows.every(({ truncated }) => truncated)).toBe(true);
    expect(rows[0].works_for).toEqual([fieldwork]);
  });
});

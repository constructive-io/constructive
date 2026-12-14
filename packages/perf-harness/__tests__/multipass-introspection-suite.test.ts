import { makeMultipassIntrospectionSuite } from '../src/multipass-introspection-suite';

describe('multipass introspection benchmark registration', () => {
  it('adds two schema-equivalent cases through the generic suite API', () => {
    expect(
      makeMultipassIntrospectionSuite({ schemas: ['cperf_example'] })
    ).toEqual({
      name: 'multipass-introspection',
      cases: [
        {
          name: 'stock',
          workerConfig: { mode: 'stock', schemas: ['cperf_example'] },
          expectedSchemaGroup: 'introspection-equivalence',
        },
        {
          name: 'multipass',
          workerConfig: { mode: 'multipass', schemas: ['cperf_example'] },
          expectedSchemaGroup: 'introspection-equivalence',
        },
      ],
    });
  });
});

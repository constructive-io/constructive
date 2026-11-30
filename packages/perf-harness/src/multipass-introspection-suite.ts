import type { BenchmarkSuiteDefinition, JsonValue } from './types';

export interface MultipassIntrospectionSuiteOptions {
  schemas: string[];
  runtimeCheck?: { query: string; expectedData: JsonValue };
}

/** Register the stock/multipass cases without teaching the core runner their names. */
export const makeMultipassIntrospectionSuite = (
  options: MultipassIntrospectionSuiteOptions
): BenchmarkSuiteDefinition => ({
  name: 'multipass-introspection',
  cases: [
    {
      name: 'stock',
      workerConfig: {
        mode: 'stock',
        schemas: options.schemas,
        ...(options.runtimeCheck ? { runtimeCheck: options.runtimeCheck } : {}),
      },
      expectedSchemaGroup: 'introspection-equivalence',
    },
    {
      name: 'multipass',
      workerConfig: {
        mode: 'multipass',
        schemas: options.schemas,
        ...(options.runtimeCheck ? { runtimeCheck: options.runtimeCheck } : {}),
      },
      expectedSchemaGroup: 'introspection-equivalence',
    },
  ],
});

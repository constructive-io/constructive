import { getEnvOptions } from '../src/merge';

describe('benchmark trace selection', () => {
  it('defaults to off and respects runtime overrides', () => {
    expect(getEnvOptions({}, process.cwd(), {}).perfRunId).toBeUndefined();
    expect(getEnvOptions({}, process.cwd(), { GRAPHQL_PERF_RUN_ID: 'bench-1' }).perfRunId).toBe('bench-1');
    expect(
      getEnvOptions({ perfRunId: 'other' }, process.cwd(), { GRAPHQL_PERF_RUN_ID: 'bench-1' }).perfRunId
    ).toBe('other');
  });

  it.each(['', 'a b', 'x'.repeat(65)])('rejects invalid labels', (perfRunId) => {
    expect(() => getEnvOptions({ perfRunId }, process.cwd(), {})).toThrow('perfRunId');
  });
});

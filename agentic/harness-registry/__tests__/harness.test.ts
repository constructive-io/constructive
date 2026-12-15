import {
  carriedHarnesses,
  DEFAULT_HARNESS,
  HARNESSES,
  HarnessSubset,
  isHarness,
  resolveHarness
} from '../src';

describe('resolveHarness', () => {
  it('defaults to pi when neither the request nor the host names one', () => {
    expect(resolveHarness(undefined, undefined)).toBe('pi');
    expect(DEFAULT_HARNESS).toBe('pi');
  });

  it('takes the configured default when the request names none', () => {
    expect(resolveHarness(undefined, 'agentic')).toBe('agentic');
  });

  it('lets the request override the configured default', () => {
    expect(resolveHarness('pi', 'agentic')).toBe('pi');
    expect(resolveHarness('agentic', 'pi')).toBe('agentic');
  });

  it.each(['dsh', 'Pi', ''])('refuses the unknown harness %p', name => {
    expect(() => resolveHarness(name, undefined)).toThrow(/does not carry — it runs pi or agentic/);
  });

  it('refuses a known harness the host does not carry', () => {
    expect(() => resolveHarness('agentic', undefined, ['pi'])).toThrow(
      /"agentic" harness, which this host does not carry — it runs pi$/
    );
  });

  it('refuses to default onto a harness the host does not carry', () => {
    expect(() => resolveHarness(undefined, undefined, ['agentic'])).toThrow(
      /does not carry the default "pi"/
    );
  });
});

describe('the registry shape', () => {
  it('names every harness once', () => {
    expect([...HARNESSES]).toEqual(['pi', 'agentic']);
    expect(HARNESSES.every(isHarness)).toBe(true);
  });

  it('lists what a subset carries in the shared order', () => {
    const subset: HarnessSubset<number> = { agentic: 2, pi: 1 };
    expect(carriedHarnesses(subset)).toEqual(['pi', 'agentic']);
    expect(carriedHarnesses<number>({ pi: 1 })).toEqual(['pi']);
    expect(carriedHarnesses<number>({})).toEqual([]);
  });
});

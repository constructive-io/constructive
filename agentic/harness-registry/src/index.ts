// The harnesses a Constructive coding agent runs on, by name, and how a host
// turns a request into one of them.
//
// Two hosts run the same agent in two places: `agent:code_task` in a Kubernetes
// Job pod, and `constructive-agent-host` on a user's own machine behind the
// machine relay. What differs between them is placement — a restored workspace
// and a Job environment against a local cwd and a local credential — not which
// kernels exist or what a name means. So the names, the default and the
// resolution live here once, and each host keeps a `Record<Harness, ...>` of
// what it does with a name: adding a harness is a name here and one entry per
// host, never a branch in either.

/** The harnesses Constructive's coding agent is built on. */
export const HARNESSES = ['pi', 'agentic'] as const;

export type Harness = (typeof HARNESSES)[number];

/**
 * The harness a request that named none gets. pi, because a session that
 * outlives its process is the behavior a caller is least able to add
 * afterwards: an in-process run cannot be resumed, and a resumable one can
 * always be finished in a single execution.
 */
export const DEFAULT_HARNESS: Harness = 'pi';

export const isHarness = (value: string): value is Harness =>
  (HARNESSES as readonly string[]).includes(value);

/**
 * A host's registry: one entry per harness name, exhaustive by type. A host
 * that carries a subset (the machine host has no metered gateway to run the
 * agentic loop against) declares it with {@link HarnessSubset} and resolves
 * against `carriedHarnesses(registry)`.
 */
export type HarnessRegistry<T> = Record<Harness, T>;

/** A registry with some names deliberately absent, still keyed by {@link Harness}. */
export type HarnessSubset<T> = Partial<HarnessRegistry<T>>;

/** The names a subset registry carries, in the order {@link HARNESSES} lists them. */
export function carriedHarnesses<T>(registry: HarnessSubset<T>): readonly Harness[] {
  return HARNESSES.filter(name => registry[name] !== undefined);
}

/**
 * The request's hint, else the host's configured default, else the shared
 * default — as long as this host carries the result.
 *
 * An unreadable or uncarried name is a refusal rather than a fallback: a caller
 * who asked for one harness and silently got another would be billed for a run
 * they did not describe, and a deployment whose default is a typo would look
 * like it never configured one.
 */
export function resolveHarness(
  hint?: string,
  configured?: string,
  carried: readonly Harness[] = HARNESSES
): Harness {
  const named = hint ?? configured;
  if (named === undefined) {
    if (!carried.includes(DEFAULT_HARNESS)) {
      throw new Error(
        `no harness was named and this host does not carry the default "${DEFAULT_HARNESS}" — ` +
          `it runs ${carried.join(' or ')}`
      );
    }
    return DEFAULT_HARNESS;
  }
  if (!isHarness(named) || !carried.includes(named)) {
    throw new Error(
      `asked for the "${named}" harness, which this host does not carry — it runs ${carried.join(' or ')}`
    );
  }
  return named;
}

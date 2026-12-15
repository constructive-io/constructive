// The harnesses this host carries, by the shared name. The names and the
// resolution are `@constructive-io/harness-registry`, the same ones
// `agent:code_task` keys its runners by; what is here is only what a name
// means on a user's machine. Adding a harness is one entry in `HOST_HARNESSES`
// — the runner that spawns this binary never changes.

import type { Harness, HarnessSubset } from '@constructive-io/harness-registry';
import { carriedHarnesses, resolveHarness } from '@constructive-io/harness-registry';

import type { AnyHostHarness } from './harness';
import { piHostHarness } from './harnesses/pi';

export type HostHarnessRegistry = HarnessSubset<AnyHostHarness>;

/**
 * `agentic` is a shared name but not carried here: on a machine the agent
 * loop has no gateway to reach through, so a request for it is refused by
 * name rather than quietly run on pi.
 */
export const HOST_HARNESSES: HostHarnessRegistry = {
  pi: piHostHarness
};

export interface SelectedHarness {
  name: Harness;
  harness: AnyHostHarness;
}

/**
 * The harness a request names, refusing unknown names and names this host
 * does not carry. With no name, the shared default — if it is carried.
 */
export function selectHarness(
  registry: HostHarnessRegistry,
  requested: string | undefined
): SelectedHarness {
  const name = resolveHarness(requested, undefined, carriedHarnesses(registry));
  const harness = registry[name];
  if (harness === undefined) {
    // `resolveHarness` only returns carried names; this is the type narrowing.
    throw new Error(`agent-host: harness "${name}" resolved but is not registered`);
  }
  return { name, harness };
}

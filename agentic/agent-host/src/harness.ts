// What a harness has to give the host to be runnable here. The host is
// harness-neutral: it knows the `HarnessAdapter` contract from
// `@agentic-kit/harness` and the lanes it attaches (run log, gate, cwd), and
// nothing about any particular kernel. A harness entry supplies the two edges
// the contract leaves open — how to turn the host's lanes into that adapter's
// start options, and how to drive the run it returns from a line of stdin.

import type {
  ApprovalChannel,
  HarnessAdapter,
  HarnessRun,
  RunGateDecisionRecord,
  RunGatePolicy
} from '@agentic-kit/harness';
import type { RunLogStore } from '@agentic-kit/run-log';
import type { AgentEvent } from '@constructive-db/machine-protocol';

/** The gate every harness gets: a policy, who to ask, where verdicts go. */
export interface HostGateLane {
  policy: RunGatePolicy;
  approvals: ApprovalChannel;
  onDecision: (record: RunGateDecisionRecord) => void;
}

/** Everything placement-specific the host has resolved for one run. */
export interface HostLanes {
  runId: string;
  /** The working directory the agent runs in; already validated. */
  cwd: string;
  /** The harness's own config/auth directory, when the operator set one. */
  agentDir?: string;
  log: { store: RunLogStore };
  gate: HostGateLane;
}

/**
 * A live run as the host drives it: prompts go in, structured events come out.
 * The events are the machine protocol's `AgentEvent`s, so the runner relays
 * them to the ledger without knowing which harness produced them.
 */
export interface HostSession {
  /** Deliver one prompt. Resolves when the turn it started has ended. */
  prompt(text: string): Promise<void>;
  onEvent(listener: (event: AgentEvent) => void): void;
  /** Something worth a line on stderr that is not an event. */
  onWarning(listener: (message: string) => void): void;
  /** Stop the current turn; the run is closed separately. */
  abort(): void;
}

export interface HostHarness<TStart = unknown, TRun extends HarnessRun = HarnessRun> {
  readonly adapter: HarnessAdapter<TStart, TRun>;
  /** The adapter's start options for these lanes. */
  compose(lanes: HostLanes): Promise<TStart>;
  /** The session the host drives once the adapter has started the run. */
  attach(run: TRun): HostSession;
}

/** A harness with its start/run types erased, for the registry. */
export type AnyHostHarness = HostHarness<unknown, HarnessRun>;

/** Keeps `compose` and `attach` typed against the same adapter. */
export function defineHostHarness<TStart, TRun extends HarnessRun>(
  harness: HostHarness<TStart, TRun>
): AnyHostHarness {
  return harness as unknown as AnyHostHarness;
}

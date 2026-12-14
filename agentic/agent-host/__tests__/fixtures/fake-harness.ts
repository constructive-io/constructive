// A HarnessAdapter that records what it was started with and lets the test
// play the agent: what the host does with a harness must not depend on pi.

import type { HarnessAdapter, HarnessRun } from '@agentic-kit/harness';
import type { AgentEvent } from '@constructive-db/machine-protocol';

import type { AnyHostHarness, HostLanes, HostSession } from '../../src';
import { defineHostHarness } from '../../src';

export interface FakeStart {
  lanes: HostLanes;
}

export interface FakeRun extends HarnessRun {
  readonly start: FakeStart;
  closed: boolean;
  prompts: string[];
  aborted: number;
  emit(event: AgentEvent): void;
  warn(message: string): void;
  failNextPrompt?: Error;
}

export interface FakeHarness {
  harness: AnyHostHarness;
  adapter: HarnessAdapter<FakeStart, FakeRun>;
  runs: FakeRun[];
  /** Set to make `startRun` reject. */
  startError?: Error;
}

export function fakeHarness(id = 'fake'): FakeHarness {
  const runs: FakeRun[] = [];
  const fake: FakeHarness = { runs } as FakeHarness;
  const adapter: HarnessAdapter<FakeStart, FakeRun> = {
    id,
    transcriptFormat: 'fake',
    async startRun(start) {
      if (fake.startError) throw fake.startError;
      const eventListeners: Array<(event: AgentEvent) => void> = [];
      const warningListeners: Array<(message: string) => void> = [];
      const run: FakeRun & {
        eventListeners: typeof eventListeners;
        warningListeners: typeof warningListeners;
      } = {
        runId: start.lanes.runId,
        start,
        closed: false,
        prompts: [],
        aborted: 0,
        eventListeners,
        warningListeners,
        emit: event => {
          for (const listener of eventListeners) listener(event);
        },
        warn: message => {
          for (const listener of warningListeners) listener(message);
        },
        flush: async () => {},
        close: async () => {
          run.closed = true;
        }
      };
      runs.push(run);
      return run;
    }
  };
  fake.adapter = adapter;
  fake.harness = defineHostHarness<FakeStart, FakeRun>({
    adapter,
    compose: async lanes => ({ lanes }),
    attach(run): HostSession {
      const listeners = run as FakeRun & {
        eventListeners: Array<(event: AgentEvent) => void>;
        warningListeners: Array<(message: string) => void>;
      };
      return {
        async prompt(text) {
          if (run.failNextPrompt) {
            const err = run.failNextPrompt;
            run.failNextPrompt = undefined;
            throw err;
          }
          run.prompts.push(text);
        },
        onEvent: listener => {
          listeners.eventListeners.push(listener);
        },
        onWarning: listener => {
          listeners.warningListeners.push(listener);
        },
        abort: () => {
          run.aborted++;
        }
      };
    }
  });
  return fake;
}

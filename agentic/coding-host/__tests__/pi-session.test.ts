import type { AgentSessionEvent } from '@earendil-works/pi-coding-agent';

import { bindPiSession } from '../src/pi-session';

type AgentEnd = Extract<AgentSessionEvent, { type: 'agent_end' }>;
type Assistant = Extract<AgentEnd['messages'][number], { role: 'assistant' }>;

const compactedForRetry = {
  type: 'compaction_end',
  reason: 'overflow',
  aborted: false,
  willRetry: true,
  result: { summary: 'Earlier messages', firstKeptEntryId: 'latest', tokensBefore: 4096 }
} satisfies AgentSessionEvent;

function attempt(stopReason: Assistant['stopReason'], errorMessage?: string): AgentEnd {
  return {
    type: 'agent_end',
    willRetry: false,
    messages: [{
      role: 'assistant',
      content: [],
      api: 'openai-completions',
      provider: 'openai',
      model: 'fixture',
      usage: {
        input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
      },
      stopReason,
      errorMessage,
      timestamp: 0
    }]
  };
}

function session(...events: AgentSessionEvent[]) {
  let listener: (event: AgentSessionEvent) => void;
  return bindPiSession({
    sessionId: 'pi-session',
    subscribe(callback) {
      listener = callback;
      return () => {};
    },
    async prompt() {
      for (const event of events) listener(event);
    },
    abort: async () => {}
  }, async () => {}, jest.fn());
}

it('reports success after Pi compacts and recovers from a context overflow', async () => {
  const pi = session(
    attempt('error', 'Context window exceeded'),
    compactedForRetry,
    attempt('stop')
  );
  await expect(pi.prompt('continue')).resolves.toBeUndefined();
});

it('still reports an overflow that Pi cannot recover from', async () => {
  const pi = session(
    attempt('error', 'Context window exceeded'),
    { type: 'compaction_end', reason: 'overflow', aborted: false, willRetry: false, result: undefined }
  );
  await expect(pi.prompt('continue')).rejects.toThrow('Context window exceeded');
});

it('reports failed recovery when the compacted retry is still truncated', async () => {
  const errorMessage = 'Truncated response recovery failed after one compact-and-retry attempt.';
  const pi = session(
    attempt('error', 'Context window exceeded'),
    compactedForRetry,
    attempt('length'),
    { type: 'compaction_end', reason: 'overflow', aborted: false, willRetry: false, result: undefined, errorMessage }
  );
  await expect(pi.prompt('continue')).rejects.toThrow(errorMessage);
});

it('does not fail a completed response when post-turn compaction fails', async () => {
  const pi = session(
    attempt('stop'),
    {
      type: 'compaction_end', reason: 'overflow', aborted: false, willRetry: false, result: undefined,
      errorMessage: 'Context overflow recovery failed: compaction model unavailable'
    }
  );
  await expect(pi.prompt('continue')).resolves.toBeUndefined();
});

import {
  RunLogEventStore as SharedRunLogEventStore,
  type RunLogEventStoreOptions as SharedOptions,
  RunLogPaused,
} from '@agentic-kit/conversation-sync/run-log-store.js';

import {
  PI_TRANSCRIPT_FORMAT,
  PI_TRANSCRIPT_VERSION,
  type RunLogGql,
} from './run-log-gql.js';

export {
  RunLogPaused,
  type RunLogSeed,
  seedRunLogStore,
} from '@agentic-kit/conversation-sync/run-log-store.js';

export type RunLogStoreClient = Pick<RunLogGql, 'appendEvent' | 'updateRun' | 'getRun' | 'read'>;
export type RunLogEventStoreOptions = Omit<
  SharedOptions,
  'client' | 'transcriptFormat' | 'transcriptVersion'
> & {
  client: () => RunLogStoreClient | null;
};

export class RunLogEventStore extends SharedRunLogEventStore {
  constructor(options: RunLogEventStoreOptions) {
    let retryingTail = false;
    super({
      ...options,
      transcriptFormat: PI_TRANSCRIPT_FORMAT,
      transcriptVersion: PI_TRANSCRIPT_VERSION,
      client: () => {
        const client = options.client();
        if (!client) return null;
        return {
          read: (...args) => client.read(...args),
          getRun: (...args) => client.getRun(...args),
          appendEvent: async (input) => {
            await client.appendEvent(input);
          },
          updateRun: async (id, patch) => {
            if (!(await options.admit())) throw new RunLogPaused();
            if (retryingTail && patch.lastEventSeq !== undefined) {
              const run = await client.getRun(id);
              if ((run?.lastEventSeq ?? 0) >= patch.lastEventSeq) {
                retryingTail = false;
                return;
              }
            }
            retryingTail = true;
            await client.updateRun(id, patch);
            retryingTail = false;
          },
        };
      },
    });
  }
}

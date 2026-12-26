# @agentic-kit/run-log-client

The run log as a browser reads it.

This package provides a tenant-GraphQL `RunLogStore` over an agent run and its events.
It also includes the follower loop shared by each run surface.
Use it to read append-only run entries and project them into browser-facing views.
The client works with the published `@agentic-kit/run-log` data model.

Set `serverOwnedAppend: true` in `createRunLogClient` only when the endpoint
exposes the module's batch append mutation. It allocates event sequences and
deduplicates retries on the server. The option is off by default; clients do
not probe the schema or retry a failed batch through the default write path.
With it the client also reads which entries a machine wrote with its own
credential; an approval answer from a machine is ignored.

## Thread history and resume

Pass the thread's run references in oldest-first order; the caller owns run
selection and pagination. The history reader returns each run's logical
records and a cursor for following the newest run.
Reads default to 200 events per page; pass `{ pageSize }` as the third argument
if the tenant enforces a smaller limit.

```ts
import { followRun, readThreadLogs, threadEntries, withReassembledRunLog } from '@agentic-kit/run-log-client';

const { logs, cursor } = await readThreadLogs(client, orderedRuns);
const entries = threadEntries(logs); // Pi history, without repeated headers or mirrored entries

if (cursor) {
  const updates = followRun(withReassembledRunLog(client), cursor.runId, {
    cursor: { afterSeq: cursor.seq },
  });
  // Consume updates alongside the history already loaded above.
}
```

`withReassembledRunLog` changes only reads. It hides unfinished uploads and
can recover chunks before the cursor if their reference arrives later. Appends
still go through the canonical store, with `fitRunLogEntry` from
`@agentic-kit/run-log` when the transport needs it.

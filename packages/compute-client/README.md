# @constructive-io/compute-client

A handwritten client for cloud runs and schedules on top of the generated
Compute SDK in `@constructive-io/sdk`.

```ts
import { CloudRunGql, ScheduleGql } from '@constructive-io/compute-client';

const runs = new CloudRunGql({ endpoint, bearer });
const graphId = await runs.ensureGraph(databaseId, 'start');
const executionId = await runs.start({
  graphId,
  threadId,
  prompt,
  repo: { repo, baseBranch },
  harnessBundle,
});
const execution = await runs.execution(executionId);

const schedules = new ScheduleGql({ endpoint, bearer });
const { definitionId } = await schedules.ensureTarget(databaseId);
const existing = await schedules.list(databaseId, definitionId);
```

In a chat with several agents, use the `start-agent` and `resume-agent` graphs
and pass `agentId`: the agent the prompt is for, or `CHAT_ASSISTANT` for the
chat's own assistant.

Use the `resume` graph and pass `runId` to continue a parked run. A cloud run
start is not idempotent; don't retry blindly if the connection drops.

Schedule rules use five-field cron in UTC. `nextRunAt` previews the next fire;
`toUtcRule` and `toLocalRule` convert rules at a fixed UTC offset and return
`null` if the shifted schedule can't be represented as one rule.

import { compute } from '@constructive-io/sdk';

import { type GqlExecutor, runOrm } from './executor';

// `agent:code_task` is a resource-runtime node, so a schedule cannot point at
// it directly. Each project database gets one published graph definition,
// `agent:scheduled_code_task`, wrapping a single code_task node and exporting
// the node's thread and run ids so a fire can open as a chat.

export const SCHEDULE_TASK_IDENTIFIER = 'agent:scheduled_code_task';
const TARGET_CATEGORY = 'agent';
const TARGET_NAME = 'scheduled_code_task';
const TARGET_GRAPH_NAME = 'scheduled-code-task';

const TARGET_INPUTS = [{ name: 'prompt', type: 'string' }];
const TARGET_OUTPUTS = [
  { name: 'summary', type: 'string' },
  { name: 'thread_id', type: 'string' },
  { name: 'run_id', type: 'string', optional: true },
];

function graphOutput(port: string) {
  return {
    node: {
      name: `out_${port}`,
      type: 'core:graphOutput',
      props: [{ name: 'portName', value: port }],
    },
    edge: { src: { node: 'code_task', port }, dst: { node: `out_${port}`, port: 'value' } },
  };
}

const TARGET_GRAPH = (() => {
  const outputs = TARGET_OUTPUTS.map((port) => graphOutput(port.name));
  return {
    context: 'function',
    nodes: [
      {
        name: 'in_prompt',
        type: 'core:graphInput',
        props: [{ name: 'portName', value: 'prompt' }],
      },
      { name: 'code_task', type: 'agent:code_task' },
      ...outputs.map((o) => o.node),
    ],
    edges: [
      { src: { node: 'in_prompt', port: 'value' }, dst: { node: 'code_task', port: 'prompt' } },
      ...outputs.map((o) => o.edge),
    ],
  };
})();

// The SDK types a JSON column as an object; these two hold arrays.
const jsonArray = (value: unknown[]) => value as unknown as Record<string, unknown>;

export type ScheduleTarget = {
  definitionId: string;
  graphId: string;
};

export async function findScheduleTarget(
  executor: GqlExecutor,
  databaseId: string,
): Promise<ScheduleTarget | null> {
  const data = await runOrm(
    compute.createClient({ adapter: executor }).functionDefinition.findFirst({
      where: {
        databaseId: { equalTo: databaseId },
        taskIdentifier: { equalTo: SCHEDULE_TASK_IDENTIFIER },
      },
      select: { id: true, graphId: true },
    }),
  );
  const node = data.functionDefinition;
  return node?.graphId ? { definitionId: node.id, graphId: node.graphId } : null;
}

// Imports the wrapper graph and publishes it on the cron channel. A
// concurrent ensure from another client can win the definition insert; the
// loser re-reads the winner's row instead of failing.
export async function ensureScheduleTarget(
  executor: GqlExecutor,
  databaseId: string,
): Promise<ScheduleTarget> {
  const existing = await findScheduleTarget(executor, databaseId);
  if (existing) return existing;

  const db = compute.createClient({ adapter: executor });
  const imported = await runOrm(
    db.mutation.databaseImportGraphJson(
      { input: { databaseId, name: TARGET_GRAPH_NAME, graphJson: TARGET_GRAPH } },
      { select: { result: true } },
    ),
  );
  const graphId = imported.databaseImportGraphJson?.result;
  if (!graphId) throw new Error('The backend imported no schedule graph.');
  try {
    const data = await runOrm(
      db.functionDefinition.create({
        data: {
          databaseId,
          category: TARGET_CATEGORY,
          name: TARGET_NAME,
          runtime: 'graph',
          graphId,
          isPublished: true,
          publishedAt: new Date().toISOString(),
          accessChannels: ['cron'],
          inputs: jsonArray(TARGET_INPUTS),
          outputs: jsonArray(TARGET_OUTPUTS),
        },
        select: { id: true, graphId: true },
      }),
    );
    const node = data.createFunctionDefinition.functionDefinition;
    return { definitionId: node.id, graphId: node.graphId ?? graphId };
  } catch (err) {
    const winner = await findScheduleTarget(executor, databaseId);
    if (winner) return winner;
    throw err;
  }
}

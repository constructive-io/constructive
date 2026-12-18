import { compute } from '@constructive-io/sdk';

import { fetchExecutor, type GqlExecutor, isNothingDeleted, runOrm } from './executor';
import {
  ensureScheduleTarget,
  findScheduleTarget,
  type ScheduleTarget,
} from './schedule-target';
import type { Schedule, ScheduleFire, ScheduleInput } from './types';

export type { ScheduleTarget } from './schedule-target';

const SCHEDULE_SELECT = {
  id: true,
  name: true,
  scheduleInfo: true,
  payload: true,
  isActive: true,
  suspendedReason: true,
  createdAt: true,
  updatedAt: true,
} as const;

const EXECUTION_SELECT = {
  id: true,
  status: true,
  startedAt: true,
  completedAt: true,
  inputPayload: true,
  outputPayload: true,
} as const;

const DEFAULT_FIRES_LIMIT = 50;

type RemoteSchedule = {
  id: string;
  name: string;
  scheduleInfo: unknown;
  payload: unknown;
  isActive: boolean;
  suspendedReason: string | null;
  createdAt: string;
  updatedAt: string | null;
};

type RemoteExecution = {
  id: string;
  status: string;
  startedAt: string | null;
  completedAt: string | null;
  inputPayload: unknown;
  outputPayload: unknown;
};

// JSON columns come back as parsed values through the GraphQL JSON scalar, but
// a raw executor may hand back strings — accept both.
function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function asStringField(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' ? value : null;
}

function normalizeSchedule(row: RemoteSchedule): Schedule {
  const info = asRecord(row.scheduleInfo);
  const payload = asRecord(row.payload);
  return {
    id: row.id,
    name: row.name,
    rule: asStringField(info, 'rule') ?? '',
    prompt: asStringField(payload, 'prompt') ?? '',
    createdFor: asStringField(payload, 'projectId'),
    isActive: row.isActive,
    suspendedReason: row.suspendedReason,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function normalizeFire(row: RemoteExecution): ScheduleFire {
  const input = asRecord(row.inputPayload);
  const output = asRecord(row.outputPayload);
  return {
    executionId: row.id,
    scheduleId: asStringField(input, 'scheduleId'),
    prompt: asStringField(input, 'prompt'),
    status: row.status,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    result: asStringField(output, 'summary'),
    threadId: asStringField(output, 'thread_id'),
    runId: asStringField(output, 'run_id'),
  };
}

type SchedulePatch = {
  name?: string;
  scheduleInfo?: Record<string, unknown>;
  payload?: Record<string, unknown>;
  isActive?: boolean;
};

// `payload` holds the fields the form does not edit, such as the project.
function scheduleColumns(id: string, input: ScheduleInput, payload: Record<string, unknown>) {
  return {
    name: input.name,
    scheduleInfo: { rule: input.rule },
    payload: { ...payload, prompt: input.prompt, scheduleId: id },
  };
}

export type ScheduleGqlOptions = {
  endpoint: string;
  bearer: string;
  /** Injected in tests; defaults to the SDK's raw fetch adapter. */
  executor?: GqlExecutor;
};

/** `already-set`: the schedule names a project already, maybe one another computer wrote. */
export type SetProjectOutcome = 'set' | 'already-set' | 'gone';

/** `not-deleted`: the schedule is gone, or this account may only list it. A retry cannot change that. */
export type ScheduleDeleteOutcome = 'deleted' | 'not-deleted';

export type CreateScheduleArgs = ScheduleInput & {
  databaseId: string;
  definitionId: string;
  /** The project the schedule is made for. It rides in the payload. */
  projectId: string;
};

export class ScheduleGql {
  private executor: GqlExecutor;
  private db: ReturnType<typeof compute.createClient>;

  constructor(opts: ScheduleGqlOptions) {
    this.executor = opts.executor ?? fetchExecutor(opts.endpoint, opts.bearer);
    this.db = compute.createClient({ adapter: this.executor });
  }

  findTarget(databaseId: string): Promise<ScheduleTarget | null> {
    return findScheduleTarget(this.executor, databaseId);
  }

  ensureTarget(databaseId: string): Promise<ScheduleTarget> {
    return ensureScheduleTarget(this.executor, databaseId);
  }

  async list(databaseId: string, definitionId: string): Promise<Schedule[]> {
    const data = await runOrm(
      this.db.functionSchedule.findMany({
        where: {
          databaseId: { equalTo: databaseId },
          functionDefinitionId: { equalTo: definitionId },
        },
        orderBy: ['CREATED_AT_DESC'],
        select: SCHEDULE_SELECT,
      }),
    );
    return (data.functionSchedules?.nodes ?? []).map(normalizeSchedule);
  }

  // The client generates the row id and mirrors it into payload.scheduleId, so
  // a fire's input_payload attributes back to its schedule with no second write.
  async create(args: CreateScheduleArgs): Promise<Schedule> {
    const id = globalThis.crypto.randomUUID();
    const row = {
      id,
      functionDefinitionId: args.definitionId,
      databaseId: args.databaseId,
      ...scheduleColumns(id, args, { projectId: args.projectId }),
      isActive: true,
    };
    const data = await runOrm(this.db.functionSchedule.create({ data: row, select: SCHEDULE_SELECT }));
    return normalizeSchedule(data.createFunctionSchedule.functionSchedule);
  }

  // The payload is one JSON column, rewritten whole. So the update reads it
  // first and keeps what the form does not edit: the project, which a project
  // delete matches on, and scheduleId, without which every past fire detaches.
  async update(id: string, input: ScheduleInput): Promise<Schedule | null> {
    const payload = await this.payload(id);
    if (!payload) return null;
    return this.patch(id, scheduleColumns(id, input, payload));
  }

  // For a schedule made before schedules named a project. It reads the payload
  // first, like update, and writes the project only when none is there, so a
  // name another computer wrote meanwhile stays.
  async setProjectIfUnset(id: string, projectId: string): Promise<SetProjectOutcome> {
    const payload = await this.payload(id);
    if (!payload) return 'gone';
    if (asStringField(payload, 'projectId')) return 'already-set';
    const row = await this.patch(id, { payload: { ...payload, projectId } });
    return row ? 'set' : 'gone';
  }

  private async payload(id: string): Promise<Record<string, unknown> | null> {
    const data = await runOrm(this.db.functionSchedule.findOne({ id, select: { payload: true } }));
    const row = data.functionSchedule;
    return row ? asRecord(row.payload) : null;
  }

  setActive(id: string, isActive: boolean): Promise<Schedule | null> {
    return this.patch(id, { isActive });
  }

  private async patch(id: string, patch: SchedulePatch): Promise<Schedule | null> {
    const data = await runOrm(
      this.db.functionSchedule.update({ where: { id }, data: patch, select: SCHEDULE_SELECT }),
    );
    const row = data.updateFunctionSchedule?.functionSchedule;
    return row ? normalizeSchedule(row) : null;
  }

  async remove(id: string): Promise<ScheduleDeleteOutcome> {
    try {
      const data = await runOrm(
        this.db.functionSchedule.delete({ where: { id }, select: { id: true } }),
      );
      return data?.deleteFunctionSchedule?.functionSchedule ? 'deleted' : 'not-deleted';
    } catch (err) {
      if (isNothingDeleted(err)) return 'not-deleted';
      throw err;
    }
  }

  // A one-off fire of the project's target graph. `scheduleId` rides the payload
  // so the fire lists under its schedule like a cron fire does.
  async runOnce(graphId: string, args: { prompt: string; scheduleId?: string }): Promise<string> {
    const data = await runOrm(
      this.db.mutation.databaseStartExecution(
        {
          input: {
            graphId,
            inputPayload: {
              prompt: args.prompt,
              ...(args.scheduleId ? { scheduleId: args.scheduleId } : {}),
            },
          },
        },
        { select: { result: true } },
      ),
    );
    const executionId = data.databaseStartExecution?.result;
    if (!executionId) throw new Error('The backend started no execution.');
    return executionId;
  }

  async listFires(
    databaseId: string,
    graphId: string,
    first = DEFAULT_FIRES_LIMIT,
  ): Promise<ScheduleFire[]> {
    const data = await runOrm(
      this.db.databaseFunctionGraphExecution.findMany({
        where: { databaseId: { equalTo: databaseId }, graphId: { equalTo: graphId } },
        first,
        orderBy: ['STARTED_AT_DESC'],
        select: EXECUTION_SELECT,
      }),
    );
    return (data.databaseFunctionGraphExecutions?.nodes ?? []).map(normalizeFire);
  }
}

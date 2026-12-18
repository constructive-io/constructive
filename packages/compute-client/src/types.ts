// Schedules contract. A schedule is a compute-endpoint `functionSchedules` row
// pointed at its project database's cron target; a fire is a graph execution
// of that target. The client normalizes the wire payloads into these types.

export type Schedule = {
  id: string;
  name: string;
  /** 5-field cron rule (`scheduleInfo.rule`). */
  rule: string;
  /** The agent prompt each fire runs (`payload.prompt`). */
  prompt: string;
  /**
   * The project the schedule was made for (`payload.projectId`), so a project
   * delete takes only its own schedules. Null for a schedule made before that.
   */
  createdFor: string | null;
  isActive: boolean;
  /** Set when the backend suspended the schedule (quota, failures). */
  suspendedReason: string | null;
  createdAt: string;
  updatedAt: string | null;
};

/** The editable fields, shared by create and update. */
export type ScheduleInput = {
  name: string;
  rule: string;
  prompt: string;
};

export type ScheduleRunOnceInput = {
  prompt: string;
  /** Set when "Run once" fires an existing schedule, so the fire lists under it. */
  scheduleId?: string;
};

// Graph execution statuses observed on the live API; `status` stays open so an
// unknown backend state renders as a plain chip instead of breaking the list.
export type ScheduleFireStatus = 'pending' | 'running' | 'completed' | 'failed' | (string & {});

export type ScheduleFire = {
  executionId: string;
  /** The owning schedule's id (`inputPayload.scheduleId`); null for one-offs and foreign fires. */
  scheduleId: string | null;
  prompt: string | null;
  status: ScheduleFireStatus;
  startedAt: string | null;
  completedAt: string | null;
  /** The agent's summary line, present once the fire completes. */
  result: string | null;
  /** agent_thread id — the fire's chat; present once the fire completes. */
  threadId: string | null;
  /** agent_run id in the run log; present once the fire completes. */
  runId: string | null;
};

export type ScheduleListResult = { ok: true; schedules: Schedule[] } | { ok: false; error: string };
export type ScheduleResult = { ok: true; schedule: Schedule } | { ok: false; error: string };
export type ScheduleFiresResult =
  | { ok: true; fires: ScheduleFire[] }
  | { ok: false; error: string };
export type ScheduleRunOnceResult =
  | { ok: true; executionId: string }
  | { ok: false; error: string };
export type ScheduleDeleteResult = { ok: true } | { ok: false; error: string };

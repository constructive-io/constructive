// Building a blueprint: constructBlueprint enqueues a `blueprint:construct`
// job and returns the construction id at once. A worker
// builds one blueprint at a time, each under a 120 s statement timeout, and
// moves the construction row pending → constructing → constructed | failed,
// with a failed build's coded error in `error`. A backend from before that
// builds inside the mutation and raises the build's error from it, so the
// first read already says constructed, and the same wait serves both.

import type { ModulesClient } from './context';
import { thrownText } from './graphql-http';
import { isTransientProvisionError } from './provision-database/request-database';

/**
 * How long a tool waits for its build: the build's own 120 s statement
 * timeout, plus as long again for the builds queued ahead of it (a cold build
 * of a curated blueprint takes 15-40 s). It stays under the 5-minute limit
 * hosts put on the long database tools, so the tool reports the wait itself
 * instead of being cut off.
 */
export const CONSTRUCTION_DEADLINE_MS = 240_000;
export const CONSTRUCTION_POLL_MS = 2_000;
/**
 * Unreadable statuses in a row tolerated before giving up. The build goes on
 * whether or not a read gets through, so a dropped request or a momentary 502
 * must not end the wait.
 */
export const MAX_CONSECUTIVE_READ_FAILURES = 3;

const MAY_STILL_FINISH =
  'The build may still finish on the backend: read the schema before you try again.';

/** Table name → id, for the tables a construction created. */
export type ConstructionTableMap = Record<string, string>;

export type WaitForConstructionOptions = {
  signal?: AbortSignal;
  deadlineMs?: number;
  pollMs?: number;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

function stopped(): Error {
  return new Error(`Stopped waiting for the blueprint build. ${MAY_STILL_FINISH}`);
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(stopped());
    const onAbort = () => {
      clearTimeout(timer);
      reject(stopped());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function tableMapOf(raw: unknown): ConstructionTableMap {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(
    Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}

/**
 * The error a failed construction stored: the `{ code, context, class }` an errors.raise_error carried, or a database
 * error's own code and text (`{ code, message }`).
 */
export type StoredBuildError = { code?: unknown; context?: unknown; class?: unknown; message?: unknown };

/** constructBlueprint answered without an error but without the construction it queued. */
export class BuildNotQueuedError extends Error {
  constructor() {
    super('constructBlueprint answered with no construction id');
    this.name = 'BuildNotQueuedError';
  }
}

/**
 * A build that failed after the backend queued it, or that the wait gave up on. `failed` is set when the backend ran
 * the build and it failed: the backend undid the build, so nothing of it exists, and `stored` is the error the
 * construction stored (null when none could be read). Without it the construction may carry on without the caller, so
 * constructing again would queue the same tables a second time.
 */
export class BlueprintBuildError extends Error {
  readonly constructionId: string;
  readonly failed?: { stored: StoredBuildError | null };

  constructor(message: string, constructionId: string, failed?: { stored: StoredBuildError | null }) {
    super(message);
    this.name = 'BlueprintBuildError';
    this.constructionId = constructionId;
    if (failed) this.failed = failed;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// A raise_error context in the form `{ reason, arg1, arg2, ... }`, where each % of the reason takes the next arg.
function reasonText(context: Record<string, unknown>): string | undefined {
  if (typeof context.reason !== 'string') return undefined;
  let next = 0;
  return context.reason.replace(/%/g, (mark) => {
    const value = context[`arg${++next}`];
    return value === undefined ? mark : typeof value === 'string' ? value : JSON.stringify(value);
  });
}

/**
 * A failed construction's error in words, with its id. The signed-in owner reads the construction row, so its error is
 * shown whatever class the backend gave it: the class decides what the server shows in a response, and this text is
 * the owner's own record of their build.
 */
function constructionFailureWords(error: StoredBuildError | null, constructionId: string): string {
  const id = `Construction id: ${constructionId}.`;
  const code = typeof error?.code === 'string' && error.code ? error.code : undefined;
  if (typeof error?.message === 'string' && error.message) {
    return `The blueprint build failed: the database answered "${error.message}"${code ? ` (code ${code})` : ''}. ${id}`;
  }
  if (!code) return `The blueprint build failed, and the backend gave no reason. ${id}`;
  const context = isRecord(error.context) ? error.context : {};
  const reason = reasonText(context);
  if (reason) return `The blueprint build failed with the code ${code}: ${reason.replace(/\.?$/, '.')} ${id}`;
  // A check that words the problem as a detail (the field check does) may name the field it is about beside it.
  if (typeof context.detail === 'string' && context.detail) {
    const field = typeof context.field === 'string' ? ` on field "${context.field}"` : '';
    return `The blueprint build failed with the code ${code}${field}: ${context.detail.replace(/\.?$/, '.')} ${id}`;
  }
  return `The blueprint build failed with the code ${code}${Object.keys(context).length ? ` ${JSON.stringify(context)}` : ''}. ${id}`;
}

type ConstructionSelect = Parameters<ModulesClient['blueprintConstruction']['findOne']>[0]['select'];

/**
 * The failure of a construction the backend failed, from its `error` column. That column came with the queued build,
 * and the modules SDK predates it, so it is read on its own after a failure: the status reads stay valid on a backend
 * without it. The SDK's select type doesn't list `error`, but the ORM writes each select key as the field name.
 */
async function constructionFailure(modules: ModulesClient, constructionId: string): Promise<BlueprintBuildError> {
  try {
    const result = await modules.blueprintConstruction
      .findOne({ id: constructionId, select: { error: true } as ConstructionSelect })
      .unwrap();
    const error = (result.blueprintConstruction as { error?: unknown } | null)?.error;
    const stored = isRecord(error) ? (error as StoredBuildError) : null;
    return new BlueprintBuildError(constructionFailureWords(stored, constructionId), constructionId, { stored });
  } catch (err) {
    return new BlueprintBuildError(
      `The blueprint build failed, and its reason could not be read (${thrownText(err)}). Construction id: ${constructionId}.`,
      constructionId,
      { stored: null },
    );
  }
}

/**
 * Wait for a construction to finish. Resolves with its table map once it is
 * constructed, and throws once it failed (a BlueprintBuildError with the error
 * it stored), or when the deadline passes, the signal aborts, or its status
 * can't be read.
 */
export async function waitForConstruction(
  modules: ModulesClient,
  constructionId: string,
  options: WaitForConstructionOptions = {},
): Promise<ConstructionTableMap> {
  const {
    signal,
    deadlineMs = CONSTRUCTION_DEADLINE_MS,
    pollMs = CONSTRUCTION_POLL_MS,
    now = Date.now,
    sleep = abortableSleep,
  } = options;
  const deadline = now() + deadlineMs;
  let status = 'pending';
  let readFailures = 0;

  for (;;) {
    if (signal?.aborted) throw stopped();
    let row: { status?: string | null; tableMap?: unknown } | null | undefined;
    try {
      const result = await modules.blueprintConstruction
        .findOne({ id: constructionId, select: { status: true, tableMap: true } })
        .unwrap();
      row = result.blueprintConstruction;
      readFailures = 0;
    } catch (err) {
      // A GraphQL error is the backend's answer and won't change on a reread.
      if (!isTransientProvisionError(err) || ++readFailures >= MAX_CONSECUTIVE_READ_FAILURES) {
        throw new Error(
          `Could not read the blueprint build's status: ${thrownText(err)}. ${MAY_STILL_FINISH}`,
        );
      }
    }
    if (row === null) throw new Error(`The backend has no blueprint construction ${constructionId}.`);
    if (row?.status === 'constructed') return tableMapOf(row.tableMap);
    if (row?.status === 'failed') throw await constructionFailure(modules, constructionId);
    status = row?.status ?? status;
    if (now() >= deadline) {
      const where = status === 'pending' ? "waiting in the backend's build queue" : 'building';
      throw new Error(
        `The blueprint build was still ${where} after ${Math.round(deadlineMs / 1000)} s. ${MAY_STILL_FINISH}`,
      );
    }
    await sleep(pollMs, signal);
  }
}

/**
 * Construct a blueprint into a schema and wait for the build. Resolves with
 * the construction and the created tables. Once the backend has queued the
 * build, every failure is a BlueprintBuildError with its construction id.
 */
export async function buildBlueprint(
  modules: ModulesClient,
  input: { blueprintId: string; schemaId: string },
  options: WaitForConstructionOptions = {},
): Promise<{ constructionId: string; tables: ConstructionTableMap }> {
  const result = await modules.mutation
    .constructBlueprint({ input }, { select: { result: true } })
    .unwrap();
  const constructionId = result.constructBlueprint?.result;
  if (!constructionId) throw new BuildNotQueuedError();
  try {
    return { constructionId, tables: await waitForConstruction(modules, constructionId, options) };
  } catch (err) {
    throw err instanceof BlueprintBuildError ? err : new BlueprintBuildError(thrownText(err), constructionId);
  }
}

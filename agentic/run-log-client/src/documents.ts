/**
 * The documents this lane needs, built via `@constructive-io/graphql-query`
 * AST generators from a tenant module's metadata names.
 *
 * The run surface belongs to a tenant's schema, so there is no committed SDK
 * target that carries it; each table descriptor below encodes the module's
 * PostGraphile inflection and query names and delegates document construction
 * to the shared AST builders (`buildSelect`, `buildPostGraphileCreate`,
 * `buildPostGraphileUpdate`, `buildAppendMutation`).
 */

import {
  buildAppendMutation,
  buildPostGraphileCreate,
  buildPostGraphileUpdate,
  buildSelect,
} from '@constructive-io/graphql-query/generators';
import type { Field, Table } from '@constructive-io/graphql-query/types/schema';

import type { RunLogNames } from './names';

const RUN_FIELD_NAMES = [
  'id',
  'threadId',
  'actorId',
  'entityId',
  'status',
  'placement',
  'executionId',
  'repoUrl',
  'branch',
  'baseCommit',
  'headCommit',
  'lastEventSeq',
  'attempt',
  'parentRunId',
  'error',
  'artifacts',
  'deadlineAt',
  'startedAt',
  'finishedAt',
  'createdAt',
] as const;

const STATUS_FIELD_NAMES = [
  'statusReason',
  'statusNote',
  'statusChangedAt',
] as const;

// The columns are named for what they describe rather than for the harness that
// writes them, which is the shape `@agentic-kit/run-log`'s record asserts.
const EVENT_FIELD_NAMES = [
  'runId',
  'seq',
  'recordedAt',
  'transcriptFormat',
  'transcriptVersion',
  'entry',
] as const;

const THREAD_BASE_FIELD_NAMES = ['id', 'title', 'createdAt'] as const;

export const RUN_FIELDS = RUN_FIELD_NAMES.join('\n      ');
export const EVENT_FIELDS = EVENT_FIELD_NAMES.join('\n      ');

const scalarFields = (fieldNames: readonly string[]): Field[] =>
  fieldNames.map((name) => ({
    name,
    type: {
      gqlType: 'String',
      isArray: false,
      isNotNull: false,
    },
  }));

const emptyRelations = (): Table['relations'] => ({
  belongsTo: [],
  hasOne: [],
  hasMany: [],
  manyToMany: [],
});

const runFieldNames = (hasThreadStatus: boolean): readonly string[] =>
  hasThreadStatus
    ? [...RUN_FIELD_NAMES, ...STATUS_FIELD_NAMES]
    : RUN_FIELD_NAMES;

const threadFieldNames = (
  hasThreadStatus: boolean,
  alwaysIncludeStatus: boolean
): readonly string[] => {
  if (hasThreadStatus) {
    return [...THREAD_BASE_FIELD_NAMES, 'status', ...STATUS_FIELD_NAMES];
  }
  return alwaysIncludeStatus
    ? [...THREAD_BASE_FIELD_NAMES, 'status']
    : THREAD_BASE_FIELD_NAMES;
};

/** Build the `@constructive-io/graphql-query` metadata `Table` for a module's run table. */
export const runTableModel = (
  names: RunLogNames,
  hasThreadStatus = false
): Table => ({
  name: names.runType,
  fields: scalarFields(runFieldNames(hasThreadStatus)),
  relations: emptyRelations(),
  inflection: {
    allRows: names.runs,
    allRowsSimple: `${names.runs}List`,
    conditionType: `${names.runType}Condition`,
    connection: `${names.runType}Connection`,
    createField: names.createRun,
    createInputType: `Create${names.runType}Input`,
    createPayloadType: `Create${names.runType}Payload`,
    deleteByPrimaryKey: null,
    deletePayloadType: `Delete${names.runType}Payload`,
    edge: `${names.runType}Edge`,
    edgeField: `${names.run}Edge`,
    enumType: `${names.runType}sOrderBy`,
    filterType: `${names.runType}Filter`,
    inputType: `${names.runType}Input`,
    orderByType: `${names.runType}sOrderBy`,
    patchField: names.runPatch,
    patchType: `${names.runType}Patch`,
    tableFieldName: names.run,
    tableType: names.runType,
    typeName: names.runType,
    updateByPrimaryKey: names.updateRun,
    updatePayloadType: `Update${names.runType}Payload`,
  },
  query: {
    all: names.runs,
    one: null,
    create: names.createRun,
    update: names.updateRun,
    delete: null,
    patchFieldName: names.runPatch,
  },
});

const eventFieldNames = (hasAppendKey: boolean): readonly string[] =>
  hasAppendKey ? [...EVENT_FIELD_NAMES, 'appendKey'] : EVENT_FIELD_NAMES;

/** Build the `@constructive-io/graphql-query` metadata `Table` for a module's event table. */
export const eventTableModel = (
  names: RunLogNames,
  hasAppendKey = false
): Table => ({
  name: names.eventType,
  fields: scalarFields(eventFieldNames(hasAppendKey)),
  relations: emptyRelations(),
  inflection: {
    allRows: names.events,
    allRowsSimple: `${names.events}List`,
    conditionType: `${names.eventType}Condition`,
    connection: `${names.eventType}Connection`,
    createField: names.createEvent,
    createInputType: `Create${names.eventType}Input`,
    createPayloadType: `Create${names.eventType}Payload`,
    deleteByPrimaryKey: null,
    deletePayloadType: `Delete${names.eventType}Payload`,
    edge: `${names.eventType}Edge`,
    edgeField: `${names.event}Edge`,
    enumType: `${names.eventType}sOrderBy`,
    filterType: `${names.eventType}Filter`,
    inputType: `${names.eventType}Input`,
    orderByType: `${names.eventType}sOrderBy`,
    patchField: `${names.event}Patch`,
    patchType: `${names.eventType}Patch`,
    tableFieldName: names.event,
    tableType: names.eventType,
    typeName: names.eventType,
    updateByPrimaryKey: null,
    updatePayloadType: null,
  },
  query: {
    all: names.events,
    one: null,
    create: names.createEvent,
    update: null,
    delete: null,
  },
});

/** Build the `@constructive-io/graphql-query` metadata `Table` for a module's thread table. */
export const threadTableModel = (
  names: RunLogNames,
  hasThreadStatus = false,
  alwaysIncludeStatus = false
): Table => {
  const updateThread = `update${names.threadType}`;
  const threadPatch = `${names.thread}Patch`;
  return {
    name: names.threadType,
    fields: scalarFields(threadFieldNames(hasThreadStatus, alwaysIncludeStatus)),
    relations: emptyRelations(),
    inflection: {
      allRows: names.threads,
      allRowsSimple: `${names.threads}List`,
      conditionType: `${names.threadType}Condition`,
      connection: `${names.threadType}Connection`,
      createField: names.createThread,
      createInputType: `Create${names.threadType}Input`,
      createPayloadType: `Create${names.threadType}Payload`,
      deleteByPrimaryKey: null,
      deletePayloadType: `Delete${names.threadType}Payload`,
      edge: `${names.threadType}Edge`,
      edgeField: `${names.thread}Edge`,
      enumType: `${names.threadType}sOrderBy`,
      filterType: `${names.threadType}Filter`,
      inputType: `${names.threadType}Input`,
      orderByType: `${names.threadType}sOrderBy`,
      patchField: threadPatch,
      patchType: `${names.threadType}Patch`,
      tableFieldName: names.thread,
      tableType: names.threadType,
      typeName: names.threadType,
      updateByPrimaryKey: updateThread,
      updatePayloadType: `Update${names.threadType}Payload`,
    },
    query: {
      all: names.threads,
      one: null,
      create: names.createThread,
      update: updateThread,
      delete: null,
      patchFieldName: threadPatch,
    },
  };
};

export const runsDocument = (
  names: RunLogNames,
  hasThreadStatus = false
): string => {
  const table = runTableModel(names, hasThreadStatus);
  return buildSelect(table, [table], {
    operationName: 'Runs',
    fieldSelection: { select: [...runFieldNames(hasThreadStatus)] },
    first: 50,
    requiredFirst: true,
    where: {},
    orderBy: [{ field: 'createdAt', direction: 'desc' }],
    inlineOrderBy: true,
    includeTotalCount: false,
  }).toString();
};

export const runDocument = (
  names: RunLogNames,
  hasThreadStatus = false
): string => {
  const table = runTableModel(names, hasThreadStatus);
  return buildSelect(table, [table], {
    operationName: 'Run',
    fieldSelection: { select: [...runFieldNames(hasThreadStatus)] },
    first: 1,
    inlineFirst: true,
    where: {},
    requiredWhere: true,
    includeTotalCount: false,
  }).toString();
};

export const eventsDocument = (
  names: RunLogNames,
  hasAppendKey = false
): string => {
  const table = eventTableModel(names, hasAppendKey);
  return buildSelect(table, [table], {
    operationName: 'RunEvents',
    fieldSelection: { select: [...eventFieldNames(hasAppendKey)] },
    first: 200,
    requiredFirst: true,
    where: {},
    requiredWhere: true,
    orderBy: [{ field: 'seq', direction: 'asc' }],
    inlineOrderBy: true,
    includeTotalCount: false,
  }).toString();
};

export const appendDocument = (names: RunLogNames): string => {
  const table = eventTableModel(names);
  return buildPostGraphileCreate(table, [table], {
    operationName: 'AppendRunEvent',
    returning: [...EVENT_FIELD_NAMES],
  }).toString();
};

export const serverAppendDocument = (names: RunLogNames): string => {
  const table = eventTableModel(names);
  return buildAppendMutation(table, {
    operationName: 'ServerAppendRunEvents',
    alias: 'append',
  }).toString();
};

/**
 * Open a run.
 *
 * A cloud run is opened by the worker on the platform's side of the callback
 * lane; a local run has no worker, so the host that executes it opens its own
 * row here — as the user, over the tenant API, which is what makes `actor_id`,
 * `principal_id` and `entity_id` the session's claims rather than anything this
 * client could pass. Only the columns a host legitimately chooses are sent.
 */
export const createRunDocument = (
  names: RunLogNames,
  hasThreadStatus = false
): string => {
  const table = runTableModel(names, hasThreadStatus);
  return buildPostGraphileCreate(table, [table], {
    operationName: 'CreateRun',
    returning: [...runFieldNames(hasThreadStatus)],
  }).toString();
};

/**
 * Open the thread a run hangs from. `agent_run.thread_id` is required and a
 * local host is the first writer of its own conversation, so it creates one.
 */
export const createThreadDocument = (
  names: RunLogNames,
  hasThreadStatus = false
): string => {
  const table = threadTableModel(names, hasThreadStatus, false);
  return buildPostGraphileCreate(table, [table], {
    operationName: 'CreateThread',
    returning: [...threadFieldNames(hasThreadStatus, false)],
  }).toString();
};

export const advanceRunDocument = (
  names: RunLogNames,
  hasThreadStatus = false
): string => {
  const table = runTableModel(names, hasThreadStatus);
  return buildPostGraphileUpdate(table, [table], {
    operationName: 'AdvanceRun',
    returning: [...runFieldNames(hasThreadStatus)],
  }).toString();
};

export const updateThreadDocument = (
  names: RunLogNames,
  hasThreadStatus = false
): string => {
  const table = threadTableModel(names, hasThreadStatus, true);
  return buildPostGraphileUpdate(table, [table], {
    operationName: 'UpdateThread',
    returning: [...threadFieldNames(hasThreadStatus, true)],
  }).toString();
};

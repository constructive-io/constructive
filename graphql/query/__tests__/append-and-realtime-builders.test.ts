import { parse } from 'graphql';

import {
  buildAppendMutation,
  buildPostGraphileCreate,
  buildPostGraphileUpdate,
  buildRealtimeSubscription,
  buildSelect,
  toAppendInputTypeName,
  toAppendMutationName,
  toRealtimeSubscriptionName,
} from '../src/generators';
import type { Table } from '../src/types/schema';

const scalarField = (name: string, gqlType = 'String') => ({
  name,
  type: {
    gqlType,
    isArray: false,
    isNotNull: false,
  },
});

const eventTable: Table = {
  name: 'AgentEvent',
  fields: [
    scalarField('runId', 'UUID'),
    scalarField('seq', 'Int'),
    scalarField('recordedAt', 'Datetime'),
    scalarField('entry', 'JSON'),
  ],
  relations: {
    belongsTo: [],
    hasOne: [],
    hasMany: [],
    manyToMany: [],
  },
  inflection: {
    allRows: 'agentEvents',
    allRowsSimple: 'agentEventsList',
    conditionType: 'AgentEventCondition',
    connection: 'AgentEventConnection',
    createField: 'createAgentEvent',
    createInputType: 'CreateAgentEventInput',
    createPayloadType: 'CreateAgentEventPayload',
    deleteByPrimaryKey: null,
    deletePayloadType: 'DeleteAgentEventPayload',
    edge: 'AgentEventEdge',
    edgeField: 'agentEventEdge',
    enumType: 'AgentEventsOrderBy',
    filterType: 'AgentEventFilter',
    inputType: 'AgentEventInput',
    orderByType: 'AgentEventsOrderBy',
    patchField: 'agentEventPatch',
    patchType: 'AgentEventPatch',
    tableFieldName: 'agentEvent',
    tableType: 'AgentEvent',
    typeName: 'AgentEvent',
    updateByPrimaryKey: null,
    updatePayloadType: null,
  },
  query: {
    all: 'agentEvents',
    one: null,
    create: 'createAgentEvent',
    update: null,
    delete: null,
  },
};

const orgEventTable: Table = {
  ...eventTable,
  name: 'OrgAgentEvent',
  inflection: {
    ...eventTable.inflection!,
    allRows: 'orgAgentEvents',
    createField: 'createOrgAgentEvent',
    createInputType: 'CreateOrgAgentEventInput',
    filterType: 'OrgAgentEventFilter',
    orderByType: 'OrgAgentEventsOrderBy',
    patchField: 'orgAgentEventPatch',
    tableFieldName: 'orgAgentEvent',
    tableType: 'OrgAgentEvent',
    typeName: 'OrgAgentEvent',
  },
  query: {
    all: 'orgAgentEvents',
    one: null,
    create: 'createOrgAgentEvent',
    update: null,
    delete: null,
  },
};

describe('append mutation & realtime subscription builders', () => {
  it('derives realtime subscription and append mutation names from table metadata', () => {
    expect(toRealtimeSubscriptionName(eventTable.name, eventTable)).toBe('onAgentEventChanged');
    expect(toRealtimeSubscriptionName(orgEventTable.name, orgEventTable)).toBe('onOrgAgentEventChanged');
    expect(toAppendMutationName(eventTable.name, eventTable)).toBe('agentEventAppend');
    expect(toAppendMutationName(orgEventTable.name, orgEventTable)).toBe('orgAgentEventAppend');
    expect(toAppendInputTypeName(eventTable.name, eventTable)).toBe('AgentEventAppendInput');
    expect(toAppendInputTypeName(orgEventTable.name, orgEventTable)).toBe('OrgAgentEventAppendInput');
  });

  it('builds a wakeup-only DataRealtime subscription document via AST', () => {
    const doc = buildRealtimeSubscription(eventTable, {
      operationName: 'RunEventChanged',
    });
    const text = doc.toString();
    expect(() => parse(text)).not.toThrow();
    expect(text).toContain('subscription RunEventChanged');
    expect(text).toContain('onAgentEventChanged');
    expect(text).toContain('event');
    expect(text).toContain('agentEvent');
    expect(text).toContain('__typename');
    expect(text).not.toMatch(/\b(entry|seq|timestamp)\b/);
  });

  it('supports overriding the subscription field from _meta and selecting custom row fields', () => {
    const doc = buildRealtimeSubscription(orgEventTable, {
      operationName: 'RunEventChanged',
      subscriptionField: 'onCustomOrgEventChanged',
      rowFields: ['runId', 'seq'],
    });
    const text = doc.toString();
    expect(() => parse(text)).not.toThrow();
    expect(text).toContain('onCustomOrgEventChanged');
    expect(text).toContain('orgAgentEvent');
    expect(text).toContain('runId');
    expect(text).toContain('seq');
  });

  it('builds a server-owned append mutation document with alias via AST', () => {
    const doc = buildAppendMutation(orgEventTable, {
      operationName: 'ServerAppendRunEvents',
      alias: 'append',
    });
    const text = doc.toString();
    expect(() => parse(text)).not.toThrow();
    expect(text).toContain('mutation ServerAppendRunEvents($input: OrgAgentEventAppendInput!)');
    expect(text).toContain('append: orgAgentEventAppend(input: $input)');
    expect(text).toContain('result');
  });

  it('supports inline orderBy, inline first, required variables, and omitting totalCount in buildSelect', () => {
    const eventsDoc = buildSelect(eventTable, [eventTable], {
      operationName: 'RunEvents',
      first: 200,
      requiredFirst: true,
      where: {},
      requiredWhere: true,
      orderBy: [{ field: 'seq', direction: 'asc' }],
      inlineOrderBy: true,
      includeTotalCount: false,
    }).toString();

    expect(() => parse(eventsDoc)).not.toThrow();
    expect(eventsDoc).toContain('query RunEvents($first: Int!, $where: AgentEventFilter!)');
    expect(eventsDoc).toContain('agentEvents(first: $first, where: $where, orderBy: [SEQ_ASC])');
    expect(eventsDoc).not.toContain('totalCount');

    const singleDoc = buildSelect(eventTable, [eventTable], {
      operationName: 'SingleEvent',
      first: 1,
      inlineFirst: true,
      where: {},
      requiredWhere: true,
      includeTotalCount: false,
    }).toString();

    expect(() => parse(singleDoc)).not.toThrow();
    expect(singleDoc).toContain('query SingleEvent($where: AgentEventFilter!)');
    expect(singleDoc).toContain('agentEvents(first: 1, where: $where)');
  });

  it('supports custom operationName and returning fields in create/update builders', () => {
    const createDoc = buildPostGraphileCreate(eventTable, [eventTable], {
      operationName: 'AppendRunEvent',
      returning: ['runId', 'seq'],
    }).toString();
    expect(() => parse(createDoc)).not.toThrow();
    expect(createDoc).toContain('mutation AppendRunEvent($input: CreateAgentEventInput!)');
    expect(createDoc).toContain('runId');
    expect(createDoc).toContain('seq');
    expect(createDoc).not.toContain('recordedAt');

    const updateDoc = buildPostGraphileUpdate(
      { ...eventTable, query: { ...eventTable.query!, update: 'updateAgentEvent' } },
      [eventTable],
      { operationName: 'UpdateEvent', returning: ['seq'] },
    ).toString();
    expect(() => parse(updateDoc)).not.toThrow();
    expect(updateDoc).toContain('mutation UpdateEvent($input: UpdateAgentEventInput!)');
    expect(updateDoc).toContain('seq');
    expect(updateDoc).not.toContain('entry');
  });
});

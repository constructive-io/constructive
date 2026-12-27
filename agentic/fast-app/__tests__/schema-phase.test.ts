import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { APP_META_RELATIVE, applyAppSchema, type DeltaCall, generateApp, type LiveMetaTable, schemaExpectations } from '../src';

it('waits for a renamed column before writing generation metadata, without replaying the call', async () => {
  const project = mkdtempSync(path.join(os.tmpdir(), 'app-schema-'));
  try {
    const dir = path.join(project, 'packages', 'app');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), '{}');
    const call: DeltaCall = {
      tool: 'update_field',
      params: { table_name: 'work_items', field_name: 'old_title', new_name: 'new_title' }
    };
    const meta = (field: string): LiveMetaTable[] => [{
      name: 'WorkItem',
      tableName: 'work_items',
      fields: [{ name: field }]
    }];
    const apply = jest.fn(async () => {});
    const readMeta = jest.fn().mockResolvedValueOnce(meta('oldTitle')).mockResolvedValueOnce(meta('newTitle'));
    const result = await generateApp(project, {
      skipCodegen: true,
      skipResources: true,
      schema: { calls: [call], apply, readMeta, pollMs: 0 }
    });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(call, undefined);
    expect(readMeta).toHaveBeenCalledTimes(2);
    expect(result.metaFile).toBe(path.join(dir, APP_META_RELATIVE));
    expect(JSON.parse(readFileSync(result.metaFile, 'utf8'))).toEqual({ _meta: { tables: meta('newTitle') } });
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

it('reads metadata once without applying mutations when there are no calls or expectations', async () => {
  const snapshot = [{ name: 'Projects' }];
  const apply = jest.fn(async () => {});
  const readMeta = jest.fn(async () => snapshot);
  await expect(applyAppSchema({ calls: [], apply, readMeta })).resolves.toBe(snapshot);
  expect(apply).not.toHaveBeenCalled();
  expect(readMeta).toHaveBeenCalledTimes(1);
});

it('stops later mutations and skips polling when a mutation rejects', async () => {
  const calls: DeltaCall[] = [
    { tool: 'delete_table', params: { table_name: 'projects' } },
    { tool: 'delete_table', params: { table_name: 'tasks' } },
    { tool: 'delete_table', params: { table_name: 'notes' } }
  ];
  const error = new Error('mutation rejected');
  const apply = jest.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(error);
  const readMeta = jest.fn();
  await expect(applyAppSchema({ calls, apply, readMeta })).rejects.toBe(error);
  expect(apply.mock.calls).toEqual([[calls[0], undefined], [calls[1], undefined]]);
  expect(readMeta).not.toHaveBeenCalled();
});

it('checkpoints failed schema mutations without polling metadata', async () => {
  const error = new Error('mutation rejected');
  const onApplied = jest.fn(async () => {});
  const readMeta = jest.fn();
  await expect(applyAppSchema({
    calls: [{ tool: 'delete_table', params: { table_name: 'obsolete' } }],
    apply: async () => { throw error; },
    onApplied,
    readMeta
  })).rejects.toBe(error);
  expect(onApplied).toHaveBeenCalledWith({ ok: false, error }, undefined);
  expect(readMeta).not.toHaveBeenCalled();
});

it('applies the initial blueprint before a delta and checkpoints before polling the API', async () => {
  const events: string[] = [];
  await applyAppSchema({
    calls: [{ tool: 'delete_table', params: { table_name: 'obsolete' } }],
    applyInitial: async () => { events.push('initial'); },
    apply: async () => { events.push('mutation'); },
    onApplied: async ({ ok }) => { events.push(`checkpoint:${ok}`); },
    readMeta: async () => { events.push('poll'); return []; }
  });
  expect(events).toEqual(['initial', 'mutation', 'checkpoint:true', 'poll']);
});

it('reports unmet metadata at the deadline without replaying mutations', async () => {
  const call: DeltaCall = { tool: 'delete_table', params: { table_name: 'projects' } };
  const apply = jest.fn(async () => {});
  const readMeta = jest.fn(async () => [{ name: 'Projects' }]);
  const deadlineMs = 1000;
  let now = 0;
  const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
  try {
    await expect(applyAppSchema({
      calls: [call],
      apply,
      readMeta,
      deadlineMs,
      pollMs: 0,
      onWaiting: () => { now = deadlineMs; }
    })).rejects.toThrow('The API did not show these schema changes in time: projects removed.');
    expect(apply).toHaveBeenCalledTimes(1);
    expect(readMeta).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
  }
});

it('lets a table removal supersede earlier column expectations for that table', () => {
  expect(schemaExpectations(
    [{ tool: 'delete_table', params: { table_name: 'work_items' } }],
    [{ table: 'workItems', column: 'title', present: true }]
  )).toEqual([{ table: 'work_items', present: false }]);
});

it('waits for blueprint fields added to an existing entity table', async () => {
  const before = [{ name: 'Projects', fields: [{ name: 'id' }] }];
  const after = [{ name: 'Projects', fields: [{ name: 'id' }, { name: 'dueDate' }] }];
  const readMeta = jest.fn().mockResolvedValueOnce(before).mockResolvedValueOnce(after);
  await expect(applyAppSchema({
    calls: [{
      tool: 'provision_blueprint',
      params: {
        name: 'project_extension', description: 'Add due date',
        definition: {
          tables: [{ table_name: 'projects', policies: [], fields: [{ name: 'due_date', type: 'date' }] }]
        }
      }
    }],
    apply: async () => {},
    readMeta,
    pollMs: 0
  })).resolves.toEqual(after);
  expect(readMeta).toHaveBeenCalledTimes(2);
});

it('waits until a field reflects both its new type and nullability', async () => {
  const meta = (pgType: string, isNotNull: boolean) => [{
    name: 'Projects',
    fields: [{ name: 'estimate', type: { pgType, isNotNull } }]
  }];
  const after = meta('int4', true);
  const readMeta = jest.fn()
    .mockResolvedValueOnce(meta('text', false))
    .mockResolvedValueOnce(meta('int4', false))
    .mockResolvedValueOnce(after);
  await expect(applyAppSchema({
    calls: [
      { tool: 'retype_field', params: { table_name: 'projects', field_name: 'estimate', type: 'integer' } },
      { tool: 'update_field', params: { table_name: 'projects', field_name: 'estimate', is_required: true } }
    ],
    apply: async () => {},
    readMeta,
    pollMs: 0
  })).resolves.toEqual(after);
  expect(readMeta).toHaveBeenCalledTimes(3);
});

it('distinguishes two SQL column names that differ only by an underscore', async () => {
  const before = [{ name: 'Projects', fields: [{ name: 'timeZone', columnName: 'time_zone' }] }];
  const after = [{ name: 'Projects', fields: [{ name: 'timezone', columnName: 'timezone' }] }];
  const readMeta = jest.fn().mockResolvedValueOnce(before).mockResolvedValueOnce(after);
  await expect(applyAppSchema({
    calls: [{
      tool: 'update_field',
      params: { table_name: 'projects', field_name: 'time_zone', new_name: 'timezone' }
    }],
    apply: async () => {},
    readMeta,
    pollMs: 0
  })).resolves.toEqual(after);
  expect(readMeta).toHaveBeenCalledTimes(2);
});

const rewrittenFieldCalls: DeltaCall[] = [
  { tool: 'create_field', params: { table_name: 'projects', field_name: 'is_a', type: 'boolean' } },
  {
    tool: 'provision_blueprint',
    params: {
      name: 'project_extension', description: 'Add a flag',
      definition: {
        tables: [{ table_name: 'projects', policies: [], fields: [{ name: 'is_a', type: 'boolean' }] }]
      }
    }
  }
];

it.each(rewrittenFieldCalls)('waits for the stored column name from $tool', async (call) => {
  const before = [{ name: 'Projects', fields: [{ name: 'id' }] }];
  const after = [{ name: 'Projects', fields: [{ name: 'id' }, { name: 'isa', columnName: 'isa' }] }];
  const readMeta = jest.fn().mockResolvedValueOnce(before).mockResolvedValue(after);
  await expect(applyAppSchema({
    calls: [call],
    apply: async () => {},
    readMeta,
    pollMs: 0,
    deadlineMs: 1000
  })).resolves.toEqual(after);
  expect(readMeta).toHaveBeenCalledTimes(2);
});

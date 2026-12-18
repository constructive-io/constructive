import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { APP_META_RELATIVE, type DeltaCall, generateApp, type LiveMetaTable, schemaExpectations } from '../src';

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

it('lets a table removal supersede earlier column expectations for that table', () => {
  expect(schemaExpectations(
    [{ tool: 'delete_table', params: { table_name: 'work_items' } }],
    [{ table: 'workItems', column: 'title', present: true }]
  )).toEqual([{ table: 'work_items', present: false }]);
});

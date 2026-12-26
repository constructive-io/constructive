import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseSessionJsonl, type PiSessionEntry, projectPiTurnSpans, projectToolState, rawRows, statsFromRecords, toPiTranscriptRecords, transcriptStats, withoutImageData } from '../src';

const HISTORY = parseSessionJsonl(
  readFileSync(join(__dirname, 'fixtures', 'transcript-session.jsonl'), 'utf8')
).filter((entry) => entry.type !== 'session');

const historyThrough = (id: string) => HISTORY.slice(0, HISTORY.findIndex((entry) => entry.id === id) + 1);

test('usage counts every model call: replies, nested tool work, and compaction', () => {
  const stats = transcriptStats(HISTORY);
  // a-1 + tr-write + a-2 + cmp-1 (the errored a-3 reports zero).
  assert.equal(stats.usage.input, 1000 + 10 + 1500 + 7000);
  assert.equal(stats.usage.output, 200 + 5 + 50 + 100);
  assert.equal(stats.usage.cacheRead, 5000 + 6000);
  assert.ok(Math.abs(stats.usage.cost - (0.0085 + 0.0005 + 0.006 + 0.0125)) < 1e-9);
  assert.deepEqual(
    {
      user: stats.userMessages,
      assistant: stats.assistantMessages,
      toolCalls: stats.toolCalls,
      toolErrors: stats.toolErrors,
      compactions: stats.compactions,
      models: stats.models,
    },
    {
      user: 2,
      assistant: 3,
      toolCalls: 2,
      toolErrors: 1,
      compactions: 1,
      models: ['anthropic/claude-sonnet-5-5'],
    },
  );
});

test('the context size comes from the last good reply and resets at a compaction', () => {
  assert.equal(transcriptStats(historyThrough('a-2')).lastContextTokens, 7550);
  assert.equal(transcriptStats(historyThrough('cmp-1')).lastContextTokens, null);
  // An errored reply after the compaction reports no context size.
  assert.equal(transcriptStats(HISTORY).lastContextTokens, null);
});

test('history entries project without rewriting the raw history', () => {
  const records = toPiTranscriptRecords(HISTORY);
  expect(records.map((record) => record.seq)).toEqual(HISTORY.map((_, i) => i + 1));
  expect(statsFromRecords(records)).toEqual(transcriptStats(HISTORY));
  expect(statsFromRecords(records)).toMatchObject({
    startedAt: HISTORY[0].timestamp,
    lastActivityAt: HISTORY.at(-1)?.timestamp
  });
  const old: PiSessionEntry = { ...HISTORY[0], id: undefined };
  expect(toPiTranscriptRecords([old])[0].entry).toBe(old);
  expect(rawRows([old, old]).map(({ key }) => key)).toEqual(['0:', '1:']);
});

test('raw presentation rows label tool results and redact images without mutating history', () => {
  const projected = withoutImageData(HISTORY);
  const rows = rawRows(projected);
  expect(rows.find((row) => row.id === 'tr-write')?.label).toBe('toolResult · write');
  expect(JSON.stringify(rows)).toContain('bytes omitted');
  expect(JSON.stringify(rows)).not.toContain('BASE64IMAGEDATA');
  expect(JSON.stringify(HISTORY)).toContain('BASE64IMAGEDATA');
  expect(projected[0]).toBe(HISTORY[0]);
});

test('the existing approval projector settles approvals in a Desktop transcript', () => {
  const pending = projectToolState(toPiTranscriptRecords(historyThrough('ar-1')));
  expect(pending.tools['tc-bash'].status).toBe('awaiting-approval');
  expect(pending.pendingApprovals.map(({ toolCallId }) => toolCallId)).toEqual(['tc-bash']);
  const settled = projectToolState(toPiTranscriptRecords(historyThrough('ar-2')));
  expect(settled.tools['tc-bash']).toMatchObject({
    status: 'rejected',
    approval: { decision: 'rejected', reason: 'Not now, tests are slow.' },
  });
  expect(settled.pendingApprovals).toEqual([]);
});

test('turn durations use session write time, keep steers in their turn, and mark stops', () => {
  const time = (second: number) => new Date(second * 1000).toISOString();
  const prompt = (id: string, second: number): PiSessionEntry => ({
    type: 'message', id, parentId: null, timestamp: time(second),
    message: { role: 'user', timestamp: second * 1000, content: 'go' },
  });
  const entries: PiSessionEntry[] = [
    prompt('first', 0),
    {
      type: 'message', id: 'reply', parentId: 'first', timestamp: time(10),
      message: { role: 'assistant', timestamp: 1000, content: [{ type: 'text', text: 'Trying.' }] },
    },
    prompt('steer', 20),
    { type: 'custom', id: 'steered', parentId: 'steer', timestamp: time(21),
      customType: 'constructive.steer', data: { timestamp: 20000 } },
    { type: 'custom', id: 'stop', parentId: null, timestamp: time(30),
      customType: 'constructive.stop', data: { at: 30000 } },
    prompt('second', 40),
    { type: 'message', id: 'tool-result', parentId: 'second', timestamp: time(45),
      message: { role: 'toolResult', toolCallId: 'call', toolName: 'test', content: [] } },
  ];
  const stopped = { promptEntryId: 'first', assistantEntryId: 'reply', workedMs: 30000, stopped: true };
  expect(projectPiTurnSpans(entries)).toEqual([stopped, { promptEntryId: 'second', workedMs: 5000 }]);
  expect(projectPiTurnSpans(entries, { lastTurnRunning: true })).toEqual([stopped]);
});

import {
  fitRunLogEntry,
  parseSessionJsonl,
  projectSession,
  readAll,
  reassembleRunLog,
  RUN_LOG_ENTRY_BYTES,
  type TranscriptEntry,
  wrapEntry,
} from '@agentic-kit/run-log';

import { followRun, GraphqlRunLogClient, readThreadLogs, threadEntries, withReassembledRunLog } from '../src';
import { fakeApi, messageEntry, RUN_ID } from './fake-api';

const T = '2026-01-01T00:00:00.000Z';
const makeResult = (details: unknown): TranscriptEntry => ({
  type: 'message',
  id: 'result',
  parentId: 'call',
  timestamp: T,
  message: { role: 'toolResult', toolCallId: 'call', toolName: 'test', content: [], details },
});
const physical = (entries: readonly TranscriptEntry[]) =>
  entries.map((entry, i) => wrapEntry({ entry, runId: RUN_ID, seq: i + 1, recordedAt: T }));

test('fitting is a no-op for small entries and is lossless for escaped Unicode and images', () => {
  const small = makeResult({});
  expect(fitRunLogEntry(small)[0]).toBe(small);
  const big = makeResult({ unicode: '📚"\\\n'.repeat(30_000), image: 'x'.repeat(100_000) });
  const encoded = physical(fitRunLogEntry(big));
  for (const row of encoded) {
    expect(Buffer.byteLength(JSON.stringify(row.entry))).toBeLessThanOrEqual(RUN_LOG_ENTRY_BYTES);
    expect(Buffer.byteLength(JSON.stringify({ input: row }))).toBeLessThan(100 * 1024);
  }
  for (const row of encoded.slice(0, -1)) {
    const { text } = row.entry.data as { text: string };
    expect(Buffer.from(text, 'utf8').toString('utf8')).toBe(text);
  }
  expect(reassembleRunLog(encoded)).toEqual([{ ...encoded.at(-1), entry: big }]);
});

test('uncommitted chunks stay hidden, and a broken entry leaves the rest of the log readable', async () => {
  const pieces = fitRunLogEntry(makeResult({ spec: 'x'.repeat(97_000) }));
  expect(reassembleRunLog(physical(pieces.slice(0, -1)))).toEqual([]);

  const corrupt = structuredClone(pieces);
  (corrupt[0].data as { text: string }).text = 'not JSON';
  for (const broken of [pieces.slice(1), corrupt]) {
    const api = fakeApi();
    api.events.push(...physical([messageEntry('a', 'before'), ...broken, messageEntry('b', 'after')]));
    const client = withReassembledRunLog(new GraphqlRunLogClient({ request: api.request }));
    const last = api.events.length;
    for (const afterSeq of [0, 1, 3]) {
      const { records, cursor } = await client.read(RUN_ID, { afterSeq });
      expect(records.map(({ entry }) => entry.id)).toEqual([...(afterSeq ? [] : ['a']), 'result', 'b']);
      expect(cursor).toEqual({ afterSeq: last });
    }
  }
});

test.each([true, false])('the canonical writer retries a fitted record without duplicating it (success=%s)', async (success) => {
  const api = fakeApi();
  const client = new GraphqlRunLogClient({ request: api.request });
  const original = makeResult({ success, spec: 'x'.repeat(97_000) });
  const outgoing = fitRunLogEntry(original);
  expect(outgoing.length).toBeGreaterThan(1);
  const written = await client.append(RUN_ID, outgoing);
  expect(written.map((row) => row.seq)).toEqual(outgoing.map((_, i) => i + 1));
  expect(api.run.lastEventSeq).toBe(written.length);
  expect(await client.append(RUN_ID, outgoing)).toEqual([]);
  expect(api.events).toHaveLength(written.length);
  const logical = await readAll(withReassembledRunLog(client), RUN_ID, { afterSeq: 0 }, 2);
  expect(logical).toEqual([{ ...written.at(-1), entry: original }]);
  const history = await readThreadLogs(client, [{ id: RUN_ID }]);
  expect(threadEntries(history.logs)).toEqual([original]);
  expect(history.cursor).toEqual({ runId: RUN_ID, seq: written.length });
  expect(parseSessionJsonl(projectSession(written).jsonl).slice(1)).toEqual([original]);
});

test('a fitted image upload retries within GraphQL page limits', async () => {
  const api = fakeApi();
  const reads: number[] = [];
  const client = new GraphqlRunLogClient({
    request: <T>(query: string, vars?: Record<string, unknown>) => {
      if (query.includes('query RunEvents(')) {
        const first = Number(vars?.first);
        if (first > 1000) throw new Error('Requested page size exceeds 1000');
        reads.push(first);
      }
      return api.request<T>(query, vars);
    },
  });
  await client.append(RUN_ID, [messageEntry('call', 'earlier')]);
  const outgoing = fitRunLogEntry(makeResult({ image: 'A'.repeat(4 * 1024 * 1024) }));
  expect(outgoing.length).toBeGreaterThan(1000);
  expect(await client.append(RUN_ID, outgoing)).toHaveLength(outgoing.length);
  reads.length = 0;
  expect(await client.append(RUN_ID, outgoing)).toEqual([]);
  expect(api.events).toHaveLength(outgoing.length + 1);
  expect(reads.length).toBeGreaterThan(1);
  expect(Math.max(...reads)).toBe(200);
});

test('server append sends a fitted image in ordered requests within the default GraphQL body limit', async () => {
  const original = makeResult({ image: 'A'.repeat(4 * 1024 * 1024) });
  const outgoing = fitRunLogEntry(original);
  const received: TranscriptEntry[] = [];
  const request = jest.fn(async (query: string, variables: Record<string, unknown>) => {
    expect(Buffer.byteLength(JSON.stringify({ query, variables }))).toBeLessThanOrEqual(100 * 1024);
    const { input } = variables as { input: { events: { entry: TranscriptEntry }[] } };
    return {
      append: { result: input.events.map(({ entry }) => ({
        inserted: true,
        record: { ...physical([entry])[0], seq: received.push(entry) },
      })) },
    };
  });
  const client = new GraphqlRunLogClient({
    request: async <T,>(query: string, variables?: Record<string, unknown>) =>
      await request(query, variables ?? {}) as T,
    serverOwnedAppend: true,
  });
  const written = await client.append(RUN_ID, outgoing);
  expect(request.mock.calls.length).toBeGreaterThan(1);
  expect(received).toEqual(outgoing);
  expect(reassembleRunLog(written).map((record) => record.entry)).toEqual([original]);
});

test('a live follower resumes across Desktop chunks and a concurrent logical record', async () => {
  const api = fakeApi();
  const original = messageEntry('old', 'kept from Desktop', 'prior');
  const json = JSON.stringify(original);
  // Spell the wire types independently of the codec constants.
  const parts = [json.slice(0, 21), json.slice(21)].map((text, index): TranscriptEntry => ({
    type: 'custom',
    id: `old:chunk:${index}`,
    parentId: null as null,
    timestamp: T,
    customType: 'desktop.transport.chunk',
    data: { entryId: 'old', index, text },
  }));
  const reference = {
    type: 'custom',
    id: 'old',
    parentId: 'prior',
    timestamp: T,
    customType: 'desktop.transport.reference',
    data: { chunks: 2 },
  };
  api.events.push(...physical([...parts, messageEntry('prior', 'earlier')]));
  const source = withReassembledRunLog(new GraphqlRunLogClient({ request: api.request }));
  const iterator = followRun(source, RUN_ID, { limit: 1, sleep: async () => {} });
  const first = await iterator.next();
  expect(first.value).toMatchObject({ cursor: { afterSeq: 3 }, records: [{ seq: 3 }] });
  api.events.push(wrapEntry({ entry: reference, runId: RUN_ID, seq: 4, recordedAt: T }));
  const next = await iterator.next();
  expect(next.value).toMatchObject({
    cursor: { afterSeq: 4 },
    records: [{ seq: 3 }, { seq: 4, entry: original }],
  });
  await iterator.return();
});

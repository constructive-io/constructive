import {
  approvalRequestMessage,
  approvalResolutionMessage,
  assertRunEventRecord,
  CHUNK_TYPE,
  fitRunLogEntry,
  projectSession,
  projectSpans,
  projectToolState,
  reassembleRunLog,
  REFERENCE_TYPE,
  type RunEventRecord,
  type TranscriptEntry,
  wrapEntry
} from '../src';
import { assistantToolCall, custom, header, resetIds, userMessage } from './fixtures';

beforeEach(resetIds);

const records = (entries: readonly TranscriptEntry[]): RunEventRecord[] =>
  entries.map((entry, i) => wrapEntry({ runId: 'run-1', seq: i + 1, entry, recordedAt: '2026-01-01T00:00:00.000Z' }));

/** Any entry in pieces, whatever its size. */
const inPieces = (entry: TranscriptEntry): TranscriptEntry[] => {
  const json = JSON.stringify(entry);
  const half = Math.floor(json.length / 2);
  const chunk = (index: number, text: string): TranscriptEntry => ({
    type: 'custom',
    id: `${entry.id}:chunk:${index}`,
    parentId: null,
    timestamp: entry.timestamp,
    customType: CHUNK_TYPE,
    data: { entryId: entry.id, index, text }
  });
  return [
    chunk(0, json.slice(0, half)),
    chunk(1, json.slice(half)),
    { ...chunk(2, ''), id: entry.id, parentId: entry.parentId, customType: REFERENCE_TYPE, data: { chunks: 2 } }
  ];
};

describe('an entry with a broken upload', () => {
  const long = userMessage('x'.repeat(97_000));
  const pieces = fitRunLogEntry(long);
  const change = (data: object) => [{ ...pieces[0], data: { ...(pieces[0].data as object), ...data } }, ...pieces.slice(1)];
  const alien = inPieces(userMessage('other')).map((piece) => ({ ...piece, id: long.id }));

  it.each<[string, TranscriptEntry[]]>([
    ['a missing piece', pieces.slice(1)],
    ['no pieces', pieces.slice(-1)],
    ['a piece that is not JSON', change({ text: 'not JSON' })],
    ['a piece without a place', change({ index: 'first' })],
    ['a piece in a wrong place', change({ index: 900 })],
    ['the pieces of another entry', [...alien.slice(0, 2), { ...pieces.at(-1)!, data: { chunks: 2 } }]]
  ])('costs only itself with %s', (_what, broken) => {
    const [first, before, after] = [header(), userMessage('before'), userMessage('after')];
    const log = records([first, before, ...broken, after]);
    const read = reassembleRunLog(log).map(({ entry }) => entry);
    expect(read).toHaveLength(4);
    expect([read[0], read[1], read[3]]).toEqual([first, before, after]);
    // Its place stays, for the entry that names it as its parent.
    expect(read[2]).toMatchObject({ id: long.id, parentId: long.parentId, customType: REFERENCE_TYPE });
    expect(projectSession(log).entries).toEqual(read);
  });
});

describe('an approval answer from a machine', () => {
  const log = (machinePieces: number[]) => {
    const start = records([
      header(),
      assistantToolCall({ id: 'call-1', name: 'bash' }),
      custom(approvalRequestMessage({ toolCallId: 'call-1', prompt: 'ok?' }))
    ]);
    const answer = inPieces(custom(approvalResolutionMessage({ toolCallId: 'call-1', decision: 'approved' })));
    const rows = records([...start.map(({ entry }) => entry), ...answer]).map((record, i) => ({
      ...record,
      appendKey: machinePieces.includes(i - start.length) ? `host:${i}` : `${i}`
    }));
    return reassembleRunLog(rows.map((row) => assertRunEventRecord(row)));
  };

  it.each([[[0, 1, 2]], [[0]], [[1]], [[2]]])('is ignored when it sent the pieces %j', (machinePieces) => {
    const { pendingApprovals, tools } = projectToolState(log(machinePieces));
    expect(pendingApprovals).toHaveLength(1);
    expect(tools['call-1'].status).toBe('awaiting-approval');
    const approval = projectSpans(log(machinePieces)).spans.find(({ kind }) => kind === 'approval');
    expect(approval).toMatchObject({ status: 'open' });
  });

  it('counts when a person sent all of it', () => {
    expect(projectToolState(log([])).tools['call-1'].status).toBe('running');
  });
});

import type { BulkWriteTransport, ImportTable, PlannedRow } from '../src';
import { buildBatches, defaultClassifyError, writeRows } from '../src';

const table: ImportTable = {
  name: 'contacts', label: 'Contacts', ownerFields: ['ownerId'],
  fields: [{ name: 'email', label: 'Email', required: true, kind: 'email' }],
  uniqueConstraints: [{ name: 'contacts_email_key', columns: ['email'] }]
};
const matchKey = { columns: ['email'] };
const duplicate = Object.assign(new Error('duplicate key value violates unique constraint "contacts_email_key"'), { code: '23505' });
const row = (n: number, values: Record<string, unknown> = { email: `person${n}@example.com` }): PlannedRow =>
  ({ row: n, cells: [String(n)], values, problems: [] });

test('limits batches by row count and UTF-8 bytes, keeping an oversized row intact', () => {
  const a = row(1, { a: 'é'.repeat(20) });
  const b = row(2, { a: 'é'.repeat(20) });
  const c = row(3, { a: 'x' });
  expect(buildBatches([a, b, c], { maxRows: 2 })).toEqual([[a, b], [c]]);
  expect(buildBatches([a, b], { maxBytes: 280 })).toEqual([[a], [b]]);
  expect(buildBatches([a, c], { maxBytes: 1 })).toEqual([[a], [c]]);
  expect(buildBatches([])).toEqual([]);
});

test('retries rejected batches row by row, but reports duplicates in fail mode', async () => {
  const bulkCreate = jest.fn().mockRejectedValue(new Error('row violates check constraint'));
  const createOne = jest.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(duplicate);
  const onProgress = jest.fn();
  const result = await writeRows({ bulkCreate, createOne }, table, [row(2), row(4)], {
    concurrency: 1, ownerValues: { ownerId: 'staff' }, onProgress
  });
  expect(bulkCreate).toHaveBeenCalledWith({
    values: [{ email: 'person2@example.com', ownerId: 'staff' }, { email: 'person4@example.com', ownerId: 'staff' }]
  });
  expect(createOne).toHaveBeenCalledTimes(2);
  expect(result).toEqual({
    added: 1, updated: 0, skipped: 0, notSent: 0, stopReason: null,
    failures: [{ row: 4, reason: 'A record with this email already exists.', column: '', cells: ['4'] }]
  });
  expect(onProgress).toHaveBeenLastCalledWith(expect.objectContaining({ done: 2, total: 2, failed: 1 }));
});

test('honors nested rate limit codes, exponential delays and server retry timing', async () => {
  const createOne = jest.fn()
    .mockRejectedValueOnce({ status: 429 })
    .mockRejectedValueOnce({ errors: [{ message: 'Slow down', extensions: { code: 'RATE_LIMITED', retryAfterMs: 1700 } }] })
    .mockRejectedValueOnce({ statusCode: 429 })
    .mockResolvedValue({});
  const sleep = jest.fn().mockResolvedValue(undefined);
  const onRateLimitWait = jest.fn();
  expect((await writeRows({ createOne }, table, [row(2)], { sleep, onRateLimitWait })).added).toBe(1);
  expect(sleep.mock.calls.map(([delay]) => delay)).toEqual([500, 1700, 2000]);
  expect(onRateLimitWait.mock.calls.map(([delay]) => delay)).toEqual([500, 1700, 2000]);
  expect(createOne).toHaveBeenCalledTimes(4);
});

test('does not retry after cancellation during backoff', async () => {
  const abort = new AbortController();
  const createOne = jest.fn().mockRejectedValue({ status: 429 });
  const result = await writeRows({ createOne }, table, [row(2), row(3)], {
    concurrency: 1, signal: abort.signal,
    sleep: async () => { abort.abort(); }
  });
  expect(createOne).toHaveBeenCalledTimes(1);
  expect(result).toEqual({ added: 0, updated: 0, skipped: 0, failures: [], notSent: 2, stopReason: null });
});

test('counts an in-flight success on abort without starting a second row', async () => {
  const abort = new AbortController();
  const createOne = jest.fn(async () => { abort.abort(); });
  const result = await writeRows({ createOne }, table, [row(2), row(3)], { signal: abort.signal, concurrency: 1 });
  expect(result).toMatchObject({ added: 1, notSent: 1 });
  expect(createOne).toHaveBeenCalledTimes(1);
});

test.each([[403, 'fatal'], [503, 'unconfirmed']] as const)('stops on %i without retrying the batch by row', async (status, kind) => {
  const error = { response: { status }, message: 'Request failed' };
  const bulkCreate = jest.fn().mockRejectedValue(error);
  const createOne = jest.fn();
  expect(defaultClassifyError(error).kind).toBe(kind);
  const result = await writeRows({ bulkCreate, createOne }, table, [row(2), row(3)], { batchRows: 1 });
  expect(result).toMatchObject({ added: 0, notSent: 1, stopReason: expect.any(String), failures: [{ row: 2 }] });
  expect(createOne).not.toHaveBeenCalled();
});

test('skip uses the matching constraint and separates inserted and ignored rows', async () => {
  const bulkCreate = jest.fn().mockResolvedValue({ affectedCount: 1 });
  const createOne = jest.fn();
  const rows = [row(2), row(3)];
  const result = await writeRows({ bulkCreate, createOne }, table, rows, { duplicateMode: 'skip', matchKey });
  expect(bulkCreate).toHaveBeenCalledWith({
    values: rows.map((r) => r.values), onConflict: { constraint: 'contacts_email_key', action: 'IGNORE' }
  });
  expect(result).toMatchObject({ added: 1, skipped: 1, failures: [], notSent: 0 });
  expect(createOne).not.toHaveBeenCalled();
});

test('skip falls back to matching existing rows and ignoring duplicate-key refusals', async () => {
  const bulkCreate = jest.fn().mockRejectedValue(new Error('Bad row'));
  const findByMatchKey = jest.fn().mockResolvedValueOnce('existing').mockResolvedValue(null);
  const createOne = jest.fn().mockRejectedValueOnce(duplicate).mockResolvedValueOnce({});
  const result = await writeRows({ bulkCreate, findByMatchKey, createOne }, table, [row(2), row(3), row(4)], {
    duplicateMode: 'skip', matchKey
  });
  expect(findByMatchKey).toHaveBeenCalledWith({ email: 'person2@example.com' });
  expect(createOne).toHaveBeenCalledTimes(2);
  expect(result).toMatchObject({ added: 1, skipped: 2, failures: [], notSent: 0 });
});

test.each([
  { errors: [{ message: 'Already present', extensions: { code: 'UNIQUE_VIOLATION' } }] },
  { code: 'UNIQUE_VIOLATION', message: 'Already present' },
  { message: 'UNIQUE_VIOLATION' },
  { errors: [{ message: 'Already present', extensions: { code: '23505' } }] },
  { code: 23505 },
  { message: 'Database error 23505' }
])('skips a single-row duplicate identified by %j', async (error) => {
  const createOne = jest.fn().mockRejectedValue(error);
  expect(await writeRows({ createOne }, table, [row(2)], { duplicateMode: 'skip' })).toMatchObject({
    added: 0, skipped: 1, notSent: 0, failures: []
  });
});

test('upsert limits each bulk update to present, mapped non-key and non-owner columns', async () => {
  const bulkUpsert = jest.fn()
    .mockResolvedValueOnce({ affectedCount: 1, addedCount: 1, updatedCount: 0 })
    .mockResolvedValueOnce({ affectedCount: 1 });
  const createOne = jest.fn();
  const rows = [row(2, { email: 'a@test.dev', name: 'Ada' }), row(3, { email: 'b@test.dev', title: 'PM' })];
  const result = await writeRows({ bulkUpsert, createOne }, table, rows, {
    duplicateMode: 'upsert', matchKey, updateColumns: ['email', 'name', 'title', 'ownerId', 'unmapped'],
    ownerValues: { ownerId: 'staff' }
  });
  expect(bulkUpsert).toHaveBeenNthCalledWith(1, {
    values: [{ email: 'a@test.dev', name: 'Ada', ownerId: 'staff' }],
    onConflict: { constraint: 'contacts_email_key', updateColumns: ['name'] }
  });
  expect(bulkUpsert).toHaveBeenNthCalledWith(2, {
    values: [{ email: 'b@test.dev', title: 'PM', ownerId: 'staff' }],
    onConflict: { constraint: 'contacts_email_key', updateColumns: ['title'] }
  });
  expect(result).toMatchObject({ added: 1, updated: 1, skipped: 0, failures: [] });
});

test('splits repeated composite match keys into separate bulk upserts in file order', async () => {
  const bulkUpsert = jest.fn().mockResolvedValue({});
  const rows = [
    row(2, { account: 'one', email: 'same@example.com', name: 'First' }),
    row(3, { account: 'two', email: 'same@example.com', name: 'Other' }),
    row(4, { account: 'one', email: 'same@example.com', name: 'Last' })
  ];
  const result = await writeRows({ bulkUpsert, createOne: jest.fn() }, table, rows, {
    duplicateMode: 'upsert', matchKey: { columns: ['account', 'email'], constraint: 'account_email_key' }
  });
  expect(bulkUpsert.mock.calls.map(([input]) => input.values)).toEqual([
    [rows[0].values, rows[1].values], [rows[2].values]
  ]);
  expect(result).toMatchObject({ updated: 3, failures: [], notSent: 0 });
});

test('upsert fallback updates an existing row, adds a new one, and fails an incomplete match key', async () => {
  const findByMatchKey = jest.fn().mockResolvedValueOnce('id-a').mockResolvedValueOnce(null);
  const transport: BulkWriteTransport = {
    bulkUpsert: jest.fn().mockRejectedValue(new Error('batch conflict')),
    createOne: jest.fn().mockResolvedValue({}),
    updateOne: jest.fn().mockResolvedValue({}),
    findByMatchKey
  };
  const rows = [row(2, { email: 'a@b.dev', name: 'Ada' }), row(3, { email: 'c@d.dev', name: 'Ben' }), row(4, { name: 'Cal' })];
  const result = await writeRows(transport, table, rows, { duplicateMode: 'upsert', matchKey });
  expect(findByMatchKey.mock.calls).toEqual([[{ email: 'a@b.dev' }], [{ email: 'c@d.dev' }]]);
  expect(transport.updateOne).toHaveBeenCalledWith('id-a', { name: 'Ada' });
  expect(transport.createOne).toHaveBeenCalledWith({ email: 'c@d.dev', name: 'Ben' });
  expect(result).toMatchObject({ added: 1, updated: 1, skipped: 0, notSent: 0, failures: [{ row: 4 }] });
});

test.each(['bulk', 'bulk fallback', 'single'])('upserts key-only rows as insert or ignore (%s)', async (mode) => {
  const bulkCreate = mode === 'single' ? undefined
    : mode === 'bulk' ? jest.fn().mockResolvedValue({ affectedCount: 1 })
      : jest.fn().mockRejectedValue(new Error('Bad row'));
  const createOne = jest.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(duplicate);
  const rows = [row(2), row(3)];
  const result = await writeRows({ bulkCreate, createOne }, table, rows, { duplicateMode: 'upsert', matchKey });
  if (bulkCreate) {
    expect(bulkCreate).toHaveBeenCalledWith({
      values: rows.map((item) => item.values), onConflict: { constraint: 'contacts_email_key', action: 'IGNORE' }
    });
  }
  expect(createOne).toHaveBeenCalledTimes(mode === 'bulk' ? 0 : 2);
  expect(result).toMatchObject({ added: 1, updated: 0, skipped: 1, notSent: 0, failures: [] });
});

test('returns empty results and refuses unsafe upserts without sending rows', async () => {
  const createOne = jest.fn();
  expect(await writeRows({ createOne }, table, [])).toEqual({
    added: 0, updated: 0, skipped: 0, failures: [], notSent: 0, stopReason: null
  });
  const update = row(2, { email: 'person2@example.com', name: 'Ada' });
  expect(await writeRows({ createOne }, table, [update], { duplicateMode: 'upsert', matchKey }))
    .toMatchObject({ notSent: 1, stopReason: expect.stringMatching(/upsert/i) });
  expect(createOne).not.toHaveBeenCalled();
});

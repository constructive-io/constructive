import { waitForSchema } from '../src/schema-settle';

it('polls until required changes appear', async () => {
  const read = jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce(['tasks']);
  const onWaiting = jest.fn();
  const result = await waitForSchema(read, (tables: string[]) =>
    tables.includes('tasks') ? [] : ['tasks'], { pollMs: 0, onWaiting });
  expect(result).toEqual({ snapshot: ['tasks'], missing: [] });
  expect(onWaiting).toHaveBeenCalledTimes(1);
  expect(onWaiting).toHaveBeenCalledWith(['tasks']);
});

it('returns unmet expectations at the deadline', async () => {
  const read = jest.fn(async (): Promise<string[]> => []);
  await expect(waitForSchema(read, () => ['tasks'], { deadlineMs: 0 })).resolves.toEqual({
    snapshot: [], missing: ['tasks']
  });
  expect(read).toHaveBeenCalledTimes(1);
});

it('aborts the wait without another read', async () => {
  const controller = new AbortController();
  const reason = new Error('stopped');
  const read = jest.fn(async (): Promise<string[]> => []);
  await expect(waitForSchema(read, () => ['tasks'], {
    signal: controller.signal,
    onWaiting: () => controller.abort(reason)
  })).rejects.toBe(reason);
  expect(read).toHaveBeenCalledTimes(1);
});

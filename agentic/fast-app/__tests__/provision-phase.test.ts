import { provisionAppDatabase } from '../src/pipeline';

it('prepares once, resolves a held name explicitly and resumes the same adoption request', async () => {
  const signal = new AbortController().signal;
  const events: string[] = [];
  const success = { success: true, message: 'ready', databaseId: 'held' };
  const request = jest.fn()
    .mockImplementationOnce(async () => {
      events.push('request');
      return { success: false, message: 'taken', code: 'name-taken' };
    })
    .mockResolvedValueOnce({ success: false, message: 'waiting', pending: true })
    .mockResolvedValueOnce(success);
  const result = await provisionAppDatabase({
    databaseName: 'project',
    signal,
    prepare: async () => { events.push('prepare'); },
    request,
    onNameTaken: () => ({ kind: 'adopt', databaseId: 'held' })
  });
  const adoption = { databaseName: 'project', signal, mode: 'adopt', databaseId: 'held' };
  expect(events).toEqual(['prepare', 'request']);
  expect(request.mock.calls).toEqual([
    [{ mode: 'create', databaseName: 'project', signal }], [adoption], [adoption]
  ]);
  expect(result).toEqual({ request: adoption, details: success });
});

it('preserves replace mode when renamed and returns a pending result once the resume budget is spent', async () => {
  const pending = { success: false, message: 'waiting', pending: true };
  const request = jest.fn()
    .mockResolvedValueOnce({ success: false, message: 'taken', code: 'name-taken' })
    .mockResolvedValue(pending);
  const { details } = await provisionAppDatabase({
    databaseName: 'project',
    replaces: 'old-id',
    request,
    maxResumes: 1,
    onNameTaken: () => ({ kind: 'rename', databaseName: 'project-new' })
  });
  expect(request.mock.calls.map(([options]) => options)).toEqual([
    expect.objectContaining({ databaseName: 'project', mode: 'replace', replaces: 'old-id' }),
    expect.objectContaining({ databaseName: 'project-new', mode: 'replace', replaces: 'old-id' }),
    expect.objectContaining({ databaseName: 'project-new', mode: 'replace', replaces: 'old-id' })
  ]);
  expect(details).toBe(pending);
});

it('does not resume provisioning after cancellation', async () => {
  const controller = new AbortController();
  const request = jest.fn(async () => {
    controller.abort(new Error('stopped'));
    return { success: false, message: 'waiting', pending: true };
  });
  await expect(provisionAppDatabase({
    databaseName: 'project', request, signal: controller.signal
  })).rejects.toThrow('stopped');
  expect(request).toHaveBeenCalledTimes(1);
});

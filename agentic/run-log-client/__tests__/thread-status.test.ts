import { createRunLogClient, needsYou, threadSignal } from '../src';

const statusChangedAt = '2026-01-01T12:00:00Z';

it.each(['waiting', 'working', 'failed'] as const)('preserves %s regardless of read state', status => {
  expect(threadSignal({ status, statusChangedAt }, statusChangedAt)).toBe(status);
});

it('signals an unread idle completion until it is seen', () => {
  const thread = { status: 'idle', statusReason: 'finished', statusChangedAt };
  expect(threadSignal(thread)).toBe('done');
  expect(threadSignal(thread, '2026-01-01T11:00:00Z')).toBe('done');
  expect(threadSignal(thread, new Date(statusChangedAt))).toBe('idle');
});

it('does not signal stopped, untouched, or status-less threads as done', () => {
  expect(threadSignal({ status: 'idle', statusReason: 'stopped', statusChangedAt })).toBe('idle');
  expect(threadSignal({ status: 'idle' })).toBe('idle');
  expect(threadSignal({ status: 'active', statusChangedAt })).toBe('idle');
  expect(threadSignal({ status: 'idle', statusChangedAt: 'invalid' })).toBe('idle');
});

it.each([
  ['waiting', true], ['failed', true], ['done', true], ['working', false], ['idle', false],
] as const)('classifies whether %s needs attention', (signal, expected) => {
  expect(needsYou(signal)).toBe(expected);
});

it('sends status details with run and thread patches on the enabled schema', async () => {
  const patch = { status: 'waiting' as const, statusReason: 'approval', statusNote: 'Awaiting approval', statusChangedAt };
  const request = jest.fn(async (document: string, _variables?: Record<string, unknown>) =>
    document.includes('UpdateThread')
      ? { updateAgentThread: { agentThread: patch } }
      : { updateAgentRun: { agentRun: patch } },
  );
  const client = createRunLogClient({ hasThreadStatus: true, request: request as never });
  await expect(client.updateRun('run', patch)).resolves.toEqual(patch);
  await expect(client.updateThread('thread', patch)).resolves.toEqual(patch);
  expect(request).toHaveBeenNthCalledWith(1, expect.stringContaining('statusChangedAt'), {
    input: { id: 'run', agentRunPatch: patch },
  });
  expect(request).toHaveBeenNthCalledWith(2, expect.stringContaining('statusChangedAt'), {
    input: { id: 'thread', agentThreadPatch: patch },
  });
  await expect(client.updateThread('thread', {})).rejects.toThrow('empty patch');
});

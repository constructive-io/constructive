import { RunLogGql } from '../src/run-log-gql';

const endpoint = 'http://127.0.0.1:4567/graphql';

afterEach(() => jest.restoreAllMocks());

test('the run mirror requests a tenant-scoped run and normalizes the sequence', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
    data: { agentRuns: { nodes: [{ id: 'run-1', threadId: 'chat-1', lastEventSeq: '17' }] } },
  }));
  const client = new RunLogGql({ endpoint, bearer: 'test-bearer' });

  await expect(client.getRun('run-1')).resolves.toMatchObject({ id: 'run-1', lastEventSeq: 17 });
  expect(fetch).toHaveBeenCalledWith(endpoint, expect.objectContaining({
    method: 'POST',
    headers: expect.objectContaining({ Authorization: 'Bearer test-bearer' }),
    body: expect.stringContaining('run-1'),
  }));
});

test('a missing run stays distinguishable from a remote query failure', async () => {
  jest.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ data: { agentRuns: { nodes: [] } } }))
    .mockResolvedValueOnce(Response.json({ errors: [{ message: 'access denied' }] }));
  const client = new RunLogGql({ endpoint, bearer: 'test-bearer' });

  await expect(client.getRun('missing')).resolves.toBeNull();
  await expect(client.getRun('hidden')).rejects.toThrow('access denied');
});

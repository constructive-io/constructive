import { RemoteHostBridge } from '../src';

function bridgeFor(fetchFn: typeof fetch, local = false) {
  return new RemoteHostBridge({
    relayUrl: 'http://localhost:7788',
    databaseId: 'db-1',
    machineId: 'm-1',
    label: 'MacBook',
    getBearer: () => 'tok',
    fetchFn,
    local
  });
}

test.each([
  ['not JSON', 200, 'Host returned invalid JSON'],
  ['null', 200, 'Host response must be a JSON object'],
  [null, 204, 'Host returned an empty response']
] as const)('rejects an invalid RPC response (%s, HTTP %i)', async (body, status, message) => {
  const bridge = bridgeFor(async () => new Response(body, { status }));
  await expect(bridge.getChatSnapshot('chat-1')).rejects.toMatchObject({
    name: 'RemoteBridgeError',
    status,
    message
  });
});

test.each(['healthy', null])('allows a local health response without JSON facts (%s)', async (body) => {
  const fetchFn = jest.fn(async () => new Response(body));
  const bridge = bridgeFor(fetchFn, true);
  await expect(bridge.getStatus()).resolves.toMatchObject({ online: true, facts: null });
  expect(fetchFn).toHaveBeenCalledWith('http://localhost:7788/health', expect.objectContaining({
    method: 'GET',
    headers: { authorization: 'Bearer tok' }
  }));
});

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

test('resolveApproval passes on why the host refused', async () => {
  const refusal = {
    resolved: false,
    code: 'already_resolved',
    priorDecision: 'allow',
    reason: 'already_resolved:allow'
  };
  const bridge = bridgeFor(async () => Response.json(refusal, { status: 409 }));
  await expect(bridge.resolveApproval('apr-1', 'deny')).resolves.toEqual(refusal);
});

test('resolveApproval does not take a relay error code for a refusal code', async () => {
  const bridge = bridgeFor(async () =>
    Response.json({ error: 'machine is offline', code: 'MACHINE_OFFLINE' }, { status: 503 })
  );
  await expect(bridge.resolveApproval('apr-1', 'allow')).resolves.toEqual({
    resolved: false,
    reason: 'machine is offline'
  });
});

test('a refused path is not a lost sign-in', async () => {
  const bridge = bridgeFor(async () =>
    Response.json({ error: 'outside the workspace', code: 'path_refused' }, { status: 403 })
  );
  await expect(bridge.fsRead('ws-1', '../x')).rejects.toMatchObject({
    status: 403,
    code: 'path_refused',
    message: 'outside the workspace'
  });
  expect(bridge.connectionState.status).not.toBe('auth_error');
});

test.each([
  ['JSON', JSON.stringify({ error: 'only the owner' })],
  ['text', 'Forbidden'],
  ['no body', null]
])('any other 403 is a lost sign-in (%s)', async (_kind, body) => {
  const bridge = bridgeFor(async () => new Response(body, { status: 403 }));
  await expect(bridge.fsRead('ws-1', 'x')).rejects.toMatchObject({ status: 403 });
  expect(bridge.connectionState.status).toBe('auth_error');
});

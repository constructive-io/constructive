import assert from 'node:assert/strict';
import http from 'node:http';

import type { LoopbackMcpProgressEvent } from '../../src/drivers/mcp/index.js';
import { LoopbackMcpServer, sanitizeMcpSchema, TOOL_STATUS_NAME } from '../../src/drivers/mcp/index.js';
import type { LoopbackMcpTool } from '../../src/drivers/types.js';

async function postJsonRpc(
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; headers: Headers; text: string; json: unknown }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown = undefined;
  if (text.length > 0) {
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
  }
  return { status: res.status, headers: res.headers, text, json };
}

describe('sanitizeMcpSchema', () => {
  it('deep-clones schema, strips regex pattern/patternProperties, and preserves literal "pattern" property names', () => {
    const original: Record<string, unknown> = {
      type: 'object',
      description: 'Search files',
      properties: {
        pattern: {
          type: 'string',
          description: 'Search regex',
          pattern: '^(?!node_modules).*$',
        },
        tags: {
          type: 'array',
          items: {
            type: 'string',
            pattern: '^[a-z]+$',
          },
        },
        metadata: {
          type: 'object',
          patternProperties: {
            '^x-': { type: 'string', pattern: '^\\w+$' },
          },
          additionalProperties: false,
        },
        strictObj: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: ['fast', 'full'] },
          },
          additionalProperties: false,
        },
      },
      required: ['pattern'],
      examples: [{ pattern: 'keep-data-keys' }],
    };

    const sanitized = sanitizeMcpSchema(original);

    // Original must remain untouched.
    assert.equal(
      (original.properties as Record<string, Record<string, unknown>>).pattern.pattern,
      '^(?!node_modules).*$',
    );

    const props = sanitized.properties as Record<string, Record<string, unknown>>;
    // Literal property named "pattern" survives, but its regex `pattern` keyword is stripped.
    assert.ok('pattern' in props);
    assert.equal(props.pattern.type, 'string');
    assert.equal(props.pattern.description, 'Search regex');
    assert.equal('pattern' in props.pattern, false);

    // Nested `items.pattern` is stripped.
    const items = props.tags.items as Record<string, unknown>;
    assert.equal(items.type, 'string');
    assert.equal('pattern' in items, false);

    // `patternProperties` dropped AND `additionalProperties: false` relaxed on that object.
    assert.equal('patternProperties' in props.metadata, false);
    assert.equal('additionalProperties' in props.metadata, false);

    // Unrelated object keeps `additionalProperties: false` and `enum`.
    assert.equal(props.strictObj.additionalProperties, false);
    const strictProps = props.strictObj.properties as Record<string, Record<string, unknown>>;
    assert.deepEqual(strictProps.mode.enum, ['fast', 'full']);

    // Data keys like `examples` are preserved and deep-cloned.
    assert.deepEqual(sanitized.examples, [{ pattern: 'keep-data-keys' }]);
    assert.notEqual(sanitized.examples, original.examples);
  });

  it('strips top-level oneOf/anyOf/allOf while merging properties and preserving required safely', () => {
    const unionSchema: Record<string, unknown> = {
      description: 'Union tool',
      oneOf: [
        {
          type: 'object',
          properties: {
            sql: { type: 'string', pattern: '^SELECT' },
          },
          required: ['sql'],
        },
        {
          type: 'object',
          properties: {
            file: { type: 'string' },
          },
          required: ['file'],
        },
      ],
    };

    const sanitizedUnion = sanitizeMcpSchema(unionSchema);
    assert.equal(sanitizedUnion.type, 'object');
    assert.equal(sanitizedUnion.description, 'Union tool');
    assert.equal('oneOf' in sanitizedUnion, false);
    assert.equal('required' in sanitizedUnion, false);
    const unionProps = sanitizedUnion.properties as Record<string, Record<string, unknown>>;
    assert.deepEqual(Object.keys(unionProps).sort(), ['file', 'sql']);
    assert.equal('pattern' in unionProps.sql, false);

    const allOfSchema: Record<string, unknown> = {
      type: 'object',
      allOf: [
        { properties: { a: { type: 'string' } }, required: ['a'] },
        { properties: { b: { type: 'number' } }, required: ['b'] },
      ],
    };

    const sanitizedAllOf = sanitizeMcpSchema(allOfSchema);
    assert.equal('allOf' in sanitizedAllOf, false);
    assert.deepEqual(sanitizedAllOf.required, ['a', 'b']);
    assert.deepEqual(Object.keys(sanitizedAllOf.properties as Record<string, unknown>).sort(), [
      'a',
      'b',
    ]);
  });
});

describe('LoopbackMcpServer', () => {
  const servers: LoopbackMcpServer[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const server = servers.pop();
      if (server) await server.close();
    }
  });

  function createServer(opts?: ConstructorParameters<typeof LoopbackMcpServer>[0]) {
    const server = new LoopbackMcpServer(opts);
    servers.push(server);
    return server;
  }

  it('binds to 127.0.0.1 ephemeral port and enforces Origin 403, POST-only 405, auth 401, and body limit 413', async () => {
    const server = createServer({ maxBodyBytes: 256 });

    assert.throws(() => server.registerSession('before-start', []), /must be started/i);

    const bound = await server.start();
    assert.equal(bound.host, '127.0.0.1');
    assert.ok(bound.port > 0);

    const endpoint = server.registerSession('chat-1', []);
    assert.match(endpoint.url, /^http:\/\/127\.0\.0\.1:\d+\/mcp\/[A-Za-z0-9_-]{16}$/);
    assert.equal(endpoint.token.length, 32);
    // Secret bearer token is never embedded in the URL (prevents ps aux / argv leaks).
    assert.equal(endpoint.url.includes(endpoint.token), false);

    // 1. Browser Origin header -> 403 (even on GET or valid POST).
    const originRes = await fetch(endpoint.url, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        Authorization: `Bearer ${endpoint.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
    assert.equal(originRes.status, 403);

    // 2. GET -> 405 with Allow: POST.
    const getRes = await fetch(endpoint.url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${endpoint.token}` },
    });
    assert.equal(getRes.status, 405);
    assert.equal(getRes.headers.get('allow'), 'POST');

    // 3. Unknown route -> 404.
    const notFoundRes = await postJsonRpc(`${server.getBaseUrl()}/unknown`, {
      jsonrpc: '2.0',
      id: 1,
      method: 'ping',
    });
    assert.equal(notFoundRes.status, 404);

    // 4. Invalid path token -> 401.
    const badPathToken = await postJsonRpc(`${server.getBaseUrl()}/mcp/wrong-token-value`, {
      jsonrpc: '2.0',
      id: 1,
      method: 'ping',
    });
    assert.equal(badPathToken.status, 401);

    // 5. Valid path token + wrong Authorization header -> 401.
    const badBearer = await postJsonRpc(
      endpoint.url,
      { jsonrpc: '2.0', id: 1, method: 'ping' },
      { Authorization: 'Bearer wrong-secret' },
    );
    assert.equal(badBearer.status, 401);

    // 6. Valid route without Authorization header -> 401 (Bearer token is mandatory).
    const missingBearer = await postJsonRpc(endpoint.url, {
      jsonrpc: '2.0',
      id: 1,
      method: 'ping',
    });
    assert.equal(missingBearer.status, 401);

    // 7. Valid path token with matching Authorization header -> 200.
    const bearerOk = await postJsonRpc(
      endpoint.url,
      { jsonrpc: '2.0', id: 2, method: 'ping' },
      { Authorization: `Bearer ${endpoint.token}` },
    );
    assert.equal(bearerOk.status, 200);
    assert.deepEqual(bearerOk.json, { jsonrpc: '2.0', id: 2, result: {} });

    // 8. Oversized body (> 256 bytes) -> 413 (with Content-Length and chunked transfer).
    const oversizedPayload = JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'ping',
      params: { pad: 'x'.repeat(512) },
    });
    const tooLarge = await postJsonRpc(endpoint.url, oversizedPayload, {
      Authorization: `Bearer ${endpoint.token}`,
    });
    assert.equal(tooLarge.status, 413);

    const chunkedStatus = await new Promise<number>((resolve, reject) => {
      const urlObj = new URL(endpoint.url);
      const req = http.request(
        {
          hostname: urlObj.hostname,
          port: Number(urlObj.port),
          path: urlObj.pathname,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Transfer-Encoding': 'chunked',
            Authorization: `Bearer ${endpoint.token}`,
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
      req.write('{"jsonrpc":"2.0","id":4,"method":"ping","params":{"pad":"');
      req.write('y'.repeat(400));
      req.end('"}}');
    });
    assert.equal(chunkedStatus, 413);
  });

  it('implements MCP JSON-RPC 2.0 initialize, notifications/initialized, tools/list sanitization, and tools/call', async () => {
    const server = createServer();
    await server.start();

    const echoTool: LoopbackMcpTool = {
      name: 'echo_plan',
      description: 'Echoes input',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string', pattern: '^[A-Za-z]+$' },
        },
        oneOf: [{ properties: { summary: { type: 'string' } } }],
        required: ['title'],
      },
      async execute(input, ctx) {
        assert.equal(ctx.chatId, 'chat-alpha');
        assert.equal(ctx.signal.aborted, false);
        return {
          content: [{ type: 'text', text: `Echo: ${String(input.title)}` }],
          structuredContent: { echoed: input.title, callId: ctx.callId },
        };
      },
    };

    const endpoint = server.registerSession('chat-alpha', [echoTool], { eager: true });
    assert.equal(endpoint.eager, true);
    const authHeaders = { Authorization: `Bearer ${endpoint.token}` };

    // initialize negotiation for 2025-03-26 and 2025-11-25
    const initOld = await postJsonRpc(
      endpoint.url,
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
      authHeaders,
    );
    assert.equal(initOld.status, 200);
    assert.deepEqual(initOld.json, {
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'constructive', version: '0.1.0' },
      },
    });

    const initFallback = await postJsonRpc(
      endpoint.url,
      { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } },
      authHeaders,
    );
    assert.equal(
      (initFallback.json as Record<string, Record<string, unknown>>).result.protocolVersion,
      '2025-11-25',
    );

    // notifications/initialized -> 202 Accepted
    const notif = await postJsonRpc(
      endpoint.url,
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      authHeaders,
    );
    assert.equal(notif.status, 202);
    assert.equal(notif.text, '');

    // tools/list returns sanitized schema
    const listRes = await postJsonRpc(
      endpoint.url,
      { jsonrpc: '2.0', id: 3, method: 'tools/list' },
      authHeaders,
    );
    assert.equal(listRes.status, 200);
    const listedTools = (listRes.json as Record<string, Record<string, unknown>>).result
      .tools as Array<Record<string, unknown>>;
    assert.equal(listedTools.length, 1);
    assert.equal(listedTools[0].name, 'echo_plan');
    const schema = listedTools[0].inputSchema as Record<string, unknown>;
    assert.equal('oneOf' in schema, false);
    const props = schema.properties as Record<string, Record<string, unknown>>;
    assert.equal('pattern' in props.title, false);
    assert.ok('summary' in props);

    // tools/call executes and returns content + structuredContent
    const callRes = await postJsonRpc(
      endpoint.url,
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'echo_plan', arguments: { title: 'Roadmap' } },
      },
      authHeaders,
    );
    assert.equal(callRes.status, 200);
    const callResult = (callRes.json as Record<string, Record<string, unknown>>).result;
    assert.deepEqual(callResult.content, [{ type: 'text', text: 'Echo: Roadmap' }]);
    assert.equal((callResult.structuredContent as Record<string, unknown>).echoed, 'Roadmap');

    // Unknown tool returns isError: true
    const missingTool = await postJsonRpc(
      endpoint.url,
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'does_not_exist', arguments: {} },
      },
      authHeaders,
    );
    assert.equal(missingTool.status, 200);
    assert.equal(
      (missingTool.json as Record<string, Record<string, unknown>>).result.isError,
      true,
    );
  });

  it('strictly isolates concurrent sessions on one server and revokes tokens on unregisterSession', async () => {
    const server = createServer();
    await server.start();

    const endpointA = server.registerSession('chat-a', [
      {
        name: 'tool_a',
        description: 'Only in A',
        inputSchema: { type: 'object', properties: {} },
        async execute() {
          return { content: [{ type: 'text', text: 'from-a' }] };
        },
      },
    ]);
    const endpointB = server.registerSession('chat-b', [
      {
        name: 'tool_b',
        description: 'Only in B',
        inputSchema: { type: 'object', properties: {} },
        async execute() {
          return { content: [{ type: 'text', text: 'from-b' }] };
        },
      },
    ]);

    assert.notEqual(endpointA.token, endpointB.token);

    // Cross-session token mismatch -> 401
    const crossAuth = await postJsonRpc(
      endpointA.url,
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { Authorization: `Bearer ${endpointB.token}` },
    );
    assert.equal(crossAuth.status, 401);

    // Session A cannot call Session B's tool
    const callBFromA = await postJsonRpc(
      endpointA.url,
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'tool_b', arguments: {} } },
      { Authorization: `Bearer ${endpointA.token}` },
    );
    assert.equal((callBFromA.json as Record<string, Record<string, unknown>>).result.isError, true);

    // Unregistering A revokes A while B continues working
    assert.equal(server.unregisterSession('chat-a'), true);
    const afterUnregisterA = await postJsonRpc(
      endpointA.url,
      { jsonrpc: '2.0', id: 3, method: 'ping' },
      { Authorization: `Bearer ${endpointA.token}` },
    );
    assert.equal(afterUnregisterA.status, 401);

    const stillWorksB = await postJsonRpc(
      endpointB.url,
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'tool_b', arguments: {} } },
      { Authorization: `Bearer ${endpointB.token}` },
    );
    assert.equal(stillWorksB.status, 200);
    assert.deepEqual((stillWorksB.json as Record<string, Record<string, unknown>>).result.content, [
      { type: 'text', text: 'from-b' },
    ]);
  });

  it('aborts tool AbortController when HTTP client disconnects mid-call without falsely aborting normal calls', async () => {
    const server = createServer();
    await server.start();

    let startedResolve!: () => void;
    const toolStarted = new Promise<void>((resolve) => {
      startedResolve = resolve;
    });
    let abortedResolve!: () => void;
    const toolAborted = new Promise<void>((resolve) => {
      abortedResolve = resolve;
    });

    const hangingTool: LoopbackMcpTool = {
      name: 'wait_forever',
      description: 'Waits for abort',
      inputSchema: { type: 'object', properties: {} },
      execute(_input, ctx) {
        startedResolve();
        return new Promise((resolve) => {
          ctx.signal.addEventListener('abort', () => {
            abortedResolve();
            resolve({ isError: true, content: [{ type: 'text', text: 'aborted' }] });
          });
        });
      },
    };

    const quickDelayedTool: LoopbackMcpTool = {
      name: 'quick_delayed',
      description: 'Waits 40ms then succeeds',
      inputSchema: { type: 'object', properties: {} },
      async execute(_input, ctx) {
        await new Promise((resolve) => setTimeout(resolve, 40));
        assert.equal(ctx.signal.aborted, false);
        return { content: [{ type: 'text', text: 'completed-cleanly' }] };
      },
    };

    const endpoint = server.registerSession('chat-abort', [hangingTool, quickDelayedTool]);

    // First verify normal async tool does NOT get falsely aborted after req body ends.
    const normalRes = await postJsonRpc(
      endpoint.url,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'quick_delayed', arguments: {} },
      },
      { Authorization: `Bearer ${endpoint.token}` },
    );
    assert.equal(normalRes.status, 200);
    assert.deepEqual((normalRes.json as Record<string, Record<string, unknown>>).result.content, [
      { type: 'text', text: 'completed-cleanly' },
    ]);

    // Now drop the TCP connection mid-call and verify AbortSignal fires promptly.
    const urlObj = new URL(endpoint.url);
    const payload = JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'wait_forever', arguments: {} },
    });

    const req = http.request({
      hostname: urlObj.hostname,
      port: Number(urlObj.port),
      path: urlObj.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        Authorization: `Bearer ${endpoint.token}`,
      },
    });
    req.on('error', () => {
      // Expected when we intentionally destroy the client socket.
    });
    req.write(payload);
    req.end();

    await toolStarted;
    req.destroy();

    await Promise.race([
      toolAborted,
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error('Expected tool AbortSignal to fire on disconnect')),
          1500,
        ),
      ),
    ]);
  });

  it('supports patience timeout, onProgress reporting, and constructive_tool_status polling', async () => {
    const progressEvents: LoopbackMcpProgressEvent[] = [];
    const server = createServer({
      patienceMs: 70,
      enableStatusTool: true,
      onProgress: (ev) => {
        progressEvents.push(ev);
      },
    });
    await server.start();

    let finishTool!: () => void;
    const allowFinish = new Promise<void>((resolve) => {
      finishTool = resolve;
    });

    let signalWasAborted = false;
    const slowInteractiveTool: LoopbackMcpTool = {
      name: 'render_variants',
      description: 'Waits for user selection',
      inputSchema: { type: 'object', properties: {} },
      async execute(_input, ctx) {
        ctx.reportProgress({ message: 'Waiting for user pick', step: 1, total: 2 });
        await allowFinish;
        signalWasAborted = ctx.signal.aborted;
        ctx.reportProgress({ message: 'User picked variant B', step: 2, total: 2 });
        return {
          content: [{ type: 'text', text: 'Selected variant B' }],
          structuredContent: { variant: 'B' },
        };
      },
    };

    const endpoint = server.registerSession('chat-patience', [slowInteractiveTool]);
    const authHeaders = { Authorization: `Bearer ${endpoint.token}` };

    // tools/list should advertise both render_variants and constructive_tool_status.
    const listRes = await postJsonRpc(
      endpoint.url,
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      authHeaders,
    );
    const toolNames = (
      (listRes.json as Record<string, Record<string, unknown>>).result.tools as Array<{
        name: string;
      }>
    ).map((t) => t.name);
    assert.ok(toolNames.includes('render_variants'));
    assert.ok(toolNames.includes(TOOL_STATUS_NAME));

    // Initial call hits patience timeout and resolves gracefully with [STILL_RUNNING].
    const callRes = await postJsonRpc(
      endpoint.url,
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'render_variants', arguments: {} },
      },
      authHeaders,
    );
    assert.equal(callRes.status, 200);
    const result = (callRes.json as Record<string, Record<string, unknown>>).result;
    assert.equal(result.isError, false);
    const content = result.content as Array<{ type: string; text: string }>;
    assert.match(content[0].text, /^\[STILL_RUNNING\]/);
    const meta = result._meta as { constructiveStillRunning: boolean; callId: string };
    assert.equal(meta.constructiveStillRunning, true);
    assert.ok(meta.callId.startsWith('call_'));

    // Progress event fired with expected metadata.
    assert.equal(progressEvents.length, 1);
    assert.equal(progressEvents[0].chatId, 'chat-patience');
    assert.equal(progressEvents[0].callId, meta.callId);
    assert.equal(progressEvents[0].toolName, 'render_variants');
    assert.equal(progressEvents[0].message, 'Waiting for user pick');

    // Polling constructive_tool_status while still running reports STILL_RUNNING.
    const pollRunning = await postJsonRpc(
      endpoint.url,
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: TOOL_STATUS_NAME, arguments: { callId: meta.callId } },
      },
      authHeaders,
    );
    const runningResult = (pollRunning.json as Record<string, Record<string, unknown>>).result;
    assert.equal(
      (runningResult._meta as { constructiveStillRunning?: boolean })?.constructiveStillRunning,
      true,
    );

    // Complete background tool and poll again for final result.
    finishTool();
    await new Promise((resolve) => setTimeout(resolve, 25));

    assert.equal(signalWasAborted, false);
    assert.equal(progressEvents.length, 2);

    const pollDone = await postJsonRpc(
      endpoint.url,
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: TOOL_STATUS_NAME, arguments: { callId: meta.callId } },
      },
      authHeaders,
    );
    const doneResult = (pollDone.json as Record<string, Record<string, unknown>>).result;
    assert.deepEqual(doneResult.content, [{ type: 'text', text: 'Selected variant B' }]);
    assert.deepEqual(doneResult.structuredContent, { variant: 'B' });
  });

  it('disables Node HTTP request timeouts and supports abortSessionCalls while keeping session registered', async () => {
    const server = createServer({ patienceMs: 500, enableStatusTool: true });
    await server.start();

    const rawHttpServer = (server as unknown as { server?: http.Server }).server;
    assert.ok(rawHttpServer);
    assert.equal(rawHttpServer.requestTimeout, 0);
    assert.equal(rawHttpServer.timeout, 0);

    assert.equal(server.abortSessionCalls('unknown-chat'), 0);

    let callStartedResolve!: () => void;
    const callStarted = new Promise<void>((resolve) => {
      callStartedResolve = resolve;
    });
    let capturedCallId = '';
    let capturedReason: unknown;

    const slowTool: LoopbackMcpTool = {
      name: 'plan_app',
      description: 'Waits for approval or abort',
      inputSchema: { type: 'object', properties: {} },
      execute(_input, ctx) {
        capturedCallId = ctx.callId;
        callStartedResolve();
        return new Promise((resolve) => {
          ctx.signal.addEventListener('abort', () => {
            capturedReason = ctx.signal.reason;
            resolve({ isError: true, content: [{ type: 'text', text: 'aborted by user' }] });
          });
        });
      },
    };

    const pingTool: LoopbackMcpTool = {
      name: 'quick_ping',
      description: 'Returns pong',
      inputSchema: { type: 'object', properties: {} },
      async execute() {
        return { content: [{ type: 'text', text: 'pong' }] };
      },
    };

    const endpoint = server.registerSession('chat-stop', [slowTool, pingTool]);
    const authHeaders = { Authorization: `Bearer ${endpoint.token}` };

    // Complete one call first so we verify finished calls are not counted by abortSessionCalls.
    const firstPing = await postJsonRpc(
      endpoint.url,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'quick_ping', arguments: {} },
      },
      authHeaders,
    );
    assert.equal(firstPing.status, 200);
    assert.equal(server.abortSessionCalls('chat-stop'), 0);

    // Start a long-running call and abort it via abortSessionCalls before patience fires.
    const slowPromise = postJsonRpc(
      endpoint.url,
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'plan_app', arguments: {} },
      },
      authHeaders,
    );

    await callStarted;
    const abortedCount = server.abortSessionCalls('chat-stop', 'User pressed Stop');
    assert.equal(abortedCount, 1);
    assert.equal(server.abortSessionCalls('chat-stop'), 0);

    const slowRes = await slowPromise;
    assert.equal(slowRes.status, 200);
    assert.ok(capturedReason instanceof Error);
    assert.equal((capturedReason as Error).message, 'User pressed Stop');

    const snapshot = server.getCallStatus('chat-stop', capturedCallId);
    assert.equal(snapshot?.status, 'aborted');
    assert.equal(typeof snapshot?.finishedAt, 'number');

    // Session stays registered so subsequent turns keep working.
    const secondPing = await postJsonRpc(
      endpoint.url,
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'quick_ping', arguments: {} },
      },
      authHeaders,
    );
    assert.equal(secondPing.status, 200);
    assert.deepEqual((secondPing.json as Record<string, Record<string, unknown>>).result.content, [
      { type: 'text', text: 'pong' },
    ]);
  });
});

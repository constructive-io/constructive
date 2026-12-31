/**
 * Integration tests for agentic-server (OpenAI-compatible gateway)
 *
 * Tests the full gateway pipeline against a mock LLM provider:
 *   - Multi-provider routing (Ollama) + request/response transforms
 *   - Identity header handling (X-Database-Id required; fail-loud when absent)
 *   - Header security (isPublic strips identity → request rejected)
 *   - Inference metering via an injected InferenceSink (fire-and-forget)
 *   - /v1/usage external reporting endpoint
 *   - Health check + provider listing
 *
 * The concrete compute_log/ModuleLoader sink lives in constructive-db; here we
 * inject a plain in-memory sink to assert the gateway's metering contract.
 */

import express from 'express';
import type { Server } from 'http';

import type { InferenceEntry } from '../src';
import { createAgenticServer } from '../src';

let mockLlmServer: Server;
let mockLlmPort: number;
let agenticServer: Server;
let agenticPort: number;

// Track requests the mock LLM receives
let llmRequests: Array<{ path: string; method: string; headers: Record<string, string | string[] | undefined>; body: any }>;
// Track entries routed to the injected sink
let sinkEntries: InferenceEntry[];
// Upstream requests whose caller (the gateway) hung up before they answered
const upstreamHangUps: string[] = [];

beforeAll(async () => {
  // Start a mock LLM provider (simulates Ollama)
  const llmApp = express();
  llmApp.use(express.json());

  llmApp.post('/api/chat', (req: any, res: any) => {
    llmRequests.push({ path: req.path, method: req.method, headers: req.headers, body: req.body });
    if (req.body?.model === 'refuses') {
      res.status(400).json({
        error: 'json: cannot unmarshal array into Go struct field ChatRequest.messages.content of type string'
      });
      return;
    }
    if (req.body?.model === 'tool-user') {
      res.json({
        message: {
          role: 'assistant',
          content: '',
          tool_calls: [{ function: { name: 'get_weather', arguments: { city: 'Paris' } } }]
        },
        done: true,
        done_reason: 'stop',
        prompt_eval_count: 12,
        eval_count: 8
      });
      return;
    }
    res.json({
      message: { role: 'assistant', content: 'Mock Ollama response' },
      prompt_eval_count: 12,
      eval_count: 8
    });
  });

  llmApp.post('/api/embed', (req: any, res: any) => {
    llmRequests.push({ path: req.path, method: req.method, headers: req.headers, body: req.body });
    if (req.body?.model === 'never-answers') {
      res.on('close', () => upstreamHangUps.push(req.path));
      return;
    }
    res.json({ embeddings: [[0.1, 0.2, 0.3, 0.4, 0.5]], prompt_eval_count: 7 });
  });

  await new Promise<void>((resolve) => {
    mockLlmServer = llmApp.listen(0, () => {
      const addr = mockLlmServer.address();
      mockLlmPort = typeof addr === 'object' && addr ? addr.port : 0;
      resolve();
    });
  });

  const app = createAgenticServer({
    providerType: 'ollama',
    providerBaseUrl: `http://localhost:${mockLlmPort}`,
    defaultModel: 'nomic-embed-text',
    inferenceSink: { logInference: (entry) => sinkEntries.push(entry) }
  });

  await new Promise<void>((resolve) => {
    agenticServer = app.listen(0, () => {
      const addr = agenticServer.address();
      agenticPort = typeof addr === 'object' && addr ? addr.port : 0;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((r, e) => agenticServer.close((err) => (err ? e(err) : r())));
  // An upstream request the gateway never hung up on would hold close() open.
  mockLlmServer.closeAllConnections();
  await new Promise<void>((r, e) => mockLlmServer.close((err) => (err ? e(err) : r())));
});

beforeEach(() => {
  llmRequests = [];
  sinkEntries = [];
});

// ─── Chat Completions ─────────────────────────────────────────────────────

describe('POST /v1/chat/completions', () => {
  it('proxies to Ollama and returns an OpenAI-compatible response', async () => {
    const res = await fetch(`http://localhost:${agenticPort}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Database-Id': 'db-test-1',
        'X-Entity-Id': 'entity-1',
        'X-Actor-Id': 'actor-1'
      },
      body: JSON.stringify({
        model: 'llama3',
        messages: [{ role: 'user', content: 'Hello' }],
        temperature: 0.2,
        max_tokens: 64
      })
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.choices).toHaveLength(1);
    expect(data.choices[0].message.content).toBe('Mock Ollama response');
    expect(data.usage.prompt_tokens).toBe(12);
    expect(data.usage.completion_tokens).toBe(8);

    expect(llmRequests).toHaveLength(1);
    expect(llmRequests[0].path).toBe('/api/chat');
    expect(llmRequests[0].body.model).toBe('llama3');
    expect(llmRequests[0].body.stream).toBe(false);
    expect(llmRequests[0].body.options).toEqual({ temperature: 0.2, num_predict: 64 });
    expect(llmRequests[0].headers['x-opencode-session']).toBeUndefined();
  });

  it('forwards x-opencode-session to the upstream provider when present', async () => {
    const res = await fetch(`http://localhost:${agenticPort}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Database-Id': 'db-opencode-1',
        'x-opencode-session': 'conv-session-99'
      },
      body: JSON.stringify({
        model: 'llama3',
        messages: [{ role: 'user', content: 'Hello OpenCode Go' }]
      })
    });

    expect(res.status).toBe(200);
    expect(llmRequests).toHaveLength(1);
    expect(llmRequests[0].headers['x-opencode-session']).toBe('conv-session-99');
  });

  it('routes a successful chat completion to the injected sink', async () => {
    await fetch(`http://localhost:${agenticPort}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Database-Id': 'db-meter-1',
        'X-Entity-Id': 'entity-meter-1',
        'X-Actor-Id': 'actor-meter-1'
      },
      body: JSON.stringify({ model: 'llama3', messages: [{ role: 'user', content: 'Test metering' }] })
    });

    await new Promise((r) => setTimeout(r, 100));

    expect(sinkEntries).toHaveLength(1);
    expect(sinkEntries[0]).toMatchObject({
      databaseId: 'db-meter-1',
      entityId: 'entity-meter-1',
      actorId: 'actor-meter-1',
      service: 'chat',
      status: 'ok',
      inputTokens: 12,
      outputTokens: 8
    });
  });

  it('forwards task-correlation headers into the sink entry so tokens join to the task', async () => {
    await fetch(`http://localhost:${agenticPort}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Database-Id': 'db-link-1',
        'X-Entity-Id': 'entity-link-1',
        'X-Actor-Id': 'actor-link-1',
        'X-Invocation-Id': '0190a5f0-0000-7000-8000-000000000001',
        'X-Job-Id': '4242',
        'X-Attempt': '2',
        'X-Run-Id': '0190a5f0-0000-7000-8000-000000000002'
      },
      body: JSON.stringify({ model: 'llama3', messages: [{ role: 'user', content: 'linked' }] })
    });

    await new Promise((r) => setTimeout(r, 100));

    expect(sinkEntries).toHaveLength(1);
    expect(sinkEntries[0]).toMatchObject({
      databaseId: 'db-link-1',
      entityId: 'entity-link-1',
      actorId: 'actor-link-1',
      invocationId: '0190a5f0-0000-7000-8000-000000000001',
      jobId: '4242',
      attempt: 2,
      runId: '0190a5f0-0000-7000-8000-000000000002'
    });
  });

  it('leaves linkage undefined when no correlation headers arrive and drops a malformed X-Attempt', async () => {
    await fetch(`http://localhost:${agenticPort}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Database-Id': 'db-unlinked-1',
        'X-Attempt': 'two'
      },
      body: JSON.stringify({ model: 'llama3', messages: [{ role: 'user', content: 'unlinked' }] })
    });

    await new Promise((r) => setTimeout(r, 100));

    expect(sinkEntries).toHaveLength(1);
    expect(sinkEntries[0].invocationId).toBeUndefined();
    expect(sinkEntries[0].jobId).toBeUndefined();
    expect(sinkEntries[0].attempt).toBeUndefined();
    expect(sinkEntries[0].runId).toBeUndefined();
  });

  it('flattens content parts into the single string ollama accepts', async () => {
    // pi and every other harness send `content` as parts; ollama's chat api takes
    // only a string, so the gateway is where the dialects meet.
    const res = await fetch(`http://localhost:${agenticPort}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Database-Id': 'db-parts-1' },
      body: JSON.stringify({
        model: 'llama3',
        messages: [
          { role: 'system', content: [{ type: 'text', text: 'Be brief.' }] },
          {
            role: 'user',
            content: [{ type: 'text', text: 'Hello' }, { type: 'text', text: 'world' }]
          }
        ]
      })
    });

    expect(res.status).toBe(200);
    expect(llmRequests[0].body.messages).toEqual([
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'Hello\nworld' }
    ]);
  });

  it('carries a tool-calling turn to ollama and back in the OpenAI shape', async () => {
    const tool = {
      type: 'function',
      function: { name: 'get_weather', parameters: { type: 'object', properties: { city: { type: 'string' } } } }
    };
    const res = await fetch(`http://localhost:${agenticPort}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Database-Id': 'db-tools-1' },
      body: JSON.stringify({
        model: 'tool-user',
        messages: [{ role: 'user', content: [{ type: 'text', text: 'weather in Paris?' }] }],
        tools: [tool],
        response_format: { type: 'json_object' },
        think: false,
        keep_alive: '10m',
        num_ctx: 16384
      })
    });

    expect(res.status).toBe(200);
    expect(llmRequests[0].body).toMatchObject({
      tools: [tool],
      format: 'json',
      think: false,
      keep_alive: '10m',
      options: { num_ctx: 16384 }
    });
    const data = (await res.json()) as any;
    expect(data.choices[0].finish_reason).toBe('tool_calls');
    expect(data.choices[0].message.tool_calls[0]).toMatchObject({
      type: 'function',
      function: { name: 'get_weather', arguments: '{"city":"Paris"}' }
    });
  });

  it('rejects (400) an X-LLM-Provider that is not registered rather than routing elsewhere', async () => {
    const res = await fetch(`http://localhost:${agenticPort}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Database-Id': 'db-pin-1', 'X-LLM-Provider': 'gpu-ollama' },
      body: JSON.stringify({ model: 'llama3', messages: [{ role: 'user', content: 'hi' }] })
    });

    expect(res.status).toBe(400);
    const data = (await res.json()) as any;
    expect(data.error.message).toBe("unknown provider 'gpu-ollama'; registered: ollama");
    await new Promise((r) => setTimeout(r, 50));
    expect(llmRequests).toHaveLength(0);
    expect(sinkEntries).toHaveLength(0);
  });

  it('rejects (400) a request the ollama dialect cannot express, without calling upstream', async () => {
    const res = await fetch(`http://localhost:${agenticPort}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Database-Id': 'db-bad-1' },
      body: JSON.stringify({
        model: 'llama3',
        messages: [
          { role: 'user', content: 'weather?' },
          {
            role: 'assistant',
            content: '',
            tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'get_weather', arguments: '{not json' } }]
          }
        ]
      })
    });

    expect(res.status).toBe(400);
    const data = (await res.json()) as any;
    expect(data.error.message).toMatch(/^ollama: tool call 'get_weather' carries arguments that are not JSON/);
    await new Promise((r) => setTimeout(r, 50));
    expect(llmRequests).toHaveLength(0);
    expect(sinkEntries).toHaveLength(0);
  });

  it('names the upstream reason in the error message the harness reads', async () => {
    const res = await fetch(`http://localhost:${agenticPort}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Database-Id': 'db-upstream-1' },
      body: JSON.stringify({ model: 'refuses', messages: [{ role: 'user', content: 'hi' }] })
    });

    expect(res.status).toBe(400);
    const data = (await res.json()) as any;
    expect(data.error.message).toBe(
      'ollama provider error 400: json: cannot unmarshal array into Go struct field ChatRequest.messages.content of type string'
    );
    expect(data.error.upstream).toContain('cannot unmarshal');
  });

  it('rejects the request (400) when no X-Database-Id header is present', async () => {
    const res = await fetch(`http://localhost:${agenticPort}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'llama3', messages: [{ role: 'user', content: 'no id' }] })
    });

    expect(res.status).toBe(400);
    await new Promise((r) => setTimeout(r, 50));
    expect(llmRequests).toHaveLength(0);
    expect(sinkEntries).toHaveLength(0);
  });
});

// ─── Embeddings ───────────────────────────────────────────────────────────

describe('POST /v1/embeddings', () => {
  it('proxies embedding to Ollama and returns an OpenAI-compatible response', async () => {
    const res = await fetch(`http://localhost:${agenticPort}/v1/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Database-Id': 'db-test-2',
        'X-Entity-Id': 'entity-2'
      },
      body: JSON.stringify({ model: 'nomic-embed-text', input: 'Hello world' })
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.object).toBe('list');
    expect(data.data).toHaveLength(1);
    expect(data.data[0].embedding).toEqual([0.1, 0.2, 0.3, 0.4, 0.5]);
    expect(data.usage).toEqual({ prompt_tokens: 7, completion_tokens: 0, total_tokens: 7 });

    expect(llmRequests).toHaveLength(1);
    expect(llmRequests[0].path).toBe('/api/embed');
    expect(llmRequests[0].body.input).toBe('Hello world');

    await new Promise((r) => setTimeout(r, 100));
    expect(sinkEntries).toHaveLength(1);
    expect(sinkEntries[0]).toMatchObject({
      databaseId: 'db-test-2', service: 'embed', status: 'ok', inputTokens: 7, totalTokens: 7
    });
  });
});

describe('a caller that hangs up', () => {
  it('stops the upstream embedding it was waiting on', async () => {
    const caller = new AbortController();
    const pending = fetch(`http://localhost:${agenticPort}/v1/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Database-Id': 'db-test-hangup' },
      body: JSON.stringify({ model: 'never-answers', input: 'abandoned' }),
      signal: caller.signal
    });
    const reached = Date.now();
    while (llmRequests.length === 0 && Date.now() - reached < 5_000) await new Promise((r) => setTimeout(r, 10));
    expect(llmRequests).toHaveLength(1);

    caller.abort();
    await expect(pending).rejects.toThrow();

    const hungUp = Date.now();
    while (upstreamHangUps.length === 0 && Date.now() - hungUp < 5_000) await new Promise((r) => setTimeout(r, 10));
    expect(upstreamHangUps).toEqual(['/api/embed']);
  });
});

// ─── Header Security (isPublic flag) ──────────────────────────────────────

describe('header security (isPublic)', () => {
  let publicServer: Server;
  let publicPort: number;
  let publicSinkEntries: InferenceEntry[];

  beforeAll(async () => {
    publicSinkEntries = [];
    const app = createAgenticServer({
      providerType: 'ollama',
      providerBaseUrl: `http://localhost:${mockLlmPort}`,
      defaultModel: 'nomic-embed-text',
      isPublic: true,
      inferenceSink: { logInference: (entry) => publicSinkEntries.push(entry) }
    });
    await new Promise<void>((resolve) => {
      publicServer = app.listen(0, () => {
        const addr = publicServer.address();
        publicPort = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((r, e) => publicServer.close((err) => (err ? e(err) : r())));
  });

  it('rejects the request (400) when isPublic=true strips identity headers', async () => {
    publicSinkEntries.length = 0;
    const res = await fetch(`http://localhost:${publicPort}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Database-Id': 'SHOULD-BE-STRIPPED',
        'X-Entity-Id': 'SHOULD-BE-STRIPPED',
        'X-Actor-Id': 'SHOULD-BE-STRIPPED'
      },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'test' }] })
    });

    expect(res.status).toBe(400);
    expect(llmRequests).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 50));
    expect(publicSinkEntries).toHaveLength(0);
  });

  it('strips task-correlation headers too, so an external client cannot pin usage onto a task', async () => {
    publicSinkEntries.length = 0;
    const res = await fetch(`http://localhost:${publicPort}/v1/usage`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Database-Id': 'SHOULD-BE-STRIPPED',
        'X-Invocation-Id': 'SHOULD-BE-STRIPPED',
        'X-Job-Id': '1',
        'X-Attempt': '1',
        'X-Run-Id': 'SHOULD-BE-STRIPPED'
      },
      body: JSON.stringify({ model: 'm', total_tokens: 1 })
    });

    expect(res.status).toBe(400);
    await new Promise((r) => setTimeout(r, 50));
    expect(publicSinkEntries).toHaveLength(0);
  });
});

// ─── Usage Reporting ──────────────────────────────────────────────────────

describe('POST /v1/usage', () => {
  it('accepts external usage reports and routes them to the sink', async () => {
    const res = await fetch(`http://localhost:${agenticPort}/v1/usage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Database-Id': 'db-usage-1' },
      body: JSON.stringify({
        model: 'nomic-embed-text',
        provider: 'ollama',
        service: 'embed',
        operation: 'external',
        input_tokens: 100,
        output_tokens: 0,
        total_tokens: 100,
        latency_ms: 42,
        status: 'ok'
      })
    });

    expect(res.status).toBe(202);
    const data = (await res.json()) as any;
    expect(data.accepted).toBe(true);
    expect(sinkEntries).toHaveLength(1);
    expect(sinkEntries[0]).toMatchObject({ databaseId: 'db-usage-1', service: 'embed', inputTokens: 100 });
  });

  it('rejects usage reports without model', async () => {
    const res = await fetch(`http://localhost:${agenticPort}/v1/usage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Database-Id': 'db-usage-2' },
      body: JSON.stringify({})
    });
    expect(res.status).toBe(400);
  });

  it('rejects usage reports without X-Database-Id', async () => {
    const res = await fetch(`http://localhost:${agenticPort}/v1/usage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'nomic-embed-text' })
    });
    expect(res.status).toBe(400);
  });
});

// ─── Health & Providers ───────────────────────────────────────────────────

describe('GET /healthz', () => {
  it('reports liveness', async () => {
    const res = await fetch(`http://localhost:${agenticPort}/healthz`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data).toEqual({ status: 'ok' });
  });
});

describe('GET /v1/providers', () => {
  it('lists configured providers', async () => {
    const res = await fetch(`http://localhost:${agenticPort}/v1/providers`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    expect(data.providers).toHaveLength(1);
    expect(data.providers[0].type).toBe('ollama');
    expect(data.providers[0].name).toBe('ollama');
  });
});

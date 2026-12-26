import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import type { HarnessTurnCallbacks } from '../src/harness';
import { HostEngine } from '../src/host-engine';
import { createPiHostHarness } from '../src/pi-harness';
import { until } from './test-helpers';

interface ChatMessage {
  role: string;
  content: unknown;
}

/** Answers like an OpenAI-compatible provider, for the real Pi SDK to talk to. */
const startProvider = async (reply: (messages: ChatMessage[]) => object | number) => {
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const answer = reply(JSON.parse(body).messages);
    if (typeof answer === 'number') {
      res.writeHead(answer, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: `refused with ${answer}` } }));
      return;
    }
    const send = (choice: object) =>
      res.write(
        `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'fake', choices: [{ index: 0, ...choice }] })}\n\n`,
      );
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    send({ delta: { role: 'assistant', ...answer } });
    send({ delta: {}, finish_reason: 'tool_calls' in answer ? 'tool_calls' : 'stop' });
    res.end('data: [DONE]\n\n');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pi-harness-')));
  const agentDir = path.join(root, 'agent');
  const cwd = path.join(root, 'workspace');
  fs.mkdirSync(agentDir);
  fs.mkdirSync(cwd);
  fs.writeFileSync(
    path.join(agentDir, 'models.json'),
    JSON.stringify({
      providers: {
        fake: {
          baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
          api: 'openai-completions',
          apiKey: 'k',
          models: [{ id: 'fake', name: 'Fake', contextWindow: 10_000, maxTokens: 1_000 }],
        },
      },
    }),
  );
  return {
    cwd,
    harness: () => createPiHostHarness({ agentDir, sessionsDir: path.join(root, 'sessions') }),
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
};

const callbacks = new Proxy({} as HarnessTurnCallbacks, { get: () => () => {} });
const model = { provider: 'fake', id: 'fake' };
const signal = new AbortController().signal;

const home = process.env.HOME;
beforeAll(() => {
  process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-home-'));
});
afterAll(() => {
  fs.rmSync(process.env.HOME!, { recursive: true, force: true });
  process.env.HOME = home;
});

it('lists the configured models', async () => {
  const provider = await startProvider(() => ({ content: 'hi' }));
  const harness = await provider.harness();
  expect(await harness.listModels()).toContainEqual({
    provider: 'fake',
    id: 'fake',
    name: 'Fake',
    reasoning: false,
  });
  await provider.close();
});

it('fails the turn when the provider refuses it', async () => {
  const provider = await startProvider(() => 401);
  const harness = await provider.harness();
  const session = await harness.createSession({ chatId: 'c', cwd: provider.cwd, model });
  await expect(
    session.runTurn({ turnId: 't', prompt: 'go', signal, callbacks }),
  ).rejects.toThrow(/401/);
  await session.dispose();
  await provider.close();
});

it('a restarted host reopens the chat it had', async () => {
  const seen: string[] = [];
  const provider = await startProvider((messages) => {
    seen.push(JSON.stringify(messages.filter((m) => m.role !== 'system')));
    return { content: 'noted' };
  });
  for (const prompt of ['remember blue', 'which colour']) {
    const harness = await provider.harness();
    const session = await harness.createSession({ chatId: 'c', cwd: provider.cwd, model });
    const { finalText } = await session.runTurn({ turnId: 't', prompt, signal, callbacks });
    expect(finalText).toBe('noted');
    await session.dispose();
  }
  expect(seen[1]).toContain('remember blue');
  expect(seen[1]).toContain('which colour');
  await provider.close();
});

it('stopping work kills the command a tool is running', async () => {
  const provider = await startProvider(() => ({
    tool_calls: [
      {
        index: 0,
        id: 'call',
        type: 'function',
        function: { name: 'bash', arguments: '{"command":"echo $$ > pid; sleep 300"}' },
      },
    ],
  }));
  const engine = new HostEngine({
    harness: await provider.harness(),
    initialWorkspaces: [{ id: 'ws', cwd: provider.cwd }],
    defaultPermissionMode: 'full',
  });
  const chat = await engine.createChat({ workspaceId: 'ws' });
  await engine.setModel(chat.id, model.provider, model.id);
  await engine.prompt(chat.id, { text: 'go' });
  const pid = await until(async () => {
    const file = path.join(provider.cwd, 'pid');
    return fs.existsSync(file) && Number(fs.readFileSync(file, 'utf8'));
  });
  expect(() => process.kill(pid, 0)).not.toThrow();

  await engine.stopWork('revoked');
  await until(async () => {
    try {
      return !process.kill(pid, 0);
    } catch {
      return true;
    }
  });
  await engine.dispose();
  await provider.close();
});

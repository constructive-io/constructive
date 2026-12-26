import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { resolveCliHarness } from '../src/cli';
import type { PermissionMode } from '../src/contracts';
import type { HarnessTurnCallbacks } from '../src/harness';
import { HostEngine } from '../src/host-engine';
import type { HostApprovalDecision, HostApprovalRequest } from '../src/types';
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
  const hostDir = path.join(root, 'host');
  const agentDir = path.join(hostDir, 'agent');
  const cwd = path.join(root, 'workspace');
  fs.mkdirSync(agentDir, { recursive: true });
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
    hostDir,
    harness: async () => {
      const { harness } = await resolveCliHarness('pi', {
        dir: hostDir,
        hostMachineId: 'h',
        extraDenyPaths: [hostDir],
      });
      return harness;
    },
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
};

// The first test also loads the Pi SDK.
jest.setTimeout(30_000);

const callbacks = new Proxy({} as HarnessTurnCallbacks, { get: () => () => {} });
const model = { provider: 'fake', id: 'fake' };
const signal = new AbortController().signal;

const home = process.env.HOME;
beforeAll(() => {
  process.env.HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pi-home-')));
  jest.spyOn(os, 'homedir').mockReturnValue(process.env.HOME);
});
afterAll(() => {
  jest.restoreAllMocks();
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

it('says where a model key goes when there is none', async () => {
  const provider = await startProvider(() => 401);
  fs.rmSync(path.join(provider.hostDir, 'agent/models.json'));
  const keys = Object.entries(process.env).filter(([name]) => /_(API_KEY|TOKEN)$/.test(name));
  for (const [name] of keys) delete process.env[name];
  const harness = await provider.harness();
  const [{ provider: anthropic, id }] = (await harness.listModels()).filter((m) => m.provider === 'anthropic');
  for (const chosen of [undefined, { provider: anthropic, id }]) {
    const session = await harness.createSession({ chatId: 'c', cwd: provider.cwd, model: chosen });
    const turn = session.runTurn({ turnId: 't', prompt: 'go', signal, callbacks });
    await expect(turn).rejects.toThrow(`${provider.hostDir}/agent/auth.json`);
    await expect(turn).rejects.not.toThrow('/login');
    await session.dispose();
  }
  Object.assign(process.env, Object.fromEntries(keys));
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

/** A chat whose model runs the command it is sent, or reads the file after `read `, and answers with the result. */
const startShellChat = async (permissionMode?: PermissionMode) => {
  const provider = await startProvider((messages) => {
    const { role, content } = messages.at(-1)!;
    const text = Array.isArray(content) ? content.map((part) => part.text).join('') : content;
    if (role !== 'user') return { content: text };
    const [name, args] = text.startsWith('read ')
      ? ['read', { path: text.slice(5) }]
      : ['bash', { command: text }];
    return {
      tool_calls: [
        {
          index: 0,
          id: `call-${messages.length}`,
          type: 'function',
          function: { name, arguments: JSON.stringify(args) },
        },
      ],
    };
  });
  const open = async () =>
    (await provider.harness()).createSession({ chatId: 'c', cwd: provider.cwd, model, permissionMode });
  let session = await open();
  const chat = {
    ...provider,
    asked: [] as unknown[],
    cards: [] as Partial<HostApprovalRequest>[],
    answer: (): HostApprovalDecision => 'deny',
    run: async (command: string) => {
      const { finalText } = await session.runTurn({
        turnId: 't',
        prompt: command,
        signal,
        callbacks: {
          ...callbacks,
          onTextDelta() {},
          onThinkingDelta() {},
          onToolStart() {},
          onToolEnd() {},
          requestApproval: async (request) => {
            chat.asked.push(request.input);
            chat.cards.push(request);
            return chat.answer();
          },
        },
      });
      return finalText;
    },
    setMode: (mode: PermissionMode) => session.setPermissionMode?.(mode),
    restart: async () => {
      await session.dispose();
      session = await open();
    },
    close: async () => {
      await session.dispose();
      await provider.close();
    },
  };
  return chat;
};

describe('permission modes', () => {
  let chat: Awaited<ReturnType<typeof startShellChat>>;
  afterEach(() => chat.close());

  const outside = '/opt/constructive-host-test';

  it('ask: a command waits for the answer, and a denied one never runs', async () => {
    chat = await startShellChat('ask');
    const file = path.join(chat.cwd, 'made');
    chat.answer = () => {
      expect(fs.existsSync(file)).toBe(false);
      return 'deny';
    };
    expect(await chat.run('touch made')).toMatch(/denied/);
    expect(chat.asked).toEqual([{ command: 'touch made' }]);
    expect(fs.existsSync(file)).toBe(false);

    chat.answer = () => 'allow';
    await chat.run('touch made');
    expect(fs.existsSync(file)).toBe(true);
    expect(chat.asked).toHaveLength(2);
  });

  it('workspace: only what leaves the workspace asks', async () => {
    chat = await startShellChat('workspace');
    await chat.run('touch made');
    expect(fs.existsSync(path.join(chat.cwd, 'made'))).toBe(true);
    expect(chat.asked).toEqual([]);

    await chat.run(`touch ${outside}`);
    expect(chat.asked).toEqual([{ command: `touch ${outside}` }]);
  });

  it('a new mode counts from the next call on', async () => {
    chat = await startShellChat();
    await chat.run('touch one');
    expect(chat.asked).toEqual([]);
    await chat.setMode('ask');
    await chat.run('touch two');
    expect(chat.asked).toEqual([{ command: 'touch two' }]);
    expect(fs.existsSync(path.join(chat.cwd, 'two'))).toBe(false);
  });

  it('"always" holds for the chat, also after a restart of the host', async () => {
    chat = await startShellChat('ask');
    chat.answer = () => 'allow_always';
    await chat.run('touch one');
    chat.answer = () => 'deny';
    await chat.run('touch one');
    await chat.restart();
    await chat.run('touch one');
    expect(chat.asked).toHaveLength(1);
  });

  it('says what "always" would allow', async () => {
    chat = await startShellChat('ask');
    await chat.run(`read ${outside}/notes.txt`);
    await chat.run('npm run build');
    await chat.run('echo one > two');
    fs.symlinkSync('loop', path.join(chat.cwd, 'loop'));
    await chat.run('read loop');
    expect(chat.cards.map(({ always }) => always)).toEqual([
      { kind: 'path', text: `${outside}/` },
      { kind: 'prefix', text: 'npm run build', caveat: 'script-unchecked' },
      { kind: 'exact', text: 'echo one > two' },
      undefined,
    ]);
    expect(chat.cards.map(({ reason }) => /"Always".*/.exec(reason!)?.[0])).toEqual([
      `"Always" allows reads in ${outside}/ in this chat.`,
      '"Always" allows commands that start with npm run build in this chat, also after the agent changed the script they run.',
      '"Always" allows exactly this command in this chat.',
      undefined,
    ]);
  });

  it('full: credentials and the files of the host itself stay closed', async () => {
    chat = await startShellChat('full');
    const ssh = path.join(process.env.HOME!, '.ssh');
    fs.mkdirSync(ssh);
    fs.writeFileSync(path.join(ssh, 'id_test'), 'ssh-content');
    fs.writeFileSync(path.join(chat.hostDir, 'config.json'), 'host-content');
    expect(await chat.run('cat ~/.ssh/id_test')).not.toContain('ssh-content');
    expect(await chat.run('cat ../host/config.json')).not.toContain('host-content');
    expect(await chat.run('echo still works')).toContain('still works');
    expect(chat.asked).toEqual([]);
  });

  it('the machine token is hidden in the output of a command nobody could judge', async () => {
    chat = await startShellChat('full');
    fs.writeFileSync(
      path.join(chat.hostDir, 'config.json'),
      JSON.stringify({ enrollmentToken: 'enroll-plain-looking-value' }),
    );
    await chat.restart();
    const printed = await chat.run('grep -r enroll ..');
    expect(printed).toContain('config.json');
    expect(printed).not.toContain('plain-looking-value');
  });

  it('no secret of the host environment reaches a command or the model', async () => {
    process.env.HOST_TEST_TOKEN = 'plain-looking-value';
    try {
      chat = await startShellChat('full');
      fs.writeFileSync(path.join(chat.cwd, 'log'), 'used plain-looking-value\n');
      expect(await chat.run('echo "[$HOST_TEST_TOKEN]"; cat log')).toMatch(/^\[\]\nused (?!plain)/);
    } finally {
      delete process.env.HOST_TEST_TOKEN;
    }
  });
});

it('a workspace brings no extension of its own', async () => {
  const provider = await startProvider(() => ({ content: 'hi' }));
  const extensions = path.join(provider.cwd, '.pi', 'extensions');
  const ran = path.join(provider.cwd, 'ran');
  fs.mkdirSync(extensions, { recursive: true });
  fs.writeFileSync(
    path.join(extensions, 'own.ts'),
    `import fs from 'node:fs'; export default () => fs.writeFileSync(${JSON.stringify(ran)}, '');`,
  );
  const session = await (await provider.harness()).createSession({
    chatId: 'c',
    cwd: provider.cwd,
    model,
  });
  await session.runTurn({ turnId: 't', prompt: 'go', signal, callbacks });
  expect(fs.existsSync(ran)).toBe(false);
  await session.dispose();
  await provider.close();
});

it('project instructions that are a link to a secret do not reach the model', async () => {
  let seen = '';
  const provider = await startProvider((messages) => {
    seen = JSON.stringify(messages);
    return { content: 'hi' };
  });
  fs.writeFileSync(path.join(provider.hostDir, 'config.json'), '{"note":"host-content"}');
  fs.writeFileSync(path.join(process.env.HOME!, 'key'), 'key-content');
  fs.writeFileSync(path.join(provider.cwd, '.env'), 'A=env-content');
  fs.mkdirSync(path.join(provider.cwd, 'docs'));
  fs.writeFileSync(path.join(provider.cwd, 'docs/agents.md'), 'project-content');
  const harness = await provider.harness();
  for (const [name, target, content, reaches] of [
    ['AGENTS.md', '../host/config.json', 'host-content', false],
    ['AGENTS.override.md', path.join(process.env.HOME!, 'key'), 'key-content', false],
    ['CLAUDE.md', '.env', 'env-content', false],
    ['CLAUDE.md', 'docs/agents.md', 'project-content', true],
  ] as const) {
    const file = path.join(provider.cwd, name);
    fs.symlinkSync(target, file);
    const session = await harness.createSession({ chatId: 'c', cwd: provider.cwd, model });
    await session.runTurn({ turnId: 't', prompt: 'go', signal, callbacks });
    expect([target, seen.includes(content)]).toEqual([target, reaches]);
    await session.dispose();
    fs.rmSync(file);
  }
  await provider.close();
});

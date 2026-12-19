import type {
  CreateAgentSessionOptions,
  CreateAgentSessionResult,
  ModelRuntime,
  ResourceLoader,
  SessionManager
} from '@earendil-works/pi-coding-agent';

import { createEmbeddedCodingSession, promptEmbeddedSession } from '../src';

it('embeds a restored session with the caller’s Pi, loader, and lanes', async () => {
  const sessionManager = {} as SessionManager;
  const modelRuntime = {} as ModelRuntime;
  const loader = {} as ResourceLoader;
  const bindExtensions = jest.fn();
  const dispose = jest.fn();
  const abort = jest.fn(async () => {});
  let finishShutdown!: () => void;
  const shutdown = new Promise<void>((resolve) => { finishShutdown = resolve; });
  const emit = jest.fn(() => shutdown);
  const session = {
    abort, bindExtensions, dispose, extensionRunner: { emit }
  } as unknown as CreateAgentSessionResult['session'];
  const createAgentSession = jest.fn(async (_options: CreateAgentSessionOptions) => ({
    session,
    extensionsResult: {} as CreateAgentSessionResult['extensionsResult']
  }));
  const createResourceLoader = jest.fn(() => loader);
  const extension = jest.fn();

  const embedded = await createEmbeddedCodingSession({
    pi: {
      createAgentSession,
      DefaultResourceLoader: jest.fn(() => { throw new Error('must use the supplied loader'); })
    },
    runId: 'run-1',
    cwd: '/work',
    agentDir: '/agent',
    session: { sessionManager, modelRuntime },
    createResourceLoader,
    extensions: [extension],
    log: { store: { append: async () => [] } },
    permissions: {
      engine: {} as NonNullable<Parameters<typeof createEmbeddedCodingSession>[0]['permissions']>['engine'],
      getMode: () => 'full'
    }
  });

  const { log, permissions } = embedded.run.lanes;
  expect(log?.flush).toEqual(expect.any(Function));
  expect(permissions?.chatGrants).toEqual([]);
  expect(createResourceLoader).toHaveBeenCalledWith({
    cwd: '/work',
    agentDir: '/agent',
    extensionFactories: [log?.extension, permissions?.extension, extension]
  });
  expect(createAgentSession).toHaveBeenCalledWith({
    cwd: '/work', agentDir: '/agent', sessionManager, modelRuntime, resourceLoader: loader
  });
  expect(embedded.session).toBe(session);
  expect(embedded.resourceLoader).toBe(loader);
  expect(bindExtensions).toHaveBeenCalledWith({});
  const flush = jest.spyOn(embedded.run, 'flush');
  const closing = embedded.close();
  expect(embedded.close()).toBe(closing);
  await Promise.resolve();
  await Promise.resolve();
  expect(abort).toHaveBeenCalledTimes(1);
  expect(emit).toHaveBeenCalledWith({ type: 'session_shutdown', reason: 'quit' });
  expect(emit).toHaveBeenCalledTimes(1);
  expect(flush).not.toHaveBeenCalled();
  expect(dispose).not.toHaveBeenCalled();
  finishShutdown();
  await closing;
  expect(flush).toHaveBeenCalledTimes(1);
  expect(dispose).toHaveBeenCalledTimes(1);
});

function testPi(abort = jest.fn(async () => {})) {
  const dispose = jest.fn();
  const emit = jest.fn<Promise<void>, []>(async () => {});
  const session = {
    abort, bindExtensions: jest.fn(), dispose, extensionRunner: { emit }
  } as unknown as CreateAgentSessionResult['session'];
  const defaults = {
    pi: {
      createAgentSession: async () => ({
        session, extensionsResult: {} as CreateAgentSessionResult['extensionsResult']
      }),
      DefaultResourceLoader: jest.fn()
    },
    runId: 'run-1',
    agentDir: '/agent',
    createResourceLoader: () => ({} as ResourceLoader)
  };
  return { defaults, dispose, emit };
}

it('rejects close on a usage delivery failure even when Pi swallows shutdown handler errors', async () => {
  const { defaults, dispose, emit } = testPi();
  const failure = new Error('usage sink unavailable');
  const embedded = await createEmbeddedCodingSession({
    ...defaults,
    metering: {
      mode: 'self-report',
      identity: { databaseId: 'db-1', runId: 'run-1' },
      sink: async () => { throw failure; }
    }
  });
  const usage = embedded.run.lanes.usageReport!;
  usage.reporter.enqueue({
    model: 'fixture', provider: 'fixture', service: 'chat', operation: 'pi/chat',
    input_tokens: 1, output_tokens: 1, total_tokens: 2, latency_ms: 0, status: 'ok'
  });
  emit.mockImplementation(async () => { await usage.flush().catch(() => {}); });

  await expect(embedded.close()).rejects.toBe(failure);
  expect(emit).toHaveBeenCalledTimes(1);
  expect(dispose).toHaveBeenCalledTimes(1);
});

it.each(['started', 'queued', 'handled'] as const)('preserves prompt options and %s preflight', async (disposition) => {
  const preflightResult = jest.fn();
  const images = [{ type: 'image' as const, data: 'eA==', mimeType: 'image/png' }];
  const result = await promptEmbeddedSession({
    async prompt(text, options) {
      expect(text).toBe('continue');
      expect(options).toMatchObject({ images, source: 'rpc', expandPromptTemplates: false });
      options?.preflightResult?.(disposition);
      expect(preflightResult).toHaveBeenCalledWith(disposition);
    }
  }, 'continue', { images, source: 'rpc', expandPromptTemplates: false, preflightResult });

  expect(result).toEqual({ status: 'accepted', disposition });
});

it('distinguishes a refusal before preflight from an error after starting', async () => {
  const error = new Error('fixture error');
  await expect(promptEmbeddedSession({
    async prompt() { throw error; }
  }, 'continue')).resolves.toEqual({ status: 'refused', disposition: undefined, error });
  await expect(promptEmbeddedSession({
    async prompt(_text, options) {
      options?.preflightResult?.('started');
      throw error;
    }
  }, 'continue')).rejects.toBe(error);
});

it('reports a throwing started callback without leaving Pi busy', async () => {
  const error = new Error('callback failed');
  let busy = false;
  const prompt = jest.fn<Promise<void>, Parameters<CreateAgentSessionResult['session']['prompt']>>(
    async (_text, options) => {
      if (busy) throw new Error('Pi is busy');
      busy = true;
      options?.preflightResult?.('started');
      await Promise.resolve();
      busy = false;
    }
  );
  await expect(promptEmbeddedSession({ prompt }, 'continue', {
    preflightResult() { throw error; }
  })).rejects.toBe(error);

  await expect(promptEmbeddedSession({ prompt }, 'continue')).resolves.toEqual({
    status: 'accepted', disposition: 'started'
  });
});

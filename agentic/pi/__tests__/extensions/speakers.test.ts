import { SPEAKER_TYPE, speakerMessage } from '@agentic-kit/run-log';
import type { ExtensionAPI, ToolDefinition } from '@earendil-works/pi-coding-agent';

import { type ChatAgent, createSpeakersExtension, HAND_OFF_TOOL } from '../../src';

const CHAT_MODEL = { provider: 'p', id: 'chat' };
const REVIEW_MODEL = { provider: 'p', id: 'review' };
const NO_KEY_MODEL = { provider: 'nokey', id: 'x' };
const MODELS = [CHAT_MODEL, REVIEW_MODEL, NO_KEY_MODEL];

const assistant: ChatAgent = { agentId: null, name: 'Assistant' };
const builder: ChatAgent = { agentId: 'builder', name: 'Builder', instructions: 'You build.' };
const reviewer: ChatAgent = {
  agentId: 'reviewer',
  name: 'Reviewer',
  instructions: 'You review.',
  model: REVIEW_MODEL,
  tools: ['read']
};

/** The parts of a pi session the extension touches, driven one event at a time. */
function chat(
  options: Partial<Parameters<typeof createSpeakersExtension>[0]> = {},
  branch: unknown[] = []
) {
  const handlers = new Map<string, (event: any, ctx: any) => any>();
  let handOff: ToolDefinition<any, any> | undefined;
  let model: unknown = CHAT_MODEL;
  let idle = true;
  const declared = ['read', 'bash'];
  const pi = {
    on: (event: string, handler: (event: any, ctx: any) => any) => handlers.set(event, handler),
    registerTool: (tool: ToolDefinition<any, any>) => {
      handOff = tool;
      declared.push(tool.name);
    },
    setModel: async (next: { provider: string }) => {
      if (next.provider === 'nokey') return false;
      model = next;
      return true;
    }
  } as unknown as ExtensionAPI;
  const speakers = createSpeakersExtension({
    assistant,
    participants: [builder, reviewer],
    maxHandoffs: 4,
    ...options
  });
  void speakers.extension(pi);
  const ctx = (signal?: AbortSignal) => ({
    model,
    signal,
    isIdle: () => idle,
    modelRegistry: {
      find: (provider: string, id: string) => MODELS.find((known) => known.provider === provider && known.id === id),
      hasConfiguredAuth: ({ provider }: { provider: string }) => provider !== 'nokey'
    },
    sessionManager: { getBranch: () => branch }
  });
  const request = () =>
    emit('context_with_system', {
      messages: [
        { role: 'system', content: '', sections: { cwd: '/' }, toolsAdded: declared.map((name) => ({ name })) },
        { role: 'user', content: 'hi' }
      ]
    }).messages;
  const emit = (type: string, event: object = {}, signal?: AbortSignal) =>
    handlers.get(type)?.({ type, ...event }, ctx(signal));
  return {
    speakers,
    start: () => emit('session_start'),
    switchBranch: (entries: unknown[]) => {
      branch.splice(0, branch.length, ...entries);
      return emit('session_tree');
    },
    prompt: async (systemPromptOptions: { forceSystemPrompt?: string } = {}) => {
      idle = false;
      const result = await emit('before_agent_start', { messageType: 'user', systemPromptOptions });
      await emit('message_start', { message: { role: 'user' } });
      return result?.message;
    },
    steer: () => emit('message_start', { message: { role: 'user' } }),
    handOff: (to: string, message = 'please') =>
      handOff!.execute('call', { to, message }, undefined, undefined, { cwd: '/' } as never),
    endTurn: (outcome = 'completed', signal?: AbortSignal) =>
      emit('turn_end', { outcome, entries: ['earlier'] }, signal),
    settle: () => {
      idle = true;
      return emit('agent_settled');
    },
    call: (toolName: string) => emit('tool_call', { toolName }),
    system: () => request()[0],
    prompted: () => request()[0].sections,
    get model() {
      return model;
    },
    get tools() {
      return request()[0].toolsAdded.map((tool: { name: string }) => tool.name);
    }
  };
}

const said = (details: object) => ({ type: 'custom_message', customType: SPEAKER_TYPE, details });

describe('createSpeakersExtension', () => {
  it('passes the turn on with the next agent’s instructions, model and tools', async () => {
    const c = chat();
    expect(await c.prompt()).toBeUndefined();
    expect(c.prompted().agent).toContain('You are Assistant');

    await c.handOff('Reviewer', 'check the migration');
    const boundary = await c.endTurn();

    expect(boundary).toEqual({
      continue: true,
      entries: [
        'earlier',
        {
          type: 'custom_message',
          ...speakerMessage({
            agentId: 'reviewer',
            name: 'Reviewer',
            at: expect.any(Number) as unknown as number,
            handoff: { from: 'Assistant', message: 'check the migration', count: 1 }
          })
        }
      ]
    });
    expect(c.prompted()).toMatchObject({ cwd: '/', agent: expect.stringContaining('You review.') });
    expect(c.model).toBe(REVIEW_MODEL);
    expect(c.tools).toEqual(['read', HAND_OFF_TOOL]);
    expect(c.call('read')).toBeUndefined();
    expect(c.call('bash')).toMatchObject({ block: true });
  });

  it('keeps the speaker’s section when another extension replaced the prompt', async () => {
    const c = chat();
    const options: { forceSystemPrompt?: string } = { forceSystemPrompt: 'The host’s prompt.' };
    c.speakers.address('reviewer');
    await c.prompt(options);
    expect(options.forceSystemPrompt).toBeUndefined();
    expect(c.system().content).toBe('The host’s prompt.');
    expect(c.prompted()).toEqual({ agent: expect.stringContaining('You review.') });
  });

  it('takes an agent’s excluded tools away', async () => {
    const c = chat({ participants: [{ ...builder, excludeTools: ['bash'] }] });
    await c.start();
    c.speakers.address('builder');
    await c.prompt();
    expect(c.tools).toEqual(['read', HAND_OFF_TOOL]);
    expect(c.call('bash')).toMatchObject({ block: true });
  });

  it('finds an agent’s model by its provider and id, and refuses one the session does not have', async () => {
    const gone = { provider: 'p', id: 'gone' };
    const c = chat({ participants: [{ ...builder, model: { ...REVIEW_MODEL } }, { ...reviewer, model: gone }] });
    await c.start();
    expect(() => c.speakers.address('reviewer')).toThrow('p/gone');
    await c.prompt();
    await expect(c.handOff('Reviewer')).rejects.toThrow('p/gone is not available here');
    await c.handOff('Builder');
    expect(c.model).toBe(REVIEW_MODEL);
  });

  it('gives the chat its own model back when the turn settles', async () => {
    const c = chat();
    await c.prompt();
    await c.handOff('Reviewer');
    await c.endTurn();
    await c.settle();

    expect(c.model).toBe(CHAT_MODEL);
  });

  it('sends the next message to the last speaker unless the user names another', async () => {
    const c = chat();
    await c.prompt();
    await c.handOff('Reviewer');
    await c.endTurn();
    await c.settle();

    expect(await c.prompt()).toBeUndefined();
    expect(c.speakers.speaker.name).toBe('Reviewer');
    await c.settle();

    c.speakers.address('builder');
    expect(await c.prompt()).toMatchObject({ details: { agentId: 'builder', name: 'Builder' } });
    expect(c.tools).toEqual(['read', 'bash', HAND_OFF_TOOL]);
    await c.settle();
    c.speakers.address(null);
    expect(await c.prompt()).toMatchObject({ details: { agentId: null, name: 'Assistant' } });
  });

  it('refuses to address an agent while one answers, or one whose model has no key', async () => {
    const c = chat({ participants: [builder, { ...reviewer, model: NO_KEY_MODEL }] });
    await c.start();
    expect(() => c.speakers.address('reviewer')).toThrow('Reviewer runs on nokey/x');
    await c.prompt();
    expect(() => c.speakers.address('builder')).toThrow(/still answering/);
    await c.settle();
    c.speakers.address('builder');
    expect(await c.prompt()).toMatchObject({ details: { name: 'Builder' } });
  });

  it('follows the speaker of the branch the user switches to', async () => {
    const c = chat({}, [said({ agentId: 'reviewer', name: 'Reviewer', at: 2 })]);
    await c.start();
    await c.switchBranch([said({ agentId: 'builder', name: 'Builder', at: 1 })]);
    expect(await c.prompt()).toBeUndefined();
    expect(c.speakers.speaker.name).toBe('Builder');
  });

  it('refuses a handoff past the limit until the user writes again', async () => {
    const c = chat({ maxHandoffs: 1 });
    await c.prompt();
    await c.handOff('Reviewer');
    await c.endTurn();
    await expect(c.handOff('Builder')).rejects.toThrow(/limit/);
    expect(await c.endTurn()).toBeUndefined();

    await c.steer();
    await expect(c.handOff('Builder')).resolves.toBeDefined();
  });

  it('refuses a second handoff in the same turn and one to itself', async () => {
    const c = chat();
    await c.prompt();
    await expect(c.handOff('Assistant')).rejects.toThrow(/You are Assistant/);
    await c.handOff('Reviewer');
    await expect(c.handOff('Builder')).rejects.toThrow(/already goes to Reviewer/);
  });

  it('keeps the speaker when the user stops the turn', async () => {
    const c = chat();
    await c.prompt();
    await c.handOff('Reviewer');
    expect(await c.endTurn('completed', AbortSignal.abort())).toBeUndefined();
    await c.handOff('Reviewer');
    expect(await c.endTurn('aborted')).toBeUndefined();
    expect(c.speakers.speaker.name).toBe('Assistant');
  });

  it('keeps the speaker when the host refuses the handoff or its model has no key', async () => {
    const left = chat({ resolveHandoff: async () => Promise.reject(new Error('Reviewer left the chat')) });
    await left.prompt();
    await expect(left.handOff('Reviewer')).rejects.toThrow('Reviewer left the chat');
    expect(await left.endTurn()).toBeUndefined();

    const noKey = chat({ participants: [{ ...builder, model: NO_KEY_MODEL }] });
    await noKey.prompt();
    await expect(noKey.handOff('Builder')).rejects.toThrow('nokey/x has no API key here');
    expect(await noKey.endTurn()).toBeUndefined();

    const newModel = chat({ resolveHandoff: async (to) => ({ ...to, model: NO_KEY_MODEL }) });
    await newModel.prompt();
    await expect(newModel.handOff('Builder')).rejects.toThrow('nokey/x has no API key here');
    await newModel.endTurn();
    await newModel.settle();
    expect(() => newModel.speakers.address('builder')).not.toThrow();
  });

  it('speaks as the agent the host resolved', async () => {
    const c = chat({ resolveHandoff: async (to) => ({ ...to, instructions: 'You review SQL.' }) });
    await c.prompt();
    await c.handOff('Reviewer');
    await c.endTurn();
    expect(c.prompted().agent).toContain('You review SQL.');
    await c.switchBranch([said({ agentId: 'reviewer', name: 'Reviewer', at: 1 })]);
    expect(c.prompted().agent).toContain('You review SQL.');
  });

  it('restores the last speaker, and says so when that agent has left', async () => {
    const saved = [said({ agentId: 'builder', name: 'Builder', at: 1 }), said({ agentId: 'reviewer', name: 'Reviewer', at: 2 })];

    const c = chat({}, saved);
    await c.start();
    expect(await c.prompt()).toBeUndefined();
    expect(c.speakers.speaker.name).toBe('Reviewer');

    const without = chat({ participants: [builder] }, saved);
    await without.start();
    expect(await without.prompt()).toMatchObject({ details: { agentId: null, name: 'Assistant' } });
  });

  it('lets the assistant answer when the last speaker’s model is gone', async () => {
    const gone = { ...reviewer, model: { provider: 'p', id: 'gone' } };
    const c = chat({ participants: [builder, gone] }, [said({ agentId: 'reviewer', name: 'Reviewer', at: 1 })]);
    await c.start();
    expect(await c.prompt()).toMatchObject({ details: { agentId: null, name: 'Assistant' } });
    expect(c.model).toBe(CHAT_MODEL);
  });

  it('numbers a repeated name so each agent can be named', async () => {
    const c = chat({ participants: [builder, { ...builder, agentId: 'builder-2' }] });
    await c.prompt();
    await c.handOff('Builder (2)');
    await c.endTurn();
    expect(c.speakers.speaker.agentId).toBe('builder-2');
  });

  it('offers no handoff when the limit is 0', () => {
    const c = chat({ maxHandoffs: 0 });
    expect(c.tools).not.toContain(HAND_OFF_TOOL);
    expect(c.prompted().agent).not.toContain(HAND_OFF_TOOL);
  });
});

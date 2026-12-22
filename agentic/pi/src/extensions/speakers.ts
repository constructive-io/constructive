/**
 * Several agents in one chat: they share one pi session and take turns in it.
 *
 * One session, because the agents share a conversation: each reads everything
 * said so far and works in the same files, and pi already runs one turn at a
 * time. What changes when the turn passes is who the model is told to be, and
 * which model and tools it has.
 *
 * A handoff happens inside the running turn, so a host's stop, busy state and
 * queue cover the whole exchange without knowing about it.
 */

import { assertSpeakerDetails, SPEAKER_TYPE, type SpeakerDetails, speakerMessage } from '@agentic-kit/run-log';
import type { ExtensionAPI, ExtensionContext, ExtensionFactory } from '@earendil-works/pi-coding-agent';
import { z } from 'zod';

import { toPiTool } from '../pi-tool';

export const HAND_OFF_TOOL = 'hand_off';

type PiModel = Parameters<ExtensionAPI['setModel']>[0];

export interface ChatAgent {
  /** The agent's registry id; null for the chat's own assistant. */
  agentId: string | null;
  name: string;
  /** What this agent is for, added to the system prompt while it speaks. */
  instructions?: string;
  /** A model the session knows, by provider and id. Defaults to the one the chat is on. */
  model?: Pick<PiModel, 'provider' | 'id'>;
  /** The only tools of the chat it may use. Defaults to all of them. */
  tools?: readonly string[];
  /** Tools taken away from whatever `tools` leaves. */
  excludeTools?: readonly string[];
}

export interface SpeakersExtensionOptions {
  /** Who answers when the user has named nobody. */
  assistant: ChatAgent;
  /** The other agents in the chat. */
  participants: readonly ChatAgent[];
  /** How often the agents may pass the turn on before one must answer the user. */
  maxHandoffs: number;
  /**
   * Asked before a handoff is accepted, for a host whose roster lives on a
   * server. Returns the agent as it is now; a throw refuses the handoff, and the
   * model reads why.
   */
  resolveHandoff?: (to: ChatAgent) => Promise<ChatAgent>;
}

export interface SpeakersExtension {
  extension: ExtensionFactory;
  /**
   * Who answers the user's next message. Without it the last speaker does, so a
   * reply to an agent's question reaches that agent. Throws while a turn runs,
   * because a message sent into one is answered by whoever speaks in it, and
   * when the agent's model has no API key, so the host can refuse the send.
   */
  address(agentId: string | null): void;
  /** Who speaks now, or spoke last. */
  readonly speaker: ChatAgent;
}

/** Names tell the agents apart for the model, so a repeated one gets a number. */
function withUniqueNames(agents: readonly ChatAgent[]): ChatAgent[] {
  const taken = new Set<string>();
  return agents.map((agent) => {
    let name = agent.name;
    for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${agent.name} (${String(n)})`;
    taken.add(name.toLowerCase());
    return { ...agent, name };
  });
}

const allows = ({ tools, excludeTools }: ChatAgent, name: string): boolean =>
  name === HAND_OFF_TOOL || ((tools?.includes(name) ?? true) && !excludeTools?.includes(name));

/** The last speaker the session names; the chat's own assistant when it names none. */
function savedSpeaker(ctx: ExtensionContext): string | null {
  const saved = ctx.sessionManager
    .getBranch()
    .filter((entry) => entry.type === 'custom_message' && entry.customType === SPEAKER_TYPE)
    .at(-1);
  return saved?.type === 'custom_message' ? assertSpeakerDetails(saved.details).agentId : null;
}

export function createSpeakersExtension(options: SpeakersExtensionOptions): SpeakersExtension {
  const { maxHandoffs, resolveHandoff } = options;
  const agents = withUniqueNames([options.assistant, ...options.participants]);
  const find = (agentId: string | null) => agents.find((agent) => agent.agentId === agentId);

  let speaker = agents[0];
  /** The speaker the log names, which can be an agent that has since left the chat. */
  let announced: string | null = null;
  let addressed: ChatAgent | undefined;
  let handoffs = 0;
  let pending: { to: ChatAgent; message: string } | undefined;
  /** What the chat runs on when the speaker brings no model of its own. */
  let chatModel: PiModel | undefined;
  let model: ChatAgent['model'];
  let session: ExtensionContext | undefined;
  /** The whole prompt another extension set for this run, in place of pi's sections. */
  let forcedPrompt: string | undefined;

  const details = (handoff?: SpeakerDetails['handoff']): SpeakerDetails => ({
    agentId: speaker.agentId,
    name: speaker.name,
    at: Date.now(),
    ...(handoff ? { handoff } : {})
  });

  const section = (): string => {
    const others = agents.filter((agent) => agent.agentId !== speaker.agentId).map((agent) => agent.name);
    return [
      `You are ${speaker.name}. You share this chat with the user and with ${others.join(', ')}, and earlier replies may be theirs.`,
      ...(maxHandoffs > 0
        ? [`Call ${HAND_OFF_TOOL} when one of them should take the next step. Otherwise answer the user yourself.`]
        : []),
      ...(speaker.instructions ? [speaker.instructions] : [])
    ].join('\n\n');
  };

  const extension: ExtensionFactory = (pi) => {
    const switchModel = async (next: ChatAgent['model'] = chatModel): Promise<void> => {
      if (!next || (next.provider === model?.provider && next.id === model.id)) return;
      const known = next === chatModel ? chatModel : session?.modelRegistry.find(next.provider, next.id);
      if (!known) throw new Error(`${next.provider}/${next.id} is not available here`);
      if (!(await pi.setModel(known))) throw new Error(`${next.provider}/${next.id} has no API key here`);
      model = next;
    };

    if (maxHandoffs > 0) {
      const names = agents.map((agent) => agent.name) as [string, ...string[]];
      pi.registerTool(
        toPiTool({
          name: HAND_OFF_TOOL,
          label: 'Hand off',
          description:
            'Pass the conversation to another agent in this chat. It reads everything said so far and takes the next turn; you stop here.',
          parameters: z.object({
            to: z.enum(names).describe('The agent to take over'),
            message: z.string().min(1).describe('What you need from it')
          }),
          effect: 'read',
          async execute({ to, message }) {
            if (pending) throw new Error(`The conversation already goes to ${pending.to.name}`);
            if (handoffs >= maxHandoffs) {
              throw new Error('The handoff limit for this message is reached. Answer the user yourself.');
            }
            const agent = agents.find((candidate) => candidate.name === to);
            if (!agent) throw new Error(`No agent named ${to} is in this chat`);
            if (agent.agentId === speaker.agentId) throw new Error(`You are ${agent.name}. Name another agent.`);
            // Set before the awaits, so a second call in the same turn is refused.
            const handoff = (pending = { to: agent, message });
            try {
              if (resolveHandoff) handoff.to = { ...(await resolveHandoff(agent)), name: agent.name };
              await switchModel(handoff.to.model);
            } catch (error) {
              pending = undefined;
              throw error;
            }
            return { content: [{ type: 'text', text: `Handed off to ${agent.name}.` }], details: undefined };
          }
        })
      );
    }

    const restore = (_event: unknown, ctx: ExtensionContext): void => {
      session = ctx;
      announced = savedSpeaker(ctx);
      speaker = find(announced) ?? agents[0];
    };
    pi.on('session_start', restore);
    pi.on('session_tree', restore);

    pi.on('before_agent_start', async (event, ctx) => {
      session = ctx;
      // pi would put a forced prompt over the speaker's section, so it goes in below.
      forcedPrompt = event.systemPromptOptions.forceSystemPrompt;
      event.systemPromptOptions.forceSystemPrompt = undefined;
      if (event.messageType === 'custom') return undefined;
      pending = undefined;
      model = chatModel = ctx.model;
      const next = addressed ?? speaker;
      addressed = undefined;
      try {
        await switchModel(next.model);
        speaker = next;
      } catch {
        // pi runs the turn whatever this handler throws, so an agent whose model is
        // gone would answer on another one. The assistant answers instead, by name.
        speaker = agents[0];
      }
      if (speaker.agentId === announced) return undefined;
      announced = speaker.agentId;
      return { message: speakerMessage(details()) };
    });

    pi.on('message_start', (event) => {
      if (event.message.role === 'user') handoffs = 0;
    });

    // The saved prompt and tool list stay the chat's own, so a chat that reopens
    // on another speaker does not inherit this one's.
    pi.on('context_with_system', (event) => {
      if (event.messages[0]?.role !== 'system') return undefined;
      const messages = event.messages.map((message, index) => {
        if (message.role !== 'system') return message;
        const { toolsAdded, toolsRemoved, ...own } = message;
        const rest =
          forcedPrompt === undefined ? own : { ...own, content: index === 0 ? forcedPrompt : '', sections: {} };
        return {
          ...rest,
          ...(toolsAdded ? { toolsAdded: toolsAdded.filter((tool) => allows(speaker, tool.name)) } : {}),
          ...(toolsRemoved ? { toolsRemoved: toolsRemoved.filter((tool) => allows(speaker, tool.name)) } : {}),
          ...(index === 0 ? { sections: { ...rest.sections, agent: `<agent>\n${section()}\n</agent>` } } : {})
        };
      });
      return { messages };
    });

    pi.on('tool_call', (event) =>
      allows(speaker, event.toolName)
        ? undefined
        : { block: true, reason: `${speaker.name} may not use ${event.toolName} in this chat` }
    );

    pi.on('turn_end', (event, ctx) => {
      const handoff = pending;
      pending = undefined;
      if (!handoff || event.outcome !== 'completed' || ctx.signal?.aborted) return undefined;
      const from = speaker.name;
      speaker = handoff.to;
      agents[agents.findIndex((agent) => agent.agentId === speaker.agentId)] = speaker;
      announced = speaker.agentId;
      handoffs += 1;
      const entry = speakerMessage(details({ from, message: handoff.message, count: handoffs }));
      return { entries: [...event.entries, { type: 'custom_message' as const, ...entry }], continue: true };
    });

    pi.on('agent_settled', () => switchModel());
  };

  return {
    extension,
    address(agentId) {
      const agent = find(agentId);
      if (!agent) throw new Error(`agent ${String(agentId)} is not in this chat`);
      if (session?.isIdle() === false) throw new Error(`${speaker.name} is still answering; address ${agent.name} once it is done`);
      const model = agent.model && session?.modelRegistry.find(agent.model.provider, agent.model.id);
      if (session && agent.model && (!model || !session.modelRegistry.hasConfiguredAuth(model))) {
        throw new Error(`${agent.name} runs on ${agent.model.provider}/${agent.model.id}, which has no API key here`);
      }
      addressed = agent;
    },
    get speaker() {
      return speaker;
    }
  };
}

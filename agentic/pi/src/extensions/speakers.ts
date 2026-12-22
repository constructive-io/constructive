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
  /** Defaults to the model the chat is on. */
  model?: PiModel;
  /** The only tools it may use. Defaults to every tool active in the chat. */
  tools?: readonly string[];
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
   * reply to an agent's question reaches that agent.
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
  const assistant = agents[0];
  const find = (agentId: string | null) => agents.find((agent) => agent.agentId === agentId);

  let speaker = assistant;
  /** The speaker the log names, which can be an agent that has since left the chat. */
  let announced: string | null = null;
  let addressed: ChatAgent | undefined;
  let handoffs = 0;
  let pending: { to: ChatAgent; message: string } | undefined;
  /** What the chat runs on when no agent brings its own. */
  let chat: { model?: PiModel; tools: string[] } = { tools: [] };
  let model: PiModel | undefined;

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
    const equip = async (agent?: ChatAgent): Promise<void> => {
      const next = agent?.model ?? chat.model;
      if (next && (next.provider !== model?.provider || next.id !== model.id)) {
        if (!(await pi.setModel(next))) throw new Error(`${next.provider}/${next.id} has no API key here`);
        model = next;
      }
      const tools = agent?.tools;
      pi.setActiveTools(
        tools ? chat.tools.filter((name) => name === HAND_OFF_TOOL || tools.includes(name)) : chat.tools
      );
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
              await equip(handoff.to);
            } catch (error) {
              pending = undefined;
              throw error;
            }
            return { content: [{ type: 'text', text: `Handed off to ${agent.name}.` }], details: undefined };
          }
        })
      );
    }

    pi.on('session_start', (_event, ctx) => {
      announced = savedSpeaker(ctx);
      speaker = find(announced) ?? assistant;
    });

    pi.on('before_agent_start', async (event, ctx) => {
      if (event.messageType === 'custom') return undefined;
      model = ctx.model;
      chat = { model, tools: pi.getActiveTools() };
      pending = undefined;
      speaker = addressed ?? speaker;
      addressed = undefined;
      await equip(speaker);
      if (speaker.agentId === announced) return undefined;
      announced = speaker.agentId;
      return { message: speakerMessage(details()) };
    });

    pi.on('message_start', (event) => {
      if (event.message.role === 'user') handoffs = 0;
    });

    pi.on('context_with_system', (event) => {
      const [head, ...rest] = event.messages;
      if (head?.role !== 'system') return undefined;
      return {
        messages: [{ ...head, sections: { ...head.sections, agent: `<agent>\n${section()}\n</agent>` } }, ...rest]
      };
    });

    pi.on('turn_end', (event, ctx) => {
      const handoff = pending;
      pending = undefined;
      if (!handoff || event.outcome !== 'completed' || ctx.signal?.aborted) return undefined;
      const from = speaker.name;
      speaker = handoff.to;
      announced = speaker.agentId;
      handoffs += 1;
      const entry = speakerMessage(details({ from, message: handoff.message, count: handoffs }));
      return { entries: [...event.entries, { type: 'custom_message' as const, ...entry }], continue: true };
    });

    // The next message can be for an agent without a model or tools of its own.
    pi.on('agent_settled', () => equip());
  };

  return {
    extension,
    address(agentId) {
      const agent = find(agentId);
      if (!agent) throw new Error(`agent ${String(agentId)} is not in this chat`);
      addressed = agent;
    },
    get speaker() {
      return speaker;
    }
  };
}

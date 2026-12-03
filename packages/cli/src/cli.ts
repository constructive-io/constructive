import { type Cli, type CommandDefinition, createCli } from '@agentic-kit/command';
import { getPackageJson } from 'inquirerer';
import { z } from 'zod';

import { accountCommands } from './commands/account';
import { agentCommands } from './commands/agents';
import { apiCommands } from './commands/api';
import { appCommands } from './commands/app';
import { contextCommands } from './commands/context';
import { dbCommands } from './commands/db';
import { mcpCommand } from './commands/mcp';
import { passthroughCommands } from './commands/passthrough';
import { setupCommands } from './commands/setup';
import { toolCommands } from './commands/tools';
import { CLI_NAME, retryRejectedAgent } from './session';
import { helpTopics } from './topics';

/**
 * A command whose steps, under --as, get one new token after the backend refuses the agent's: a read and a plan change
 * nothing, so they run once more; an apply, or a change that runs at once, does not. A server and a passthrough command
 * keep their own.
 */
function withAgentRetry(command: CommandDefinition): CommandDefinition {
  if ('passthrough' in command || 'serve' in command) return command;
  if (command.effect === 'read' || 'immediate' in command) {
    const { run } = command;
    return { ...command, run: (input, ctx) => retryRejectedAgent(ctx, command.effect === 'read', async () => run(input, ctx)) };
  }
  const { plan, apply } = command;
  return {
    ...command,
    plan: (input, ctx) => retryRejectedAgent(ctx, true, async () => plan(input, ctx)),
    apply: (input, planned, ctx) => retryRejectedAgent(ctx, false, async () => apply(input, planned, ctx))
  };
}

/** Every command of the binary with `tools` as its tool commands, in help order. */
const commandsWith = (tools: CommandDefinition[]): CommandDefinition[] => [
  ...accountCommands,
  ...agentCommands,
  ...contextCommands,
  ...dbCommands,
  ...appCommands,
  ...tools,
  ...apiCommands,
  mcpCommand,
  ...setupCommands(),
  ...passthroughCommands
].map(withAgentRetry);

export const commands = commandsWith(toolCommands);

const GLOBALS = z.object({
  context: z.string().optional().meta({ description: 'Backend context (default: the active one)', 'x-carry': true }),
  as: z.string().optional().meta({ description: 'Act as this agent (see agent list)', 'x-carry': true })
});

export function createConstructiveCli(tools: CommandDefinition[] = toolCommands): Cli {
  const all = commandsWith(tools);
  // A passthrough command takes its own flags, its own --dry-run among them, so it is named with the passthrough commands below.
  const noPlan = all.filter((command) => command.effect !== 'read' && !('plan' in command) && !('passthrough' in command)).map((command) => command.name);
  const passthrough = all.filter((command) => 'passthrough' in command).map((command) => command.name);
  return createCli({
    name: CLI_NAME,
    version: getPackageJson(__dirname).version,
    description: 'Use Constructive from a terminal or an agent.',
    globals: GLOBALS,
    actsForAgent: (globals) => globals.as !== undefined,
    notes: [
      `Sign in first with "${CLI_NAME} login"; "${CLI_NAME} status" names whatever is still missing.`,
      `"${CLI_NAME} schema show" reads the tables of the database bound to the working directory.`,
      'Every change has a plan: on exit 3 the plan, with what it acts on, where and as whom, is in error.details.plan. Show it to the person, and once they approve, run the --approve <id> step in meta.next: it applies that plan and no other.',
      `These have no plan, so they change at once and refuse --dry-run: ${noPlan.join(', ')}. ` +
        "They change only the person's sign-in or stored contexts, or narrow what an agent may do; mcp starts a server, which shows the person the plan of each change made through it.",
      `Pass --json: every command then prints one JSON envelope on stdout, but ${passthrough.join(', ')}, which take their own flags and print their own output. ` +
        'Without it a command prints text. meta.next lists the commands to run next, each with argv to run as it is and placeholders to fill first; ' +
        'error.userActionRequired (exit 3 and 4) means only the person can take the next step.',
      `"${CLI_NAME} setup agent" sets a project up for an agent host in one plan: an agent of the person, its name in the project binding (.constructive/project.json), and the MCP entry that runs the tools as that agent.`,
      'A command acts as the person who signed in unless it says --as <name>; then it acts as that agent of the person, with its own key, and it may not change the schema unless the person grants it.',
      `"${CLI_NAME} mcp" serves only the tools that read unless --write (as the person) or an agent that may change the schema (--as) says otherwise; each tool that writes asks the host to get the person's approval of every call. Use --read-only for a host that cannot ask.`
    ],
    commands: all,
    topics: helpTopics(all)
  });
}

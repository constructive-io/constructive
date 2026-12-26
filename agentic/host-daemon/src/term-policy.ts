import path from 'node:path';

import type { TerminalPolicy } from '@constructive-db/machine-runner/terminal';

const USAGE = `Usage: constructive-host terminal on | off | add <name> "<command line>" | remove <name>
  on      you may open your shell on this machine from elsewhere
  off     nobody may; the stored commands are forgotten
  add     store a command line that is started by its name, without arguments`;

/** What `constructive-host terminal <words>` makes of the policy; undefined means off. */
export function changeTerminalPolicy(
  policy: TerminalPolicy | undefined,
  [action, name, line, ...rest]: string[],
): TerminalPolicy | undefined {
  if (action === 'off') return undefined;
  if (action === 'on') {
    const shell = process.env.SHELL || '/bin/sh';
    return policy ?? { shells: { [path.basename(shell)]: [shell, '-l'] } };
  }
  const adding = action === 'add' && name && line && rest.length === 0;
  const removing = action === 'remove' && name && !line;
  if (!adding && !removing) throw new Error(USAGE);
  if (!policy) throw new Error("Terminals are off; run 'constructive-host terminal on' first.");
  const commands = { ...policy.commands };
  if (adding) commands[name] = line;
  else delete commands[name];
  return { ...policy, commands };
}

/** Names only: a stored line or its environment may hold a secret. */
export const describeTerminalPolicy = (policy: TerminalPolicy | undefined) =>
  policy
    ? { shells: Object.keys(policy.shells), commands: Object.keys(policy.commands ?? {}) }
    : null;

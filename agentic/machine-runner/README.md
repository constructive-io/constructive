# @constructive-db/machine-runner

Runs the shells and stored commands that the owner of a machine allows. A shell
gets a terminal (a pty); a stored command runs on pipes and takes no input. The
package opens no connection and reads nothing of what a program prints:
`@constructive-db/host-daemon` uses it for its terminals and brings the rest.

```sh
npm install @constructive-db/machine-runner
```

It works on Linux and macOS.

## Usage

```ts
import { loadPty, startCommand, startShell, type TerminalPolicy } from '@constructive-db/machine-runner';

const policy = {
  shells: { bash: ['/bin/bash', '-l'] },
  commands: { test: 'cd ~/app && npm test' }
} satisfies TerminalPolicy;

await loadPty(); // rejects where node-pty cannot be loaded
const shell = await startShell(policy, policy.shells.bash, 80, 24);
shell.onData(data => process.stdout.write(data));
shell.onExit(({ exitCode }) => console.log(exitCode));
shell.write?.('ls\r');
await shell.end();

const tests = await startCommand(policy, policy.commands.test);
tests.onData(data => process.stdout.write(data));
```

`@constructive-db/machine-runner/terminal` is the same entry under another name.

The policy belongs to the owner of the machine. Let a caller name one of its
shells or commands, and never take a program or an argument from outside. It also
says where a program starts (`cwd`, the home folder by default) and what it sees
of your environment: `env.allow` lists variables to pass on (`PATH`, `HOME`,
`TERM`, `LANG`, `USER` and `SHELL` by default) and `env.set` adds others. Nothing
else of the environment reaches a program.

## What to expect

- `hold(true)` stops reading, so the program waits once its buffer is full. What it
  printed before it ended is still delivered, and only then its exit.
- `write` returns false when the program has left too much of its input unread.
- `end()` hangs up, and after two seconds kills a shell that is still there, or a
  stored command with its process group. What ignores the hang-up in a shell goes on,
  for example under `nohup` or `setsid`, and so does what left the group of a stored
  command.
- A death by signal is reported as a shell does: `128` plus the number of the signal.
- Each shell has a small Node.js process of its own that holds the pty. Whatever else
  your program starts cannot reach the terminal, and the shell ends with your program.

## node-pty

Shells need `node-pty`, an optional dependency with binaries for macOS and glibc
Linux. Elsewhere npm needs a C++ compiler to build it. Without it `loadPty` rejects
and stored commands still work.

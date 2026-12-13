import { z } from 'zod';

import { type CommandContext, createCli } from '../src';

// With --fixture-tty first, the piped stdin, stdout and stderr pass for a terminal, so the layer prompts; no pty
// library is needed. The flag is the fixture's own, so it is taken off before the CLI reads the arguments.
const args = process.argv.slice(2);
const tty = args[0] === '--fixture-tty';
const argv = tty ? args.slice(1) : args;
if (tty) {
  Object.assign(process.stdin, { isTTY: true });
  Object.assign(process.stdout, { isTTY: true });
  Object.assign(process.stderr, { isTTY: true });
}

const ignoreInterrupt = (_input: unknown, ctx: CommandContext): Promise<never> => new Promise(() => {
  setInterval(() => undefined, 1000);
  ctx.stderr.write('ready\n');
});

const cli = createCli({
  name: 'fixture',
  version: '1.0.0',
  commands: [
    {
      name: 'greet',
      summary: 'Greet someone',
      effect: 'read',
      positionals: ['name'],
      input: z.object({ name: z.string().describe('Who to greet') }),
      run: ({ name }) => ({ data: { greeting: `Hello, ${name}` } })
    },
    {
      name: 'wait',
      summary: 'Wait until interrupted',
      effect: 'read',
      run: (_input, ctx) => new Promise((resolve) => {
        const timer = setInterval(() => undefined, 1000);
        ctx.signal.addEventListener('abort', () => {
          clearInterval(timer);
          resolve({ data: null });
        });
        ctx.stderr.write('ready\n');
      })
    },
    {
      name: 'stubborn',
      summary: 'Ignore an interrupt',
      effect: 'read',
      run: ignoreInterrupt
    },
    {
      name: 'stubborn-write',
      summary: 'Ignore an interrupt while it writes',
      effect: 'write',
      immediate: true,
      run: ignoreInterrupt
    },
    {
      name: 'hollow',
      summary: 'Wait for work that never comes',
      effect: 'read',
      run: () => new Promise(() => undefined)
    },
    {
      name: 'linger',
      summary: 'Clean up for a moment after an interrupt',
      effect: 'read',
      run: (_input, ctx) => new Promise((resolve) => {
        const timer = setInterval(() => undefined, 1000);
        ctx.signal.addEventListener('abort', () => setTimeout(() => {
          clearInterval(timer);
          ctx.stderr.write('settled\n');
          resolve({ data: null });
        }, 300));
        ctx.stderr.write('ready\n');
      })
    },
    {
      name: 'save',
      summary: 'Write something after the approval of its plan',
      effect: 'write',
      plan: () => ({ plan: { title: 'Change it?', message: 'Change the fixture.', target: { kind: 'workspace', cwd: process.cwd() } } }),
      apply: (_input, _planned, ctx) => {
        ctx.stderr.write('applied\n');
        return { data: { applied: true } };
      }
    },
    {
      name: 'approve',
      summary: 'Change something after the approval of its plan',
      effect: 'destructive',
      plan: () => ({ plan: { title: 'Change it?', message: 'Change the fixture.', target: { kind: 'workspace', cwd: process.cwd() } } }),
      apply: (_input, _planned, ctx) => {
        ctx.stderr.write('applied\n');
        return { data: { applied: true } };
      }
    },
    {
      name: 'ask',
      summary: 'Ask for a city',
      effect: 'read',
      input: z.object({ city: z.string().describe('City') }),
      run: () => ({ data: { asked: true } })
    }
  ]
});

cli.run(argv, tty ? { stdin: process.stdin } : {}).then((code) => {
  process.exitCode = code;
});

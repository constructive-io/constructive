import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import { join } from 'path';

import { AGENT_VARIABLES } from '../src';

const packageDir = join(__dirname, '..');
const fixture = join(packageDir, 'test-utils/command-fixture.ts');

interface Exit {
  code: number | null;
  stdout: string;
  stderr: string;
  ms: number;
}

interface FixtureOptions {
  stdin: 'closed' | 'open';
  /** Stdin and stdout pass for a terminal, so the layer prompts. */
  tty?: boolean;
  /** Called with all stderr text so far, for example to type an answer or send a signal. */
  onStderr?: (text: string, child: ChildProcessWithoutNullStreams) => void;
}

const withoutAgent = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !(AGENT_VARIABLES as readonly string[]).includes(name)));

/** Runs the fixture CLI with stdout piped; a child still running after 5 seconds is killed and fails the test. */
function runFixture(args: string[], { stdin, tty, onStderr }: FixtureOptions): Promise<Exit> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const child = spawn(process.execPath, ['-r', 'ts-node/register/transpile-only', fixture, ...(tty ? ['--fixture-tty'] : []), ...args], {
      cwd: packageDir,
      // A run under an agent never prompts, so the variables of the agent that runs the tests stay out.
      env: { ...withoutAgent(process.env), TS_NODE_PROJECT: join(packageDir, 'tsconfig.json'), CI: '' },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    if (stdin === 'closed') child.stdin.end();
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      onStderr?.(stderr, child);
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`The fixture did not exit within 5 seconds. stderr: ${stderr}`));
    }, 5000);
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      child.stdin.destroy();
      resolve({ code, stdout, stderr, ms: Date.now() - started });
    });
  });
}

/** Types `keys` once, when stderr first shows `prompt`, then closes stdin unless `keepOpen` is set. */
const answer = (prompt: string, keys: string, { keepOpen = false } = {}) => {
  let typed = false;
  return (stderr: string, child: ChildProcessWithoutNullStreams): void => {
    if (typed || !stderr.includes(prompt)) return;
    typed = true;
    if (keepOpen) child.stdin.write(keys);
    else child.stdin.end(keys);
  };
};

describe('the command layer in a child process', () => {
  it.each(['closed', 'open'] as const)('exits 2 with a missing-input envelope when stdin is %s and not a TTY', async (stdin) => {
    const exit = await runFixture(['greet', '--json'], { stdin });
    expect(exit.code).toBe(2);
    expect(JSON.parse(exit.stdout)).toMatchObject({ ok: false, error: { code: 'missing-input', details: { missing: ['<name>'] } } });
    expect(exit.ms).toBeLessThan(5000);
  });

  it.each(['closed', 'open'] as const)('exits 3 with the plan, and waits for nothing, when a write has no --yes and stdin is %s', async (stdin) => {
    const exit = await runFixture(['save', '--json'], { stdin });
    expect(exit.code).toBe(3);
    expect(JSON.parse(exit.stdout)).toMatchObject({ ok: false, error: { code: 'approval-required', details: { plan: { title: 'Change it?' } } } });
    expect(exit.stderr).not.toContain('applied');
  });

  it('exits 4 with person-required when a destructive change runs without a terminal even with --yes', async () => {
    const exit = await runFixture(['approve', '--yes', '--json'], { stdin: 'closed' });
    expect(exit.code).toBe(4);
    expect(JSON.parse(exit.stdout)).toMatchObject({ ok: false, error: { code: 'person-required', userActionRequired: true, details: { destructive: true } } });
    expect(exit.stderr).not.toContain('applied');
  });

  it('exits 0 with a JSON envelope when all input is given', async () => {
    const exit = await runFixture(['greet', 'ann', '--json'], { stdin: 'closed' });
    expect(exit.code).toBe(0);
    expect(JSON.parse(exit.stdout)).toEqual({ ok: true, data: { greeting: 'Hello, ann' }, meta: { command: 'greet' } });
  });

  it('aborts the signal and exits 130 on SIGINT', async () => {
    const exit = await runFixture(['wait', '--json'], {
      stdin: 'closed',
      onStderr: (stderr, child) => {
        if (stderr.includes('ready')) child.kill('SIGINT');
      }
    });
    expect(exit.code).toBe(130);
    expect(JSON.parse(exit.stdout)).toMatchObject({ ok: false, error: { code: 'interrupted' } });
  });

  it.each([['SIGTERM', 143], ['SIGHUP', 129]] as const)('aborts the signal on %s and exits %i with the interrupted envelope', async (signal, code) => {
    const exit = await runFixture(['wait', '--json'], {
      stdin: 'closed',
      onStderr: (stderr, child) => {
        if (stderr.includes('ready')) child.kill(signal);
      }
    });
    expect(exit.code).toBe(code);
    expect(JSON.parse(exit.stdout)).toMatchObject({ ok: false, error: { code: 'interrupted', message: `The command was interrupted (${signal}). Nothing changed.` } });
  });

  it('ends the process once it has answered, though the command ignores the interrupt', async () => {
    const exit = await runFixture(['stubborn', '--json'], {
      stdin: 'closed',
      onStderr: (stderr, child) => {
        if (stderr === 'ready\n') child.kill('SIGTERM');
      }
    });
    expect(exit.code).toBe(143);
    expect(JSON.parse(exit.stdout).error).toMatchObject({
      code: 'interrupted',
      message: 'The command was interrupted (SIGTERM). Nothing changed.',
      cause: 'The command did not stop within 2 s of the signal, so it was ended where it was.'
    });
  });

  it('ends at once on a second signal, though the command ignores the first', async () => {
    let second = 0;
    const exit = await runFixture(['stubborn-write', '--json'], {
      stdin: 'closed',
      onStderr: (stderr, child) => {
        if (stderr !== 'ready\n') return;
        child.kill('SIGTERM');
        setTimeout(() => {
          second = Date.now();
          child.kill('SIGINT');
        }, 100);
      }
    });
    expect(Date.now() - second).toBeLessThan(1000);
    expect(exit.code).toBe(143);
    expect(JSON.parse(exit.stdout).error).toMatchObject({ code: 'interrupted', cause: 'A second signal ended it at once, so a change may be partly made.' });
  });

  it.each([
    ['--json', (exit: Exit) => expect(JSON.parse(exit.stdout).error).toMatchObject({ code: 'failed', message: 'The command ended without an answer.' })],
    ['--format=text', (exit: Exit) => expect(exit.stderr).toMatch(/^Error \(failed\): The command ended without an answer\.\n/)]
  ])('answers with %s and exit 1 when the command is left waiting for nothing', async (format, check) => {
    const exit = await runFixture(['hollow', format], { stdin: 'closed' });
    expect(exit.code).toBe(1);
    check(exit);
  });

  it('waits for the command to settle after SIGINT before it reports the interrupt', async () => {
    const exit = await runFixture(['linger', '--format', 'text'], {
      stdin: 'closed',
      onStderr: (stderr, child) => {
        if (stderr === 'ready\n') child.kill('SIGINT');
      }
    });
    expect(exit.code).toBe(130);
    expect(exit.stderr).toMatch(/^ready\nsettled\nError \(interrupted\)/);
  });

  it.each([
    ['approve', 'Ctrl-C', '(y/n)', '\u0003', true],
    ['ask', 'Ctrl-C', 'City', '\u0003', true],
    ['approve', 'Ctrl-D', '(y/n)', '\u0004', true],
    ['approve', 'a closed stdin', '(y/n)', '', false],
    ['ask', 'Ctrl-D', 'City', '\u0004', true],
    ['approve', 'a no', '(y/n)', 'n\n', true]
  ])('cancels "%s" with exit 130 and "Canceled." on %s at the prompt', async (command, _key, prompt, keys, keepOpen) => {
    const exit = await runFixture([command], { stdin: 'open', tty: true, onStderr: answer(prompt, keys, { keepOpen }) });
    expect(exit.code).toBe(130);
    expect(exit.stdout).toBe('');
    expect(exit.stderr).toMatch(/Canceled\. Nothing changed\.\n$/);
    expect(exit.stderr).not.toContain('Error');
    expect(exit.stderr).not.toContain('applied');
  });

  it('applies the change once the person approves it at the prompt', async () => {
    const exit = await runFixture(['approve'], { stdin: 'open', tty: true, onStderr: answer('(y/n)', 'y\n') });
    expect(exit.code).toBe(0);
    expect(exit.stderr).toContain('Change the fixture.');
    expect(exit.stderr).toContain('applied');
  });
});

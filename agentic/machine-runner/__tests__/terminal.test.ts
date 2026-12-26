import fs from 'fs';
import os from 'os';
import path from 'path';

import {
  startCommand,
  startShell,
  type TerminalExit,
  type TerminalPolicy,
  type TerminalProcess
} from '../src/terminal';

const POLICY: TerminalPolicy = { shells: {} };

const until = async (done: () => unknown): Promise<void> => {
  const deadline = Date.now() + 5000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise(resolve => setTimeout(resolve, 5));
  }
};

const follow = (program: TerminalProcess) => {
  const heard = { text: '', exit: undefined as TerminalExit | undefined };
  program.onData(data => (heard.text += data.toString()));
  program.onExit(exit => (heard.exit = exit));
  return heard;
};

const start = {
  shell: (line: string) => startShell(POLICY, ['/bin/sh', '-c', line], 80, 24),
  command: (line: string) => startCommand(POLICY, line)
};

test.each(['shell', 'command'] as const)(
  'a %s that is held when it exits loses nothing it printed',
  async kind => {
    const program = await start[kind]('seq 1 500; echo last; exit 3');
    const heard = follow(program);
    program.hold(true);
    await new Promise(resolve => setTimeout(resolve, 600));
    program.hold(false);
    await until(() => heard.exit);
    expect(heard.text).toMatch(/^1\r?\n2\r?\n[^]*500\r?\nlast\r?\n$/);
    expect(heard.exit).toEqual({ exitCode: 3 });
  }
);

test.each(['shell', 'command'] as const)('a %s that exits is still held', async kind => {
  const program = await start[kind]('head -c 60000 /dev/zero');
  const heard = follow(program);
  program.hold(true);
  await new Promise(resolve => setTimeout(resolve, 600));
  expect(heard).toEqual({ text: '', exit: undefined });
  program.hold(false);
  await until(() => heard.exit);
  expect(heard.text.length).toBe(60_000);
});

test('a command ends although a process outside its group keeps the pipes open', async () => {
  const program = await start.command("setsid sh -c 'echo $$; exec sleep 20' &");
  const heard = follow(program);
  await until(() => heard.text);
  await program.end();
  await until(() => heard.exit);
  expect(heard.exit).toEqual({ exitCode: 0 });
  process.kill(Number(heard.text), 'SIGKILL');
});

test.each(['shell', 'command'] as const)('a %s that is over is not signalled again', async kind => {
  const program = await start[kind]('exit 0');
  const heard = follow(program);
  await until(() => heard.exit);
  const kill = jest.spyOn(process, 'kill');
  await program.end();
  expect(kill).not.toHaveBeenCalled();
  kill.mockRestore();
});

const onLinux = process.platform === 'linux' ? test : test.skip;
const children = (): number[] =>
  fs.readFileSync(`/proc/self/task/${process.pid}/children`, 'utf8').split(' ').filter(Boolean).map(Number);

onLinux('what is still in the terminal of a held shell at its exit is not lost', async () => {
  const counts = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-')), 'counts');
  // Fills everything on the way to us, up to the last byte that the terminal takes.
  const shell = await start.shell(
    `for i in $(seq 40); do dd if=/dev/zero bs=100 count=9999 oflag=nonblock 2>>${counts}; sleep 0.02; done`
  );
  const heard = follow(shell);
  shell.hold(true);
  const written = (): number[] =>
    [...fs.readFileSync(counts, 'utf8').matchAll(/^(\d+) bytes/gm)].map(([, n]) => Number(n));
  await until(() => fs.existsSync(counts) && written().length === 40);
  await new Promise(resolve => setTimeout(resolve, 500));
  shell.hold(false);
  await until(() => heard.exit);
  expect(written().at(-1)).toBe(0);
  expect(heard.text.length).toBe(written().reduce((sum, n) => sum + n));
  fs.rmSync(path.dirname(counts), { recursive: true });
});

onLinux('what is started next to a shell cannot reach its terminal', async () => {
  const shell = await start.shell('exec sleep 20');
  const heard = follow(await start.command('ls -l /proc/self/fd'));
  await until(() => heard.exit);
  expect(heard.text).toContain(' 0 -> /dev/null');
  expect(heard.text).not.toContain('ptmx');
  await shell.end();
});

test('what a program left unread of a paste reaches no other terminal', async () => {
  let elsewhere = '';
  for (let round = 0; round < 5; round++) {
    const first = await start.shell('exec sleep 0.1');
    const heard = follow(first);
    first.write!('leaked\n'.repeat(30_000));
    const others: TerminalProcess[] = [];
    while (!heard.exit) {
      const other = await start.shell('exec sleep 20');
      other.onData(data => (elsewhere += data.toString()));
      others.push(other);
      await new Promise(resolve => setImmediate(resolve));
    }
    await new Promise(resolve => setTimeout(resolve, 100));
    await Promise.all(others.map(other => other.end()));
  }
  expect(elsewhere).toBe('');
}, 30_000);

onLinux('a paste that is not read costs next to nothing', async () => {
  const ticks = (): number =>
    [process.pid, ...children()].reduce((sum, pid) => {
      const fields = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
      return sum + Number(fields[11]) + Number(fields[12]);
    }, 0);
  const shell = await start.shell('exec sleep 20');
  shell.write!('x\n'.repeat(100_000));
  const used: number[] = [];
  for (let i = 0; i < 6; i++) {
    const before = ticks();
    await new Promise(resolve => setTimeout(resolve, 200));
    used.push(ticks() - before);
  }
  // Of the twenty in 200 ms. Jest is busy with itself at times, but not all the time.
  expect(Math.min(...used)).toBeLessThan(5);
  await shell.end();
});

test('a shell that nobody listened to ends completely', async () => {
  const shell = await start.shell('exec yes');
  const exit = new Promise(resolve => shell.onExit(resolve));
  await new Promise(resolve => setTimeout(resolve, 300));
  await shell.end();
  expect(await exit).toEqual({ exitCode: 129, signal: 1 });
});

test('input is refused when a program leaves too much of it unread', async () => {
  const shell = await start.shell('exec sleep 20');
  const piece = 'x'.repeat(64 * 1024);
  let taken = 0;
  while (taken < 100 && shell.write!(piece)) taken++;
  expect(taken).toBeGreaterThanOrEqual(16);
  expect(taken).toBeLessThan(24);
  await shell.end();
});

onLinux('a shell whose own process is killed is over, and nothing of it is left', async () => {
  const others = children();
  const shell = await start.shell('echo $$; exec sleep 20');
  const heard = follow(shell);
  await until(() => heard.text);
  process.kill(children().find(pid => !others.includes(pid))!, 'SIGKILL');
  await until(() => heard.exit);
  expect(heard.exit).toEqual({ exitCode: 137, signal: 9 });
  await until(() => !fs.existsSync(`/proc/${Number(heard.text)}`));
});

test('the environment is the allowed part of ours and what the owner set', async () => {
  process.env.TERMINAL_TEST_SECRET = 'x';
  const policy = { shells: {}, env: { set: { MINE: 'yes' } } };
  const heard = follow(await startCommand(policy, 'echo "[$TERMINAL_TEST_SECRET$MINE]"; pwd'));
  await until(() => heard.exit);
  delete process.env.TERMINAL_TEST_SECRET;
  expect(heard.text).toBe(`[yes]\n${fs.realpathSync(process.env.HOME!)}\n`);
});

/** This part runs inside the host, which must not load the daemon around it. */
test('the terminal entry loads nothing but Node and, when needed, node-pty', () => {
  const src = path.join(__dirname, '../src');
  const seen = new Set<string>();
  const loaded = new Set<string>();
  const walk = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = fs.readFileSync(path.join(src, `${file}.ts`), 'utf8');
    for (const [, spec] of source.matchAll(/^import\s(?!type\b)[^;]*?from '([^']+)';/gm)) {
      if (spec.startsWith('./')) walk(spec.slice(2));
      else loaded.add(spec);
    }
  };
  walk('terminal');
  expect([...seen].sort()).toEqual(['policy', 'spawn-helper', 'terminal']);
  expect([...loaded].sort()).toEqual(['child_process', 'events', 'fs', 'os', 'path']);
});

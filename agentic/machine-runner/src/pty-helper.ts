// The process that holds one shell's pty. Whoever has a pty open can read it and
// type into it, and node-pty leaves its end open in all that its process starts
// from then on. This one starts nothing but the shell, and ends with its parent.

import { write } from 'fs';
import { type IPty, spawn } from 'node-pty';

const FULL_MS = 20;
const HELD_CHECK_MS = 50;

function alive(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

function serve(proc: IPty): void {
  // node-pty drops what is unread shortly after the program is gone, so from then on nothing waits.
  let gone = false;
  let check: NodeJS.Timeout;
  const goOn = (): void => {
    clearInterval(check);
    proc.resume();
  };
  process.stdout.on('drain', goOn);
  proc.onData(data => {
    // Without an encoding node-pty hands out buffers, whatever its types say.
    if (process.stdout.write(data as unknown as Buffer) || gone) return;
    proc.pause();
    clearInterval(check);
    check = setInterval(() => {
      gone = !alive(proc.pid);
      if (gone) goOn();
    }, HELD_CHECK_MS);
  });

  // node-pty's own write tries again without a pause for as long as the program does not read.
  const { fd } = proc as unknown as { fd: number };
  const enter = (data: Buffer): void =>
    write(fd, data, (err, written) => {
      if (err && err.code !== 'EAGAIN') return;
      const rest = data.subarray(written);
      if (rest.length > 0) setTimeout(enter, written ? 0 : FULL_MS, rest);
      else process.stdin.resume();
    });
  process.stdin.on('data', data => {
    process.stdin.pause();
    enter(data);
  });

  process.on('message', ({ cols, rows }: { cols: number; rows: number }) => {
    try {
      proc.resize(cols, rows);
    } catch {
      // The shell is over.
    }
  });
  proc.onExit(exit => {
    process.send(exit);
    // What is left to do is to get rid of the output.
    process.channel.unref();
    process.stdin.destroy();
  });
}

process.on('disconnect', () => process.exit());
process.once('message', ({ argv, options }: { argv: string[]; options: object }) => {
  try {
    const proc = spawn(argv[0], argv.slice(1), { ...options, encoding: null });
    serve(proc);
    process.send({ pid: proc.pid });
  } catch (err) {
    process.send({ error: (err as Error).message }, () => process.exit());
  }
});

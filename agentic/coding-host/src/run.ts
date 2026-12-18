#!/usr/bin/env node
import { createPiCodingSession } from './pi-session';
import { runCodingHost } from './session';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
    process.stdout.write('Usage: constructive-agent-host [--run ID]\n');
    return;
  }
  const [flag, runId] = args;
  if (args.length !== 0 && (args.length !== 2 || flag !== '--run' || !runId || runId.startsWith('-'))) {
    throw new Error('Usage: constructive-agent-host [--run ID]');
  }
  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());
  process.once('SIGTERM', () => stop.abort());
  await runCodingHost({
    createSession: createPiCodingSession({ cwd: process.cwd(), runId }),
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    signal: stop.signal
  });
}

main().catch((error: unknown) => {
  process.stderr.write(`coding-host: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});

#!/usr/bin/env node
// `constructive-agent-host`: wire the process — argv, the config file on this
// machine, the platform credential from appstash, the run log it opens — into
// the host, and turn SIGTERM/SIGINT into a clean stop.

import { parseArgs, UsageError } from './cli';
import { defaultHostConfigPath, loadHostConfig } from './config';
import { platformCredential } from './credentials';
import { runAgentHost, stopOnSignals } from './host';
import { HOST_HARNESSES } from './registry';
import { platformRunLog } from './run-log';

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const config = loadHostConfig(args.config ?? defaultHostConfigPath(), {
    explicit: args.config !== undefined
  });
  const runLog = platformRunLog(
    platformCredential(config.context),
    args.runId,
    args.runTable !== undefined && args.eventTable !== undefined
      ? { runTable: args.runTable, eventTable: args.eventTable }
      : undefined
  );

  return runAgentHost({
    args,
    config,
    registry: HOST_HARNESSES,
    runLog,
    root: process.cwd(),
    io: { stdin: process.stdin, stdout: process.stdout, stderr: process.stderr },
    signal: stopOnSignals(process)
  });
}

main().then(
  code => {
    process.exitCode = code;
  },
  (err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    const prefixed = err instanceof UsageError || message.startsWith('agent-host: ');
    process.stderr.write(`${prefixed ? '' : 'agent-host: '}${message}\n`);
    process.exitCode = err instanceof UsageError ? 2 : 1;
  }
);

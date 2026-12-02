import { AGENT_VARIABLES } from '@agentic-kit/command';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { versionRequest } from '../src/commands/account';

// A test that leaves CONSTRUCTIVE_STASH_DIR unset would open the real ~/.constructive. appstash takes
// APPSTASH_BASE_DIR in that case, so every test file gets a temporary one.
process.env.APPSTASH_BASE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cnc-appstash-'));

// These tests may run in an agent's shell, which would make every run an agent's: a test that wants one sets it.
for (const name of AGENT_VARIABLES) delete process.env[name];

// status asks every backend it shows for its version, and a test's backend may be a real host (api.example.com),
// so no test reaches the network through it unless the test gives it a fetch of its own.
versionRequest.fetch = () => Promise.reject(new TypeError('fetch failed: the tests reach no network'));

// Every next step a run prints in its JSON envelope must be a command this CLI runs, whatever the test checks: each
// step runs again with --help, which the layer refuses for an unknown command or flag before it prints help.
jest.mock('../src/cli', () => {
  const actual: typeof import('../src/cli') = jest.requireActual('../src/cli');
  const { PassThrough }: typeof import('stream') = jest.requireActual('stream');
  type Io = Parameters<ReturnType<typeof actual.createConstructiveCli>['run']>[1];
  type Step = { command: string; argv: string[] };

  const printedSteps = (out: string): Step[] => {
    try {
      const envelope = JSON.parse(out);
      return Array.isArray(envelope?.meta?.next) ? envelope.meta.next : [];
    } catch {
      return [];
    }
  };

  return {
    ...actual,
    createConstructiveCli: (...args: Parameters<typeof actual.createConstructiveCli>) => {
      const cli = actual.createConstructiveCli(...args);
      const run = async (argv: string[] = [], io: Io = {}) => {
        let out = '';
        const stdout = io.stdout as NodeJS.WritableStream | undefined;
        const write = stdout?.write;
        if (stdout) stdout.write = ((chunk: string, ...rest: unknown[]) => ((out += String(chunk)), (write as (...words: unknown[]) => boolean).call(stdout, chunk, ...rest))) as typeof stdout.write;
        let code: number;
        try {
          code = await cli.run(argv, io);
        } finally {
          if (stdout) stdout.write = write;
        }
        for (const step of printedSteps(out).filter((next) => next.argv?.[0] === 'constructive')) {
          let help = '';
          const stderr = new PassThrough().on('data', (chunk) => (help += chunk));
          const exit = await actual.createConstructiveCli(...args).run([...step.argv.slice(1).filter((word) => word !== '--help'), '--help'], { stdin: new PassThrough(), stdout: new PassThrough(), stderr, env: io.env, cwd: io.cwd });
          if (exit !== 0) throw new Error(`The next step "${step.command}" of "${argv.join(' ')}" is not a command this CLI runs: with --help it exits ${exit}. ${help.trim()}`);
        }
        return code;
      };
      return { ...cli, run };
    }
  };
});

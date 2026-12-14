import type { ConfirmPrompt } from '@agentic-kit/harness';
import fc from 'fast-check';
import { PassThrough, Writable } from 'stream';
import { z } from 'zod';

import {
  type ChangeCommand,
  createCli,
  decideApproval,
  ExitCode,
  UNSAFE_APPROVAL_ENV
} from '../src';

function capture() {
  let out = '';
  const stream = new Writable({
    write(chunk, _encoding, done) {
      out += chunk;
      done();
    }
  });
  return { stream, text: () => out };
}

async function runCli(
  cli: ReturnType<typeof createCli>,
  argv: string[],
  options: { env?: NodeJS.ProcessEnv; stdin?: string } = {}
) {
  const stdout = capture();
  const stderr = capture();
  const stdin = new PassThrough();
  if (options.stdin !== undefined) stdin.end(options.stdin);
  const code = await cli.run(argv, {
    stdin,
    stdout: stdout.stream,
    stderr: stderr.stream,
    env: options.env ?? {},
    cwd: '/tmp/prop-project'
  });
  const text = stdout.text();
  return {
    code,
    stdout: text,
    stderr: stderr.text(),
    json: text.trimStart().startsWith('{') ? JSON.parse(text) : undefined
  };
}

describe('command layer property invariants (fast-check)', () => {
  it('decideApproval never permits non-interactive destructive or high-finding changes without CI break-glass', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.option(fc.string({ minLength: 1, maxLength: 16 }), { nil: undefined }),
        fc.boolean(),
        fc.boolean(),
        (yes, destructive, highFinding, approve, forAgent, dryRun) => {
          const decision = decideApproval({
            dryRun,
            yes,
            interactive: false,
            approve,
            destructive,
            forAgent,
            highFinding,
            allowUnsafe: false
          });
          if (dryRun) {
            expect(decision).toBe('show-plan');
          } else if (destructive || highFinding) {
            expect(decision).toBe('person-required');
          } else {
            expect(decision).not.toBe('person-required');
          }
        }
      ),
      { numRuns: 200 }
    );
  });

  it('--dry-run never mutates state regardless of --yes, effect, or high findings', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom<'write' | 'destructive'>('write', 'destructive'),
        fc.boolean(),
        fc.boolean(),
        fc.stringMatching(/^[a-z][a-z0-9_-]{1,12}$/),
        async (effect, highFinding, yes, target) => {
          let mutated = false;
          const cmd: ChangeCommand<z.ZodObject<{ name: z.ZodString }>, { ok: true }, { plan: ConfirmPrompt }> = {
            name: 'item change',
            summary: 'Change an item',
            effect,
            positionals: ['name'],
            input: z.object({ name: z.string() }),
            plan: ({ name }) => ({
              plan: {
                title: `Change ${name}`,
                message: highFinding ? '! finding (high): anyone can write rows' : `+ item ${name}`,
                target: { kind: 'workspace', cwd: '/tmp/prop-project' },
                ...(highFinding
                  ? {
                    access: [{
                      table: name,
                      after: { rules: [], grants: [], rowSecurity: true },
                      findingsAdded: [{ id: 'anyone-can-change', level: 'high' as const, summary: 'Anyone can change rows.' }],
                      findingsRemoved: []
                    }]
                  }
                  : {})
              }
            }),
            apply: () => {
              mutated = true;
              return { data: { ok: true } };
            }
          };
          const cli = createCli({ name: 'prop', version: '1.0.0', commands: [cmd] });
          const argv = [
            'item', 'change', target, '--dry-run', '--json',
            ...(yes ? ['--yes'] : [])
          ];
          const res = await runCli(cli, argv);
          expect(mutated).toBe(false);
          expect(res.code).toBe(ExitCode.ok);
          expect(res.json.ok).toBe(true);
          expect(res.json.data.applied).toBe(false);
          expect(res.json.data.planId).toMatch(/^[0-9a-f]{12}$/);
        }
      ),
      { numRuns: 60 }
    );
  });

  it('non-interactive destructive or high-finding plans always exit 4 with person-required, never mutate, and emit clean human-safe meta.next', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.constant({ effect: 'destructive' as const, highFinding: false }),
          fc.constant({ effect: 'write' as const, highFinding: true }),
          fc.constant({ effect: 'destructive' as const, highFinding: true })
        ),
        fc.constantFrom<'none' | 'yes' | 'approve'>('none', 'yes', 'approve'),
        fc.stringMatching(/^[a-f0-9]{12}$/),
        fc.stringMatching(/^[a-z][a-z0-9_]{1,10}$/),
        async ({ effect, highFinding }, mode, approveId, tableName) => {
          let mutated = false;
          const cmd: ChangeCommand<
            z.ZodObject<{ table: z.ZodString; password_stdin: z.ZodOptional<z.ZodBoolean> }>,
            { ok: true },
            { plan: ConfirmPrompt }
          > = {
            name: 'guard test',
            summary: 'Guarded change',
            effect,
            positionals: ['table'],
            input: z.object({
              table: z.string(),
              password_stdin: z.boolean().optional().meta({ 'x-delivery': true })
            }),
            plan: ({ table }) => ({
              plan: {
                title: `Change ${table}`,
                message: highFinding ? '! finding (high): open writes' : `- table ${table}`,
                target: { kind: 'workspace', cwd: '/tmp/prop-project' },
                ...(highFinding
                  ? {
                    access: [{
                      table,
                      after: { rules: [], grants: [], rowSecurity: true },
                      findingsAdded: [{ id: 'anyone-can-change', level: 'high' as const, summary: 'Open writes.' }],
                      findingsRemoved: []
                    }]
                  }
                  : {})
              }
            }),
            apply: () => {
              mutated = true;
              return { data: { ok: true } };
            }
          };
          const cli = createCli({ name: 'prop', version: '1.0.0', commands: [cmd] });
          const argv = [
            'guard', 'test', tableName, '--json',
            ...(mode === 'yes' ? ['--yes'] : mode === 'approve' ? ['--approve', approveId] : []),
            '--password-stdin'
          ];
          const res = await runCli(cli, argv);
          expect(mutated).toBe(false);
          expect(res.code).toBe(ExitCode.signInRequired);
          expect(res.json.ok).toBe(false);
          expect(res.json.error).toMatchObject({
            code: 'person-required',
            userActionRequired: true,
            details: {
              planId: expect.stringMatching(/^[0-9a-f]{12}$/),
              destructive: effect === 'destructive',
              highFinding
            }
          });
          const nextStep = res.json.meta.next[0];
          expect(nextStep.argv).not.toContain('--yes');
          expect(nextStep.argv).not.toContain('--approve');
          expect(nextStep.argv).not.toContain('--password-stdin');
          expect(nextStep.argv).not.toContain('--json');
          expect(nextStep.command).not.toContain(UNSAFE_APPROVAL_ENV);
        }
      ),
      { numRuns: 60 }
    );
  });

  it('exit 3 (approval-required) on safe writes always returns plan + planId + userActionRequired and a replayable --approve step', async () => {
    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[a-z][a-z0-9_-]{1,12}$/), async (target) => {
        let applied: string[] = [];
        const cmd: ChangeCommand<z.ZodObject<{ name: z.ZodString }>, { name: string }, { plan: ConfirmPrompt }> = {
          name: 'safe write',
          summary: 'Safe write',
          effect: 'write',
          positionals: ['name'],
          input: z.object({ name: z.string() }),
          plan: ({ name }) => ({
            plan: {
              title: `Create ${name}`,
              message: `+ ${name}`,
              target: { kind: 'workspace', cwd: '/tmp/prop-project' }
            }
          }),
          apply: ({ name }) => {
            applied.push(name);
            return { data: { name } };
          }
        };
        const cli = createCli({ name: 'prop', version: '1.0.0', commands: [cmd] });
        const stopped = await runCli(cli, ['safe', 'write', target, '--json']);
        expect(stopped.code).toBe(ExitCode.approvalRequired);
        expect(applied).toEqual([]);
        expect(stopped.json.error).toMatchObject({
          code: 'approval-required',
          userActionRequired: true,
          details: { plan: { title: `Create ${target}` }, planId: expect.stringMatching(/^[0-9a-f]{12}$/) }
        });
        const replayArgv = stopped.json.meta.next[0].argv.slice(1);
        const replayed = await runCli(cli, replayArgv);
        expect(replayed.code).toBe(ExitCode.ok);
        expect(applied).toEqual([target]);
      }),
      { numRuns: 40 }
    );
  });

  it('invalid flag values never echo secret markers back into stdout, stderr, or JSON errors', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[A-Za-z0-9]{10,20}$/),
        async (secret) => {
          const cli = createCli({
            name: 'prop',
            version: '1.0.0',
            commands: [{
              name: 'check',
              summary: 'Check typed flags',
              effect: 'read',
              input: z.object({
                count: z.number().int(),
                mode: z.enum(['fast', 'full']).optional()
              }),
              run: (input) => ({ data: input })
            }]
          });
          const res = await runCli(cli, ['check', '--count', `SEC_${secret}`, '--json']);
          expect(res.code).toBe(ExitCode.usage);
          expect(res.stdout + res.stderr).not.toContain(`SEC_${secret}`);
        }
      ),
      { numRuns: 50 }
    );
  });
});

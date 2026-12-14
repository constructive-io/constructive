import { approvalId, type ConfirmPrompt, hasHighFinding, renderPlan } from '@agentic-kit/harness';

import { canceled, visibleText } from './input';
import { type ChangeCommand, CliError, type CommandContext, type CommandErrorCode, type CommandResult, ExitCode, type NextWord } from './types';

/** What the layer does with a planned change, from the flags and the terminal of the run alone. */
export type Approval = 'show-plan' | 'apply' | 'apply-if-same' | 'ask' | 'approval-required' | 'person-required';

/** The condition on every --approve step: an agent must not run it on its own. */
export const APPROVAL_WHEN = 'Only after a person approves this plan';

/** The condition on a destructive or high-finding handoff step: only the person at an interactive terminal may confirm it. */
export const PERSON_TERMINAL_WHEN = 'Only the person may run this in their own interactive terminal';

/**
 * Environment break-glass for trusted CI pipelines that intentionally run destructive or high-finding plans
 * non-interactively. Never advertised as a CLI flag to agents.
 */
export const UNSAFE_APPROVAL_ENV = 'CONSTRUCTIVE_ALLOW_UNSAFE_APPROVAL';

export function allowUnsafeApproval(env: NodeJS.ProcessEnv): boolean {
  const value = env[UNSAFE_APPROVAL_ENV]?.trim().toLowerCase();
  return value === '1' || value === 'true';
}

/**
 * --dry-run shows the plan, --approve <id> applies it only if it is still that plan, and --yes approves any plan.
 * Destructive changes and plans that introduce a high-severity security finding cannot be self-approved when no
 * interactive terminal can confirm them (unless the explicit CI env break-glass is set): they stop with
 * `person-required` (exit 4). At a terminal, the person's own ordinary write applies at once, while a destructive
 * change, a high-finding plan, or any change made for an agent asks first.
 */
export function decideApproval(run: {
  dryRun: boolean;
  yes: boolean;
  interactive: boolean;
  approve?: string;
  destructive: boolean;
  forAgent: boolean;
  highFinding?: boolean;
  allowUnsafe?: boolean;
}): Approval {
  if (run.dryRun) return 'show-plan';
  const unsafe = run.destructive || run.highFinding === true;
  if (!run.interactive && unsafe && !run.allowUnsafe) return 'person-required';
  if (run.approve !== undefined) return 'apply-if-same';
  if (run.yes) return 'apply';
  if (!run.interactive) return 'approval-required';
  return unsafe || run.forAgent ? 'ask' : 'apply';
}

/** The data of a `--dry-run`: nothing was changed, this is what would be, and the id that approves exactly this. */
export interface PlanData {
  applied: false;
  plan: ConfirmPrompt;
  planId: string;
}

/**
 * The run a plan was made for besides its input: the global flags, and the JSON Schema of both, which marks what only
 * says how a secret arrives; why prompts are off, if they are; and whether the run acts for an agent.
 */
export interface PlanRun {
  globals: Record<string, unknown>;
  schema: { input?: object; globals?: object };
  blocker?: string;
  forAgent: boolean;
  inputFromStdin?: boolean;
  /** Called as the apply starts: from then on, an interrupt may leave the change partly made. */
  applying(): void;
}

/** The plan in plain text, then its title as the question: "Delete 3 rows from tasks? (y/n) [n]". */
async function confirmed(ctx: CommandContext, plan: ConfirmPrompt): Promise<boolean> {
  ctx.stderr.write(`${visibleText(renderPlan(plan))}\n\n`);
  const question = visibleText(plan.title.endsWith('?') ? plan.title : `${plan.title}?`);
  const answers = await ctx.prompter.prompt<{ yes?: boolean }>({}, [{ type: 'confirm', name: 'yes', message: question, default: false }]);
  return answers.yes === true;
}

/** Plans the change, and applies it only when the run approves that plan: the one approval step of every change. */
export async function runChange(
  command: ChangeCommand,
  input: Record<string, unknown>,
  ctx: CommandContext,
  dryRun: boolean,
  run: PlanRun
): Promise<CommandResult<unknown>> {
  const planned = await command.plan(input, ctx);
  const { plan } = planned;
  // The id binds the command, its input and global flags (but no x-delivery part), the directory and the plan.
  const planId = approvalId({
    action: command.name,
    input: { input, globals: run.globals },
    schema: { type: 'object', properties: { input: run.schema.input ?? {}, globals: run.schema.globals ?? {} } },
    cwd: ctx.cwd,
    plan
  });
  const destructive = command.effect === 'destructive' || planned.destructive === true;
  const highFinding = hasHighFinding(plan);
  const unsafe = destructive || highFinding;
  const allowUnsafe = allowUnsafeApproval(ctx.env);
  const needs = ctx.interactive ? [] : planned.needs ?? [];
  const approve: NextWord[] = [...needs, '--approve', planId];
  if (run.inputFromStdin) approve.unshift('--input', { placeholder: '@file-with-original-json' });
  // A flag the step adds replaces the value the run gave it (--from-stdin=false), so the step names it once.
  const replaced = needs.map((flag) => flag.replace(/^--/, '').split('=')[0]);
  const shown = (): string => renderPlan(plan);
  // A change interrupted while it was planned is not applied: the interrupt is reported whatever the plan was.
  const apply = (): Promise<CommandResult<unknown>> | CommandResult<unknown> => {
    ctx.signal?.throwIfAborted();
    run.applying();
    return command.apply(input, planned, ctx);
  };
  const approveStep = (drop: string[]) => ({
    ...ctx.followUp(approve, {
      drop: [...drop, 'yes', 'approve', ...replaced, ...(run.inputFromStdin ? ['input'] : [])],
      why: run.inputFromStdin ? 'Apply the plan with the original JSON input in an @file' : 'Apply the plan'
    }),
    when: APPROVAL_WHEN
  });
  const inputProps = (run.schema.input as { properties?: Record<string, unknown> } | undefined)?.properties ?? {};
  const secretDrops = [
    ...(Object.prototype.hasOwnProperty.call(inputProps, 'password_stdin') ? ['password-stdin'] : []),
    ...(Object.prototype.hasOwnProperty.call(inputProps, 'code_stdin') ? ['code-stdin'] : [])
  ];
  // Human-safe interactive command: no --yes, --approve, --dry-run, --json, --no-input, or piped-secret flags.
  const personStep = (drop: string[]) => ({
    ...ctx.followUp(run.inputFromStdin ? ['--input', { placeholder: '@file-with-original-json' }] : [], {
      drop: [...drop, 'yes', 'approve', 'json', 'format', 'no-input', 'tty', ...secretDrops, ...replaced, ...(run.inputFromStdin ? ['input'] : [])],
      why: `The person reviews the plan and confirms it in their own terminal (in ${ctx.cwd})`
    }),
    when: PERSON_TERMINAL_WHEN
  });
  const stop = (code: CommandErrorCode, message: string): CliError<CommandErrorCode> => {
    if (ctx.format === 'text') ctx.stderr.write(`${visibleText(shown())}\n\n`);
    return new CliError<CommandErrorCode>({
      code,
      message,
      hint: 'Show the plan to the person, then run the --approve step.',
      next: [approveStep([])],
      exitCode: ExitCode.approvalRequired,
      details: { plan, planId }
    });
  };
  const stopPersonRequired = (): CliError<CommandErrorCode> => {
    if (ctx.format === 'text') ctx.stderr.write(`${visibleText(shown())}\n\n`);
    const reason = highFinding && destructive
      ? 'This change is destructive and introduces a high-severity security finding'
      : highFinding
        ? 'This plan introduces a high-severity security finding'
        : 'This change is destructive';
    return new CliError<CommandErrorCode>({
      code: 'person-required',
      message: `Nothing changed. ${reason}, so only a person at an interactive terminal may approve and apply it.`,
      ...(run.blocker ? { cause: `This run cannot prompt a person: ${run.blocker}.` } : {}),
      hint: `Show the plan to the person and ask them to run the command in their own interactive terminal (in ${ctx.cwd}).`,
      next: [personStep([])],
      exitCode: ExitCode.signInRequired,
      userActionRequired: true,
      details: { plan, planId, destructive, highFinding }
    });
  };
  const decided = decideApproval({
    dryRun,
    yes: ctx.yes,
    interactive: ctx.interactive,
    approve: ctx.approve,
    destructive,
    forAgent: run.forAgent,
    highFinding,
    allowUnsafe
  });
  switch (decided) {
  case 'show-plan': {
    const data: PlanData = { applied: false, plan, planId };
    const nextStep = !ctx.interactive && unsafe && !allowUnsafe ? personStep(['dry-run']) : approveStep(['dry-run']);
    return { data, text: renderPlan(plan), next: [nextStep] };
  }
  case 'apply-if-same':
    if (ctx.approve === planId) return apply();
    throw stop('plan-changed', 'Nothing changed. The plan is no longer the one that was approved.');
  case 'apply':
    return apply();
  case 'ask':
    if (await confirmed(ctx, plan)) return apply();
    throw canceled();
  case 'approval-required':
    throw stop('approval-required', `Nothing changed. The plan needs a person's approval, and no prompt can ask: ${run.blocker}.`);
  case 'person-required':
    throw stopPersonRequired();
  }
}

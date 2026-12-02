import { approvalId, type ConfirmPrompt, renderPlan } from '@agentic-kit/harness';

import { layerError } from './input';
import { type ChangeCommand, CliError, type CommandContext, type CommandErrorCode, type CommandResult, ExitCode } from './types';

/** What the layer does with a planned change, from the flags and the terminal of the run alone. */
export type Approval = 'show-plan' | 'apply' | 'apply-if-same' | 'ask' | 'approval-required';

/**
 * --dry-run shows the plan, --approve <id> applies it only if it is still that plan, --yes approves any plan, a
 * terminal asks, and anything else stops before the change.
 */
export function decideApproval(run: { dryRun: boolean; yes: boolean; interactive: boolean; approve?: string }): Approval {
  if (run.dryRun) return 'show-plan';
  if (run.approve !== undefined) return 'apply-if-same';
  if (run.yes) return 'apply';
  return run.interactive ? 'ask' : 'approval-required';
}

/** The data of a `--dry-run`: nothing was changed, this is what would be, and the id that approves exactly this. */
export interface PlanData {
  applied: false;
  plan: ConfirmPrompt;
  planId: string;
}

/** The run a plan was made for besides its input: the global flags, and the JSON Schema of both, which marks their secrets. */
export interface PlanRun {
  globals: Record<string, unknown>;
  schema: { input?: object; globals?: object };
  /** The text with the run's secrets replaced: a plan shown on stderr or in a prompt is outside the output envelope. */
  hide: (text: string) => string;
}

async function confirmed(ctx: CommandContext, shown: string): Promise<boolean> {
  const answers = await ctx.prompter.prompt<{ yes?: boolean }>({}, [{ type: 'confirm', name: 'yes', message: `${shown}\n\nApply?`, default: false }]);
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
  // The id binds the command, its input and global flags (but no x-secret or x-delivery part), the directory and the plan.
  const planId = approvalId({
    action: command.name,
    input: { input, globals: run.globals },
    schema: { type: 'object', properties: { input: run.schema.input ?? {}, globals: run.schema.globals ?? {} } },
    cwd: ctx.cwd,
    plan
  });
  const needs = ctx.interactive ? [] : planned.needs ?? [];
  const approve = [...needs, '--approve', planId];
  // A flag the step adds replaces the value the run gave it (--from-stdin=false), so the step names it once.
  const replaced = needs.map((flag) => flag.replace(/^--/, '').split('=')[0]);
  const shown = (): string => run.hide(renderPlan(plan));
  // A change interrupted while it was planned is not applied: the interrupt is reported whatever the plan was.
  const apply = (): Promise<CommandResult<unknown>> | CommandResult<unknown> => {
    if (ctx.signal?.aborted) throw layerError({ code: 'interrupted', message: 'The command was interrupted (SIGINT). Nothing changed.', exitCode: ExitCode.interrupted });
    return command.apply(input, planned, ctx);
  };
  const stop = (code: CommandErrorCode, message: string): CliError<CommandErrorCode> => {
    if (ctx.format === 'text') ctx.stderr.write(`${shown()}\n\n`);
    // The command wrote the plan, so the error is not the layer's own text: it is searched for secrets like any other.
    return new CliError<CommandErrorCode>({
      code,
      message,
      hint: 'Show the plan to the person, then run the --approve step.',
      next: [ctx.followUp(approve, { drop: ['yes', 'approve', ...replaced], why: 'Apply after approval' })],
      exitCode: ExitCode.approvalRequired,
      details: { plan, planId }
    });
  };
  switch (decideApproval({ dryRun, yes: ctx.yes, interactive: ctx.interactive, approve: ctx.approve })) {
  case 'show-plan': {
    const data: PlanData = { applied: false, plan, planId };
    return {
      data,
      text: renderPlan(plan),
      next: [ctx.followUp(approve, { drop: ['dry-run', 'yes', 'approve', ...replaced], why: 'Apply after approval' })]
    };
  }
  case 'apply-if-same':
    if (ctx.approve === planId) return apply();
    throw stop('plan-changed', 'Nothing changed. The plan is no longer the one that was approved.');
  case 'apply':
    return apply();
  case 'ask':
    if (await confirmed(ctx, shown())) return apply();
    throw layerError({ code: 'cancelled', message: 'Not approved. Nothing changed.', exitCode: ExitCode.failure });
  case 'approval-required':
    throw stop('approval-required', 'Nothing changed. The plan needs approval, and there is no terminal to ask.');
  }
}

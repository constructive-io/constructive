import { createHash } from 'crypto';

import { type AnyHarnessTool, failureText, type HarnessToolResult, type ToolFailure } from '../tools/tool';
import type { GatePolicy } from './policy';
import type { ConfirmPrompt, PlanTarget } from './preview';

type Schema = {
  [key: string]: unknown;
  properties?: Record<string, Schema>;
  items?: Schema | Schema[];
  additionalProperties?: boolean | Schema;
  anyOf?: Schema[];
  oneOf?: Schema[];
  allOf?: Schema[];
};

function branchesFor(value: unknown, schema: Schema): Schema[] {
  const alternatives = schema.anyOf ?? schema.oneOf;
  const matching = alternatives?.filter((branch) => Object.entries(branch.properties ?? {}).every(([key, property]) =>
    !Object.hasOwn(property, 'const') || value === null || typeof value !== 'object' ||
    (value as Record<string, unknown>)[key] === property.const
  ));
  return [schema, ...(schema.allOf ?? []).flatMap((branch) => branchesFor(value, branch)),
    ...(matching?.length === 1 ? branchesFor(value, matching[0]) : [])];
}

// A value an approval leaves out: one that only says how a secret arrives (`--password-stdin`), which a run without a
// terminal adds to the approved command.
const unbound = (schema: Schema | undefined): boolean =>
  !!schema && (schema['x-delivery'] === true || [schema.anyOf, schema.oneOf, schema.allOf].some((branches) => !!branches?.length && branches.every(unbound)));

// The value with its keys sorted and its unbound parts left out, so the same call always reads the same.
function bound(value: unknown, schema: Schema | undefined): unknown {
  if (Array.isArray(value)) return value.map((item) => bound(item, Array.isArray(schema?.items) ? undefined : schema?.items));
  if (value === null || typeof value !== 'object') return value;
  const branches = schema ? branchesFor(value, schema) : [];
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .flatMap((key) => {
        const children = branches.flatMap((branch) => {
          const child = branch.properties?.[key] ?? (typeof branch.additionalProperties === 'object' ? branch.additionalProperties : undefined);
          return child ? [child] : [];
        });
        return children.length && children.every(unbound) ? [] : [[key, bound((value as Record<string, unknown>)[key], children.length === 1 ? children[0] : undefined)]];
      })
  );
}

/** One call a person approves: the tool or command, its input (with its JSON Schema, which marks what only says how a secret arrives), the directory it acts in, and the plan they saw. */
export type ApprovedCall = { action: string; input: unknown; schema?: object; cwd: string; plan: ConfirmPrompt };

/**
 * The id of one approval. The same call with the same plan has the same id, and a change to the action, the input,
 * the directory or the plan gives another, so an approval of one plan cannot apply another. The input parts its
 * schema marks `x-delivery` are left out.
 */
export function approvalId({ action, input, schema, cwd, plan }: ApprovedCall): string {
  const call = { action, input: bound(input, schema as Schema | undefined), cwd, plan: bound(plan, undefined) };
  return createHash('sha256').update(JSON.stringify(call)).digest('hex').slice(0, 12);
}

/**
 * What a person approved for one call, and the gate that made its plan, so the tool can make the plan again at apply.
 * `tables`, for a plan that names rows by table, keeps only the rows of the tables the person left ticked.
 */
export type RecordedApproval = { id: string; gate: GatePolicy; tables?: readonly string[] };

const APPROVAL_TTL_MS = 60_000;
const approvals = new Map<string, { approval: RecordedApproval; expiresAt: number }>();
const keyOf = (toolCallId: string, cwd: string): string => JSON.stringify([cwd, toolCallId]);

/** Keeps the approval of one call for 60 seconds, until the tool takes it at apply. */
export function recordApproval(toolCallId: string, cwd: string, approval: RecordedApproval): void {
  const key = keyOf(toolCallId, cwd);
  const entry = { approval, expiresAt: Date.now() + APPROVAL_TTL_MS };
  approvals.set(key, entry);
  setTimeout(() => {
    if (approvals.get(key) === entry) approvals.delete(key);
  }, APPROVAL_TTL_MS).unref();
}

/** The approval of one call, once: a second take finds none. */
export function takeApproval(toolCallId: string, cwd: string): RecordedApproval | undefined {
  const key = keyOf(toolCallId, cwd);
  const entry = approvals.get(key);
  approvals.delete(key);
  return entry && Date.now() < entry.expiresAt ? entry.approval : undefined;
}

const kept = (target: PlanTarget, tables: readonly string[] | undefined): PlanTarget =>
  target.kind === 'database' && target.rows && tables ? { ...target, rows: target.rows.filter((row) => tables.includes(row.tableName)) } : target;

function refused(failure: ToolFailure): HarnessToolResult {
  return { content: [{ type: 'text', text: failureText(failure) }], details: { success: false, message: failureText(failure) }, failure };
}

/**
 * `tool` with the check a gated host relies on at apply. A gated host passes a call id and records the approval
 * under it (recordApproval); the call then runs only while the plan the approving gate makes now is the plan the
 * person approved, for the same input and directory, and the tool gets that plan's target as `approved`. A call
 * without a call id comes from a host that does not gate, and runs as it is. A read is returned unchanged.
 */
export function requireApproval<T extends AnyHarnessTool>(tool: T): T {
  if (tool.effect === 'read') return tool;
  const checked: AnyHarnessTool = {
    ...tool,
    async execute(params, ctx) {
      if (!ctx.toolCallId) return tool.execute(params, ctx);
      const approval = takeApproval(ctx.toolCallId, ctx.cwd);
      if (!approval) {
        return refused({
          code: 'not-approved',
          message: `No approval of this ${tool.name} call is waiting (it was never given, was used, or ran out after 60 seconds), so nothing changed.`,
          hint: 'Show the plan to the person, and call again once they approve it.'
        });
      }
      const decision = await approval.gate.resolvePrompt({ toolName: tool.name, toolCallId: ctx.toolCallId, input: params as Record<string, unknown> }, ctx.cwd);
      if (decision.kind === 'blocked') return refused(decision.failure);
      if (approvalId({ action: tool.name, input: decision.input, cwd: ctx.cwd, plan: decision.prompt }) !== approval.id) {
        return refused({
          code: 'plan-changed',
          message: `The plan of this ${tool.name} call is no longer the one the person approved (what it acts on or its input changed), so nothing changed.`,
          hint: 'Show the new plan to the person, and call again once they approve it.'
        });
      }
      return tool.execute(params, { ...ctx, approved: kept(decision.prompt.target, approval.tables) });
    }
  };
  return checked as T;
}

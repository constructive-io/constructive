import type { GuardEvaluation } from '../types.js';
import { checkCodeRulesForTool } from './code-rules.js';
import { evaluateHardDeny } from './hard-deny.js';

export type NormalizedPreToolUsePayload = {
  toolName: string;
  toolInput: Record<string, unknown>;
  cwd?: string;
};

export type EvaluatePreToolUseOptions = {
  homeDir?: string;
  extraDenyPaths?: readonly string[];
  workspaceCwd?: string;
  skipHardDeny?: boolean;
  skipCodeRules?: boolean;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function coerceToolInput(raw: unknown): Record<string, unknown> {
  if (isPlainObject(raw)) return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (isPlainObject(parsed)) return parsed;
      } catch {
        // Fall through to empty object.
      }
    }
  }
  return {};
}

function extractString(obj: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }
  return undefined;
}

/**
 * Normalizes PreToolUse payloads from Claude Code (`tool_name`, `tool_input`),
 * Codex (`tool_name`/`tool`, `tool_input`/`input`), and Antigravity
 * (`toolName`/`tool_name`, `toolInput`/`parameters`) into a unified shape.
 */
export function normalizePreToolUsePayload(payload: unknown): NormalizedPreToolUsePayload | null {
  if (!isPlainObject(payload)) return null;

  // Unwrap optional `{ event: { ... } }` envelope if present.
  const source = isPlainObject(payload.event) ? payload.event : payload;

  const cwd =
    extractString(source, ['cwd', 'workspaceCwd', 'working_directory', 'workingDirectory']) ??
    extractString(payload, ['cwd', 'workspaceCwd', 'working_directory', 'workingDirectory']);

  // Direct string tool name (Claude: tool_name, Codex: tool_name/tool, Antigravity: toolName/tool_name).
  let toolName = extractString(source, ['tool_name', 'toolName', 'tool', 'name']);
  let rawInput: unknown =
    source.tool_input ??
    source.toolInput ??
    source.parameters ??
    source.input ??
    source.arguments ??
    source.args;

  // Handle nested `tool_info: { name, parameters }` or `tool: { name, input }`.
  if (!toolName && isPlainObject(source.tool_info)) {
    toolName = extractString(source.tool_info, ['name', 'tool_name', 'toolName']);
    if (rawInput === undefined) {
      rawInput =
        source.tool_info.parameters ??
        source.tool_info.tool_input ??
        source.tool_info.input ??
        source.tool_info.arguments;
    }
  }
  if (!toolName && isPlainObject(source.tool)) {
    toolName = extractString(source.tool, ['name', 'tool_name', 'toolName']);
    if (rawInput === undefined) {
      rawInput =
        source.tool.input ??
        source.tool.tool_input ??
        source.tool.parameters ??
        source.tool.arguments;
    }
  }

  if (!toolName) return null;

  return {
    toolName,
    toolInput: coerceToolInput(rawInput),
    ...(cwd ? { cwd } : {}),
  };
}

/**
 * Runs Constructive's unified `PreToolUse` checks (hard-deny paths first, then
 * code rules) against any Claude, Codex, or Antigravity hook payload.
 */
export function evaluatePreToolUse(
  payload: unknown,
  opts: EvaluatePreToolUseOptions = {},
): GuardEvaluation {
  const normalized = normalizePreToolUsePayload(payload);
  if (!normalized) {
    return { decision: 'allow' };
  }

  const workspaceCwd = opts.workspaceCwd ?? normalized.cwd;

  if (!opts.skipHardDeny) {
    const hardDeny = evaluateHardDeny(normalized.toolName, normalized.toolInput, {
      ...(opts.homeDir !== undefined ? { homeDir: opts.homeDir } : {}),
      ...(opts.extraDenyPaths !== undefined ? { extraDenyPaths: opts.extraDenyPaths } : {}),
      ...(workspaceCwd !== undefined ? { workspaceCwd } : {}),
    });
    if (hardDeny) {
      return {
        decision: 'deny',
        reason: hardDeny.message,
        violation: hardDeny,
      };
    }
  }

  if (!opts.skipCodeRules) {
    const codeViolation = checkCodeRulesForTool(normalized.toolName, normalized.toolInput);
    if (codeViolation) {
      return {
        decision: 'deny',
        reason: codeViolation.message,
        violation: codeViolation,
      };
    }
  }

  return { decision: 'allow' };
}

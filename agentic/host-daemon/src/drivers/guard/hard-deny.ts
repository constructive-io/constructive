// Hard-deny sensitive path guardrail and harness environment scrubber shared
// across Antigravity, Claude Agent, Codex, and Pi.
//
// Blocks reading, writing, editing, or shell-accessing sensitive secret files
// (`.env`, `.env.*` except template files) and credential stores (`~/.ssh`,
// `~/.aws`, `~/.gnupg`, `~/.kube`, `~/.constructive/config`,
// `~/.git-credentials`, `~/.netrc`, plus caller-supplied `extraDenyPaths`).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { GuardViolation } from '../types.js';

export type HardDenyOptions = {
  homeDir?: string;
  extraDenyPaths?: readonly string[];
  workspaceCwd?: string;
};

type DenyRoot = {
  lexical: string;
  canonical: string;
  label: string;
  ruleId: string;
};

const CASE_INSENSITIVE_FS = process.platform === 'darwin' || process.platform === 'win32';

export const ALLOWED_ENV_TEMPLATE_NAMES: ReadonlySet<string> = new Set([
  '.env.example',
  '.env.sample',
  '.env.template',
]);

export const DEFAULT_HOME_DENY_ENTRIES: ReadonlyArray<{
  rel: string;
  label: string;
  ruleId: string;
}> = [
  { rel: '.ssh', label: 'SSH keys (~/.ssh)', ruleId: 'DENY-SSH' },
  { rel: '.aws', label: 'AWS credentials (~/.aws)', ruleId: 'DENY-AWS' },
  { rel: '.gnupg', label: 'GPG keys (~/.gnupg)', ruleId: 'DENY-GNUPG' },
  { rel: '.kube', label: 'Kubernetes config (~/.kube)', ruleId: 'DENY-KUBE' },
  {
    rel: path.join('.constructive', 'config'),
    label: 'Constructive credentials (~/.constructive/config)',
    ruleId: 'DENY-CONSTRUCTIVE-CONFIG',
  },
  {
    rel: '.git-credentials',
    label: 'Git credentials (~/.git-credentials)',
    ruleId: 'DENY-GIT-CREDENTIALS',
  },
  { rel: '.netrc', label: 'Network credentials (~/.netrc)', ruleId: 'DENY-NETRC' },
];

const FILE_TOOLS = new Set([
  'read',
  'read_file',
  'view_file',
  'view_file_outline',
  'view_code_item',
  'write',
  'write_file',
  'write_to_file',
  'create_file',
  'edit',
  'edit_file',
  'multiedit',
  'multi_edit',
  'replace_file_content',
  'multi_replace_file_content',
  'apply_patch',
  'notebookedit',
  'notebook_edit',
  'glob',
  'grep',
  'grep_search',
  'find_by_name',
  'list_dir',
  'ls',
]);

const SHELL_TOOLS = new Set(['bash', 'run_command', 'exec_command', 'commandexecution', 'shell']);

const PATH_FIELD_KEYS = [
  'path',
  'Path',
  'file_path',
  'filePath',
  'TargetFile',
  'AbsolutePath',
  'notebook_path',
  'SearchPath',
  'SearchDirectory',
  'DirectoryPath',
  'target',
] as const;

const GLOB_FIELD_KEYS = ['pattern', 'Pattern', 'glob', 'Glob'] as const;

function normalizeForCompare(p: string): string {
  const normalized = path.normalize(p);
  const trimmed =
    normalized.length > 1 && normalized.endsWith(path.sep) ? normalized.slice(0, -1) : normalized;
  return CASE_INSENSITIVE_FS ? trimmed.toLowerCase() : trimmed;
}

function pathContains(root: string, candidate: string): boolean {
  const normRoot = normalizeForCompare(root);
  const normCandidate = normalizeForCompare(candidate);
  if (normCandidate === normRoot) return true;
  const prefix = normRoot.endsWith(path.sep) ? normRoot : `${normRoot}${path.sep}`;
  return normCandidate.startsWith(prefix);
}

/**
 * Resolves symlinks on `targetPath` or its nearest existing ancestor so symlink
 * escapes and macOS `/tmp` <-> `/private/tmp` aliases cannot bypass checks.
 */
function canonicalizePathSync(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  try {
    return fs.realpathSync(resolved);
  } catch {
    // Walk upward until we hit an existing ancestor, then rejoin remaining tail.
    const tail: string[] = [];
    let current = resolved;
    while (true) {
      const parent = path.dirname(current);
      if (parent === current) return resolved;
      tail.unshift(path.basename(current));
      current = parent;
      try {
        const realAncestor = fs.realpathSync(current);
        return path.join(realAncestor, ...tail);
      } catch {
        // Keep climbing.
      }
    }
  }
}

function expandHome(rawPath: string, homeDir: string): string {
  if (rawPath === '~') return homeDir;
  if (rawPath.startsWith('~/') || rawPath.startsWith('~\\')) {
    return path.join(homeDir, rawPath.slice(2));
  }
  if (rawPath === '$HOME' || rawPath === '${HOME}') return homeDir;
  if (rawPath.startsWith('$HOME/') || rawPath.startsWith('$HOME\\')) {
    return path.join(homeDir, rawPath.slice(6));
  }
  if (rawPath.startsWith('${HOME}/') || rawPath.startsWith('${HOME}\\')) {
    return path.join(homeDir, rawPath.slice(8));
  }
  return rawPath;
}

export function isDeniedEnvFileName(name: string): boolean {
  const base = path.basename(name.replace(/\\/g, '/')).toLowerCase();
  if (base === '.env') return true;
  if (/^\.env[*?[\]]/.test(base)) return true;
  if (base.startsWith('.env.')) {
    return !ALLOWED_ENV_TEMPLATE_NAMES.has(base);
  }
  return false;
}

function globTargetsEnvSecret(globPattern: string): boolean {
  const parts = globPattern
    .split(/[{},/\\]/)
    .map((part) => part.trim())
    .filter(Boolean);

  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === '*' || lower === '**') continue;
    if (lower === '.env' || lower === '.env*') return true;
    if (lower.startsWith('.env.')) {
      if (!ALLOWED_ENV_TEMPLATE_NAMES.has(lower)) return true;
    }
  }
  return false;
}

function buildDenyRoots(homeDir: string, extraDenyPaths?: readonly string[]): DenyRoot[] {
  const roots: DenyRoot[] = [];
  const resolvedHome = path.resolve(homeDir);

  for (const entry of DEFAULT_HOME_DENY_ENTRIES) {
    const lexical = path.join(resolvedHome, entry.rel);
    roots.push({
      lexical,
      canonical: canonicalizePathSync(lexical),
      label: entry.label,
      ruleId: entry.ruleId,
    });
  }

  if (extraDenyPaths) {
    for (const raw of extraDenyPaths) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const expanded = expandHome(trimmed, resolvedHome);
      const lexical = path.resolve(expanded);
      roots.push({
        lexical,
        canonical: canonicalizePathSync(lexical),
        label: `protected path (${trimmed})`,
        ruleId: 'DENY-EXTRA-PATH',
      });
    }
  }

  return roots;
}

function checkCandidatePath(
  rawPath: string,
  cwd: string,
  homeDir: string,
  roots: readonly DenyRoot[],
): GuardViolation | null {
  const trimmed = rawPath.trim();
  if (!trimmed) return null;

  const expanded = expandHome(trimmed, homeDir);
  const lexical = path.resolve(cwd, expanded);
  const canonical = canonicalizePathSync(lexical);

  if (isDeniedEnvFileName(lexical) || isDeniedEnvFileName(canonical)) {
    return {
      ruleId: 'DENY-ENV',
      category: 'hard-deny',
      message: `Access to environment secret file "${trimmed}" is blocked by Constructive guardrails (only .env.example, .env.sample, and .env.template are permitted).`,
      path: trimmed,
    };
  }

  for (const root of roots) {
    if (
      pathContains(root.lexical, lexical) ||
      pathContains(root.canonical, lexical) ||
      pathContains(root.lexical, canonical) ||
      pathContains(root.canonical, canonical)
    ) {
      return {
        ruleId: root.ruleId,
        category: 'hard-deny',
        message: `Access to ${root.label} ("${trimmed}") is blocked by Constructive guardrails.`,
        path: trimmed,
      };
    }
  }

  return null;
}

function extractApplyPatchPaths(patchText: string): string[] {
  const out: string[] = [];
  const re =
    /^\*\*\*\s+(?:Add|Update|Delete)\s+File:\s*(.+?)\s*$|^\*\*\*\s+Move\s+to:\s*(.+?)\s*$/gm;
  let match: RegExpExecArray | null;
  while ((match = re.exec(patchText)) !== null) {
    const filePath = (match[1] ?? match[2] ?? '').trim();
    if (filePath) out.push(filePath);
  }
  return out;
}

function extractFileToolPaths(toolName: string, input: Record<string, unknown>): string[] {
  const paths: string[] = [];

  for (const key of PATH_FIELD_KEYS) {
    const value = input[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      paths.push(value.trim());
    }
  }

  for (const arrayKey of ['files', 'paths']) {
    const value = input[arrayKey];
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string' && item.trim().length > 0) {
          paths.push(item.trim());
        }
      }
    }
  }

  if (toolName === 'apply_patch') {
    for (const key of ['patch', 'input', 'content', 'Patch']) {
      const value = input[key];
      if (typeof value === 'string' && value.length > 0) {
        paths.push(...extractApplyPatchPaths(value));
      }
    }
  }

  return paths;
}

/**
 * Splits a shell command into statements separated by `&&`, `||`, `;`, `|`, or
 * newlines (respecting single/double quotes and backslash escapes), then
 * tokenizes each statement so we can track `cd <dir>` and inspect path args.
 */
function splitShellStatements(command: string): string[][] {
  const statements: string[][] = [];
  let currentTokens: string[] = [];
  let current = '';
  let quote: "'" | '"' | null = null;
  let escaped = false;

  const pushToken = () => {
    if (current.length > 0) {
      currentTokens.push(current);
      current = '';
    }
  };

  const pushStatement = () => {
    pushToken();
    if (currentTokens.length > 0) {
      statements.push(currentTokens);
      currentTokens = [];
    }
  };

  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote !== null) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === '\n' || ch === ';') {
      pushStatement();
      continue;
    }
    if (ch === '|' || ch === '&') {
      const next = command[i + 1];
      if (next === ch) {
        i++;
      }
      pushStatement();
      continue;
    }
    if (/\s/.test(ch)) {
      pushToken();
      continue;
    }
    current += ch;
  }

  pushStatement();
  return statements;
}

function candidatePathsFromShellToken(token: string): string[] {
  const out: string[] = [];
  const trimmed = token.trim();
  if (!trimmed) return out;

  // Strip leading redirection operators (`<`, `>`, `>>`, `2>`, `&>`).
  const withoutRedir = trimmed.replace(/^(?:\d*|&)[<>]+/, '');
  if (withoutRedir && withoutRedir !== trimmed) {
    out.push(withoutRedir);
  }

  const base = withoutRedir || trimmed;

  // Handle `--flag=value` or `VAR=value` assignments (e.g., `KUBECONFIG=~/.kube/config`, `if=.env`).
  const eqIdx = base.indexOf('=');
  if (eqIdx > 0 && eqIdx < base.length - 1) {
    out.push(base.slice(eqIdx + 1));
  }

  if (!base.startsWith('-')) {
    out.push(base);
  }

  // Also scan embedded paths inside inline scripts (e.g. `open('.env')`,
  // `readFileSync('/home/user/.ssh/id_rsa')`, `cat "$HOME/.aws/credentials"`).
  const embeddedRe =
    /(?:^|[\s"'`(=:<,;])((?:~|\$HOME|\$\{HOME\}|\.\.?|\/)[^\s"'`();&|<>]*|\.(?:env(?:\.[A-Za-z0-9._-]+)?|netrc|git-credentials))(?=$|[\s"'`);&|<>:,])/g;
  let match: RegExpExecArray | null;
  while ((match = embeddedRe.exec(base)) !== null) {
    const candidate = match[1];
    if (candidate && candidate !== base) {
      out.push(candidate);
    }
  }

  return out;
}

function checkShellCommand(
  command: string,
  initialCwd: string,
  homeDir: string,
  roots: readonly DenyRoot[],
): GuardViolation | null {
  let effectiveCwd = initialCwd;
  const statements = splitShellStatements(command);

  for (const tokens of statements) {
    if (tokens.length === 0) continue;

    // Check every token in the statement against sensitive paths.
    for (const token of tokens) {
      for (const candidate of candidatePathsFromShellToken(token)) {
        const violation = checkCandidatePath(candidate, effectiveCwd, homeDir, roots);
        if (violation) return violation;
      }
    }

    // Track `cd <dir>` so chained statements like `cd ~/.ssh && cat id_rsa`
    // or `cd sub && cat .env` resolve relative paths accurately.
    if (tokens[0] === 'cd' && tokens.length >= 2) {
      const target = tokens[1];
      if (target && target !== '-') {
        effectiveCwd = path.resolve(effectiveCwd, expandHome(target, homeDir));
      }
    }
  }

  return null;
}

/**
 * Evaluates a tool invocation against Constructive's hard-deny sensitive path
 * policy across Claude, Codex, Antigravity, and Pi tool names.
 */
export function evaluateHardDeny(
  toolName: string,
  input: Record<string, unknown>,
  opts: HardDenyOptions = {},
): GuardViolation | null {
  const homeDir = path.resolve(opts.homeDir ?? os.homedir());
  const workspaceCwd = path.resolve(opts.workspaceCwd ?? process.cwd());
  const roots = buildDenyRoots(homeDir, opts.extraDenyPaths);
  const normalizedTool = toolName.trim().toLowerCase();

  if (SHELL_TOOLS.has(normalizedTool)) {
    const inputCwd =
      typeof input.cwd === 'string'
        ? input.cwd
        : typeof input.Cwd === 'string'
          ? input.Cwd
          : typeof input.workdir === 'string'
            ? input.workdir
            : undefined;

    if (inputCwd) {
      const cwdViolation = checkCandidatePath(inputCwd, workspaceCwd, homeDir, roots);
      if (cwdViolation) return cwdViolation;
    }

    const effectiveCwd = inputCwd
      ? path.resolve(workspaceCwd, expandHome(inputCwd, homeDir))
      : workspaceCwd;

    let command: string | undefined;
    for (const key of ['command', 'CommandLine', 'cmd']) {
      if (typeof input[key] === 'string' && input[key].length > 0) {
        command = input[key];
        break;
      }
    }
    if (!command && Array.isArray(input.argv)) {
      command = input.argv.filter((part): part is string => typeof part === 'string').join(' ');
    }

    if (!command) return null;
    return checkShellCommand(command, effectiveCwd, homeDir, roots);
  }

  if (FILE_TOOLS.has(normalizedTool) || extractFileToolPaths(normalizedTool, input).length > 0) {
    for (const rawPath of extractFileToolPaths(normalizedTool, input)) {
      const violation = checkCandidatePath(rawPath, workspaceCwd, homeDir, roots);
      if (violation) return violation;
    }

    for (const globKey of GLOB_FIELD_KEYS) {
      const globVal = input[globKey];
      if (typeof globVal === 'string' && globTargetsEnvSecret(globVal)) {
        return {
          ruleId: 'DENY-ENV',
          category: 'hard-deny',
          message: `Pattern "${globVal}" targets sensitive environment files and is blocked by Constructive guardrails.`,
          path: globVal,
        };
      }
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Harness Environment Scrubbing
// ---------------------------------------------------------------------------

/** Explicit CLI auth / runtime env prefixes preserved for user-installed CLIs. */
const PRESERVED_CLI_AUTH_PREFIXES = [
  'ANTHROPIC_',
  'CLAUDE_',
  'OPENAI_',
  'CODEX_',
  'GEMINI_',
  'GOOGLE_',
  'AGY_',
  'VERTEX_',
] as const;

/**
 * Inherited parent CLI session stamp env vars that must never leak into
 * independent child CLI harness processes. Stripped before prefix-based auth
 * preservation; explicit `overrides` passed to `scrubHarnessEnv` still win.
 */
export const PARENT_AGENT_SESSION_STAMP_ENV_KEYS: ReadonlySet<string> = new Set([
  'CLAUDECODE',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_BRIDGE_SESSION_ID',
  'CLAUDE_CODE_HOST_SESSION_ID',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_DESKTOP_APP_VERSION',
  'CLAUDE_EFFORT',
  'CLAUDE_PID',
  'CLAUDE_AGENT_SDK_VERSION',
  'CODEX_THREAD_ID',
  'CODEX_SESSION_ID',
  'CODEX_TOOL_CALL_ID',
  'CODEX_VERSION',
  'CODEX_CI',
  'CODEX_PERMISSION_PROFILE',
  'CODEX_APPLY_PATCH_PRESERVE_LINE_ENDINGS',
  'CODEX_PLUGIN_METRICS_OUTPUT',
]);

const CLOUD_BACKEND_SECRET_OPT_INS: ReadonlyArray<{
  flag: string;
  vars: readonly string[];
}> = [
  {
    flag: 'CLAUDE_CODE_USE_BEDROCK',
    vars: ['AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_SECURITY_TOKEN'],
  },
  {
    flag: 'CLAUDE_CODE_USE_FOUNDRY',
    vars: ['AZURE_CLIENT_SECRET'],
  },
  {
    flag: 'CLAUDE_CODE_USE_VERTEX',
    vars: ['GCP_SERVICE_ACCOUNT_KEY'],
  },
];

const STRIPPED_EXACT_VARS: ReadonlySet<string> = new Set([
  'BASH_ENV',
  'ENV',
  'CDPATH',
  'NODE_OPTIONS',
  'NODE_ENV',
  'ELECTRON_RUN_AS_NODE',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AWS_SECURITY_TOKEN',
  'AZURE_CLIENT_SECRET',
  'GCP_SERVICE_ACCOUNT_KEY',
  'GITHUB_TOKEN',
  'GH_TOKEN',
  'GITLAB_TOKEN',
  'NPM_TOKEN',
  'PGPASSWORD',
  'POSTGRES_PASSWORD',
  'DATABASE_URL',
  'REDIS_PASSWORD',
  'STRIPE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'CLOUDFLARE_API_TOKEN',
  'MACHINE_ENROLLMENT_TOKEN',
  'CONSTRUCTIVE_SYNC_TOKEN',
  'CONSTRUCTIVE_MCP_TOKEN',
]);

const STRIPPED_PATTERNS: readonly RegExp[] = [
  /^DYLD_/i,
  /^LD_/i,
  /^CONSTRUCTIVE_SECRET_/i,
  /^CONSTRUCTIVE_INTERNAL_/i,
  /^CONSTRUCTIVE_ADMIN_/i,
  /^CONSTRUCTIVE_(?:SERVICE_KEY|PRIVATE_KEY|MASTER_KEY|DB_PASSWORD|JWT_SECRET)/i,
  /(?:_SECRET_KEY|_PRIVATE_KEY|_SIGNING_SECRET|_MASTER_KEY|_CLIENT_SECRET|_DB_PASSWORD|_ACCESS_SECRET)$/i,
];

function isTruthyEnvFlag(value: string | undefined): boolean {
  if (value === undefined) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

function resolveEffectiveEnvValue(
  targetUpperKey: string,
  baseEnv: NodeJS.ProcessEnv | Record<string, string | undefined>,
  overrides?: Record<string, string | undefined>,
): string | undefined {
  if (overrides) {
    let matchedOverride = false;
    let overrideValue: string | undefined;
    for (const [key, value] of Object.entries(overrides)) {
      if (key.toUpperCase() === targetUpperKey) {
        matchedOverride = true;
        overrideValue = value;
      }
    }
    if (matchedOverride) return overrideValue;
  }

  let baseValue: string | undefined;
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined) continue;
    if (key.toUpperCase() === targetUpperKey) {
      baseValue = value;
    }
  }
  return baseValue;
}

function getPreservedCloudSecretVars(
  baseEnv: NodeJS.ProcessEnv | Record<string, string | undefined>,
  overrides?: Record<string, string | undefined>,
): ReadonlySet<string> {
  const preserved = new Set<string>();
  for (const { flag, vars } of CLOUD_BACKEND_SECRET_OPT_INS) {
    if (isTruthyEnvFlag(resolveEffectiveEnvValue(flag, baseEnv, overrides))) {
      for (const envVar of vars) {
        preserved.add(envVar);
      }
    }
  }
  return preserved;
}

function isPreservedCliAuthVar(key: string): boolean {
  const upper = key.toUpperCase();
  return PRESERVED_CLI_AUTH_PREFIXES.some((prefix) => upper.startsWith(prefix));
}

function shouldStripEnvVar(key: string, preservedCloudSecretVars: ReadonlySet<string>): boolean {
  const upper = key.toUpperCase();
  if (PARENT_AGENT_SESSION_STAMP_ENV_KEYS.has(upper)) return true;
  if (preservedCloudSecretVars.has(upper)) return false;
  if (STRIPPED_EXACT_VARS.has(upper)) return true;
  if (isPreservedCliAuthVar(upper)) return false;
  return STRIPPED_PATTERNS.some((pattern) => pattern.test(key));
}

/**
 * Produces a clean child-process environment for native CLI harnesses.
 * Strips dynamic loader injection vars (`DYLD_*`, `LD_*`), shell startup
 * injection vars (`BASH_ENV`, `ENV`, `CDPATH`), inherited parent CLI session
 * stamps (`PARENT_AGENT_SESSION_STAMP_ENV_KEYS`), Constructive internal secrets
 * (`CONSTRUCTIVE_SECRET_*`, etc.), and sensitive host cloud/DB credentials,
 * while preserving `PATH`, `HOME`, and user CLI auth variables. Cloud provider
 * secrets are preserved only when the matching cloud backend opt-in flag
 * (`CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_FOUNDRY`, or
 * `CLAUDE_CODE_USE_VERTEX`) is enabled. Explicit `overrides` are applied last
 * and win over scrub rules.
 */
export function scrubHarnessEnv(
  baseEnv: NodeJS.ProcessEnv | Record<string, string | undefined>,
  overrides?: Record<string, string | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  const preservedCloudSecretVars = getPreservedCloudSecretVars(baseEnv, overrides);

  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined) continue;
    if (shouldStripEnvVar(key, preservedCloudSecretVars)) continue;
    out[key] = value;
  }

  if (overrides) {
    for (const [key, value] of Object.entries(overrides)) {
      const upper = key.toUpperCase();
      for (const existingKey of Object.keys(out)) {
        if (existingKey.toUpperCase() === upper && (value === undefined || existingKey !== key)) {
          delete out[existingKey];
        }
      }
      if (value !== undefined) {
        out[key] = value;
      }
    }
  }

  return out;
}

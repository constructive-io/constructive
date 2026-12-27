import { PERMISSION_MODES, type PermissionMode } from '@agentic-kit/permissions';

export { DEFAULT_PERMISSION_MODE, PERMISSION_MODES, type PermissionMode } from '@agentic-kit/permissions';

export function isPermissionMode(value: unknown): value is PermissionMode {
  return typeof value === 'string' && (PERMISSION_MODES as readonly string[]).includes(value);
}

const harnessNames = {
  pi: 'Constructive',
  antigravity: 'Antigravity',
  claude: 'Claude Agent',
  codex: 'Codex',
} as const;

export type BuiltinHarnessId = keyof typeof harnessNames;
export type HarnessId = BuiltinHarnessId | `acp:${string}`;

export function isHarnessId(value: unknown): value is HarnessId {
  return typeof value === 'string' &&
    (Object.hasOwn(harnessNames, value) || (value.startsWith('acp:') && value.length > 4));
}

export function isExternalHarness(harness: HarnessId | undefined): boolean {
  return harness !== undefined && harness !== 'pi';
}

export function harnessDisplayName(harness: HarnessId = 'pi'): string {
  if (!harness.startsWith('acp:')) return harnessNames[harness as BuiltinHarnessId] ?? harness;
  return harness.slice(4).split(/[-_]+/).filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1)).join(' ');
}

export function harnessProviderId(harness: HarnessId): string {
  return harness === 'pi' ? 'pi' : `harness:${harness}`;
}

export function harnessFromProvider(provider: string | undefined): HarnessId {
  const harness = provider?.startsWith('harness:') ? provider.slice('harness:'.length) : undefined;
  return isHarnessId(harness) ? harness : 'pi';
}

export const HARNESS_SESSION_ENTRY_TYPE = 'constructive.harness.session';

export type HarnessSessionEntryData = {
  harness: HarnessId;
  nativeSessionId: string;
  hostMachineId?: string;
  cwd?: string;
  provider?: string;
  model?: string;
  handoffFrom?: HarnessId;
  updatedAt: number;
};

export type ExternalSessionRef = {
  harness: HarnessId;
  sessionId: string;
  hostMachineId?: string;
  cwd?: string;
  updatedAt?: number;
};

export type ChatImageInput = { data: string; mimeType: string };
export type ThinkingLevel = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export type ModelInfo = {
  provider: string;
  id: string;
  name: string;
  harness?: HarnessId;
  harnessName?: string;
  supportsImages: boolean;
  contextWindow: number;
};

export type HarnessAuthState = 'ready' | 'unauthenticated' | 'not_installed' | 'unsupported_version' | 'error';

export type HarnessStatus = {
  id: HarnessId;
  name: string;
  installed: boolean;
  binaryPath?: string;
  version?: string;
  authState: HarnessAuthState;
  authSummary?: string;
  complianceNote?: string;
  models: ModelInfo[];
  error?: string;
};

export type ToolApproval = 'approved' | 'rejected' | 'stopped';

const DESKTOP_ONLY_TOOLS: ReadonlySet<string> = new Set(['plan_app', 'seed_app', 'render_variants']);

/** Whether a tool name (raw or MCP-prefixed) can only be approved on the host desktop. */
export function isDesktopOnlyTool(toolName: string): boolean {
  const bare = toolName.replace(/^(?:mcp__constructive__|mcp_constructive_|constructive[:/])/, '');
  return DESKTOP_ONLY_TOOLS.has(bare);
}

export const STEER_ENTRY_TYPE = 'constructive.steer';
export type SteerEntryData = { timestamp: number };
export const STOP_ENTRY_TYPE = 'constructive.stop';
export type StopEntryData = { at: number };

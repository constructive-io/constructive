// Standalone headless `constructive-host` CLI for Linux/EC2/Mac Mini servers.
//
// Runs the exact same `@constructive-db/host-daemon` Control API + `/v2/`
// reverse-tunnel transport that Constructive Desktop embeds on MacBooks — zero
// Electron required, zero open inbound ports.
//
// Usage:
//   constructive-host pair --api <url> --relay <url> --database <id> \
//     --machine <id> --code <code> [--root /path/to/projects]
//   constructive-host install | uninstall
//   constructive-host add-root /another/path
//   constructive-host start [--harness pi|scripted|antigravity|codex|acp:<command>]
//   constructive-host status
//   constructive-host terminal on|off|add|remove

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { TerminalPolicy } from '@constructive-db/machine-runner/terminal';

import type { HarnessId } from './contracts.js';
import type { PermissionMode } from './contracts.js';
import {
  DEFAULT_PERMISSION_MODE,
  isPermissionMode,
  PERMISSION_MODES,
} from './contracts.js';
import {
  createAcpDriver,
  createExternalDriverRegistry,
  evaluatePreToolUse,
  LoopbackMcpServer,
} from './drivers/index.js';
import {
  createDriverHostHarness,
  createScriptedHarness,
  createUnavailableHarness,
  type HostHarness,
} from './harness.js';
import { HostEngine } from './host-engine.js';
import { startHostHttpServer } from './http-server.js';
import { createFallbackLookup, diagnoseNetwork } from './network-diagnosis.js';
import { pairingFile, pairMachine, refuseUrl } from './pairing.js';
import { createPiHostHarness } from './pi-harness.js';
import { writePrivateJson } from './private-file.js';
import { createRunLogSync } from './run-log-sync.js';
import { becomeHost, readConnection, writeConnection } from './running-host.js';
import {
  alreadyRuns,
  hasSystemd,
  installService,
  pasteable,
  refuseService,
  serviceStatus,
  uninstallService,
} from './service.js';
import { TERM_CAPABILITY, TerminalModule } from './term.js';
import { changeTerminalPolicy, describeTerminalPolicy } from './term-policy.js';
import { createTerminalReceipts } from './terminal-receipts.js';
import { ConstructiveTunnelTransport } from './tunnel-transport.js';
import { overlaps, prepareRoots } from './workspace-roots.js';

export interface HeadlessHostConfig {
  /** The platform's `remote` API, which the host calls with its own secret. */
  apiUrl: string;
  /** What its functions for machines begin with, unless that is `machines`. */
  machines?: string;
  relayUrl: string;
  databaseId: string;
  machineId: string;
  /** The user who set this machine up. Nobody else may control it from outside. */
  ownerId: string;
  enrollmentToken: string;
  /** The only folders workspaces may lie in. New projects go into the first. */
  roots: string[];
  permissionMode?: PermissionMode;
  /** Set by `pair`: a mode that a client chose before no longer counts. `start` forgets it. */
  dropClientMode?: true;
  harness?: string;
  /** Present when the owner switched terminals on, here on this machine. */
  terminal?: TerminalPolicy;
}

export interface ResolveCliHarnessOptions {
  dir: string;
  hostMachineId: string;
  acpArgs?: readonly string[];
  mcpServer?: LoopbackMcpServer;
  extraDenyPaths?: readonly string[];
}

export interface ResolvedCliHarness {
  harness: HostHarness;
  isExternal: boolean;
  dispose(): Promise<void>;
}

const BUILTIN_EXTERNAL_HARNESSES = new Set(['antigravity', 'codex']);

export function isExternalCliHarnessKind(kind: string): boolean {
  return BUILTIN_EXTERNAL_HARNESSES.has(kind) || kind.startsWith('acp:');
}

function parseAcpCommandSpec(
  spec: string,
  extraArgs: readonly string[] = [],
): { id: HarnessId; command: string; args: string[] } {
  const raw = spec.slice('acp:'.length).trim();
  if (!raw) {
    throw new Error('ACP harness requires a command after "acp:", e.g. --harness acp:gemini');
  }
  const parts = raw.split(/\s+/).filter(Boolean);
  const command = parts[0];
  const args = [...parts.slice(1), ...extraArgs];
  const baseName = path.basename(command).replace(/[^a-zA-Z0-9._-]+/g, '-') || 'agent';
  return {
    id: `acp:${baseName}` as HarnessId,
    command,
    args,
  };
}

/**
 * Construct the requested `HostHarness` for `constructive-host start`:
 *   - `pi` (default): embedded `@earendil-works/pi-coding-agent`
 *   - `scripted`: deterministic in-process harness
 *   - `antigravity` | `codex`: external CLI driver via `createExternalDriverRegistry`
 *   - `acp:<command>`: generic ACP driver via `createAcpDriver` with shared PreToolUse guardrails
 */
export async function resolveCliHarness(
  harnessKind: string,
  opts: ResolveCliHarnessOptions,
): Promise<ResolvedCliHarness> {
  const normalized = harnessKind.trim();

  if (normalized === 'scripted') {
    return {
      harness: createScriptedHarness(),
      isExternal: false,
      async dispose() {},
    };
  }

  if (normalized === 'pi') {
    const token = loadHeadlessConfig(opts.dir)?.enrollmentToken;
    const harness = await createPiHostHarness({
      agentDir: path.join(opts.dir, 'agent'),
      sessionsDir: path.join(opts.dir, 'sessions'),
      denyPaths: opts.extraDenyPaths,
      ...(token ? { secrets: { MACHINE_SECRET: token } } : {}),
    });
    return {
      harness,
      isExternal: false,
      async dispose() {
        await harness.dispose?.();
      },
    };
  }

  if (BUILTIN_EXTERNAL_HARNESSES.has(normalized)) {
    const registry = createExternalDriverRegistry({
      hostMachineId: opts.hostMachineId,
      extraDenyPaths: opts.extraDenyPaths,
      antigravity: { processMode: 'per-session' },
    });
    const driver = registry.get(normalized as HarnessId);
    if (!driver) {
      await registry.dispose();
      throw new Error(`External driver "${normalized}" is not registered`);
    }
    const harness = createDriverHostHarness(driver, {
      hostMachineId: opts.hostMachineId,
      ...(opts.mcpServer ? { mcpServer: opts.mcpServer } : {}),
    });
    return {
      harness,
      isExternal: true,
      async dispose() {
        await registry.dispose();
      },
    };
  }

  if (normalized.startsWith('acp:')) {
    const { id, command, args } = parseAcpCommandSpec(normalized, opts.acpArgs);
    const driver = createAcpDriver({
      id,
      command,
      ...(args.length > 0 ? { args } : {}),
      processMode: 'per-session',
      hostMachineId: opts.hostMachineId,
      evaluateGuard: (payload) =>
        evaluatePreToolUse(
          { toolName: payload.toolName, toolInput: payload.input },
          { workspaceCwd: payload.cwd, extraDenyPaths: opts.extraDenyPaths },
        ),
    });
    const harness = createDriverHostHarness(driver, {
      hostMachineId: opts.hostMachineId,
      ...(opts.mcpServer ? { mcpServer: opts.mcpServer } : {}),
    });
    return {
      harness,
      isExternal: true,
      async dispose() {
        await driver.dispose?.();
      },
    };
  }

  throw new Error(
    `Unsupported --harness "${harnessKind}". Expected one of: pi, scripted, antigravity, codex, acp:<command>`,
  );
}

export function defaultHeadlessConfigDir(): string {
  return process.env.CONSTRUCTIVE_HOST_DIR ?? path.join(os.homedir(), '.constructive-host');
}

export function configFilePath(dir = defaultHeadlessConfigDir()): string {
  return path.join(dir, 'config.json');
}

export function saveHeadlessConfig(
  config: HeadlessHostConfig,
  dir = defaultHeadlessConfigDir(),
): void {
  writePrivateJson(configFilePath(dir), config);
}

export function loadHeadlessConfig(dir = defaultHeadlessConfigDir()): HeadlessHostConfig | null {
  const file = configFilePath(dir);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as HeadlessHostConfig;
}

const BOOLEAN_FLAGS = new Set(['yolo', 'scripted', 'foreground']);

/** What each command takes besides `--dir`. */
const COMMANDS: Record<string, { flags?: string[]; words?: true }> = {
  pair: {
    flags: [
      'api', 'machines', 'relay', 'database', 'machine', 'code',
      'root', 'harness', 'yolo', 'permission-mode', 'foreground',
    ],
  },
  install: {},
  uninstall: {},
  status: { flags: ['yolo', 'permission-mode'] },
  start: {
    flags: ['harness', 'scripted', 'acp-arg', 'yolo', 'permission-mode'],
  },
  'add-root': { words: true },
  terminal: { words: true },
};

interface ParsedCli {
  cmd: string;
  flags: Record<string, string[]>;
  flagOrder: Array<{ key: string; value: string }>;
  /** What stands after the command without a flag in front of it. */
  words: string[];
}

function parseFlags(argv: string[]): ParsedCli {
  const cmd = argv[0] ?? 'help';
  const flags: Record<string, string[]> = {};
  const flagOrder: Array<{ key: string; value: string }> = [];
  const words: string[] = [];
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      words.push(arg);
      continue;
    }
    const eqIdx = arg.indexOf('=');
    if (eqIdx !== -1) {
      const key = arg.slice(2, eqIdx);
      const val = arg.slice(eqIdx + 1);
      (flags[key] ??= []).push(val);
      flagOrder.push({ key, value: val });
      continue;
    }
    const key = arg.slice(2);
    if (BOOLEAN_FLAGS.has(key)) {
      (flags[key] ??= []).push('true');
      flagOrder.push({ key, value: 'true' });
      continue;
    }
    const val = argv[i + 1];
    if (val !== undefined && !val.startsWith('--')) {
      (flags[key] ??= []).push(val);
      flagOrder.push({ key, value: val });
      i++;
    } else {
      (flags[key] ??= []).push('');
      flagOrder.push({ key, value: '' });
    }
  }
  return { cmd, flags, flagOrder, words };
}

function refuseArgs({ cmd, flags, words }: ParsedCli): string | undefined {
  const command = COMMANDS[cmd];
  if (!command) return `Unknown command "${cmd}".`;
  for (const key of Object.keys(flags)) {
    if (key !== 'dir' && !command.flags?.includes(key)) return `${cmd} knows no --${key}.`;
    if (flags[key].includes('')) return `--${key} needs a value.`;
  }
  return words.length > 0 && !command.words ? `${cmd} takes no "${words[0]}".` : undefined;
}

function parseBooleanValue(raw: string): boolean | undefined {
  const normalized = raw.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true') return true;
  if (normalized === '0' || normalized === 'false') return false;
  return undefined;
}

function parseBooleanFlagList(
  flagName: string,
  values: string[] | undefined,
): { value: boolean; error?: string } {
  let result = false;
  for (const raw of values ?? []) {
    const parsed = parseBooleanValue(raw);
    if (parsed === undefined) {
      return {
        value: false,
        error: `Invalid --${flagName} "${raw}". Expected one of: true, false, 1, 0.`,
      };
    }
    result = parsed;
  }
  return { value: result };
}

function parseCliFlagPermissionMode(flagOrder: ReadonlyArray<{ key: string; value: string }>): {
  mode?: PermissionMode;
  disableYolo?: boolean;
  error?: string;
} {
  let permMode: PermissionMode | undefined;
  let yolo: boolean | undefined;
  for (const entry of flagOrder) {
    if (entry.key === 'permission-mode') {
      if (!isPermissionMode(entry.value)) {
        return {
          error: `Invalid --permission-mode "${entry.value}". Expected one of: ${PERMISSION_MODES.join(', ')}.`,
        };
      }
      permMode = entry.value;
    } else if (entry.key === 'yolo') {
      const parsed = parseBooleanValue(entry.value);
      if (parsed === undefined) {
        return {
          error: `Invalid --yolo "${entry.value}". Expected one of: true, false, 1, 0.`,
        };
      }
      yolo = parsed;
    }
  }
  if (yolo === true && permMode !== undefined && permMode !== 'full') {
    return {
      error: `Conflicting flags: --yolo cannot be combined with --permission-mode=${permMode}.`,
    };
  }
  if (yolo === false && permMode === 'full') {
    return {
      error: 'Conflicting flags: --yolo=false cannot be combined with --permission-mode=full.',
    };
  }
  if (permMode !== undefined) {
    return { mode: permMode, ...(yolo === false ? { disableYolo: true } : {}) };
  }
  if (yolo === true) {
    return { mode: 'full' };
  }
  if (yolo === false) {
    return { disableYolo: true };
  }
  return {};
}

function parseEnvPermissionMode(env: NodeJS.ProcessEnv): {
  mode?: PermissionMode;
  fromYolo?: boolean;
  error?: string;
} {
  const rawMode = env.CONSTRUCTIVE_HOST_PERMISSION_MODE?.trim();
  let permMode: PermissionMode | undefined;
  if (rawMode !== undefined && rawMode !== '') {
    if (!isPermissionMode(rawMode)) {
      return {
        error: `Invalid CONSTRUCTIVE_HOST_PERMISSION_MODE "${rawMode}". Expected one of: ${PERMISSION_MODES.join(', ')}.`,
      };
    }
    permMode = rawMode;
  }

  const rawYolo = env.CONSTRUCTIVE_HOST_YOLO?.trim();
  let yolo: boolean | undefined;
  if (rawYolo !== undefined && rawYolo !== '') {
    yolo = parseBooleanValue(rawYolo);
    if (yolo === undefined) {
      return {
        error: `Invalid CONSTRUCTIVE_HOST_YOLO "${rawYolo}". Expected one of: true, false, 1, 0.`,
      };
    }
  }

  if (yolo === true && permMode !== undefined && permMode !== 'full') {
    return {
      error: `Conflicting environment variables: CONSTRUCTIVE_HOST_YOLO cannot be combined with CONSTRUCTIVE_HOST_PERMISSION_MODE=${permMode}.`,
    };
  }
  if (yolo === true) {
    return { mode: 'full', fromYolo: permMode === undefined };
  }
  if (permMode !== undefined) {
    return { mode: permMode };
  }
  return {};
}

function readPersistedState(dir: string): {
  permissionMode?: PermissionMode;
  stopped?: { reason: string; at: number };
} {
  const stateFile = path.join(dir, 'state', 'host-state.json');
  if (!fs.existsSync(stateFile)) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as {
      defaultPermissionMode?: unknown;
      stopped?: { reason: string; at: number };
    };
    return {
      ...(isPermissionMode(raw.defaultPermissionMode)
        ? { permissionMode: raw.defaultPermissionMode }
        : {}),
      ...(raw.stopped ? { stopped: raw.stopped } : {}),
    };
  } catch {
    return {};
  }
}

export function resolveHeadlessPermissionMode(opts: {
  argv?: string[];
  flagOrder?: ReadonlyArray<{ key: string; value: string }>;
  env?: NodeJS.ProcessEnv;
  configMode?: unknown;
  persistedMode?: PermissionMode;
}): {
  effective: PermissionMode;
  override?: PermissionMode;
  initial?: PermissionMode;
  error?: string;
} {
  const flagOrder =
    opts.flagOrder ?? (opts.argv ? parseFlags(['start', ...opts.argv]).flagOrder : []);
  const cli = parseCliFlagPermissionMode(flagOrder);
  if (cli.error) return { effective: DEFAULT_PERMISSION_MODE, error: cli.error };

  const envRes = parseEnvPermissionMode(opts.env ?? process.env);
  if (envRes.error) return { effective: DEFAULT_PERMISSION_MODE, error: envRes.error };

  if (opts.configMode !== undefined && !isPermissionMode(opts.configMode)) {
    return {
      effective: DEFAULT_PERMISSION_MODE,
      error: `Invalid permissionMode "${String(opts.configMode)}" in config.json. Expected one of: ${PERMISSION_MODES.join(', ')}.`,
    };
  }
  const configMode = isPermissionMode(opts.configMode) ? opts.configMode : undefined;

  const envOverride = cli.disableYolo && envRes.fromYolo ? undefined : envRes.mode;
  const override = cli.mode ?? envOverride;
  const effective = override ?? opts.persistedMode ?? configMode ?? DEFAULT_PERMISSION_MODE;
  return {
    effective,
    ...(override ? { override } : {}),
    ...(configMode ? { initial: configMode } : {}),
  };
}

export function resolveStartHarnessKind(argv: string[]): {
  harnessKind: string;
  error?: string;
} {
  const { flags } = parseFlags(['start', ...argv]);
  const scriptedRes = parseBooleanFlagList('scripted', flags.scripted);
  if (scriptedRes.error) return { harnessKind: 'pi', error: scriptedRes.error };
  return { harnessKind: flags.harness?.[0] ?? (scriptedRes.value ? 'scripted' : 'pi') };
}

/** Says so and returns true when a root would open the host's own files, its secret among them. */
function refuseRoots(roots: string[], dir: string): boolean {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const ownDir = fs.realpathSync.native(dir);
  const bad = roots.find((root) => overlaps(root, ownDir));
  if (bad) console.error(`${bad} cannot hold workspaces: constructive-host keeps its secret in ${ownDir}.`);
  return bad !== undefined;
}

const howToRestart = (dir: string) =>
  `To use it, run constructive-host again: ${pasteable(dir, serviceStatus(dir).installed ? 'install' : 'start')}`;

const NOT_PAIRED = 'This machine is not paired. Add it in the app and run the command that is shown there.';

const PAIR_USAGE = `Usage: constructive-host pair --api <url> --relay <url> --database <id> --machine <id> --code <code>
         [--machines <name>] [--root <dir>]... [--harness <kind>] [--yolo | --permission-mode <ask|workspace|full>] [--foreground]`;

const USAGE = `Usage: constructive-host <command> [--dir <dir>]
  pair        connect this machine to your account; the app shows the whole command
  install     run on boot, or restart with a new version
  uninstall   stop running on boot
  status      one line of JSON
  start       run in this terminal
              [--harness pi|scripted|antigravity|codex|acp:<command>] [--acp-arg <arg>]
  add-root    allow workspaces in another folder
  terminal    on | off | add | remove`;

export interface RunCliOptions {
  version?: string;
  /** The file a service has to start. */
  program?: string;
}

export async function runCli(argv: string[], opts: RunCliOptions = {}): Promise<number> {
  const parsed = parseFlags(argv);
  const { cmd, flags, flagOrder, words } = parsed;
  if (['help', '--help', '-h'].includes(cmd) || flags.help) {
    console.log(USAGE);
    return 0;
  }
  const wrong = refuseArgs(parsed);
  if (wrong) {
    console.error(`${wrong}\n${cmd === 'pair' ? PAIR_USAGE : USAGE}`);
    return 1;
  }
  const dir = path.resolve(flags.dir?.[0] ?? defaultHeadlessConfigDir());

  if (cmd === 'pair') {
    const cliMode = parseCliFlagPermissionMode(flagOrder);
    const foreground = parseBooleanFlagList('foreground', flags.foreground);
    const [apiUrl, relayUrl, databaseId, machineId, code] = ['api', 'relay', 'database', 'machine', 'code'].map(
      (key) => flags[key]?.[0],
    );
    const machines = flags.machines?.[0];
    if (!apiUrl || !relayUrl || !databaseId || !machineId || !code) {
      console.error(PAIR_USAGE);
      return 1;
    }
    const inService = !foreground.value && hasSystemd();
    const problem =
      cliMode.error ??
      foreground.error ??
      refuseUrl('api', apiUrl, 'https') ??
      refuseUrl('relay', relayUrl, 'wss') ??
      // It becomes part of the calls.
      (machines === undefined || /^[a-z]\w*$/i.test(machines) ? undefined : `Invalid --machines "${machines}".`) ??
      (inService ? refuseService(dir, opts.program, opts.version) : undefined) ??
      (await alreadyRuns(dir, inService));
    if (problem) {
      console.error(problem);
      return 1;
    }
    const old = loadHeadlessConfig(dir);
    const roots = (!flags.root && old?.roots) || prepareRoots(flags.root);
    if (refuseRoots(roots, dir)) return 1;
    const again = old?.machineId === machineId;
    const { ownerId, secret } = await pairMachine({
      dir,
      apiUrl,
      machines,
      machineId,
      code,
      ...(again ? { secret: old.enrollmentToken } : {}),
    });
    saveHeadlessConfig(
      {
        // The new owner may be somebody else than the one who switched terminals on.
        ...(again ? { terminal: old.terminal } : {}),
        apiUrl,
        machines,
        relayUrl,
        databaseId,
        machineId,
        ownerId,
        enrollmentToken: secret,
        roots,
        permissionMode: cliMode.mode ?? old?.permissionMode,
        ...(cliMode.mode || !again || old.dropClientMode ? { dropClientMode: true } : {}),
        harness: flags.harness?.[0] ?? old?.harness,
      },
      dir,
    );
    // The same command, run twice at once, may have removed it.
    fs.rmSync(pairingFile(dir), { force: true });
    console.log(`Paired as machine ${machineId}.`);
    if (old && !again) {
      console.log(`It was machine ${old.machineId} before. Revoke that one in the app if you no longer use it.`);
    }
    if (inService) return installService(opts.program, dir);
    if (!foreground.value) console.log('No systemd here: this machine is online only while this program runs.');
    // The list of processes would show this command, with the code in it, as long as the host runs.
    process.title = 'constructive-host';
    return runCli(['start', '--dir', dir], opts);
  }

  if (cmd === 'install') {
    const paired = loadHeadlessConfig(dir)?.roots;
    const problem = !paired
      ? NOT_PAIRED
      : !hasSystemd()
        ? `Starting on boot needs systemd, which is not here. Run this instead: ${pasteable(dir, 'start')}`
        : (refuseService(dir, opts.program, opts.version) ?? (await alreadyRuns(dir, true)));
    if (problem) {
      console.error(problem);
      return 1;
    }
    return installService(opts.program, dir);
  }

  if (cmd === 'uninstall') return uninstallService(dir);

  if (cmd === 'add-root') {
    const cfg = loadHeadlessConfig(dir);
    if (!cfg?.roots) {
      console.error(NOT_PAIRED);
      return 1;
    }
    if (words.length !== 1 || !fs.statSync(words[0], { throwIfNoEntry: false })?.isDirectory()) {
      console.error('Usage: constructive-host add-root <existing folder>');
      return 1;
    }
    const roots = prepareRoots(words);
    if (refuseRoots(roots, dir)) return 1;
    saveHeadlessConfig({ ...cfg, roots: [...new Set([...cfg.roots, ...roots])] }, dir);
    console.log(`Workspaces may now lie in ${roots[0]}. ${howToRestart(dir)}`);
    return 0;
  }

  if (cmd === 'status') {
    const cfg = loadHeadlessConfig(dir);
    if (!cfg) {
      console.log(JSON.stringify({ enrolled: false, dir }));
      return 0;
    }
    const { permissionMode: persistedMode, stopped } = readPersistedState(dir);
    const modeRes = resolveHeadlessPermissionMode({
      flagOrder,
      env: process.env,
      configMode: cfg.permissionMode,
      persistedMode: cfg.dropClientMode ? undefined : persistedMode,
    });
    if (modeRes.error) {
      console.error(modeRes.error);
      return 1;
    }
    // Never print enrollmentToken!
    console.log(
      JSON.stringify({
        enrolled: true,
        version: opts.version,
        dir,
        apiUrl: cfg.apiUrl,
        relayUrl: cfg.relayUrl,
        databaseId: cfg.databaseId,
        machineId: cfg.machineId,
        ownerId: cfg.ownerId,
        roots: cfg.roots,
        permissionMode: modeRes.effective,
        ...(cfg.harness ? { harness: cfg.harness } : {}),
        ...(stopped ? { stopped } : {}),
        terminal: describeTerminalPolicy(cfg.terminal),
        connection: await readConnection(dir),
        service: serviceStatus(dir),
      }),
    );
    return 0;
  }

  if (cmd === 'terminal') {
    const cfg = loadHeadlessConfig(dir);
    if (!cfg) {
      console.error(NOT_PAIRED);
      return 1;
    }
    try {
      cfg.terminal = changeTerminalPolicy(cfg.terminal, words);
    } catch (err) {
      console.error((err as Error).message);
      return 1;
    }
    saveHeadlessConfig(cfg, dir);
    console.log(JSON.stringify({ terminal: describeTerminalPolicy(cfg.terminal) }));
    console.log(howToRestart(dir));
    return 0;
  }

  if (cmd === 'start') {
    const cfg = loadHeadlessConfig(dir);
    if (!cfg?.roots) {
      console.error(NOT_PAIRED);
      return 1;
    }
    const modeRes = resolveHeadlessPermissionMode({
      flagOrder,
      env: process.env,
      configMode: cfg.permissionMode,
      persistedMode: readPersistedState(dir).permissionMode,
    });
    if (modeRes.error) {
      console.error(modeRes.error);
      return 1;
    }
    const scriptedRes = parseBooleanFlagList('scripted', flags.scripted);
    if (scriptedRes.error) {
      console.error(scriptedRes.error);
      return 1;
    }
    const harnessKind =
      flags.harness?.[0] ?? (scriptedRes.value ? 'scripted' : (cfg.harness ?? 'pi'));

    const stopBeingHost = await becomeHost(dir);
    if (!stopBeingHost) {
      console.error((await alreadyRuns(dir)) ?? 'constructive-host already runs here.');
      return 1;
    }

    let mcpServer: LoopbackMcpServer | undefined;
    if (isExternalCliHarnessKind(harnessKind)) {
      mcpServer = new LoopbackMcpServer({ serverName: 'constructive' });
      await mcpServer.start();
      console.log(`[constructive-host] headless loopback MCP ready on ${mcpServer.getBaseUrl()}`);
    }

    let resolved: ResolvedCliHarness;
    try {
      // HostEngine owns `mcpServer` per-chat registration; omit `mcpServer` on
      // `resolveCliHarness` so we don't allocate a duplicate HeadlessMcpRegistry.
      // Hard-deny `dir` so external CLIs cannot read config.json (`enrollmentToken`).
      resolved = await resolveCliHarness(harnessKind, {
        dir,
        hostMachineId: cfg.machineId,
        extraDenyPaths: [dir],
        acpArgs: flags['acp-arg'],
      });
    } catch (err) {
      const reason = `The agent "${harnessKind}" cannot run on this machine: ${err instanceof Error ? err.message : String(err)}`;
      console.error(`[constructive-host] ${reason}`);
      resolved = {
        harness: createUnavailableHarness(harnessKind, reason),
        isExternal: false,
        async dispose() {},
      };
    }

    const stateDir = path.join(dir, 'state');
    const platform = {
      apiUrl: cfg.apiUrl,
      machines: cfg.machines,
      machineId: cfg.machineId,
      secret: cfg.enrollmentToken,
      stateDir,
      log: (message: string) => console.warn(`[constructive-host] ${message}`),
    };
    const receipts = createTerminalReceipts(platform);
    const terminals =
      cfg.terminal &&
      (await TerminalModule.create(cfg.terminal, { onStarted: receipts.add }).catch((err: Error): undefined => {
        console.warn(`[constructive-host] terminals cannot run on this machine: ${err.message}`);
      }));

    const runLog = createRunLogSync({
      ...platform,
      interrupt: (chatId) => engine.interrupt(chatId).catch(() => {}),
    });

    let transport: ConstructiveTunnelTransport | null = null;
    const engine = new HostEngine({
      hostId: cfg.machineId,
      kind: 'headless',
      ...(opts.version ? { version: opts.version } : {}),
      stateDir,
      harness: resolved.harness,
      workspaceRoots: cfg.roots,
      initialWorkspaces: [{ cwd: cfg.roots[0] }],
      ...(modeRes.override ? { defaultPermissionMode: modeRes.override } : {}),
      ...(modeRes.initial ? { initialDefaultPermissionMode: modeRes.initial } : {}),
      dropSavedPermissionMode: cfg.dropClientMode,
      onFactsChanged: (facts) => {
        transport?.updateFacts(facts);
      },
      extraCapabilities: () => (terminals ? [TERM_CAPABILITY] : []),
      ...(mcpServer ? { mcpServer } : {}),
      mirror: runLog,
      onTurnDegraded: (detail) => {
        if (detail) console.warn(`[constructive-host] a turn failed and waits to try again: ${detail}`);
        else console.log('[constructive-host] no turn is waiting to try again');
      },
    });
    if (cfg.dropClientMode) {
      saveHeadlessConfig({ ...loadHeadlessConfig(dir)!, dropClientMode: undefined }, dir);
    }
    const httpServer = await startHostHttpServer({
      controller: engine,
      authorizeRemoteClient: (clientId) =>
        clientId !== undefined && clientId === cfg.ownerId && clientId === transport?.ownerId,
      ...(terminals ? { extraRouteHandler: terminals.handler } : {}),
    });
    const tunnel = new ConstructiveTunnelTransport({
      relayUrl: cfg.relayUrl,
      databaseId: cfg.databaseId,
      machineId: cfg.machineId,
      enrollmentToken: cfg.enrollmentToken,
      daemonBaseUrl: httpServer.baseUrl,
      daemonToken: httpServer.token,
      getFacts: () => engine.getFacts(),
      logger: console,
      lookup: createFallbackLookup(path.join(dir, 'state', 'dns-cache.json')),
      diagnose: async (relayUrl) => (await diagnoseNetwork(relayUrl)).detail,
    });
    transport = tunnel;
    tunnel.onStatus((status, reason) => {
      const mine = tunnel.ownerId && tunnel.ownerId === cfg.ownerId;
      const detail =
        status === 'online' && !mine
          ? `the relay ${tunnel.ownerId ? 'names another owner for this machine' : 'does not say who owns this machine'}; calls from outside are refused`
          : reason;
      writeConnection(dir, status, detail);
      console.log(`[constructive-host] status=${status}${detail ? ` (${detail})` : ''}`);
      if (status === 'replaced') {
        console.warn(
          '[constructive-host] another host connected with the credential of this machine; if that was not you, revoke the machine',
        );
      }
      if (status === 'revoked' || status === 'replaced') {
        engine.stopWork(status).catch((err) => {
          console.error('[constructive-host] stopping work failed:', err);
        });
      }
      if (status === 'online') {
        engine.resumeWork();
        runLog.resume();
        void receipts.flush();
      }
    });
    if (terminals) {
      tunnel.onStatus((status) => {
        if (status === 'revoked' || status === 'replaced') void terminals.stopWork();
        if (status === 'online') terminals.resumeWork();
      });
    }
    tunnel.start();

    await new Promise<void>((resolve) => {
      let stopping = false;
      const stop = () => {
        if (stopping) return;
        stopping = true;
        void tunnel
          .stop()
          .then(() => terminals?.stopWork())
          .then(() => httpServer.close())
          .then(() => engine.dispose())
          .then(() => receipts.close())
          .then(() => runLog.close())
          .then(() => resolved.dispose().catch(() => {}))
          .then(() => mcpServer?.close().catch(() => {}))
          .finally(() => {
            stopBeingHost();
            resolve();
          });
      };
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
    });
    return 0;
  }

  throw new Error(`Nothing runs "${cmd}".`);
}

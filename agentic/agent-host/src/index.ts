// @constructive-db/agent-host — the coding agent as an ordinary child process
// on a user's machine. The bin is `constructive-agent-host`; this module is the
// same host as a library, for tests and for whoever embeds it elsewhere.

export type { HostArgs } from './cli';
export { parseArgs, USAGE, UsageError } from './cli';
export type { ApprovalsConfig, GateConfig, GateRule, HostConfig, LoadHostConfigOptions } from './config';
export {
  DEFAULT_APPROVAL_TIMEOUT_MS,
  DEFAULT_HOST_CONFIG,
  defaultHostConfigPath,
  HOST_CONFIG_FILE,
  loadHostConfig,
  parseHostConfig
} from './config';
export type { PlatformCredential } from './credentials';
export { PLATFORM_TARGET, platformCredential } from './credentials';
export { resolveHostCwd } from './cwd';
export type { HostGate, HostGateOptions } from './gate';
export { hostGate } from './gate';
export type {
  AnyHostHarness,
  HostGateLane,
  HostHarness,
  HostLanes,
  HostSession
} from './harness';
export { defineHostHarness } from './harness';
export type { LoadPi, PiHostHarnessOptions, PiSessionLike } from './harnesses/pi';
export {
  attachPiSession,
  createPiHostHarness,
  loadPi,
  PI_PACKAGE,
  piHostHarness
} from './harnesses/pi';
export type { HostIo, RunAgentHostOptions } from './host';
export { runAgentHost, stopOnSignals, writeEvent } from './host';
export type { HostHarnessRegistry, SelectedHarness } from './registry';
export { HOST_HARNESSES, selectHarness } from './registry';
export type { HostRunLog, HostRunState, RunLogTables } from './run-log';
export { graphqlRunState, platformRunLog } from './run-log';

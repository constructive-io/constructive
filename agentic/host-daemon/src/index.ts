export {
  type ApprovalRefusalCode,
  type GateHoldAnswer,
  type HostApprovalDecideOptions,
  type HostApprovalDecideResult,
  HostApprovalGate,
  type HostApprovalGateOptions,
  type HostApprovalRequestOptions,
} from './approval-gate.js';
export {
  configFilePath,
  defaultHeadlessConfigDir,
  type HeadlessHostConfig,
  isExternalCliHarnessKind,
  loadHeadlessConfig,
  resolveCliHarness,
  type ResolveCliHarnessOptions,
  type ResolvedCliHarness,
  runCli,
  saveHeadlessConfig,
} from './cli.js';
export * from './contracts.js';
export * from './drivers/index.js';
export { type EventLogOptions, HostEventLog } from './event-log.js';
export {
  createDriverHostHarness,
  createScriptedHarness,
  type DriverHostHarnessOptions,
  type HarnessCreateSessionOptions,
  type HarnessSession,
  type HarnessTurnCallbacks,
  type HarnessTurnInput,
  type HostHarness,
  type ScriptedTurnHandler,
} from './harness.js';
export {
  createHeadlessMcpTools,
  type CreateHeadlessMcpToolsOptions,
  HeadlessMcpRegistry,
  type HeadlessMcpRegistryOptions,
  type HeadlessPlanEvent,
  type HeadlessPlanEventHandler,
  type HeadlessPlanStep,
  type HeadlessPlanStepStatus,
  type HeadlessPreflightResult,
  type PreflightBinary,
  type PreflightBinaryChecker,
  type PreflightBinaryStatus,
  runHeadlessPreflight,
} from './headless-mcp.js';
export {
  type BackgroundSyncMirror,
  buildHostTranscriptHandoff,
  HostEngine,
  type HostEngineOptions,
} from './host-engine.js';
export {
  type HostExtraRouteContext,
  type HostExtraRouteHandler,
  type HostHttpServer,
  type HostHttpServerOptions,
  MAX_SSE_BUFFER,
  startHostHttpServer,
} from './http-server.js';
export {
  createFallbackLookup,
  diagnoseNetwork,
  type Diagnosis,
  type NetworkLayer,
} from './network-diagnosis.js';
export { assertPermissionMode } from './permission-mode.js';
export { createPiHostHarness, type PiHarnessOptions } from './pi-harness.js';
export {
  createRunLogSyncMirror,
  type ResolvedRunLogTarget,
  type RunLogGqlMirrorClient,
  type RunLogMirrorStoreResolver,
  type RunLogSyncMirror,
  type RunLogSyncMirrorOptions,
  type SyncAppendOptions,
  type SyncRunEventRecord,
  type SyncRunLogAppendStore,
  type SyncTranscriptEntry,
} from './sync-mirror.js';
export { type ConstructiveTunnelConfig, ConstructiveTunnelTransport } from './tunnel-transport.js';
export type {
  FsDirEntry,
  FsReadResult,
  GitStatusEntry,
  GitStatusResult,
  HostApprovalDecision,
  HostApprovalRequest,
  HostApprovalResolveResult,
  HostChatSnapshot,
  HostChatSummary,
  HostController,
  HostCreateChatInput,
  HostEvent,
  HostEventLogLike,
  HostEventPayload,
  HostFacts,
  HostKind,
  HostMessage,
  HostModelInfo,
  HostOverview,
  HostToolCall,
  HostTransport,
  HostTransportStatus,
  HostWorkspace,
  PromptInput,
} from './types.js';
export {
  resolveJailedPath,
  workspaceGitCommit,
  workspaceGitDiff,
  workspaceGitLog,
  workspaceGitStage,
  workspaceGitStatus,
  workspaceGitUnstage,
  workspaceListDir,
  WorkspacePathError,
  workspaceReadFile,
  workspaceSearchFiles,
  workspaceWriteFile,
} from './workspace-ops.js';
export {
  decodeTunnelFrame,
  encodeTunnelFrame,
  HEADER_MACHINE_DATABASE,
  HEADER_MACHINE_ID,
  TUNNEL_CLOSE_BACKPRESSURE,
  TUNNEL_CLOSE_FORBIDDEN,
  TUNNEL_CLOSE_OFFLINE,
  TUNNEL_CLOSE_REPLACED,
  TUNNEL_CLOSE_UNAUTHORIZED,
  TUNNEL_HOST_CONNECT_PATH,
  TUNNEL_SUBPROTOCOL,
  type TunnelFrame,
  tunnelRpcPath,
  tunnelStatusPath,
  tunnelStreamPath,
  tunnelSubprotocols,
} from '@constructive-db/machine-protocol';

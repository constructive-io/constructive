export type {
  BridgeConnectionState,
  BuiltinHarnessId,
  ExternalSessionRef,
  FsDirEntry,
  FsReadResult,
  GitStatusEntry,
  GitStatusResult,
  HarnessId,
  HostApprovalDecision,
  HostApprovalDecisionResult,
  HostApprovalRefusalCode,
  HostApprovalRequest,
  HostBridge,
  HostBridgeCapabilities,
  HostChatSnapshot,
  HostChatSummary,
  HostCreateChatInput,
  HostEvent,
  HostEventPayload,
  HostFacts,
  HostKind,
  HostMachineStatus,
  HostMessage,
  HostModelInfo,
  HostOverview,
  HostPromptInput,
  HostToolCall,
  HostWorkspace,
  HostWorkspaceFact,
  PermissionMode
} from './host-types';
export {
  createMachineClient,
  type MachineClient,
  type MachineClientAuthorization,
  type MachineClientOptions,
  type MachineClientSubscriptionHandlers,
  type MachineClientTransport
} from './machine-client';
export {
  type OfflineHistoryReader,
  RemoteBridgeError,
  RemoteHostBridge,
  type RemoteHostBridgeOptions,
  type StreamSocketLike,
  UnsupportedCapabilityError,
  type WebSocketFactory
} from './remote-host-bridge';
export { type SseCallbacks, type SseEvent, SseStreamParser } from './sse-parser';
export { TunnelStreamClient, type TunnelStreamClientOptions } from './stream-client';
export type {
  OpenTerminalOptions,
  Terminal,
  TerminalHandlers,
  TerminalList,
  TerminalSession,
  TerminalSize
} from './terminal';

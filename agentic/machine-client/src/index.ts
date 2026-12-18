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
  HostApprovalRequest,
  HostBridge,
  HostBridgeCapabilities,
  HostChatSnapshot,
  HostChatSummary,
  HostEvent,
  HostEventPayload,
  HostFacts,
  HostKind,
  HostMachineStatus,
  HostMessage,
  HostModelInfo,
  HostOverview,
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
export { type SseCallbacks, SseStreamParser } from './sse-parser';
export { TunnelStreamClient, type TunnelStreamClientOptions } from './stream-client';

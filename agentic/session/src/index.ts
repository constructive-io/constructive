export {
  type AccountSession,
  checkBackendName,
  checkContextName,
  checkStoredBackendName,
  ContextNameError,
  currentContextName,
  isLegacyBackendContext,
  openStore,
  saveSession,
  STASH_DIR_ENV,
  STASH_NAME,
  stashBaseDir,
  stashDirectories
} from './account-store';
export {
  type AgentDetails,
  AgentError,
  type AgentErrorKind,
  type AgentInfo,
  type AgentRemoval,
  type AgentRenewal,
  agentSession,
  createAgent,
  grantSchemaChanges,
  listAgents,
  removeAgent,
  renewAgentKey,
  revokeSchemaChanges,
  SCHEMA_READ_ONLY_MASK
} from './agent';
export { checkAgentName } from './agent-store';
export { keyEndsSoon, type KeyRevocation, SIGN_IN_AGAIN_WITHIN_MS } from './api-key';
export { appAuthEndpoint, type AppSession, appSignIn, appSignOut, loadAppSession } from './app-session';
export {
  clearSignInChallenge,
  type CodeMethod,
  type CredentialCheck,
  loadSignInChallenge,
  saveSignInChallenge,
  SecondFactorRequired,
  signIn,
  type SignInChallenge,
  type SignInProof,
  type SignInResult,
  type SignInTarget,
  signInTarget,
  signOut,
  type SignOutResult,
  verifySession
} from './auth';
export { SignInError, type SignInErrorKind } from './auth-error';
export {
  addBackend,
  type BackendConfig,
  type BackendContext,
  type BackendEndpoints,
  backendFromEndpoints,
  ContextInUseError,
  contextNameFor,
  type Endpoint,
  EndpointError,
  type EndpointProblem,
  listBackends,
  type Plane,
  PLANES,
  readBackend,
  removeBackend,
  selectBackend
} from './backend-store';
export { type ConstructiveEnv, getConstructiveEnv } from './env';
export {
  type AgentIdentity,
  type AgentUnusableReason,
  hostAccount,
  OVERRIDE_ENV_VARS,
  type PersonSession,
  type ResolvedAgentSession,
  resolveSession,
  type Session,
  type SessionAccount,
  type SessionKey,
  sessionProblem,
  type SessionSource
} from './session';
export { sessionToolsHost } from './tools-host';
export type { ConfigStore } from 'appstash';

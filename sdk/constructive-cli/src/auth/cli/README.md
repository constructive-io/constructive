# csdk CLI

<p align="center" width="100%">
  <img height="120" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

## Setup

```bash
# Create a context pointing at your GraphQL endpoint
csdk context create production --endpoint <graphql-endpoint>

# Set the active context
csdk context use production

# Authenticate
csdk auth set-token <your-token>
```

## Commands

| Command | Description |
|---------|-------------|
| `context` | Manage API contexts (endpoints) |
| `auth` | Manage authentication tokens |
| `config` | Manage config key-value store (per-context) |
| `audit-log-auth` | auditLogAuth CRUD operations |
| `crypto-address` | cryptoAddress CRUD operations |
| `email` | email CRUD operations |
| `get-user-auth-diagnostics-record` | getUserAuthDiagnosticsRecord CRUD operations |
| `identity-provider` | identityProvider CRUD operations |
| `list-trusted-devices-record` | listTrustedDevicesRecord CRUD operations |
| `org-api-key-list` | orgApiKeyList CRUD operations |
| `phone-number` | phoneNumber CRUD operations |
| `principal` | principal CRUD operations |
| `principal-entity` | principalEntity CRUD operations |
| `principal-scope-override` | principalScopeOverride CRUD operations |
| `role-type` | roleType CRUD operations |
| `step-up-options-record` | stepUpOptionsRecord CRUD operations |
| `user-connected-account` | userConnectedAccount CRUD operations |
| `user` | user CRUD operations |
| `user-setting` | userSetting CRUD operations |
| `user-settings-security` | userSettingsSecurity CRUD operations |
| `webauthn-credential` | webauthnCredential CRUD operations |
| `auth-context` | authContext |
| `current-ip-address` | currentIpAddress |
| `current-user` | currentUser |
| `current-user-agent` | currentUserAgent |
| `current-user-id` | currentUserId |
| `embed-text` | Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector. |
| `get-mfa-status` | getMfaStatus |
| `list-mfa-recovery-requests` | listMfaRecoveryRequests |
| `my-sign-in-methods` | mySignInMethods |
| `rag-query` | RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured. |
| `require-step-up` | requireStepUp |
| `sign-in-options` | signInOptions |
| `verify-email-password-required` | verifyEmailPasswordRequired |
| `approve-device` | approveDevice |
| `begin-mfa-reset-session` | beginMfaResetSession |
| `cancel-mfa-reset` | cancelMfaReset |
| `cancel-sign-up-handoff` | cancelSignUpHandoff |
| `check-password` | checkPassword |
| `complete-mfa-challenge` | completeMfaChallenge |
| `complete-mfa-reset-totp` | completeMfaResetTotp |
| `confirm-delete-account` | confirmDeleteAccount |
| `confirm-totp-setup` | confirmTotpSetup |
| `confirm-totp-setup-with-backup-codes` | confirmTotpSetupWithBackupCodes |
| `create-api-key` | Mint an API key for the current user; the plaintext key is returned once. access_level: full_access (default) or read_only. mfa_level: none (default) or verified; verified needs a fresh MFA proof on the calling session. A key minted while authenticated by another API key never outlives that key. |
| `create-child-principal` | createChildPrincipal |
| `create-org-api-key` | createOrgApiKey |
| `create-org-principal` | createOrgPrincipal |
| `create-principal` | createPrincipal |
| `create-principal-from-preset` | createPrincipalFromPreset |
| `delete-org-principal` | deleteOrgPrincipal |
| `delete-principal` | deletePrincipal |
| `delete-unverified-email` | deleteUnverifiedEmail |
| `disable-email-mfa` | disableEmailMfa |
| `disable-sms-mfa` | disableSmsMfa |
| `disable-totp` | disableTotp |
| `disconnect-account` | disconnectAccount |
| `enable-email-mfa` | enableEmailMfa |
| `enable-email-mfa-with-backup-codes` | enableEmailMfaWithBackupCodes |
| `enable-sms-mfa` | enableSmsMfa |
| `enable-sms-mfa-with-backup-codes` | enableSmsMfaWithBackupCodes |
| `enable-totp` | enableTotp |
| `ensure-auth-csrf` | ensureAuthCsrf |
| `exchange-native-handoff` | exchangeNativeHandoff |
| `extend-token-expires` | extendTokenExpires |
| `forget-trusted-device` | forgetTrustedDevice |
| `forgot-password` | forgotPassword |
| `generate-backup-codes` | generateBackupCodes |
| `link-identity` | linkIdentity |
| `mint-access-token` | mintAccessToken |
| `mint-tenant-owner-handoff` | Sign the owner of `databaseId` into that database's tenant without a
password, using the platform sign-in this session already proved. |
| `provision-bucket` | Reconcile an S3 bucket for a logical bucket in the database.
Records the request on the bucket row via RLS; the bucket's job
trigger then enqueues the same storage:provision_bucket job used on
INSERT, and repeated requests collapse into one pending job. This is
idempotent for an already-reconciled bucket; failures become GraphQL
errors. |
| `refresh-access-token` | refreshAccessToken |
| `request-cross-origin-token` | requestCrossOriginToken |
| `request-device-approval` | requestDeviceApproval |
| `request-magic-link` | requestMagicLink |
| `request-mfa-reset` | requestMfaReset |
| `request-self-service-mfa-reset` | requestSelfServiceMfaReset |
| `reset-password` | resetPassword |
| `review-mfa-recovery-request` | reviewMfaRecoveryRequest |
| `revoke-api-key` | revokeApiKey |
| `revoke-org-api-key` | revokeOrgApiKey |
| `revoke-session` | revokeSession |
| `send-account-deletion-email` | sendAccountDeletionEmail |
| `send-mfa-challenge-code` | sendMfaChallengeCode |
| `send-phone-verification-code` | sendPhoneVerificationCode |
| `send-sms-otp` | sendSmsOtp |
| `send-step-up-code` | sendStepUpCode |
| `send-verification-email` | sendVerificationEmail |
| `set-password` | setPassword |
| `set-primary-auth-method` | setPrimaryAuthMethod |
| `set-principal-entities` | setPrincipalEntities |
| `set-principal-scope` | setPrincipalScope |
| `set-sign-in-method-lock` | setSignInMethodLock |
| `sign-in` | signIn |
| `sign-in-cross-origin` | signInCrossOrigin |
| `sign-in-magic-link` | signInMagicLink |
| `sign-in-sms-otp` | signInSmsOtp |
| `sign-out` | signOut |
| `sign-up` | signUp |
| `sign-up-magic-link` | signUpMagicLink |
| `sign-up-sms` | signUpSms |
| `start-mfa-reset-totp` | startMfaResetTotp |
| `submit-mfa-recovery-request` | submitMfaRecoveryRequest |
| `trust-device` | trustDevice |
| `update-principal` | updatePrincipal |
| `verify-email` | verifyEmail |
| `verify-email-handoff` | verifyEmailHandoff |
| `verify-password` | verifyPassword |
| `verify-phone` | verifyPhone |
| `verify-step-up-code` | verifyStepUpCode |
| `verify-step-up-proof` | Verify a step-up proof the server checks itself and record it on the
caller's session. The action that asked for the proof can then be retried. |
| `verify-totp` | verifyTotp |

## Infrastructure Commands

### `context`

Manage named API contexts (kubectl-style).

| Subcommand | Description |
|------------|-------------|
| `create <name> --endpoint <url>` | Create a new context |
| `list` | List all contexts |
| `use <name>` | Set the active context |
| `current` | Show current context |
| `delete <name>` | Delete a context |

Configuration is stored at `~/.csdk/config/`.

### `auth`

Manage authentication tokens per context.

| Subcommand | Description |
|------------|-------------|
| `set-token <token>` | Store bearer token for current context |
| `status` | Show auth status across all contexts |
| `logout` | Remove credentials for current context |

### `config`

Manage per-context key-value configuration variables.

| Subcommand | Description |
|------------|-------------|
| `get <key>` | Get a config value |
| `set <key> <value>` | Set a config value |
| `list` | List all config values |
| `delete <key>` | Delete a config value |

Variables are scoped to the active context and stored at `~/.csdk/config/`.

## Table Commands

### `audit-log-auth`

CRUD operations for AuditLogAuth records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all auditLogAuth records |
| `find-first` | Find first matching auditLogAuth record |
| `get` | Get a auditLogAuth by id |
| `create` | Create a new auditLogAuth |
| `update` | Update an existing auditLogAuth |
| `delete` | Delete a auditLogAuth |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `createdAt` | Datetime |
| `details` | JSON |
| `event` | String |
| `id` | UUID |
| `ipAddress` | InternetAddress |
| `origin` | Origin |
| `success` | Boolean |
| `userAgent` | String |

**Required create fields:** `event`, `success`
**Optional create fields (backend defaults):** `actorId`, `details`, `ipAddress`, `origin`, `userAgent`

### `crypto-address`

CRUD operations for CryptoAddress records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all cryptoAddress records |
| `find-first` | Find first matching cryptoAddress record |
| `get` | Get a cryptoAddress by id |
| `create` | Create a new cryptoAddress |
| `update` | Update an existing cryptoAddress |
| `delete` | Delete a cryptoAddress |

**Fields:**

| Field | Type |
|-------|------|
| `address` | String |
| `createdAt` | Datetime |
| `id` | UUID |
| `isPrimary` | Boolean |
| `isVerified` | Boolean |
| `name` | String |
| `ownerId` | UUID |
| `updatedAt` | Datetime |

**Required create fields:** `address`
**Optional create fields (backend defaults):** `isPrimary`, `isVerified`, `name`, `ownerId`

### `email`

CRUD operations for Email records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all email records |
| `find-first` | Find first matching email record |
| `get` | Get a email by id |
| `create` | Create a new email |
| `update` | Update an existing email |
| `delete` | Delete a email |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `email` | Email |
| `id` | UUID |
| `isPrimary` | Boolean |
| `isVerified` | Boolean |
| `name` | String |
| `ownerId` | UUID |
| `updatedAt` | Datetime |

**Required create fields:** `email`
**Optional create fields (backend defaults):** `isPrimary`, `isVerified`, `name`, `ownerId`

### `get-user-auth-diagnostics-record`

CRUD operations for GetUserAuthDiagnosticsRecord records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all getUserAuthDiagnosticsRecord records |
| `find-first` | Find first matching getUserAuthDiagnosticsRecord record |
| `get` | Get a getUserAuthDiagnosticsRecord by id |
| `update` | Update an existing getUserAuthDiagnosticsRecord |
| `delete` | Delete a getUserAuthDiagnosticsRecord |

**Fields:**

| Field | Type |
|-------|------|
| `backupCodesCount` | Int |
| `connectedProviders` | String |
| `emailMfaEnabled` | Boolean |
| `mfaEnrolledAt` | Datetime |
| `mfaLastUsedAt` | Datetime |
| `mfaResetAvailableAt` | Datetime |
| `mfaResetExpiresAt` | Datetime |
| `mfaResetPending` | Boolean |
| `mfaResetRequestId` | UUID |
| `mfaResetRequestedAt` | Datetime |
| `mfaResetRequestedBy` | UUID |
| `passkeyCount` | Int |
| `signInLockedUntil` | Datetime |
| `smsMfaEnabled` | Boolean |
| `totpEnabled` | Boolean |
| `userId` | UUID |
| `verifiedEmailCount` | Int |
| `verifiedPhoneCount` | Int |

**Required create fields:** `backupCodesCount`, `connectedProviders`, `emailMfaEnabled`, `mfaEnrolledAt`, `mfaLastUsedAt`, `mfaResetAvailableAt`, `mfaResetExpiresAt`, `mfaResetPending`, `mfaResetRequestId`, `mfaResetRequestedAt`, `mfaResetRequestedBy`, `passkeyCount`, `signInLockedUntil`, `smsMfaEnabled`, `totpEnabled`, `userId`, `verifiedEmailCount`, `verifiedPhoneCount`

### `identity-provider`

CRUD operations for IdentityProvider records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all identityProvider records |
| `find-first` | Find first matching identityProvider record |
| `get` | Get a identityProvider by id |
| `update` | Update an existing identityProvider |
| `delete` | Delete a identityProvider |

**Fields:**

| Field | Type |
|-------|------|
| `displayName` | String |
| `enabled` | Boolean |
| `kind` | String |
| `slug` | String |

**Required create fields:** `displayName`, `enabled`, `kind`, `slug`

### `list-trusted-devices-record`

CRUD operations for ListTrustedDevicesRecord records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all listTrustedDevicesRecord records |
| `find-first` | Find first matching listTrustedDevicesRecord record |
| `get` | Get a listTrustedDevicesRecord by id |
| `update` | Update an existing listTrustedDevicesRecord |
| `delete` | Delete a listTrustedDevicesRecord |

**Fields:**

| Field | Type |
|-------|------|
| `id` | UUID |
| `label` | String |
| `lastSeenAt` | Datetime |
| `trustExpiresAt` | Datetime |
| `trustedAt` | Datetime |
| `userAgent` | String |

**Required create fields:** `label`, `lastSeenAt`, `trustExpiresAt`, `trustedAt`, `userAgent`

### `org-api-key-list`

CRUD operations for OrgApiKeyList records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgApiKeyList records |
| `find-first` | Find first matching orgApiKeyList record |
| `get` | Get a orgApiKeyList by id |
| `update` | Update an existing orgApiKeyList |
| `delete` | Delete a orgApiKeyList |

**Fields:**

| Field | Type |
|-------|------|
| `accessLevel` | String |
| `createdAt` | Datetime |
| `expiresAt` | Datetime |
| `id` | UUID |
| `keyId` | String |
| `lastUsedAt` | Datetime |
| `mfaLevel` | String |
| `name` | String |
| `orgId` | UUID |
| `principalId` | UUID |
| `revokedAt` | Datetime |
| `updatedAt` | Datetime |

**Required create fields:** `accessLevel`, `expiresAt`, `keyId`, `lastUsedAt`, `mfaLevel`, `name`, `orgId`, `principalId`, `revokedAt`

### `phone-number`

CRUD operations for PhoneNumber records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all phoneNumber records |
| `find-first` | Find first matching phoneNumber record |
| `get` | Get a phoneNumber by id |
| `create` | Create a new phoneNumber |
| `update` | Update an existing phoneNumber |
| `delete` | Delete a phoneNumber |

**Fields:**

| Field | Type |
|-------|------|
| `cc` | String |
| `createdAt` | Datetime |
| `id` | UUID |
| `isPrimary` | Boolean |
| `isVerified` | Boolean |
| `name` | String |
| `number` | String |
| `ownerId` | UUID |
| `updatedAt` | Datetime |

**Required create fields:** `cc`, `number`
**Optional create fields (backend defaults):** `isPrimary`, `isVerified`, `name`, `ownerId`

### `principal`

CRUD operations for Principal records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all principal records |
| `find-first` | Find first matching principal record |
| `get` | Get a principal by principalId |
| `update` | Update an existing principal |
| `delete` | Delete a principal |

**Fields:**

| Field | Type |
|-------|------|
| `apiKeyMaxDuration` | Interval |
| `bypassStepUp` | Boolean |
| `createdAt` | Datetime |
| `createdBySessionId` | UUID |
| `depth` | Int |
| `expiresAt` | Datetime |
| `id` | UUID |
| `isReadOnly` | Boolean |
| `name` | String |
| `orgId` | UUID |
| `ownerId` | UUID |
| `parentPrincipalId` | UUID |
| `updatedAt` | Datetime |
| `useAdminOwner` | Boolean |
| `userId` | UUID |

**Required create fields:** `apiKeyMaxDuration`, `bypassStepUp`, `createdBySessionId`, `depth`, `expiresAt`, `id`, `isReadOnly`, `name`, `orgId`, `ownerId`, `parentPrincipalId`, `useAdminOwner`, `userId`

### `principal-entity`

CRUD operations for PrincipalEntity records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all principalEntity records |
| `find-first` | Find first matching principalEntity record |
| `get` | Get a principalEntity by id |
| `update` | Update an existing principalEntity |
| `delete` | Delete a principalEntity |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `entityId` | UUID |
| `id` | UUID |
| `ownerId` | UUID |
| `principalId` | UUID |
| `updatedAt` | Datetime |

**Required create fields:** `entityId`, `ownerId`, `principalId`

### `principal-scope-override`

CRUD operations for PrincipalScopeOverride records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all principalScopeOverride records |
| `find-first` | Find first matching principalScopeOverride record |
| `get` | Get a principalScopeOverride by id |
| `update` | Update an existing principalScopeOverride |
| `delete` | Delete a principalScopeOverride |

**Fields:**

| Field | Type |
|-------|------|
| `allowedMask` | BitString |
| `createdAt` | Datetime |
| `id` | UUID |
| `isActive` | Boolean |
| `isReadOnly` | Boolean |
| `membershipType` | Int |
| `principalId` | UUID |
| `updatedAt` | Datetime |
| `useAdminOwner` | Boolean |

**Required create fields:** `allowedMask`, `isActive`, `isReadOnly`, `membershipType`, `principalId`, `useAdminOwner`

### `role-type`

CRUD operations for RoleType records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all roleType records |
| `find-first` | Find first matching roleType record |
| `get` | Get a roleType by id |
| `create` | Create a new roleType |
| `update` | Update an existing roleType |
| `delete` | Delete a roleType |

**Fields:**

| Field | Type |
|-------|------|
| `id` | Int |
| `name` | String |

**Required create fields:** `name`

### `step-up-options-record`

CRUD operations for StepUpOptionsRecord records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all stepUpOptionsRecord records |
| `find-first` | Find first matching stepUpOptionsRecord record |
| `get` | Get a stepUpOptionsRecord by id |
| `update` | Update an existing stepUpOptionsRecord |
| `delete` | Delete a stepUpOptionsRecord |

**Fields:**

| Field | Type |
|-------|------|
| `acceptsShortcuts` | Boolean |
| `attribute` | String |
| `channel` | String |
| `method` | String |
| `serverVerified` | Boolean |

**Required create fields:** `acceptsShortcuts`, `attribute`, `channel`, `method`, `serverVerified`

### `user-connected-account`

CRUD operations for UserConnectedAccount records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all userConnectedAccount records |
| `find-first` | Find first matching userConnectedAccount record |
| `get` | Get a userConnectedAccount by id |
| `update` | Update an existing userConnectedAccount |
| `delete` | Delete a userConnectedAccount |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `details` | JSON |
| `id` | UUID |
| `identifier` | String |
| `isVerified` | Boolean |
| `ownerId` | UUID |
| `service` | String |
| `updatedAt` | Datetime |

**Required create fields:** `details`, `identifier`, `isVerified`, `ownerId`, `service`

### `user`

CRUD operations for User records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all user records |
| `find-first` | Find first matching user record |
| `search <query>` | Search user records |
| `get` | Get a user by id |
| `create` | Create a new user |
| `update` | Update an existing user |
| `delete` | Delete a user |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `displayName` | String |
| `displayNameTrgmSimilarity` | Float |
| `id` | UUID |
| `profilePicture` | Image |
| `profilePictureUrl` | String |
| `profilePictureVersions` | FileVersion |
| `searchScore` | Float |
| `searchTsv` | FullText |
| `searchTsvRank` | Float |
| `type` | Int |
| `updatedAt` | Datetime |
| `username` | String |

**Optional create fields (backend defaults):** `displayName`, `profilePicture`, `type`, `username`
> **Unified Search API fields:** `displayNameTrgmSimilarity`, `searchScore`, `searchTsv`, `searchTsvRank`
> Fields provided by the Unified Search plugin. Includes full-text search (tsvector/BM25), trigram similarity scores, and the combined searchScore. Computed fields are read-only and cannot be set in create/update operations.

**Search Examples:**

*Fuzzy search via trigram similarity (`trgmDisplayName`):*
```bash
csdk user list --where.trgmDisplayName.value "approximate query" --where.trgmDisplayName.threshold 0.3 --select displayName,displayNameTrgmSimilarity
```

*Full-text search via tsvector (`searchTsv`):*
```bash
csdk user list --where.searchTsv "search query" --select displayName,searchTsvRank
```

*Composite search (unifiedSearch dispatches to all text adapters):*
```bash
csdk user list --where.unifiedSearch "search query" --select displayName,displayNameTrgmSimilarity,searchScore,searchTsvRank
```

*Search with pagination and field projection:*
```bash
csdk user list --where.unifiedSearch "query" --limit 10 --select id,displayName,searchScore
csdk user search "query" --limit 10 --select id,displayName,searchScore
```


### `user-setting`

CRUD operations for UserSetting records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all userSetting records |
| `find-first` | Find first matching userSetting record |
| `get` | Get a userSetting by id |
| `create` | Create a new userSetting |
| `update` | Update an existing userSetting |
| `delete` | Delete a userSetting |

**Fields:**

| Field | Type |
|-------|------|
| `chatCount` | String |
| `chatSort` | String |
| `compactionEnabled` | Boolean |
| `createdAt` | Datetime |
| `defaultPermissionMode` | String |
| `defaultThinkingLevel` | String |
| `hideThinkingBlock` | Boolean |
| `id` | UUID |
| `ownerId` | UUID |
| `showSuggestedPrompts` | Boolean |
| `sidebarSections` | JSON |
| `theme` | String |
| `updatedAt` | Datetime |

**Optional create fields (backend defaults):** `chatCount`, `chatSort`, `compactionEnabled`, `defaultPermissionMode`, `defaultThinkingLevel`, `hideThinkingBlock`, `ownerId`, `showSuggestedPrompts`, `sidebarSections`, `theme`

### `user-settings-security`

CRUD operations for UserSettingsSecurity records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all userSettingsSecurity records |
| `find-first` | Find first matching userSettingsSecurity record |
| `get` | Get a userSettingsSecurity by id |
| `create` | Create a new userSettingsSecurity |
| `update` | Update an existing userSettingsSecurity |
| `delete` | Delete a userSettingsSecurity |

**Fields:**

| Field | Type |
|-------|------|
| `backupCodesCount` | Int |
| `createdAt` | Datetime |
| `emailMfaEnabled` | Boolean |
| `id` | UUID |
| `mfaEnrolledAt` | Datetime |
| `mfaLastUsedAt` | Datetime |
| `ownerId` | UUID |
| `smsMfaEnabled` | Boolean |
| `totpEnabled` | Boolean |
| `updatedAt` | Datetime |

**Optional create fields (backend defaults):** `backupCodesCount`, `emailMfaEnabled`, `mfaEnrolledAt`, `mfaLastUsedAt`, `ownerId`, `smsMfaEnabled`, `totpEnabled`

### `webauthn-credential`

CRUD operations for WebauthnCredential records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all webauthnCredential records |
| `find-first` | Find first matching webauthnCredential record |
| `get` | Get a webauthnCredential by id |
| `create` | Create a new webauthnCredential |
| `update` | Update an existing webauthnCredential |
| `delete` | Delete a webauthnCredential |

**Fields:**

| Field | Type |
|-------|------|
| `backupEligible` | Boolean |
| `backupState` | Boolean |
| `createdAt` | Datetime |
| `credentialDeviceType` | String |
| `credentialId` | String |
| `id` | UUID |
| `lastUsedAt` | Datetime |
| `name` | String |
| `ownerId` | UUID |
| `publicKey` | Base64EncodedBinary |
| `signCount` | BigInt |
| `transports` | String |
| `updatedAt` | Datetime |
| `userVerified` | Boolean |
| `webauthnUserId` | String |

**Required create fields:** `credentialDeviceType`, `credentialId`, `publicKey`, `webauthnUserId`
**Optional create fields (backend defaults):** `backupEligible`, `backupState`, `lastUsedAt`, `name`, `ownerId`, `signCount`, `transports`, `userVerified`

## Custom Operations

### `auth-context`

authContext

- **Type:** query
- **Arguments:** none

### `current-ip-address`

currentIpAddress

- **Type:** query
- **Arguments:** none

### `current-user`

currentUser

- **Type:** query
- **Arguments:** none

### `current-user-agent`

currentUserAgent

- **Type:** query
- **Arguments:** none

### `current-user-id`

currentUserId

- **Type:** query
- **Arguments:** none

### `embed-text`

Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--text` | String (required) |

### `get-mfa-status`

getMfaStatus

- **Type:** query
- **Arguments:** none

### `list-mfa-recovery-requests`

listMfaRecoveryRequests

- **Type:** query
- **Arguments:** none

### `my-sign-in-methods`

mySignInMethods

- **Type:** query
- **Arguments:** none

### `rag-query`

RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--contextLimit` | Int |
  | `--minSimilarity` | Float |
  | `--prompt` | String (required) |
  | `--systemPrompt` | String |

### `require-step-up`

requireStepUp

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--acceptsShortcuts` | Boolean |
  | `--maxAge.days` | Int |
  | `--maxAge.hours` | Int |
  | `--maxAge.minutes` | Int |
  | `--maxAge.months` | Int |
  | `--maxAge.seconds` | Float |
  | `--maxAge.years` | Int |
  | `--methods` | String |
  | `--stepUpType` | String |

### `sign-in-options`

signInOptions

- **Type:** query
- **Arguments:** none

### `verify-email-password-required`

verifyEmailPasswordRequired

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--emailId` | UUID |
  | `--token` | String |

### `approve-device`

approveDevice

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.approvalToken` | String (required) |
  | `--input.clientMutationId` | String |

### `begin-mfa-reset-session`

beginMfaResetSession

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.mfaChallengeToken` | String |

### `cancel-mfa-reset`

cancelMfaReset

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.targetUserId` | UUID |

### `cancel-sign-up-handoff`

cancelSignUpHandoff

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.codeChallenge` | String |
  | `--input.email` | String |

### `check-password`

checkPassword

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.password` | String |

### `complete-mfa-challenge`

completeMfaChallenge

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.credentialKind` | String |
  | `--input.deviceToken` | String |
  | `--input.mfaChallengeToken` | String |
  | `--input.mfaMethod` | String |
  | `--input.rememberMe` | Boolean |
  | `--input.totpCode` | String |
  | `--input.trustDevice` | Boolean |
  | `--input.userId` | UUID |

### `complete-mfa-reset-totp`

completeMfaResetTotp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.resetSessionToken` | String |
  | `--input.totpValue` | String |

### `confirm-delete-account`

confirmDeleteAccount

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.token` | String |
  | `--input.userId` | UUID |

### `confirm-totp-setup`

confirmTotpSetup

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.totpValue` | String (required) |

### `confirm-totp-setup-with-backup-codes`

confirmTotpSetupWithBackupCodes

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.totpValue` | String (required) |

### `create-api-key`

Mint an API key for the current user; the plaintext key is returned once. access_level: full_access (default) or read_only. mfa_level: none (default) or verified; verified needs a fresh MFA proof on the calling session. A key minted while authenticated by another API key never outlives that key.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.accessLevel` | String |
  | `--input.clientMutationId` | String |
  | `--input.expiresIn` | IntervalInput |
  | `--input.keyName` | String |
  | `--input.mfaLevel` | String |
  | `--input.principalId` | UUID |

### `create-child-principal`

createChildPrincipal

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.allowedMask` | BitString |
  | `--input.clientMutationId` | String |
  | `--input.entityIds` | UUID |
  | `--input.expiresAt` | Datetime |
  | `--input.intent` | String |
  | `--input.isReadOnly` | Boolean |
  | `--input.name` | String |
  | `--input.parentPrincipalId` | UUID |

### `create-org-api-key`

createOrgApiKey

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.accessLevel` | String |
  | `--input.clientMutationId` | String |
  | `--input.expiresIn` | IntervalInput |
  | `--input.keyName` | String |
  | `--input.mfaLevel` | String |
  | `--input.orgId` | UUID |
  | `--input.principalId` | UUID |

### `create-org-principal`

createOrgPrincipal

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.bypassStepUp` | Boolean |
  | `--input.clientMutationId` | String |
  | `--input.isReadOnly` | Boolean |
  | `--input.name` | String |
  | `--input.orgId` | UUID |
  | `--input.useAdminOwner` | Boolean |

### `create-principal`

createPrincipal

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.bypassStepUp` | Boolean |
  | `--input.clientMutationId` | String |
  | `--input.entityIds` | UUID |
  | `--input.isReadOnly` | Boolean |
  | `--input.name` | String |
  | `--input.useAdminOwner` | Boolean |

### `create-principal-from-preset`

createPrincipalFromPreset

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.entityIds` | UUID |
  | `--input.name` | String |
  | `--input.overrides` | JSON |
  | `--input.slug` | String |

### `delete-org-principal`

deleteOrgPrincipal

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.principalId` | UUID |

### `delete-principal`

deletePrincipal

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.principalId` | UUID |

### `delete-unverified-email`

deleteUnverifiedEmail

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.emailId` | UUID |

### `disable-email-mfa`

disableEmailMfa

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |

### `disable-sms-mfa`

disableSmsMfa

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |

### `disable-totp`

disableTotp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.totpValue` | String |

### `disconnect-account`

disconnectAccount

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.accountId` | UUID (required) |
  | `--input.clientMutationId` | String |

### `enable-email-mfa`

enableEmailMfa

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |

### `enable-email-mfa-with-backup-codes`

enableEmailMfaWithBackupCodes

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |

### `enable-sms-mfa`

enableSmsMfa

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |

### `enable-sms-mfa-with-backup-codes`

enableSmsMfaWithBackupCodes

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |

### `enable-totp`

enableTotp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |

### `ensure-auth-csrf`

ensureAuthCsrf

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.existingToken` | String |

### `exchange-native-handoff`

exchangeNativeHandoff

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.code` | String |
  | `--input.codeVerifier` | String |
  | `--input.credentialKind` | String |

### `extend-token-expires`

extendTokenExpires

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.amount` | IntervalInput |
  | `--input.clientMutationId` | String |

### `forget-trusted-device`

forgetTrustedDevice

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.deviceId` | UUID |

### `forgot-password`

forgotPassword

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.email` | Email |

### `generate-backup-codes`

generateBackupCodes

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |

### `link-identity`

linkIdentity

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.ticket` | String |

### `mint-access-token`

mintAccessToken

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.accessTtl` | IntervalInput |
  | `--input.clientMutationId` | String |
  | `--input.intent` | String |
  | `--input.principalId` | UUID |

### `mint-tenant-owner-handoff`

Sign the owner of `databaseId` into that database's tenant without a
password, using the platform sign-in this session already proved.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.codeChallenge` | String (required) |
  | `--input.databaseId` | UUID (required) |
  | `--input.deviceToken` | String |

### `provision-bucket`

Reconcile an S3 bucket for a logical bucket in the database.
Records the request on the bucket row via RLS; the bucket's job
trigger then enqueues the same storage:provision_bucket job used on
INSERT, and repeated requests collapse into one pending job. This is
idempotent for an already-reconciled bucket; failures become GraphQL
errors.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.bucketKey` | String (required) |
  | `--input.ownerId` | UUID |

### `refresh-access-token`

refreshAccessToken

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.token` | String |

### `request-cross-origin-token`

requestCrossOriginToken

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.email` | String |
  | `--input.origin` | Origin |
  | `--input.password` | String |
  | `--input.rememberMe` | Boolean |

### `request-device-approval`

requestDeviceApproval

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.deviceToken` | String |
  | `--input.next` | String |
  | `--input.userId` | UUID |

### `request-magic-link`

requestMagicLink

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.codeChallenge` | String |
  | `--input.email` | String |
  | `--input.nativeRedirectUri` | String |
  | `--input.next` | String |

### `request-mfa-reset`

requestMfaReset

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.targetUserId` | UUID |

### `request-self-service-mfa-reset`

requestSelfServiceMfaReset

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.mfaChallengeToken` | String |

### `reset-password`

resetPassword

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.newPassword` | String |
  | `--input.resetToken` | String |
  | `--input.roleId` | UUID |

### `review-mfa-recovery-request`

reviewMfaRecoveryRequest

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.action` | String |
  | `--input.clientMutationId` | String |
  | `--input.note` | String |
  | `--input.recoveryRequestId` | UUID |

### `revoke-api-key`

revokeApiKey

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.keyId` | UUID (required) |

### `revoke-org-api-key`

revokeOrgApiKey

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.keyId` | UUID (required) |
  | `--input.orgId` | UUID (required) |

### `revoke-session`

revokeSession

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.sessionId` | UUID (required) |

### `send-account-deletion-email`

sendAccountDeletionEmail

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |

### `send-mfa-challenge-code`

sendMfaChallengeCode

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.mfaChallengeToken` | String |
  | `--input.mfaMethod` | String |
  | `--input.userId` | UUID |

### `send-phone-verification-code`

sendPhoneVerificationCode

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.phone` | String |

### `send-sms-otp`

sendSmsOtp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.phone` | String |

### `send-step-up-code`

sendStepUpCode

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.method` | String |

### `send-verification-email`

sendVerificationEmail

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.email` | Email |

### `set-password`

setPassword

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.currentPassword` | String |
  | `--input.newPassword` | String |
  | `--input.signOutOtherSessions` | Boolean |

### `set-primary-auth-method`

setPrimaryAuthMethod

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.method` | String |

### `set-principal-entities`

setPrincipalEntities

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.entityIds` | UUID |
  | `--input.principalId` | UUID |

### `set-principal-scope`

setPrincipalScope

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.allowedMask` | BitString |
  | `--input.clientMutationId` | String |
  | `--input.isActive` | Boolean |
  | `--input.isReadOnly` | Boolean |
  | `--input.membershipType` | Int |
  | `--input.principalId` | UUID |
  | `--input.useAdminOwner` | Boolean |

### `set-sign-in-method-lock`

setSignInMethodLock

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.locked` | Boolean |

### `sign-in`

signIn

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.credentialKind` | String |
  | `--input.csrfToken` | String |
  | `--input.deviceToken` | String |
  | `--input.email` | String |
  | `--input.password` | String |
  | `--input.rememberMe` | Boolean |

### `sign-in-cross-origin`

signInCrossOrigin

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.credentialKind` | String |
  | `--input.token` | String |

### `sign-in-magic-link`

signInMagicLink

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.credentialKind` | String |
  | `--input.deviceToken` | String |
  | `--input.rememberMe` | Boolean |
  | `--input.token` | String |

### `sign-in-sms-otp`

signInSmsOtp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.code` | String |
  | `--input.credentialKind` | String |
  | `--input.deviceToken` | String |
  | `--input.phone` | String |
  | `--input.rememberMe` | Boolean |

### `sign-out`

signOut

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |

### `sign-up`

signUp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.codeChallenge` | String |
  | `--input.csrfToken` | String |
  | `--input.email` | String |
  | `--input.inviteToken` | String |
  | `--input.nativeRedirectUri` | String |
  | `--input.password` | String |

### `sign-up-magic-link`

signUpMagicLink

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.credentialKind` | String |
  | `--input.deviceToken` | String |
  | `--input.inviteToken` | String |
  | `--input.rememberMe` | Boolean |
  | `--input.token` | String |

### `sign-up-sms`

signUpSms

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.code` | String |
  | `--input.credentialKind` | String |
  | `--input.deviceToken` | String |
  | `--input.inviteToken` | String |
  | `--input.phone` | String |
  | `--input.rememberMe` | Boolean |

### `start-mfa-reset-totp`

startMfaResetTotp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.resetSessionToken` | String |

### `submit-mfa-recovery-request`

submitMfaRecoveryRequest

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.mfaChallengeToken` | String |

### `trust-device`

trustDevice

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.deviceToken` | String |

### `update-principal`

updatePrincipal

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.apiKeyMaxDuration` | IntervalInput |
  | `--input.bypassStepUp` | Boolean |
  | `--input.clientMutationId` | String |
  | `--input.isReadOnly` | Boolean |
  | `--input.name` | String |
  | `--input.principalId` | UUID |
  | `--input.useAdminOwner` | Boolean |

### `verify-email`

verifyEmail

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.emailId` | UUID |
  | `--input.password` | String |
  | `--input.token` | String |

### `verify-email-handoff`

verifyEmailHandoff

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.emailId` | UUID |
  | `--input.password` | String |
  | `--input.token` | String |

### `verify-password`

verifyPassword

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.password` | String (required) |

### `verify-phone`

verifyPhone

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.code` | String |
  | `--input.phone` | String |

### `verify-step-up-code`

verifyStepUpCode

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.code` | String (required) |

### `verify-step-up-proof`

Verify a step-up proof the server checks itself and record it on the
caller's session. The action that asked for the proof can then be retried.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.method` | String (required) |
  | `--input.token` | String (required) |

### `verify-totp`

verifyTotp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.totpValue` | String (required) |

## Output

All commands output JSON to stdout. Pipe to `jq` for formatting:

```bash
csdk car list | jq '.[]'
csdk car get --id <uuid> | jq '.'
```

## Non-Interactive Mode

Use `--no-tty` to skip all interactive prompts (useful for scripts and CI):

```bash
csdk --no-tty car create --name "Sedan" --year 2024
```

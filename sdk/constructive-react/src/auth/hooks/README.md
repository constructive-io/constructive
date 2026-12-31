# React Query Hooks

<p align="center" width="100%">
  <img height="120" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

## Setup

```typescript
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configure } from './hooks';

configure({
  endpoint: '<graphql-endpoint>',
  headers: { Authorization: 'Bearer <token>' },
});

const queryClient = new QueryClient();

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <YourApp />
    </QueryClientProvider>
  );
}
```

## Hooks

| Hook | Type | Description |
|------|------|-------------|
| `useAuditLogAuthsQuery` | Query | Partitioned append-only audit log of authentication events (sign-in, sign-up, password changes, etc.) |
| `useAuditLogAuthQuery` | Query | Partitioned append-only audit log of authentication events (sign-in, sign-up, password changes, etc.) |
| `useCreateAuditLogAuthMutation` | Mutation | Partitioned append-only audit log of authentication events (sign-in, sign-up, password changes, etc.) |
| `useUpdateAuditLogAuthMutation` | Mutation | Partitioned append-only audit log of authentication events (sign-in, sign-up, password changes, etc.) |
| `useDeleteAuditLogAuthMutation` | Mutation | Partitioned append-only audit log of authentication events (sign-in, sign-up, password changes, etc.) |
| `useCryptoAddressesQuery` | Query | Cryptocurrency wallet addresses owned by users, with network-specific validation and verification |
| `useCryptoAddressQuery` | Query | Cryptocurrency wallet addresses owned by users, with network-specific validation and verification |
| `useCreateCryptoAddressMutation` | Mutation | Cryptocurrency wallet addresses owned by users, with network-specific validation and verification |
| `useUpdateCryptoAddressMutation` | Mutation | Cryptocurrency wallet addresses owned by users, with network-specific validation and verification |
| `useDeleteCryptoAddressMutation` | Mutation | Cryptocurrency wallet addresses owned by users, with network-specific validation and verification |
| `useEmailsQuery` | Query | User email addresses with verification and primary-email management |
| `useEmailQuery` | Query | User email addresses with verification and primary-email management |
| `useCreateEmailMutation` | Mutation | User email addresses with verification and primary-email management |
| `useUpdateEmailMutation` | Mutation | User email addresses with verification and primary-email management |
| `useDeleteEmailMutation` | Mutation | User email addresses with verification and primary-email management |
| `useGetUserAuthDiagnosticsQuery` | Query | List all getUserAuthDiagnostics |
| `useIdentityProvidersQuery` | Query | List all identityProviders |
| `useListTrustedDevicesQuery` | Query | List all listTrustedDevices |
| `useListTrustedDevicesRecordQuery` | Query | Get one listTrustedDevicesRecord |
| `useUpdateListTrustedDevicesRecordMutation` | Mutation | Update a listTrustedDevicesRecord |
| `useDeleteListTrustedDevicesRecordMutation` | Mutation | Delete a listTrustedDevicesRecord |
| `useOrgApiKeyListsQuery` | Query | List all orgApiKeyLists |
| `useOrgApiKeyListQuery` | Query | Get one orgApiKeyList |
| `useUpdateOrgApiKeyListMutation` | Mutation | Update a orgApiKeyList |
| `useDeleteOrgApiKeyListMutation` | Mutation | Delete a orgApiKeyList |
| `usePhoneNumbersQuery` | Query | User phone numbers with country code, verification, and primary-number management |
| `usePhoneNumberQuery` | Query | User phone numbers with country code, verification, and primary-number management |
| `useCreatePhoneNumberMutation` | Mutation | User phone numbers with country code, verification, and primary-number management |
| `useUpdatePhoneNumberMutation` | Mutation | User phone numbers with country code, verification, and primary-number management |
| `useDeletePhoneNumberMutation` | Mutation | User phone numbers with country code, verification, and primary-number management |
| `usePrincipalsQuery` | Query | Scoped identities for API keys and agents, with precomputed permissions |
| `usePrincipalQuery` | Query | Scoped identities for API keys and agents, with precomputed permissions |
| `useUpdatePrincipalMutation` | Mutation | Scoped identities for API keys and agents, with precomputed permissions |
| `useDeletePrincipalMutation` | Mutation | Scoped identities for API keys and agents, with precomputed permissions |
| `usePrincipalEntitiesQuery` | Query | Association table scoping principals to specific organizations |
| `usePrincipalEntityQuery` | Query | Association table scoping principals to specific organizations |
| `useUpdatePrincipalEntityMutation` | Mutation | Association table scoping principals to specific organizations |
| `useDeletePrincipalEntityMutation` | Mutation | Association table scoping principals to specific organizations |
| `usePrincipalScopeOverridesQuery` | Query | Per-scope capability overrides for principals. No row = full access; row exists = apply restrictions. |
| `usePrincipalScopeOverrideQuery` | Query | Per-scope capability overrides for principals. No row = full access; row exists = apply restrictions. |
| `useUpdatePrincipalScopeOverrideMutation` | Mutation | Per-scope capability overrides for principals. No row = full access; row exists = apply restrictions. |
| `useDeletePrincipalScopeOverrideMutation` | Mutation | Per-scope capability overrides for principals. No row = full access; row exists = apply restrictions. |
| `useRoleTypesQuery` | Query | List all roleTypes |
| `useRoleTypeQuery` | Query | Get one roleType |
| `useCreateRoleTypeMutation` | Mutation | Create a roleType |
| `useUpdateRoleTypeMutation` | Mutation | Update a roleType |
| `useDeleteRoleTypeMutation` | Mutation | Delete a roleType |
| `useStepUpOptionsQuery` | Query | List all stepUpOptions |
| `useUserConnectedAccountsQuery` | Query | List all userConnectedAccounts |
| `useUserConnectedAccountQuery` | Query | Get one userConnectedAccount |
| `useUpdateUserConnectedAccountMutation` | Mutation | Update a userConnectedAccount |
| `useDeleteUserConnectedAccountMutation` | Mutation | Delete a userConnectedAccount |
| `useUsersQuery` | Query | List all users |
| `useUserQuery` | Query | Get one user |
| `useCreateUserMutation` | Mutation | Create a user |
| `useUpdateUserMutation` | Mutation | Update a user |
| `useDeleteUserMutation` | Mutation | Delete a user |
| `useUserSettingsQuery` | Query | Per-user settings and preferences. Extended by other modules (i18n, notifications, MFA) via metaschema.create_field(). |
| `useUserSettingQuery` | Query | Per-user settings and preferences. Extended by other modules (i18n, notifications, MFA) via metaschema.create_field(). |
| `useCreateUserSettingMutation` | Mutation | Per-user settings and preferences. Extended by other modules (i18n, notifications, MFA) via metaschema.create_field(). |
| `useUpdateUserSettingMutation` | Mutation | Per-user settings and preferences. Extended by other modules (i18n, notifications, MFA) via metaschema.create_field(). |
| `useDeleteUserSettingMutation` | Mutation | Per-user settings and preferences. Extended by other modules (i18n, notifications, MFA) via metaschema.create_field(). |
| `useUserSettingsSecuritiesQuery` | Query | Per-user security settings for MFA configuration (separate from user_settings preferences) |
| `useUserSettingsSecurityQuery` | Query | Per-user security settings for MFA configuration (separate from user_settings preferences) |
| `useCreateUserSettingsSecurityMutation` | Mutation | Per-user security settings for MFA configuration (separate from user_settings preferences) |
| `useUpdateUserSettingsSecurityMutation` | Mutation | Per-user security settings for MFA configuration (separate from user_settings preferences) |
| `useDeleteUserSettingsSecurityMutation` | Mutation | Per-user security settings for MFA configuration (separate from user_settings preferences) |
| `useWebauthnCredentialsQuery` | Query | WebAuthn/passkey credentials owned by users. One row per registered authenticator (security key, device biometric, synced passkey). Schema mirrors SimpleWebAuthn's canonical Passkey object. |
| `useWebauthnCredentialQuery` | Query | WebAuthn/passkey credentials owned by users. One row per registered authenticator (security key, device biometric, synced passkey). Schema mirrors SimpleWebAuthn's canonical Passkey object. |
| `useCreateWebauthnCredentialMutation` | Mutation | WebAuthn/passkey credentials owned by users. One row per registered authenticator (security key, device biometric, synced passkey). Schema mirrors SimpleWebAuthn's canonical Passkey object. |
| `useUpdateWebauthnCredentialMutation` | Mutation | WebAuthn/passkey credentials owned by users. One row per registered authenticator (security key, device biometric, synced passkey). Schema mirrors SimpleWebAuthn's canonical Passkey object. |
| `useDeleteWebauthnCredentialMutation` | Mutation | WebAuthn/passkey credentials owned by users. One row per registered authenticator (security key, device biometric, synced passkey). Schema mirrors SimpleWebAuthn's canonical Passkey object. |
| `useAuthContextQuery` | Query | authContext |
| `useCurrentIpAddressQuery` | Query | currentIpAddress |
| `useCurrentUserQuery` | Query | currentUser |
| `useCurrentUserAgentQuery` | Query | currentUserAgent |
| `useCurrentUserIdQuery` | Query | currentUserId |
| `useEmbedTextQuery` | Query | Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector. |
| `useGetMfaStatusQuery` | Query | getMfaStatus |
| `useListMfaRecoveryRequestsQuery` | Query | listMfaRecoveryRequests |
| `useMySignInMethodsQuery` | Query | mySignInMethods |
| `useRagQueryQuery` | Query | RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured. |
| `useRequireStepUpQuery` | Query | requireStepUp |
| `useSignInOptionsQuery` | Query | signInOptions |
| `useVerifyEmailPasswordRequiredQuery` | Query | verifyEmailPasswordRequired |
| `useApproveDeviceMutation` | Mutation | approveDevice |
| `useBeginMfaResetSessionMutation` | Mutation | beginMfaResetSession |
| `useCancelMfaResetMutation` | Mutation | cancelMfaReset |
| `useCancelSignUpHandoffMutation` | Mutation | cancelSignUpHandoff |
| `useCheckPasswordMutation` | Mutation | checkPassword |
| `useCompleteMfaChallengeMutation` | Mutation | completeMfaChallenge |
| `useCompleteMfaResetTotpMutation` | Mutation | completeMfaResetTotp |
| `useConfirmDeleteAccountMutation` | Mutation | confirmDeleteAccount |
| `useConfirmTotpSetupMutation` | Mutation | confirmTotpSetup |
| `useConfirmTotpSetupWithBackupCodesMutation` | Mutation | confirmTotpSetupWithBackupCodes |
| `useCreateApiKeyMutation` | Mutation | Mint an API key for the current user; the plaintext key is returned once. access_level: full_access (default) or read_only. mfa_level: none (default) or verified; verified needs a fresh MFA proof on the calling session. A key minted while authenticated by another API key never outlives that key. |
| `useCreateChildPrincipalMutation` | Mutation | createChildPrincipal |
| `useCreateOrgApiKeyMutation` | Mutation | createOrgApiKey |
| `useCreateOrgPrincipalMutation` | Mutation | createOrgPrincipal |
| `useCreatePrincipalMutation` | Mutation | createPrincipal |
| `useCreatePrincipalFromPresetMutation` | Mutation | createPrincipalFromPreset |
| `useDeleteOrgPrincipalMutation` | Mutation | deleteOrgPrincipal |
| `useDeletePrincipalMutation` | Mutation | deletePrincipal |
| `useDeleteUnverifiedEmailMutation` | Mutation | deleteUnverifiedEmail |
| `useDisableEmailMfaMutation` | Mutation | disableEmailMfa |
| `useDisableSmsMfaMutation` | Mutation | disableSmsMfa |
| `useDisableTotpMutation` | Mutation | disableTotp |
| `useDisconnectAccountMutation` | Mutation | disconnectAccount |
| `useEnableEmailMfaMutation` | Mutation | enableEmailMfa |
| `useEnableEmailMfaWithBackupCodesMutation` | Mutation | enableEmailMfaWithBackupCodes |
| `useEnableSmsMfaMutation` | Mutation | enableSmsMfa |
| `useEnableSmsMfaWithBackupCodesMutation` | Mutation | enableSmsMfaWithBackupCodes |
| `useEnableTotpMutation` | Mutation | enableTotp |
| `useEnsureAuthCsrfMutation` | Mutation | ensureAuthCsrf |
| `useExchangeNativeHandoffMutation` | Mutation | exchangeNativeHandoff |
| `useExtendTokenExpiresMutation` | Mutation | extendTokenExpires |
| `useForgetTrustedDeviceMutation` | Mutation | forgetTrustedDevice |
| `useForgotPasswordMutation` | Mutation | forgotPassword |
| `useGenerateBackupCodesMutation` | Mutation | generateBackupCodes |
| `useLinkIdentityMutation` | Mutation | linkIdentity |
| `useMintAccessTokenMutation` | Mutation | mintAccessToken |
| `useMintTenantOwnerHandoffMutation` | Mutation | Sign the owner of `databaseId` into that database's tenant without a
password, using the platform sign-in this session already proved. |
| `useProvisionBucketMutation` | Mutation | Reconcile an S3 bucket for a logical bucket in the database.
Records the request on the bucket row via RLS; the bucket's job
trigger then enqueues the same storage:provision_bucket job used on
INSERT, and repeated requests collapse into one pending job. This is
idempotent for an already-reconciled bucket; failures become GraphQL
errors. |
| `useRefreshAccessTokenMutation` | Mutation | refreshAccessToken |
| `useRequestCrossOriginTokenMutation` | Mutation | requestCrossOriginToken |
| `useRequestDeviceApprovalMutation` | Mutation | requestDeviceApproval |
| `useRequestMagicLinkMutation` | Mutation | requestMagicLink |
| `useRequestMfaResetMutation` | Mutation | requestMfaReset |
| `useRequestSelfServiceMfaResetMutation` | Mutation | requestSelfServiceMfaReset |
| `useResetPasswordMutation` | Mutation | resetPassword |
| `useReviewMfaRecoveryRequestMutation` | Mutation | reviewMfaRecoveryRequest |
| `useRevokeApiKeyMutation` | Mutation | revokeApiKey |
| `useRevokeOrgApiKeyMutation` | Mutation | revokeOrgApiKey |
| `useRevokeSessionMutation` | Mutation | revokeSession |
| `useSendAccountDeletionEmailMutation` | Mutation | sendAccountDeletionEmail |
| `useSendMfaChallengeCodeMutation` | Mutation | sendMfaChallengeCode |
| `useSendPhoneVerificationCodeMutation` | Mutation | sendPhoneVerificationCode |
| `useSendSmsOtpMutation` | Mutation | sendSmsOtp |
| `useSendStepUpCodeMutation` | Mutation | sendStepUpCode |
| `useSendVerificationEmailMutation` | Mutation | sendVerificationEmail |
| `useSetPasswordMutation` | Mutation | setPassword |
| `useSetPrimaryAuthMethodMutation` | Mutation | setPrimaryAuthMethod |
| `useSetPrincipalEntitiesMutation` | Mutation | setPrincipalEntities |
| `useSetPrincipalScopeMutation` | Mutation | setPrincipalScope |
| `useSetSignInMethodLockMutation` | Mutation | setSignInMethodLock |
| `useSignInMutation` | Mutation | signIn |
| `useSignInCrossOriginMutation` | Mutation | signInCrossOrigin |
| `useSignInMagicLinkMutation` | Mutation | signInMagicLink |
| `useSignInSmsOtpMutation` | Mutation | signInSmsOtp |
| `useSignOutMutation` | Mutation | signOut |
| `useSignUpMutation` | Mutation | signUp |
| `useSignUpMagicLinkMutation` | Mutation | signUpMagicLink |
| `useSignUpSmsMutation` | Mutation | signUpSms |
| `useStartMfaResetTotpMutation` | Mutation | startMfaResetTotp |
| `useSubmitMfaRecoveryRequestMutation` | Mutation | submitMfaRecoveryRequest |
| `useTrustDeviceMutation` | Mutation | trustDevice |
| `useUpdatePrincipalMutation` | Mutation | updatePrincipal |
| `useVerifyEmailMutation` | Mutation | verifyEmail |
| `useVerifyEmailHandoffMutation` | Mutation | verifyEmailHandoff |
| `useVerifyPasswordMutation` | Mutation | verifyPassword |
| `useVerifyPhoneMutation` | Mutation | verifyPhone |
| `useVerifyStepUpCodeMutation` | Mutation | verifyStepUpCode |
| `useVerifyStepUpProofMutation` | Mutation | Verify a step-up proof the server checks itself and record it on the
caller's session. The action that asked for the proof can then be retried. |
| `useVerifyTotpMutation` | Mutation | verifyTotp |

## Table Hooks

### AuditLogAuth

```typescript
// List all auditLogAuths
const { data, isLoading } = useAuditLogAuthsQuery({
  selection: { fields: { actorId: true, createdAt: true, details: true, event: true, id: true, ipAddress: true, origin: true, success: true, userAgent: true } },
});

// Get one auditLogAuth
const { data: item } = useAuditLogAuthQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, createdAt: true, details: true, event: true, id: true, ipAddress: true, origin: true, success: true, userAgent: true } },
});

// Create a auditLogAuth
const { mutate: create } = useCreateAuditLogAuthMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', details: '<JSON>', event: '<String>', ipAddress: '<InternetAddress>', origin: '<Origin>', success: '<Boolean>', userAgent: '<String>' });
```

### CryptoAddress

```typescript
// List all cryptoAddresses
const { data, isLoading } = useCryptoAddressesQuery({
  selection: { fields: { address: true, createdAt: true, id: true, isPrimary: true, isVerified: true, name: true, ownerId: true, updatedAt: true } },
});

// Get one cryptoAddress
const { data: item } = useCryptoAddressQuery({
  id: '<UUID>',
  selection: { fields: { address: true, createdAt: true, id: true, isPrimary: true, isVerified: true, name: true, ownerId: true, updatedAt: true } },
});

// Create a cryptoAddress
const { mutate: create } = useCreateCryptoAddressMutation({
  selection: { fields: { id: true } },
});
create({ address: '<String>', isPrimary: '<Boolean>', isVerified: '<Boolean>', name: '<String>', ownerId: '<UUID>' });
```

### Email

```typescript
// List all emails
const { data, isLoading } = useEmailsQuery({
  selection: { fields: { createdAt: true, email: true, id: true, isPrimary: true, isVerified: true, name: true, ownerId: true, updatedAt: true } },
});

// Get one email
const { data: item } = useEmailQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, email: true, id: true, isPrimary: true, isVerified: true, name: true, ownerId: true, updatedAt: true } },
});

// Create a email
const { mutate: create } = useCreateEmailMutation({
  selection: { fields: { id: true } },
});
create({ email: '<Email>', isPrimary: '<Boolean>', isVerified: '<Boolean>', name: '<String>', ownerId: '<UUID>' });
```

### GetUserAuthDiagnosticsRecord

```typescript
// List all getUserAuthDiagnostics
const { data, isLoading } = useGetUserAuthDiagnosticsQuery({
  selection: { fields: { backupCodesCount: true, connectedProviders: true, emailMfaEnabled: true, mfaEnrolledAt: true, mfaLastUsedAt: true, mfaResetAvailableAt: true, mfaResetExpiresAt: true, mfaResetPending: true, mfaResetRequestId: true, mfaResetRequestedAt: true, mfaResetRequestedBy: true, passkeyCount: true, signInLockedUntil: true, smsMfaEnabled: true, totpEnabled: true, userId: true, verifiedEmailCount: true, verifiedPhoneCount: true } },
});

```

### IdentityProvider

```typescript
// List all identityProviders
const { data, isLoading } = useIdentityProvidersQuery({
  selection: { fields: { displayName: true, enabled: true, kind: true, slug: true } },
});

```

### ListTrustedDevicesRecord

```typescript
// List all listTrustedDevices
const { data, isLoading } = useListTrustedDevicesQuery({
  selection: { fields: { id: true, label: true, lastSeenAt: true, trustExpiresAt: true, trustedAt: true, userAgent: true } },
});

// Get one listTrustedDevicesRecord
const { data: item } = useListTrustedDevicesRecordQuery({
  id: '<UUID>',
  selection: { fields: { id: true, label: true, lastSeenAt: true, trustExpiresAt: true, trustedAt: true, userAgent: true } },
});

```

### OrgApiKeyList

```typescript
// List all orgApiKeyLists
const { data, isLoading } = useOrgApiKeyListsQuery({
  selection: { fields: { accessLevel: true, createdAt: true, expiresAt: true, id: true, keyId: true, lastUsedAt: true, mfaLevel: true, name: true, orgId: true, principalId: true, revokedAt: true, updatedAt: true } },
});

// Get one orgApiKeyList
const { data: item } = useOrgApiKeyListQuery({
  id: '<UUID>',
  selection: { fields: { accessLevel: true, createdAt: true, expiresAt: true, id: true, keyId: true, lastUsedAt: true, mfaLevel: true, name: true, orgId: true, principalId: true, revokedAt: true, updatedAt: true } },
});

```

### PhoneNumber

```typescript
// List all phoneNumbers
const { data, isLoading } = usePhoneNumbersQuery({
  selection: { fields: { cc: true, createdAt: true, id: true, isPrimary: true, isVerified: true, name: true, number: true, ownerId: true, updatedAt: true } },
});

// Get one phoneNumber
const { data: item } = usePhoneNumberQuery({
  id: '<UUID>',
  selection: { fields: { cc: true, createdAt: true, id: true, isPrimary: true, isVerified: true, name: true, number: true, ownerId: true, updatedAt: true } },
});

// Create a phoneNumber
const { mutate: create } = useCreatePhoneNumberMutation({
  selection: { fields: { id: true } },
});
create({ cc: '<String>', isPrimary: '<Boolean>', isVerified: '<Boolean>', name: '<String>', number: '<String>', ownerId: '<UUID>' });
```

### Principal

```typescript
// List all principals
const { data, isLoading } = usePrincipalsQuery({
  selection: { fields: { apiKeyMaxDuration: true, bypassStepUp: true, createdAt: true, createdBySessionId: true, depth: true, expiresAt: true, id: true, isReadOnly: true, name: true, orgId: true, ownerId: true, parentPrincipalId: true, updatedAt: true, useAdminOwner: true, userId: true } },
});

// Get one principal
const { data: item } = usePrincipalQuery({
  principalId: '<UUID>',
  selection: { fields: { apiKeyMaxDuration: true, bypassStepUp: true, createdAt: true, createdBySessionId: true, depth: true, expiresAt: true, id: true, isReadOnly: true, name: true, orgId: true, ownerId: true, parentPrincipalId: true, updatedAt: true, useAdminOwner: true, userId: true } },
});

```

### PrincipalEntity

```typescript
// List all principalEntities
const { data, isLoading } = usePrincipalEntitiesQuery({
  selection: { fields: { createdAt: true, entityId: true, id: true, ownerId: true, principalId: true, updatedAt: true } },
});

// Get one principalEntity
const { data: item } = usePrincipalEntityQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, entityId: true, id: true, ownerId: true, principalId: true, updatedAt: true } },
});

```

### PrincipalScopeOverride

```typescript
// List all principalScopeOverrides
const { data, isLoading } = usePrincipalScopeOverridesQuery({
  selection: { fields: { allowedMask: true, createdAt: true, id: true, isActive: true, isReadOnly: true, membershipType: true, principalId: true, updatedAt: true, useAdminOwner: true } },
});

// Get one principalScopeOverride
const { data: item } = usePrincipalScopeOverrideQuery({
  id: '<UUID>',
  selection: { fields: { allowedMask: true, createdAt: true, id: true, isActive: true, isReadOnly: true, membershipType: true, principalId: true, updatedAt: true, useAdminOwner: true } },
});

```

### RoleType

```typescript
// List all roleTypes
const { data, isLoading } = useRoleTypesQuery({
  selection: { fields: { id: true, name: true } },
});

// Get one roleType
const { data: item } = useRoleTypeQuery({
  id: '<Int>',
  selection: { fields: { id: true, name: true } },
});

// Create a roleType
const { mutate: create } = useCreateRoleTypeMutation({
  selection: { fields: { id: true } },
});
create({ name: '<String>' });
```

### StepUpOptionsRecord

```typescript
// List all stepUpOptions
const { data, isLoading } = useStepUpOptionsQuery({
  selection: { fields: { acceptsShortcuts: true, attribute: true, channel: true, method: true, serverVerified: true } },
});

```

### UserConnectedAccount

```typescript
// List all userConnectedAccounts
const { data, isLoading } = useUserConnectedAccountsQuery({
  selection: { fields: { createdAt: true, details: true, id: true, identifier: true, isVerified: true, ownerId: true, service: true, updatedAt: true } },
});

// Get one userConnectedAccount
const { data: item } = useUserConnectedAccountQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, details: true, id: true, identifier: true, isVerified: true, ownerId: true, service: true, updatedAt: true } },
});

```

### User

```typescript
// List all users
const { data, isLoading } = useUsersQuery({
  selection: { fields: { createdAt: true, displayName: true, displayNameTrgmSimilarity: true, id: true, profilePicture: true, searchScore: true, searchTsv: true, searchTsvRank: true, type: true, updatedAt: true, username: true } },
});

// Get one user
const { data: item } = useUserQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, displayName: true, displayNameTrgmSimilarity: true, id: true, profilePicture: true, searchScore: true, searchTsv: true, searchTsvRank: true, type: true, updatedAt: true, username: true } },
});

// Create a user
const { mutate: create } = useCreateUserMutation({
  selection: { fields: { id: true } },
});
create({ displayName: '<String>', profilePicture: '<Image>', type: '<Int>', username: '<String>' });
```

### UserSetting

```typescript
// List all userSettings
const { data, isLoading } = useUserSettingsQuery({
  selection: { fields: { chatCount: true, chatSort: true, compactionEnabled: true, createdAt: true, defaultPermissionMode: true, defaultThinkingLevel: true, hideThinkingBlock: true, id: true, ownerId: true, showSuggestedPrompts: true, sidebarSections: true, theme: true, updatedAt: true } },
});

// Get one userSetting
const { data: item } = useUserSettingQuery({
  id: '<UUID>',
  selection: { fields: { chatCount: true, chatSort: true, compactionEnabled: true, createdAt: true, defaultPermissionMode: true, defaultThinkingLevel: true, hideThinkingBlock: true, id: true, ownerId: true, showSuggestedPrompts: true, sidebarSections: true, theme: true, updatedAt: true } },
});

// Create a userSetting
const { mutate: create } = useCreateUserSettingMutation({
  selection: { fields: { id: true } },
});
create({ chatCount: '<String>', chatSort: '<String>', compactionEnabled: '<Boolean>', defaultPermissionMode: '<String>', defaultThinkingLevel: '<String>', hideThinkingBlock: '<Boolean>', ownerId: '<UUID>', showSuggestedPrompts: '<Boolean>', sidebarSections: '<JSON>', theme: '<String>' });
```

### UserSettingsSecurity

```typescript
// List all userSettingsSecurities
const { data, isLoading } = useUserSettingsSecuritiesQuery({
  selection: { fields: { backupCodesCount: true, createdAt: true, emailMfaEnabled: true, id: true, mfaEnrolledAt: true, mfaLastUsedAt: true, ownerId: true, smsMfaEnabled: true, totpEnabled: true, updatedAt: true } },
});

// Get one userSettingsSecurity
const { data: item } = useUserSettingsSecurityQuery({
  id: '<UUID>',
  selection: { fields: { backupCodesCount: true, createdAt: true, emailMfaEnabled: true, id: true, mfaEnrolledAt: true, mfaLastUsedAt: true, ownerId: true, smsMfaEnabled: true, totpEnabled: true, updatedAt: true } },
});

// Create a userSettingsSecurity
const { mutate: create } = useCreateUserSettingsSecurityMutation({
  selection: { fields: { id: true } },
});
create({ backupCodesCount: '<Int>', emailMfaEnabled: '<Boolean>', mfaEnrolledAt: '<Datetime>', mfaLastUsedAt: '<Datetime>', ownerId: '<UUID>', smsMfaEnabled: '<Boolean>', totpEnabled: '<Boolean>' });
```

### WebauthnCredential

```typescript
// List all webauthnCredentials
const { data, isLoading } = useWebauthnCredentialsQuery({
  selection: { fields: { backupEligible: true, backupState: true, createdAt: true, credentialDeviceType: true, credentialId: true, id: true, lastUsedAt: true, name: true, ownerId: true, publicKey: true, signCount: true, transports: true, updatedAt: true, userVerified: true, webauthnUserId: true } },
});

// Get one webauthnCredential
const { data: item } = useWebauthnCredentialQuery({
  id: '<UUID>',
  selection: { fields: { backupEligible: true, backupState: true, createdAt: true, credentialDeviceType: true, credentialId: true, id: true, lastUsedAt: true, name: true, ownerId: true, publicKey: true, signCount: true, transports: true, updatedAt: true, userVerified: true, webauthnUserId: true } },
});

// Create a webauthnCredential
const { mutate: create } = useCreateWebauthnCredentialMutation({
  selection: { fields: { id: true } },
});
create({ backupEligible: '<Boolean>', backupState: '<Boolean>', credentialDeviceType: '<String>', credentialId: '<String>', lastUsedAt: '<Datetime>', name: '<String>', ownerId: '<UUID>', publicKey: '<Base64EncodedBinary>', signCount: '<BigInt>', transports: '<String>', userVerified: '<Boolean>', webauthnUserId: '<String>' });
```

## Custom Operation Hooks

### `useAuthContextQuery`

authContext

- **Type:** query
- **Arguments:** none

### `useCurrentIpAddressQuery`

currentIpAddress

- **Type:** query
- **Arguments:** none

### `useCurrentUserQuery`

currentUser

- **Type:** query
- **Arguments:** none

### `useCurrentUserAgentQuery`

currentUserAgent

- **Type:** query
- **Arguments:** none

### `useCurrentUserIdQuery`

currentUserId

- **Type:** query
- **Arguments:** none

### `useEmbedTextQuery`

Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `text` | String (required) |

### `useGetMfaStatusQuery`

getMfaStatus

- **Type:** query
- **Arguments:** none

### `useListMfaRecoveryRequestsQuery`

listMfaRecoveryRequests

- **Type:** query
- **Arguments:** none

### `useMySignInMethodsQuery`

mySignInMethods

- **Type:** query
- **Arguments:** none

### `useRagQueryQuery`

RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `contextLimit` | Int |
  | `minSimilarity` | Float |
  | `prompt` | String (required) |
  | `systemPrompt` | String |

### `useRequireStepUpQuery`

requireStepUp

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `acceptsShortcuts` | Boolean |
  | `maxAge` | IntervalInput |
  | `methods` | [String] |
  | `stepUpType` | String |

### `useSignInOptionsQuery`

signInOptions

- **Type:** query
- **Arguments:** none

### `useVerifyEmailPasswordRequiredQuery`

verifyEmailPasswordRequired

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `emailId` | UUID |
  | `token` | String |

### `useApproveDeviceMutation`

approveDevice

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | ApproveDeviceInput (required) |

### `useBeginMfaResetSessionMutation`

beginMfaResetSession

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | BeginMfaResetSessionInput (required) |

### `useCancelMfaResetMutation`

cancelMfaReset

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | CancelMfaResetInput (required) |

### `useCancelSignUpHandoffMutation`

cancelSignUpHandoff

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | CancelSignUpHandoffInput (required) |

### `useCheckPasswordMutation`

checkPassword

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | CheckPasswordInput (required) |

### `useCompleteMfaChallengeMutation`

completeMfaChallenge

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | CompleteMfaChallengeInput (required) |

### `useCompleteMfaResetTotpMutation`

completeMfaResetTotp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | CompleteMfaResetTotpInput (required) |

### `useConfirmDeleteAccountMutation`

confirmDeleteAccount

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | ConfirmDeleteAccountInput (required) |

### `useConfirmTotpSetupMutation`

confirmTotpSetup

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | ConfirmTotpSetupInput (required) |

### `useConfirmTotpSetupWithBackupCodesMutation`

confirmTotpSetupWithBackupCodes

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | ConfirmTotpSetupWithBackupCodesInput (required) |

### `useCreateApiKeyMutation`

Mint an API key for the current user; the plaintext key is returned once. access_level: full_access (default) or read_only. mfa_level: none (default) or verified; verified needs a fresh MFA proof on the calling session. A key minted while authenticated by another API key never outlives that key.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | CreateApiKeyInput (required) |

### `useCreateChildPrincipalMutation`

createChildPrincipal

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | CreateChildPrincipalInput (required) |

### `useCreateOrgApiKeyMutation`

createOrgApiKey

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | CreateOrgApiKeyInput (required) |

### `useCreateOrgPrincipalMutation`

createOrgPrincipal

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | CreateOrgPrincipalInput (required) |

### `useCreatePrincipalMutation`

createPrincipal

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | CreatePrincipalInput (required) |

### `useCreatePrincipalFromPresetMutation`

createPrincipalFromPreset

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | CreatePrincipalFromPresetInput (required) |

### `useDeleteOrgPrincipalMutation`

deleteOrgPrincipal

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | DeleteOrgPrincipalInput (required) |

### `useDeletePrincipalMutation`

deletePrincipal

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | DeletePrincipalInput (required) |

### `useDeleteUnverifiedEmailMutation`

deleteUnverifiedEmail

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | DeleteUnverifiedEmailInput (required) |

### `useDisableEmailMfaMutation`

disableEmailMfa

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | DisableEmailMfaInput (required) |

### `useDisableSmsMfaMutation`

disableSmsMfa

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | DisableSmsMfaInput (required) |

### `useDisableTotpMutation`

disableTotp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | DisableTotpInput (required) |

### `useDisconnectAccountMutation`

disconnectAccount

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | DisconnectAccountInput (required) |

### `useEnableEmailMfaMutation`

enableEmailMfa

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | EnableEmailMfaInput (required) |

### `useEnableEmailMfaWithBackupCodesMutation`

enableEmailMfaWithBackupCodes

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | EnableEmailMfaWithBackupCodesInput (required) |

### `useEnableSmsMfaMutation`

enableSmsMfa

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | EnableSmsMfaInput (required) |

### `useEnableSmsMfaWithBackupCodesMutation`

enableSmsMfaWithBackupCodes

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | EnableSmsMfaWithBackupCodesInput (required) |

### `useEnableTotpMutation`

enableTotp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | EnableTotpInput (required) |

### `useEnsureAuthCsrfMutation`

ensureAuthCsrf

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | EnsureAuthCsrfInput (required) |

### `useExchangeNativeHandoffMutation`

exchangeNativeHandoff

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | ExchangeNativeHandoffInput (required) |

### `useExtendTokenExpiresMutation`

extendTokenExpires

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | ExtendTokenExpiresInput (required) |

### `useForgetTrustedDeviceMutation`

forgetTrustedDevice

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | ForgetTrustedDeviceInput (required) |

### `useForgotPasswordMutation`

forgotPassword

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | ForgotPasswordInput (required) |

### `useGenerateBackupCodesMutation`

generateBackupCodes

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | GenerateBackupCodesInput (required) |

### `useLinkIdentityMutation`

linkIdentity

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | LinkIdentityInput (required) |

### `useMintAccessTokenMutation`

mintAccessToken

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | MintAccessTokenInput (required) |

### `useMintTenantOwnerHandoffMutation`

Sign the owner of `databaseId` into that database's tenant without a
password, using the platform sign-in this session already proved.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | MintTenantOwnerHandoffInput (required) |

### `useProvisionBucketMutation`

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
  | `input` | ProvisionBucketInput (required) |

### `useRefreshAccessTokenMutation`

refreshAccessToken

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | RefreshAccessTokenInput (required) |

### `useRequestCrossOriginTokenMutation`

requestCrossOriginToken

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | RequestCrossOriginTokenInput (required) |

### `useRequestDeviceApprovalMutation`

requestDeviceApproval

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | RequestDeviceApprovalInput (required) |

### `useRequestMagicLinkMutation`

requestMagicLink

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | RequestMagicLinkInput (required) |

### `useRequestMfaResetMutation`

requestMfaReset

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | RequestMfaResetInput (required) |

### `useRequestSelfServiceMfaResetMutation`

requestSelfServiceMfaReset

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | RequestSelfServiceMfaResetInput (required) |

### `useResetPasswordMutation`

resetPassword

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | ResetPasswordInput (required) |

### `useReviewMfaRecoveryRequestMutation`

reviewMfaRecoveryRequest

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | ReviewMfaRecoveryRequestInput (required) |

### `useRevokeApiKeyMutation`

revokeApiKey

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | RevokeApiKeyInput (required) |

### `useRevokeOrgApiKeyMutation`

revokeOrgApiKey

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | RevokeOrgApiKeyInput (required) |

### `useRevokeSessionMutation`

revokeSession

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | RevokeSessionInput (required) |

### `useSendAccountDeletionEmailMutation`

sendAccountDeletionEmail

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SendAccountDeletionEmailInput (required) |

### `useSendMfaChallengeCodeMutation`

sendMfaChallengeCode

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SendMfaChallengeCodeInput (required) |

### `useSendPhoneVerificationCodeMutation`

sendPhoneVerificationCode

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SendPhoneVerificationCodeInput (required) |

### `useSendSmsOtpMutation`

sendSmsOtp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SendSmsOtpInput (required) |

### `useSendStepUpCodeMutation`

sendStepUpCode

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SendStepUpCodeInput (required) |

### `useSendVerificationEmailMutation`

sendVerificationEmail

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SendVerificationEmailInput (required) |

### `useSetPasswordMutation`

setPassword

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SetPasswordInput (required) |

### `useSetPrimaryAuthMethodMutation`

setPrimaryAuthMethod

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SetPrimaryAuthMethodInput (required) |

### `useSetPrincipalEntitiesMutation`

setPrincipalEntities

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SetPrincipalEntitiesInput (required) |

### `useSetPrincipalScopeMutation`

setPrincipalScope

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SetPrincipalScopeInput (required) |

### `useSetSignInMethodLockMutation`

setSignInMethodLock

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SetSignInMethodLockInput (required) |

### `useSignInMutation`

signIn

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SignInInput (required) |

### `useSignInCrossOriginMutation`

signInCrossOrigin

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SignInCrossOriginInput (required) |

### `useSignInMagicLinkMutation`

signInMagicLink

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SignInMagicLinkInput (required) |

### `useSignInSmsOtpMutation`

signInSmsOtp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SignInSmsOtpInput (required) |

### `useSignOutMutation`

signOut

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SignOutInput (required) |

### `useSignUpMutation`

signUp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SignUpInput (required) |

### `useSignUpMagicLinkMutation`

signUpMagicLink

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SignUpMagicLinkInput (required) |

### `useSignUpSmsMutation`

signUpSms

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SignUpSmsInput (required) |

### `useStartMfaResetTotpMutation`

startMfaResetTotp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | StartMfaResetTotpInput (required) |

### `useSubmitMfaRecoveryRequestMutation`

submitMfaRecoveryRequest

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SubmitMfaRecoveryRequestInput (required) |

### `useTrustDeviceMutation`

trustDevice

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | TrustDeviceInput (required) |

### `useUpdatePrincipalMutation`

updatePrincipal

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | UpdatePrincipalInput (required) |

### `useVerifyEmailMutation`

verifyEmail

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | VerifyEmailInput (required) |

### `useVerifyEmailHandoffMutation`

verifyEmailHandoff

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | VerifyEmailHandoffInput (required) |

### `useVerifyPasswordMutation`

verifyPassword

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | VerifyPasswordInput (required) |

### `useVerifyPhoneMutation`

verifyPhone

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | VerifyPhoneInput (required) |

### `useVerifyStepUpCodeMutation`

verifyStepUpCode

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | VerifyStepUpCodeInput (required) |

### `useVerifyStepUpProofMutation`

Verify a step-up proof the server checks itself and record it on the
caller's session. The action that asked for the proof can then be retried.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | VerifyStepUpProofInput (required) |

### `useVerifyTotpMutation`

verifyTotp

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | VerifyTotpInput (required) |

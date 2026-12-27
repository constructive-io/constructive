# getUserAuthDiagnosticsRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for GetUserAuthDiagnosticsRecord data operations

## Usage

```typescript
useGetUserAuthDiagnosticsQuery({ selection: { fields: { backupCodesCount: true, connectedProviders: true, emailMfaEnabled: true, mfaEnrolledAt: true, mfaLastUsedAt: true, mfaResetAvailableAt: true, mfaResetExpiresAt: true, mfaResetPending: true, mfaResetRequestId: true, mfaResetRequestedAt: true, mfaResetRequestedBy: true, passkeyCount: true, signInLockedUntil: true, smsMfaEnabled: true, totpEnabled: true, userId: true, verifiedEmailCount: true, verifiedPhoneCount: true } } })
```

## Examples

### List all getUserAuthDiagnostics

```typescript
const { data, isLoading } = useGetUserAuthDiagnosticsQuery({
  selection: { fields: { backupCodesCount: true, connectedProviders: true, emailMfaEnabled: true, mfaEnrolledAt: true, mfaLastUsedAt: true, mfaResetAvailableAt: true, mfaResetExpiresAt: true, mfaResetPending: true, mfaResetRequestId: true, mfaResetRequestedAt: true, mfaResetRequestedBy: true, passkeyCount: true, signInLockedUntil: true, smsMfaEnabled: true, totpEnabled: true, userId: true, verifiedEmailCount: true, verifiedPhoneCount: true } },
});
```

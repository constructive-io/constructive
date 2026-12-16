# getMfaStatus

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query query hook for getMfaStatus

## Usage

```typescript
useGetMfaStatusQuery({ selection: { fields: { backupCodesCount: true, emailMfaEnabled: true, smsMfaEnabled: true, totpEnabled: true } } })
```

## Examples

### Use useGetMfaStatusQuery

```typescript
const { data, isPending } = useGetMfaStatusQuery({ selection: { fields: { backupCodesCount: true, emailMfaEnabled: true, smsMfaEnabled: true, totpEnabled: true } } });
```

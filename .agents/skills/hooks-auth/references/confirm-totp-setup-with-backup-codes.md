# confirmTotpSetupWithBackupCodes

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for confirmTotpSetupWithBackupCodes

## Usage

```typescript
const { mutate } = useConfirmTotpSetupWithBackupCodesMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { totpValue: '<String>' } });
```

## Examples

### Use useConfirmTotpSetupWithBackupCodesMutation

```typescript
const { mutate, isPending } = useConfirmTotpSetupWithBackupCodesMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { totpValue: '<String>' } });
```

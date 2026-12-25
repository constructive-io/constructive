# confirmTotpSetup

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for confirmTotpSetup

## Usage

```typescript
const { mutate } = useConfirmTotpSetupMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { totpValue: '<String>' } });
```

## Examples

### Use useConfirmTotpSetupMutation

```typescript
const { mutate, isPending } = useConfirmTotpSetupMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { totpValue: '<String>' } });
```

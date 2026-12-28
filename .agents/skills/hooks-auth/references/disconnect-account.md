# disconnectAccount

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for disconnectAccount

## Usage

```typescript
const { mutate } = useDisconnectAccountMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { accountId: '<UUID>' } });
```

## Examples

### Use useDisconnectAccountMutation

```typescript
const { mutate, isPending } = useDisconnectAccountMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { accountId: '<UUID>' } });
```

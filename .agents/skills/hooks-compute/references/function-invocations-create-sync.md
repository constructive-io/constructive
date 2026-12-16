# functionInvocationsCreateSync

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for functionInvocationsCreateSync

## Usage

```typescript
const { mutate } = useFunctionInvocationsCreateSyncMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { entityId: '<UUID>', payload: '<JSON>', provenance: '<JSON>', routeBindingId: '<UUID>', taskIdentifier: '<String>' } });
```

## Examples

### Use useFunctionInvocationsCreateSyncMutation

```typescript
const { mutate, isPending } = useFunctionInvocationsCreateSyncMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { entityId: '<UUID>', payload: '<JSON>', provenance: '<JSON>', routeBindingId: '<UUID>', taskIdentifier: '<String>' } });
```

# platformFunctionInvocationsCreateSync

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformFunctionInvocationsCreateSync

## Usage

```typescript
const { mutate } = usePlatformFunctionInvocationsCreateSyncMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { entityId: '<UUID>', payload: '<JSON>', provenance: '<JSON>', routeBindingId: '<UUID>', taskIdentifier: '<String>' } });
```

## Examples

### Use usePlatformFunctionInvocationsCreateSyncMutation

```typescript
const { mutate, isPending } = usePlatformFunctionInvocationsCreateSyncMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { entityId: '<UUID>', payload: '<JSON>', provenance: '<JSON>', routeBindingId: '<UUID>', taskIdentifier: '<String>' } });
```

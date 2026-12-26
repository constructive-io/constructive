# platformFunctionInvocationsCreatePage

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for platformFunctionInvocationsCreatePage

## Usage

```typescript
const { mutate } = usePlatformFunctionInvocationsCreatePageMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { entityId: '<UUID>', payload: '<JSON>', provenance: '<JSON>', routeBindingId: '<UUID>', taskIdentifier: '<String>' } });
```

## Examples

### Use usePlatformFunctionInvocationsCreatePageMutation

```typescript
const { mutate, isPending } = usePlatformFunctionInvocationsCreatePageMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { entityId: '<UUID>', payload: '<JSON>', provenance: '<JSON>', routeBindingId: '<UUID>', taskIdentifier: '<String>' } });
```

# functionInvocationsCreatePage

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for functionInvocationsCreatePage

## Usage

```typescript
const { mutate } = useFunctionInvocationsCreatePageMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { entityId: '<UUID>', payload: '<JSON>', provenance: '<JSON>', routeBindingId: '<UUID>', taskIdentifier: '<String>' } });
```

## Examples

### Use useFunctionInvocationsCreatePageMutation

```typescript
const { mutate, isPending } = useFunctionInvocationsCreatePageMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { entityId: '<UUID>', payload: '<JSON>', provenance: '<JSON>', routeBindingId: '<UUID>', taskIdentifier: '<String>' } });
```

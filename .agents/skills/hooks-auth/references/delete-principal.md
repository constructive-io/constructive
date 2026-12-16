# deletePrincipal

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for deletePrincipal

## Usage

```typescript
const { mutate } = useDeletePrincipalMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { principalId: '<UUID>' } });
```

## Examples

### Use useDeletePrincipalMutation

```typescript
const { mutate, isPending } = useDeletePrincipalMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { principalId: '<UUID>' } });
```

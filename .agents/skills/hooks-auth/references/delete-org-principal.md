# deleteOrgPrincipal

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for deleteOrgPrincipal

## Usage

```typescript
const { mutate } = useDeleteOrgPrincipalMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { principalId: '<UUID>' } });
```

## Examples

### Use useDeleteOrgPrincipalMutation

```typescript
const { mutate, isPending } = useDeleteOrgPrincipalMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { principalId: '<UUID>' } });
```

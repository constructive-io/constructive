# createOrgPrincipal

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for createOrgPrincipal

## Usage

```typescript
const { mutate } = useCreateOrgPrincipalMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { bypassStepUp: '<Boolean>', isReadOnly: '<Boolean>', name: '<String>', orgId: '<UUID>', useAdminOwner: '<Boolean>' } });
```

## Examples

### Use useCreateOrgPrincipalMutation

```typescript
const { mutate, isPending } = useCreateOrgPrincipalMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { bypassStepUp: '<Boolean>', isReadOnly: '<Boolean>', name: '<String>', orgId: '<UUID>', useAdminOwner: '<Boolean>' } });
```

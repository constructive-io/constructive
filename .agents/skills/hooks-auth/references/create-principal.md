# createPrincipal

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for createPrincipal

## Usage

```typescript
const { mutate } = useCreatePrincipalMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { bypassStepUp: '<Boolean>', entityIds: '<UUID>', isReadOnly: '<Boolean>', name: '<String>', useAdminOwner: '<Boolean>' } });
```

## Examples

### Use useCreatePrincipalMutation

```typescript
const { mutate, isPending } = useCreatePrincipalMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { bypassStepUp: '<Boolean>', entityIds: '<UUID>', isReadOnly: '<Boolean>', name: '<String>', useAdminOwner: '<Boolean>' } });
```

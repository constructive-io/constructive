# linkIdentity

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for linkIdentity

## Usage

```typescript
const { mutate } = useLinkIdentityMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { ticket: '<String>' } });
```

## Examples

### Use useLinkIdentityMutation

```typescript
const { mutate, isPending } = useLinkIdentityMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { ticket: '<String>' } });
```

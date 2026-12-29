# setPrimaryAuthMethod

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for setPrimaryAuthMethod

## Usage

```typescript
const { mutate } = useSetPrimaryAuthMethodMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { method: '<String>' } });
```

## Examples

### Use useSetPrimaryAuthMethodMutation

```typescript
const { mutate, isPending } = useSetPrimaryAuthMethodMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { method: '<String>' } });
```

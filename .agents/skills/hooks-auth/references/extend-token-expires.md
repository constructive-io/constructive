# extendTokenExpires

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for extendTokenExpires

## Usage

```typescript
const { mutate } = useExtendTokenExpiresMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { amount: '<IntervalInput>' } });
```

## Examples

### Use useExtendTokenExpiresMutation

```typescript
const { mutate, isPending } = useExtendTokenExpiresMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { amount: '<IntervalInput>' } });
```

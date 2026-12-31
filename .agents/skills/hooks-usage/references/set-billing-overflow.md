# setBillingOverflow

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for setBillingOverflow

## Usage

```typescript
const { mutate } = useSetBillingOverflowMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { allowOverflow: '<Boolean>', entityId: '<UUID>', monthlySpendLimit: '<BigFloat>' } });
```

## Examples

### Use useSetBillingOverflowMutation

```typescript
const { mutate, isPending } = useSetBillingOverflowMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { allowOverflow: '<Boolean>', entityId: '<UUID>', monthlySpendLimit: '<BigFloat>' } });
```

# seedPlan

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for seedPlan

## Usage

```typescript
const { mutate } = useSeedPlanMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { planConfig: '<JSON>', planName: '<String>' } });
```

## Examples

### Use useSeedPlanMutation

```typescript
const { mutate, isPending } = useSeedPlanMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { planConfig: '<JSON>', planName: '<String>' } });
```

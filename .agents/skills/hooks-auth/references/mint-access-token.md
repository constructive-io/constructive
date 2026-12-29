# mintAccessToken

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for mintAccessToken

## Usage

```typescript
const { mutate } = useMintAccessTokenMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { accessTtl: '<IntervalInput>', intent: '<String>', principalId: '<UUID>' } });
```

## Examples

### Use useMintAccessTokenMutation

```typescript
const { mutate, isPending } = useMintAccessTokenMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { accessTtl: '<IntervalInput>', intent: '<String>', principalId: '<UUID>' } });
```

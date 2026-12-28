# beginMfaResetSession

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for beginMfaResetSession

## Usage

```typescript
const { mutate } = useBeginMfaResetSessionMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { mfaChallengeToken: '<String>' } });
```

## Examples

### Use useBeginMfaResetSessionMutation

```typescript
const { mutate, isPending } = useBeginMfaResetSessionMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { mfaChallengeToken: '<String>' } });
```

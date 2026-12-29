# requestSelfServiceMfaReset

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for requestSelfServiceMfaReset

## Usage

```typescript
const { mutate } = useRequestSelfServiceMfaResetMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { mfaChallengeToken: '<String>' } });
```

## Examples

### Use useRequestSelfServiceMfaResetMutation

```typescript
const { mutate, isPending } = useRequestSelfServiceMfaResetMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { mfaChallengeToken: '<String>' } });
```

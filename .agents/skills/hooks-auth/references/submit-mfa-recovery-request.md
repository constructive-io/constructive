# submitMfaRecoveryRequest

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query mutation hook for submitMfaRecoveryRequest

## Usage

```typescript
const { mutate } = useSubmitMfaRecoveryRequestMutation({ selection: { fields: { clientMutationId: true, result: true } } }); mutate({ input: { mfaChallengeToken: '<String>' } });
```

## Examples

### Use useSubmitMfaRecoveryRequestMutation

```typescript
const { mutate, isPending } = useSubmitMfaRecoveryRequestMutation({ selection: { fields: { clientMutationId: true, result: true } } });
mutate({ input: { mfaChallengeToken: '<String>' } });
```

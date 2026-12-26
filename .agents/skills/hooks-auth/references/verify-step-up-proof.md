# verifyStepUpProof

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Verify a step-up proof the server checks itself and record it on the
caller's session. The action that asked for the proof can then be retried.

## Usage

```typescript
const { mutate } = useVerifyStepUpProofMutation({ selection: { fields: { clientMutationId: true, verified: true } } }); mutate({ input: { method: '<String>', token: '<String>' } });
```

## Examples

### Use useVerifyStepUpProofMutation

```typescript
const { mutate, isPending } = useVerifyStepUpProofMutation({ selection: { fields: { clientMutationId: true, verified: true } } });
mutate({ input: { method: '<String>', token: '<String>' } });
```

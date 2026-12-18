# verifyStepUpProof

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Verify a step-up proof and stamp it on the signed-in caller's session.

## Usage

```typescript
const { mutate } = useVerifyStepUpProofMutation({ selection: { fields: { verified: true } } }); mutate({ input: { method: '<String>', token: '<String>' } });
```

## Examples

### Use useVerifyStepUpProofMutation

```typescript
const { mutate, isPending } = useVerifyStepUpProofMutation({ selection: { fields: { verified: true } } });
mutate({ input: { method: '<String>', token: '<String>' } });
```

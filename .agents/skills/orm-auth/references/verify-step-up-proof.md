# verifyStepUpProof

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Verify a step-up proof the server checks itself and record it on the
caller's session. The action that asked for the proof can then be retried.

## Usage

```typescript
db.mutation.verifyStepUpProof({ input: { method: '<String>', token: '<String>' } }).execute()
```

## Examples

### Run verifyStepUpProof

```typescript
const result = await db.mutation.verifyStepUpProof({ input: { method: '<String>', token: '<String>' } }).execute();
```

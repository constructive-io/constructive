# verifyStepUpProof

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Verify a step-up proof and stamp it on the signed-in caller's session.

## Usage

```typescript
db.mutation.verifyStepUpProof({ input: { method: '<String>', token: '<String>' } }, { select: { verified: true } }).execute()
```

## Examples

### Run verifyStepUpProof

```typescript
const result = await db.mutation.verifyStepUpProof({ input: { method: '<String>', token: '<String>' } }, { select: { verified: true } }).execute();
```

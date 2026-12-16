# verifyStepUpCode

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the verifyStepUpCode mutation

## Usage

```typescript
db.mutation.verifyStepUpCode({ input: { code: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run verifyStepUpCode

```typescript
const result = await db.mutation.verifyStepUpCode({ input: { code: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

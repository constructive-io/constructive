# sendStepUpCode

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the sendStepUpCode mutation

## Usage

```typescript
db.mutation.sendStepUpCode({ input: { method: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run sendStepUpCode

```typescript
const result = await db.mutation.sendStepUpCode({ input: { method: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

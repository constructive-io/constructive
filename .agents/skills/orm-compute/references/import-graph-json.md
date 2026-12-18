# importGraphJson

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the importGraphJson mutation

## Usage

```typescript
db.mutation.importGraphJson({ input: '<ImportGraphJsonInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run importGraphJson

```typescript
const result = await db.mutation.importGraphJson({ input: '<ImportGraphJsonInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```

# validateFunctionGraph

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the validateFunctionGraph mutation

## Usage

```typescript
db.mutation.validateFunctionGraph({ input: { graphId: '<UUID>', subnet: '<Boolean>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run validateFunctionGraph

```typescript
const result = await db.mutation.validateFunctionGraph({ input: { graphId: '<UUID>', subnet: '<Boolean>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

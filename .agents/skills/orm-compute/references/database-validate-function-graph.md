# databaseValidateFunctionGraph

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the databaseValidateFunctionGraph mutation

## Usage

```typescript
db.mutation.databaseValidateFunctionGraph({ input: { graphId: '<UUID>', subnet: '<Boolean>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run databaseValidateFunctionGraph

```typescript
const result = await db.mutation.databaseValidateFunctionGraph({ input: { graphId: '<UUID>', subnet: '<Boolean>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

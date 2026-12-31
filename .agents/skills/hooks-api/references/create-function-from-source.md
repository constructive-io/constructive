# createFunctionFromSource

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Creates a `Function` from its `CREATE FUNCTION` source text.

## Usage

```typescript
const { mutate } = useCreateFunctionFromSourceMutation({ selection: { fields: { clientMutationId: true } } }); mutate({ input: { apiExposed: '<Boolean>', databaseId: '<UUID>', schemaId: '<UUID>', source: '<String>' } });
```

## Examples

### Use useCreateFunctionFromSourceMutation

```typescript
const { mutate, isPending } = useCreateFunctionFromSourceMutation({ selection: { fields: { clientMutationId: true } } });
mutate({ input: { apiExposed: '<Boolean>', databaseId: '<UUID>', schemaId: '<UUID>', source: '<String>' } });
```

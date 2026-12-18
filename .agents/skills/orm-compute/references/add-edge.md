# addEdge

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the addEdge mutation

## Usage

```typescript
db.mutation.addEdge({ input: '<AddEdgeInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run addEdge

```typescript
const result = await db.mutation.addEdge({ input: '<AddEdgeInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```

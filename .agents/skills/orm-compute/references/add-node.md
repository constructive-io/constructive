# addNode

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the addNode mutation

## Usage

```typescript
db.mutation.addNode({ input: '<AddNodeInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run addNode

```typescript
const result = await db.mutation.addNode({ input: '<AddNodeInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```

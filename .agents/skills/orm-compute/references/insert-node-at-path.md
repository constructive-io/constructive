# insertNodeAtPath

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the insertNodeAtPath mutation

## Usage

```typescript
db.mutation.insertNodeAtPath({ input: '<InsertNodeAtPathInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run insertNodeAtPath

```typescript
const result = await db.mutation.insertNodeAtPath({ input: '<InsertNodeAtPathInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```

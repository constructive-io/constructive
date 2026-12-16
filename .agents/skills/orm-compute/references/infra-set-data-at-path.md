# infraSetDataAtPath

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the infraSetDataAtPath mutation

## Usage

```typescript
db.mutation.infraSetDataAtPath({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run infraSetDataAtPath

```typescript
const result = await db.mutation.infraSetDataAtPath({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

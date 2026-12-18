# platformInfraSetDataAtPath

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformInfraSetDataAtPath mutation

## Usage

```typescript
db.mutation.platformInfraSetDataAtPath({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run platformInfraSetDataAtPath

```typescript
const result = await db.mutation.platformInfraSetDataAtPath({ input: { data: '<JSON>', path: '<String>', root: '<UUID>', sId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

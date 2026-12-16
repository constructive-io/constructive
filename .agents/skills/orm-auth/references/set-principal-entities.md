# setPrincipalEntities

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the setPrincipalEntities mutation

## Usage

```typescript
db.mutation.setPrincipalEntities({ input: { entityIds: '<UUID>', principalId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run setPrincipalEntities

```typescript
const result = await db.mutation.setPrincipalEntities({ input: { entityIds: '<UUID>', principalId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

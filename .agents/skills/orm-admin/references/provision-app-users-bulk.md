# provisionAppUsersBulk

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the provisionAppUsersBulk mutation

## Usage

```typescript
db.mutation.provisionAppUsersBulk({ input: { users: '<JSON>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run provisionAppUsersBulk

```typescript
const result = await db.mutation.provisionAppUsersBulk({ input: { users: '<JSON>' } }, { select: { clientMutationId: true } }).execute();
```

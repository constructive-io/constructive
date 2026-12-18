# platformInternalSecretsRemoveArray

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformInternalSecretsRemoveArray mutation

## Usage

```typescript
db.mutation.platformInternalSecretsRemoveArray({ input: { realm: '<String>', secretNames: '<String>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run platformInternalSecretsRemoveArray

```typescript
const result = await db.mutation.platformInternalSecretsRemoveArray({ input: { realm: '<String>', secretNames: '<String>' } }, { select: { clientMutationId: true } }).execute();
```

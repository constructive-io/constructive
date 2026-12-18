# platformSecretsRemoveArray

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformSecretsRemoveArray mutation

## Usage

```typescript
db.mutation.platformSecretsRemoveArray({ input: { namespaceId: '<UUID>', realm: '<String>', secretNames: '<String>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run platformSecretsRemoveArray

```typescript
const result = await db.mutation.platformSecretsRemoveArray({ input: { namespaceId: '<UUID>', realm: '<String>', secretNames: '<String>' } }, { select: { clientMutationId: true } }).execute();
```

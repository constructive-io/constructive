# appInternalSecretsRemoveArray

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the appInternalSecretsRemoveArray mutation

## Usage

```typescript
db.mutation.appInternalSecretsRemoveArray({ input: { realm: '<String>', secretNames: '<String>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run appInternalSecretsRemoveArray

```typescript
const result = await db.mutation.appInternalSecretsRemoveArray({ input: { realm: '<String>', secretNames: '<String>' } }, { select: { clientMutationId: true } }).execute();
```

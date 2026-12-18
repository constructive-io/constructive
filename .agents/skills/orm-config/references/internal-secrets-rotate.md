# _internalSecretsRotate

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the _internalSecretsRotate mutation

## Usage

```typescript
db.mutation._internalSecretsRotate({ input: { algo: '<String>', databaseId: '<UUID>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run _internalSecretsRotate

```typescript
const result = await db.mutation._internalSecretsRotate({ input: { algo: '<String>', databaseId: '<UUID>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

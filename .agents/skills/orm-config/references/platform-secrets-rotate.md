# platformSecretsRotate

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformSecretsRotate mutation

## Usage

```typescript
db.mutation.platformSecretsRotate({ input: { algo: '<String>', namespaceId: '<UUID>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run platformSecretsRotate

```typescript
const result = await db.mutation.platformSecretsRotate({ input: { algo: '<String>', namespaceId: '<UUID>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

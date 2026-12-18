# platformInternalSecretsRotate

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformInternalSecretsRotate mutation

## Usage

```typescript
db.mutation.platformInternalSecretsRotate({ input: { algo: '<String>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run platformInternalSecretsRotate

```typescript
const result = await db.mutation.platformInternalSecretsRotate({ input: { algo: '<String>', realm: '<String>', secretName: '<String>', secretValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

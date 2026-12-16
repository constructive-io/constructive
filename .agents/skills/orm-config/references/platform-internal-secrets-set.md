# platformInternalSecretsSet

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformInternalSecretsSet mutation

## Usage

```typescript
db.mutation.platformInternalSecretsSet({ input: { algo: '<String>', secretName: '<String>', secretRealm: '<String>', secretValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run platformInternalSecretsSet

```typescript
const result = await db.mutation.platformInternalSecretsSet({ input: { algo: '<String>', secretName: '<String>', secretRealm: '<String>', secretValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

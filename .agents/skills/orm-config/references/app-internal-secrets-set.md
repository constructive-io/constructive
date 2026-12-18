# appInternalSecretsSet

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the appInternalSecretsSet mutation

## Usage

```typescript
db.mutation.appInternalSecretsSet({ input: { algo: '<String>', secretName: '<String>', secretRealm: '<String>', secretValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run appInternalSecretsSet

```typescript
const result = await db.mutation.appInternalSecretsSet({ input: { algo: '<String>', secretName: '<String>', secretRealm: '<String>', secretValue: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

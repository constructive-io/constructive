# appInternalSecretsDel

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the appInternalSecretsDel mutation

## Usage

```typescript
db.mutation.appInternalSecretsDel({ input: { realm: '<String>', secretName: '<String>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run appInternalSecretsDel

```typescript
const result = await db.mutation.appInternalSecretsDel({ input: { realm: '<String>', secretName: '<String>' } }, { select: { clientMutationId: true } }).execute();
```

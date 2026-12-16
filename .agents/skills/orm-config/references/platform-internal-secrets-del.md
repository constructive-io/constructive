# platformInternalSecretsDel

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformInternalSecretsDel mutation

## Usage

```typescript
db.mutation.platformInternalSecretsDel({ input: { realm: '<String>', secretName: '<String>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run platformInternalSecretsDel

```typescript
const result = await db.mutation.platformInternalSecretsDel({ input: { realm: '<String>', secretName: '<String>' } }, { select: { clientMutationId: true } }).execute();
```

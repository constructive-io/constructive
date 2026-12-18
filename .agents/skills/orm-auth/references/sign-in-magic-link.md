# signInMagicLink

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the signInMagicLink mutation

## Usage

```typescript
db.mutation.signInMagicLink({ input: { credentialKind: '<String>', deviceToken: '<String>', rememberMe: '<Boolean>', token: '<String>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run signInMagicLink

```typescript
const result = await db.mutation.signInMagicLink({ input: { credentialKind: '<String>', deviceToken: '<String>', rememberMe: '<Boolean>', token: '<String>' } }, { select: { clientMutationId: true } }).execute();
```

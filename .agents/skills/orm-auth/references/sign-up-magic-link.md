# signUpMagicLink

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the signUpMagicLink mutation

## Usage

```typescript
db.mutation.signUpMagicLink({ input: { credentialKind: '<String>', deviceToken: '<String>', inviteToken: '<String>', rememberMe: '<Boolean>', token: '<String>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run signUpMagicLink

```typescript
const result = await db.mutation.signUpMagicLink({ input: { credentialKind: '<String>', deviceToken: '<String>', inviteToken: '<String>', rememberMe: '<Boolean>', token: '<String>' } }, { select: { clientMutationId: true } }).execute();
```

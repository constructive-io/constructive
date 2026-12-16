# signInCrossOrigin

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the signInCrossOrigin mutation

## Usage

```typescript
db.mutation.signInCrossOrigin({ input: { credentialKind: '<String>', token: '<String>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run signInCrossOrigin

```typescript
const result = await db.mutation.signInCrossOrigin({ input: { credentialKind: '<String>', token: '<String>' } }, { select: { clientMutationId: true } }).execute();
```

# signIn

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the signIn mutation

## Usage

```typescript
db.mutation.signIn({ input: '<SignInInput>' }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run signIn

```typescript
const result = await db.mutation.signIn({ input: '<SignInInput>' }, { select: { clientMutationId: true } }).execute();
```

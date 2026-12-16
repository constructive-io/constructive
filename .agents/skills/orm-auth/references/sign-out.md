# signOut

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the signOut mutation

## Usage

```typescript
db.mutation.signOut({ input: '<SignOutInput>' }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run signOut

```typescript
const result = await db.mutation.signOut({ input: '<SignOutInput>' }, { select: { clientMutationId: true } }).execute();
```

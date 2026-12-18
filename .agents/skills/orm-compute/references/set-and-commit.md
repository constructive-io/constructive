# setAndCommit

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the setAndCommit mutation

## Usage

```typescript
db.mutation.setAndCommit({ input: '<SetAndCommitInput>' }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run setAndCommit

```typescript
const result = await db.mutation.setAndCommit({ input: '<SetAndCommitInput>' }, { select: { clientMutationId: true } }).execute();
```

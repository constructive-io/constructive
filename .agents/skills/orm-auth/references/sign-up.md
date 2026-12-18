# signUp

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the signUp mutation

## Usage

```typescript
db.mutation.signUp({ input: '<SignUpInput>' }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run signUp

```typescript
const result = await db.mutation.signUp({ input: '<SignUpInput>' }, { select: { clientMutationId: true } }).execute();
```

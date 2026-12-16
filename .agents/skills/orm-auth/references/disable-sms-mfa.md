# disableSmsMfa

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the disableSmsMfa mutation

## Usage

```typescript
db.mutation.disableSmsMfa({ input: '<DisableSmsMfaInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run disableSmsMfa

```typescript
const result = await db.mutation.disableSmsMfa({ input: '<DisableSmsMfaInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```

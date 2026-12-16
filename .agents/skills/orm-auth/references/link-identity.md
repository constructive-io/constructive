# linkIdentity

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the linkIdentity mutation

## Usage

```typescript
db.mutation.linkIdentity({ input: { ticket: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run linkIdentity

```typescript
const result = await db.mutation.linkIdentity({ input: { ticket: '<String>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

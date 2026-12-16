# deleteOrgPrincipal

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the deleteOrgPrincipal mutation

## Usage

```typescript
db.mutation.deleteOrgPrincipal({ input: { principalId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run deleteOrgPrincipal

```typescript
const result = await db.mutation.deleteOrgPrincipal({ input: { principalId: '<UUID>' } }, { select: { clientMutationId: true, result: true } }).execute();
```

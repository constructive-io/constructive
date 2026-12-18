# setPrincipalScope

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the setPrincipalScope mutation

## Usage

```typescript
db.mutation.setPrincipalScope({ input: '<SetPrincipalScopeInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run setPrincipalScope

```typescript
const result = await db.mutation.setPrincipalScope({ input: '<SetPrincipalScopeInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```

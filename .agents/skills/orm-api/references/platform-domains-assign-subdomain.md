# platformDomainsAssignSubdomain

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the platformDomainsAssignSubdomain mutation

## Usage

```typescript
db.mutation.platformDomainsAssignSubdomain({ input: { apex: '<String>', label: '<String>', maxAttempts: '<Int>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run platformDomainsAssignSubdomain

```typescript
const result = await db.mutation.platformDomainsAssignSubdomain({ input: { apex: '<String>', label: '<String>', maxAttempts: '<Int>' } }, { select: { clientMutationId: true } }).execute();
```

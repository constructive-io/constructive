# domainsAssignSubdomain

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the domainsAssignSubdomain mutation

## Usage

```typescript
db.mutation.domainsAssignSubdomain({ input: { apex: '<String>', label: '<String>', maxAttempts: '<Int>' } }, { select: { clientMutationId: true } }).execute()
```

## Examples

### Run domainsAssignSubdomain

```typescript
const result = await db.mutation.domainsAssignSubdomain({ input: { apex: '<String>', label: '<String>', maxAttempts: '<Int>' } }, { select: { clientMutationId: true } }).execute();
```

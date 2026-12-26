# setBillingOverflow

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the setBillingOverflow mutation

## Usage

```typescript
db.mutation.setBillingOverflow({ input: { allowOverflow: '<Boolean>', entityId: '<UUID>', monthlySpendLimit: '<BigFloat>' } }).execute()
```

## Examples

### Run setBillingOverflow

```typescript
const result = await db.mutation.setBillingOverflow({ input: { allowOverflow: '<Boolean>', entityId: '<UUID>', monthlySpendLimit: '<BigFloat>' } }).execute();
```

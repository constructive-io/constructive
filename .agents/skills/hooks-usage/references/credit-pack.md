# creditPack

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Purchasable bundles of credits for a billing meter

## Usage

```typescript
useCreditPacksQuery({ selection: { fields: { amount: true, createdAt: true, creditType: true, currency: true, description: true, displayName: true, expiresAfter: true, id: true, isActive: true, meterId: true, price: true, slug: true, updatedAt: true } } })
useCreditPackQuery({ id: '<UUID>', selection: { fields: { amount: true, createdAt: true, creditType: true, currency: true, description: true, displayName: true, expiresAfter: true, id: true, isActive: true, meterId: true, price: true, slug: true, updatedAt: true } } })
useCreateCreditPackMutation({ selection: { fields: { id: true } } })
useUpdateCreditPackMutation({ selection: { fields: { id: true } } })
useDeleteCreditPackMutation({})
```

## Examples

### List all creditPacks

```typescript
const { data, isLoading } = useCreditPacksQuery({
  selection: { fields: { amount: true, createdAt: true, creditType: true, currency: true, description: true, displayName: true, expiresAfter: true, id: true, isActive: true, meterId: true, price: true, slug: true, updatedAt: true } },
});
```

### Create a creditPack

```typescript
const { mutate } = useCreateCreditPackMutation({
  selection: { fields: { id: true } },
});
mutate({ amount: '<BigInt>', creditType: '<String>', currency: '<String>', description: '<String>', displayName: '<String>', expiresAfter: '<Interval>', isActive: '<Boolean>', meterId: '<UUID>', price: '<BigInt>', slug: '<String>' });
```

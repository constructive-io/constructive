# inferencePrice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing)

## Usage

```typescript
useInferencePricesQuery({ selection: { fields: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } } })
useInferencePriceQuery({ id: '<UUID>', selection: { fields: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } } })
useCreateInferencePriceMutation({ selection: { fields: { id: true } } })
useUpdateInferencePriceMutation({ selection: { fields: { id: true } } })
useDeleteInferencePriceMutation({})
```

## Examples

### List all inferencePrices

```typescript
const { data, isLoading } = useInferencePricesQuery({
  selection: { fields: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } },
});
```

### Create a inferencePrice

```typescript
const { mutate } = useCreateInferencePriceMutation({
  selection: { fields: { id: true } },
});
mutate({ cacheReadPerMillion: '<BigFloat>', cacheWritePerMillion: '<BigFloat>', currency: '<String>', effectiveFrom: '<Datetime>', effectiveTo: '<Datetime>', inputPerMillion: '<BigFloat>', metadata: '<JSON>', model: '<String>', outputPerMillion: '<BigFloat>', provider: '<String>' });
```

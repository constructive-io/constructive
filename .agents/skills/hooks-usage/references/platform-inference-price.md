# platformInferencePrice

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing)

## Usage

```typescript
usePlatformInferencePricesQuery({ selection: { fields: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } } })
usePlatformInferencePriceQuery({ id: '<UUID>', selection: { fields: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } } })
useCreatePlatformInferencePriceMutation({ selection: { fields: { id: true } } })
useUpdatePlatformInferencePriceMutation({ selection: { fields: { id: true } } })
useDeletePlatformInferencePriceMutation({})
```

## Examples

### List all platformInferencePrices

```typescript
const { data, isLoading } = usePlatformInferencePricesQuery({
  selection: { fields: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } },
});
```

### Create a platformInferencePrice

```typescript
const { mutate } = useCreatePlatformInferencePriceMutation({
  selection: { fields: { id: true } },
});
mutate({ cacheReadPerMillion: '<BigFloat>', cacheWritePerMillion: '<BigFloat>', currency: '<String>', effectiveFrom: '<Datetime>', effectiveTo: '<Datetime>', inputPerMillion: '<BigFloat>', metadata: '<JSON>', model: '<String>', outputPerMillion: '<BigFloat>', provider: '<String>' });
```

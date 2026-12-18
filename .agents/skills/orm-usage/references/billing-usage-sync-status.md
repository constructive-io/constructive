# billingUsageSyncStatus

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the billingUsageSyncStatus query

## Usage

```typescript
db.query.billingUsageSyncStatus({ select: { lastRunAt: true, pending: true, reported: true } }).execute()
```

## Examples

### Run billingUsageSyncStatus

```typescript
const result = await db.query.billingUsageSyncStatus({ select: { lastRunAt: true, pending: true, reported: true } }).execute();
```

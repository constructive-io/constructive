# billingAccountStatus

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the billingAccountStatus query

## Usage

```typescript
db.query.billingAccountStatus({ entityId: '<UUID>' }, { select: { availableActions: true, billingEnabled: true, canManage: true, creditsPerCent: true, deletionBlockedReason: true, lifecycle: true, reviewReason: true } }).execute()
```

## Examples

### Run billingAccountStatus

```typescript
const result = await db.query.billingAccountStatus({ entityId: '<UUID>' }, { select: { availableActions: true, billingEnabled: true, canManage: true, creditsPerCent: true, deletionBlockedReason: true, lifecycle: true, reviewReason: true } }).execute();
```

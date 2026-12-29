# billingAccountStatus

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query query hook for billingAccountStatus

## Usage

```typescript
useBillingAccountStatusQuery({ variables: { entityId: '<UUID>' }, selection: { fields: { availableActions: true, billingEnabled: true, canManage: true, creditsPerCent: true, deletionBlockedReason: true, lifecycle: true, reviewReason: true } } })
```

## Examples

### Use useBillingAccountStatusQuery

```typescript
const { data, isLoading } = useBillingAccountStatusQuery({ variables: { entityId: '<UUID>' }, selection: { fields: { availableActions: true, billingEnabled: true, canManage: true, creditsPerCent: true, deletionBlockedReason: true, lifecycle: true, reviewReason: true } } });
```

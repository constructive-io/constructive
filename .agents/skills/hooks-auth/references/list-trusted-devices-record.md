# listTrustedDevicesRecord

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

React Query hooks for ListTrustedDevicesRecord data operations

## Usage

```typescript
useListTrustedDevicesQuery({ selection: { fields: { id: true, label: true, lastSeenAt: true, trustExpiresAt: true, trustedAt: true, userAgent: true } } })
useListTrustedDevicesRecordQuery({ id: '<UUID>', selection: { fields: { id: true, label: true, lastSeenAt: true, trustExpiresAt: true, trustedAt: true, userAgent: true } } })
useUpdateListTrustedDevicesRecordMutation({ selection: { fields: { id: true } } })
useDeleteListTrustedDevicesRecordMutation({})
```

## Examples

### List all listTrustedDevices

```typescript
const { data, isLoading } = useListTrustedDevicesQuery({
  selection: { fields: { id: true, label: true, lastSeenAt: true, trustExpiresAt: true, trustedAt: true, userAgent: true } },
});
```

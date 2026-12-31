# tableNodeProvision

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Authored nodes applied to a table, with their input before registry defaults, position in nodes[], and the field IDs returned by the generator.

## Usage

```typescript
useTableNodeProvisionsQuery({ selection: { fields: { createdAt: true, data: true, databaseId: true, id: true, nodeType: true, outFields: true, position: true, tableId: true } } })
useTableNodeProvisionQuery({ id: '<UUID>', selection: { fields: { createdAt: true, data: true, databaseId: true, id: true, nodeType: true, outFields: true, position: true, tableId: true } } })
useUpdateTableNodeProvisionMutation({ selection: { fields: { id: true } } })
useDeleteTableNodeProvisionMutation({})
```

## Examples

### List all tableNodeProvisions

```typescript
const { data, isLoading } = useTableNodeProvisionsQuery({
  selection: { fields: { createdAt: true, data: true, databaseId: true, id: true, nodeType: true, outFields: true, position: true, tableId: true } },
});
```

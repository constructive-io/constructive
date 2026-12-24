# machineProjectLocation

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Owner-private project working directories, one row per machine and project

## Usage

```typescript
useMachineProjectLocationsQuery({ selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, cwd: true, entityId: true, id: true, machineId: true, projectKey: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useMachineProjectLocationQuery({ id: '<UUID>', selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, cwd: true, entityId: true, id: true, machineId: true, projectKey: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } } })
useCreateMachineProjectLocationMutation({ selection: { fields: { id: true } } })
useUpdateMachineProjectLocationMutation({ selection: { fields: { id: true } } })
useDeleteMachineProjectLocationMutation({})
```

## Examples

### List all machineProjectLocations

```typescript
const { data, isLoading } = useMachineProjectLocationsQuery({
  selection: { fields: { createdAt: true, createdBy: true, createdByPrincipal: true, cwd: true, entityId: true, id: true, machineId: true, projectKey: true, updatedAt: true, updatedBy: true, updatedByPrincipal: true } },
});
```

### Create a machineProjectLocation

```typescript
const { mutate } = useCreateMachineProjectLocationMutation({
  selection: { fields: { id: true } },
});
mutate({ createdBy: '<UUID>', createdByPrincipal: '<UUID>', cwd: '<String>', entityId: '<UUID>', machineId: '<UUID>', projectKey: '<String>', updatedBy: '<UUID>', updatedByPrincipal: '<UUID>' });
```

# machineProjectLocation

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for MachineProjectLocation records via csdk CLI

## Usage

```bash
csdk machine-project-location list
csdk machine-project-location list --where.<field>.<op> <value> --orderBy <values>
csdk machine-project-location list --limit 10 --after <cursor>
csdk machine-project-location find-first --where.<field>.<op> <value>
csdk machine-project-location get --id <UUID>
csdk machine-project-location create --cwd <String> --entityId <UUID> --machineId <UUID> --projectKey <String> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk machine-project-location update --id <UUID> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--cwd <String>] [--entityId <UUID>] [--machineId <UUID>] [--projectKey <String>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
csdk machine-project-location delete --id <UUID>
```

## Examples

### List machineProjectLocation records

```bash
csdk machine-project-location list
```

### List machineProjectLocation records with pagination

```bash
csdk machine-project-location list --limit 10 --offset 0
```

### List machineProjectLocation records with cursor pagination

```bash
csdk machine-project-location list --limit 10 --after <cursor>
```

### Find first matching machineProjectLocation

```bash
csdk machine-project-location find-first --where.id.equalTo <value>
```

### List machineProjectLocation records with field selection

```bash
csdk machine-project-location list --select id,id
```

### List machineProjectLocation records with filtering and ordering

```bash
csdk machine-project-location list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a machineProjectLocation

```bash
csdk machine-project-location create --cwd <String> --entityId <UUID> --machineId <UUID> --projectKey <String> [--createdBy <UUID>] [--createdByPrincipal <UUID>] [--updatedBy <UUID>] [--updatedByPrincipal <UUID>]
```

### Get a machineProjectLocation by id

```bash
csdk machine-project-location get --id <value>
```

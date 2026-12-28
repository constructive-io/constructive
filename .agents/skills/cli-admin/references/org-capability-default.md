# orgCapabilityDefault

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for OrgCapabilityDefault records via csdk CLI

## Usage

```bash
csdk org-capability-default list
csdk org-capability-default list --where.<field>.<op> <value> --orderBy <values>
csdk org-capability-default list --limit 10 --after <cursor>
csdk org-capability-default find-first --where.<field>.<op> <value>
csdk org-capability-default get --id <UUID>
csdk org-capability-default create --entityId <UUID> [--capabilities <BitString>]
csdk org-capability-default update --id <UUID> [--capabilities <BitString>] [--entityId <UUID>]
csdk org-capability-default delete --id <UUID>
```

## Examples

### List orgCapabilityDefault records

```bash
csdk org-capability-default list
```

### List orgCapabilityDefault records with pagination

```bash
csdk org-capability-default list --limit 10 --offset 0
```

### List orgCapabilityDefault records with cursor pagination

```bash
csdk org-capability-default list --limit 10 --after <cursor>
```

### Find first matching orgCapabilityDefault

```bash
csdk org-capability-default find-first --where.id.equalTo <value>
```

### List orgCapabilityDefault records with field selection

```bash
csdk org-capability-default list --select id,id
```

### List orgCapabilityDefault records with filtering and ordering

```bash
csdk org-capability-default list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a orgCapabilityDefault

```bash
csdk org-capability-default create --entityId <UUID> [--capabilities <BitString>]
```

### Get a orgCapabilityDefault by id

```bash
csdk org-capability-default get --id <value>
```

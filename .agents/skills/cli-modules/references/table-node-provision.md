# tableNodeProvision

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for TableNodeProvision records via csdk CLI

## Usage

```bash
csdk table-node-provision list
csdk table-node-provision list --where.<field>.<op> <value> --orderBy <values>
csdk table-node-provision list --limit 10 --after <cursor>
csdk table-node-provision find-first --where.<field>.<op> <value>
csdk table-node-provision get --id <UUID>
csdk table-node-provision update --id <UUID> [--data <JSON>] [--databaseId <UUID>] [--nodeType <String>] [--outFields <UUID>] [--position <Int>] [--tableId <UUID>]
csdk table-node-provision delete --id <UUID>
```

## Examples

### List tableNodeProvision records

```bash
csdk table-node-provision list
```

### List tableNodeProvision records with pagination

```bash
csdk table-node-provision list --limit 10 --offset 0
```

### List tableNodeProvision records with cursor pagination

```bash
csdk table-node-provision list --limit 10 --after <cursor>
```

### Find first matching tableNodeProvision

```bash
csdk table-node-provision find-first --where.id.equalTo <value>
```

### List tableNodeProvision records with field selection

```bash
csdk table-node-provision list --select id,id
```

### List tableNodeProvision records with filtering and ordering

```bash
csdk table-node-provision list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a tableNodeProvision by id

```bash
csdk table-node-provision get --id <value>
```

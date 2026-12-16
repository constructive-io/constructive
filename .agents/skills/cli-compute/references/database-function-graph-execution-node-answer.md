# databaseFunctionGraphExecutionNodeAnswer

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for DatabaseFunctionGraphExecutionNodeAnswer records via csdk CLI

## Usage

```bash
csdk database-function-graph-execution-node-answer list
csdk database-function-graph-execution-node-answer list --where.<field>.<op> <value> --orderBy <values>
csdk database-function-graph-execution-node-answer list --limit 10 --after <cursor>
csdk database-function-graph-execution-node-answer find-first --where.<field>.<op> <value>
csdk database-function-graph-execution-node-answer get --id <UUID>
csdk database-function-graph-execution-node-answer create --approved <Boolean> --executionId <UUID> --nodeName <String> [--actorId <UUID>] [--feedback <JSON>]
csdk database-function-graph-execution-node-answer update --id <UUID> [--actorId <UUID>] [--approved <Boolean>] [--executionId <UUID>] [--feedback <JSON>] [--nodeName <String>]
csdk database-function-graph-execution-node-answer delete --id <UUID>
```

## Examples

### List databaseFunctionGraphExecutionNodeAnswer records

```bash
csdk database-function-graph-execution-node-answer list
```

### List databaseFunctionGraphExecutionNodeAnswer records with pagination

```bash
csdk database-function-graph-execution-node-answer list --limit 10 --offset 0
```

### List databaseFunctionGraphExecutionNodeAnswer records with cursor pagination

```bash
csdk database-function-graph-execution-node-answer list --limit 10 --after <cursor>
```

### Find first matching databaseFunctionGraphExecutionNodeAnswer

```bash
csdk database-function-graph-execution-node-answer find-first --where.id.equalTo <value>
```

### List databaseFunctionGraphExecutionNodeAnswer records with field selection

```bash
csdk database-function-graph-execution-node-answer list --select id,id
```

### List databaseFunctionGraphExecutionNodeAnswer records with filtering and ordering

```bash
csdk database-function-graph-execution-node-answer list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a databaseFunctionGraphExecutionNodeAnswer

```bash
csdk database-function-graph-execution-node-answer create --approved <Boolean> --executionId <UUID> --nodeName <String> [--actorId <UUID>] [--feedback <JSON>]
```

### Get a databaseFunctionGraphExecutionNodeAnswer by id

```bash
csdk database-function-graph-execution-node-answer get --id <value>
```

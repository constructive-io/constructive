# functionGraphExecutionNodeAnswer

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for FunctionGraphExecutionNodeAnswer records via csdk CLI

## Usage

```bash
csdk function-graph-execution-node-answer list
csdk function-graph-execution-node-answer list --where.<field>.<op> <value> --orderBy <values>
csdk function-graph-execution-node-answer list --limit 10 --after <cursor>
csdk function-graph-execution-node-answer find-first --where.<field>.<op> <value>
csdk function-graph-execution-node-answer get --id <UUID>
csdk function-graph-execution-node-answer create --approved <Boolean> --executionId <UUID> --nodeName <String> [--actorId <UUID>] [--feedback <JSON>]
csdk function-graph-execution-node-answer update --id <UUID> [--actorId <UUID>] [--approved <Boolean>] [--executionId <UUID>] [--feedback <JSON>] [--nodeName <String>]
csdk function-graph-execution-node-answer delete --id <UUID>
```

## Examples

### List functionGraphExecutionNodeAnswer records

```bash
csdk function-graph-execution-node-answer list
```

### List functionGraphExecutionNodeAnswer records with pagination

```bash
csdk function-graph-execution-node-answer list --limit 10 --offset 0
```

### List functionGraphExecutionNodeAnswer records with cursor pagination

```bash
csdk function-graph-execution-node-answer list --limit 10 --after <cursor>
```

### Find first matching functionGraphExecutionNodeAnswer

```bash
csdk function-graph-execution-node-answer find-first --where.id.equalTo <value>
```

### List functionGraphExecutionNodeAnswer records with field selection

```bash
csdk function-graph-execution-node-answer list --select id,id
```

### List functionGraphExecutionNodeAnswer records with filtering and ordering

```bash
csdk function-graph-execution-node-answer list --where.id.equalTo <value> --orderBy ID_ASC
```

### Create a functionGraphExecutionNodeAnswer

```bash
csdk function-graph-execution-node-answer create --approved <Boolean> --executionId <UUID> --nodeName <String> [--actorId <UUID>] [--feedback <JSON>]
```

### Get a functionGraphExecutionNodeAnswer by id

```bash
csdk function-graph-execution-node-answer get --id <value>
```

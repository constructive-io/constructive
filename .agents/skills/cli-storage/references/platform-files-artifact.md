# platformFilesArtifact

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

CRUD operations for PlatformFilesArtifact records via csdk CLI

## Usage

```bash
csdk platform-files-artifact list
csdk platform-files-artifact list --where.<field>.<op> <value> --orderBy <values>
csdk platform-files-artifact list --limit 10 --after <cursor>
csdk platform-files-artifact find-first --where.<field>.<op> <value>
csdk platform-files-artifact get --id <UUID>
csdk platform-files-artifact update --id <UUID> [--actorId <UUID>] [--content <String>] [--data <JSON>] [--error <String>] [--isPublic <Boolean>] [--kind <String>] [--langCode <String>] [--model <String>] [--name <String>] [--paramsHash <String>] [--platformFilesId <UUID>] [--producerVersion <String>] [--provider <String>] [--sourceContentHash <String>] [--status <ArtifactStatus>] [--taskIdentifier <String>]
csdk platform-files-artifact delete --id <UUID>
```

## Examples

### List platformFilesArtifact records

```bash
csdk platform-files-artifact list
```

### List platformFilesArtifact records with pagination

```bash
csdk platform-files-artifact list --limit 10 --offset 0
```

### List platformFilesArtifact records with cursor pagination

```bash
csdk platform-files-artifact list --limit 10 --after <cursor>
```

### Find first matching platformFilesArtifact

```bash
csdk platform-files-artifact find-first --where.id.equalTo <value>
```

### List platformFilesArtifact records with field selection

```bash
csdk platform-files-artifact list --select id,id
```

### List platformFilesArtifact records with filtering and ordering

```bash
csdk platform-files-artifact list --where.id.equalTo <value> --orderBy ID_ASC
```

### Get a platformFilesArtifact by id

```bash
csdk platform-files-artifact get --id <value>
```

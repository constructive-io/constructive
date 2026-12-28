---
name: cli-storage
description: CLI tool (csdk) for the storage API — provides CRUD commands for 10 tables and 14 custom operations
---

# cli-storage

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Use published API URLs unchanged; never infer a host or append `/graphql`. Use codegen’s `EndpointContext` in apps and send all object, bucket, and site file uploads to `storage`. See the [endpoint discovery, storage, and CORS rules](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

CLI tool (csdk) for the storage API — provides CRUD commands for 10 tables and 14 custom operations

## Usage

```bash
# Context management
csdk context create <name> --endpoint <url>
csdk context use <name>

# Authentication
csdk auth set-token <token>

# Config variables
csdk config set <key> <value>
csdk config get <key>

# CRUD for any table (e.g. bucket)
csdk bucket list
csdk bucket get --id <value>
csdk bucket create --<field> <value>

# Non-interactive mode (skip all prompts, use flags only)
csdk --no-tty bucket list
```

## Examples

### Set up and query

```bash
csdk context create local --endpoint <graphql-endpoint>
csdk context use local
csdk auth set-token <token>
csdk bucket list
```

### Non-interactive mode (for scripts and CI)

```bash
csdk --no-tty bucket create --<field> <value>
```

## References

See the `references/` directory for detailed per-entity API documentation:

- [context](references/context.md)
- [auth](references/auth.md)
- [config](references/config.md)
- [embedder](references/embedder.md)
- [bucket](references/bucket.md)
- [file](references/file.md)
- [files-artifact](references/files-artifact.md)
- [files-chunk](references/files-chunk.md)
- [org-bucket](references/org-bucket.md)
- [org-file](references/org-file.md)
- [platform-bucket](references/platform-bucket.md)
- [platform-file](references/platform-file.md)
- [platform-files-artifact](references/platform-files-artifact.md)
- [platform-files-chunk](references/platform-files-chunk.md)
- [embed-text](references/embed-text.md)
- [rag-query](references/rag-query.md)
- [files-rename](references/files-rename.md)
- [org-files-rename](references/org-files-rename.md)
- [platform-files-rename](references/platform-files-rename.md)
- [provision-bucket](references/provision-bucket.md)
- [upload-file](references/upload-file.md)
- [upload-files](references/upload-files.md)
- [upload-org-file](references/upload-org-file.md)
- [upload-org-files](references/upload-org-files.md)
- [upload-platform-file](references/upload-platform-file.md)
- [upload-platform-files](references/upload-platform-files.md)
- [upload-platform-site-files](references/upload-platform-site-files.md)
- [upload-site-files](references/upload-site-files.md)

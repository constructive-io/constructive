---
name: hooks-admin
description: React Query hooks for the admin API — provides typed query and mutation hooks for 32 tables and 23 custom operations
---

# hooks-admin

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Use published API URLs unchanged; never infer a host or append `/graphql`. Use codegen’s `EndpointContext` in apps and send all object, bucket, and site file uploads to `storage`. See the [endpoint discovery, storage, and CORS rules](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

React Query hooks for the admin API — provides typed query and mutation hooks for 32 tables and 23 custom operations

## Usage

```typescript
// Import hooks
import { useAppAdminGrantsQuery } from './hooks';

// Query hooks: use<Model>Query, use<Model>sQuery
// Mutation hooks: useCreate<Model>Mutation, useUpdate<Model>Mutation, useDelete<Model>Mutation
// Bulk mutation hooks (when enabled): useBulkCreate<Model>Mutation, useBulkUpsert<Model>Mutation, etc.

const { data, isLoading } = useAppAdminGrantsQuery({
  selection: { fields: { id: true } },
});
```

## Examples

### Query records

```typescript
const { data, isLoading } = useAppAdminGrantsQuery({
  selection: { fields: { id: true } },
});
```

## References

See the `references/` directory for detailed per-entity API documentation:

- [app-admin-grant](references/app-admin-grant.md)
- [app-capability](references/app-capability.md)
- [app-capability-default-capability](references/app-capability-default-capability.md)
- [app-capability-default](references/app-capability-default.md)
- [app-capability-default-grant](references/app-capability-default-grant.md)
- [app-claimed-invite](references/app-claimed-invite.md)
- [app-grant](references/app-grant.md)
- [app-invite](references/app-invite.md)
- [app-membership](references/app-membership.md)
- [app-membership-default](references/app-membership-default.md)
- [app-owner-grant](references/app-owner-grant.md)
- [membership-type](references/membership-type.md)
- [my-pending-app-invites-record](references/my-pending-app-invites-record.md)
- [my-pending-org-invites-record](references/my-pending-org-invites-record.md)
- [org-admin-grant](references/org-admin-grant.md)
- [org-capability](references/org-capability.md)
- [org-capability-default-capability](references/org-capability-default-capability.md)
- [org-capability-default](references/org-capability-default.md)
- [org-capability-default-grant](references/org-capability-default-grant.md)
- [org-chart-edge](references/org-chart-edge.md)
- [org-chart-edge-grant](references/org-chart-edge-grant.md)
- [org-claimed-invite](references/org-claimed-invite.md)
- [org-get-managers-record](references/org-get-managers-record.md)
- [org-get-subordinates-record](references/org-get-subordinates-record.md)
- [org-grant](references/org-grant.md)
- [org-invite](references/org-invite.md)
- [org-member](references/org-member.md)
- [org-member-profile](references/org-member-profile.md)
- [org-membership](references/org-membership.md)
- [org-membership-default](references/org-membership-default.md)
- [org-membership-setting](references/org-membership-setting.md)
- [org-owner-grant](references/org-owner-grant.md)
- [app-capabilities-get-by-mask](references/app-capabilities-get-by-mask.md)
- [app-capabilities-get-mask](references/app-capabilities-get-mask.md)
- [app-capabilities-get-mask-by-names](references/app-capabilities-get-mask-by-names.md)
- [app-capabilities-get-padded-mask](references/app-capabilities-get-padded-mask.md)
- [embed-text](references/embed-text.md)
- [get-organization-id](references/get-organization-id.md)
- [org-capabilities-get-by-mask](references/org-capabilities-get-by-mask.md)
- [org-capabilities-get-mask](references/org-capabilities-get-mask.md)
- [org-capabilities-get-mask-by-names](references/org-capabilities-get-mask-by-names.md)
- [org-capabilities-get-padded-mask](references/org-capabilities-get-padded-mask.md)
- [org-is-manager-of](references/org-is-manager-of.md)
- [rag-query](references/rag-query.md)
- [accept-app-invite](references/accept-app-invite.md)
- [accept-org-invite](references/accept-org-invite.md)
- [add-entity-member](references/add-entity-member.md)
- [provision-app-user](references/provision-app-user.md)
- [provision-app-users-bulk](references/provision-app-users-bulk.md)
- [provision-bucket](references/provision-bucket.md)
- [provision-org-user](references/provision-org-user.md)
- [provision-org-users-bulk](references/provision-org-users-bulk.md)
- [remove-entity-member](references/remove-entity-member.md)
- [submit-app-invite-code](references/submit-app-invite-code.md)
- [submit-org-invite-code](references/submit-org-invite-code.md)

# userSetting

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Per-user settings and preferences. Extended by other modules (i18n, notifications, MFA) via metaschema.create_field().

## Usage

```typescript
useUserSettingsQuery({ selection: { fields: { chatCount: true, chatSort: true, compactionEnabled: true, createdAt: true, defaultPermissionMode: true, defaultThinkingLevel: true, hideThinkingBlock: true, id: true, ownerId: true, showSuggestedPrompts: true, sidebarSections: true, theme: true, updatedAt: true } } })
useUserSettingQuery({ id: '<UUID>', selection: { fields: { chatCount: true, chatSort: true, compactionEnabled: true, createdAt: true, defaultPermissionMode: true, defaultThinkingLevel: true, hideThinkingBlock: true, id: true, ownerId: true, showSuggestedPrompts: true, sidebarSections: true, theme: true, updatedAt: true } } })
useCreateUserSettingMutation({ selection: { fields: { id: true } } })
useUpdateUserSettingMutation({ selection: { fields: { id: true } } })
useDeleteUserSettingMutation({})
```

## Examples

### List all userSettings

```typescript
const { data, isLoading } = useUserSettingsQuery({
  selection: { fields: { chatCount: true, chatSort: true, compactionEnabled: true, createdAt: true, defaultPermissionMode: true, defaultThinkingLevel: true, hideThinkingBlock: true, id: true, ownerId: true, showSuggestedPrompts: true, sidebarSections: true, theme: true, updatedAt: true } },
});
```

### Create a userSetting

```typescript
const { mutate } = useCreateUserSettingMutation({
  selection: { fields: { id: true } },
});
mutate({ chatCount: '<String>', chatSort: '<String>', compactionEnabled: '<Boolean>', defaultPermissionMode: '<String>', defaultThinkingLevel: '<String>', hideThinkingBlock: '<Boolean>', ownerId: '<UUID>', showSuggestedPrompts: '<Boolean>', sidebarSections: '<JSON>', theme: '<String>' });
```

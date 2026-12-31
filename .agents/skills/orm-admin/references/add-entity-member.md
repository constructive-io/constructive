# addEntityMember

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the addEntityMember mutation

## Usage

```typescript
db.mutation.addEntityMember({ input: { actorId: '<UUID>', entityId: '<UUID>', entityType: '<String>' } }).execute()
```

## Examples

### Run addEntityMember

```typescript
const result = await db.mutation.addEntityMember({ input: { actorId: '<UUID>', entityId: '<UUID>', entityType: '<String>' } }).execute();
```

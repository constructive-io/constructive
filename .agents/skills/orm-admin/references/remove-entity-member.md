# removeEntityMember

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the removeEntityMember mutation

## Usage

```typescript
db.mutation.removeEntityMember({ input: { actorId: '<UUID>', entityId: '<UUID>', entityType: '<String>' } }).execute()
```

## Examples

### Run removeEntityMember

```typescript
const result = await db.mutation.removeEntityMember({ input: { actorId: '<UUID>', entityId: '<UUID>', entityType: '<String>' } }).execute();
```

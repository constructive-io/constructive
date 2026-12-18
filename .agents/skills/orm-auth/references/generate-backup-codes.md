# generateBackupCodes

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the generateBackupCodes mutation

## Usage

```typescript
db.mutation.generateBackupCodes({ input: '<GenerateBackupCodesInput>' }, { select: { clientMutationId: true, result: true } }).execute()
```

## Examples

### Run generateBackupCodes

```typescript
const result = await db.mutation.generateBackupCodes({ input: '<GenerateBackupCodesInput>' }, { select: { clientMutationId: true, result: true } }).execute();
```

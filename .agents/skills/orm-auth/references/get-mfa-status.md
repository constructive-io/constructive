# getMfaStatus

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the getMfaStatus query

## Usage

```typescript
db.query.getMfaStatus({ select: { backupCodesCount: true, emailMfaEnabled: true, smsMfaEnabled: true, totpEnabled: true } }).execute()
```

## Examples

### Run getMfaStatus

```typescript
const result = await db.query.getMfaStatus({ select: { backupCodesCount: true, emailMfaEnabled: true, smsMfaEnabled: true, totpEnabled: true } }).execute();
```

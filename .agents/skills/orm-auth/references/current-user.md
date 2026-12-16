# currentUser

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the currentUser query

## Usage

```typescript
db.query.currentUser({ select: { createdAt: true, displayName: true, displayNameTrgmSimilarity: true, id: true, profilePicture: true, profilePictureUrl: true, searchScore: true, searchTsv: true, searchTsvRank: true, type: true, updatedAt: true, username: true } }).execute()
```

## Examples

### Run currentUser

```typescript
const result = await db.query.currentUser({ select: { createdAt: true, displayName: true, displayNameTrgmSimilarity: true, id: true, profilePicture: true, profilePictureUrl: true, searchScore: true, searchTsv: true, searchTsvRank: true, type: true, updatedAt: true, username: true } }).execute();
```

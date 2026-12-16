# signInOptions

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Execute the signInOptions query

## Usage

```typescript
db.query.signInOptions({ select: { allowAnonymousSessions: true, allowEmailOtpSignIn: true, allowIdentitySignIn: true, allowIdentitySignUp: true, allowMagicLinkSignIn: true, allowMagicLinkSignUp: true, allowPasswordSignIn: true, allowPasswordSignUp: true, allowSignUp: true, allowSmsSignIn: true, allowSmsSignUp: true, allowWebauthnSignIn: true, allowWebauthnSignUp: true, allowWebauthnUsernameless: true, enableCaptcha: true, identityProviders: true, nativeSignUpHandoff: true, requireMfa: true, signUpRequiresInvite: true } }).execute()
```

## Examples

### Run signInOptions

```typescript
const result = await db.query.signInOptions({ select: { allowAnonymousSessions: true, allowEmailOtpSignIn: true, allowIdentitySignIn: true, allowIdentitySignUp: true, allowMagicLinkSignIn: true, allowMagicLinkSignUp: true, allowPasswordSignIn: true, allowPasswordSignUp: true, allowSignUp: true, allowSmsSignIn: true, allowSmsSignUp: true, allowWebauthnSignIn: true, allowWebauthnSignUp: true, allowWebauthnUsernameless: true, enableCaptcha: true, identityProviders: true, nativeSignUpHandoff: true, requireMfa: true, signUpRequiresInvite: true } }).execute();
```

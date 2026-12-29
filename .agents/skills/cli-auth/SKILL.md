---
name: cli-auth
description: CLI tool (csdk) for the auth API — provides CRUD commands for 18 tables and 92 custom operations
---

# cli-auth

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Use published API URLs unchanged; never infer a host or append `/graphql`. Use codegen’s `EndpointContext` in apps and send all object, bucket, and site file uploads to `storage`. See the [endpoint discovery, storage, and CORS rules](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

CLI tool (csdk) for the auth API — provides CRUD commands for 18 tables and 92 custom operations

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

# CRUD for any table (e.g. audit-log-auth)
csdk audit-log-auth list
csdk audit-log-auth get --id <value>
csdk audit-log-auth create --<field> <value>

# Non-interactive mode (skip all prompts, use flags only)
csdk --no-tty audit-log-auth list
```

## Examples

### Set up and query

```bash
csdk context create local --endpoint <graphql-endpoint>
csdk context use local
csdk auth set-token <token>
csdk audit-log-auth list
```

### Non-interactive mode (for scripts and CI)

```bash
csdk --no-tty audit-log-auth create --<field> <value>
```

## References

See the `references/` directory for detailed per-entity API documentation:

- [context](references/context.md)
- [auth](references/auth.md)
- [config](references/config.md)
- [audit-log-auth](references/audit-log-auth.md)
- [crypto-address](references/crypto-address.md)
- [email](references/email.md)
- [get-user-auth-diagnostics-record](references/get-user-auth-diagnostics-record.md)
- [identity-provider](references/identity-provider.md)
- [list-trusted-devices-record](references/list-trusted-devices-record.md)
- [org-api-key-list](references/org-api-key-list.md)
- [phone-number](references/phone-number.md)
- [principal](references/principal.md)
- [principal-entity](references/principal-entity.md)
- [principal-scope-override](references/principal-scope-override.md)
- [role-type](references/role-type.md)
- [step-up-options-record](references/step-up-options-record.md)
- [user-connected-account](references/user-connected-account.md)
- [user](references/user.md)
- [user-setting](references/user-setting.md)
- [user-settings-security](references/user-settings-security.md)
- [webauthn-credential](references/webauthn-credential.md)
- [auth-context](references/auth-context.md)
- [current-ip-address](references/current-ip-address.md)
- [current-user](references/current-user.md)
- [current-user-agent](references/current-user-agent.md)
- [current-user-id](references/current-user-id.md)
- [embed-text](references/embed-text.md)
- [get-mfa-status](references/get-mfa-status.md)
- [list-mfa-recovery-requests](references/list-mfa-recovery-requests.md)
- [my-sign-in-methods](references/my-sign-in-methods.md)
- [rag-query](references/rag-query.md)
- [require-step-up](references/require-step-up.md)
- [sign-in-options](references/sign-in-options.md)
- [verify-email-password-required](references/verify-email-password-required.md)
- [approve-device](references/approve-device.md)
- [begin-mfa-reset-session](references/begin-mfa-reset-session.md)
- [cancel-mfa-reset](references/cancel-mfa-reset.md)
- [cancel-sign-up-handoff](references/cancel-sign-up-handoff.md)
- [check-password](references/check-password.md)
- [complete-mfa-challenge](references/complete-mfa-challenge.md)
- [complete-mfa-reset-totp](references/complete-mfa-reset-totp.md)
- [confirm-delete-account](references/confirm-delete-account.md)
- [confirm-totp-setup](references/confirm-totp-setup.md)
- [confirm-totp-setup-with-backup-codes](references/confirm-totp-setup-with-backup-codes.md)
- [create-api-key](references/create-api-key.md)
- [create-child-principal](references/create-child-principal.md)
- [create-org-api-key](references/create-org-api-key.md)
- [create-org-principal](references/create-org-principal.md)
- [create-principal](references/create-principal.md)
- [create-principal-from-preset](references/create-principal-from-preset.md)
- [delete-org-principal](references/delete-org-principal.md)
- [delete-principal](references/delete-principal.md)
- [delete-unverified-email](references/delete-unverified-email.md)
- [disable-email-mfa](references/disable-email-mfa.md)
- [disable-sms-mfa](references/disable-sms-mfa.md)
- [disable-totp](references/disable-totp.md)
- [disconnect-account](references/disconnect-account.md)
- [enable-email-mfa](references/enable-email-mfa.md)
- [enable-email-mfa-with-backup-codes](references/enable-email-mfa-with-backup-codes.md)
- [enable-sms-mfa](references/enable-sms-mfa.md)
- [enable-sms-mfa-with-backup-codes](references/enable-sms-mfa-with-backup-codes.md)
- [enable-totp](references/enable-totp.md)
- [ensure-auth-csrf](references/ensure-auth-csrf.md)
- [exchange-native-handoff](references/exchange-native-handoff.md)
- [extend-token-expires](references/extend-token-expires.md)
- [forget-trusted-device](references/forget-trusted-device.md)
- [forgot-password](references/forgot-password.md)
- [generate-backup-codes](references/generate-backup-codes.md)
- [link-identity](references/link-identity.md)
- [mint-access-token](references/mint-access-token.md)
- [mint-tenant-owner-handoff](references/mint-tenant-owner-handoff.md)
- [provision-bucket](references/provision-bucket.md)
- [refresh-access-token](references/refresh-access-token.md)
- [request-cross-origin-token](references/request-cross-origin-token.md)
- [request-device-approval](references/request-device-approval.md)
- [request-magic-link](references/request-magic-link.md)
- [request-mfa-reset](references/request-mfa-reset.md)
- [request-self-service-mfa-reset](references/request-self-service-mfa-reset.md)
- [reset-password](references/reset-password.md)
- [review-mfa-recovery-request](references/review-mfa-recovery-request.md)
- [revoke-api-key](references/revoke-api-key.md)
- [revoke-org-api-key](references/revoke-org-api-key.md)
- [revoke-session](references/revoke-session.md)
- [send-account-deletion-email](references/send-account-deletion-email.md)
- [send-mfa-challenge-code](references/send-mfa-challenge-code.md)
- [send-phone-verification-code](references/send-phone-verification-code.md)
- [send-sms-otp](references/send-sms-otp.md)
- [send-step-up-code](references/send-step-up-code.md)
- [send-verification-email](references/send-verification-email.md)
- [set-password](references/set-password.md)
- [set-primary-auth-method](references/set-primary-auth-method.md)
- [set-principal-entities](references/set-principal-entities.md)
- [set-principal-scope](references/set-principal-scope.md)
- [set-sign-in-method-lock](references/set-sign-in-method-lock.md)
- [sign-in](references/sign-in.md)
- [sign-in-cross-origin](references/sign-in-cross-origin.md)
- [sign-in-magic-link](references/sign-in-magic-link.md)
- [sign-in-sms-otp](references/sign-in-sms-otp.md)
- [sign-out](references/sign-out.md)
- [sign-up](references/sign-up.md)
- [sign-up-magic-link](references/sign-up-magic-link.md)
- [sign-up-sms](references/sign-up-sms.md)
- [start-mfa-reset-totp](references/start-mfa-reset-totp.md)
- [submit-mfa-recovery-request](references/submit-mfa-recovery-request.md)
- [trust-device](references/trust-device.md)
- [update-principal](references/update-principal.md)
- [verify-email](references/verify-email.md)
- [verify-email-handoff](references/verify-email-handoff.md)
- [verify-password](references/verify-password.md)
- [verify-phone](references/verify-phone.md)
- [verify-step-up-code](references/verify-step-up-code.md)
- [verify-step-up-proof](references/verify-step-up-proof.md)
- [verify-totp](references/verify-totp.md)

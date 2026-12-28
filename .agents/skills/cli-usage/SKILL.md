---
name: cli-usage
description: CLI tool (csdk) for the usage API — provides CRUD commands for 70 tables and 15 custom operations
---

# cli-usage

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

Use published API URLs unchanged; never infer a host or append `/graphql`. Use codegen’s `EndpointContext` in apps and send all object, bucket, and site file uploads to `storage`. See the [endpoint discovery, storage, and CORS rules](https://github.com/constructive-io/constructive/blob/main/.agents/skills/constructive-api-access/SKILL.md#endpoint-discovery-and-storage).

CLI tool (csdk) for the usage API — provides CRUD commands for 70 tables and 15 custom operations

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

# CRUD for any table (e.g. app-limit-cap)
csdk app-limit-cap list
csdk app-limit-cap get --id <value>
csdk app-limit-cap create --<field> <value>

# Non-interactive mode (skip all prompts, use flags only)
csdk --no-tty app-limit-cap list
```

## Examples

### Set up and query

```bash
csdk context create local --endpoint <graphql-endpoint>
csdk context use local
csdk auth set-token <token>
csdk app-limit-cap list
```

### Non-interactive mode (for scripts and CI)

```bash
csdk --no-tty app-limit-cap create --<field> <value>
```

## References

See the `references/` directory for detailed per-entity API documentation:

- [context](references/context.md)
- [auth](references/auth.md)
- [config](references/config.md)
- [app-limit-cap](references/app-limit-cap.md)
- [app-limit-caps-default](references/app-limit-caps-default.md)
- [app-limit](references/app-limit.md)
- [app-limit-credit-code](references/app-limit-credit-code.md)
- [app-limit-credit-code-item](references/app-limit-credit-code-item.md)
- [app-limit-credit](references/app-limit-credit.md)
- [app-limit-credit-redemption](references/app-limit-credit-redemption.md)
- [app-limit-default](references/app-limit-default.md)
- [app-limit-event](references/app-limit-event.md)
- [app-limit-warning](references/app-limit-warning.md)
- [billing-balance](references/billing-balance.md)
- [billing-customer](references/billing-customer.md)
- [billing-customer-overview-record](references/billing-customer-overview-record.md)
- [billing-dispute](references/billing-dispute.md)
- [billing-health](references/billing-health.md)
- [billing-invoice](references/billing-invoice.md)
- [billing-operation](references/billing-operation.md)
- [billing-payments-after-end-record](references/billing-payments-after-end-record.md)
- [billing-price](references/billing-price.md)
- [billing-product](references/billing-product.md)
- [billing-provider-state](references/billing-provider-state.md)
- [billing-refund](references/billing-refund.md)
- [billing-revenue-summary-record](references/billing-revenue-summary-record.md)
- [billing-revenue-trend-record](references/billing-revenue-trend-record.md)
- [billing-subscription](references/billing-subscription.md)
- [billing-usage-summary](references/billing-usage-summary.md)
- [compute-usage-log](references/compute-usage-log.md)
- [compute-usage-summary](references/compute-usage-summary.md)
- [credit-pack](references/credit-pack.md)
- [inference-price](references/inference-price.md)
- [inference-usage-log](references/inference-usage-log.md)
- [inference-usage-summary](references/inference-usage-summary.md)
- [ledger](references/ledger.md)
- [meter](references/meter.md)
- [meter-credit](references/meter-credit.md)
- [meter-default](references/meter-default.md)
- [meter-source](references/meter-source.md)
- [org-limit-aggregate](references/org-limit-aggregate.md)
- [org-limit-cap](references/org-limit-cap.md)
- [org-limit-caps-default](references/org-limit-caps-default.md)
- [org-limit](references/org-limit.md)
- [org-limit-credit](references/org-limit-credit.md)
- [org-limit-default](references/org-limit-default.md)
- [org-limit-event](references/org-limit-event.md)
- [org-limit-warning](references/org-limit-warning.md)
- [plan-cap](references/plan-cap.md)
- [plan](references/plan.md)
- [plan-limit](references/plan-limit.md)
- [plan-meter-limit](references/plan-meter-limit.md)
- [plan-pricing](references/plan-pricing.md)
- [plan-subscription](references/plan-subscription.md)
- [platform-compute-usage-log](references/platform-compute-usage-log.md)
- [platform-compute-usage-summary](references/platform-compute-usage-summary.md)
- [platform-db-query-stats-usage-log](references/platform-db-query-stats-usage-log.md)
- [platform-db-query-stats-usage-summary](references/platform-db-query-stats-usage-summary.md)
- [platform-db-table-stats-usage-log](references/platform-db-table-stats-usage-log.md)
- [platform-db-table-stats-usage-summary](references/platform-db-table-stats-usage-summary.md)
- [platform-inference-price](references/platform-inference-price.md)
- [platform-inference-usage-log](references/platform-inference-usage-log.md)
- [platform-inference-usage-summary](references/platform-inference-usage-summary.md)
- [platform-refusal-log](references/platform-refusal-log.md)
- [platform-refusal-usage-summary](references/platform-refusal-usage-summary.md)
- [platform-storage-usage-log](references/platform-storage-usage-log.md)
- [platform-storage-usage-summary](references/platform-storage-usage-summary.md)
- [platform-transfer-usage-log](references/platform-transfer-usage-log.md)
- [platform-transfer-usage-summary](references/platform-transfer-usage-summary.md)
- [storage-usage-log](references/storage-usage-log.md)
- [storage-usage-summary](references/storage-usage-summary.md)
- [transfer-usage-log](references/transfer-usage-log.md)
- [transfer-usage-summary](references/transfer-usage-summary.md)
- [billing-account-status](references/billing-account-status.md)
- [billing-usage-sync-status](references/billing-usage-sync-status.md)
- [capture-app-limit-defaults](references/capture-app-limit-defaults.md)
- [capture-org-limit-defaults](references/capture-org-limit-defaults.md)
- [embed-text](references/embed-text.md)
- [rag-query](references/rag-query.md)
- [grant-billing-credits](references/grant-billing-credits.md)
- [provision-bucket](references/provision-bucket.md)
- [seed-app-limit-caps-defaults](references/seed-app-limit-caps-defaults.md)
- [seed-app-limit-defaults](references/seed-app-limit-defaults.md)
- [seed-meter-defaults](references/seed-meter-defaults.md)
- [seed-org-limit-caps-defaults](references/seed-org-limit-caps-defaults.md)
- [seed-org-limit-defaults](references/seed-org-limit-defaults.md)
- [seed-plan](references/seed-plan.md)
- [set-billing-overflow](references/set-billing-overflow.md)

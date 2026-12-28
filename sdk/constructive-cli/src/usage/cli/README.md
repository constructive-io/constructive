# csdk CLI

<p align="center" width="100%">
  <img height="120" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

## Setup

```bash
# Create a context pointing at your GraphQL endpoint
csdk context create production --endpoint <graphql-endpoint>

# Set the active context
csdk context use production

# Authenticate
csdk auth set-token <your-token>
```

## Commands

| Command | Description |
|---------|-------------|
| `context` | Manage API contexts (endpoints) |
| `auth` | Manage authentication tokens |
| `config` | Manage config key-value store (per-context) |
| `app-limit-cap` | appLimitCap CRUD operations |
| `app-limit-caps-default` | appLimitCapsDefault CRUD operations |
| `app-limit` | appLimit CRUD operations |
| `app-limit-credit-code` | appLimitCreditCode CRUD operations |
| `app-limit-credit-code-item` | appLimitCreditCodeItem CRUD operations |
| `app-limit-credit` | appLimitCredit CRUD operations |
| `app-limit-credit-redemption` | appLimitCreditRedemption CRUD operations |
| `app-limit-default` | appLimitDefault CRUD operations |
| `app-limit-event` | appLimitEvent CRUD operations |
| `app-limit-warning` | appLimitWarning CRUD operations |
| `billing-balance` | billingBalance CRUD operations |
| `billing-customer` | billingCustomer CRUD operations |
| `billing-customer-overview-record` | billingCustomerOverviewRecord CRUD operations |
| `billing-dispute` | billingDispute CRUD operations |
| `billing-health` | billingHealth CRUD operations |
| `billing-invoice` | billingInvoice CRUD operations |
| `billing-operation` | billingOperation CRUD operations |
| `billing-payments-after-end-record` | billingPaymentsAfterEndRecord CRUD operations |
| `billing-price` | billingPrice CRUD operations |
| `billing-product` | billingProduct CRUD operations |
| `billing-provider-state` | billingProviderState CRUD operations |
| `billing-refund` | billingRefund CRUD operations |
| `billing-revenue-summary-record` | billingRevenueSummaryRecord CRUD operations |
| `billing-revenue-trend-record` | billingRevenueTrendRecord CRUD operations |
| `billing-subscription` | billingSubscription CRUD operations |
| `billing-usage-summary` | billingUsageSummary CRUD operations |
| `compute-usage-log` | computeUsageLog CRUD operations |
| `compute-usage-summary` | computeUsageSummary CRUD operations |
| `credit-pack` | creditPack CRUD operations |
| `inference-price` | inferencePrice CRUD operations |
| `inference-usage-log` | inferenceUsageLog CRUD operations |
| `inference-usage-summary` | inferenceUsageSummary CRUD operations |
| `ledger` | ledger CRUD operations |
| `meter` | meter CRUD operations |
| `meter-credit` | meterCredit CRUD operations |
| `meter-default` | meterDefault CRUD operations |
| `meter-source` | meterSource CRUD operations |
| `org-limit-aggregate` | orgLimitAggregate CRUD operations |
| `org-limit-cap` | orgLimitCap CRUD operations |
| `org-limit-caps-default` | orgLimitCapsDefault CRUD operations |
| `org-limit` | orgLimit CRUD operations |
| `org-limit-credit` | orgLimitCredit CRUD operations |
| `org-limit-default` | orgLimitDefault CRUD operations |
| `org-limit-event` | orgLimitEvent CRUD operations |
| `org-limit-warning` | orgLimitWarning CRUD operations |
| `plan-cap` | planCap CRUD operations |
| `plan` | plan CRUD operations |
| `plan-limit` | planLimit CRUD operations |
| `plan-meter-limit` | planMeterLimit CRUD operations |
| `plan-pricing` | planPricing CRUD operations |
| `plan-subscription` | planSubscription CRUD operations |
| `platform-compute-usage-log` | platformComputeUsageLog CRUD operations |
| `platform-compute-usage-summary` | platformComputeUsageSummary CRUD operations |
| `platform-db-query-stats-usage-log` | platformDbQueryStatsUsageLog CRUD operations |
| `platform-db-query-stats-usage-summary` | platformDbQueryStatsUsageSummary CRUD operations |
| `platform-db-table-stats-usage-log` | platformDbTableStatsUsageLog CRUD operations |
| `platform-db-table-stats-usage-summary` | platformDbTableStatsUsageSummary CRUD operations |
| `platform-inference-price` | platformInferencePrice CRUD operations |
| `platform-inference-usage-log` | platformInferenceUsageLog CRUD operations |
| `platform-inference-usage-summary` | platformInferenceUsageSummary CRUD operations |
| `platform-refusal-log` | platformRefusalLog CRUD operations |
| `platform-refusal-usage-summary` | platformRefusalUsageSummary CRUD operations |
| `platform-storage-usage-log` | platformStorageUsageLog CRUD operations |
| `platform-storage-usage-summary` | platformStorageUsageSummary CRUD operations |
| `platform-transfer-usage-log` | platformTransferUsageLog CRUD operations |
| `platform-transfer-usage-summary` | platformTransferUsageSummary CRUD operations |
| `storage-usage-log` | storageUsageLog CRUD operations |
| `storage-usage-summary` | storageUsageSummary CRUD operations |
| `transfer-usage-log` | transferUsageLog CRUD operations |
| `transfer-usage-summary` | transferUsageSummary CRUD operations |
| `billing-account-status` | billingAccountStatus |
| `billing-usage-sync-status` | billingUsageSyncStatus |
| `capture-app-limit-defaults` | captureAppLimitDefaults |
| `capture-org-limit-defaults` | captureOrgLimitDefaults |
| `embed-text` | Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector. |
| `rag-query` | RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured. |
| `grant-billing-credits` | grantBillingCredits |
| `provision-bucket` | Reconcile an S3 bucket for a logical bucket in the database.
Records the request on the bucket row via RLS; the bucket's job
trigger then enqueues the same storage:provision_bucket job used on
INSERT, and repeated requests collapse into one pending job. This is
idempotent for an already-reconciled bucket; failures become GraphQL
errors. |
| `seed-app-limit-caps-defaults` | seedAppLimitCapsDefaults |
| `seed-app-limit-defaults` | seedAppLimitDefaults |
| `seed-meter-defaults` | seedMeterDefaults |
| `seed-org-limit-caps-defaults` | seedOrgLimitCapsDefaults |
| `seed-org-limit-defaults` | seedOrgLimitDefaults |
| `seed-plan` | seedPlan |
| `set-billing-overflow` | setBillingOverflow |

## Infrastructure Commands

### `context`

Manage named API contexts (kubectl-style).

| Subcommand | Description |
|------------|-------------|
| `create <name> --endpoint <url>` | Create a new context |
| `list` | List all contexts |
| `use <name>` | Set the active context |
| `current` | Show current context |
| `delete <name>` | Delete a context |

Configuration is stored at `~/.csdk/config/`.

### `auth`

Manage authentication tokens per context.

| Subcommand | Description |
|------------|-------------|
| `set-token <token>` | Store bearer token for current context |
| `status` | Show auth status across all contexts |
| `logout` | Remove credentials for current context |

### `config`

Manage per-context key-value configuration variables.

| Subcommand | Description |
|------------|-------------|
| `get <key>` | Get a config value |
| `set <key> <value>` | Set a config value |
| `list` | List all config values |
| `delete <key>` | Delete a config value |

Variables are scoped to the active context and stored at `~/.csdk/config/`.

## Table Commands

### `app-limit-cap`

CRUD operations for AppLimitCap records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all appLimitCap records |
| `find-first` | Find first matching appLimitCap record |
| `get` | Get a appLimitCap by id |
| `create` | Create a new appLimitCap |
| `update` | Update an existing appLimitCap |
| `delete` | Delete a appLimitCap |

**Fields:**

| Field | Type |
|-------|------|
| `entityId` | UUID |
| `id` | UUID |
| `max` | BigInt |
| `name` | String |

**Required create fields:** `entityId`, `name`
**Optional create fields (backend defaults):** `max`

### `app-limit-caps-default`

CRUD operations for AppLimitCapsDefault records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all appLimitCapsDefault records |
| `find-first` | Find first matching appLimitCapsDefault record |
| `get` | Get a appLimitCapsDefault by id |
| `create` | Create a new appLimitCapsDefault |
| `update` | Update an existing appLimitCapsDefault |
| `delete` | Delete a appLimitCapsDefault |

**Fields:**

| Field | Type |
|-------|------|
| `id` | UUID |
| `max` | BigInt |
| `name` | String |

**Required create fields:** `name`
**Optional create fields (backend defaults):** `max`

### `app-limit`

CRUD operations for AppLimit records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all appLimit records |
| `find-first` | Find first matching appLimit record |
| `get` | Get a appLimit by id |
| `create` | Create a new appLimit |
| `update` | Update an existing appLimit |
| `delete` | Delete a appLimit |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `entityType` | String |
| `id` | UUID |
| `max` | BigInt |
| `name` | String |
| `num` | BigInt |
| `organizationId` | UUID |
| `periodCredits` | BigInt |
| `planMax` | BigInt |
| `purchasedCredits` | BigInt |
| `softMax` | BigInt |
| `windowDuration` | Interval |
| `windowStart` | Datetime |

**Required create fields:** `actorId`
**Optional create fields (backend defaults):** `entityType`, `max`, `name`, `num`, `organizationId`, `periodCredits`, `planMax`, `purchasedCredits`, `softMax`, `windowDuration`, `windowStart`

### `app-limit-credit-code`

CRUD operations for AppLimitCreditCode records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all appLimitCreditCode records |
| `find-first` | Find first matching appLimitCreditCode record |
| `get` | Get a appLimitCreditCode by id |
| `create` | Create a new appLimitCreditCode |
| `update` | Update an existing appLimitCreditCode |
| `delete` | Delete a appLimitCreditCode |

**Fields:**

| Field | Type |
|-------|------|
| `code` | String |
| `currentRedemptions` | Int |
| `expiresAt` | Datetime |
| `id` | UUID |
| `maxRedemptions` | Int |

**Required create fields:** `code`
**Optional create fields (backend defaults):** `currentRedemptions`, `expiresAt`, `maxRedemptions`

### `app-limit-credit-code-item`

CRUD operations for AppLimitCreditCodeItem records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all appLimitCreditCodeItem records |
| `find-first` | Find first matching appLimitCreditCodeItem record |
| `get` | Get a appLimitCreditCodeItem by id |
| `create` | Create a new appLimitCreditCodeItem |
| `update` | Update an existing appLimitCreditCodeItem |
| `delete` | Delete a appLimitCreditCodeItem |

**Fields:**

| Field | Type |
|-------|------|
| `amount` | BigInt |
| `creditCodeId` | UUID |
| `creditType` | String |
| `defaultLimitId` | UUID |
| `id` | UUID |

**Required create fields:** `amount`, `creditCodeId`, `defaultLimitId`
**Optional create fields (backend defaults):** `creditType`

### `app-limit-credit`

CRUD operations for AppLimitCredit records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all appLimitCredit records |
| `find-first` | Find first matching appLimitCredit record |
| `get` | Get a appLimitCredit by id |
| `create` | Create a new appLimitCredit |
| `update` | Update an existing appLimitCredit |
| `delete` | Delete a appLimitCredit |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `amount` | BigInt |
| `creditType` | String |
| `defaultLimitId` | UUID |
| `id` | UUID |
| `reason` | String |

**Required create fields:** `amount`, `defaultLimitId`
**Optional create fields (backend defaults):** `actorId`, `creditType`, `reason`

### `app-limit-credit-redemption`

CRUD operations for AppLimitCreditRedemption records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all appLimitCreditRedemption records |
| `find-first` | Find first matching appLimitCreditRedemption record |
| `get` | Get a appLimitCreditRedemption by id |
| `create` | Create a new appLimitCreditRedemption |
| `update` | Update an existing appLimitCreditRedemption |
| `delete` | Delete a appLimitCreditRedemption |

**Fields:**

| Field | Type |
|-------|------|
| `creditCodeId` | UUID |
| `entityId` | UUID |
| `entityType` | String |
| `id` | UUID |
| `organizationId` | UUID |

**Required create fields:** `creditCodeId`, `entityId`
**Optional create fields (backend defaults):** `entityType`, `organizationId`

### `app-limit-default`

CRUD operations for AppLimitDefault records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all appLimitDefault records |
| `find-first` | Find first matching appLimitDefault record |
| `get` | Get a appLimitDefault by id |
| `create` | Create a new appLimitDefault |
| `update` | Update an existing appLimitDefault |
| `delete` | Delete a appLimitDefault |

**Fields:**

| Field | Type |
|-------|------|
| `id` | UUID |
| `max` | BigInt |
| `name` | String |
| `softMax` | BigInt |

**Required create fields:** `name`
**Optional create fields (backend defaults):** `max`, `softMax`

### `app-limit-event`

CRUD operations for AppLimitEvent records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all appLimitEvent records |
| `find-first` | Find first matching appLimitEvent record |
| `get` | Get a appLimitEvent by id |
| `create` | Create a new appLimitEvent |
| `update` | Update an existing appLimitEvent |
| `delete` | Delete a appLimitEvent |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `createdAt` | Datetime |
| `delta` | BigInt |
| `entityId` | UUID |
| `entityType` | String |
| `eventType` | String |
| `id` | UUID |
| `maxAtEvent` | BigInt |
| `name` | String |
| `numAfter` | BigInt |
| `numBefore` | BigInt |
| `organizationId` | UUID |
| `reason` | String |

**Optional create fields (backend defaults):** `actorId`, `delta`, `entityId`, `entityType`, `eventType`, `maxAtEvent`, `name`, `numAfter`, `numBefore`, `organizationId`, `reason`

### `app-limit-warning`

CRUD operations for AppLimitWarning records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all appLimitWarning records |
| `find-first` | Find first matching appLimitWarning record |
| `get` | Get a appLimitWarning by id |
| `create` | Create a new appLimitWarning |
| `update` | Update an existing appLimitWarning |
| `delete` | Delete a appLimitWarning |

**Fields:**

| Field | Type |
|-------|------|
| `id` | UUID |
| `name` | String |
| `taskIdentifier` | String |
| `thresholdValue` | BigInt |
| `warningType` | String |

**Required create fields:** `name`, `taskIdentifier`, `thresholdValue`, `warningType`

### `billing-balance`

CRUD operations for BillingBalance records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingBalance records |
| `find-first` | Find first matching billingBalance record |
| `get` | Get a billingBalance by id |
| `update` | Update an existing billingBalance |
| `delete` | Delete a billingBalance |

**Fields:**

| Field | Type |
|-------|------|
| `allowOverflow` | Boolean |
| `currentUsage` | BigFloat |
| `effectiveLimit` | BigFloat |
| `entityId` | UUID |
| `id` | UUID |
| `meterSlug` | String |
| `monthlySpendLimit` | BigFloat |
| `monthlySpendUsed` | BigFloat |
| `nextExpiresAt` | Datetime |
| `periodCredits` | BigFloat |
| `periodStart` | Datetime |
| `planLimit` | BigFloat |
| `purchasedCredits` | BigFloat |
| `rolloverCredits` | BigFloat |
| `spendPeriodStart` | Datetime |

**Required create fields:** `allowOverflow`, `currentUsage`, `effectiveLimit`, `entityId`, `meterSlug`, `monthlySpendLimit`, `monthlySpendUsed`, `nextExpiresAt`, `periodCredits`, `periodStart`, `planLimit`, `purchasedCredits`, `rolloverCredits`, `spendPeriodStart`

### `billing-customer`

CRUD operations for BillingCustomer records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingCustomer records |
| `find-first` | Find first matching billingCustomer record |
| `get` | Get a billingCustomer by id |
| `update` | Update an existing billingCustomer |
| `delete` | Delete a billingCustomer |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `entityId` | UUID |
| `externalCustomerId` | String |
| `id` | UUID |
| `metadata` | JSON |
| `provider` | String |
| `updatedAt` | Datetime |

**Required create fields:** `entityId`, `externalCustomerId`, `metadata`, `provider`

### `billing-customer-overview-record`

CRUD operations for BillingCustomerOverviewRecord records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingCustomerOverviewRecord records |
| `find-first` | Find first matching billingCustomerOverviewRecord record |
| `get` | Get a billingCustomerOverviewRecord by id |
| `update` | Update an existing billingCustomerOverviewRecord |
| `delete` | Delete a billingCustomerOverviewRecord |

**Fields:**

| Field | Type |
|-------|------|
| `customerSince` | Datetime |
| `entityId` | UUID |
| `externalCustomerId` | String |
| `lifecycle` | String |
| `live` | Boolean |
| `planId` | UUID |
| `planStartedAt` | Datetime |
| `reviewReason` | String |
| `scheduledEffectiveAt` | Datetime |
| `scheduledPlanPricingId` | UUID |
| `scheduledState` | String |
| `usagePeak` | BigFloat |

**Required create fields:** `customerSince`, `entityId`, `externalCustomerId`, `lifecycle`, `live`, `planId`, `planStartedAt`, `reviewReason`, `scheduledEffectiveAt`, `scheduledPlanPricingId`, `scheduledState`, `usagePeak`

### `billing-dispute`

CRUD operations for BillingDispute records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingDispute records |
| `find-first` | Find first matching billingDispute record |
| `get` | Get a billingDispute by id |
| `update` | Update an existing billingDispute |
| `delete` | Delete a billingDispute |

**Fields:**

| Field | Type |
|-------|------|
| `amount` | BigInt |
| `closedAt` | Datetime |
| `createdAt` | Datetime |
| `creditAmount` | BigInt |
| `creditsReversed` | Boolean |
| `currency` | String |
| `entityId` | UUID |
| `evidenceDueBy` | Datetime |
| `externalChargeId` | String |
| `externalDisputeId` | String |
| `id` | UUID |
| `metadata` | JSON |
| `meterSlug` | String |
| `openedAt` | Datetime |
| `provider` | String |
| `reason` | String |
| `status` | String |
| `updatedAt` | Datetime |

**Required create fields:** `amount`, `closedAt`, `creditAmount`, `creditsReversed`, `currency`, `entityId`, `evidenceDueBy`, `externalChargeId`, `externalDisputeId`, `metadata`, `meterSlug`, `openedAt`, `provider`, `reason`, `status`

### `billing-health`

CRUD operations for BillingHealth records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingHealth records |
| `find-first` | Find first matching billingHealth record |
| `get` | Get a billingHealth by id |
| `update` | Update an existing billingHealth |
| `delete` | Delete a billingHealth |

**Fields:**

| Field | Type |
|-------|------|
| `checkedAt` | Datetime |
| `checks` | JSON |
| `databaseId` | UUID |
| `id` | UUID |
| `nextStep` | String |
| `ready` | Boolean |

**Required create fields:** `checkedAt`, `checks`, `databaseId`, `nextStep`, `ready`

### `billing-invoice`

CRUD operations for BillingInvoice records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingInvoice records |
| `find-first` | Find first matching billingInvoice record |
| `get` | Get a billingInvoice by id |
| `update` | Update an existing billingInvoice |
| `delete` | Delete a billingInvoice |

**Fields:**

| Field | Type |
|-------|------|
| `amountDue` | BigInt |
| `amountPaid` | BigInt |
| `billingReason` | String |
| `createdAt` | Datetime |
| `currency` | String |
| `entityId` | UUID |
| `externalCustomerId` | String |
| `externalInvoiceId` | String |
| `externalSubscriptionId` | String |
| `hostedInvoiceUrl` | String |
| `id` | UUID |
| `invoicePdf` | String |
| `metadata` | JSON |
| `paidAt` | Datetime |
| `periodEnd` | Datetime |
| `periodStart` | Datetime |
| `provider` | String |
| `status` | String |
| `updatedAt` | Datetime |
| `voidedAt` | Datetime |

**Required create fields:** `amountDue`, `amountPaid`, `billingReason`, `currency`, `entityId`, `externalCustomerId`, `externalInvoiceId`, `externalSubscriptionId`, `hostedInvoiceUrl`, `invoicePdf`, `metadata`, `paidAt`, `periodEnd`, `periodStart`, `provider`, `status`, `voidedAt`

### `billing-operation`

CRUD operations for BillingOperation records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingOperation records |
| `find-first` | Find first matching billingOperation record |
| `get` | Get a billingOperation by id |
| `update` | Update an existing billingOperation |
| `delete` | Delete a billingOperation |

**Fields:**

| Field | Type |
|-------|------|
| `action` | String |
| `createdAt` | Datetime |
| `createdBy` | UUID |
| `deadlineAt` | Datetime |
| `entityId` | UUID |
| `errorCode` | String |
| `id` | UUID |
| `providerReference` | String |
| `retryable` | Boolean |
| `state` | String |
| `updatedAt` | Datetime |

**Required create fields:** `action`, `createdBy`, `deadlineAt`, `entityId`, `errorCode`, `providerReference`, `retryable`, `state`

### `billing-payments-after-end-record`

CRUD operations for BillingPaymentsAfterEndRecord records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingPaymentsAfterEndRecord records |
| `find-first` | Find first matching billingPaymentsAfterEndRecord record |
| `get` | Get a billingPaymentsAfterEndRecord by id |
| `update` | Update an existing billingPaymentsAfterEndRecord |
| `delete` | Delete a billingPaymentsAfterEndRecord |

**Fields:**

| Field | Type |
|-------|------|
| `amountPaid` | BigInt |
| `currency` | String |
| `endedAt` | Datetime |
| `entityId` | UUID |
| `externalInvoiceId` | String |
| `externalSubscriptionId` | String |
| `hostedInvoiceUrl` | String |
| `paidAt` | Datetime |

**Required create fields:** `amountPaid`, `currency`, `endedAt`, `entityId`, `externalInvoiceId`, `externalSubscriptionId`, `hostedInvoiceUrl`, `paidAt`

### `billing-price`

CRUD operations for BillingPrice records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingPrice records |
| `find-first` | Find first matching billingPrice record |
| `get` | Get a billingPrice by id |
| `update` | Update an existing billingPrice |
| `delete` | Delete a billingPrice |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `externalPriceId` | String |
| `id` | UUID |
| `metadata` | JSON |
| `provider` | String |
| `resourceId` | UUID |

**Required create fields:** `externalPriceId`, `metadata`, `provider`, `resourceId`

### `billing-product`

CRUD operations for BillingProduct records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingProduct records |
| `find-first` | Find first matching billingProduct record |
| `get` | Get a billingProduct by id |
| `update` | Update an existing billingProduct |
| `delete` | Delete a billingProduct |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `externalProductId` | String |
| `id` | UUID |
| `metadata` | JSON |
| `provider` | String |
| `resourceId` | UUID |

**Required create fields:** `externalProductId`, `metadata`, `provider`, `resourceId`

### `billing-provider-state`

CRUD operations for BillingProviderState records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingProviderState records |
| `find-first` | Find first matching billingProviderState record |
| `get` | Get a billingProviderState by id |
| `update` | Update an existing billingProviderState |
| `delete` | Delete a billingProviderState |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `entityId` | UUID |
| `externalSubscriptionId` | String |
| `graceDeadlineAt` | Datetime |
| `id` | UUID |
| `lastCheckedAt` | Datetime |
| `lastProviderEventAt` | Datetime |
| `lifecycle` | String |
| `pastDueSince` | Datetime |
| `providerStatus` | String |
| `reviewReason` | String |
| `scheduledEffectiveAt` | Datetime |
| `scheduledPlanPricingId` | UUID |
| `scheduledState` | String |
| `updatedAt` | Datetime |

**Required create fields:** `entityId`, `externalSubscriptionId`, `graceDeadlineAt`, `lastCheckedAt`, `lastProviderEventAt`, `lifecycle`, `pastDueSince`, `providerStatus`, `reviewReason`, `scheduledEffectiveAt`, `scheduledPlanPricingId`, `scheduledState`

### `billing-refund`

CRUD operations for BillingRefund records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingRefund records |
| `find-first` | Find first matching billingRefund record |
| `get` | Get a billingRefund by id |
| `update` | Update an existing billingRefund |
| `delete` | Delete a billingRefund |

**Fields:**

| Field | Type |
|-------|------|
| `amount` | BigInt |
| `createdAt` | Datetime |
| `creditAmount` | BigInt |
| `currency` | String |
| `entityId` | UUID |
| `externalChargeId` | String |
| `externalRefundId` | String |
| `id` | UUID |
| `metadata` | JSON |
| `meterSlug` | String |
| `provider` | String |
| `reason` | String |
| `status` | String |

**Required create fields:** `amount`, `creditAmount`, `currency`, `entityId`, `externalChargeId`, `externalRefundId`, `metadata`, `meterSlug`, `provider`, `reason`, `status`

### `billing-revenue-summary-record`

CRUD operations for BillingRevenueSummaryRecord records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingRevenueSummaryRecord records |
| `find-first` | Find first matching billingRevenueSummaryRecord record |
| `get` | Get a billingRevenueSummaryRecord by id |
| `update` | Update an existing billingRevenueSummaryRecord |
| `delete` | Delete a billingRevenueSummaryRecord |

**Fields:**

| Field | Type |
|-------|------|
| `currency` | String |
| `customers` | BigInt |
| `lifecycle` | String |
| `mrrMinor` | BigInt |
| `paying` | BigInt |
| `planId` | UUID |

**Required create fields:** `currency`, `customers`, `lifecycle`, `mrrMinor`, `paying`, `planId`

### `billing-revenue-trend-record`

CRUD operations for BillingRevenueTrendRecord records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingRevenueTrendRecord records |
| `find-first` | Find first matching billingRevenueTrendRecord record |
| `get` | Get a billingRevenueTrendRecord by id |
| `update` | Update an existing billingRevenueTrendRecord |
| `delete` | Delete a billingRevenueTrendRecord |

**Fields:**

| Field | Type |
|-------|------|
| `amountMinor` | BigInt |
| `currency` | String |
| `month` | String |

**Required create fields:** `amountMinor`, `currency`, `month`

### `billing-subscription`

CRUD operations for BillingSubscription records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingSubscription records |
| `find-first` | Find first matching billingSubscription record |
| `get` | Get a billingSubscription by id |
| `update` | Update an existing billingSubscription |
| `delete` | Delete a billingSubscription |

**Fields:**

| Field | Type |
|-------|------|
| `cancelAt` | Datetime |
| `createdAt` | Datetime |
| `currentPeriodEnd` | Datetime |
| `currentPeriodStart` | Datetime |
| `entityId` | UUID |
| `externalSubscriptionId` | String |
| `externalSubscriptionItemId` | String |
| `id` | UUID |
| `metadata` | JSON |
| `provider` | String |
| `resourceId` | UUID |
| `status` | String |
| `updatedAt` | Datetime |

**Required create fields:** `cancelAt`, `currentPeriodEnd`, `currentPeriodStart`, `entityId`, `externalSubscriptionId`, `externalSubscriptionItemId`, `metadata`, `provider`, `resourceId`, `status`

### `billing-usage-summary`

CRUD operations for BillingUsageSummary records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all billingUsageSummary records |
| `find-first` | Find first matching billingUsageSummary record |
| `get` | Get a billingUsageSummary by id |
| `create` | Create a new billingUsageSummary |
| `update` | Update an existing billingUsageSummary |
| `delete` | Delete a billingUsageSummary |

**Fields:**

| Field | Type |
|-------|------|
| `creditsConsumed` | BigFloat |
| `entityId` | UUID |
| `entityType` | String |
| `id` | UUID |
| `meterSlug` | String |
| `organizationId` | UUID |
| `overageUnits` | BigFloat |
| `periodEnd` | Datetime |
| `periodStart` | Datetime |
| `planLimit` | BigFloat |
| `quantityUsed` | BigFloat |

**Required create fields:** `entityId`, `meterSlug`, `periodEnd`, `periodStart`
**Optional create fields (backend defaults):** `creditsConsumed`, `entityType`, `organizationId`, `overageUnits`, `planLimit`, `quantityUsed`

### `compute-usage-log`

CRUD operations for ComputeUsageLog records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all computeUsageLog records |
| `find-first` | Find first matching computeUsageLog record |
| `get` | Get a computeUsageLog by id |
| `create` | Create a new computeUsageLog |
| `update` | Update an existing computeUsageLog |
| `delete` | Delete a computeUsageLog |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `completedAt` | Datetime |
| `databaseId` | UUID |
| `durationMs` | Int |
| `entityId` | UUID |
| `entityType` | String |
| `error` | String |
| `id` | UUID |
| `invocationId` | UUID |
| `jobId` | BigInt |
| `metadata` | JSON |
| `namespaceId` | UUID |
| `organizationId` | UUID |
| `principalId` | UUID |
| `status` | String |
| `taskIdentifier` | String |

**Required create fields:** `durationMs`, `status`, `taskIdentifier`
**Optional create fields (backend defaults):** `actorId`, `completedAt`, `databaseId`, `entityId`, `entityType`, `error`, `invocationId`, `jobId`, `metadata`, `namespaceId`, `organizationId`, `principalId`

### `compute-usage-summary`

CRUD operations for ComputeUsageSummary records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all computeUsageSummary records |
| `find-first` | Find first matching computeUsageSummary record |
| `get` | Get a computeUsageSummary by id |
| `create` | Create a new computeUsageSummary |
| `update` | Update an existing computeUsageSummary |
| `delete` | Delete a computeUsageSummary |

**Fields:**

| Field | Type |
|-------|------|
| `databaseId` | UUID |
| `date` | Date |
| `entityId` | UUID |
| `entityType` | String |
| `failed` | BigInt |
| `id` | UUID |
| `invocationCalls` | BigInt |
| `maxDurationMs` | Int |
| `minDurationMs` | Int |
| `namespaceId` | UUID |
| `organizationId` | UUID |
| `successful` | BigInt |
| `taskIdentifier` | String |
| `totalCalls` | BigInt |
| `totalDurationMs` | BigInt |
| `totalStorageBytes` | BigInt |

**Required create fields:** `databaseId`, `date`, `taskIdentifier`
**Optional create fields (backend defaults):** `entityId`, `entityType`, `failed`, `invocationCalls`, `maxDurationMs`, `minDurationMs`, `namespaceId`, `organizationId`, `successful`, `totalCalls`, `totalDurationMs`, `totalStorageBytes`

### `credit-pack`

CRUD operations for CreditPack records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all creditPack records |
| `find-first` | Find first matching creditPack record |
| `get` | Get a creditPack by id |
| `create` | Create a new creditPack |
| `update` | Update an existing creditPack |
| `delete` | Delete a creditPack |

**Fields:**

| Field | Type |
|-------|------|
| `amount` | BigInt |
| `createdAt` | Datetime |
| `creditType` | String |
| `currency` | String |
| `description` | String |
| `displayName` | String |
| `expiresAfter` | Interval |
| `id` | UUID |
| `isActive` | Boolean |
| `meterId` | UUID |
| `price` | BigInt |
| `slug` | String |
| `updatedAt` | Datetime |

**Required create fields:** `amount`, `displayName`, `meterId`, `price`, `slug`
**Optional create fields (backend defaults):** `creditType`, `currency`, `description`, `expiresAfter`, `isActive`

### `inference-price`

CRUD operations for InferencePrice records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all inferencePrice records |
| `find-first` | Find first matching inferencePrice record |
| `get` | Get a inferencePrice by id |
| `create` | Create a new inferencePrice |
| `update` | Update an existing inferencePrice |
| `delete` | Delete a inferencePrice |

**Fields:**

| Field | Type |
|-------|------|
| `cacheReadPerMillion` | BigFloat |
| `cacheWritePerMillion` | BigFloat |
| `createdAt` | Datetime |
| `currency` | String |
| `effectiveFrom` | Datetime |
| `effectiveTo` | Datetime |
| `id` | UUID |
| `inputPerMillion` | BigFloat |
| `metadata` | JSON |
| `model` | String |
| `outputPerMillion` | BigFloat |
| `provider` | String |
| `updatedAt` | Datetime |

**Required create fields:** `inputPerMillion`, `model`, `outputPerMillion`, `provider`
**Optional create fields (backend defaults):** `cacheReadPerMillion`, `cacheWritePerMillion`, `currency`, `effectiveFrom`, `effectiveTo`, `metadata`

### `inference-usage-log`

CRUD operations for InferenceUsageLog records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all inferenceUsageLog records |
| `find-first` | Find first matching inferenceUsageLog record |
| `get` | Get a inferenceUsageLog by id |
| `create` | Create a new inferenceUsageLog |
| `update` | Update an existing inferenceUsageLog |
| `delete` | Delete a inferenceUsageLog |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `attempt` | Int |
| `cacheReadTokens` | BigInt |
| `cacheWriteTokens` | BigInt |
| `chunksRetrieved` | Int |
| `cost` | BigFloat |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `embeddingLatencyMs` | Int |
| `embeddingModel` | String |
| `entityId` | UUID |
| `entityType` | String |
| `errorType` | String |
| `id` | UUID |
| `inputTokens` | BigInt |
| `invocationId` | UUID |
| `jobId` | BigInt |
| `latencyMs` | Int |
| `metadata` | JSON |
| `model` | String |
| `operation` | String |
| `organizationId` | UUID |
| `outputTokens` | BigInt |
| `priceId` | UUID |
| `principalId` | UUID |
| `provider` | String |
| `ragEnabled` | Boolean |
| `rawUsage` | JSON |
| `requestId` | UUID |
| `runId` | UUID |
| `service` | String |
| `status` | String |
| `totalTokens` | BigInt |

**Required create fields:** `model`, `operation`, `service`
**Optional create fields (backend defaults):** `actorId`, `attempt`, `cacheReadTokens`, `cacheWriteTokens`, `chunksRetrieved`, `cost`, `databaseId`, `embeddingLatencyMs`, `embeddingModel`, `entityId`, `entityType`, `errorType`, `inputTokens`, `invocationId`, `jobId`, `latencyMs`, `metadata`, `organizationId`, `outputTokens`, `priceId`, `principalId`, `provider`, `ragEnabled`, `rawUsage`, `requestId`, `runId`, `status`, `totalTokens`

### `inference-usage-summary`

CRUD operations for InferenceUsageSummary records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all inferenceUsageSummary records |
| `find-first` | Find first matching inferenceUsageSummary record |
| `get` | Get a inferenceUsageSummary by id |
| `create` | Create a new inferenceUsageSummary |
| `update` | Update an existing inferenceUsageSummary |
| `delete` | Delete a inferenceUsageSummary |

**Fields:**

| Field | Type |
|-------|------|
| `databaseId` | UUID |
| `date` | Date |
| `entityId` | UUID |
| `entityType` | String |
| `id` | UUID |
| `model` | String |
| `operation` | String |
| `organizationId` | UUID |
| `requestCount` | BigInt |
| `service` | String |
| `totalLatencyMs` | BigInt |
| `totalTokens` | BigInt |

**Required create fields:** `databaseId`, `date`, `model`, `operation`, `service`
**Optional create fields (backend defaults):** `entityId`, `entityType`, `organizationId`, `requestCount`, `totalLatencyMs`, `totalTokens`

### `ledger`

CRUD operations for Ledger records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all ledger records |
| `find-first` | Find first matching ledger record |
| `get` | Get a ledger by id |
| `create` | Create a new ledger |
| `update` | Update an existing ledger |
| `delete` | Delete a ledger |

**Fields:**

| Field | Type |
|-------|------|
| `createdAt` | Datetime |
| `delta` | BigFloat |
| `entityId` | UUID |
| `entityType` | String |
| `entryType` | String |
| `id` | UUID |
| `idempotencyKey` | String |
| `ledgerClass` | String |
| `metadata` | JSON |
| `meterSlug` | String |
| `organizationId` | UUID |
| `sourceId` | String |
| `sourceType` | String |
| `usageAfter` | BigFloat |

**Required create fields:** `delta`, `entityId`, `meterSlug`, `usageAfter`
**Optional create fields (backend defaults):** `entityType`, `entryType`, `idempotencyKey`, `ledgerClass`, `metadata`, `organizationId`, `sourceId`, `sourceType`

### `meter`

CRUD operations for Meter records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all meter records |
| `find-first` | Find first matching meter record |
| `get` | Get a meter by id |
| `create` | Create a new meter |
| `update` | Update an existing meter |
| `delete` | Delete a meter |

**Fields:**

| Field | Type |
|-------|------|
| `categoryMeter` | String |
| `creditCost` | BigFloat |
| `displayName` | String |
| `id` | UUID |
| `isActive` | Boolean |
| `meterType` | String |
| `periodInterval` | Interval |
| `rolloverCap` | BigInt |
| `slug` | String |
| `unit` | String |

**Required create fields:** `slug`
**Optional create fields (backend defaults):** `categoryMeter`, `creditCost`, `displayName`, `isActive`, `meterType`, `periodInterval`, `rolloverCap`, `unit`

### `meter-credit`

CRUD operations for MeterCredit records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all meterCredit records |
| `find-first` | Find first matching meterCredit record |
| `get` | Get a meterCredit by id |
| `create` | Create a new meterCredit |
| `update` | Update an existing meterCredit |
| `delete` | Delete a meterCredit |

**Fields:**

| Field | Type |
|-------|------|
| `amount` | BigInt |
| `createdAt` | Datetime |
| `creditType` | String |
| `entityId` | UUID |
| `entityType` | String |
| `expiresAt` | Datetime |
| `externalEventId` | String |
| `id` | UUID |
| `ledgerEntryType` | String |
| `meterId` | UUID |
| `organizationId` | UUID |
| `provider` | String |
| `reason` | String |
| `remaining` | BigFloat |

**Required create fields:** `amount`, `entityId`, `meterId`
**Optional create fields (backend defaults):** `creditType`, `entityType`, `expiresAt`, `externalEventId`, `ledgerEntryType`, `organizationId`, `provider`, `reason`, `remaining`

### `meter-default`

CRUD operations for MeterDefault records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all meterDefault records |
| `find-first` | Find first matching meterDefault record |
| `get` | Get a meterDefault by id |
| `create` | Create a new meterDefault |
| `update` | Update an existing meterDefault |
| `delete` | Delete a meterDefault |

**Fields:**

| Field | Type |
|-------|------|
| `categoryMeter` | String |
| `creditCost` | BigFloat |
| `defaultPlanLimit` | BigInt |
| `displayName` | String |
| `id` | UUID |
| `isActive` | Boolean |
| `meterType` | String |
| `slug` | String |
| `unit` | String |

**Required create fields:** `slug`
**Optional create fields (backend defaults):** `categoryMeter`, `creditCost`, `defaultPlanLimit`, `displayName`, `isActive`, `meterType`, `unit`

### `meter-source`

CRUD operations for MeterSource records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all meterSource records |
| `find-first` | Find first matching meterSource record |
| `get` | Get a meterSource by id |
| `create` | Create a new meterSource |
| `update` | Update an existing meterSource |
| `delete` | Delete a meterSource |

**Fields:**

| Field | Type |
|-------|------|
| `aggregationType` | String |
| `dimensionPath` | String |
| `id` | UUID |
| `isActive` | Boolean |
| `meterSlug` | String |
| `sourceMetric` | String |

**Required create fields:** `dimensionPath`, `meterSlug`, `sourceMetric`
**Optional create fields (backend defaults):** `aggregationType`, `isActive`

### `org-limit-aggregate`

CRUD operations for OrgLimitAggregate records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgLimitAggregate records |
| `find-first` | Find first matching orgLimitAggregate record |
| `get` | Get a orgLimitAggregate by id |
| `create` | Create a new orgLimitAggregate |
| `update` | Update an existing orgLimitAggregate |
| `delete` | Delete a orgLimitAggregate |

**Fields:**

| Field | Type |
|-------|------|
| `entityId` | UUID |
| `entityType` | String |
| `id` | UUID |
| `max` | BigInt |
| `name` | String |
| `num` | BigInt |
| `organizationId` | UUID |
| `periodCredits` | BigInt |
| `planMax` | BigInt |
| `purchasedCredits` | BigInt |
| `reserved` | BigInt |
| `softMax` | BigInt |
| `windowDuration` | Interval |
| `windowStart` | Datetime |

**Required create fields:** `entityId`
**Optional create fields (backend defaults):** `entityType`, `max`, `name`, `num`, `organizationId`, `periodCredits`, `planMax`, `purchasedCredits`, `reserved`, `softMax`, `windowDuration`, `windowStart`

### `org-limit-cap`

CRUD operations for OrgLimitCap records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgLimitCap records |
| `find-first` | Find first matching orgLimitCap record |
| `get` | Get a orgLimitCap by id |
| `create` | Create a new orgLimitCap |
| `update` | Update an existing orgLimitCap |
| `delete` | Delete a orgLimitCap |

**Fields:**

| Field | Type |
|-------|------|
| `entityId` | UUID |
| `id` | UUID |
| `max` | BigInt |
| `name` | String |

**Required create fields:** `entityId`, `name`
**Optional create fields (backend defaults):** `max`

### `org-limit-caps-default`

CRUD operations for OrgLimitCapsDefault records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgLimitCapsDefault records |
| `find-first` | Find first matching orgLimitCapsDefault record |
| `get` | Get a orgLimitCapsDefault by id |
| `create` | Create a new orgLimitCapsDefault |
| `update` | Update an existing orgLimitCapsDefault |
| `delete` | Delete a orgLimitCapsDefault |

**Fields:**

| Field | Type |
|-------|------|
| `id` | UUID |
| `max` | BigInt |
| `name` | String |

**Required create fields:** `name`
**Optional create fields (backend defaults):** `max`

### `org-limit`

CRUD operations for OrgLimit records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgLimit records |
| `find-first` | Find first matching orgLimit record |
| `get` | Get a orgLimit by id |
| `create` | Create a new orgLimit |
| `update` | Update an existing orgLimit |
| `delete` | Delete a orgLimit |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `entityId` | UUID |
| `entityType` | String |
| `id` | UUID |
| `max` | BigInt |
| `name` | String |
| `num` | BigInt |
| `organizationId` | UUID |
| `periodCredits` | BigInt |
| `planMax` | BigInt |
| `purchasedCredits` | BigInt |
| `softMax` | BigInt |
| `windowDuration` | Interval |
| `windowStart` | Datetime |

**Required create fields:** `actorId`, `entityId`
**Optional create fields (backend defaults):** `entityType`, `max`, `name`, `num`, `organizationId`, `periodCredits`, `planMax`, `purchasedCredits`, `softMax`, `windowDuration`, `windowStart`

### `org-limit-credit`

CRUD operations for OrgLimitCredit records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgLimitCredit records |
| `find-first` | Find first matching orgLimitCredit record |
| `get` | Get a orgLimitCredit by id |
| `create` | Create a new orgLimitCredit |
| `update` | Update an existing orgLimitCredit |
| `delete` | Delete a orgLimitCredit |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `amount` | BigInt |
| `creditType` | String |
| `defaultLimitId` | UUID |
| `entityId` | UUID |
| `entityType` | String |
| `id` | UUID |
| `organizationId` | UUID |
| `reason` | String |

**Required create fields:** `amount`, `defaultLimitId`
**Optional create fields (backend defaults):** `actorId`, `creditType`, `entityId`, `entityType`, `organizationId`, `reason`

### `org-limit-default`

CRUD operations for OrgLimitDefault records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgLimitDefault records |
| `find-first` | Find first matching orgLimitDefault record |
| `get` | Get a orgLimitDefault by id |
| `create` | Create a new orgLimitDefault |
| `update` | Update an existing orgLimitDefault |
| `delete` | Delete a orgLimitDefault |

**Fields:**

| Field | Type |
|-------|------|
| `id` | UUID |
| `max` | BigInt |
| `name` | String |
| `softMax` | BigInt |

**Required create fields:** `name`
**Optional create fields (backend defaults):** `max`, `softMax`

### `org-limit-event`

CRUD operations for OrgLimitEvent records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgLimitEvent records |
| `find-first` | Find first matching orgLimitEvent record |
| `get` | Get a orgLimitEvent by id |
| `create` | Create a new orgLimitEvent |
| `update` | Update an existing orgLimitEvent |
| `delete` | Delete a orgLimitEvent |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `createdAt` | Datetime |
| `delta` | BigInt |
| `entityId` | UUID |
| `entityType` | String |
| `eventType` | String |
| `id` | UUID |
| `maxAtEvent` | BigInt |
| `name` | String |
| `numAfter` | BigInt |
| `numBefore` | BigInt |
| `organizationId` | UUID |
| `reason` | String |

**Optional create fields (backend defaults):** `actorId`, `delta`, `entityId`, `entityType`, `eventType`, `maxAtEvent`, `name`, `numAfter`, `numBefore`, `organizationId`, `reason`

### `org-limit-warning`

CRUD operations for OrgLimitWarning records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all orgLimitWarning records |
| `find-first` | Find first matching orgLimitWarning record |
| `get` | Get a orgLimitWarning by id |
| `create` | Create a new orgLimitWarning |
| `update` | Update an existing orgLimitWarning |
| `delete` | Delete a orgLimitWarning |

**Fields:**

| Field | Type |
|-------|------|
| `entityId` | UUID |
| `id` | UUID |
| `name` | String |
| `taskIdentifier` | String |
| `thresholdValue` | BigInt |
| `warningType` | String |

**Required create fields:** `name`, `taskIdentifier`, `thresholdValue`, `warningType`
**Optional create fields (backend defaults):** `entityId`

### `plan-cap`

CRUD operations for PlanCap records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all planCap records |
| `find-first` | Find first matching planCap record |
| `get` | Get a planCap by id |
| `create` | Create a new planCap |
| `update` | Update an existing planCap |
| `delete` | Delete a planCap |

**Fields:**

| Field | Type |
|-------|------|
| `capName` | String |
| `capValue` | BigInt |
| `id` | UUID |
| `planId` | UUID |

**Required create fields:** `capName`, `planId`
**Optional create fields (backend defaults):** `capValue`

### `plan`

CRUD operations for Plan records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all plan records |
| `find-first` | Find first matching plan record |
| `get` | Get a plan by id |
| `create` | Create a new plan |
| `update` | Update an existing plan |
| `delete` | Delete a plan |

**Fields:**

| Field | Type |
|-------|------|
| `description` | String |
| `id` | UUID |
| `isActive` | Boolean |
| `name` | String |

**Required create fields:** `name`
**Optional create fields (backend defaults):** `description`, `isActive`

### `plan-limit`

CRUD operations for PlanLimit records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all planLimit records |
| `find-first` | Find first matching planLimit record |
| `get` | Get a planLimit by id |
| `create` | Create a new planLimit |
| `update` | Update an existing planLimit |
| `delete` | Delete a planLimit |

**Fields:**

| Field | Type |
|-------|------|
| `id` | UUID |
| `limitName` | String |
| `maxValue` | BigInt |
| `planId` | UUID |

**Required create fields:** `limitName`, `maxValue`, `planId`

### `plan-meter-limit`

CRUD operations for PlanMeterLimit records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all planMeterLimit records |
| `find-first` | Find first matching planMeterLimit record |
| `get` | Get a planMeterLimit by id |
| `create` | Create a new planMeterLimit |
| `update` | Update an existing planMeterLimit |
| `delete` | Delete a planMeterLimit |

**Fields:**

| Field | Type |
|-------|------|
| `id` | UUID |
| `meterSlug` | String |
| `planId` | UUID |
| `planLimit` | BigInt |

**Required create fields:** `meterSlug`, `planId`, `planLimit`

### `plan-pricing`

CRUD operations for PlanPricing records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all planPricing records |
| `find-first` | Find first matching planPricing record |
| `get` | Get a planPricing by id |
| `create` | Create a new planPricing |
| `update` | Update an existing planPricing |
| `delete` | Delete a planPricing |

**Fields:**

| Field | Type |
|-------|------|
| `billingInterval` | String |
| `currency` | String |
| `discountPercent` | BigFloat |
| `id` | UUID |
| `isActive` | Boolean |
| `planId` | UUID |
| `price` | BigInt |
| `usageType` | String |

**Required create fields:** `billingInterval`, `planId`, `price`
**Optional create fields (backend defaults):** `currency`, `discountPercent`, `isActive`, `usageType`

### `plan-subscription`

CRUD operations for PlanSubscription records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all planSubscription records |
| `find-first` | Find first matching planSubscription record |
| `get` | Get a planSubscription by id |
| `create` | Create a new planSubscription |
| `update` | Update an existing planSubscription |
| `delete` | Delete a planSubscription |

**Fields:**

| Field | Type |
|-------|------|
| `endsAt` | Datetime |
| `entityId` | UUID |
| `entityType` | String |
| `id` | UUID |
| `isActive` | Boolean |
| `organizationId` | UUID |
| `planId` | UUID |
| `startsAt` | Datetime |

**Required create fields:** `entityId`, `planId`
**Optional create fields (backend defaults):** `endsAt`, `entityType`, `isActive`, `organizationId`, `startsAt`

### `platform-compute-usage-log`

CRUD operations for PlatformComputeUsageLog records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformComputeUsageLog records |
| `find-first` | Find first matching platformComputeUsageLog record |
| `get` | Get a platformComputeUsageLog by id |
| `create` | Create a new platformComputeUsageLog |
| `update` | Update an existing platformComputeUsageLog |
| `delete` | Delete a platformComputeUsageLog |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `completedAt` | Datetime |
| `databaseId` | UUID |
| `durationMs` | Int |
| `entityId` | UUID |
| `entityType` | String |
| `error` | String |
| `id` | UUID |
| `invocationId` | UUID |
| `jobId` | BigInt |
| `metadata` | JSON |
| `namespaceId` | UUID |
| `organizationId` | UUID |
| `principalId` | UUID |
| `status` | String |
| `taskIdentifier` | String |

**Required create fields:** `durationMs`, `status`, `taskIdentifier`
**Optional create fields (backend defaults):** `actorId`, `completedAt`, `databaseId`, `entityId`, `entityType`, `error`, `invocationId`, `jobId`, `metadata`, `namespaceId`, `organizationId`, `principalId`

### `platform-compute-usage-summary`

CRUD operations for PlatformComputeUsageSummary records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformComputeUsageSummary records |
| `find-first` | Find first matching platformComputeUsageSummary record |
| `get` | Get a platformComputeUsageSummary by id |
| `create` | Create a new platformComputeUsageSummary |
| `update` | Update an existing platformComputeUsageSummary |
| `delete` | Delete a platformComputeUsageSummary |

**Fields:**

| Field | Type |
|-------|------|
| `databaseId` | UUID |
| `date` | Date |
| `entityId` | UUID |
| `entityType` | String |
| `failed` | BigInt |
| `id` | UUID |
| `invocationCalls` | BigInt |
| `maxDurationMs` | Int |
| `minDurationMs` | Int |
| `namespaceId` | UUID |
| `organizationId` | UUID |
| `successful` | BigInt |
| `taskIdentifier` | String |
| `totalCalls` | BigInt |
| `totalDurationMs` | BigInt |
| `totalStorageBytes` | BigInt |

**Required create fields:** `databaseId`, `date`, `taskIdentifier`
**Optional create fields (backend defaults):** `entityId`, `entityType`, `failed`, `invocationCalls`, `maxDurationMs`, `minDurationMs`, `namespaceId`, `organizationId`, `successful`, `totalCalls`, `totalDurationMs`, `totalStorageBytes`

### `platform-db-query-stats-usage-log`

CRUD operations for PlatformDbQueryStatsUsageLog records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformDbQueryStatsUsageLog records |
| `find-first` | Find first matching platformDbQueryStatsUsageLog record |
| `get` | Get a platformDbQueryStatsUsageLog by id |
| `create` | Create a new platformDbQueryStatsUsageLog |
| `update` | Update an existing platformDbQueryStatsUsageLog |
| `delete` | Delete a platformDbQueryStatsUsageLog |

**Fields:**

| Field | Type |
|-------|------|
| `capturedAt` | Datetime |
| `databaseId` | UUID |
| `id` | UUID |
| `readTimeMs` | BigFloat |
| `writeTimeMs` | BigFloat |

**Optional create fields (backend defaults):** `capturedAt`, `databaseId`, `readTimeMs`, `writeTimeMs`

### `platform-db-query-stats-usage-summary`

CRUD operations for PlatformDbQueryStatsUsageSummary records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformDbQueryStatsUsageSummary records |
| `find-first` | Find first matching platformDbQueryStatsUsageSummary record |
| `get` | Get a platformDbQueryStatsUsageSummary by id |
| `create` | Create a new platformDbQueryStatsUsageSummary |
| `update` | Update an existing platformDbQueryStatsUsageSummary |
| `delete` | Delete a platformDbQueryStatsUsageSummary |

**Fields:**

| Field | Type |
|-------|------|
| `avgReadTimeMs` | BigFloat |
| `avgWriteTimeMs` | BigFloat |
| `databaseId` | UUID |
| `date` | Date |
| `id` | UUID |
| `maxReadTimeMs` | BigFloat |
| `maxWriteTimeMs` | BigFloat |
| `sampleCount` | Int |

**Required create fields:** `databaseId`, `date`
**Optional create fields (backend defaults):** `avgReadTimeMs`, `avgWriteTimeMs`, `maxReadTimeMs`, `maxWriteTimeMs`, `sampleCount`

### `platform-db-table-stats-usage-log`

CRUD operations for PlatformDbTableStatsUsageLog records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformDbTableStatsUsageLog records |
| `find-first` | Find first matching platformDbTableStatsUsageLog record |
| `get` | Get a platformDbTableStatsUsageLog by id |
| `create` | Create a new platformDbTableStatsUsageLog |
| `update` | Update an existing platformDbTableStatsUsageLog |
| `delete` | Delete a platformDbTableStatsUsageLog |

**Fields:**

| Field | Type |
|-------|------|
| `capturedAt` | Datetime |
| `databaseId` | UUID |
| `id` | UUID |
| `schemaName` | String |
| `sizeBytes` | BigInt |
| `tableName` | String |
| `totalDeletes` | BigInt |
| `totalReads` | BigInt |
| `totalUpdates` | BigInt |
| `totalWrites` | BigInt |

**Required create fields:** `schemaName`, `tableName`
**Optional create fields (backend defaults):** `capturedAt`, `databaseId`, `sizeBytes`, `totalDeletes`, `totalReads`, `totalUpdates`, `totalWrites`

### `platform-db-table-stats-usage-summary`

CRUD operations for PlatformDbTableStatsUsageSummary records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformDbTableStatsUsageSummary records |
| `find-first` | Find first matching platformDbTableStatsUsageSummary record |
| `get` | Get a platformDbTableStatsUsageSummary by id |
| `create` | Create a new platformDbTableStatsUsageSummary |
| `update` | Update an existing platformDbTableStatsUsageSummary |
| `delete` | Delete a platformDbTableStatsUsageSummary |

**Fields:**

| Field | Type |
|-------|------|
| `databaseId` | UUID |
| `date` | Date |
| `id` | UUID |
| `maxReads` | BigInt |
| `maxSizeBytes` | BigInt |
| `maxWrites` | BigInt |
| `sampleCount` | Int |
| `schemaName` | String |
| `tableName` | String |

**Required create fields:** `databaseId`, `date`, `schemaName`, `tableName`
**Optional create fields (backend defaults):** `maxReads`, `maxSizeBytes`, `maxWrites`, `sampleCount`

### `platform-inference-price`

CRUD operations for PlatformInferencePrice records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformInferencePrice records |
| `find-first` | Find first matching platformInferencePrice record |
| `get` | Get a platformInferencePrice by id |
| `create` | Create a new platformInferencePrice |
| `update` | Update an existing platformInferencePrice |
| `delete` | Delete a platformInferencePrice |

**Fields:**

| Field | Type |
|-------|------|
| `cacheReadPerMillion` | BigFloat |
| `cacheWritePerMillion` | BigFloat |
| `createdAt` | Datetime |
| `currency` | String |
| `effectiveFrom` | Datetime |
| `effectiveTo` | Datetime |
| `id` | UUID |
| `inputPerMillion` | BigFloat |
| `metadata` | JSON |
| `model` | String |
| `outputPerMillion` | BigFloat |
| `provider` | String |
| `updatedAt` | Datetime |

**Required create fields:** `inputPerMillion`, `model`, `outputPerMillion`, `provider`
**Optional create fields (backend defaults):** `cacheReadPerMillion`, `cacheWritePerMillion`, `currency`, `effectiveFrom`, `effectiveTo`, `metadata`

### `platform-inference-usage-log`

CRUD operations for PlatformInferenceUsageLog records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformInferenceUsageLog records |
| `find-first` | Find first matching platformInferenceUsageLog record |
| `get` | Get a platformInferenceUsageLog by id |
| `create` | Create a new platformInferenceUsageLog |
| `update` | Update an existing platformInferenceUsageLog |
| `delete` | Delete a platformInferenceUsageLog |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `attempt` | Int |
| `cacheReadTokens` | BigInt |
| `cacheWriteTokens` | BigInt |
| `chunksRetrieved` | Int |
| `cost` | BigFloat |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `embeddingLatencyMs` | Int |
| `embeddingModel` | String |
| `entityId` | UUID |
| `entityType` | String |
| `errorType` | String |
| `id` | UUID |
| `inputTokens` | BigInt |
| `invocationId` | UUID |
| `jobId` | BigInt |
| `latencyMs` | Int |
| `metadata` | JSON |
| `model` | String |
| `operation` | String |
| `organizationId` | UUID |
| `outputTokens` | BigInt |
| `priceId` | UUID |
| `principalId` | UUID |
| `provider` | String |
| `ragEnabled` | Boolean |
| `rawUsage` | JSON |
| `requestId` | UUID |
| `runId` | UUID |
| `service` | String |
| `status` | String |
| `totalTokens` | BigInt |

**Required create fields:** `model`, `operation`, `service`
**Optional create fields (backend defaults):** `actorId`, `attempt`, `cacheReadTokens`, `cacheWriteTokens`, `chunksRetrieved`, `cost`, `databaseId`, `embeddingLatencyMs`, `embeddingModel`, `entityId`, `entityType`, `errorType`, `inputTokens`, `invocationId`, `jobId`, `latencyMs`, `metadata`, `organizationId`, `outputTokens`, `priceId`, `principalId`, `provider`, `ragEnabled`, `rawUsage`, `requestId`, `runId`, `status`, `totalTokens`

### `platform-inference-usage-summary`

CRUD operations for PlatformInferenceUsageSummary records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformInferenceUsageSummary records |
| `find-first` | Find first matching platformInferenceUsageSummary record |
| `get` | Get a platformInferenceUsageSummary by id |
| `create` | Create a new platformInferenceUsageSummary |
| `update` | Update an existing platformInferenceUsageSummary |
| `delete` | Delete a platformInferenceUsageSummary |

**Fields:**

| Field | Type |
|-------|------|
| `databaseId` | UUID |
| `date` | Date |
| `entityId` | UUID |
| `entityType` | String |
| `id` | UUID |
| `model` | String |
| `operation` | String |
| `organizationId` | UUID |
| `requestCount` | BigInt |
| `service` | String |
| `totalLatencyMs` | BigInt |
| `totalTokens` | BigInt |

**Required create fields:** `databaseId`, `date`, `model`, `operation`, `service`
**Optional create fields (backend defaults):** `entityId`, `entityType`, `organizationId`, `requestCount`, `totalLatencyMs`, `totalTokens`

### `platform-refusal-log`

CRUD operations for PlatformRefusalLog records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformRefusalLog records |
| `find-first` | Find first matching platformRefusalLog record |
| `get` | Get a platformRefusalLog by id |
| `create` | Create a new platformRefusalLog |
| `update` | Update an existing platformRefusalLog |
| `delete` | Delete a platformRefusalLog |

**Fields:**

| Field | Type |
|-------|------|
| `count` | BigInt |
| `databaseId` | UUID |
| `firstSeenAt` | Datetime |
| `id` | UUID |
| `lane` | String |
| `lastSeenAt` | Datetime |
| `minuteBucket` | Datetime |
| `reason` | String |
| `routeKey` | String |
| `sourceBucket` | String |

**Required create fields:** `count`, `firstSeenAt`, `lane`, `lastSeenAt`, `reason`, `routeKey`, `sourceBucket`
**Optional create fields (backend defaults):** `databaseId`, `minuteBucket`

### `platform-refusal-usage-summary`

CRUD operations for PlatformRefusalUsageSummary records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformRefusalUsageSummary records |
| `find-first` | Find first matching platformRefusalUsageSummary record |
| `get` | Get a platformRefusalUsageSummary by id |
| `create` | Create a new platformRefusalUsageSummary |
| `update` | Update an existing platformRefusalUsageSummary |
| `delete` | Delete a platformRefusalUsageSummary |

**Fields:**

| Field | Type |
|-------|------|
| `count` | BigInt |
| `databaseId` | UUID |
| `date` | Date |
| `distinctSources` | Int |
| `firstSeenAt` | Datetime |
| `id` | UUID |
| `lane` | String |
| `lastSeenAt` | Datetime |
| `reason` | String |
| `routeKey` | String |
| `updatedAt` | Datetime |

**Required create fields:** `date`, `firstSeenAt`, `lane`, `lastSeenAt`, `reason`, `routeKey`
**Optional create fields (backend defaults):** `count`, `databaseId`, `distinctSources`

### `platform-storage-usage-log`

CRUD operations for PlatformStorageUsageLog records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformStorageUsageLog records |
| `find-first` | Find first matching platformStorageUsageLog record |
| `get` | Get a platformStorageUsageLog by id |
| `create` | Create a new platformStorageUsageLog |
| `update` | Update an existing platformStorageUsageLog |
| `delete` | Delete a platformStorageUsageLog |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `bucketKey` | String |
| `contentType` | String |
| `databaseId` | UUID |
| `deltaBytes` | BigInt |
| `entityId` | UUID |
| `entityType` | String |
| `fileCount` | Int |
| `fileSizeBytes` | BigInt |
| `id` | UUID |
| `metadata` | JSON |
| `operation` | String |
| `organizationId` | UUID |
| `principalId` | UUID |
| `snapshotAt` | Datetime |
| `totalBytes` | BigInt |

**Required create fields:** `bucketKey`, `operation`
**Optional create fields (backend defaults):** `actorId`, `contentType`, `databaseId`, `deltaBytes`, `entityId`, `entityType`, `fileCount`, `fileSizeBytes`, `metadata`, `organizationId`, `principalId`, `snapshotAt`, `totalBytes`

### `platform-storage-usage-summary`

CRUD operations for PlatformStorageUsageSummary records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformStorageUsageSummary records |
| `find-first` | Find first matching platformStorageUsageSummary record |
| `get` | Get a platformStorageUsageSummary by id |
| `create` | Create a new platformStorageUsageSummary |
| `update` | Update an existing platformStorageUsageSummary |
| `delete` | Delete a platformStorageUsageSummary |

**Fields:**

| Field | Type |
|-------|------|
| `bucketKey` | String |
| `bytesDownloaded` | BigInt |
| `bytesUploaded` | BigInt |
| `databaseId` | UUID |
| `date` | Date |
| `deletes` | BigInt |
| `downloads` | BigInt |
| `entityId` | UUID |
| `entityType` | String |
| `id` | UUID |
| `organizationId` | UUID |
| `peakBytes` | BigInt |
| `peakFileCount` | Int |
| `uploads` | BigInt |

**Required create fields:** `bucketKey`, `databaseId`, `date`
**Optional create fields (backend defaults):** `bytesDownloaded`, `bytesUploaded`, `deletes`, `downloads`, `entityId`, `entityType`, `organizationId`, `peakBytes`, `peakFileCount`, `uploads`

### `platform-transfer-usage-log`

CRUD operations for PlatformTransferUsageLog records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformTransferUsageLog records |
| `find-first` | Find first matching platformTransferUsageLog record |
| `get` | Get a platformTransferUsageLog by id |
| `create` | Create a new platformTransferUsageLog |
| `update` | Update an existing platformTransferUsageLog |
| `delete` | Delete a platformTransferUsageLog |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `bytesTransferred` | BigInt |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `direction` | String |
| `endpoint` | String |
| `entityId` | UUID |
| `entityType` | String |
| `id` | UUID |
| `latencyMs` | Int |
| `metadata` | JSON |
| `method` | String |
| `organizationId` | UUID |
| `principalId` | UUID |
| `statusCode` | Int |
| `transferType` | String |

**Required create fields:** `direction`, `transferType`
**Optional create fields (backend defaults):** `actorId`, `bytesTransferred`, `databaseId`, `endpoint`, `entityId`, `entityType`, `latencyMs`, `metadata`, `method`, `organizationId`, `principalId`, `statusCode`

### `platform-transfer-usage-summary`

CRUD operations for PlatformTransferUsageSummary records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all platformTransferUsageSummary records |
| `find-first` | Find first matching platformTransferUsageSummary record |
| `get` | Get a platformTransferUsageSummary by id |
| `create` | Create a new platformTransferUsageSummary |
| `update` | Update an existing platformTransferUsageSummary |
| `delete` | Delete a platformTransferUsageSummary |

**Fields:**

| Field | Type |
|-------|------|
| `databaseId` | UUID |
| `date` | Date |
| `direction` | String |
| `entityId` | UUID |
| `entityType` | String |
| `failed` | BigInt |
| `id` | UUID |
| `maxLatencyMs` | Int |
| `minLatencyMs` | Int |
| `organizationId` | UUID |
| `successful` | BigInt |
| `totalBytes` | BigInt |
| `totalLatencyMs` | BigInt |
| `totalRequests` | BigInt |
| `transferType` | String |

**Required create fields:** `databaseId`, `date`, `direction`, `transferType`
**Optional create fields (backend defaults):** `entityId`, `entityType`, `failed`, `maxLatencyMs`, `minLatencyMs`, `organizationId`, `successful`, `totalBytes`, `totalLatencyMs`, `totalRequests`

### `storage-usage-log`

CRUD operations for StorageUsageLog records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all storageUsageLog records |
| `find-first` | Find first matching storageUsageLog record |
| `get` | Get a storageUsageLog by id |
| `create` | Create a new storageUsageLog |
| `update` | Update an existing storageUsageLog |
| `delete` | Delete a storageUsageLog |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `bucketKey` | String |
| `contentType` | String |
| `databaseId` | UUID |
| `deltaBytes` | BigInt |
| `entityId` | UUID |
| `entityType` | String |
| `fileCount` | Int |
| `fileSizeBytes` | BigInt |
| `id` | UUID |
| `metadata` | JSON |
| `operation` | String |
| `organizationId` | UUID |
| `principalId` | UUID |
| `snapshotAt` | Datetime |
| `totalBytes` | BigInt |

**Required create fields:** `bucketKey`, `operation`
**Optional create fields (backend defaults):** `actorId`, `contentType`, `databaseId`, `deltaBytes`, `entityId`, `entityType`, `fileCount`, `fileSizeBytes`, `metadata`, `organizationId`, `principalId`, `snapshotAt`, `totalBytes`

### `storage-usage-summary`

CRUD operations for StorageUsageSummary records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all storageUsageSummary records |
| `find-first` | Find first matching storageUsageSummary record |
| `get` | Get a storageUsageSummary by id |
| `create` | Create a new storageUsageSummary |
| `update` | Update an existing storageUsageSummary |
| `delete` | Delete a storageUsageSummary |

**Fields:**

| Field | Type |
|-------|------|
| `bucketKey` | String |
| `bytesDownloaded` | BigInt |
| `bytesUploaded` | BigInt |
| `databaseId` | UUID |
| `date` | Date |
| `deletes` | BigInt |
| `downloads` | BigInt |
| `entityId` | UUID |
| `entityType` | String |
| `id` | UUID |
| `organizationId` | UUID |
| `peakBytes` | BigInt |
| `peakFileCount` | Int |
| `uploads` | BigInt |

**Required create fields:** `bucketKey`, `databaseId`, `date`
**Optional create fields (backend defaults):** `bytesDownloaded`, `bytesUploaded`, `deletes`, `downloads`, `entityId`, `entityType`, `organizationId`, `peakBytes`, `peakFileCount`, `uploads`

### `transfer-usage-log`

CRUD operations for TransferUsageLog records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all transferUsageLog records |
| `find-first` | Find first matching transferUsageLog record |
| `get` | Get a transferUsageLog by id |
| `create` | Create a new transferUsageLog |
| `update` | Update an existing transferUsageLog |
| `delete` | Delete a transferUsageLog |

**Fields:**

| Field | Type |
|-------|------|
| `actorId` | UUID |
| `bytesTransferred` | BigInt |
| `createdAt` | Datetime |
| `databaseId` | UUID |
| `direction` | String |
| `endpoint` | String |
| `entityId` | UUID |
| `entityType` | String |
| `id` | UUID |
| `latencyMs` | Int |
| `metadata` | JSON |
| `method` | String |
| `organizationId` | UUID |
| `principalId` | UUID |
| `statusCode` | Int |
| `transferType` | String |

**Required create fields:** `direction`, `transferType`
**Optional create fields (backend defaults):** `actorId`, `bytesTransferred`, `databaseId`, `endpoint`, `entityId`, `entityType`, `latencyMs`, `metadata`, `method`, `organizationId`, `principalId`, `statusCode`

### `transfer-usage-summary`

CRUD operations for TransferUsageSummary records.

| Subcommand | Description |
|------------|-------------|
| `list` | List all transferUsageSummary records |
| `find-first` | Find first matching transferUsageSummary record |
| `get` | Get a transferUsageSummary by id |
| `create` | Create a new transferUsageSummary |
| `update` | Update an existing transferUsageSummary |
| `delete` | Delete a transferUsageSummary |

**Fields:**

| Field | Type |
|-------|------|
| `databaseId` | UUID |
| `date` | Date |
| `direction` | String |
| `entityId` | UUID |
| `entityType` | String |
| `failed` | BigInt |
| `id` | UUID |
| `maxLatencyMs` | Int |
| `minLatencyMs` | Int |
| `organizationId` | UUID |
| `successful` | BigInt |
| `totalBytes` | BigInt |
| `totalLatencyMs` | BigInt |
| `totalRequests` | BigInt |
| `transferType` | String |

**Required create fields:** `databaseId`, `date`, `direction`, `transferType`
**Optional create fields (backend defaults):** `entityId`, `entityType`, `failed`, `maxLatencyMs`, `minLatencyMs`, `organizationId`, `successful`, `totalBytes`, `totalLatencyMs`, `totalRequests`

## Custom Operations

### `billing-account-status`

billingAccountStatus

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--entityId` | UUID |

### `billing-usage-sync-status`

billingUsageSyncStatus

- **Type:** query
- **Arguments:** none

### `capture-app-limit-defaults`

captureAppLimitDefaults

- **Type:** query
- **Arguments:** none

### `capture-org-limit-defaults`

captureOrgLimitDefaults

- **Type:** query
- **Arguments:** none

### `embed-text`

Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--text` | String (required) |

### `rag-query`

RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--contextLimit` | Int |
  | `--minSimilarity` | Float |
  | `--prompt` | String (required) |
  | `--systemPrompt` | String |

### `grant-billing-credits`

grantBillingCredits

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.amount` | BigInt |
  | `--input.clientMutationId` | String |
  | `--input.creditType` | String |
  | `--input.entityId` | UUID |
  | `--input.expiresAt` | Datetime |
  | `--input.meterSlug` | String |
  | `--input.operationId` | String |
  | `--input.reason` | String |

### `provision-bucket`

Reconcile an S3 bucket for a logical bucket in the database.
Records the request on the bucket row via RLS; the bucket's job
trigger then enqueues the same storage:provision_bucket job used on
INSERT, and repeated requests collapse into one pending job. This is
idempotent for an already-reconciled bucket; failures become GraphQL
errors.

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.bucketKey` | String (required) |
  | `--input.ownerId` | UUID |

### `seed-app-limit-caps-defaults`

seedAppLimitCapsDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.defaults` | JSON |

### `seed-app-limit-defaults`

seedAppLimitDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.defaults` | JSON |

### `seed-meter-defaults`

seedMeterDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.defaults` | JSON |

### `seed-org-limit-caps-defaults`

seedOrgLimitCapsDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.defaults` | JSON |

### `seed-org-limit-defaults`

seedOrgLimitDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.defaults` | JSON |

### `seed-plan`

seedPlan

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.clientMutationId` | String |
  | `--input.planConfig` | JSON |
  | `--input.planName` | String |

### `set-billing-overflow`

setBillingOverflow

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `--input.allowOverflow` | Boolean |
  | `--input.clientMutationId` | String |
  | `--input.entityId` | UUID |
  | `--input.monthlySpendLimit` | BigFloat |

## Output

All commands output JSON to stdout. Pipe to `jq` for formatting:

```bash
csdk car list | jq '.[]'
csdk car get --id <uuid> | jq '.'
```

## Non-Interactive Mode

Use `--no-tty` to skip all interactive prompts (useful for scripts and CI):

```bash
csdk --no-tty car create --name "Sedan" --year 2024
```

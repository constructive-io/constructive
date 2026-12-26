# ORM Client

<p align="center" width="100%">
  <img height="120" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

## Setup

```typescript
import { createClient } from './orm';

const db = createClient({
  endpoint: '<graphql-endpoint>',
  headers: { Authorization: 'Bearer <token>' },
});
```

## Models

| Model | Operations |
|-------|------------|
| `appLimitCap` | findMany, findOne, create, update, delete |
| `appLimitCapsDefault` | findMany, findOne, create, update, delete |
| `appLimit` | findMany, findOne, create, update, delete |
| `appLimitCreditCode` | findMany, findOne, create, update, delete |
| `appLimitCreditCodeItem` | findMany, findOne, create, update, delete |
| `appLimitCredit` | findMany, findOne, create, update, delete |
| `appLimitCreditRedemption` | findMany, findOne, create, update, delete |
| `appLimitDefault` | findMany, findOne, create, update, delete |
| `appLimitEvent` | findMany, findOne, create, update, delete |
| `appLimitWarning` | findMany, findOne, create, update, delete |
| `billingBalance` | findMany, findOne, update, delete |
| `billingCustomer` | findMany, findOne, update, delete |
| `billingCustomerOverviewRecord` | findMany, findOne, update, delete |
| `billingDispute` | findMany, findOne, update, delete |
| `billingHealth` | findMany, findOne, update, delete |
| `billingInvoice` | findMany, findOne, update, delete |
| `billingOperation` | findMany, findOne, update, delete |
| `billingPaymentsAfterEndRecord` | findMany, findOne, update, delete |
| `billingPrice` | findMany, findOne, update, delete |
| `billingProduct` | findMany, findOne, update, delete |
| `billingProviderState` | findMany, findOne, update, delete |
| `billingRefund` | findMany, findOne, update, delete |
| `billingRevenueSummaryRecord` | findMany, findOne, update, delete |
| `billingRevenueTrendRecord` | findMany, findOne, update, delete |
| `billingSubscription` | findMany, findOne, update, delete |
| `billingUsageSummary` | findMany, findOne, create, update, delete |
| `computeUsageLog` | findMany, findOne, create, update, delete |
| `computeUsageSummary` | findMany, findOne, create, update, delete |
| `creditPack` | findMany, findOne, create, update, delete |
| `inferencePrice` | findMany, findOne, create, update, delete |
| `inferenceUsageLog` | findMany, findOne, create, update, delete |
| `inferenceUsageSummary` | findMany, findOne, create, update, delete |
| `ledger` | findMany, findOne, create, update, delete |
| `meter` | findMany, findOne, create, update, delete |
| `meterCredit` | findMany, findOne, create, update, delete |
| `meterDefault` | findMany, findOne, create, update, delete |
| `meterSource` | findMany, findOne, create, update, delete |
| `orgLimitAggregate` | findMany, findOne, create, update, delete |
| `orgLimitCap` | findMany, findOne, create, update, delete |
| `orgLimitCapsDefault` | findMany, findOne, create, update, delete |
| `orgLimit` | findMany, findOne, create, update, delete |
| `orgLimitCredit` | findMany, findOne, create, update, delete |
| `orgLimitDefault` | findMany, findOne, create, update, delete |
| `orgLimitEvent` | findMany, findOne, create, update, delete |
| `orgLimitWarning` | findMany, findOne, create, update, delete |
| `planCap` | findMany, findOne, create, update, delete |
| `plan` | findMany, findOne, create, update, delete |
| `planLimit` | findMany, findOne, create, update, delete |
| `planMeterLimit` | findMany, findOne, create, update, delete |
| `planPricing` | findMany, findOne, create, update, delete |
| `planSubscription` | findMany, findOne, create, update, delete |
| `platformComputeUsageLog` | findMany, findOne, create, update, delete |
| `platformComputeUsageSummary` | findMany, findOne, create, update, delete |
| `platformDbQueryStatsUsageLog` | findMany, findOne, create, update, delete |
| `platformDbQueryStatsUsageSummary` | findMany, findOne, create, update, delete |
| `platformDbTableStatsUsageLog` | findMany, findOne, create, update, delete |
| `platformDbTableStatsUsageSummary` | findMany, findOne, create, update, delete |
| `platformInferencePrice` | findMany, findOne, create, update, delete |
| `platformInferenceUsageLog` | findMany, findOne, create, update, delete |
| `platformInferenceUsageSummary` | findMany, findOne, create, update, delete |
| `platformRefusalLog` | findMany, findOne, create, update, delete |
| `platformRefusalUsageSummary` | findMany, findOne, create, update, delete |
| `platformStorageUsageLog` | findMany, findOne, create, update, delete |
| `platformStorageUsageSummary` | findMany, findOne, create, update, delete |
| `platformTransferUsageLog` | findMany, findOne, create, update, delete |
| `platformTransferUsageSummary` | findMany, findOne, create, update, delete |
| `storageUsageLog` | findMany, findOne, create, update, delete |
| `storageUsageSummary` | findMany, findOne, create, update, delete |
| `transferUsageLog` | findMany, findOne, create, update, delete |
| `transferUsageSummary` | findMany, findOne, create, update, delete |

## Table Operations

### `db.appLimitCap`

CRUD operations for AppLimitCap records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `max` | BigInt | Yes |
| `name` | String | Yes |

**Operations:**

```typescript
// List all appLimitCap records
const items = await db.appLimitCap.findMany({ select: { entityId: true, id: true, max: true, name: true } }).execute();

// Get one by id
const item = await db.appLimitCap.findOne({ id: '<UUID>', select: { entityId: true, id: true, max: true, name: true } }).execute();

// Create
const created = await db.appLimitCap.create({ data: { entityId: '<UUID>', max: '<BigInt>', name: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.appLimitCap.update({ where: { id: '<UUID>' }, data: { entityId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.appLimitCap.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.appLimitCapsDefault`

CRUD operations for AppLimitCapsDefault records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `id` | UUID | No |
| `max` | BigInt | Yes |
| `name` | String | Yes |

**Operations:**

```typescript
// List all appLimitCapsDefault records
const items = await db.appLimitCapsDefault.findMany({ select: { id: true, max: true, name: true } }).execute();

// Get one by id
const item = await db.appLimitCapsDefault.findOne({ id: '<UUID>', select: { id: true, max: true, name: true } }).execute();

// Create
const created = await db.appLimitCapsDefault.create({ data: { max: '<BigInt>', name: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.appLimitCapsDefault.update({ where: { id: '<UUID>' }, data: { max: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.appLimitCapsDefault.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.appLimit`

CRUD operations for AppLimit records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `entityType` | String | Yes |
| `id` | UUID | No |
| `max` | BigInt | Yes |
| `name` | String | Yes |
| `num` | BigInt | Yes |
| `organizationId` | UUID | Yes |
| `periodCredits` | BigInt | Yes |
| `planMax` | BigInt | Yes |
| `purchasedCredits` | BigInt | Yes |
| `softMax` | BigInt | Yes |
| `windowDuration` | Interval | Yes |
| `windowStart` | Datetime | Yes |

**Operations:**

```typescript
// List all appLimit records
const items = await db.appLimit.findMany({ select: { actorId: true, entityType: true, id: true, max: true, name: true, num: true, organizationId: true, periodCredits: true, planMax: true, purchasedCredits: true, softMax: true, windowDuration: true, windowStart: true } }).execute();

// Get one by id
const item = await db.appLimit.findOne({ id: '<UUID>', select: { actorId: true, entityType: true, id: true, max: true, name: true, num: true, organizationId: true, periodCredits: true, planMax: true, purchasedCredits: true, softMax: true, windowDuration: true, windowStart: true } }).execute();

// Create
const created = await db.appLimit.create({ data: { actorId: '<UUID>', entityType: '<String>', max: '<BigInt>', name: '<String>', num: '<BigInt>', organizationId: '<UUID>', periodCredits: '<BigInt>', planMax: '<BigInt>', purchasedCredits: '<BigInt>', softMax: '<BigInt>', windowDuration: '<Interval>', windowStart: '<Datetime>' }, select: { id: true } }).execute();

// Update
const updated = await db.appLimit.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.appLimit.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.appLimitCreditCode`

CRUD operations for AppLimitCreditCode records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `code` | String | Yes |
| `currentRedemptions` | Int | Yes |
| `expiresAt` | Datetime | Yes |
| `id` | UUID | No |
| `maxRedemptions` | Int | Yes |

**Operations:**

```typescript
// List all appLimitCreditCode records
const items = await db.appLimitCreditCode.findMany({ select: { code: true, currentRedemptions: true, expiresAt: true, id: true, maxRedemptions: true } }).execute();

// Get one by id
const item = await db.appLimitCreditCode.findOne({ id: '<UUID>', select: { code: true, currentRedemptions: true, expiresAt: true, id: true, maxRedemptions: true } }).execute();

// Create
const created = await db.appLimitCreditCode.create({ data: { code: '<String>', currentRedemptions: '<Int>', expiresAt: '<Datetime>', maxRedemptions: '<Int>' }, select: { id: true } }).execute();

// Update
const updated = await db.appLimitCreditCode.update({ where: { id: '<UUID>' }, data: { code: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.appLimitCreditCode.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.appLimitCreditCodeItem`

CRUD operations for AppLimitCreditCodeItem records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `amount` | BigInt | Yes |
| `creditCodeId` | UUID | Yes |
| `creditType` | String | Yes |
| `defaultLimitId` | UUID | Yes |
| `id` | UUID | No |

**Operations:**

```typescript
// List all appLimitCreditCodeItem records
const items = await db.appLimitCreditCodeItem.findMany({ select: { amount: true, creditCodeId: true, creditType: true, defaultLimitId: true, id: true } }).execute();

// Get one by id
const item = await db.appLimitCreditCodeItem.findOne({ id: '<UUID>', select: { amount: true, creditCodeId: true, creditType: true, defaultLimitId: true, id: true } }).execute();

// Create
const created = await db.appLimitCreditCodeItem.create({ data: { amount: '<BigInt>', creditCodeId: '<UUID>', creditType: '<String>', defaultLimitId: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.appLimitCreditCodeItem.update({ where: { id: '<UUID>' }, data: { amount: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.appLimitCreditCodeItem.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.appLimitCredit`

CRUD operations for AppLimitCredit records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `amount` | BigInt | Yes |
| `creditType` | String | Yes |
| `defaultLimitId` | UUID | Yes |
| `id` | UUID | No |
| `reason` | String | Yes |

**Operations:**

```typescript
// List all appLimitCredit records
const items = await db.appLimitCredit.findMany({ select: { actorId: true, amount: true, creditType: true, defaultLimitId: true, id: true, reason: true } }).execute();

// Get one by id
const item = await db.appLimitCredit.findOne({ id: '<UUID>', select: { actorId: true, amount: true, creditType: true, defaultLimitId: true, id: true, reason: true } }).execute();

// Create
const created = await db.appLimitCredit.create({ data: { actorId: '<UUID>', amount: '<BigInt>', creditType: '<String>', defaultLimitId: '<UUID>', reason: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.appLimitCredit.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.appLimitCredit.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.appLimitCreditRedemption`

CRUD operations for AppLimitCreditRedemption records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `creditCodeId` | UUID | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `id` | UUID | No |
| `organizationId` | UUID | Yes |

**Operations:**

```typescript
// List all appLimitCreditRedemption records
const items = await db.appLimitCreditRedemption.findMany({ select: { creditCodeId: true, entityId: true, entityType: true, id: true, organizationId: true } }).execute();

// Get one by id
const item = await db.appLimitCreditRedemption.findOne({ id: '<UUID>', select: { creditCodeId: true, entityId: true, entityType: true, id: true, organizationId: true } }).execute();

// Create
const created = await db.appLimitCreditRedemption.create({ data: { creditCodeId: '<UUID>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.appLimitCreditRedemption.update({ where: { id: '<UUID>' }, data: { creditCodeId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.appLimitCreditRedemption.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.appLimitDefault`

CRUD operations for AppLimitDefault records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `id` | UUID | No |
| `max` | BigInt | Yes |
| `name` | String | Yes |
| `softMax` | BigInt | Yes |

**Operations:**

```typescript
// List all appLimitDefault records
const items = await db.appLimitDefault.findMany({ select: { id: true, max: true, name: true, softMax: true } }).execute();

// Get one by id
const item = await db.appLimitDefault.findOne({ id: '<UUID>', select: { id: true, max: true, name: true, softMax: true } }).execute();

// Create
const created = await db.appLimitDefault.create({ data: { max: '<BigInt>', name: '<String>', softMax: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.appLimitDefault.update({ where: { id: '<UUID>' }, data: { max: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.appLimitDefault.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.appLimitEvent`

CRUD operations for AppLimitEvent records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `createdAt` | Datetime | No |
| `delta` | BigInt | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `eventType` | String | Yes |
| `id` | UUID | No |
| `maxAtEvent` | BigInt | Yes |
| `name` | String | Yes |
| `numAfter` | BigInt | Yes |
| `numBefore` | BigInt | Yes |
| `organizationId` | UUID | Yes |
| `reason` | String | Yes |

**Operations:**

```typescript
// List all appLimitEvent records
const items = await db.appLimitEvent.findMany({ select: { actorId: true, createdAt: true, delta: true, entityId: true, entityType: true, eventType: true, id: true, maxAtEvent: true, name: true, numAfter: true, numBefore: true, organizationId: true, reason: true } }).execute();

// Get one by id
const item = await db.appLimitEvent.findOne({ id: '<UUID>', select: { actorId: true, createdAt: true, delta: true, entityId: true, entityType: true, eventType: true, id: true, maxAtEvent: true, name: true, numAfter: true, numBefore: true, organizationId: true, reason: true } }).execute();

// Create
const created = await db.appLimitEvent.create({ data: { actorId: '<UUID>', delta: '<BigInt>', entityId: '<UUID>', entityType: '<String>', eventType: '<String>', maxAtEvent: '<BigInt>', name: '<String>', numAfter: '<BigInt>', numBefore: '<BigInt>', organizationId: '<UUID>', reason: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.appLimitEvent.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.appLimitEvent.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.appLimitWarning`

CRUD operations for AppLimitWarning records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `id` | UUID | No |
| `name` | String | Yes |
| `taskIdentifier` | String | Yes |
| `thresholdValue` | BigInt | Yes |
| `warningType` | String | Yes |

**Operations:**

```typescript
// List all appLimitWarning records
const items = await db.appLimitWarning.findMany({ select: { id: true, name: true, taskIdentifier: true, thresholdValue: true, warningType: true } }).execute();

// Get one by id
const item = await db.appLimitWarning.findOne({ id: '<UUID>', select: { id: true, name: true, taskIdentifier: true, thresholdValue: true, warningType: true } }).execute();

// Create
const created = await db.appLimitWarning.create({ data: { name: '<String>', taskIdentifier: '<String>', thresholdValue: '<BigInt>', warningType: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.appLimitWarning.update({ where: { id: '<UUID>' }, data: { name: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.appLimitWarning.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingBalance`

CRUD operations for BillingBalance records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `allowOverflow` | Boolean | Yes |
| `currentUsage` | BigFloat | Yes |
| `effectiveLimit` | BigFloat | Yes |
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `meterSlug` | String | Yes |
| `monthlySpendLimit` | BigFloat | Yes |
| `monthlySpendUsed` | BigFloat | Yes |
| `nextExpiresAt` | Datetime | Yes |
| `periodCredits` | BigFloat | Yes |
| `periodStart` | Datetime | Yes |
| `planLimit` | BigFloat | Yes |
| `purchasedCredits` | BigFloat | Yes |
| `rolloverCredits` | BigFloat | Yes |
| `spendPeriodStart` | Datetime | Yes |

**Operations:**

```typescript
// List all billingBalance records
const items = await db.billingBalance.findMany({ select: { allowOverflow: true, currentUsage: true, effectiveLimit: true, entityId: true, id: true, meterSlug: true, monthlySpendLimit: true, monthlySpendUsed: true, nextExpiresAt: true, periodCredits: true, periodStart: true, planLimit: true, purchasedCredits: true, rolloverCredits: true, spendPeriodStart: true } }).execute();

// Get one by id
const item = await db.billingBalance.findOne({ id: '<UUID>', select: { allowOverflow: true, currentUsage: true, effectiveLimit: true, entityId: true, id: true, meterSlug: true, monthlySpendLimit: true, monthlySpendUsed: true, nextExpiresAt: true, periodCredits: true, periodStart: true, planLimit: true, purchasedCredits: true, rolloverCredits: true, spendPeriodStart: true } }).execute();

// Update
const updated = await db.billingBalance.update({ where: { id: '<UUID>' }, data: { allowOverflow: '<Boolean>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingBalance.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingCustomer`

CRUD operations for BillingCustomer records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `entityId` | UUID | Yes |
| `externalCustomerId` | String | Yes |
| `id` | UUID | No |
| `metadata` | JSON | Yes |
| `provider` | String | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all billingCustomer records
const items = await db.billingCustomer.findMany({ select: { createdAt: true, entityId: true, externalCustomerId: true, id: true, metadata: true, provider: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.billingCustomer.findOne({ id: '<UUID>', select: { createdAt: true, entityId: true, externalCustomerId: true, id: true, metadata: true, provider: true, updatedAt: true } }).execute();

// Update
const updated = await db.billingCustomer.update({ where: { id: '<UUID>' }, data: { entityId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingCustomer.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingCustomerOverviewRecord`

CRUD operations for BillingCustomerOverviewRecord records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `customerSince` | Datetime | Yes |
| `entityId` | UUID | Yes |
| `externalCustomerId` | String | Yes |
| `lifecycle` | String | Yes |
| `live` | Boolean | Yes |
| `planId` | UUID | Yes |
| `planStartedAt` | Datetime | Yes |
| `reviewReason` | String | Yes |
| `scheduledEffectiveAt` | Datetime | Yes |
| `scheduledPlanPricingId` | UUID | Yes |
| `scheduledState` | String | Yes |
| `usagePeak` | BigFloat | Yes |

**Operations:**

```typescript
// List all billingCustomerOverviewRecord records
const items = await db.billingCustomerOverviewRecord.findMany({ select: { customerSince: true, entityId: true, externalCustomerId: true, lifecycle: true, live: true, planId: true, planStartedAt: true, reviewReason: true, scheduledEffectiveAt: true, scheduledPlanPricingId: true, scheduledState: true, usagePeak: true } }).execute();

// Get one by id
const item = await db.billingCustomerOverviewRecord.findOne({ id: '<UUID>', select: { customerSince: true, entityId: true, externalCustomerId: true, lifecycle: true, live: true, planId: true, planStartedAt: true, reviewReason: true, scheduledEffectiveAt: true, scheduledPlanPricingId: true, scheduledState: true, usagePeak: true } }).execute();

// Update
const updated = await db.billingCustomerOverviewRecord.update({ where: { id: '<UUID>' }, data: { customerSince: '<Datetime>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingCustomerOverviewRecord.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingDispute`

CRUD operations for BillingDispute records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `amount` | BigInt | Yes |
| `closedAt` | Datetime | Yes |
| `createdAt` | Datetime | No |
| `creditAmount` | BigInt | Yes |
| `creditsReversed` | Boolean | Yes |
| `currency` | String | Yes |
| `entityId` | UUID | Yes |
| `evidenceDueBy` | Datetime | Yes |
| `externalChargeId` | String | Yes |
| `externalDisputeId` | String | Yes |
| `id` | UUID | No |
| `metadata` | JSON | Yes |
| `meterSlug` | String | Yes |
| `openedAt` | Datetime | Yes |
| `provider` | String | Yes |
| `reason` | String | Yes |
| `status` | String | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all billingDispute records
const items = await db.billingDispute.findMany({ select: { amount: true, closedAt: true, createdAt: true, creditAmount: true, creditsReversed: true, currency: true, entityId: true, evidenceDueBy: true, externalChargeId: true, externalDisputeId: true, id: true, metadata: true, meterSlug: true, openedAt: true, provider: true, reason: true, status: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.billingDispute.findOne({ id: '<UUID>', select: { amount: true, closedAt: true, createdAt: true, creditAmount: true, creditsReversed: true, currency: true, entityId: true, evidenceDueBy: true, externalChargeId: true, externalDisputeId: true, id: true, metadata: true, meterSlug: true, openedAt: true, provider: true, reason: true, status: true, updatedAt: true } }).execute();

// Update
const updated = await db.billingDispute.update({ where: { id: '<UUID>' }, data: { amount: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingDispute.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingHealth`

CRUD operations for BillingHealth records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `checkedAt` | Datetime | Yes |
| `checks` | JSON | Yes |
| `databaseId` | UUID | Yes |
| `id` | UUID | No |
| `nextStep` | String | Yes |
| `ready` | Boolean | Yes |

**Operations:**

```typescript
// List all billingHealth records
const items = await db.billingHealth.findMany({ select: { checkedAt: true, checks: true, databaseId: true, id: true, nextStep: true, ready: true } }).execute();

// Get one by id
const item = await db.billingHealth.findOne({ id: '<UUID>', select: { checkedAt: true, checks: true, databaseId: true, id: true, nextStep: true, ready: true } }).execute();

// Update
const updated = await db.billingHealth.update({ where: { id: '<UUID>' }, data: { checkedAt: '<Datetime>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingHealth.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingInvoice`

CRUD operations for BillingInvoice records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `amountDue` | BigInt | Yes |
| `amountPaid` | BigInt | Yes |
| `billingReason` | String | Yes |
| `createdAt` | Datetime | No |
| `currency` | String | Yes |
| `entityId` | UUID | Yes |
| `externalCustomerId` | String | Yes |
| `externalInvoiceId` | String | Yes |
| `externalSubscriptionId` | String | Yes |
| `hostedInvoiceUrl` | String | Yes |
| `id` | UUID | No |
| `invoicePdf` | String | Yes |
| `metadata` | JSON | Yes |
| `paidAt` | Datetime | Yes |
| `periodEnd` | Datetime | Yes |
| `periodStart` | Datetime | Yes |
| `provider` | String | Yes |
| `status` | String | Yes |
| `updatedAt` | Datetime | No |
| `voidedAt` | Datetime | Yes |

**Operations:**

```typescript
// List all billingInvoice records
const items = await db.billingInvoice.findMany({ select: { amountDue: true, amountPaid: true, billingReason: true, createdAt: true, currency: true, entityId: true, externalCustomerId: true, externalInvoiceId: true, externalSubscriptionId: true, hostedInvoiceUrl: true, id: true, invoicePdf: true, metadata: true, paidAt: true, periodEnd: true, periodStart: true, provider: true, status: true, updatedAt: true, voidedAt: true } }).execute();

// Get one by id
const item = await db.billingInvoice.findOne({ id: '<UUID>', select: { amountDue: true, amountPaid: true, billingReason: true, createdAt: true, currency: true, entityId: true, externalCustomerId: true, externalInvoiceId: true, externalSubscriptionId: true, hostedInvoiceUrl: true, id: true, invoicePdf: true, metadata: true, paidAt: true, periodEnd: true, periodStart: true, provider: true, status: true, updatedAt: true, voidedAt: true } }).execute();

// Update
const updated = await db.billingInvoice.update({ where: { id: '<UUID>' }, data: { amountDue: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingInvoice.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingOperation`

CRUD operations for BillingOperation records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `action` | String | Yes |
| `createdAt` | Datetime | No |
| `createdBy` | UUID | Yes |
| `deadlineAt` | Datetime | Yes |
| `entityId` | UUID | Yes |
| `errorCode` | String | Yes |
| `id` | UUID | No |
| `providerReference` | String | Yes |
| `retryable` | Boolean | Yes |
| `state` | String | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all billingOperation records
const items = await db.billingOperation.findMany({ select: { action: true, createdAt: true, createdBy: true, deadlineAt: true, entityId: true, errorCode: true, id: true, providerReference: true, retryable: true, state: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.billingOperation.findOne({ id: '<UUID>', select: { action: true, createdAt: true, createdBy: true, deadlineAt: true, entityId: true, errorCode: true, id: true, providerReference: true, retryable: true, state: true, updatedAt: true } }).execute();

// Update
const updated = await db.billingOperation.update({ where: { id: '<UUID>' }, data: { action: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingOperation.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingPaymentsAfterEndRecord`

CRUD operations for BillingPaymentsAfterEndRecord records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `amountPaid` | BigInt | Yes |
| `currency` | String | Yes |
| `endedAt` | Datetime | Yes |
| `entityId` | UUID | Yes |
| `externalInvoiceId` | String | Yes |
| `externalSubscriptionId` | String | Yes |
| `hostedInvoiceUrl` | String | Yes |
| `paidAt` | Datetime | Yes |

**Operations:**

```typescript
// List all billingPaymentsAfterEndRecord records
const items = await db.billingPaymentsAfterEndRecord.findMany({ select: { amountPaid: true, currency: true, endedAt: true, entityId: true, externalInvoiceId: true, externalSubscriptionId: true, hostedInvoiceUrl: true, paidAt: true } }).execute();

// Get one by id
const item = await db.billingPaymentsAfterEndRecord.findOne({ id: '<UUID>', select: { amountPaid: true, currency: true, endedAt: true, entityId: true, externalInvoiceId: true, externalSubscriptionId: true, hostedInvoiceUrl: true, paidAt: true } }).execute();

// Update
const updated = await db.billingPaymentsAfterEndRecord.update({ where: { id: '<UUID>' }, data: { amountPaid: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingPaymentsAfterEndRecord.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingPrice`

CRUD operations for BillingPrice records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `externalPriceId` | String | Yes |
| `id` | UUID | No |
| `metadata` | JSON | Yes |
| `provider` | String | Yes |
| `resourceId` | UUID | Yes |

**Operations:**

```typescript
// List all billingPrice records
const items = await db.billingPrice.findMany({ select: { createdAt: true, externalPriceId: true, id: true, metadata: true, provider: true, resourceId: true } }).execute();

// Get one by id
const item = await db.billingPrice.findOne({ id: '<UUID>', select: { createdAt: true, externalPriceId: true, id: true, metadata: true, provider: true, resourceId: true } }).execute();

// Update
const updated = await db.billingPrice.update({ where: { id: '<UUID>' }, data: { externalPriceId: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingPrice.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingProduct`

CRUD operations for BillingProduct records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `externalProductId` | String | Yes |
| `id` | UUID | No |
| `metadata` | JSON | Yes |
| `provider` | String | Yes |
| `resourceId` | UUID | Yes |

**Operations:**

```typescript
// List all billingProduct records
const items = await db.billingProduct.findMany({ select: { createdAt: true, externalProductId: true, id: true, metadata: true, provider: true, resourceId: true } }).execute();

// Get one by id
const item = await db.billingProduct.findOne({ id: '<UUID>', select: { createdAt: true, externalProductId: true, id: true, metadata: true, provider: true, resourceId: true } }).execute();

// Update
const updated = await db.billingProduct.update({ where: { id: '<UUID>' }, data: { externalProductId: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingProduct.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingProviderState`

CRUD operations for BillingProviderState records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `entityId` | UUID | Yes |
| `externalSubscriptionId` | String | Yes |
| `graceDeadlineAt` | Datetime | Yes |
| `id` | UUID | No |
| `lastCheckedAt` | Datetime | Yes |
| `lastProviderEventAt` | Datetime | Yes |
| `lifecycle` | String | Yes |
| `pastDueSince` | Datetime | Yes |
| `providerStatus` | String | Yes |
| `reviewReason` | String | Yes |
| `scheduledEffectiveAt` | Datetime | Yes |
| `scheduledPlanPricingId` | UUID | Yes |
| `scheduledState` | String | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all billingProviderState records
const items = await db.billingProviderState.findMany({ select: { createdAt: true, entityId: true, externalSubscriptionId: true, graceDeadlineAt: true, id: true, lastCheckedAt: true, lastProviderEventAt: true, lifecycle: true, pastDueSince: true, providerStatus: true, reviewReason: true, scheduledEffectiveAt: true, scheduledPlanPricingId: true, scheduledState: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.billingProviderState.findOne({ id: '<UUID>', select: { createdAt: true, entityId: true, externalSubscriptionId: true, graceDeadlineAt: true, id: true, lastCheckedAt: true, lastProviderEventAt: true, lifecycle: true, pastDueSince: true, providerStatus: true, reviewReason: true, scheduledEffectiveAt: true, scheduledPlanPricingId: true, scheduledState: true, updatedAt: true } }).execute();

// Update
const updated = await db.billingProviderState.update({ where: { id: '<UUID>' }, data: { entityId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingProviderState.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingRefund`

CRUD operations for BillingRefund records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `amount` | BigInt | Yes |
| `createdAt` | Datetime | No |
| `creditAmount` | BigInt | Yes |
| `currency` | String | Yes |
| `entityId` | UUID | Yes |
| `externalChargeId` | String | Yes |
| `externalRefundId` | String | Yes |
| `id` | UUID | No |
| `metadata` | JSON | Yes |
| `meterSlug` | String | Yes |
| `provider` | String | Yes |
| `reason` | String | Yes |
| `status` | String | Yes |

**Operations:**

```typescript
// List all billingRefund records
const items = await db.billingRefund.findMany({ select: { amount: true, createdAt: true, creditAmount: true, currency: true, entityId: true, externalChargeId: true, externalRefundId: true, id: true, metadata: true, meterSlug: true, provider: true, reason: true, status: true } }).execute();

// Get one by id
const item = await db.billingRefund.findOne({ id: '<UUID>', select: { amount: true, createdAt: true, creditAmount: true, currency: true, entityId: true, externalChargeId: true, externalRefundId: true, id: true, metadata: true, meterSlug: true, provider: true, reason: true, status: true } }).execute();

// Update
const updated = await db.billingRefund.update({ where: { id: '<UUID>' }, data: { amount: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingRefund.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingRevenueSummaryRecord`

CRUD operations for BillingRevenueSummaryRecord records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `currency` | String | Yes |
| `customers` | BigInt | Yes |
| `lifecycle` | String | Yes |
| `mrrMinor` | BigInt | Yes |
| `paying` | BigInt | Yes |
| `planId` | UUID | Yes |

**Operations:**

```typescript
// List all billingRevenueSummaryRecord records
const items = await db.billingRevenueSummaryRecord.findMany({ select: { currency: true, customers: true, lifecycle: true, mrrMinor: true, paying: true, planId: true } }).execute();

// Get one by id
const item = await db.billingRevenueSummaryRecord.findOne({ id: '<UUID>', select: { currency: true, customers: true, lifecycle: true, mrrMinor: true, paying: true, planId: true } }).execute();

// Update
const updated = await db.billingRevenueSummaryRecord.update({ where: { id: '<UUID>' }, data: { currency: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingRevenueSummaryRecord.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingRevenueTrendRecord`

CRUD operations for BillingRevenueTrendRecord records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `amountMinor` | BigInt | Yes |
| `currency` | String | Yes |
| `month` | String | Yes |

**Operations:**

```typescript
// List all billingRevenueTrendRecord records
const items = await db.billingRevenueTrendRecord.findMany({ select: { amountMinor: true, currency: true, month: true } }).execute();

// Get one by id
const item = await db.billingRevenueTrendRecord.findOne({ id: '<UUID>', select: { amountMinor: true, currency: true, month: true } }).execute();

// Update
const updated = await db.billingRevenueTrendRecord.update({ where: { id: '<UUID>' }, data: { amountMinor: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingRevenueTrendRecord.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingSubscription`

CRUD operations for BillingSubscription records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `cancelAt` | Datetime | Yes |
| `createdAt` | Datetime | No |
| `currentPeriodEnd` | Datetime | Yes |
| `currentPeriodStart` | Datetime | Yes |
| `entityId` | UUID | Yes |
| `externalSubscriptionId` | String | Yes |
| `externalSubscriptionItemId` | String | Yes |
| `id` | UUID | No |
| `metadata` | JSON | Yes |
| `provider` | String | Yes |
| `resourceId` | UUID | Yes |
| `status` | String | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all billingSubscription records
const items = await db.billingSubscription.findMany({ select: { cancelAt: true, createdAt: true, currentPeriodEnd: true, currentPeriodStart: true, entityId: true, externalSubscriptionId: true, externalSubscriptionItemId: true, id: true, metadata: true, provider: true, resourceId: true, status: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.billingSubscription.findOne({ id: '<UUID>', select: { cancelAt: true, createdAt: true, currentPeriodEnd: true, currentPeriodStart: true, entityId: true, externalSubscriptionId: true, externalSubscriptionItemId: true, id: true, metadata: true, provider: true, resourceId: true, status: true, updatedAt: true } }).execute();

// Update
const updated = await db.billingSubscription.update({ where: { id: '<UUID>' }, data: { cancelAt: '<Datetime>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingSubscription.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.billingUsageSummary`

CRUD operations for BillingUsageSummary records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `creditsConsumed` | BigFloat | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `id` | UUID | No |
| `meterSlug` | String | Yes |
| `organizationId` | UUID | Yes |
| `overageUnits` | BigFloat | Yes |
| `periodEnd` | Datetime | Yes |
| `periodStart` | Datetime | Yes |
| `planLimit` | BigFloat | Yes |
| `quantityUsed` | BigFloat | Yes |

**Operations:**

```typescript
// List all billingUsageSummary records
const items = await db.billingUsageSummary.findMany({ select: { creditsConsumed: true, entityId: true, entityType: true, id: true, meterSlug: true, organizationId: true, overageUnits: true, periodEnd: true, periodStart: true, planLimit: true, quantityUsed: true } }).execute();

// Get one by id
const item = await db.billingUsageSummary.findOne({ id: '<UUID>', select: { creditsConsumed: true, entityId: true, entityType: true, id: true, meterSlug: true, organizationId: true, overageUnits: true, periodEnd: true, periodStart: true, planLimit: true, quantityUsed: true } }).execute();

// Create
const created = await db.billingUsageSummary.create({ data: { creditsConsumed: '<BigFloat>', entityId: '<UUID>', entityType: '<String>', meterSlug: '<String>', organizationId: '<UUID>', overageUnits: '<BigFloat>', periodEnd: '<Datetime>', periodStart: '<Datetime>', planLimit: '<BigFloat>', quantityUsed: '<BigFloat>' }, select: { id: true } }).execute();

// Update
const updated = await db.billingUsageSummary.update({ where: { id: '<UUID>' }, data: { creditsConsumed: '<BigFloat>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.billingUsageSummary.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.computeUsageLog`

CRUD operations for ComputeUsageLog records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `completedAt` | Datetime | Yes |
| `databaseId` | UUID | Yes |
| `durationMs` | Int | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `error` | String | Yes |
| `id` | UUID | No |
| `invocationId` | UUID | Yes |
| `jobId` | BigInt | Yes |
| `metadata` | JSON | Yes |
| `namespaceId` | UUID | Yes |
| `organizationId` | UUID | Yes |
| `principalId` | UUID | Yes |
| `status` | String | Yes |
| `taskIdentifier` | String | Yes |

**Operations:**

```typescript
// List all computeUsageLog records
const items = await db.computeUsageLog.findMany({ select: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } }).execute();

// Get one by id
const item = await db.computeUsageLog.findOne({ id: '<UUID>', select: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } }).execute();

// Create
const created = await db.computeUsageLog.create({ data: { actorId: '<UUID>', completedAt: '<Datetime>', databaseId: '<UUID>', durationMs: '<Int>', entityId: '<UUID>', entityType: '<String>', error: '<String>', invocationId: '<UUID>', jobId: '<BigInt>', metadata: '<JSON>', namespaceId: '<UUID>', organizationId: '<UUID>', principalId: '<UUID>', status: '<String>', taskIdentifier: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.computeUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.computeUsageLog.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.computeUsageSummary`

CRUD operations for ComputeUsageSummary records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `databaseId` | UUID | Yes |
| `date` | Date | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `failed` | BigInt | Yes |
| `id` | UUID | No |
| `invocationCalls` | BigInt | Yes |
| `maxDurationMs` | Int | Yes |
| `minDurationMs` | Int | Yes |
| `namespaceId` | UUID | Yes |
| `organizationId` | UUID | Yes |
| `successful` | BigInt | Yes |
| `taskIdentifier` | String | Yes |
| `totalCalls` | BigInt | Yes |
| `totalDurationMs` | BigInt | Yes |
| `totalStorageBytes` | BigInt | Yes |

**Operations:**

```typescript
// List all computeUsageSummary records
const items = await db.computeUsageSummary.findMany({ select: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } }).execute();

// Get one by id
const item = await db.computeUsageSummary.findOne({ id: '<UUID>', select: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } }).execute();

// Create
const created = await db.computeUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', invocationCalls: '<BigInt>', maxDurationMs: '<Int>', minDurationMs: '<Int>', namespaceId: '<UUID>', organizationId: '<UUID>', successful: '<BigInt>', taskIdentifier: '<String>', totalCalls: '<BigInt>', totalDurationMs: '<BigInt>', totalStorageBytes: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.computeUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.computeUsageSummary.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.creditPack`

CRUD operations for CreditPack records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `amount` | BigInt | Yes |
| `createdAt` | Datetime | No |
| `creditType` | String | Yes |
| `currency` | String | Yes |
| `description` | String | Yes |
| `displayName` | String | Yes |
| `expiresAfter` | Interval | Yes |
| `id` | UUID | No |
| `isActive` | Boolean | Yes |
| `meterId` | UUID | Yes |
| `price` | BigInt | Yes |
| `slug` | String | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all creditPack records
const items = await db.creditPack.findMany({ select: { amount: true, createdAt: true, creditType: true, currency: true, description: true, displayName: true, expiresAfter: true, id: true, isActive: true, meterId: true, price: true, slug: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.creditPack.findOne({ id: '<UUID>', select: { amount: true, createdAt: true, creditType: true, currency: true, description: true, displayName: true, expiresAfter: true, id: true, isActive: true, meterId: true, price: true, slug: true, updatedAt: true } }).execute();

// Create
const created = await db.creditPack.create({ data: { amount: '<BigInt>', creditType: '<String>', currency: '<String>', description: '<String>', displayName: '<String>', expiresAfter: '<Interval>', isActive: '<Boolean>', meterId: '<UUID>', price: '<BigInt>', slug: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.creditPack.update({ where: { id: '<UUID>' }, data: { amount: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.creditPack.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.inferencePrice`

CRUD operations for InferencePrice records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `cacheReadPerMillion` | BigFloat | Yes |
| `cacheWritePerMillion` | BigFloat | Yes |
| `createdAt` | Datetime | No |
| `currency` | String | Yes |
| `effectiveFrom` | Datetime | Yes |
| `effectiveTo` | Datetime | Yes |
| `id` | UUID | No |
| `inputPerMillion` | BigFloat | Yes |
| `metadata` | JSON | Yes |
| `model` | String | Yes |
| `outputPerMillion` | BigFloat | Yes |
| `provider` | String | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all inferencePrice records
const items = await db.inferencePrice.findMany({ select: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.inferencePrice.findOne({ id: '<UUID>', select: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } }).execute();

// Create
const created = await db.inferencePrice.create({ data: { cacheReadPerMillion: '<BigFloat>', cacheWritePerMillion: '<BigFloat>', currency: '<String>', effectiveFrom: '<Datetime>', effectiveTo: '<Datetime>', inputPerMillion: '<BigFloat>', metadata: '<JSON>', model: '<String>', outputPerMillion: '<BigFloat>', provider: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.inferencePrice.update({ where: { id: '<UUID>' }, data: { cacheReadPerMillion: '<BigFloat>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.inferencePrice.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.inferenceUsageLog`

CRUD operations for InferenceUsageLog records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `attempt` | Int | Yes |
| `cacheReadTokens` | BigInt | Yes |
| `cacheWriteTokens` | BigInt | Yes |
| `chunksRetrieved` | Int | Yes |
| `cost` | BigFloat | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `embeddingLatencyMs` | Int | Yes |
| `embeddingModel` | String | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `errorType` | String | Yes |
| `id` | UUID | No |
| `inputTokens` | BigInt | Yes |
| `invocationId` | UUID | Yes |
| `jobId` | BigInt | Yes |
| `latencyMs` | Int | Yes |
| `metadata` | JSON | Yes |
| `model` | String | Yes |
| `operation` | String | Yes |
| `organizationId` | UUID | Yes |
| `outputTokens` | BigInt | Yes |
| `priceId` | UUID | Yes |
| `principalId` | UUID | Yes |
| `provider` | String | Yes |
| `ragEnabled` | Boolean | Yes |
| `rawUsage` | JSON | Yes |
| `requestId` | UUID | Yes |
| `runId` | UUID | Yes |
| `service` | String | Yes |
| `status` | String | Yes |
| `totalTokens` | BigInt | Yes |

**Operations:**

```typescript
// List all inferenceUsageLog records
const items = await db.inferenceUsageLog.findMany({ select: { actorId: true, attempt: true, cacheReadTokens: true, cacheWriteTokens: true, chunksRetrieved: true, cost: true, createdAt: true, databaseId: true, embeddingLatencyMs: true, embeddingModel: true, entityId: true, entityType: true, errorType: true, id: true, inputTokens: true, invocationId: true, jobId: true, latencyMs: true, metadata: true, model: true, operation: true, organizationId: true, outputTokens: true, priceId: true, principalId: true, provider: true, ragEnabled: true, rawUsage: true, requestId: true, runId: true, service: true, status: true, totalTokens: true } }).execute();

// Get one by id
const item = await db.inferenceUsageLog.findOne({ id: '<UUID>', select: { actorId: true, attempt: true, cacheReadTokens: true, cacheWriteTokens: true, chunksRetrieved: true, cost: true, createdAt: true, databaseId: true, embeddingLatencyMs: true, embeddingModel: true, entityId: true, entityType: true, errorType: true, id: true, inputTokens: true, invocationId: true, jobId: true, latencyMs: true, metadata: true, model: true, operation: true, organizationId: true, outputTokens: true, priceId: true, principalId: true, provider: true, ragEnabled: true, rawUsage: true, requestId: true, runId: true, service: true, status: true, totalTokens: true } }).execute();

// Create
const created = await db.inferenceUsageLog.create({ data: { actorId: '<UUID>', attempt: '<Int>', cacheReadTokens: '<BigInt>', cacheWriteTokens: '<BigInt>', chunksRetrieved: '<Int>', cost: '<BigFloat>', databaseId: '<UUID>', embeddingLatencyMs: '<Int>', embeddingModel: '<String>', entityId: '<UUID>', entityType: '<String>', errorType: '<String>', inputTokens: '<BigInt>', invocationId: '<UUID>', jobId: '<BigInt>', latencyMs: '<Int>', metadata: '<JSON>', model: '<String>', operation: '<String>', organizationId: '<UUID>', outputTokens: '<BigInt>', priceId: '<UUID>', principalId: '<UUID>', provider: '<String>', ragEnabled: '<Boolean>', rawUsage: '<JSON>', requestId: '<UUID>', runId: '<UUID>', service: '<String>', status: '<String>', totalTokens: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.inferenceUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.inferenceUsageLog.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.inferenceUsageSummary`

CRUD operations for InferenceUsageSummary records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `databaseId` | UUID | Yes |
| `date` | Date | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `id` | UUID | No |
| `model` | String | Yes |
| `operation` | String | Yes |
| `organizationId` | UUID | Yes |
| `requestCount` | BigInt | Yes |
| `service` | String | Yes |
| `totalLatencyMs` | BigInt | Yes |
| `totalTokens` | BigInt | Yes |

**Operations:**

```typescript
// List all inferenceUsageSummary records
const items = await db.inferenceUsageSummary.findMany({ select: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } }).execute();

// Get one by id
const item = await db.inferenceUsageSummary.findOne({ id: '<UUID>', select: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } }).execute();

// Create
const created = await db.inferenceUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', model: '<String>', operation: '<String>', organizationId: '<UUID>', requestCount: '<BigInt>', service: '<String>', totalLatencyMs: '<BigInt>', totalTokens: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.inferenceUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.inferenceUsageSummary.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.ledger`

CRUD operations for Ledger records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `createdAt` | Datetime | No |
| `delta` | BigFloat | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `entryType` | String | Yes |
| `id` | UUID | No |
| `idempotencyKey` | String | Yes |
| `ledgerClass` | String | Yes |
| `metadata` | JSON | Yes |
| `meterSlug` | String | Yes |
| `organizationId` | UUID | Yes |
| `sourceId` | String | Yes |
| `sourceType` | String | Yes |
| `usageAfter` | BigFloat | Yes |

**Operations:**

```typescript
// List all ledger records
const items = await db.ledger.findMany({ select: { createdAt: true, delta: true, entityId: true, entityType: true, entryType: true, id: true, idempotencyKey: true, ledgerClass: true, metadata: true, meterSlug: true, organizationId: true, sourceId: true, sourceType: true, usageAfter: true } }).execute();

// Get one by id
const item = await db.ledger.findOne({ id: '<UUID>', select: { createdAt: true, delta: true, entityId: true, entityType: true, entryType: true, id: true, idempotencyKey: true, ledgerClass: true, metadata: true, meterSlug: true, organizationId: true, sourceId: true, sourceType: true, usageAfter: true } }).execute();

// Create
const created = await db.ledger.create({ data: { delta: '<BigFloat>', entityId: '<UUID>', entityType: '<String>', entryType: '<String>', idempotencyKey: '<String>', ledgerClass: '<String>', metadata: '<JSON>', meterSlug: '<String>', organizationId: '<UUID>', sourceId: '<String>', sourceType: '<String>', usageAfter: '<BigFloat>' }, select: { id: true } }).execute();

// Update
const updated = await db.ledger.update({ where: { id: '<UUID>' }, data: { delta: '<BigFloat>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.ledger.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.meter`

CRUD operations for Meter records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `categoryMeter` | String | Yes |
| `creditCost` | BigFloat | Yes |
| `displayName` | String | Yes |
| `id` | UUID | No |
| `isActive` | Boolean | Yes |
| `meterType` | String | Yes |
| `periodInterval` | Interval | Yes |
| `rolloverCap` | BigInt | Yes |
| `slug` | String | Yes |
| `unit` | String | Yes |

**Operations:**

```typescript
// List all meter records
const items = await db.meter.findMany({ select: { categoryMeter: true, creditCost: true, displayName: true, id: true, isActive: true, meterType: true, periodInterval: true, rolloverCap: true, slug: true, unit: true } }).execute();

// Get one by id
const item = await db.meter.findOne({ id: '<UUID>', select: { categoryMeter: true, creditCost: true, displayName: true, id: true, isActive: true, meterType: true, periodInterval: true, rolloverCap: true, slug: true, unit: true } }).execute();

// Create
const created = await db.meter.create({ data: { categoryMeter: '<String>', creditCost: '<BigFloat>', displayName: '<String>', isActive: '<Boolean>', meterType: '<String>', periodInterval: '<Interval>', rolloverCap: '<BigInt>', slug: '<String>', unit: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.meter.update({ where: { id: '<UUID>' }, data: { categoryMeter: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.meter.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.meterCredit`

CRUD operations for MeterCredit records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `amount` | BigInt | Yes |
| `createdAt` | Datetime | No |
| `creditType` | String | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `expiresAt` | Datetime | Yes |
| `externalEventId` | String | Yes |
| `id` | UUID | No |
| `ledgerEntryType` | String | Yes |
| `meterId` | UUID | Yes |
| `organizationId` | UUID | Yes |
| `provider` | String | Yes |
| `reason` | String | Yes |
| `remaining` | BigFloat | Yes |

**Operations:**

```typescript
// List all meterCredit records
const items = await db.meterCredit.findMany({ select: { amount: true, createdAt: true, creditType: true, entityId: true, entityType: true, expiresAt: true, externalEventId: true, id: true, ledgerEntryType: true, meterId: true, organizationId: true, provider: true, reason: true, remaining: true } }).execute();

// Get one by id
const item = await db.meterCredit.findOne({ id: '<UUID>', select: { amount: true, createdAt: true, creditType: true, entityId: true, entityType: true, expiresAt: true, externalEventId: true, id: true, ledgerEntryType: true, meterId: true, organizationId: true, provider: true, reason: true, remaining: true } }).execute();

// Create
const created = await db.meterCredit.create({ data: { amount: '<BigInt>', creditType: '<String>', entityId: '<UUID>', entityType: '<String>', expiresAt: '<Datetime>', externalEventId: '<String>', ledgerEntryType: '<String>', meterId: '<UUID>', organizationId: '<UUID>', provider: '<String>', reason: '<String>', remaining: '<BigFloat>' }, select: { id: true } }).execute();

// Update
const updated = await db.meterCredit.update({ where: { id: '<UUID>' }, data: { amount: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.meterCredit.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.meterDefault`

CRUD operations for MeterDefault records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `categoryMeter` | String | Yes |
| `creditCost` | BigFloat | Yes |
| `defaultPlanLimit` | BigInt | Yes |
| `displayName` | String | Yes |
| `id` | UUID | No |
| `isActive` | Boolean | Yes |
| `meterType` | String | Yes |
| `slug` | String | Yes |
| `unit` | String | Yes |

**Operations:**

```typescript
// List all meterDefault records
const items = await db.meterDefault.findMany({ select: { categoryMeter: true, creditCost: true, defaultPlanLimit: true, displayName: true, id: true, isActive: true, meterType: true, slug: true, unit: true } }).execute();

// Get one by id
const item = await db.meterDefault.findOne({ id: '<UUID>', select: { categoryMeter: true, creditCost: true, defaultPlanLimit: true, displayName: true, id: true, isActive: true, meterType: true, slug: true, unit: true } }).execute();

// Create
const created = await db.meterDefault.create({ data: { categoryMeter: '<String>', creditCost: '<BigFloat>', defaultPlanLimit: '<BigInt>', displayName: '<String>', isActive: '<Boolean>', meterType: '<String>', slug: '<String>', unit: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.meterDefault.update({ where: { id: '<UUID>' }, data: { categoryMeter: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.meterDefault.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.meterSource`

CRUD operations for MeterSource records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `aggregationType` | String | Yes |
| `dimensionPath` | String | Yes |
| `id` | UUID | No |
| `isActive` | Boolean | Yes |
| `meterSlug` | String | Yes |
| `sourceMetric` | String | Yes |

**Operations:**

```typescript
// List all meterSource records
const items = await db.meterSource.findMany({ select: { aggregationType: true, dimensionPath: true, id: true, isActive: true, meterSlug: true, sourceMetric: true } }).execute();

// Get one by id
const item = await db.meterSource.findOne({ id: '<UUID>', select: { aggregationType: true, dimensionPath: true, id: true, isActive: true, meterSlug: true, sourceMetric: true } }).execute();

// Create
const created = await db.meterSource.create({ data: { aggregationType: '<String>', dimensionPath: '<String>', isActive: '<Boolean>', meterSlug: '<String>', sourceMetric: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.meterSource.update({ where: { id: '<UUID>' }, data: { aggregationType: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.meterSource.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgLimitAggregate`

CRUD operations for OrgLimitAggregate records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `id` | UUID | No |
| `max` | BigInt | Yes |
| `name` | String | Yes |
| `num` | BigInt | Yes |
| `organizationId` | UUID | Yes |
| `periodCredits` | BigInt | Yes |
| `planMax` | BigInt | Yes |
| `purchasedCredits` | BigInt | Yes |
| `reserved` | BigInt | Yes |
| `softMax` | BigInt | Yes |
| `windowDuration` | Interval | Yes |
| `windowStart` | Datetime | Yes |

**Operations:**

```typescript
// List all orgLimitAggregate records
const items = await db.orgLimitAggregate.findMany({ select: { entityId: true, entityType: true, id: true, max: true, name: true, num: true, organizationId: true, periodCredits: true, planMax: true, purchasedCredits: true, reserved: true, softMax: true, windowDuration: true, windowStart: true } }).execute();

// Get one by id
const item = await db.orgLimitAggregate.findOne({ id: '<UUID>', select: { entityId: true, entityType: true, id: true, max: true, name: true, num: true, organizationId: true, periodCredits: true, planMax: true, purchasedCredits: true, reserved: true, softMax: true, windowDuration: true, windowStart: true } }).execute();

// Create
const created = await db.orgLimitAggregate.create({ data: { entityId: '<UUID>', entityType: '<String>', max: '<BigInt>', name: '<String>', num: '<BigInt>', organizationId: '<UUID>', periodCredits: '<BigInt>', planMax: '<BigInt>', purchasedCredits: '<BigInt>', reserved: '<BigInt>', softMax: '<BigInt>', windowDuration: '<Interval>', windowStart: '<Datetime>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgLimitAggregate.update({ where: { id: '<UUID>' }, data: { entityId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgLimitAggregate.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgLimitCap`

CRUD operations for OrgLimitCap records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `max` | BigInt | Yes |
| `name` | String | Yes |

**Operations:**

```typescript
// List all orgLimitCap records
const items = await db.orgLimitCap.findMany({ select: { entityId: true, id: true, max: true, name: true } }).execute();

// Get one by id
const item = await db.orgLimitCap.findOne({ id: '<UUID>', select: { entityId: true, id: true, max: true, name: true } }).execute();

// Create
const created = await db.orgLimitCap.create({ data: { entityId: '<UUID>', max: '<BigInt>', name: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgLimitCap.update({ where: { id: '<UUID>' }, data: { entityId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgLimitCap.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgLimitCapsDefault`

CRUD operations for OrgLimitCapsDefault records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `id` | UUID | No |
| `max` | BigInt | Yes |
| `name` | String | Yes |

**Operations:**

```typescript
// List all orgLimitCapsDefault records
const items = await db.orgLimitCapsDefault.findMany({ select: { id: true, max: true, name: true } }).execute();

// Get one by id
const item = await db.orgLimitCapsDefault.findOne({ id: '<UUID>', select: { id: true, max: true, name: true } }).execute();

// Create
const created = await db.orgLimitCapsDefault.create({ data: { max: '<BigInt>', name: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgLimitCapsDefault.update({ where: { id: '<UUID>' }, data: { max: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgLimitCapsDefault.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgLimit`

CRUD operations for OrgLimit records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `id` | UUID | No |
| `max` | BigInt | Yes |
| `name` | String | Yes |
| `num` | BigInt | Yes |
| `organizationId` | UUID | Yes |
| `periodCredits` | BigInt | Yes |
| `planMax` | BigInt | Yes |
| `purchasedCredits` | BigInt | Yes |
| `softMax` | BigInt | Yes |
| `windowDuration` | Interval | Yes |
| `windowStart` | Datetime | Yes |

**Operations:**

```typescript
// List all orgLimit records
const items = await db.orgLimit.findMany({ select: { actorId: true, entityId: true, entityType: true, id: true, max: true, name: true, num: true, organizationId: true, periodCredits: true, planMax: true, purchasedCredits: true, softMax: true, windowDuration: true, windowStart: true } }).execute();

// Get one by id
const item = await db.orgLimit.findOne({ id: '<UUID>', select: { actorId: true, entityId: true, entityType: true, id: true, max: true, name: true, num: true, organizationId: true, periodCredits: true, planMax: true, purchasedCredits: true, softMax: true, windowDuration: true, windowStart: true } }).execute();

// Create
const created = await db.orgLimit.create({ data: { actorId: '<UUID>', entityId: '<UUID>', entityType: '<String>', max: '<BigInt>', name: '<String>', num: '<BigInt>', organizationId: '<UUID>', periodCredits: '<BigInt>', planMax: '<BigInt>', purchasedCredits: '<BigInt>', softMax: '<BigInt>', windowDuration: '<Interval>', windowStart: '<Datetime>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgLimit.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgLimit.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgLimitCredit`

CRUD operations for OrgLimitCredit records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `amount` | BigInt | Yes |
| `creditType` | String | Yes |
| `defaultLimitId` | UUID | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `id` | UUID | No |
| `organizationId` | UUID | Yes |
| `reason` | String | Yes |

**Operations:**

```typescript
// List all orgLimitCredit records
const items = await db.orgLimitCredit.findMany({ select: { actorId: true, amount: true, creditType: true, defaultLimitId: true, entityId: true, entityType: true, id: true, organizationId: true, reason: true } }).execute();

// Get one by id
const item = await db.orgLimitCredit.findOne({ id: '<UUID>', select: { actorId: true, amount: true, creditType: true, defaultLimitId: true, entityId: true, entityType: true, id: true, organizationId: true, reason: true } }).execute();

// Create
const created = await db.orgLimitCredit.create({ data: { actorId: '<UUID>', amount: '<BigInt>', creditType: '<String>', defaultLimitId: '<UUID>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>', reason: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgLimitCredit.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgLimitCredit.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgLimitDefault`

CRUD operations for OrgLimitDefault records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `id` | UUID | No |
| `max` | BigInt | Yes |
| `name` | String | Yes |
| `softMax` | BigInt | Yes |

**Operations:**

```typescript
// List all orgLimitDefault records
const items = await db.orgLimitDefault.findMany({ select: { id: true, max: true, name: true, softMax: true } }).execute();

// Get one by id
const item = await db.orgLimitDefault.findOne({ id: '<UUID>', select: { id: true, max: true, name: true, softMax: true } }).execute();

// Create
const created = await db.orgLimitDefault.create({ data: { max: '<BigInt>', name: '<String>', softMax: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgLimitDefault.update({ where: { id: '<UUID>' }, data: { max: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgLimitDefault.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgLimitEvent`

CRUD operations for OrgLimitEvent records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `createdAt` | Datetime | No |
| `delta` | BigInt | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `eventType` | String | Yes |
| `id` | UUID | No |
| `maxAtEvent` | BigInt | Yes |
| `name` | String | Yes |
| `numAfter` | BigInt | Yes |
| `numBefore` | BigInt | Yes |
| `organizationId` | UUID | Yes |
| `reason` | String | Yes |

**Operations:**

```typescript
// List all orgLimitEvent records
const items = await db.orgLimitEvent.findMany({ select: { actorId: true, createdAt: true, delta: true, entityId: true, entityType: true, eventType: true, id: true, maxAtEvent: true, name: true, numAfter: true, numBefore: true, organizationId: true, reason: true } }).execute();

// Get one by id
const item = await db.orgLimitEvent.findOne({ id: '<UUID>', select: { actorId: true, createdAt: true, delta: true, entityId: true, entityType: true, eventType: true, id: true, maxAtEvent: true, name: true, numAfter: true, numBefore: true, organizationId: true, reason: true } }).execute();

// Create
const created = await db.orgLimitEvent.create({ data: { actorId: '<UUID>', delta: '<BigInt>', entityId: '<UUID>', entityType: '<String>', eventType: '<String>', maxAtEvent: '<BigInt>', name: '<String>', numAfter: '<BigInt>', numBefore: '<BigInt>', organizationId: '<UUID>', reason: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgLimitEvent.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgLimitEvent.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.orgLimitWarning`

CRUD operations for OrgLimitWarning records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `entityId` | UUID | Yes |
| `id` | UUID | No |
| `name` | String | Yes |
| `taskIdentifier` | String | Yes |
| `thresholdValue` | BigInt | Yes |
| `warningType` | String | Yes |

**Operations:**

```typescript
// List all orgLimitWarning records
const items = await db.orgLimitWarning.findMany({ select: { entityId: true, id: true, name: true, taskIdentifier: true, thresholdValue: true, warningType: true } }).execute();

// Get one by id
const item = await db.orgLimitWarning.findOne({ id: '<UUID>', select: { entityId: true, id: true, name: true, taskIdentifier: true, thresholdValue: true, warningType: true } }).execute();

// Create
const created = await db.orgLimitWarning.create({ data: { entityId: '<UUID>', name: '<String>', taskIdentifier: '<String>', thresholdValue: '<BigInt>', warningType: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.orgLimitWarning.update({ where: { id: '<UUID>' }, data: { entityId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.orgLimitWarning.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.planCap`

CRUD operations for PlanCap records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `capName` | String | Yes |
| `capValue` | BigInt | Yes |
| `id` | UUID | No |
| `planId` | UUID | Yes |

**Operations:**

```typescript
// List all planCap records
const items = await db.planCap.findMany({ select: { capName: true, capValue: true, id: true, planId: true } }).execute();

// Get one by id
const item = await db.planCap.findOne({ id: '<UUID>', select: { capName: true, capValue: true, id: true, planId: true } }).execute();

// Create
const created = await db.planCap.create({ data: { capName: '<String>', capValue: '<BigInt>', planId: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.planCap.update({ where: { id: '<UUID>' }, data: { capName: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.planCap.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.plan`

CRUD operations for Plan records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `description` | String | Yes |
| `id` | UUID | No |
| `isActive` | Boolean | Yes |
| `name` | String | Yes |

**Operations:**

```typescript
// List all plan records
const items = await db.plan.findMany({ select: { description: true, id: true, isActive: true, name: true } }).execute();

// Get one by id
const item = await db.plan.findOne({ id: '<UUID>', select: { description: true, id: true, isActive: true, name: true } }).execute();

// Create
const created = await db.plan.create({ data: { description: '<String>', isActive: '<Boolean>', name: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.plan.update({ where: { id: '<UUID>' }, data: { description: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.plan.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.planLimit`

CRUD operations for PlanLimit records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `id` | UUID | No |
| `limitName` | String | Yes |
| `maxValue` | BigInt | Yes |
| `planId` | UUID | Yes |

**Operations:**

```typescript
// List all planLimit records
const items = await db.planLimit.findMany({ select: { id: true, limitName: true, maxValue: true, planId: true } }).execute();

// Get one by id
const item = await db.planLimit.findOne({ id: '<UUID>', select: { id: true, limitName: true, maxValue: true, planId: true } }).execute();

// Create
const created = await db.planLimit.create({ data: { limitName: '<String>', maxValue: '<BigInt>', planId: '<UUID>' }, select: { id: true } }).execute();

// Update
const updated = await db.planLimit.update({ where: { id: '<UUID>' }, data: { limitName: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.planLimit.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.planMeterLimit`

CRUD operations for PlanMeterLimit records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `id` | UUID | No |
| `meterSlug` | String | Yes |
| `planId` | UUID | Yes |
| `planLimit` | BigInt | Yes |

**Operations:**

```typescript
// List all planMeterLimit records
const items = await db.planMeterLimit.findMany({ select: { id: true, meterSlug: true, planId: true, planLimit: true } }).execute();

// Get one by id
const item = await db.planMeterLimit.findOne({ id: '<UUID>', select: { id: true, meterSlug: true, planId: true, planLimit: true } }).execute();

// Create
const created = await db.planMeterLimit.create({ data: { meterSlug: '<String>', planId: '<UUID>', planLimit: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.planMeterLimit.update({ where: { id: '<UUID>' }, data: { meterSlug: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.planMeterLimit.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.planPricing`

CRUD operations for PlanPricing records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `billingInterval` | String | Yes |
| `currency` | String | Yes |
| `discountPercent` | BigFloat | Yes |
| `id` | UUID | No |
| `isActive` | Boolean | Yes |
| `planId` | UUID | Yes |
| `price` | BigInt | Yes |
| `usageType` | String | Yes |

**Operations:**

```typescript
// List all planPricing records
const items = await db.planPricing.findMany({ select: { billingInterval: true, currency: true, discountPercent: true, id: true, isActive: true, planId: true, price: true, usageType: true } }).execute();

// Get one by id
const item = await db.planPricing.findOne({ id: '<UUID>', select: { billingInterval: true, currency: true, discountPercent: true, id: true, isActive: true, planId: true, price: true, usageType: true } }).execute();

// Create
const created = await db.planPricing.create({ data: { billingInterval: '<String>', currency: '<String>', discountPercent: '<BigFloat>', isActive: '<Boolean>', planId: '<UUID>', price: '<BigInt>', usageType: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.planPricing.update({ where: { id: '<UUID>' }, data: { billingInterval: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.planPricing.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.planSubscription`

CRUD operations for PlanSubscription records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `endsAt` | Datetime | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `id` | UUID | No |
| `isActive` | Boolean | Yes |
| `organizationId` | UUID | Yes |
| `planId` | UUID | Yes |
| `startsAt` | Datetime | Yes |

**Operations:**

```typescript
// List all planSubscription records
const items = await db.planSubscription.findMany({ select: { endsAt: true, entityId: true, entityType: true, id: true, isActive: true, organizationId: true, planId: true, startsAt: true } }).execute();

// Get one by id
const item = await db.planSubscription.findOne({ id: '<UUID>', select: { endsAt: true, entityId: true, entityType: true, id: true, isActive: true, organizationId: true, planId: true, startsAt: true } }).execute();

// Create
const created = await db.planSubscription.create({ data: { endsAt: '<Datetime>', entityId: '<UUID>', entityType: '<String>', isActive: '<Boolean>', organizationId: '<UUID>', planId: '<UUID>', startsAt: '<Datetime>' }, select: { id: true } }).execute();

// Update
const updated = await db.planSubscription.update({ where: { id: '<UUID>' }, data: { endsAt: '<Datetime>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.planSubscription.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformComputeUsageLog`

CRUD operations for PlatformComputeUsageLog records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `completedAt` | Datetime | Yes |
| `databaseId` | UUID | Yes |
| `durationMs` | Int | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `error` | String | Yes |
| `id` | UUID | No |
| `invocationId` | UUID | Yes |
| `jobId` | BigInt | Yes |
| `metadata` | JSON | Yes |
| `namespaceId` | UUID | Yes |
| `organizationId` | UUID | Yes |
| `principalId` | UUID | Yes |
| `status` | String | Yes |
| `taskIdentifier` | String | Yes |

**Operations:**

```typescript
// List all platformComputeUsageLog records
const items = await db.platformComputeUsageLog.findMany({ select: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } }).execute();

// Get one by id
const item = await db.platformComputeUsageLog.findOne({ id: '<UUID>', select: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } }).execute();

// Create
const created = await db.platformComputeUsageLog.create({ data: { actorId: '<UUID>', completedAt: '<Datetime>', databaseId: '<UUID>', durationMs: '<Int>', entityId: '<UUID>', entityType: '<String>', error: '<String>', invocationId: '<UUID>', jobId: '<BigInt>', metadata: '<JSON>', namespaceId: '<UUID>', organizationId: '<UUID>', principalId: '<UUID>', status: '<String>', taskIdentifier: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformComputeUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformComputeUsageLog.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformComputeUsageSummary`

CRUD operations for PlatformComputeUsageSummary records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `databaseId` | UUID | Yes |
| `date` | Date | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `failed` | BigInt | Yes |
| `id` | UUID | No |
| `invocationCalls` | BigInt | Yes |
| `maxDurationMs` | Int | Yes |
| `minDurationMs` | Int | Yes |
| `namespaceId` | UUID | Yes |
| `organizationId` | UUID | Yes |
| `successful` | BigInt | Yes |
| `taskIdentifier` | String | Yes |
| `totalCalls` | BigInt | Yes |
| `totalDurationMs` | BigInt | Yes |
| `totalStorageBytes` | BigInt | Yes |

**Operations:**

```typescript
// List all platformComputeUsageSummary records
const items = await db.platformComputeUsageSummary.findMany({ select: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } }).execute();

// Get one by id
const item = await db.platformComputeUsageSummary.findOne({ id: '<UUID>', select: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } }).execute();

// Create
const created = await db.platformComputeUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', invocationCalls: '<BigInt>', maxDurationMs: '<Int>', minDurationMs: '<Int>', namespaceId: '<UUID>', organizationId: '<UUID>', successful: '<BigInt>', taskIdentifier: '<String>', totalCalls: '<BigInt>', totalDurationMs: '<BigInt>', totalStorageBytes: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformComputeUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformComputeUsageSummary.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformDbQueryStatsUsageLog`

CRUD operations for PlatformDbQueryStatsUsageLog records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `capturedAt` | Datetime | Yes |
| `databaseId` | UUID | Yes |
| `id` | UUID | No |
| `readTimeMs` | BigFloat | Yes |
| `writeTimeMs` | BigFloat | Yes |

**Operations:**

```typescript
// List all platformDbQueryStatsUsageLog records
const items = await db.platformDbQueryStatsUsageLog.findMany({ select: { capturedAt: true, databaseId: true, id: true, readTimeMs: true, writeTimeMs: true } }).execute();

// Get one by id
const item = await db.platformDbQueryStatsUsageLog.findOne({ id: '<UUID>', select: { capturedAt: true, databaseId: true, id: true, readTimeMs: true, writeTimeMs: true } }).execute();

// Create
const created = await db.platformDbQueryStatsUsageLog.create({ data: { capturedAt: '<Datetime>', databaseId: '<UUID>', readTimeMs: '<BigFloat>', writeTimeMs: '<BigFloat>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformDbQueryStatsUsageLog.update({ where: { id: '<UUID>' }, data: { capturedAt: '<Datetime>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformDbQueryStatsUsageLog.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformDbQueryStatsUsageSummary`

CRUD operations for PlatformDbQueryStatsUsageSummary records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `avgReadTimeMs` | BigFloat | Yes |
| `avgWriteTimeMs` | BigFloat | Yes |
| `databaseId` | UUID | Yes |
| `date` | Date | Yes |
| `id` | UUID | No |
| `maxReadTimeMs` | BigFloat | Yes |
| `maxWriteTimeMs` | BigFloat | Yes |
| `sampleCount` | Int | Yes |

**Operations:**

```typescript
// List all platformDbQueryStatsUsageSummary records
const items = await db.platformDbQueryStatsUsageSummary.findMany({ select: { avgReadTimeMs: true, avgWriteTimeMs: true, databaseId: true, date: true, id: true, maxReadTimeMs: true, maxWriteTimeMs: true, sampleCount: true } }).execute();

// Get one by id
const item = await db.platformDbQueryStatsUsageSummary.findOne({ id: '<UUID>', select: { avgReadTimeMs: true, avgWriteTimeMs: true, databaseId: true, date: true, id: true, maxReadTimeMs: true, maxWriteTimeMs: true, sampleCount: true } }).execute();

// Create
const created = await db.platformDbQueryStatsUsageSummary.create({ data: { avgReadTimeMs: '<BigFloat>', avgWriteTimeMs: '<BigFloat>', databaseId: '<UUID>', date: '<Date>', maxReadTimeMs: '<BigFloat>', maxWriteTimeMs: '<BigFloat>', sampleCount: '<Int>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformDbQueryStatsUsageSummary.update({ where: { id: '<UUID>' }, data: { avgReadTimeMs: '<BigFloat>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformDbQueryStatsUsageSummary.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformDbTableStatsUsageLog`

CRUD operations for PlatformDbTableStatsUsageLog records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `capturedAt` | Datetime | Yes |
| `databaseId` | UUID | Yes |
| `id` | UUID | No |
| `schemaName` | String | Yes |
| `sizeBytes` | BigInt | Yes |
| `tableName` | String | Yes |
| `totalDeletes` | BigInt | Yes |
| `totalReads` | BigInt | Yes |
| `totalUpdates` | BigInt | Yes |
| `totalWrites` | BigInt | Yes |

**Operations:**

```typescript
// List all platformDbTableStatsUsageLog records
const items = await db.platformDbTableStatsUsageLog.findMany({ select: { capturedAt: true, databaseId: true, id: true, schemaName: true, sizeBytes: true, tableName: true, totalDeletes: true, totalReads: true, totalUpdates: true, totalWrites: true } }).execute();

// Get one by id
const item = await db.platformDbTableStatsUsageLog.findOne({ id: '<UUID>', select: { capturedAt: true, databaseId: true, id: true, schemaName: true, sizeBytes: true, tableName: true, totalDeletes: true, totalReads: true, totalUpdates: true, totalWrites: true } }).execute();

// Create
const created = await db.platformDbTableStatsUsageLog.create({ data: { capturedAt: '<Datetime>', databaseId: '<UUID>', schemaName: '<String>', sizeBytes: '<BigInt>', tableName: '<String>', totalDeletes: '<BigInt>', totalReads: '<BigInt>', totalUpdates: '<BigInt>', totalWrites: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformDbTableStatsUsageLog.update({ where: { id: '<UUID>' }, data: { capturedAt: '<Datetime>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformDbTableStatsUsageLog.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformDbTableStatsUsageSummary`

CRUD operations for PlatformDbTableStatsUsageSummary records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `databaseId` | UUID | Yes |
| `date` | Date | Yes |
| `id` | UUID | No |
| `maxReads` | BigInt | Yes |
| `maxSizeBytes` | BigInt | Yes |
| `maxWrites` | BigInt | Yes |
| `sampleCount` | Int | Yes |
| `schemaName` | String | Yes |
| `tableName` | String | Yes |

**Operations:**

```typescript
// List all platformDbTableStatsUsageSummary records
const items = await db.platformDbTableStatsUsageSummary.findMany({ select: { databaseId: true, date: true, id: true, maxReads: true, maxSizeBytes: true, maxWrites: true, sampleCount: true, schemaName: true, tableName: true } }).execute();

// Get one by id
const item = await db.platformDbTableStatsUsageSummary.findOne({ id: '<UUID>', select: { databaseId: true, date: true, id: true, maxReads: true, maxSizeBytes: true, maxWrites: true, sampleCount: true, schemaName: true, tableName: true } }).execute();

// Create
const created = await db.platformDbTableStatsUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', maxReads: '<BigInt>', maxSizeBytes: '<BigInt>', maxWrites: '<BigInt>', sampleCount: '<Int>', schemaName: '<String>', tableName: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformDbTableStatsUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformDbTableStatsUsageSummary.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformInferencePrice`

CRUD operations for PlatformInferencePrice records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `cacheReadPerMillion` | BigFloat | Yes |
| `cacheWritePerMillion` | BigFloat | Yes |
| `createdAt` | Datetime | No |
| `currency` | String | Yes |
| `effectiveFrom` | Datetime | Yes |
| `effectiveTo` | Datetime | Yes |
| `id` | UUID | No |
| `inputPerMillion` | BigFloat | Yes |
| `metadata` | JSON | Yes |
| `model` | String | Yes |
| `outputPerMillion` | BigFloat | Yes |
| `provider` | String | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all platformInferencePrice records
const items = await db.platformInferencePrice.findMany({ select: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.platformInferencePrice.findOne({ id: '<UUID>', select: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } }).execute();

// Create
const created = await db.platformInferencePrice.create({ data: { cacheReadPerMillion: '<BigFloat>', cacheWritePerMillion: '<BigFloat>', currency: '<String>', effectiveFrom: '<Datetime>', effectiveTo: '<Datetime>', inputPerMillion: '<BigFloat>', metadata: '<JSON>', model: '<String>', outputPerMillion: '<BigFloat>', provider: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformInferencePrice.update({ where: { id: '<UUID>' }, data: { cacheReadPerMillion: '<BigFloat>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformInferencePrice.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformInferenceUsageLog`

CRUD operations for PlatformInferenceUsageLog records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `attempt` | Int | Yes |
| `cacheReadTokens` | BigInt | Yes |
| `cacheWriteTokens` | BigInt | Yes |
| `chunksRetrieved` | Int | Yes |
| `cost` | BigFloat | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `embeddingLatencyMs` | Int | Yes |
| `embeddingModel` | String | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `errorType` | String | Yes |
| `id` | UUID | No |
| `inputTokens` | BigInt | Yes |
| `invocationId` | UUID | Yes |
| `jobId` | BigInt | Yes |
| `latencyMs` | Int | Yes |
| `metadata` | JSON | Yes |
| `model` | String | Yes |
| `operation` | String | Yes |
| `organizationId` | UUID | Yes |
| `outputTokens` | BigInt | Yes |
| `priceId` | UUID | Yes |
| `principalId` | UUID | Yes |
| `provider` | String | Yes |
| `ragEnabled` | Boolean | Yes |
| `rawUsage` | JSON | Yes |
| `requestId` | UUID | Yes |
| `runId` | UUID | Yes |
| `service` | String | Yes |
| `status` | String | Yes |
| `totalTokens` | BigInt | Yes |

**Operations:**

```typescript
// List all platformInferenceUsageLog records
const items = await db.platformInferenceUsageLog.findMany({ select: { actorId: true, attempt: true, cacheReadTokens: true, cacheWriteTokens: true, chunksRetrieved: true, cost: true, createdAt: true, databaseId: true, embeddingLatencyMs: true, embeddingModel: true, entityId: true, entityType: true, errorType: true, id: true, inputTokens: true, invocationId: true, jobId: true, latencyMs: true, metadata: true, model: true, operation: true, organizationId: true, outputTokens: true, priceId: true, principalId: true, provider: true, ragEnabled: true, rawUsage: true, requestId: true, runId: true, service: true, status: true, totalTokens: true } }).execute();

// Get one by id
const item = await db.platformInferenceUsageLog.findOne({ id: '<UUID>', select: { actorId: true, attempt: true, cacheReadTokens: true, cacheWriteTokens: true, chunksRetrieved: true, cost: true, createdAt: true, databaseId: true, embeddingLatencyMs: true, embeddingModel: true, entityId: true, entityType: true, errorType: true, id: true, inputTokens: true, invocationId: true, jobId: true, latencyMs: true, metadata: true, model: true, operation: true, organizationId: true, outputTokens: true, priceId: true, principalId: true, provider: true, ragEnabled: true, rawUsage: true, requestId: true, runId: true, service: true, status: true, totalTokens: true } }).execute();

// Create
const created = await db.platformInferenceUsageLog.create({ data: { actorId: '<UUID>', attempt: '<Int>', cacheReadTokens: '<BigInt>', cacheWriteTokens: '<BigInt>', chunksRetrieved: '<Int>', cost: '<BigFloat>', databaseId: '<UUID>', embeddingLatencyMs: '<Int>', embeddingModel: '<String>', entityId: '<UUID>', entityType: '<String>', errorType: '<String>', inputTokens: '<BigInt>', invocationId: '<UUID>', jobId: '<BigInt>', latencyMs: '<Int>', metadata: '<JSON>', model: '<String>', operation: '<String>', organizationId: '<UUID>', outputTokens: '<BigInt>', priceId: '<UUID>', principalId: '<UUID>', provider: '<String>', ragEnabled: '<Boolean>', rawUsage: '<JSON>', requestId: '<UUID>', runId: '<UUID>', service: '<String>', status: '<String>', totalTokens: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformInferenceUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformInferenceUsageLog.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformInferenceUsageSummary`

CRUD operations for PlatformInferenceUsageSummary records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `databaseId` | UUID | Yes |
| `date` | Date | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `id` | UUID | No |
| `model` | String | Yes |
| `operation` | String | Yes |
| `organizationId` | UUID | Yes |
| `requestCount` | BigInt | Yes |
| `service` | String | Yes |
| `totalLatencyMs` | BigInt | Yes |
| `totalTokens` | BigInt | Yes |

**Operations:**

```typescript
// List all platformInferenceUsageSummary records
const items = await db.platformInferenceUsageSummary.findMany({ select: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } }).execute();

// Get one by id
const item = await db.platformInferenceUsageSummary.findOne({ id: '<UUID>', select: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } }).execute();

// Create
const created = await db.platformInferenceUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', model: '<String>', operation: '<String>', organizationId: '<UUID>', requestCount: '<BigInt>', service: '<String>', totalLatencyMs: '<BigInt>', totalTokens: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformInferenceUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformInferenceUsageSummary.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformRefusalLog`

CRUD operations for PlatformRefusalLog records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `count` | BigInt | Yes |
| `databaseId` | UUID | Yes |
| `firstSeenAt` | Datetime | Yes |
| `id` | UUID | No |
| `lane` | String | Yes |
| `lastSeenAt` | Datetime | Yes |
| `minuteBucket` | Datetime | Yes |
| `reason` | String | Yes |
| `routeKey` | String | Yes |
| `sourceBucket` | String | Yes |

**Operations:**

```typescript
// List all platformRefusalLog records
const items = await db.platformRefusalLog.findMany({ select: { count: true, databaseId: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, minuteBucket: true, reason: true, routeKey: true, sourceBucket: true } }).execute();

// Get one by id
const item = await db.platformRefusalLog.findOne({ id: '<UUID>', select: { count: true, databaseId: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, minuteBucket: true, reason: true, routeKey: true, sourceBucket: true } }).execute();

// Create
const created = await db.platformRefusalLog.create({ data: { count: '<BigInt>', databaseId: '<UUID>', firstSeenAt: '<Datetime>', lane: '<String>', lastSeenAt: '<Datetime>', minuteBucket: '<Datetime>', reason: '<String>', routeKey: '<String>', sourceBucket: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformRefusalLog.update({ where: { id: '<UUID>' }, data: { count: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformRefusalLog.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformRefusalUsageSummary`

CRUD operations for PlatformRefusalUsageSummary records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `count` | BigInt | Yes |
| `databaseId` | UUID | Yes |
| `date` | Date | Yes |
| `distinctSources` | Int | Yes |
| `firstSeenAt` | Datetime | Yes |
| `id` | UUID | No |
| `lane` | String | Yes |
| `lastSeenAt` | Datetime | Yes |
| `reason` | String | Yes |
| `routeKey` | String | Yes |
| `updatedAt` | Datetime | No |

**Operations:**

```typescript
// List all platformRefusalUsageSummary records
const items = await db.platformRefusalUsageSummary.findMany({ select: { count: true, databaseId: true, date: true, distinctSources: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, reason: true, routeKey: true, updatedAt: true } }).execute();

// Get one by id
const item = await db.platformRefusalUsageSummary.findOne({ id: '<UUID>', select: { count: true, databaseId: true, date: true, distinctSources: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, reason: true, routeKey: true, updatedAt: true } }).execute();

// Create
const created = await db.platformRefusalUsageSummary.create({ data: { count: '<BigInt>', databaseId: '<UUID>', date: '<Date>', distinctSources: '<Int>', firstSeenAt: '<Datetime>', lane: '<String>', lastSeenAt: '<Datetime>', reason: '<String>', routeKey: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformRefusalUsageSummary.update({ where: { id: '<UUID>' }, data: { count: '<BigInt>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformRefusalUsageSummary.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformStorageUsageLog`

CRUD operations for PlatformStorageUsageLog records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `bucketKey` | String | Yes |
| `contentType` | String | Yes |
| `databaseId` | UUID | Yes |
| `deltaBytes` | BigInt | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `fileCount` | Int | Yes |
| `fileSizeBytes` | BigInt | Yes |
| `id` | UUID | No |
| `metadata` | JSON | Yes |
| `operation` | String | Yes |
| `organizationId` | UUID | Yes |
| `principalId` | UUID | Yes |
| `snapshotAt` | Datetime | Yes |
| `totalBytes` | BigInt | Yes |

**Operations:**

```typescript
// List all platformStorageUsageLog records
const items = await db.platformStorageUsageLog.findMany({ select: { actorId: true, bucketKey: true, contentType: true, databaseId: true, deltaBytes: true, entityId: true, entityType: true, fileCount: true, fileSizeBytes: true, id: true, metadata: true, operation: true, organizationId: true, principalId: true, snapshotAt: true, totalBytes: true } }).execute();

// Get one by id
const item = await db.platformStorageUsageLog.findOne({ id: '<UUID>', select: { actorId: true, bucketKey: true, contentType: true, databaseId: true, deltaBytes: true, entityId: true, entityType: true, fileCount: true, fileSizeBytes: true, id: true, metadata: true, operation: true, organizationId: true, principalId: true, snapshotAt: true, totalBytes: true } }).execute();

// Create
const created = await db.platformStorageUsageLog.create({ data: { actorId: '<UUID>', bucketKey: '<String>', contentType: '<String>', databaseId: '<UUID>', deltaBytes: '<BigInt>', entityId: '<UUID>', entityType: '<String>', fileCount: '<Int>', fileSizeBytes: '<BigInt>', metadata: '<JSON>', operation: '<String>', organizationId: '<UUID>', principalId: '<UUID>', snapshotAt: '<Datetime>', totalBytes: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformStorageUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformStorageUsageLog.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformStorageUsageSummary`

CRUD operations for PlatformStorageUsageSummary records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `bucketKey` | String | Yes |
| `bytesDownloaded` | BigInt | Yes |
| `bytesUploaded` | BigInt | Yes |
| `databaseId` | UUID | Yes |
| `date` | Date | Yes |
| `deletes` | BigInt | Yes |
| `downloads` | BigInt | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `id` | UUID | No |
| `organizationId` | UUID | Yes |
| `peakBytes` | BigInt | Yes |
| `peakFileCount` | Int | Yes |
| `uploads` | BigInt | Yes |

**Operations:**

```typescript
// List all platformStorageUsageSummary records
const items = await db.platformStorageUsageSummary.findMany({ select: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } }).execute();

// Get one by id
const item = await db.platformStorageUsageSummary.findOne({ id: '<UUID>', select: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } }).execute();

// Create
const created = await db.platformStorageUsageSummary.create({ data: { bucketKey: '<String>', bytesDownloaded: '<BigInt>', bytesUploaded: '<BigInt>', databaseId: '<UUID>', date: '<Date>', deletes: '<BigInt>', downloads: '<BigInt>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>', peakBytes: '<BigInt>', peakFileCount: '<Int>', uploads: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformStorageUsageSummary.update({ where: { id: '<UUID>' }, data: { bucketKey: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformStorageUsageSummary.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformTransferUsageLog`

CRUD operations for PlatformTransferUsageLog records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `bytesTransferred` | BigInt | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `direction` | String | Yes |
| `endpoint` | String | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `id` | UUID | No |
| `latencyMs` | Int | Yes |
| `metadata` | JSON | Yes |
| `method` | String | Yes |
| `organizationId` | UUID | Yes |
| `principalId` | UUID | Yes |
| `statusCode` | Int | Yes |
| `transferType` | String | Yes |

**Operations:**

```typescript
// List all platformTransferUsageLog records
const items = await db.platformTransferUsageLog.findMany({ select: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } }).execute();

// Get one by id
const item = await db.platformTransferUsageLog.findOne({ id: '<UUID>', select: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } }).execute();

// Create
const created = await db.platformTransferUsageLog.create({ data: { actorId: '<UUID>', bytesTransferred: '<BigInt>', databaseId: '<UUID>', direction: '<String>', endpoint: '<String>', entityId: '<UUID>', entityType: '<String>', latencyMs: '<Int>', metadata: '<JSON>', method: '<String>', organizationId: '<UUID>', principalId: '<UUID>', statusCode: '<Int>', transferType: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformTransferUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformTransferUsageLog.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.platformTransferUsageSummary`

CRUD operations for PlatformTransferUsageSummary records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `databaseId` | UUID | Yes |
| `date` | Date | Yes |
| `direction` | String | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `failed` | BigInt | Yes |
| `id` | UUID | No |
| `maxLatencyMs` | Int | Yes |
| `minLatencyMs` | Int | Yes |
| `organizationId` | UUID | Yes |
| `successful` | BigInt | Yes |
| `totalBytes` | BigInt | Yes |
| `totalLatencyMs` | BigInt | Yes |
| `totalRequests` | BigInt | Yes |
| `transferType` | String | Yes |

**Operations:**

```typescript
// List all platformTransferUsageSummary records
const items = await db.platformTransferUsageSummary.findMany({ select: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } }).execute();

// Get one by id
const item = await db.platformTransferUsageSummary.findOne({ id: '<UUID>', select: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } }).execute();

// Create
const created = await db.platformTransferUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', direction: '<String>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', maxLatencyMs: '<Int>', minLatencyMs: '<Int>', organizationId: '<UUID>', successful: '<BigInt>', totalBytes: '<BigInt>', totalLatencyMs: '<BigInt>', totalRequests: '<BigInt>', transferType: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.platformTransferUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.platformTransferUsageSummary.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.storageUsageLog`

CRUD operations for StorageUsageLog records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `bucketKey` | String | Yes |
| `contentType` | String | Yes |
| `databaseId` | UUID | Yes |
| `deltaBytes` | BigInt | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `fileCount` | Int | Yes |
| `fileSizeBytes` | BigInt | Yes |
| `id` | UUID | No |
| `metadata` | JSON | Yes |
| `operation` | String | Yes |
| `organizationId` | UUID | Yes |
| `principalId` | UUID | Yes |
| `snapshotAt` | Datetime | Yes |
| `totalBytes` | BigInt | Yes |

**Operations:**

```typescript
// List all storageUsageLog records
const items = await db.storageUsageLog.findMany({ select: { actorId: true, bucketKey: true, contentType: true, databaseId: true, deltaBytes: true, entityId: true, entityType: true, fileCount: true, fileSizeBytes: true, id: true, metadata: true, operation: true, organizationId: true, principalId: true, snapshotAt: true, totalBytes: true } }).execute();

// Get one by id
const item = await db.storageUsageLog.findOne({ id: '<UUID>', select: { actorId: true, bucketKey: true, contentType: true, databaseId: true, deltaBytes: true, entityId: true, entityType: true, fileCount: true, fileSizeBytes: true, id: true, metadata: true, operation: true, organizationId: true, principalId: true, snapshotAt: true, totalBytes: true } }).execute();

// Create
const created = await db.storageUsageLog.create({ data: { actorId: '<UUID>', bucketKey: '<String>', contentType: '<String>', databaseId: '<UUID>', deltaBytes: '<BigInt>', entityId: '<UUID>', entityType: '<String>', fileCount: '<Int>', fileSizeBytes: '<BigInt>', metadata: '<JSON>', operation: '<String>', organizationId: '<UUID>', principalId: '<UUID>', snapshotAt: '<Datetime>', totalBytes: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.storageUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.storageUsageLog.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.storageUsageSummary`

CRUD operations for StorageUsageSummary records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `bucketKey` | String | Yes |
| `bytesDownloaded` | BigInt | Yes |
| `bytesUploaded` | BigInt | Yes |
| `databaseId` | UUID | Yes |
| `date` | Date | Yes |
| `deletes` | BigInt | Yes |
| `downloads` | BigInt | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `id` | UUID | No |
| `organizationId` | UUID | Yes |
| `peakBytes` | BigInt | Yes |
| `peakFileCount` | Int | Yes |
| `uploads` | BigInt | Yes |

**Operations:**

```typescript
// List all storageUsageSummary records
const items = await db.storageUsageSummary.findMany({ select: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } }).execute();

// Get one by id
const item = await db.storageUsageSummary.findOne({ id: '<UUID>', select: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } }).execute();

// Create
const created = await db.storageUsageSummary.create({ data: { bucketKey: '<String>', bytesDownloaded: '<BigInt>', bytesUploaded: '<BigInt>', databaseId: '<UUID>', date: '<Date>', deletes: '<BigInt>', downloads: '<BigInt>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>', peakBytes: '<BigInt>', peakFileCount: '<Int>', uploads: '<BigInt>' }, select: { id: true } }).execute();

// Update
const updated = await db.storageUsageSummary.update({ where: { id: '<UUID>' }, data: { bucketKey: '<String>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.storageUsageSummary.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.transferUsageLog`

CRUD operations for TransferUsageLog records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `actorId` | UUID | Yes |
| `bytesTransferred` | BigInt | Yes |
| `createdAt` | Datetime | No |
| `databaseId` | UUID | Yes |
| `direction` | String | Yes |
| `endpoint` | String | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `id` | UUID | No |
| `latencyMs` | Int | Yes |
| `metadata` | JSON | Yes |
| `method` | String | Yes |
| `organizationId` | UUID | Yes |
| `principalId` | UUID | Yes |
| `statusCode` | Int | Yes |
| `transferType` | String | Yes |

**Operations:**

```typescript
// List all transferUsageLog records
const items = await db.transferUsageLog.findMany({ select: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } }).execute();

// Get one by id
const item = await db.transferUsageLog.findOne({ id: '<UUID>', select: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } }).execute();

// Create
const created = await db.transferUsageLog.create({ data: { actorId: '<UUID>', bytesTransferred: '<BigInt>', databaseId: '<UUID>', direction: '<String>', endpoint: '<String>', entityId: '<UUID>', entityType: '<String>', latencyMs: '<Int>', metadata: '<JSON>', method: '<String>', organizationId: '<UUID>', principalId: '<UUID>', statusCode: '<Int>', transferType: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.transferUsageLog.update({ where: { id: '<UUID>' }, data: { actorId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.transferUsageLog.delete({ where: { id: '<UUID>' } }).execute();
```

### `db.transferUsageSummary`

CRUD operations for TransferUsageSummary records.

**Fields:**

| Field | Type | Editable |
|-------|------|----------|
| `databaseId` | UUID | Yes |
| `date` | Date | Yes |
| `direction` | String | Yes |
| `entityId` | UUID | Yes |
| `entityType` | String | Yes |
| `failed` | BigInt | Yes |
| `id` | UUID | No |
| `maxLatencyMs` | Int | Yes |
| `minLatencyMs` | Int | Yes |
| `organizationId` | UUID | Yes |
| `successful` | BigInt | Yes |
| `totalBytes` | BigInt | Yes |
| `totalLatencyMs` | BigInt | Yes |
| `totalRequests` | BigInt | Yes |
| `transferType` | String | Yes |

**Operations:**

```typescript
// List all transferUsageSummary records
const items = await db.transferUsageSummary.findMany({ select: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } }).execute();

// Get one by id
const item = await db.transferUsageSummary.findOne({ id: '<UUID>', select: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } }).execute();

// Create
const created = await db.transferUsageSummary.create({ data: { databaseId: '<UUID>', date: '<Date>', direction: '<String>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', maxLatencyMs: '<Int>', minLatencyMs: '<Int>', organizationId: '<UUID>', successful: '<BigInt>', totalBytes: '<BigInt>', totalLatencyMs: '<BigInt>', totalRequests: '<BigInt>', transferType: '<String>' }, select: { id: true } }).execute();

// Update
const updated = await db.transferUsageSummary.update({ where: { id: '<UUID>' }, data: { databaseId: '<UUID>' }, select: { id: true } }).execute();

// Delete
const deleted = await db.transferUsageSummary.delete({ where: { id: '<UUID>' } }).execute();
```

## Custom Operations

### `db.query.billingAccountStatus`

billingAccountStatus

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `entityId` | UUID |

```typescript
const result = await db.query.billingAccountStatus({ entityId: '<UUID>' }).execute();
```

### `db.query.billingUsageSyncStatus`

billingUsageSyncStatus

- **Type:** query
- **Arguments:** none

```typescript
const result = await db.query.billingUsageSyncStatus().execute();
```

### `db.query.captureAppLimitDefaults`

captureAppLimitDefaults

- **Type:** query
- **Arguments:** none

```typescript
const result = await db.query.captureAppLimitDefaults().execute();
```

### `db.query.captureOrgLimitDefaults`

captureOrgLimitDefaults

- **Type:** query
- **Arguments:** none

```typescript
const result = await db.query.captureOrgLimitDefaults().execute();
```

### `db.query.embedText`

Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `text` | String (required) |

```typescript
const result = await db.query.embedText({ text: '<String>' }).execute();
```

### `db.query.ragQuery`

RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `contextLimit` | Int |
  | `minSimilarity` | Float |
  | `prompt` | String (required) |
  | `systemPrompt` | String |

```typescript
const result = await db.query.ragQuery({ contextLimit: '<Int>', minSimilarity: '<Float>', prompt: '<String>', systemPrompt: '<String>' }).execute();
```

### `db.mutation.grantBillingCredits`

grantBillingCredits

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | GrantBillingCreditsInput (required) |

```typescript
const result = await db.mutation.grantBillingCredits({ input: '<GrantBillingCreditsInput>' }).execute();
```

### `db.mutation.provisionBucket`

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
  | `input` | ProvisionBucketInput (required) |

```typescript
const result = await db.mutation.provisionBucket({ input: { bucketKey: '<String>', ownerId: '<UUID>' } }).execute();
```

### `db.mutation.seedAppLimitCapsDefaults`

seedAppLimitCapsDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SeedAppLimitCapsDefaultsInput (required) |

```typescript
const result = await db.mutation.seedAppLimitCapsDefaults({ input: { defaults: '<JSON>' } }).execute();
```

### `db.mutation.seedAppLimitDefaults`

seedAppLimitDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SeedAppLimitDefaultsInput (required) |

```typescript
const result = await db.mutation.seedAppLimitDefaults({ input: { defaults: '<JSON>' } }).execute();
```

### `db.mutation.seedMeterDefaults`

seedMeterDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SeedMeterDefaultsInput (required) |

```typescript
const result = await db.mutation.seedMeterDefaults({ input: { defaults: '<JSON>' } }).execute();
```

### `db.mutation.seedOrgLimitCapsDefaults`

seedOrgLimitCapsDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SeedOrgLimitCapsDefaultsInput (required) |

```typescript
const result = await db.mutation.seedOrgLimitCapsDefaults({ input: { defaults: '<JSON>' } }).execute();
```

### `db.mutation.seedOrgLimitDefaults`

seedOrgLimitDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SeedOrgLimitDefaultsInput (required) |

```typescript
const result = await db.mutation.seedOrgLimitDefaults({ input: { defaults: '<JSON>' } }).execute();
```

### `db.mutation.seedPlan`

seedPlan

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SeedPlanInput (required) |

```typescript
const result = await db.mutation.seedPlan({ input: { planConfig: '<JSON>', planName: '<String>' } }).execute();
```

### `db.mutation.setBillingOverflow`

setBillingOverflow

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SetBillingOverflowInput (required) |

```typescript
const result = await db.mutation.setBillingOverflow({ input: { allowOverflow: '<Boolean>', entityId: '<UUID>', monthlySpendLimit: '<BigFloat>' } }).execute();
```

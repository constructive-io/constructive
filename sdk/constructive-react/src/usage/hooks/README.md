# React Query Hooks

<p align="center" width="100%">
  <img height="120" src="https://raw.githubusercontent.com/constructive-io/constructive/refs/heads/main/assets/outline-logo.svg" />
</p>

<!-- @constructive-io/graphql-codegen - DO NOT EDIT -->

## Setup

```typescript
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configure } from './hooks';

configure({
  endpoint: '<graphql-endpoint>',
  headers: { Authorization: 'Bearer <token>' },
});

const queryClient = new QueryClient();

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <YourApp />
    </QueryClientProvider>
  );
}
```

## Hooks

| Hook | Type | Description |
|------|------|-------------|
| `useAppLimitCapsQuery` | Query | Per-entity cap overrides. Allows specific orgs/entities to have different cap values than the scope default. |
| `useAppLimitCapQuery` | Query | Per-entity cap overrides. Allows specific orgs/entities to have different cap values than the scope default. |
| `useCreateAppLimitCapMutation` | Mutation | Per-entity cap overrides. Allows specific orgs/entities to have different cap values than the scope default. |
| `useUpdateAppLimitCapMutation` | Mutation | Per-entity cap overrides. Allows specific orgs/entities to have different cap values than the scope default. |
| `useDeleteAppLimitCapMutation` | Mutation | Per-entity cap overrides. Allows specific orgs/entities to have different cap values than the scope default. |
| `useAppLimitCapsDefaultsQuery` | Query | Default cap values for static configuration limits (max file size, feature flags, etc.). Not metered — just read by consumers. |
| `useAppLimitCapsDefaultQuery` | Query | Default cap values for static configuration limits (max file size, feature flags, etc.). Not metered — just read by consumers. |
| `useCreateAppLimitCapsDefaultMutation` | Mutation | Default cap values for static configuration limits (max file size, feature flags, etc.). Not metered — just read by consumers. |
| `useUpdateAppLimitCapsDefaultMutation` | Mutation | Default cap values for static configuration limits (max file size, feature flags, etc.). Not metered — just read by consumers. |
| `useDeleteAppLimitCapsDefaultMutation` | Mutation | Default cap values for static configuration limits (max file size, feature flags, etc.). Not metered — just read by consumers. |
| `useAppLimitsQuery` | Query | Tracks per-actor usage counts against configurable maximum limits |
| `useAppLimitQuery` | Query | Tracks per-actor usage counts against configurable maximum limits |
| `useCreateAppLimitMutation` | Mutation | Tracks per-actor usage counts against configurable maximum limits |
| `useUpdateAppLimitMutation` | Mutation | Tracks per-actor usage counts against configurable maximum limits |
| `useDeleteAppLimitMutation` | Mutation | Tracks per-actor usage counts against configurable maximum limits |
| `useAppLimitCreditCodesQuery` | Query | Redeemable credit codes managed by admins with the add_credits capability |
| `useAppLimitCreditCodeQuery` | Query | Redeemable credit codes managed by admins with the add_credits capability |
| `useCreateAppLimitCreditCodeMutation` | Mutation | Redeemable credit codes managed by admins with the add_credits capability |
| `useUpdateAppLimitCreditCodeMutation` | Mutation | Redeemable credit codes managed by admins with the add_credits capability |
| `useDeleteAppLimitCreditCodeMutation` | Mutation | Redeemable credit codes managed by admins with the add_credits capability |
| `useAppLimitCreditCodeItemsQuery` | Query | Items within a credit code — each row grants credits for a specific limit definition |
| `useAppLimitCreditCodeItemQuery` | Query | Items within a credit code — each row grants credits for a specific limit definition |
| `useCreateAppLimitCreditCodeItemMutation` | Mutation | Items within a credit code — each row grants credits for a specific limit definition |
| `useUpdateAppLimitCreditCodeItemMutation` | Mutation | Items within a credit code — each row grants credits for a specific limit definition |
| `useDeleteAppLimitCreditCodeItemMutation` | Mutation | Items within a credit code — each row grants credits for a specific limit definition |
| `useAppLimitCreditsQuery` | Query | Append-only ledger of credit grants that automatically update limit ceilings |
| `useAppLimitCreditQuery` | Query | Append-only ledger of credit grants that automatically update limit ceilings |
| `useCreateAppLimitCreditMutation` | Mutation | Append-only ledger of credit grants that automatically update limit ceilings |
| `useUpdateAppLimitCreditMutation` | Mutation | Append-only ledger of credit grants that automatically update limit ceilings |
| `useDeleteAppLimitCreditMutation` | Mutation | Append-only ledger of credit grants that automatically update limit ceilings |
| `useAppLimitCreditRedemptionsQuery` | Query | Append-only ledger of code redemptions; AFTER INSERT trigger validates and cascades to limit_credits |
| `useAppLimitCreditRedemptionQuery` | Query | Append-only ledger of code redemptions; AFTER INSERT trigger validates and cascades to limit_credits |
| `useCreateAppLimitCreditRedemptionMutation` | Mutation | Append-only ledger of code redemptions; AFTER INSERT trigger validates and cascades to limit_credits |
| `useUpdateAppLimitCreditRedemptionMutation` | Mutation | Append-only ledger of code redemptions; AFTER INSERT trigger validates and cascades to limit_credits |
| `useDeleteAppLimitCreditRedemptionMutation` | Mutation | Append-only ledger of code redemptions; AFTER INSERT trigger validates and cascades to limit_credits |
| `useAppLimitDefaultsQuery` | Query | Default maximum values for each named limit, applied when no per-actor override exists |
| `useAppLimitDefaultQuery` | Query | Default maximum values for each named limit, applied when no per-actor override exists |
| `useCreateAppLimitDefaultMutation` | Mutation | Default maximum values for each named limit, applied when no per-actor override exists |
| `useUpdateAppLimitDefaultMutation` | Mutation | Default maximum values for each named limit, applied when no per-actor override exists |
| `useDeleteAppLimitDefaultMutation` | Mutation | Default maximum values for each named limit, applied when no per-actor override exists |
| `useAppLimitEventsQuery` | Query | Append-only log of limit events for historical reporting and audit |
| `useAppLimitEventQuery` | Query | Append-only log of limit events for historical reporting and audit |
| `useCreateAppLimitEventMutation` | Mutation | Append-only log of limit events for historical reporting and audit |
| `useUpdateAppLimitEventMutation` | Mutation | Append-only log of limit events for historical reporting and audit |
| `useDeleteAppLimitEventMutation` | Mutation | Append-only log of limit events for historical reporting and audit |
| `useAppLimitWarningsQuery` | Query | Warning configuration for soft limits. Each row defines a warning threshold and the job task to enqueue when usage approaches it. |
| `useAppLimitWarningQuery` | Query | Warning configuration for soft limits. Each row defines a warning threshold and the job task to enqueue when usage approaches it. |
| `useCreateAppLimitWarningMutation` | Mutation | Warning configuration for soft limits. Each row defines a warning threshold and the job task to enqueue when usage approaches it. |
| `useUpdateAppLimitWarningMutation` | Mutation | Warning configuration for soft limits. Each row defines a warning threshold and the job task to enqueue when usage approaches it. |
| `useDeleteAppLimitWarningMutation` | Mutation | Warning configuration for soft limits. Each row defines a warning threshold and the job task to enqueue when usage approaches it. |
| `useBillingBalancesQuery` | Query | List all billingBalances |
| `useBillingBalanceQuery` | Query | Get one billingBalance |
| `useUpdateBillingBalanceMutation` | Mutation | Update a billingBalance |
| `useDeleteBillingBalanceMutation` | Mutation | Delete a billingBalance |
| `useBillingCustomersQuery` | Query | List all billingCustomers |
| `useBillingCustomerQuery` | Query | Get one billingCustomer |
| `useUpdateBillingCustomerMutation` | Mutation | Update a billingCustomer |
| `useDeleteBillingCustomerMutation` | Mutation | Delete a billingCustomer |
| `useBillingCustomerOverviewQuery` | Query | List all billingCustomerOverview |
| `useBillingDisputesQuery` | Query | List all billingDisputes |
| `useBillingDisputeQuery` | Query | Get one billingDispute |
| `useUpdateBillingDisputeMutation` | Mutation | Update a billingDispute |
| `useDeleteBillingDisputeMutation` | Mutation | Delete a billingDispute |
| `useBillingHealthsQuery` | Query | List all billingHealths |
| `useBillingHealthQuery` | Query | Get one billingHealth |
| `useUpdateBillingHealthMutation` | Mutation | Update a billingHealth |
| `useDeleteBillingHealthMutation` | Mutation | Delete a billingHealth |
| `useBillingInvoicesQuery` | Query | List all billingInvoices |
| `useBillingInvoiceQuery` | Query | Get one billingInvoice |
| `useUpdateBillingInvoiceMutation` | Mutation | Update a billingInvoice |
| `useDeleteBillingInvoiceMutation` | Mutation | Delete a billingInvoice |
| `useBillingOperationsQuery` | Query | List all billingOperations |
| `useBillingOperationQuery` | Query | Get one billingOperation |
| `useUpdateBillingOperationMutation` | Mutation | Update a billingOperation |
| `useDeleteBillingOperationMutation` | Mutation | Delete a billingOperation |
| `useBillingPaymentsAfterEndQuery` | Query | List all billingPaymentsAfterEnd |
| `useBillingPricesQuery` | Query | List all billingPrices |
| `useBillingPriceQuery` | Query | Get one billingPrice |
| `useUpdateBillingPriceMutation` | Mutation | Update a billingPrice |
| `useDeleteBillingPriceMutation` | Mutation | Delete a billingPrice |
| `useBillingProductsQuery` | Query | List all billingProducts |
| `useBillingProductQuery` | Query | Get one billingProduct |
| `useUpdateBillingProductMutation` | Mutation | Update a billingProduct |
| `useDeleteBillingProductMutation` | Mutation | Delete a billingProduct |
| `useBillingProviderStatesQuery` | Query | List all billingProviderStates |
| `useBillingProviderStateQuery` | Query | Get one billingProviderState |
| `useUpdateBillingProviderStateMutation` | Mutation | Update a billingProviderState |
| `useDeleteBillingProviderStateMutation` | Mutation | Delete a billingProviderState |
| `useBillingRefundsQuery` | Query | List all billingRefunds |
| `useBillingRefundQuery` | Query | Get one billingRefund |
| `useUpdateBillingRefundMutation` | Mutation | Update a billingRefund |
| `useDeleteBillingRefundMutation` | Mutation | Delete a billingRefund |
| `useBillingRevenueSummaryQuery` | Query | List all billingRevenueSummary |
| `useBillingRevenueTrendQuery` | Query | List all billingRevenueTrend |
| `useBillingSubscriptionsQuery` | Query | List all billingSubscriptions |
| `useBillingSubscriptionQuery` | Query | Get one billingSubscription |
| `useUpdateBillingSubscriptionMutation` | Mutation | Update a billingSubscription |
| `useDeleteBillingSubscriptionMutation` | Mutation | Delete a billingSubscription |
| `useBillingUsageSummariesQuery` | Query | Permanent monthly usage summary per entity per meter (user-facing billing dashboard) |
| `useBillingUsageSummaryQuery` | Query | Permanent monthly usage summary per entity per meter (user-facing billing dashboard) |
| `useCreateBillingUsageSummaryMutation` | Mutation | Permanent monthly usage summary per entity per meter (user-facing billing dashboard) |
| `useUpdateBillingUsageSummaryMutation` | Mutation | Permanent monthly usage summary per entity per meter (user-facing billing dashboard) |
| `useDeleteBillingUsageSummaryMutation` | Mutation | Permanent monthly usage summary per entity per meter (user-facing billing dashboard) |
| `useComputeUsageLogsQuery` | Query | Partitioned append-only log of job completions with duration and status |
| `useComputeUsageLogQuery` | Query | Partitioned append-only log of job completions with duration and status |
| `useCreateComputeUsageLogMutation` | Mutation | Partitioned append-only log of job completions with duration and status |
| `useUpdateComputeUsageLogMutation` | Mutation | Partitioned append-only log of job completions with duration and status |
| `useDeleteComputeUsageLogMutation` | Mutation | Partitioned append-only log of job completions with duration and status |
| `useComputeUsageSummariesQuery` | Query | Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation |
| `useComputeUsageSummaryQuery` | Query | Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation |
| `useCreateComputeUsageSummaryMutation` | Mutation | Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation |
| `useUpdateComputeUsageSummaryMutation` | Mutation | Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation |
| `useDeleteComputeUsageSummaryMutation` | Mutation | Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation |
| `useCreditPacksQuery` | Query | Purchasable bundles of credits for a billing meter |
| `useCreditPackQuery` | Query | Purchasable bundles of credits for a billing meter |
| `useCreateCreditPackMutation` | Mutation | Purchasable bundles of credits for a billing meter |
| `useUpdateCreditPackMutation` | Mutation | Purchasable bundles of credits for a billing meter |
| `useDeleteCreditPackMutation` | Mutation | Purchasable bundles of credits for a billing meter |
| `useInferencePricesQuery` | Query | Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing) |
| `useInferencePriceQuery` | Query | Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing) |
| `useCreateInferencePriceMutation` | Mutation | Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing) |
| `useUpdateInferencePriceMutation` | Mutation | Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing) |
| `useDeleteInferencePriceMutation` | Mutation | Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing) |
| `useInferenceUsageLogsQuery` | Query | Partitioned append-only log of LLM inference requests with token usage, latency, and RAG context |
| `useInferenceUsageLogQuery` | Query | Partitioned append-only log of LLM inference requests with token usage, latency, and RAG context |
| `useCreateInferenceUsageLogMutation` | Mutation | Partitioned append-only log of LLM inference requests with token usage, latency, and RAG context |
| `useUpdateInferenceUsageLogMutation` | Mutation | Partitioned append-only log of LLM inference requests with token usage, latency, and RAG context |
| `useDeleteInferenceUsageLogMutation` | Mutation | Partitioned append-only log of LLM inference requests with token usage, latency, and RAG context |
| `useInferenceUsageSummariesQuery` | Query | Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation |
| `useInferenceUsageSummaryQuery` | Query | Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation |
| `useCreateInferenceUsageSummaryMutation` | Mutation | Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation |
| `useUpdateInferenceUsageSummaryMutation` | Mutation | Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation |
| `useDeleteInferenceUsageSummaryMutation` | Mutation | Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation |
| `useLedgersQuery` | Query | Append-only event log for all billing events (usage, grants, adjustments) |
| `useLedgerQuery` | Query | Append-only event log for all billing events (usage, grants, adjustments) |
| `useCreateLedgerMutation` | Mutation | Append-only event log for all billing events (usage, grants, adjustments) |
| `useUpdateLedgerMutation` | Mutation | Append-only event log for all billing events (usage, grants, adjustments) |
| `useDeleteLedgerMutation` | Mutation | Append-only event log for all billing events (usage, grants, adjustments) |
| `useMetersQuery` | Query | Defines billable meters (what to track: quotas, feature flags, credit pools) |
| `useMeterQuery` | Query | Defines billable meters (what to track: quotas, feature flags, credit pools) |
| `useCreateMeterMutation` | Mutation | Defines billable meters (what to track: quotas, feature flags, credit pools) |
| `useUpdateMeterMutation` | Mutation | Defines billable meters (what to track: quotas, feature flags, credit pools) |
| `useDeleteMeterMutation` | Mutation | Defines billable meters (what to track: quotas, feature flags, credit pools) |
| `useMeterCreditsQuery` | Query | Append-only ledger of credit grants for billing meters that automatically update balances |
| `useMeterCreditQuery` | Query | Append-only ledger of credit grants for billing meters that automatically update balances |
| `useCreateMeterCreditMutation` | Mutation | Append-only ledger of credit grants for billing meters that automatically update balances |
| `useUpdateMeterCreditMutation` | Mutation | Append-only ledger of credit grants for billing meters that automatically update balances |
| `useDeleteMeterCreditMutation` | Mutation | Append-only ledger of credit grants for billing meters that automatically update balances |
| `useMeterDefaultsQuery` | Query | Default meter catalog: defines which meters are available and their default plan_limit values for new entities |
| `useMeterDefaultQuery` | Query | Default meter catalog: defines which meters are available and their default plan_limit values for new entities |
| `useCreateMeterDefaultMutation` | Mutation | Default meter catalog: defines which meters are available and their default plan_limit values for new entities |
| `useUpdateMeterDefaultMutation` | Mutation | Default meter catalog: defines which meters are available and their default plan_limit values for new entities |
| `useDeleteMeterDefaultMutation` | Mutation | Default meter catalog: defines which meters are available and their default plan_limit values for new entities |
| `useMeterSourcesQuery` | Query | Maps billing meters to typed usage summary table columns for automated usage reconciliation. Each row tells reconcile_typed_usage() which column to aggregate and how. |
| `useMeterSourceQuery` | Query | Maps billing meters to typed usage summary table columns for automated usage reconciliation. Each row tells reconcile_typed_usage() which column to aggregate and how. |
| `useCreateMeterSourceMutation` | Mutation | Maps billing meters to typed usage summary table columns for automated usage reconciliation. Each row tells reconcile_typed_usage() which column to aggregate and how. |
| `useUpdateMeterSourceMutation` | Mutation | Maps billing meters to typed usage summary table columns for automated usage reconciliation. Each row tells reconcile_typed_usage() which column to aggregate and how. |
| `useDeleteMeterSourceMutation` | Mutation | Maps billing meters to typed usage summary table columns for automated usage reconciliation. Each row tells reconcile_typed_usage() which column to aggregate and how. |
| `useOrgLimitAggregatesQuery` | Query | Tracks aggregate entity-level usage counts (org-wide caps, no per-user breakdown) |
| `useOrgLimitAggregateQuery` | Query | Tracks aggregate entity-level usage counts (org-wide caps, no per-user breakdown) |
| `useCreateOrgLimitAggregateMutation` | Mutation | Tracks aggregate entity-level usage counts (org-wide caps, no per-user breakdown) |
| `useUpdateOrgLimitAggregateMutation` | Mutation | Tracks aggregate entity-level usage counts (org-wide caps, no per-user breakdown) |
| `useDeleteOrgLimitAggregateMutation` | Mutation | Tracks aggregate entity-level usage counts (org-wide caps, no per-user breakdown) |
| `useOrgLimitCapsQuery` | Query | Per-entity cap overrides. Allows specific orgs/entities to have different cap values than the scope default. |
| `useOrgLimitCapQuery` | Query | Per-entity cap overrides. Allows specific orgs/entities to have different cap values than the scope default. |
| `useCreateOrgLimitCapMutation` | Mutation | Per-entity cap overrides. Allows specific orgs/entities to have different cap values than the scope default. |
| `useUpdateOrgLimitCapMutation` | Mutation | Per-entity cap overrides. Allows specific orgs/entities to have different cap values than the scope default. |
| `useDeleteOrgLimitCapMutation` | Mutation | Per-entity cap overrides. Allows specific orgs/entities to have different cap values than the scope default. |
| `useOrgLimitCapsDefaultsQuery` | Query | Default cap values for static configuration limits (max file size, feature flags, etc.). Not metered — just read by consumers. |
| `useOrgLimitCapsDefaultQuery` | Query | Default cap values for static configuration limits (max file size, feature flags, etc.). Not metered — just read by consumers. |
| `useCreateOrgLimitCapsDefaultMutation` | Mutation | Default cap values for static configuration limits (max file size, feature flags, etc.). Not metered — just read by consumers. |
| `useUpdateOrgLimitCapsDefaultMutation` | Mutation | Default cap values for static configuration limits (max file size, feature flags, etc.). Not metered — just read by consumers. |
| `useDeleteOrgLimitCapsDefaultMutation` | Mutation | Default cap values for static configuration limits (max file size, feature flags, etc.). Not metered — just read by consumers. |
| `useOrgLimitsQuery` | Query | Tracks per-actor usage counts against configurable maximum limits |
| `useOrgLimitQuery` | Query | Tracks per-actor usage counts against configurable maximum limits |
| `useCreateOrgLimitMutation` | Mutation | Tracks per-actor usage counts against configurable maximum limits |
| `useUpdateOrgLimitMutation` | Mutation | Tracks per-actor usage counts against configurable maximum limits |
| `useDeleteOrgLimitMutation` | Mutation | Tracks per-actor usage counts against configurable maximum limits |
| `useOrgLimitCreditsQuery` | Query | Append-only ledger of credit grants that automatically update limit ceilings |
| `useOrgLimitCreditQuery` | Query | Append-only ledger of credit grants that automatically update limit ceilings |
| `useCreateOrgLimitCreditMutation` | Mutation | Append-only ledger of credit grants that automatically update limit ceilings |
| `useUpdateOrgLimitCreditMutation` | Mutation | Append-only ledger of credit grants that automatically update limit ceilings |
| `useDeleteOrgLimitCreditMutation` | Mutation | Append-only ledger of credit grants that automatically update limit ceilings |
| `useOrgLimitDefaultsQuery` | Query | Default maximum values for each named limit, applied when no per-actor override exists |
| `useOrgLimitDefaultQuery` | Query | Default maximum values for each named limit, applied when no per-actor override exists |
| `useCreateOrgLimitDefaultMutation` | Mutation | Default maximum values for each named limit, applied when no per-actor override exists |
| `useUpdateOrgLimitDefaultMutation` | Mutation | Default maximum values for each named limit, applied when no per-actor override exists |
| `useDeleteOrgLimitDefaultMutation` | Mutation | Default maximum values for each named limit, applied when no per-actor override exists |
| `useOrgLimitEventsQuery` | Query | Append-only log of limit events for historical reporting and audit |
| `useOrgLimitEventQuery` | Query | Append-only log of limit events for historical reporting and audit |
| `useCreateOrgLimitEventMutation` | Mutation | Append-only log of limit events for historical reporting and audit |
| `useUpdateOrgLimitEventMutation` | Mutation | Append-only log of limit events for historical reporting and audit |
| `useDeleteOrgLimitEventMutation` | Mutation | Append-only log of limit events for historical reporting and audit |
| `useOrgLimitWarningsQuery` | Query | Warning configuration for soft limits. Each row defines a warning threshold and the job task to enqueue when usage approaches it. |
| `useOrgLimitWarningQuery` | Query | Warning configuration for soft limits. Each row defines a warning threshold and the job task to enqueue when usage approaches it. |
| `useCreateOrgLimitWarningMutation` | Mutation | Warning configuration for soft limits. Each row defines a warning threshold and the job task to enqueue when usage approaches it. |
| `useUpdateOrgLimitWarningMutation` | Mutation | Warning configuration for soft limits. Each row defines a warning threshold and the job task to enqueue when usage approaches it. |
| `useDeleteOrgLimitWarningMutation` | Mutation | Warning configuration for soft limits. Each row defines a warning threshold and the job task to enqueue when usage approaches it. |
| `usePlanCapsQuery` | Query | Maps each plan to feature flag cap values (written to limit_caps when plan is applied) |
| `usePlanCapQuery` | Query | Maps each plan to feature flag cap values (written to limit_caps when plan is applied) |
| `useCreatePlanCapMutation` | Mutation | Maps each plan to feature flag cap values (written to limit_caps when plan is applied) |
| `useUpdatePlanCapMutation` | Mutation | Maps each plan to feature flag cap values (written to limit_caps when plan is applied) |
| `useDeletePlanCapMutation` | Mutation | Maps each plan to feature flag cap values (written to limit_caps when plan is applied) |
| `usePlansQuery` | Query | Defines plan tiers with named limit configurations |
| `usePlanQuery` | Query | Defines plan tiers with named limit configurations |
| `useCreatePlanMutation` | Mutation | Defines plan tiers with named limit configurations |
| `useUpdatePlanMutation` | Mutation | Defines plan tiers with named limit configurations |
| `useDeletePlanMutation` | Mutation | Defines plan tiers with named limit configurations |
| `usePlanLimitsQuery` | Query | Maps each plan to specific limit names and their maximum allowed values |
| `usePlanLimitQuery` | Query | Maps each plan to specific limit names and their maximum allowed values |
| `useCreatePlanLimitMutation` | Mutation | Maps each plan to specific limit names and their maximum allowed values |
| `useUpdatePlanLimitMutation` | Mutation | Maps each plan to specific limit names and their maximum allowed values |
| `useDeletePlanLimitMutation` | Mutation | Maps each plan to specific limit names and their maximum allowed values |
| `usePlanMeterLimitsQuery` | Query | Maps each plan to billing meter quotas (plan_limit values written to balances when plan is applied) |
| `usePlanMeterLimitQuery` | Query | Maps each plan to billing meter quotas (plan_limit values written to balances when plan is applied) |
| `useCreatePlanMeterLimitMutation` | Mutation | Maps each plan to billing meter quotas (plan_limit values written to balances when plan is applied) |
| `useUpdatePlanMeterLimitMutation` | Mutation | Maps each plan to billing meter quotas (plan_limit values written to balances when plan is applied) |
| `useDeletePlanMeterLimitMutation` | Mutation | Maps each plan to billing meter quotas (plan_limit values written to balances when plan is applied) |
| `usePlanPricingsQuery` | Query | Billing intervals and pricing for each plan tier |
| `usePlanPricingQuery` | Query | Billing intervals and pricing for each plan tier |
| `useCreatePlanPricingMutation` | Mutation | Billing intervals and pricing for each plan tier |
| `useUpdatePlanPricingMutation` | Mutation | Billing intervals and pricing for each plan tier |
| `useDeletePlanPricingMutation` | Mutation | Billing intervals and pricing for each plan tier |
| `usePlanSubscriptionsQuery` | Query | Assigns a plan to an entity with subscription lifecycle (start, end, active state) |
| `usePlanSubscriptionQuery` | Query | Assigns a plan to an entity with subscription lifecycle (start, end, active state) |
| `useCreatePlanSubscriptionMutation` | Mutation | Assigns a plan to an entity with subscription lifecycle (start, end, active state) |
| `useUpdatePlanSubscriptionMutation` | Mutation | Assigns a plan to an entity with subscription lifecycle (start, end, active state) |
| `useDeletePlanSubscriptionMutation` | Mutation | Assigns a plan to an entity with subscription lifecycle (start, end, active state) |
| `usePlatformComputeUsageLogsQuery` | Query | Partitioned append-only log of job completions with duration and status |
| `usePlatformComputeUsageLogQuery` | Query | Partitioned append-only log of job completions with duration and status |
| `useCreatePlatformComputeUsageLogMutation` | Mutation | Partitioned append-only log of job completions with duration and status |
| `useUpdatePlatformComputeUsageLogMutation` | Mutation | Partitioned append-only log of job completions with duration and status |
| `useDeletePlatformComputeUsageLogMutation` | Mutation | Partitioned append-only log of job completions with duration and status |
| `usePlatformComputeUsageSummariesQuery` | Query | Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation |
| `usePlatformComputeUsageSummaryQuery` | Query | Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation |
| `useCreatePlatformComputeUsageSummaryMutation` | Mutation | Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation |
| `useUpdatePlatformComputeUsageSummaryMutation` | Mutation | Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation |
| `useDeletePlatformComputeUsageSummaryMutation` | Mutation | Pre-aggregated compute usage summary rollup for dashboards and billing reconciliation |
| `usePlatformDbQueryStatsUsageLogsQuery` | Query | Partitioned log of query execution time from pg_stat_statements |
| `usePlatformDbQueryStatsUsageLogQuery` | Query | Partitioned log of query execution time from pg_stat_statements |
| `useCreatePlatformDbQueryStatsUsageLogMutation` | Mutation | Partitioned log of query execution time from pg_stat_statements |
| `useUpdatePlatformDbQueryStatsUsageLogMutation` | Mutation | Partitioned log of query execution time from pg_stat_statements |
| `useDeletePlatformDbQueryStatsUsageLogMutation` | Mutation | Partitioned log of query execution time from pg_stat_statements |
| `usePlatformDbQueryStatsUsageSummariesQuery` | Query | Pre-aggregated query execution time usage summary rollup |
| `usePlatformDbQueryStatsUsageSummaryQuery` | Query | Pre-aggregated query execution time usage summary rollup |
| `useCreatePlatformDbQueryStatsUsageSummaryMutation` | Mutation | Pre-aggregated query execution time usage summary rollup |
| `useUpdatePlatformDbQueryStatsUsageSummaryMutation` | Mutation | Pre-aggregated query execution time usage summary rollup |
| `useDeletePlatformDbQueryStatsUsageSummaryMutation` | Mutation | Pre-aggregated query execution time usage summary rollup |
| `usePlatformDbTableStatsUsageLogsQuery` | Query | Partitioned log of per-table database statistics (reads, writes, size) from pg_stat_user_tables |
| `usePlatformDbTableStatsUsageLogQuery` | Query | Partitioned log of per-table database statistics (reads, writes, size) from pg_stat_user_tables |
| `useCreatePlatformDbTableStatsUsageLogMutation` | Mutation | Partitioned log of per-table database statistics (reads, writes, size) from pg_stat_user_tables |
| `useUpdatePlatformDbTableStatsUsageLogMutation` | Mutation | Partitioned log of per-table database statistics (reads, writes, size) from pg_stat_user_tables |
| `useDeletePlatformDbTableStatsUsageLogMutation` | Mutation | Partitioned log of per-table database statistics (reads, writes, size) from pg_stat_user_tables |
| `usePlatformDbTableStatsUsageSummariesQuery` | Query | Pre-aggregated per-table statistics usage summary rollup |
| `usePlatformDbTableStatsUsageSummaryQuery` | Query | Pre-aggregated per-table statistics usage summary rollup |
| `useCreatePlatformDbTableStatsUsageSummaryMutation` | Mutation | Pre-aggregated per-table statistics usage summary rollup |
| `useUpdatePlatformDbTableStatsUsageSummaryMutation` | Mutation | Pre-aggregated per-table statistics usage summary rollup |
| `useDeletePlatformDbTableStatsUsageSummaryMutation` | Mutation | Pre-aggregated per-table statistics usage summary rollup |
| `usePlatformInferencePricesQuery` | Query | Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing) |
| `usePlatformInferencePriceQuery` | Query | Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing) |
| `useCreatePlatformInferencePriceMutation` | Mutation | Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing) |
| `useUpdatePlatformInferencePriceMutation` | Mutation | Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing) |
| `useDeletePlatformInferencePriceMutation` | Mutation | Provider/model price catalog: internal per-million-token rates used to cost inference_log rows (COGS, not customer billing) |
| `usePlatformInferenceUsageLogsQuery` | Query | Partitioned append-only log of LLM inference requests with token usage, latency, and RAG context |
| `usePlatformInferenceUsageLogQuery` | Query | Partitioned append-only log of LLM inference requests with token usage, latency, and RAG context |
| `useCreatePlatformInferenceUsageLogMutation` | Mutation | Partitioned append-only log of LLM inference requests with token usage, latency, and RAG context |
| `useUpdatePlatformInferenceUsageLogMutation` | Mutation | Partitioned append-only log of LLM inference requests with token usage, latency, and RAG context |
| `useDeletePlatformInferenceUsageLogMutation` | Mutation | Partitioned append-only log of LLM inference requests with token usage, latency, and RAG context |
| `usePlatformInferenceUsageSummariesQuery` | Query | Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation |
| `usePlatformInferenceUsageSummaryQuery` | Query | Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation |
| `useCreatePlatformInferenceUsageSummaryMutation` | Mutation | Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation |
| `useUpdatePlatformInferenceUsageSummaryMutation` | Mutation | Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation |
| `useDeletePlatformInferenceUsageSummaryMutation` | Mutation | Pre-aggregated inference usage summary rollup for dashboards and billing reconciliation |
| `usePlatformRefusalLogsQuery` | Query | Partitioned per-minute counts of admission-control and gateway refusals, aggregated in memory and flushed in batches |
| `usePlatformRefusalLogQuery` | Query | Partitioned per-minute counts of admission-control and gateway refusals, aggregated in memory and flushed in batches |
| `useCreatePlatformRefusalLogMutation` | Mutation | Partitioned per-minute counts of admission-control and gateway refusals, aggregated in memory and flushed in batches |
| `useUpdatePlatformRefusalLogMutation` | Mutation | Partitioned per-minute counts of admission-control and gateway refusals, aggregated in memory and flushed in batches |
| `useDeletePlatformRefusalLogMutation` | Mutation | Partitioned per-minute counts of admission-control and gateway refusals, aggregated in memory and flushed in batches |
| `usePlatformRefusalUsageSummariesQuery` | Query | Daily rollup of refusal_log per (date, database, lane, reason, route) with the number of distinct source networks |
| `usePlatformRefusalUsageSummaryQuery` | Query | Daily rollup of refusal_log per (date, database, lane, reason, route) with the number of distinct source networks |
| `useCreatePlatformRefusalUsageSummaryMutation` | Mutation | Daily rollup of refusal_log per (date, database, lane, reason, route) with the number of distinct source networks |
| `useUpdatePlatformRefusalUsageSummaryMutation` | Mutation | Daily rollup of refusal_log per (date, database, lane, reason, route) with the number of distinct source networks |
| `useDeletePlatformRefusalUsageSummaryMutation` | Mutation | Daily rollup of refusal_log per (date, database, lane, reason, route) with the number of distinct source networks |
| `usePlatformStorageUsageLogsQuery` | Query | Partitioned append-only log of object storage operations with per-entity usage snapshots |
| `usePlatformStorageUsageLogQuery` | Query | Partitioned append-only log of object storage operations with per-entity usage snapshots |
| `useCreatePlatformStorageUsageLogMutation` | Mutation | Partitioned append-only log of object storage operations with per-entity usage snapshots |
| `useUpdatePlatformStorageUsageLogMutation` | Mutation | Partitioned append-only log of object storage operations with per-entity usage snapshots |
| `useDeletePlatformStorageUsageLogMutation` | Mutation | Partitioned append-only log of object storage operations with per-entity usage snapshots |
| `usePlatformStorageUsageSummariesQuery` | Query | Pre-aggregated storage usage summary rollup with peak consumption and operation counts |
| `usePlatformStorageUsageSummaryQuery` | Query | Pre-aggregated storage usage summary rollup with peak consumption and operation counts |
| `useCreatePlatformStorageUsageSummaryMutation` | Mutation | Pre-aggregated storage usage summary rollup with peak consumption and operation counts |
| `useUpdatePlatformStorageUsageSummaryMutation` | Mutation | Pre-aggregated storage usage summary rollup with peak consumption and operation counts |
| `useDeletePlatformStorageUsageSummaryMutation` | Mutation | Pre-aggregated storage usage summary rollup with peak consumption and operation counts |
| `usePlatformTransferUsageLogsQuery` | Query | Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking |
| `usePlatformTransferUsageLogQuery` | Query | Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking |
| `useCreatePlatformTransferUsageLogMutation` | Mutation | Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking |
| `useUpdatePlatformTransferUsageLogMutation` | Mutation | Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking |
| `useDeletePlatformTransferUsageLogMutation` | Mutation | Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking |
| `usePlatformTransferUsageSummariesQuery` | Query | Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation |
| `usePlatformTransferUsageSummaryQuery` | Query | Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation |
| `useCreatePlatformTransferUsageSummaryMutation` | Mutation | Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation |
| `useUpdatePlatformTransferUsageSummaryMutation` | Mutation | Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation |
| `useDeletePlatformTransferUsageSummaryMutation` | Mutation | Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation |
| `useStorageUsageLogsQuery` | Query | Partitioned append-only log of object storage operations with per-entity usage snapshots |
| `useStorageUsageLogQuery` | Query | Partitioned append-only log of object storage operations with per-entity usage snapshots |
| `useCreateStorageUsageLogMutation` | Mutation | Partitioned append-only log of object storage operations with per-entity usage snapshots |
| `useUpdateStorageUsageLogMutation` | Mutation | Partitioned append-only log of object storage operations with per-entity usage snapshots |
| `useDeleteStorageUsageLogMutation` | Mutation | Partitioned append-only log of object storage operations with per-entity usage snapshots |
| `useStorageUsageSummariesQuery` | Query | Pre-aggregated storage usage summary rollup with peak consumption and operation counts |
| `useStorageUsageSummaryQuery` | Query | Pre-aggregated storage usage summary rollup with peak consumption and operation counts |
| `useCreateStorageUsageSummaryMutation` | Mutation | Pre-aggregated storage usage summary rollup with peak consumption and operation counts |
| `useUpdateStorageUsageSummaryMutation` | Mutation | Pre-aggregated storage usage summary rollup with peak consumption and operation counts |
| `useDeleteStorageUsageSummaryMutation` | Mutation | Pre-aggregated storage usage summary rollup with peak consumption and operation counts |
| `useTransferUsageLogsQuery` | Query | Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking |
| `useTransferUsageLogQuery` | Query | Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking |
| `useCreateTransferUsageLogMutation` | Mutation | Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking |
| `useUpdateTransferUsageLogMutation` | Mutation | Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking |
| `useDeleteTransferUsageLogMutation` | Mutation | Partitioned append-only log of API requests, webhooks, and file transfers with bandwidth tracking |
| `useTransferUsageSummariesQuery` | Query | Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation |
| `useTransferUsageSummaryQuery` | Query | Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation |
| `useCreateTransferUsageSummaryMutation` | Mutation | Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation |
| `useUpdateTransferUsageSummaryMutation` | Mutation | Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation |
| `useDeleteTransferUsageSummaryMutation` | Mutation | Pre-aggregated transfer usage summary rollup for dashboards and billing reconciliation |
| `useBillingAccountStatusQuery` | Query | billingAccountStatus |
| `useBillingUsageSyncStatusQuery` | Query | billingUsageSyncStatus |
| `useCaptureAppLimitDefaultsQuery` | Query | captureAppLimitDefaults |
| `useCaptureOrgLimitDefaultsQuery` | Query | captureOrgLimitDefaults |
| `useEmbedTextQuery` | Query | Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector. |
| `useRagQueryQuery` | Query | RAG (Retrieval-Augmented Generation) query.
Embeds the prompt, searches chunk-aware tables for similar content,
assembles context, and calls the chat LLM to generate an answer.
Requires both an embedding provider and a chat provider to be configured. |
| `useGrantBillingCreditsMutation` | Mutation | grantBillingCredits |
| `useProvisionBucketMutation` | Mutation | Reconcile an S3 bucket for a logical bucket in the database.
Records the request on the bucket row via RLS; the bucket's job
trigger then enqueues the same storage:provision_bucket job used on
INSERT, and repeated requests collapse into one pending job. This is
idempotent for an already-reconciled bucket; failures become GraphQL
errors. |
| `useSeedAppLimitCapsDefaultsMutation` | Mutation | seedAppLimitCapsDefaults |
| `useSeedAppLimitDefaultsMutation` | Mutation | seedAppLimitDefaults |
| `useSeedMeterDefaultsMutation` | Mutation | seedMeterDefaults |
| `useSeedOrgLimitCapsDefaultsMutation` | Mutation | seedOrgLimitCapsDefaults |
| `useSeedOrgLimitDefaultsMutation` | Mutation | seedOrgLimitDefaults |
| `useSeedPlanMutation` | Mutation | seedPlan |
| `useSetBillingOverflowMutation` | Mutation | setBillingOverflow |

## Table Hooks

### AppLimitCap

```typescript
// List all appLimitCaps
const { data, isLoading } = useAppLimitCapsQuery({
  selection: { fields: { entityId: true, id: true, max: true, name: true } },
});

// Get one appLimitCap
const { data: item } = useAppLimitCapQuery({
  id: '<UUID>',
  selection: { fields: { entityId: true, id: true, max: true, name: true } },
});

// Create a appLimitCap
const { mutate: create } = useCreateAppLimitCapMutation({
  selection: { fields: { id: true } },
});
create({ entityId: '<UUID>', max: '<BigInt>', name: '<String>' });
```

### AppLimitCapsDefault

```typescript
// List all appLimitCapsDefaults
const { data, isLoading } = useAppLimitCapsDefaultsQuery({
  selection: { fields: { id: true, max: true, name: true } },
});

// Get one appLimitCapsDefault
const { data: item } = useAppLimitCapsDefaultQuery({
  id: '<UUID>',
  selection: { fields: { id: true, max: true, name: true } },
});

// Create a appLimitCapsDefault
const { mutate: create } = useCreateAppLimitCapsDefaultMutation({
  selection: { fields: { id: true } },
});
create({ max: '<BigInt>', name: '<String>' });
```

### AppLimit

```typescript
// List all appLimits
const { data, isLoading } = useAppLimitsQuery({
  selection: { fields: { actorId: true, entityType: true, id: true, max: true, name: true, num: true, organizationId: true, periodCredits: true, planMax: true, purchasedCredits: true, softMax: true, windowDuration: true, windowStart: true } },
});

// Get one appLimit
const { data: item } = useAppLimitQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, entityType: true, id: true, max: true, name: true, num: true, organizationId: true, periodCredits: true, planMax: true, purchasedCredits: true, softMax: true, windowDuration: true, windowStart: true } },
});

// Create a appLimit
const { mutate: create } = useCreateAppLimitMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', entityType: '<String>', max: '<BigInt>', name: '<String>', num: '<BigInt>', organizationId: '<UUID>', periodCredits: '<BigInt>', planMax: '<BigInt>', purchasedCredits: '<BigInt>', softMax: '<BigInt>', windowDuration: '<Interval>', windowStart: '<Datetime>' });
```

### AppLimitCreditCode

```typescript
// List all appLimitCreditCodes
const { data, isLoading } = useAppLimitCreditCodesQuery({
  selection: { fields: { code: true, currentRedemptions: true, expiresAt: true, id: true, maxRedemptions: true } },
});

// Get one appLimitCreditCode
const { data: item } = useAppLimitCreditCodeQuery({
  id: '<UUID>',
  selection: { fields: { code: true, currentRedemptions: true, expiresAt: true, id: true, maxRedemptions: true } },
});

// Create a appLimitCreditCode
const { mutate: create } = useCreateAppLimitCreditCodeMutation({
  selection: { fields: { id: true } },
});
create({ code: '<String>', currentRedemptions: '<Int>', expiresAt: '<Datetime>', maxRedemptions: '<Int>' });
```

### AppLimitCreditCodeItem

```typescript
// List all appLimitCreditCodeItems
const { data, isLoading } = useAppLimitCreditCodeItemsQuery({
  selection: { fields: { amount: true, creditCodeId: true, creditType: true, defaultLimitId: true, id: true } },
});

// Get one appLimitCreditCodeItem
const { data: item } = useAppLimitCreditCodeItemQuery({
  id: '<UUID>',
  selection: { fields: { amount: true, creditCodeId: true, creditType: true, defaultLimitId: true, id: true } },
});

// Create a appLimitCreditCodeItem
const { mutate: create } = useCreateAppLimitCreditCodeItemMutation({
  selection: { fields: { id: true } },
});
create({ amount: '<BigInt>', creditCodeId: '<UUID>', creditType: '<String>', defaultLimitId: '<UUID>' });
```

### AppLimitCredit

```typescript
// List all appLimitCredits
const { data, isLoading } = useAppLimitCreditsQuery({
  selection: { fields: { actorId: true, amount: true, creditType: true, defaultLimitId: true, id: true, reason: true } },
});

// Get one appLimitCredit
const { data: item } = useAppLimitCreditQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, amount: true, creditType: true, defaultLimitId: true, id: true, reason: true } },
});

// Create a appLimitCredit
const { mutate: create } = useCreateAppLimitCreditMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', amount: '<BigInt>', creditType: '<String>', defaultLimitId: '<UUID>', reason: '<String>' });
```

### AppLimitCreditRedemption

```typescript
// List all appLimitCreditRedemptions
const { data, isLoading } = useAppLimitCreditRedemptionsQuery({
  selection: { fields: { creditCodeId: true, entityId: true, entityType: true, id: true, organizationId: true } },
});

// Get one appLimitCreditRedemption
const { data: item } = useAppLimitCreditRedemptionQuery({
  id: '<UUID>',
  selection: { fields: { creditCodeId: true, entityId: true, entityType: true, id: true, organizationId: true } },
});

// Create a appLimitCreditRedemption
const { mutate: create } = useCreateAppLimitCreditRedemptionMutation({
  selection: { fields: { id: true } },
});
create({ creditCodeId: '<UUID>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>' });
```

### AppLimitDefault

```typescript
// List all appLimitDefaults
const { data, isLoading } = useAppLimitDefaultsQuery({
  selection: { fields: { id: true, max: true, name: true, softMax: true } },
});

// Get one appLimitDefault
const { data: item } = useAppLimitDefaultQuery({
  id: '<UUID>',
  selection: { fields: { id: true, max: true, name: true, softMax: true } },
});

// Create a appLimitDefault
const { mutate: create } = useCreateAppLimitDefaultMutation({
  selection: { fields: { id: true } },
});
create({ max: '<BigInt>', name: '<String>', softMax: '<BigInt>' });
```

### AppLimitEvent

```typescript
// List all appLimitEvents
const { data, isLoading } = useAppLimitEventsQuery({
  selection: { fields: { actorId: true, createdAt: true, delta: true, entityId: true, entityType: true, eventType: true, id: true, maxAtEvent: true, name: true, numAfter: true, numBefore: true, organizationId: true, reason: true } },
});

// Get one appLimitEvent
const { data: item } = useAppLimitEventQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, createdAt: true, delta: true, entityId: true, entityType: true, eventType: true, id: true, maxAtEvent: true, name: true, numAfter: true, numBefore: true, organizationId: true, reason: true } },
});

// Create a appLimitEvent
const { mutate: create } = useCreateAppLimitEventMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', delta: '<BigInt>', entityId: '<UUID>', entityType: '<String>', eventType: '<String>', maxAtEvent: '<BigInt>', name: '<String>', numAfter: '<BigInt>', numBefore: '<BigInt>', organizationId: '<UUID>', reason: '<String>' });
```

### AppLimitWarning

```typescript
// List all appLimitWarnings
const { data, isLoading } = useAppLimitWarningsQuery({
  selection: { fields: { id: true, name: true, taskIdentifier: true, thresholdValue: true, warningType: true } },
});

// Get one appLimitWarning
const { data: item } = useAppLimitWarningQuery({
  id: '<UUID>',
  selection: { fields: { id: true, name: true, taskIdentifier: true, thresholdValue: true, warningType: true } },
});

// Create a appLimitWarning
const { mutate: create } = useCreateAppLimitWarningMutation({
  selection: { fields: { id: true } },
});
create({ name: '<String>', taskIdentifier: '<String>', thresholdValue: '<BigInt>', warningType: '<String>' });
```

### BillingBalance

```typescript
// List all billingBalances
const { data, isLoading } = useBillingBalancesQuery({
  selection: { fields: { allowOverflow: true, currentUsage: true, effectiveLimit: true, entityId: true, id: true, meterSlug: true, monthlySpendLimit: true, monthlySpendUsed: true, nextExpiresAt: true, periodCredits: true, periodStart: true, planLimit: true, purchasedCredits: true, rolloverCredits: true, spendPeriodStart: true } },
});

// Get one billingBalance
const { data: item } = useBillingBalanceQuery({
  id: '<UUID>',
  selection: { fields: { allowOverflow: true, currentUsage: true, effectiveLimit: true, entityId: true, id: true, meterSlug: true, monthlySpendLimit: true, monthlySpendUsed: true, nextExpiresAt: true, periodCredits: true, periodStart: true, planLimit: true, purchasedCredits: true, rolloverCredits: true, spendPeriodStart: true } },
});

```

### BillingCustomer

```typescript
// List all billingCustomers
const { data, isLoading } = useBillingCustomersQuery({
  selection: { fields: { createdAt: true, entityId: true, externalCustomerId: true, id: true, metadata: true, provider: true, updatedAt: true } },
});

// Get one billingCustomer
const { data: item } = useBillingCustomerQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, entityId: true, externalCustomerId: true, id: true, metadata: true, provider: true, updatedAt: true } },
});

```

### BillingCustomerOverviewRecord

```typescript
// List all billingCustomerOverview
const { data, isLoading } = useBillingCustomerOverviewQuery({
  selection: { fields: { customerSince: true, entityId: true, externalCustomerId: true, lifecycle: true, live: true, planId: true, planStartedAt: true, reviewReason: true, scheduledEffectiveAt: true, scheduledPlanPricingId: true, scheduledState: true, usagePeak: true } },
});

```

### BillingDispute

```typescript
// List all billingDisputes
const { data, isLoading } = useBillingDisputesQuery({
  selection: { fields: { amount: true, closedAt: true, createdAt: true, creditAmount: true, creditsReversed: true, currency: true, entityId: true, evidenceDueBy: true, externalChargeId: true, externalDisputeId: true, id: true, metadata: true, meterSlug: true, openedAt: true, provider: true, reason: true, status: true, updatedAt: true } },
});

// Get one billingDispute
const { data: item } = useBillingDisputeQuery({
  id: '<UUID>',
  selection: { fields: { amount: true, closedAt: true, createdAt: true, creditAmount: true, creditsReversed: true, currency: true, entityId: true, evidenceDueBy: true, externalChargeId: true, externalDisputeId: true, id: true, metadata: true, meterSlug: true, openedAt: true, provider: true, reason: true, status: true, updatedAt: true } },
});

```

### BillingHealth

```typescript
// List all billingHealths
const { data, isLoading } = useBillingHealthsQuery({
  selection: { fields: { checkedAt: true, checks: true, databaseId: true, id: true, nextStep: true, ready: true } },
});

// Get one billingHealth
const { data: item } = useBillingHealthQuery({
  id: '<UUID>',
  selection: { fields: { checkedAt: true, checks: true, databaseId: true, id: true, nextStep: true, ready: true } },
});

```

### BillingInvoice

```typescript
// List all billingInvoices
const { data, isLoading } = useBillingInvoicesQuery({
  selection: { fields: { amountDue: true, amountPaid: true, billingReason: true, createdAt: true, currency: true, entityId: true, externalCustomerId: true, externalInvoiceId: true, externalSubscriptionId: true, hostedInvoiceUrl: true, id: true, invoicePdf: true, metadata: true, paidAt: true, periodEnd: true, periodStart: true, provider: true, status: true, updatedAt: true, voidedAt: true } },
});

// Get one billingInvoice
const { data: item } = useBillingInvoiceQuery({
  id: '<UUID>',
  selection: { fields: { amountDue: true, amountPaid: true, billingReason: true, createdAt: true, currency: true, entityId: true, externalCustomerId: true, externalInvoiceId: true, externalSubscriptionId: true, hostedInvoiceUrl: true, id: true, invoicePdf: true, metadata: true, paidAt: true, periodEnd: true, periodStart: true, provider: true, status: true, updatedAt: true, voidedAt: true } },
});

```

### BillingOperation

```typescript
// List all billingOperations
const { data, isLoading } = useBillingOperationsQuery({
  selection: { fields: { action: true, createdAt: true, createdBy: true, deadlineAt: true, entityId: true, errorCode: true, id: true, providerReference: true, retryable: true, state: true, updatedAt: true } },
});

// Get one billingOperation
const { data: item } = useBillingOperationQuery({
  id: '<UUID>',
  selection: { fields: { action: true, createdAt: true, createdBy: true, deadlineAt: true, entityId: true, errorCode: true, id: true, providerReference: true, retryable: true, state: true, updatedAt: true } },
});

```

### BillingPaymentsAfterEndRecord

```typescript
// List all billingPaymentsAfterEnd
const { data, isLoading } = useBillingPaymentsAfterEndQuery({
  selection: { fields: { amountPaid: true, currency: true, endedAt: true, entityId: true, externalInvoiceId: true, externalSubscriptionId: true, hostedInvoiceUrl: true, paidAt: true } },
});

```

### BillingPrice

```typescript
// List all billingPrices
const { data, isLoading } = useBillingPricesQuery({
  selection: { fields: { createdAt: true, externalPriceId: true, id: true, metadata: true, provider: true, resourceId: true } },
});

// Get one billingPrice
const { data: item } = useBillingPriceQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, externalPriceId: true, id: true, metadata: true, provider: true, resourceId: true } },
});

```

### BillingProduct

```typescript
// List all billingProducts
const { data, isLoading } = useBillingProductsQuery({
  selection: { fields: { createdAt: true, externalProductId: true, id: true, metadata: true, provider: true, resourceId: true } },
});

// Get one billingProduct
const { data: item } = useBillingProductQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, externalProductId: true, id: true, metadata: true, provider: true, resourceId: true } },
});

```

### BillingProviderState

```typescript
// List all billingProviderStates
const { data, isLoading } = useBillingProviderStatesQuery({
  selection: { fields: { createdAt: true, entityId: true, externalSubscriptionId: true, graceDeadlineAt: true, id: true, lastCheckedAt: true, lastProviderEventAt: true, lifecycle: true, pastDueSince: true, providerStatus: true, reviewReason: true, scheduledEffectiveAt: true, scheduledPlanPricingId: true, scheduledState: true, updatedAt: true } },
});

// Get one billingProviderState
const { data: item } = useBillingProviderStateQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, entityId: true, externalSubscriptionId: true, graceDeadlineAt: true, id: true, lastCheckedAt: true, lastProviderEventAt: true, lifecycle: true, pastDueSince: true, providerStatus: true, reviewReason: true, scheduledEffectiveAt: true, scheduledPlanPricingId: true, scheduledState: true, updatedAt: true } },
});

```

### BillingRefund

```typescript
// List all billingRefunds
const { data, isLoading } = useBillingRefundsQuery({
  selection: { fields: { amount: true, createdAt: true, creditAmount: true, currency: true, entityId: true, externalChargeId: true, externalRefundId: true, id: true, metadata: true, meterSlug: true, provider: true, reason: true, status: true } },
});

// Get one billingRefund
const { data: item } = useBillingRefundQuery({
  id: '<UUID>',
  selection: { fields: { amount: true, createdAt: true, creditAmount: true, currency: true, entityId: true, externalChargeId: true, externalRefundId: true, id: true, metadata: true, meterSlug: true, provider: true, reason: true, status: true } },
});

```

### BillingRevenueSummaryRecord

```typescript
// List all billingRevenueSummary
const { data, isLoading } = useBillingRevenueSummaryQuery({
  selection: { fields: { currency: true, customers: true, lifecycle: true, mrrMinor: true, paying: true, planId: true } },
});

```

### BillingRevenueTrendRecord

```typescript
// List all billingRevenueTrend
const { data, isLoading } = useBillingRevenueTrendQuery({
  selection: { fields: { amountMinor: true, currency: true, month: true } },
});

```

### BillingSubscription

```typescript
// List all billingSubscriptions
const { data, isLoading } = useBillingSubscriptionsQuery({
  selection: { fields: { cancelAt: true, createdAt: true, currentPeriodEnd: true, currentPeriodStart: true, entityId: true, externalSubscriptionId: true, externalSubscriptionItemId: true, id: true, metadata: true, provider: true, resourceId: true, status: true, updatedAt: true } },
});

// Get one billingSubscription
const { data: item } = useBillingSubscriptionQuery({
  id: '<UUID>',
  selection: { fields: { cancelAt: true, createdAt: true, currentPeriodEnd: true, currentPeriodStart: true, entityId: true, externalSubscriptionId: true, externalSubscriptionItemId: true, id: true, metadata: true, provider: true, resourceId: true, status: true, updatedAt: true } },
});

```

### BillingUsageSummary

```typescript
// List all billingUsageSummaries
const { data, isLoading } = useBillingUsageSummariesQuery({
  selection: { fields: { creditsConsumed: true, entityId: true, entityType: true, id: true, meterSlug: true, organizationId: true, overageUnits: true, periodEnd: true, periodStart: true, planLimit: true, quantityUsed: true } },
});

// Get one billingUsageSummary
const { data: item } = useBillingUsageSummaryQuery({
  id: '<UUID>',
  selection: { fields: { creditsConsumed: true, entityId: true, entityType: true, id: true, meterSlug: true, organizationId: true, overageUnits: true, periodEnd: true, periodStart: true, planLimit: true, quantityUsed: true } },
});

// Create a billingUsageSummary
const { mutate: create } = useCreateBillingUsageSummaryMutation({
  selection: { fields: { id: true } },
});
create({ creditsConsumed: '<BigFloat>', entityId: '<UUID>', entityType: '<String>', meterSlug: '<String>', organizationId: '<UUID>', overageUnits: '<BigFloat>', periodEnd: '<Datetime>', periodStart: '<Datetime>', planLimit: '<BigFloat>', quantityUsed: '<BigFloat>' });
```

### ComputeUsageLog

```typescript
// List all computeUsageLogs
const { data, isLoading } = useComputeUsageLogsQuery({
  selection: { fields: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } },
});

// Get one computeUsageLog
const { data: item } = useComputeUsageLogQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } },
});

// Create a computeUsageLog
const { mutate: create } = useCreateComputeUsageLogMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', completedAt: '<Datetime>', databaseId: '<UUID>', durationMs: '<Int>', entityId: '<UUID>', entityType: '<String>', error: '<String>', invocationId: '<UUID>', jobId: '<BigInt>', metadata: '<JSON>', namespaceId: '<UUID>', organizationId: '<UUID>', principalId: '<UUID>', status: '<String>', taskIdentifier: '<String>' });
```

### ComputeUsageSummary

```typescript
// List all computeUsageSummaries
const { data, isLoading } = useComputeUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } },
});

// Get one computeUsageSummary
const { data: item } = useComputeUsageSummaryQuery({
  id: '<UUID>',
  selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } },
});

// Create a computeUsageSummary
const { mutate: create } = useCreateComputeUsageSummaryMutation({
  selection: { fields: { id: true } },
});
create({ databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', invocationCalls: '<BigInt>', maxDurationMs: '<Int>', minDurationMs: '<Int>', namespaceId: '<UUID>', organizationId: '<UUID>', successful: '<BigInt>', taskIdentifier: '<String>', totalCalls: '<BigInt>', totalDurationMs: '<BigInt>', totalStorageBytes: '<BigInt>' });
```

### CreditPack

```typescript
// List all creditPacks
const { data, isLoading } = useCreditPacksQuery({
  selection: { fields: { amount: true, createdAt: true, creditType: true, currency: true, description: true, displayName: true, expiresAfter: true, id: true, isActive: true, meterId: true, price: true, slug: true, updatedAt: true } },
});

// Get one creditPack
const { data: item } = useCreditPackQuery({
  id: '<UUID>',
  selection: { fields: { amount: true, createdAt: true, creditType: true, currency: true, description: true, displayName: true, expiresAfter: true, id: true, isActive: true, meterId: true, price: true, slug: true, updatedAt: true } },
});

// Create a creditPack
const { mutate: create } = useCreateCreditPackMutation({
  selection: { fields: { id: true } },
});
create({ amount: '<BigInt>', creditType: '<String>', currency: '<String>', description: '<String>', displayName: '<String>', expiresAfter: '<Interval>', isActive: '<Boolean>', meterId: '<UUID>', price: '<BigInt>', slug: '<String>' });
```

### InferencePrice

```typescript
// List all inferencePrices
const { data, isLoading } = useInferencePricesQuery({
  selection: { fields: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } },
});

// Get one inferencePrice
const { data: item } = useInferencePriceQuery({
  id: '<UUID>',
  selection: { fields: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } },
});

// Create a inferencePrice
const { mutate: create } = useCreateInferencePriceMutation({
  selection: { fields: { id: true } },
});
create({ cacheReadPerMillion: '<BigFloat>', cacheWritePerMillion: '<BigFloat>', currency: '<String>', effectiveFrom: '<Datetime>', effectiveTo: '<Datetime>', inputPerMillion: '<BigFloat>', metadata: '<JSON>', model: '<String>', outputPerMillion: '<BigFloat>', provider: '<String>' });
```

### InferenceUsageLog

```typescript
// List all inferenceUsageLogs
const { data, isLoading } = useInferenceUsageLogsQuery({
  selection: { fields: { actorId: true, attempt: true, cacheReadTokens: true, cacheWriteTokens: true, chunksRetrieved: true, cost: true, createdAt: true, databaseId: true, embeddingLatencyMs: true, embeddingModel: true, entityId: true, entityType: true, errorType: true, id: true, inputTokens: true, invocationId: true, jobId: true, latencyMs: true, metadata: true, model: true, operation: true, organizationId: true, outputTokens: true, priceId: true, principalId: true, provider: true, ragEnabled: true, rawUsage: true, requestId: true, runId: true, service: true, status: true, totalTokens: true } },
});

// Get one inferenceUsageLog
const { data: item } = useInferenceUsageLogQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, attempt: true, cacheReadTokens: true, cacheWriteTokens: true, chunksRetrieved: true, cost: true, createdAt: true, databaseId: true, embeddingLatencyMs: true, embeddingModel: true, entityId: true, entityType: true, errorType: true, id: true, inputTokens: true, invocationId: true, jobId: true, latencyMs: true, metadata: true, model: true, operation: true, organizationId: true, outputTokens: true, priceId: true, principalId: true, provider: true, ragEnabled: true, rawUsage: true, requestId: true, runId: true, service: true, status: true, totalTokens: true } },
});

// Create a inferenceUsageLog
const { mutate: create } = useCreateInferenceUsageLogMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', attempt: '<Int>', cacheReadTokens: '<BigInt>', cacheWriteTokens: '<BigInt>', chunksRetrieved: '<Int>', cost: '<BigFloat>', databaseId: '<UUID>', embeddingLatencyMs: '<Int>', embeddingModel: '<String>', entityId: '<UUID>', entityType: '<String>', errorType: '<String>', inputTokens: '<BigInt>', invocationId: '<UUID>', jobId: '<BigInt>', latencyMs: '<Int>', metadata: '<JSON>', model: '<String>', operation: '<String>', organizationId: '<UUID>', outputTokens: '<BigInt>', priceId: '<UUID>', principalId: '<UUID>', provider: '<String>', ragEnabled: '<Boolean>', rawUsage: '<JSON>', requestId: '<UUID>', runId: '<UUID>', service: '<String>', status: '<String>', totalTokens: '<BigInt>' });
```

### InferenceUsageSummary

```typescript
// List all inferenceUsageSummaries
const { data, isLoading } = useInferenceUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } },
});

// Get one inferenceUsageSummary
const { data: item } = useInferenceUsageSummaryQuery({
  id: '<UUID>',
  selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } },
});

// Create a inferenceUsageSummary
const { mutate: create } = useCreateInferenceUsageSummaryMutation({
  selection: { fields: { id: true } },
});
create({ databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', model: '<String>', operation: '<String>', organizationId: '<UUID>', requestCount: '<BigInt>', service: '<String>', totalLatencyMs: '<BigInt>', totalTokens: '<BigInt>' });
```

### Ledger

```typescript
// List all ledgers
const { data, isLoading } = useLedgersQuery({
  selection: { fields: { createdAt: true, delta: true, entityId: true, entityType: true, entryType: true, id: true, idempotencyKey: true, ledgerClass: true, metadata: true, meterSlug: true, organizationId: true, sourceId: true, sourceType: true, usageAfter: true } },
});

// Get one ledger
const { data: item } = useLedgerQuery({
  id: '<UUID>',
  selection: { fields: { createdAt: true, delta: true, entityId: true, entityType: true, entryType: true, id: true, idempotencyKey: true, ledgerClass: true, metadata: true, meterSlug: true, organizationId: true, sourceId: true, sourceType: true, usageAfter: true } },
});

// Create a ledger
const { mutate: create } = useCreateLedgerMutation({
  selection: { fields: { id: true } },
});
create({ delta: '<BigFloat>', entityId: '<UUID>', entityType: '<String>', entryType: '<String>', idempotencyKey: '<String>', ledgerClass: '<String>', metadata: '<JSON>', meterSlug: '<String>', organizationId: '<UUID>', sourceId: '<String>', sourceType: '<String>', usageAfter: '<BigFloat>' });
```

### Meter

```typescript
// List all meters
const { data, isLoading } = useMetersQuery({
  selection: { fields: { categoryMeter: true, creditCost: true, displayName: true, id: true, isActive: true, meterType: true, periodInterval: true, rolloverCap: true, slug: true, unit: true } },
});

// Get one meter
const { data: item } = useMeterQuery({
  id: '<UUID>',
  selection: { fields: { categoryMeter: true, creditCost: true, displayName: true, id: true, isActive: true, meterType: true, periodInterval: true, rolloverCap: true, slug: true, unit: true } },
});

// Create a meter
const { mutate: create } = useCreateMeterMutation({
  selection: { fields: { id: true } },
});
create({ categoryMeter: '<String>', creditCost: '<BigFloat>', displayName: '<String>', isActive: '<Boolean>', meterType: '<String>', periodInterval: '<Interval>', rolloverCap: '<BigInt>', slug: '<String>', unit: '<String>' });
```

### MeterCredit

```typescript
// List all meterCredits
const { data, isLoading } = useMeterCreditsQuery({
  selection: { fields: { amount: true, createdAt: true, creditType: true, entityId: true, entityType: true, expiresAt: true, externalEventId: true, id: true, ledgerEntryType: true, meterId: true, organizationId: true, provider: true, reason: true, remaining: true } },
});

// Get one meterCredit
const { data: item } = useMeterCreditQuery({
  id: '<UUID>',
  selection: { fields: { amount: true, createdAt: true, creditType: true, entityId: true, entityType: true, expiresAt: true, externalEventId: true, id: true, ledgerEntryType: true, meterId: true, organizationId: true, provider: true, reason: true, remaining: true } },
});

// Create a meterCredit
const { mutate: create } = useCreateMeterCreditMutation({
  selection: { fields: { id: true } },
});
create({ amount: '<BigInt>', creditType: '<String>', entityId: '<UUID>', entityType: '<String>', expiresAt: '<Datetime>', externalEventId: '<String>', ledgerEntryType: '<String>', meterId: '<UUID>', organizationId: '<UUID>', provider: '<String>', reason: '<String>', remaining: '<BigFloat>' });
```

### MeterDefault

```typescript
// List all meterDefaults
const { data, isLoading } = useMeterDefaultsQuery({
  selection: { fields: { categoryMeter: true, creditCost: true, defaultPlanLimit: true, displayName: true, id: true, isActive: true, meterType: true, slug: true, unit: true } },
});

// Get one meterDefault
const { data: item } = useMeterDefaultQuery({
  id: '<UUID>',
  selection: { fields: { categoryMeter: true, creditCost: true, defaultPlanLimit: true, displayName: true, id: true, isActive: true, meterType: true, slug: true, unit: true } },
});

// Create a meterDefault
const { mutate: create } = useCreateMeterDefaultMutation({
  selection: { fields: { id: true } },
});
create({ categoryMeter: '<String>', creditCost: '<BigFloat>', defaultPlanLimit: '<BigInt>', displayName: '<String>', isActive: '<Boolean>', meterType: '<String>', slug: '<String>', unit: '<String>' });
```

### MeterSource

```typescript
// List all meterSources
const { data, isLoading } = useMeterSourcesQuery({
  selection: { fields: { aggregationType: true, dimensionPath: true, id: true, isActive: true, meterSlug: true, sourceMetric: true } },
});

// Get one meterSource
const { data: item } = useMeterSourceQuery({
  id: '<UUID>',
  selection: { fields: { aggregationType: true, dimensionPath: true, id: true, isActive: true, meterSlug: true, sourceMetric: true } },
});

// Create a meterSource
const { mutate: create } = useCreateMeterSourceMutation({
  selection: { fields: { id: true } },
});
create({ aggregationType: '<String>', dimensionPath: '<String>', isActive: '<Boolean>', meterSlug: '<String>', sourceMetric: '<String>' });
```

### OrgLimitAggregate

```typescript
// List all orgLimitAggregates
const { data, isLoading } = useOrgLimitAggregatesQuery({
  selection: { fields: { entityId: true, entityType: true, id: true, max: true, name: true, num: true, organizationId: true, periodCredits: true, planMax: true, purchasedCredits: true, reserved: true, softMax: true, windowDuration: true, windowStart: true } },
});

// Get one orgLimitAggregate
const { data: item } = useOrgLimitAggregateQuery({
  id: '<UUID>',
  selection: { fields: { entityId: true, entityType: true, id: true, max: true, name: true, num: true, organizationId: true, periodCredits: true, planMax: true, purchasedCredits: true, reserved: true, softMax: true, windowDuration: true, windowStart: true } },
});

// Create a orgLimitAggregate
const { mutate: create } = useCreateOrgLimitAggregateMutation({
  selection: { fields: { id: true } },
});
create({ entityId: '<UUID>', entityType: '<String>', max: '<BigInt>', name: '<String>', num: '<BigInt>', organizationId: '<UUID>', periodCredits: '<BigInt>', planMax: '<BigInt>', purchasedCredits: '<BigInt>', reserved: '<BigInt>', softMax: '<BigInt>', windowDuration: '<Interval>', windowStart: '<Datetime>' });
```

### OrgLimitCap

```typescript
// List all orgLimitCaps
const { data, isLoading } = useOrgLimitCapsQuery({
  selection: { fields: { entityId: true, id: true, max: true, name: true } },
});

// Get one orgLimitCap
const { data: item } = useOrgLimitCapQuery({
  id: '<UUID>',
  selection: { fields: { entityId: true, id: true, max: true, name: true } },
});

// Create a orgLimitCap
const { mutate: create } = useCreateOrgLimitCapMutation({
  selection: { fields: { id: true } },
});
create({ entityId: '<UUID>', max: '<BigInt>', name: '<String>' });
```

### OrgLimitCapsDefault

```typescript
// List all orgLimitCapsDefaults
const { data, isLoading } = useOrgLimitCapsDefaultsQuery({
  selection: { fields: { id: true, max: true, name: true } },
});

// Get one orgLimitCapsDefault
const { data: item } = useOrgLimitCapsDefaultQuery({
  id: '<UUID>',
  selection: { fields: { id: true, max: true, name: true } },
});

// Create a orgLimitCapsDefault
const { mutate: create } = useCreateOrgLimitCapsDefaultMutation({
  selection: { fields: { id: true } },
});
create({ max: '<BigInt>', name: '<String>' });
```

### OrgLimit

```typescript
// List all orgLimits
const { data, isLoading } = useOrgLimitsQuery({
  selection: { fields: { actorId: true, entityId: true, entityType: true, id: true, max: true, name: true, num: true, organizationId: true, periodCredits: true, planMax: true, purchasedCredits: true, softMax: true, windowDuration: true, windowStart: true } },
});

// Get one orgLimit
const { data: item } = useOrgLimitQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, entityId: true, entityType: true, id: true, max: true, name: true, num: true, organizationId: true, periodCredits: true, planMax: true, purchasedCredits: true, softMax: true, windowDuration: true, windowStart: true } },
});

// Create a orgLimit
const { mutate: create } = useCreateOrgLimitMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', entityId: '<UUID>', entityType: '<String>', max: '<BigInt>', name: '<String>', num: '<BigInt>', organizationId: '<UUID>', periodCredits: '<BigInt>', planMax: '<BigInt>', purchasedCredits: '<BigInt>', softMax: '<BigInt>', windowDuration: '<Interval>', windowStart: '<Datetime>' });
```

### OrgLimitCredit

```typescript
// List all orgLimitCredits
const { data, isLoading } = useOrgLimitCreditsQuery({
  selection: { fields: { actorId: true, amount: true, creditType: true, defaultLimitId: true, entityId: true, entityType: true, id: true, organizationId: true, reason: true } },
});

// Get one orgLimitCredit
const { data: item } = useOrgLimitCreditQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, amount: true, creditType: true, defaultLimitId: true, entityId: true, entityType: true, id: true, organizationId: true, reason: true } },
});

// Create a orgLimitCredit
const { mutate: create } = useCreateOrgLimitCreditMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', amount: '<BigInt>', creditType: '<String>', defaultLimitId: '<UUID>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>', reason: '<String>' });
```

### OrgLimitDefault

```typescript
// List all orgLimitDefaults
const { data, isLoading } = useOrgLimitDefaultsQuery({
  selection: { fields: { id: true, max: true, name: true, softMax: true } },
});

// Get one orgLimitDefault
const { data: item } = useOrgLimitDefaultQuery({
  id: '<UUID>',
  selection: { fields: { id: true, max: true, name: true, softMax: true } },
});

// Create a orgLimitDefault
const { mutate: create } = useCreateOrgLimitDefaultMutation({
  selection: { fields: { id: true } },
});
create({ max: '<BigInt>', name: '<String>', softMax: '<BigInt>' });
```

### OrgLimitEvent

```typescript
// List all orgLimitEvents
const { data, isLoading } = useOrgLimitEventsQuery({
  selection: { fields: { actorId: true, createdAt: true, delta: true, entityId: true, entityType: true, eventType: true, id: true, maxAtEvent: true, name: true, numAfter: true, numBefore: true, organizationId: true, reason: true } },
});

// Get one orgLimitEvent
const { data: item } = useOrgLimitEventQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, createdAt: true, delta: true, entityId: true, entityType: true, eventType: true, id: true, maxAtEvent: true, name: true, numAfter: true, numBefore: true, organizationId: true, reason: true } },
});

// Create a orgLimitEvent
const { mutate: create } = useCreateOrgLimitEventMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', delta: '<BigInt>', entityId: '<UUID>', entityType: '<String>', eventType: '<String>', maxAtEvent: '<BigInt>', name: '<String>', numAfter: '<BigInt>', numBefore: '<BigInt>', organizationId: '<UUID>', reason: '<String>' });
```

### OrgLimitWarning

```typescript
// List all orgLimitWarnings
const { data, isLoading } = useOrgLimitWarningsQuery({
  selection: { fields: { entityId: true, id: true, name: true, taskIdentifier: true, thresholdValue: true, warningType: true } },
});

// Get one orgLimitWarning
const { data: item } = useOrgLimitWarningQuery({
  id: '<UUID>',
  selection: { fields: { entityId: true, id: true, name: true, taskIdentifier: true, thresholdValue: true, warningType: true } },
});

// Create a orgLimitWarning
const { mutate: create } = useCreateOrgLimitWarningMutation({
  selection: { fields: { id: true } },
});
create({ entityId: '<UUID>', name: '<String>', taskIdentifier: '<String>', thresholdValue: '<BigInt>', warningType: '<String>' });
```

### PlanCap

```typescript
// List all planCaps
const { data, isLoading } = usePlanCapsQuery({
  selection: { fields: { capName: true, capValue: true, id: true, planId: true } },
});

// Get one planCap
const { data: item } = usePlanCapQuery({
  id: '<UUID>',
  selection: { fields: { capName: true, capValue: true, id: true, planId: true } },
});

// Create a planCap
const { mutate: create } = useCreatePlanCapMutation({
  selection: { fields: { id: true } },
});
create({ capName: '<String>', capValue: '<BigInt>', planId: '<UUID>' });
```

### Plan

```typescript
// List all plans
const { data, isLoading } = usePlansQuery({
  selection: { fields: { description: true, id: true, isActive: true, name: true } },
});

// Get one plan
const { data: item } = usePlanQuery({
  id: '<UUID>',
  selection: { fields: { description: true, id: true, isActive: true, name: true } },
});

// Create a plan
const { mutate: create } = useCreatePlanMutation({
  selection: { fields: { id: true } },
});
create({ description: '<String>', isActive: '<Boolean>', name: '<String>' });
```

### PlanLimit

```typescript
// List all planLimits
const { data, isLoading } = usePlanLimitsQuery({
  selection: { fields: { id: true, limitName: true, maxValue: true, planId: true } },
});

// Get one planLimit
const { data: item } = usePlanLimitQuery({
  id: '<UUID>',
  selection: { fields: { id: true, limitName: true, maxValue: true, planId: true } },
});

// Create a planLimit
const { mutate: create } = useCreatePlanLimitMutation({
  selection: { fields: { id: true } },
});
create({ limitName: '<String>', maxValue: '<BigInt>', planId: '<UUID>' });
```

### PlanMeterLimit

```typescript
// List all planMeterLimits
const { data, isLoading } = usePlanMeterLimitsQuery({
  selection: { fields: { id: true, meterSlug: true, planId: true, planLimit: true } },
});

// Get one planMeterLimit
const { data: item } = usePlanMeterLimitQuery({
  id: '<UUID>',
  selection: { fields: { id: true, meterSlug: true, planId: true, planLimit: true } },
});

// Create a planMeterLimit
const { mutate: create } = useCreatePlanMeterLimitMutation({
  selection: { fields: { id: true } },
});
create({ meterSlug: '<String>', planId: '<UUID>', planLimit: '<BigInt>' });
```

### PlanPricing

```typescript
// List all planPricings
const { data, isLoading } = usePlanPricingsQuery({
  selection: { fields: { billingInterval: true, currency: true, discountPercent: true, id: true, isActive: true, planId: true, price: true, usageType: true } },
});

// Get one planPricing
const { data: item } = usePlanPricingQuery({
  id: '<UUID>',
  selection: { fields: { billingInterval: true, currency: true, discountPercent: true, id: true, isActive: true, planId: true, price: true, usageType: true } },
});

// Create a planPricing
const { mutate: create } = useCreatePlanPricingMutation({
  selection: { fields: { id: true } },
});
create({ billingInterval: '<String>', currency: '<String>', discountPercent: '<BigFloat>', isActive: '<Boolean>', planId: '<UUID>', price: '<BigInt>', usageType: '<String>' });
```

### PlanSubscription

```typescript
// List all planSubscriptions
const { data, isLoading } = usePlanSubscriptionsQuery({
  selection: { fields: { endsAt: true, entityId: true, entityType: true, id: true, isActive: true, organizationId: true, planId: true, startsAt: true } },
});

// Get one planSubscription
const { data: item } = usePlanSubscriptionQuery({
  id: '<UUID>',
  selection: { fields: { endsAt: true, entityId: true, entityType: true, id: true, isActive: true, organizationId: true, planId: true, startsAt: true } },
});

// Create a planSubscription
const { mutate: create } = useCreatePlanSubscriptionMutation({
  selection: { fields: { id: true } },
});
create({ endsAt: '<Datetime>', entityId: '<UUID>', entityType: '<String>', isActive: '<Boolean>', organizationId: '<UUID>', planId: '<UUID>', startsAt: '<Datetime>' });
```

### PlatformComputeUsageLog

```typescript
// List all platformComputeUsageLogs
const { data, isLoading } = usePlatformComputeUsageLogsQuery({
  selection: { fields: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } },
});

// Get one platformComputeUsageLog
const { data: item } = usePlatformComputeUsageLogQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, completedAt: true, databaseId: true, durationMs: true, entityId: true, entityType: true, error: true, id: true, invocationId: true, jobId: true, metadata: true, namespaceId: true, organizationId: true, principalId: true, status: true, taskIdentifier: true } },
});

// Create a platformComputeUsageLog
const { mutate: create } = useCreatePlatformComputeUsageLogMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', completedAt: '<Datetime>', databaseId: '<UUID>', durationMs: '<Int>', entityId: '<UUID>', entityType: '<String>', error: '<String>', invocationId: '<UUID>', jobId: '<BigInt>', metadata: '<JSON>', namespaceId: '<UUID>', organizationId: '<UUID>', principalId: '<UUID>', status: '<String>', taskIdentifier: '<String>' });
```

### PlatformComputeUsageSummary

```typescript
// List all platformComputeUsageSummaries
const { data, isLoading } = usePlatformComputeUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } },
});

// Get one platformComputeUsageSummary
const { data: item } = usePlatformComputeUsageSummaryQuery({
  id: '<UUID>',
  selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, failed: true, id: true, invocationCalls: true, maxDurationMs: true, minDurationMs: true, namespaceId: true, organizationId: true, successful: true, taskIdentifier: true, totalCalls: true, totalDurationMs: true, totalStorageBytes: true } },
});

// Create a platformComputeUsageSummary
const { mutate: create } = useCreatePlatformComputeUsageSummaryMutation({
  selection: { fields: { id: true } },
});
create({ databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', invocationCalls: '<BigInt>', maxDurationMs: '<Int>', minDurationMs: '<Int>', namespaceId: '<UUID>', organizationId: '<UUID>', successful: '<BigInt>', taskIdentifier: '<String>', totalCalls: '<BigInt>', totalDurationMs: '<BigInt>', totalStorageBytes: '<BigInt>' });
```

### PlatformDbQueryStatsUsageLog

```typescript
// List all platformDbQueryStatsUsageLogs
const { data, isLoading } = usePlatformDbQueryStatsUsageLogsQuery({
  selection: { fields: { capturedAt: true, databaseId: true, id: true, readTimeMs: true, writeTimeMs: true } },
});

// Get one platformDbQueryStatsUsageLog
const { data: item } = usePlatformDbQueryStatsUsageLogQuery({
  id: '<UUID>',
  selection: { fields: { capturedAt: true, databaseId: true, id: true, readTimeMs: true, writeTimeMs: true } },
});

// Create a platformDbQueryStatsUsageLog
const { mutate: create } = useCreatePlatformDbQueryStatsUsageLogMutation({
  selection: { fields: { id: true } },
});
create({ capturedAt: '<Datetime>', databaseId: '<UUID>', readTimeMs: '<BigFloat>', writeTimeMs: '<BigFloat>' });
```

### PlatformDbQueryStatsUsageSummary

```typescript
// List all platformDbQueryStatsUsageSummaries
const { data, isLoading } = usePlatformDbQueryStatsUsageSummariesQuery({
  selection: { fields: { avgReadTimeMs: true, avgWriteTimeMs: true, databaseId: true, date: true, id: true, maxReadTimeMs: true, maxWriteTimeMs: true, sampleCount: true } },
});

// Get one platformDbQueryStatsUsageSummary
const { data: item } = usePlatformDbQueryStatsUsageSummaryQuery({
  id: '<UUID>',
  selection: { fields: { avgReadTimeMs: true, avgWriteTimeMs: true, databaseId: true, date: true, id: true, maxReadTimeMs: true, maxWriteTimeMs: true, sampleCount: true } },
});

// Create a platformDbQueryStatsUsageSummary
const { mutate: create } = useCreatePlatformDbQueryStatsUsageSummaryMutation({
  selection: { fields: { id: true } },
});
create({ avgReadTimeMs: '<BigFloat>', avgWriteTimeMs: '<BigFloat>', databaseId: '<UUID>', date: '<Date>', maxReadTimeMs: '<BigFloat>', maxWriteTimeMs: '<BigFloat>', sampleCount: '<Int>' });
```

### PlatformDbTableStatsUsageLog

```typescript
// List all platformDbTableStatsUsageLogs
const { data, isLoading } = usePlatformDbTableStatsUsageLogsQuery({
  selection: { fields: { capturedAt: true, databaseId: true, id: true, schemaName: true, sizeBytes: true, tableName: true, totalDeletes: true, totalReads: true, totalUpdates: true, totalWrites: true } },
});

// Get one platformDbTableStatsUsageLog
const { data: item } = usePlatformDbTableStatsUsageLogQuery({
  id: '<UUID>',
  selection: { fields: { capturedAt: true, databaseId: true, id: true, schemaName: true, sizeBytes: true, tableName: true, totalDeletes: true, totalReads: true, totalUpdates: true, totalWrites: true } },
});

// Create a platformDbTableStatsUsageLog
const { mutate: create } = useCreatePlatformDbTableStatsUsageLogMutation({
  selection: { fields: { id: true } },
});
create({ capturedAt: '<Datetime>', databaseId: '<UUID>', schemaName: '<String>', sizeBytes: '<BigInt>', tableName: '<String>', totalDeletes: '<BigInt>', totalReads: '<BigInt>', totalUpdates: '<BigInt>', totalWrites: '<BigInt>' });
```

### PlatformDbTableStatsUsageSummary

```typescript
// List all platformDbTableStatsUsageSummaries
const { data, isLoading } = usePlatformDbTableStatsUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, id: true, maxReads: true, maxSizeBytes: true, maxWrites: true, sampleCount: true, schemaName: true, tableName: true } },
});

// Get one platformDbTableStatsUsageSummary
const { data: item } = usePlatformDbTableStatsUsageSummaryQuery({
  id: '<UUID>',
  selection: { fields: { databaseId: true, date: true, id: true, maxReads: true, maxSizeBytes: true, maxWrites: true, sampleCount: true, schemaName: true, tableName: true } },
});

// Create a platformDbTableStatsUsageSummary
const { mutate: create } = useCreatePlatformDbTableStatsUsageSummaryMutation({
  selection: { fields: { id: true } },
});
create({ databaseId: '<UUID>', date: '<Date>', maxReads: '<BigInt>', maxSizeBytes: '<BigInt>', maxWrites: '<BigInt>', sampleCount: '<Int>', schemaName: '<String>', tableName: '<String>' });
```

### PlatformInferencePrice

```typescript
// List all platformInferencePrices
const { data, isLoading } = usePlatformInferencePricesQuery({
  selection: { fields: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } },
});

// Get one platformInferencePrice
const { data: item } = usePlatformInferencePriceQuery({
  id: '<UUID>',
  selection: { fields: { cacheReadPerMillion: true, cacheWritePerMillion: true, createdAt: true, currency: true, effectiveFrom: true, effectiveTo: true, id: true, inputPerMillion: true, metadata: true, model: true, outputPerMillion: true, provider: true, updatedAt: true } },
});

// Create a platformInferencePrice
const { mutate: create } = useCreatePlatformInferencePriceMutation({
  selection: { fields: { id: true } },
});
create({ cacheReadPerMillion: '<BigFloat>', cacheWritePerMillion: '<BigFloat>', currency: '<String>', effectiveFrom: '<Datetime>', effectiveTo: '<Datetime>', inputPerMillion: '<BigFloat>', metadata: '<JSON>', model: '<String>', outputPerMillion: '<BigFloat>', provider: '<String>' });
```

### PlatformInferenceUsageLog

```typescript
// List all platformInferenceUsageLogs
const { data, isLoading } = usePlatformInferenceUsageLogsQuery({
  selection: { fields: { actorId: true, attempt: true, cacheReadTokens: true, cacheWriteTokens: true, chunksRetrieved: true, cost: true, createdAt: true, databaseId: true, embeddingLatencyMs: true, embeddingModel: true, entityId: true, entityType: true, errorType: true, id: true, inputTokens: true, invocationId: true, jobId: true, latencyMs: true, metadata: true, model: true, operation: true, organizationId: true, outputTokens: true, priceId: true, principalId: true, provider: true, ragEnabled: true, rawUsage: true, requestId: true, runId: true, service: true, status: true, totalTokens: true } },
});

// Get one platformInferenceUsageLog
const { data: item } = usePlatformInferenceUsageLogQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, attempt: true, cacheReadTokens: true, cacheWriteTokens: true, chunksRetrieved: true, cost: true, createdAt: true, databaseId: true, embeddingLatencyMs: true, embeddingModel: true, entityId: true, entityType: true, errorType: true, id: true, inputTokens: true, invocationId: true, jobId: true, latencyMs: true, metadata: true, model: true, operation: true, organizationId: true, outputTokens: true, priceId: true, principalId: true, provider: true, ragEnabled: true, rawUsage: true, requestId: true, runId: true, service: true, status: true, totalTokens: true } },
});

// Create a platformInferenceUsageLog
const { mutate: create } = useCreatePlatformInferenceUsageLogMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', attempt: '<Int>', cacheReadTokens: '<BigInt>', cacheWriteTokens: '<BigInt>', chunksRetrieved: '<Int>', cost: '<BigFloat>', databaseId: '<UUID>', embeddingLatencyMs: '<Int>', embeddingModel: '<String>', entityId: '<UUID>', entityType: '<String>', errorType: '<String>', inputTokens: '<BigInt>', invocationId: '<UUID>', jobId: '<BigInt>', latencyMs: '<Int>', metadata: '<JSON>', model: '<String>', operation: '<String>', organizationId: '<UUID>', outputTokens: '<BigInt>', priceId: '<UUID>', principalId: '<UUID>', provider: '<String>', ragEnabled: '<Boolean>', rawUsage: '<JSON>', requestId: '<UUID>', runId: '<UUID>', service: '<String>', status: '<String>', totalTokens: '<BigInt>' });
```

### PlatformInferenceUsageSummary

```typescript
// List all platformInferenceUsageSummaries
const { data, isLoading } = usePlatformInferenceUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } },
});

// Get one platformInferenceUsageSummary
const { data: item } = usePlatformInferenceUsageSummaryQuery({
  id: '<UUID>',
  selection: { fields: { databaseId: true, date: true, entityId: true, entityType: true, id: true, model: true, operation: true, organizationId: true, requestCount: true, service: true, totalLatencyMs: true, totalTokens: true } },
});

// Create a platformInferenceUsageSummary
const { mutate: create } = useCreatePlatformInferenceUsageSummaryMutation({
  selection: { fields: { id: true } },
});
create({ databaseId: '<UUID>', date: '<Date>', entityId: '<UUID>', entityType: '<String>', model: '<String>', operation: '<String>', organizationId: '<UUID>', requestCount: '<BigInt>', service: '<String>', totalLatencyMs: '<BigInt>', totalTokens: '<BigInt>' });
```

### PlatformRefusalLog

```typescript
// List all platformRefusalLogs
const { data, isLoading } = usePlatformRefusalLogsQuery({
  selection: { fields: { count: true, databaseId: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, minuteBucket: true, reason: true, routeKey: true, sourceBucket: true } },
});

// Get one platformRefusalLog
const { data: item } = usePlatformRefusalLogQuery({
  id: '<UUID>',
  selection: { fields: { count: true, databaseId: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, minuteBucket: true, reason: true, routeKey: true, sourceBucket: true } },
});

// Create a platformRefusalLog
const { mutate: create } = useCreatePlatformRefusalLogMutation({
  selection: { fields: { id: true } },
});
create({ count: '<BigInt>', databaseId: '<UUID>', firstSeenAt: '<Datetime>', lane: '<String>', lastSeenAt: '<Datetime>', minuteBucket: '<Datetime>', reason: '<String>', routeKey: '<String>', sourceBucket: '<String>' });
```

### PlatformRefusalUsageSummary

```typescript
// List all platformRefusalUsageSummaries
const { data, isLoading } = usePlatformRefusalUsageSummariesQuery({
  selection: { fields: { count: true, databaseId: true, date: true, distinctSources: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, reason: true, routeKey: true, updatedAt: true } },
});

// Get one platformRefusalUsageSummary
const { data: item } = usePlatformRefusalUsageSummaryQuery({
  id: '<UUID>',
  selection: { fields: { count: true, databaseId: true, date: true, distinctSources: true, firstSeenAt: true, id: true, lane: true, lastSeenAt: true, reason: true, routeKey: true, updatedAt: true } },
});

// Create a platformRefusalUsageSummary
const { mutate: create } = useCreatePlatformRefusalUsageSummaryMutation({
  selection: { fields: { id: true } },
});
create({ count: '<BigInt>', databaseId: '<UUID>', date: '<Date>', distinctSources: '<Int>', firstSeenAt: '<Datetime>', lane: '<String>', lastSeenAt: '<Datetime>', reason: '<String>', routeKey: '<String>' });
```

### PlatformStorageUsageLog

```typescript
// List all platformStorageUsageLogs
const { data, isLoading } = usePlatformStorageUsageLogsQuery({
  selection: { fields: { actorId: true, bucketKey: true, contentType: true, databaseId: true, deltaBytes: true, entityId: true, entityType: true, fileCount: true, fileSizeBytes: true, id: true, metadata: true, operation: true, organizationId: true, principalId: true, snapshotAt: true, totalBytes: true } },
});

// Get one platformStorageUsageLog
const { data: item } = usePlatformStorageUsageLogQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, bucketKey: true, contentType: true, databaseId: true, deltaBytes: true, entityId: true, entityType: true, fileCount: true, fileSizeBytes: true, id: true, metadata: true, operation: true, organizationId: true, principalId: true, snapshotAt: true, totalBytes: true } },
});

// Create a platformStorageUsageLog
const { mutate: create } = useCreatePlatformStorageUsageLogMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', bucketKey: '<String>', contentType: '<String>', databaseId: '<UUID>', deltaBytes: '<BigInt>', entityId: '<UUID>', entityType: '<String>', fileCount: '<Int>', fileSizeBytes: '<BigInt>', metadata: '<JSON>', operation: '<String>', organizationId: '<UUID>', principalId: '<UUID>', snapshotAt: '<Datetime>', totalBytes: '<BigInt>' });
```

### PlatformStorageUsageSummary

```typescript
// List all platformStorageUsageSummaries
const { data, isLoading } = usePlatformStorageUsageSummariesQuery({
  selection: { fields: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } },
});

// Get one platformStorageUsageSummary
const { data: item } = usePlatformStorageUsageSummaryQuery({
  id: '<UUID>',
  selection: { fields: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } },
});

// Create a platformStorageUsageSummary
const { mutate: create } = useCreatePlatformStorageUsageSummaryMutation({
  selection: { fields: { id: true } },
});
create({ bucketKey: '<String>', bytesDownloaded: '<BigInt>', bytesUploaded: '<BigInt>', databaseId: '<UUID>', date: '<Date>', deletes: '<BigInt>', downloads: '<BigInt>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>', peakBytes: '<BigInt>', peakFileCount: '<Int>', uploads: '<BigInt>' });
```

### PlatformTransferUsageLog

```typescript
// List all platformTransferUsageLogs
const { data, isLoading } = usePlatformTransferUsageLogsQuery({
  selection: { fields: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } },
});

// Get one platformTransferUsageLog
const { data: item } = usePlatformTransferUsageLogQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } },
});

// Create a platformTransferUsageLog
const { mutate: create } = useCreatePlatformTransferUsageLogMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', bytesTransferred: '<BigInt>', databaseId: '<UUID>', direction: '<String>', endpoint: '<String>', entityId: '<UUID>', entityType: '<String>', latencyMs: '<Int>', metadata: '<JSON>', method: '<String>', organizationId: '<UUID>', principalId: '<UUID>', statusCode: '<Int>', transferType: '<String>' });
```

### PlatformTransferUsageSummary

```typescript
// List all platformTransferUsageSummaries
const { data, isLoading } = usePlatformTransferUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } },
});

// Get one platformTransferUsageSummary
const { data: item } = usePlatformTransferUsageSummaryQuery({
  id: '<UUID>',
  selection: { fields: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } },
});

// Create a platformTransferUsageSummary
const { mutate: create } = useCreatePlatformTransferUsageSummaryMutation({
  selection: { fields: { id: true } },
});
create({ databaseId: '<UUID>', date: '<Date>', direction: '<String>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', maxLatencyMs: '<Int>', minLatencyMs: '<Int>', organizationId: '<UUID>', successful: '<BigInt>', totalBytes: '<BigInt>', totalLatencyMs: '<BigInt>', totalRequests: '<BigInt>', transferType: '<String>' });
```

### StorageUsageLog

```typescript
// List all storageUsageLogs
const { data, isLoading } = useStorageUsageLogsQuery({
  selection: { fields: { actorId: true, bucketKey: true, contentType: true, databaseId: true, deltaBytes: true, entityId: true, entityType: true, fileCount: true, fileSizeBytes: true, id: true, metadata: true, operation: true, organizationId: true, principalId: true, snapshotAt: true, totalBytes: true } },
});

// Get one storageUsageLog
const { data: item } = useStorageUsageLogQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, bucketKey: true, contentType: true, databaseId: true, deltaBytes: true, entityId: true, entityType: true, fileCount: true, fileSizeBytes: true, id: true, metadata: true, operation: true, organizationId: true, principalId: true, snapshotAt: true, totalBytes: true } },
});

// Create a storageUsageLog
const { mutate: create } = useCreateStorageUsageLogMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', bucketKey: '<String>', contentType: '<String>', databaseId: '<UUID>', deltaBytes: '<BigInt>', entityId: '<UUID>', entityType: '<String>', fileCount: '<Int>', fileSizeBytes: '<BigInt>', metadata: '<JSON>', operation: '<String>', organizationId: '<UUID>', principalId: '<UUID>', snapshotAt: '<Datetime>', totalBytes: '<BigInt>' });
```

### StorageUsageSummary

```typescript
// List all storageUsageSummaries
const { data, isLoading } = useStorageUsageSummariesQuery({
  selection: { fields: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } },
});

// Get one storageUsageSummary
const { data: item } = useStorageUsageSummaryQuery({
  id: '<UUID>',
  selection: { fields: { bucketKey: true, bytesDownloaded: true, bytesUploaded: true, databaseId: true, date: true, deletes: true, downloads: true, entityId: true, entityType: true, id: true, organizationId: true, peakBytes: true, peakFileCount: true, uploads: true } },
});

// Create a storageUsageSummary
const { mutate: create } = useCreateStorageUsageSummaryMutation({
  selection: { fields: { id: true } },
});
create({ bucketKey: '<String>', bytesDownloaded: '<BigInt>', bytesUploaded: '<BigInt>', databaseId: '<UUID>', date: '<Date>', deletes: '<BigInt>', downloads: '<BigInt>', entityId: '<UUID>', entityType: '<String>', organizationId: '<UUID>', peakBytes: '<BigInt>', peakFileCount: '<Int>', uploads: '<BigInt>' });
```

### TransferUsageLog

```typescript
// List all transferUsageLogs
const { data, isLoading } = useTransferUsageLogsQuery({
  selection: { fields: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } },
});

// Get one transferUsageLog
const { data: item } = useTransferUsageLogQuery({
  id: '<UUID>',
  selection: { fields: { actorId: true, bytesTransferred: true, createdAt: true, databaseId: true, direction: true, endpoint: true, entityId: true, entityType: true, id: true, latencyMs: true, metadata: true, method: true, organizationId: true, principalId: true, statusCode: true, transferType: true } },
});

// Create a transferUsageLog
const { mutate: create } = useCreateTransferUsageLogMutation({
  selection: { fields: { id: true } },
});
create({ actorId: '<UUID>', bytesTransferred: '<BigInt>', databaseId: '<UUID>', direction: '<String>', endpoint: '<String>', entityId: '<UUID>', entityType: '<String>', latencyMs: '<Int>', metadata: '<JSON>', method: '<String>', organizationId: '<UUID>', principalId: '<UUID>', statusCode: '<Int>', transferType: '<String>' });
```

### TransferUsageSummary

```typescript
// List all transferUsageSummaries
const { data, isLoading } = useTransferUsageSummariesQuery({
  selection: { fields: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } },
});

// Get one transferUsageSummary
const { data: item } = useTransferUsageSummaryQuery({
  id: '<UUID>',
  selection: { fields: { databaseId: true, date: true, direction: true, entityId: true, entityType: true, failed: true, id: true, maxLatencyMs: true, minLatencyMs: true, organizationId: true, successful: true, totalBytes: true, totalLatencyMs: true, totalRequests: true, transferType: true } },
});

// Create a transferUsageSummary
const { mutate: create } = useCreateTransferUsageSummaryMutation({
  selection: { fields: { id: true } },
});
create({ databaseId: '<UUID>', date: '<Date>', direction: '<String>', entityId: '<UUID>', entityType: '<String>', failed: '<BigInt>', maxLatencyMs: '<Int>', minLatencyMs: '<Int>', organizationId: '<UUID>', successful: '<BigInt>', totalBytes: '<BigInt>', totalLatencyMs: '<BigInt>', totalRequests: '<BigInt>', transferType: '<String>' });
```

## Custom Operation Hooks

### `useBillingAccountStatusQuery`

billingAccountStatus

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `entityId` | UUID |

### `useBillingUsageSyncStatusQuery`

billingUsageSyncStatus

- **Type:** query
- **Arguments:** none

### `useCaptureAppLimitDefaultsQuery`

captureAppLimitDefaults

- **Type:** query
- **Arguments:** none

### `useCaptureOrgLimitDefaultsQuery`

captureOrgLimitDefaults

- **Type:** query
- **Arguments:** none

### `useEmbedTextQuery`

Convert text to a vector embedding using the configured embedding provider.
Useful for client-side vector operations when you need the raw vector.

- **Type:** query
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `text` | String (required) |

### `useRagQueryQuery`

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

### `useGrantBillingCreditsMutation`

grantBillingCredits

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | GrantBillingCreditsInput (required) |

### `useProvisionBucketMutation`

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

### `useSeedAppLimitCapsDefaultsMutation`

seedAppLimitCapsDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SeedAppLimitCapsDefaultsInput (required) |

### `useSeedAppLimitDefaultsMutation`

seedAppLimitDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SeedAppLimitDefaultsInput (required) |

### `useSeedMeterDefaultsMutation`

seedMeterDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SeedMeterDefaultsInput (required) |

### `useSeedOrgLimitCapsDefaultsMutation`

seedOrgLimitCapsDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SeedOrgLimitCapsDefaultsInput (required) |

### `useSeedOrgLimitDefaultsMutation`

seedOrgLimitDefaults

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SeedOrgLimitDefaultsInput (required) |

### `useSeedPlanMutation`

seedPlan

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SeedPlanInput (required) |

### `useSetBillingOverflowMutation`

setBillingOverflow

- **Type:** mutation
- **Arguments:**

  | Argument | Type |
  |----------|------|
  | `input` | SetBillingOverflowInput (required) |

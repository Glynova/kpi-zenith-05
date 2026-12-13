import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CreditCard } from "lucide-react";

import {
  AdminDateRangeBar,
  AdminPaidPaymentsList,
  AdminPromoSummaryBadge,
  AdminRevenueSummaryGrid,
} from "@/components/admin/admin-revenue-panel";
import { PortalErrorState, PortalGuidanceCard } from "@/components/portal-states";
import {
  BackHeader,
  GroupCard,
  IconTile,
  PageStage,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import {
  formatAdminExactMoney,
  getDefaultAdminDateSelection,
  resolveAdminDateBounds,
  type AdminDatePreset,
  type AdminDateRangeInput,
  type AdminPaidPaymentRow,
  type AdminRevenueSummary,
  type AdminSubscriptionRow,
} from "@/lib/admin-revenue";
import { formatMoney, formatPHP, formatUSD } from "@/lib/billing";
import { adminSubscriptions } from "@/lib/platform-admin.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/subscriptions")({
  component: AdminSubscriptionsPage,
});

function AdminSubscriptionsPage() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<"paid" | "trialing" | "past_due" | "all">("paid");
  const [search, setSearch] = useState("");
  const [dateRange, setDateRange] = useState<AdminDateRangeInput>(() =>
    getDefaultAdminDateSelection(),
  );

  const query = useQuery({
    queryKey: ["admin", "subscriptions", dateRange],
    queryFn: () => adminSubscriptions({ data: dateRange }),
    placeholderData: keepPreviousData,
  });

  const subs = useMemo(
    () => (query.data?.subscriptions ?? []) as AdminSubscriptionRow[],
    [query.data?.subscriptions],
  );
  const paidPayments = useMemo(
    () => (query.data?.paidPayments ?? []) as AdminPaidPaymentRow[],
    [query.data?.paidPayments],
  );

  const paidSubscribersCount = useMemo(
    () => subs.filter((s) => s.is_paid_subscriber).length,
    [subs],
  );
  const trialCount = useMemo(
    () => subs.filter((s) => s.business_lifecycle === "active" && s.status === "trialing").length,
    [subs],
  );
  const pastDueCount = useMemo(
    () =>
      subs.filter(
        (s) =>
          s.business_lifecycle === "active" && (s.status === "past_due" || s.status === "unpaid"),
      ).length,
    [subs],
  );

  const q = search.trim().toLowerCase();

  const filteredPayments = useMemo(() => {
    if (!q) return paidPayments;
    return paidPayments.filter(
      (p) =>
        p.businessName.toLowerCase().includes(q) ||
        (p.ownerName ?? "").toLowerCase().includes(q) ||
        (p.ownerEmail ?? "").toLowerCase().includes(q) ||
        p.planName.toLowerCase().includes(q) ||
        p.gateway.toLowerCase().includes(q) ||
        (p.promoCode ?? "").toLowerCase().includes(q) ||
        (p.reference ?? "").toLowerCase().includes(q),
    );
  }, [paidPayments, q]);

  const filteredSubs = useMemo(() => {
    return subs.filter((s) => {
      if (filter === "paid" && !s.is_paid_subscriber) return false;
      if (
        filter === "trialing" &&
        !(s.business_lifecycle === "active" && s.status === "trialing")
      ) {
        return false;
      }
      if (
        filter === "past_due" &&
        !(s.business_lifecycle === "active" && (s.status === "past_due" || s.status === "unpaid"))
      ) {
        return false;
      }
      if (!q) return true;
      return (
        s.business_name.toLowerCase().includes(q) ||
        (s.owner_name ?? "").toLowerCase().includes(q) ||
        (s.owner_email ?? "").toLowerCase().includes(q) ||
        s.plan_name.toLowerCase().includes(q) ||
        (s.last_promo_code ?? "").toLowerCase().includes(q)
      );
    });
  }, [subs, filter, q]);

  if (query.isLoading && !query.data) {
    return (
      <PageStage size="wide">
        <BackHeader title="Plans & subscriptions" backTo="/admin" />
        <ShopLoadingState label="Loading subscriptions and revenue..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="wide">
        <BackHeader title="Plans & subscriptions" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  const fallbackBounds = resolveAdminDateBounds(dateRange);
  const revenueSummary: AdminRevenueSummary = query.data?.revenueSummary ?? {
    preset: fallbackBounds.preset,
    startDate: fallbackBounds.startDate,
    endDate: fallbackBounds.endDate,
    label: fallbackBounds.label,
    fxRate: 58.25,
    usdTotal: 0,
    phpTotal: 0,
    combinedPhpEquivalent: 0,
    paidPaymentsCount: 0,
    payingShopsCount: 0,
    promoRedemptionCount: 0,
    totalDiscountUsd: 0,
    totalDiscountPhp: 0,
  };

  function handleExpandRange(preset: Exclude<AdminDatePreset, "custom">) {
    const bounds = resolveAdminDateBounds({ preset });
    setDateRange({ preset, startDate: bounds.startDate, endDate: bounds.endDate });
  }

  return (
    <PageStage size="wide">
      <BackHeader
        title="Plans & subscriptions"
        subtitle={`${paidSubscribersCount} verified paid subscriber${paidSubscribersCount === 1 ? "" : "s"} · ${trialCount} trialing · ${pastDueCount} past due`}
        backTo="/admin"
      />

      <section className="space-y-3" aria-label="Date range revenue filter">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-base font-extrabold text-foreground">
              Revenue & paid collections
            </h2>
            {query.isFetching && (
              <span className="text-xs text-muted-foreground">Refreshing...</span>
            )}
          </div>
          <div className="sm:w-72">
            <SearchField
              value={search}
              onChange={setSearch}
              placeholder="Search shop, owner, or promo code"
            />
          </div>
        </div>

        <AdminDateRangeBar value={dateRange} onChange={setDateRange} />

        <AdminRevenueSummaryGrid
          summary={revenueSummary}
          paidSubscribersCount={paidSubscribersCount}
        />
      </section>

      <section className="space-y-2.5" aria-label="Completed payments in selected date range">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold text-foreground">
            Completed live payments · {revenueSummary.label}
          </h3>
          <span className="text-xs text-muted-foreground tabular-nums">
            {filteredPayments.length} transaction{filteredPayments.length === 1 ? "" : "s"}
          </span>
        </div>

        <AdminPaidPaymentsList
          payments={filteredPayments}
          rangeLabel={revenueSummary.label}
          allTimePaidCount={query.data?.allTimePaidPaymentsCount ?? 0}
          onExpandRange={handleExpandRange}
        />
      </section>

      <section className="space-y-3" aria-label="Subscribed shops list">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-sm font-bold text-foreground">
              Active shops by subscription status
            </h3>
            <span className="block text-xs text-muted-foreground">
              Active shops with verified live payments
            </span>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 self-start rounded-lg bg-muted p-1">
            {(
              [
                { id: "paid", label: `Paid ${paidSubscribersCount}` },
                { id: "trialing", label: `Trialing ${trialCount}` },
                { id: "past_due", label: `Past due ${pastDueCount}` },
                { id: "all", label: `All ${subs.length}` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={cn(
                  "h-8 cursor-pointer whitespace-nowrap rounded-md px-3 text-xs font-semibold tabular-nums transition-colors",
                  filter === tab.id
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredSubs.length === 0 ? (
          <PortalGuidanceCard
            icon={CreditCard}
            title={
              subs.length === 0
                ? "No subscriptions yet"
                : filter === "paid"
                  ? "No active paid subscribers match"
                  : `No ${filter.replace("_", " ")} plans`
            }
            description={
              subs.length === 0
                ? "Active plans, trials, and verified payments appear here as shops subscribe."
                : filter === "paid"
                  ? "Only active shops with at least one completed live PayPal or QR Ph payment appear under Paid. Switch tabs to inspect trials."
                  : "Try switching to another status tab or clearing your search."
            }
            actionLabel={
              search
                ? "Clear search"
                : filter !== "all"
                  ? "Show all statuses"
                  : "View registered shops"
            }
            onAction={() => {
              if (search) setSearch("");
              else if (filter !== "all") setFilter("all");
              else navigate({ to: "/admin/businesses" });
            }}
          />
        ) : (
          <GroupCard>
            <div className="divide-y divide-border/70">
              {filteredSubs.map((s) => {
                const isDeactivated = s.business_lifecycle === "deactivated";
                const tone = isDeactivated
                  ? ("slate" as const)
                  : s.is_paid_subscriber
                    ? ("green" as const)
                    : s.status === "trialing"
                      ? ("amber" as const)
                      : s.status === "past_due" || s.status === "unpaid"
                        ? ("red" as const)
                        : ("slate" as const);
                const statusLabel = isDeactivated
                  ? "Deactivated"
                  : s.is_paid_subscriber
                    ? "Paid"
                    : s.status === "active"
                      ? "Active (unpaid)"
                      : s.status.replace("_", " ");
                const dateStr = s.current_period_end || s.trial_ends_at;
                const dateLabel = dateStr
                  ? `Ends ${new Date(dateStr).toLocaleDateString("en-PH", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}`
                  : null;
                const lastPaidDate = s.last_payment_at
                  ? new Date(s.last_payment_at).toLocaleDateString("en-PH", {
                      month: "short",
                      day: "numeric",
                    })
                  : null;
                const lifetimeParts: string[] = [];
                if (s.lifetime_usd_paid > 0) {
                  lifetimeParts.push(formatUSD(s.lifetime_usd_paid, { decimals: true }));
                }
                if (s.lifetime_php_paid > 0) {
                  lifetimeParts.push(formatPHP(s.lifetime_php_paid));
                }

                return (
                  <div
                    key={s.id}
                    className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <IconTile tone={tone}>
                        <CreditCard className="size-5" />
                      </IconTile>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="truncate text-sm font-bold text-foreground">
                            {s.business_name}
                          </span>
                          {s.owner_email && (
                            <span className="truncate text-xs text-muted-foreground">
                              · {s.owner_email}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                          <span>{s.plan_name}</span>
                          {s.plan_price > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                List {formatMoney(s.plan_price, s.plan_currency ?? "USD")}
                              </span>
                            </>
                          )}
                          {dateLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{dateLabel}</span>
                            </>
                          )}
                          {s.payment_count > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {s.payment_count} payment{s.payment_count === 1 ? "" : "s"}
                                {lifetimeParts.length > 0 ? ` (${lifetimeParts.join(" + ")})` : ""}
                              </span>
                            </>
                          )}
                        </div>

                        {s.last_paid_amount != null && s.last_paid_currency && (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5">
                            <span className="text-xs text-muted-foreground tabular-nums">
                              Last paid{" "}
                              <strong className="font-semibold text-foreground">
                                {formatAdminExactMoney(s.last_paid_amount, s.last_paid_currency)}
                              </strong>
                              {s.last_gateway ? ` via ${s.last_gateway}` : ""}
                              {lastPaidDate ? ` on ${lastPaidDate}` : ""}
                            </span>
                            {s.last_promo_code && (
                              <AdminPromoSummaryBadge
                                code={s.last_promo_code}
                                ruleLabel={s.last_promo_rule_label}
                                discountAmount={s.last_promo_discount_amount}
                                originalAmount={s.last_original_amount}
                                exactPaidAmount={s.last_paid_amount}
                                currency={s.last_paid_currency}
                              />
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-2 sm:flex-col sm:items-end">
                      <StatusPill tone={tone}>{statusLabel}</StatusPill>
                    </div>
                  </div>
                );
              })}
            </div>
          </GroupCard>
        )}
      </section>
    </PageStage>
  );
}

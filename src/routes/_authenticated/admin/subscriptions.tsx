import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CreditCard, Eye, Receipt, X } from "lucide-react";
import { toast } from "sonner";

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
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  computeManualPaymentCounts,
  listPreviewManualPayments,
  reviewPreviewManualPayment,
  type ManualPaymentRequestRecord,
} from "@/lib/manual-payments";
import { adminReviewManualPayment, adminSubscriptions } from "@/lib/platform-admin.functions";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useAdminSession } from "@/lib/use-admin-session";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/subscriptions")({
  component: AdminSubscriptionsPage,
});

function formatManualTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function AdminSubscriptionsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const configured = hasConfiguredSupabaseEnv();
  const { capabilities } = useAdminSession();
  const canOperate = capabilities.canOperate;

  const [filter, setFilter] = useState<"paid" | "trialing" | "past_due" | "all">("paid");
  const [manualFilter, setManualFilter] = useState<"pending" | "approved" | "rejected" | "all">(
    "pending",
  );
  const [search, setSearch] = useState("");
  const [dateRange, setDateRange] = useState<AdminDateRangeInput>(() =>
    getDefaultAdminDateSelection(),
  );
  const [receiptPreviewItem, setReceiptPreviewItem] = useState<ManualPaymentRequestRecord | null>(
    null,
  );
  const [rejectingItem, setRejectingItem] = useState<ManualPaymentRequestRecord | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["admin", "subscriptions", dateRange],
    queryFn: async () => {
      if (!configured) {
        const bounds = resolveAdminDateBounds(dateRange);
        const items = listPreviewManualPayments();
        return {
          subscriptions: [] as AdminSubscriptionRow[],
          plans: [],
          revenueSummary: {
            preset: bounds.preset,
            startDate: bounds.startDate,
            endDate: bounds.endDate,
            label: bounds.label,
            fxRate: 58.25,
            usdTotal: 0,
            phpTotal: 0,
            combinedPhpEquivalent: 0,
            paidPaymentsCount: 0,
            payingShopsCount: 0,
            promoRedemptionCount: 0,
            totalDiscountUsd: 0,
            totalDiscountPhp: 0,
          } satisfies AdminRevenueSummary,
          paidPayments: [] as AdminPaidPaymentRow[],
          allTimePaidPaymentsCount: 0,
          manualPayments: {
            items,
            counts: computeManualPaymentCounts(items),
          },
        };
      }
      return adminSubscriptions({ data: dateRange });
    },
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
  const manualItems = useMemo(
    () => (query.data?.manualPayments?.items ?? []) as ManualPaymentRequestRecord[],
    [query.data?.manualPayments?.items],
  );
  const manualCounts = useMemo(
    () => query.data?.manualPayments?.counts ?? computeManualPaymentCounts(manualItems),
    [query.data?.manualPayments?.counts, manualItems],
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

  const filteredManualItems = useMemo(() => {
    return manualItems.filter((item) => {
      if (manualFilter !== "all" && item.status !== manualFilter) return false;
      if (!q) return true;
      return (
        item.businessName.toLowerCase().includes(q) ||
        (item.submitterName ?? "").toLowerCase().includes(q) ||
        (item.submitterEmail ?? "").toLowerCase().includes(q) ||
        item.referenceNumber.toLowerCase().includes(q)
      );
    });
  }, [manualItems, manualFilter, q]);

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

  async function invalidateBillingAdminQueries() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "subscriptions"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "overview"] }),
      queryClient.invalidateQueries({ queryKey: ["manual-gcash-status"] }),
      queryClient.invalidateQueries({ queryKey: ["subscription"] }),
      queryClient.invalidateQueries({ queryKey: ["billing-history"] }),
    ]);
  }

  async function handleApproveManual(item: ManualPaymentRequestRecord) {
    if (!canOperate || busyId) return;
    setBusyId(item.id);
    try {
      if (!configured) {
        reviewPreviewManualPayment({
          requestId: item.id,
          decision: "approved",
        });
      } else {
        await adminReviewManualPayment({
          data: {
            requestId: item.id,
            decision: "approved",
          },
        });
      }
      await invalidateBillingAdminQueries();
      if (receiptPreviewItem?.id === item.id) {
        setReceiptPreviewItem(null);
      }
      toast.success(
        `${item.businessName} activated for 1 Year Full All-Access (₱1,000.00 Early Adopter Promo).`,
      );
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not approve manual GCash payment."));
    } finally {
      setBusyId(null);
    }
  }

  function openRejectDialog(item: ManualPaymentRequestRecord) {
    setRejectingItem(item);
    setRejectionReason("");
  }

  async function handleRejectSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectingItem || !canOperate || busyId) return;
    const cleanReason = rejectionReason.trim();
    if (cleanReason.length < 3) {
      toast.error("Enter a brief rejection reason for the shop owner.");
      return;
    }

    setBusyId(rejectingItem.id);
    try {
      if (!configured) {
        reviewPreviewManualPayment({
          requestId: rejectingItem.id,
          decision: "rejected",
          rejectionReason: cleanReason,
        });
      } else {
        await adminReviewManualPayment({
          data: {
            requestId: rejectingItem.id,
            decision: "rejected",
            rejectionReason: cleanReason,
          },
        });
      }
      await invalidateBillingAdminQueries();
      if (receiptPreviewItem?.id === rejectingItem.id) {
        setReceiptPreviewItem(null);
      }
      setRejectingItem(null);
      setRejectionReason("");
      toast.success("Manual GCash payment marked as rejected.");
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not reject manual GCash payment."));
    } finally {
      setBusyId(null);
    }
  }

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
              placeholder="Search shop, owner, promo, or GCash ref"
            />
          </div>
        </div>

        <AdminDateRangeBar value={dateRange} onChange={setDateRange} />

        <AdminRevenueSummaryGrid
          summary={revenueSummary}
          paidSubscribersCount={paidSubscribersCount}
        />
      </section>

      <section className="space-y-3" aria-label="Manual GCash payment verification queue">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-sm font-bold text-foreground">
              Manual GCash payments · PH Early Adopter
            </h3>
            {manualCounts.pending > 0 && (
              <StatusPill tone="amber">{manualCounts.pending} pending review</StatusPill>
            )}
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 self-start rounded-lg bg-muted p-1">
            {(
              [
                { id: "pending", label: `Pending ${manualCounts.pending}` },
                { id: "approved", label: `Approved ${manualCounts.approved}` },
                { id: "rejected", label: `Rejected ${manualCounts.rejected}` },
                { id: "all", label: `All ${manualCounts.total}` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setManualFilter(tab.id)}
                className={cn(
                  "h-8 cursor-pointer whitespace-nowrap rounded-md px-3 text-xs font-semibold tabular-nums transition-colors",
                  manualFilter === tab.id
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredManualItems.length === 0 ? (
          <PortalGuidanceCard
            icon={Receipt}
            title={
              search
                ? "No manual GCash payments match your search"
                : manualFilter === "pending"
                  ? "No pending manual GCash payments"
                  : manualFilter === "all"
                    ? "No manual GCash submissions yet"
                    : `No ${manualFilter} manual GCash payments`
            }
            actionLabel={
              search
                ? "Clear search"
                : manualFilter !== "all" && manualCounts.total > 0
                  ? "Show all submissions"
                  : undefined
            }
            onAction={
              search
                ? () => setSearch("")
                : manualFilter !== "all" && manualCounts.total > 0
                  ? () => setManualFilter("all")
                  : undefined
            }
          />
        ) : (
          <GroupCard>
            <div className="divide-y divide-border/70">
              {filteredManualItems.map((item) => {
                const isBusy = busyId === item.id;
                const statusTone =
                  item.status === "approved"
                    ? ("green" as const)
                    : item.status === "rejected"
                      ? ("red" as const)
                      : ("amber" as const);
                const statusLabel =
                  item.status === "approved"
                    ? "Approved"
                    : item.status === "rejected"
                      ? "Rejected"
                      : "Pending review";

                return (
                  <div
                    key={item.id}
                    className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <button
                        type="button"
                        onClick={() => setReceiptPreviewItem(item)}
                        aria-label={`View receipt screenshot for ${item.businessName}`}
                        className="group relative flex size-14 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/40 text-muted-foreground transition hover:border-primary/50"
                      >
                        {item.receiptPreviewUrl ? (
                          <img
                            src={item.receiptPreviewUrl}
                            alt={`GCash receipt for ${item.businessName}`}
                            className="size-full object-cover transition group-hover:scale-105"
                          />
                        ) : (
                          <Receipt className="size-5" />
                        )}
                      </button>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="truncate text-sm font-bold text-foreground">
                            {item.businessName}
                          </span>
                          {item.submitterEmail && (
                            <span className="truncate text-xs text-muted-foreground">
                              · {item.submitterEmail}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                          <span className="font-semibold text-foreground">
                            {formatPHP(item.amountPhp)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>1 Year Full Access</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-semibold text-foreground">
                            Ref {item.referenceNumber}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Submitted {formatManualTimestamp(item.createdAt)}</span>
                        </div>

                        {item.status === "approved" && item.activatedPeriodEnd && (
                          <div className="text-xs text-emerald-700 dark:text-emerald-300 tabular-nums">
                            Activated {formatManualTimestamp(item.activatedPeriodStart)} –{" "}
                            {formatManualTimestamp(item.activatedPeriodEnd)}
                          </div>
                        )}

                        {item.status === "rejected" && item.rejectionReason && (
                          <div className="text-xs text-destructive">
                            Reason: {item.rejectionReason}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                      <StatusPill tone={statusTone}>{statusLabel}</StatusPill>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setReceiptPreviewItem(item)}
                      >
                        <Eye className="size-3.5" />
                        View receipt
                      </Button>

                      {item.status === "pending" && canOperate && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => handleApproveManual(item)}
                          >
                            <Check className="size-3.5" />
                            {isBusy ? "Activating..." : "Approve & Activate 1 yr"}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => openRejectDialog(item)}
                            className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          >
                            <X className="size-3.5" />
                            Reject
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </GroupCard>
        )}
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
          <h3 className="font-display text-sm font-bold text-foreground">Subscriptions</h3>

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
                  ? "No active paid subscribers"
                  : `No ${filter.replace("_", " ")} plans`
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

      <Dialog
        open={Boolean(receiptPreviewItem)}
        onOpenChange={(open) => {
          if (!open) setReceiptPreviewItem(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {receiptPreviewItem
                ? `${receiptPreviewItem.businessName} · GCash receipt`
                : "Receipt"}
            </DialogTitle>
          </DialogHeader>

          {receiptPreviewItem && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/30 p-3 text-xs">
                <div>
                  <span className="block text-muted-foreground">GCash reference</span>
                  <span className="mt-0.5 block font-mono font-semibold text-foreground">
                    {receiptPreviewItem.referenceNumber}
                  </span>
                </div>
                <div>
                  <span className="block text-muted-foreground">Amount & term</span>
                  <span className="mt-0.5 block font-semibold text-foreground tabular-nums">
                    {formatPHP(receiptPreviewItem.amountPhp)} · 1 Year Full Access
                  </span>
                </div>
                <div>
                  <span className="block text-muted-foreground">Submitted by</span>
                  <span className="mt-0.5 block truncate font-medium text-foreground">
                    {receiptPreviewItem.submitterEmail || receiptPreviewItem.submitterName || "—"}
                  </span>
                </div>
                <div>
                  <span className="block text-muted-foreground">Submitted on</span>
                  <span className="mt-0.5 block font-medium text-foreground tabular-nums">
                    {formatManualTimestamp(receiptPreviewItem.createdAt)}
                  </span>
                </div>
              </div>

              <div className="flex min-h-[220px] items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/20 p-2">
                {receiptPreviewItem.receiptPreviewUrl ? (
                  <img
                    src={receiptPreviewItem.receiptPreviewUrl}
                    alt={`GCash payment receipt for ${receiptPreviewItem.businessName}`}
                    referrerPolicy="no-referrer"
                    className="max-h-[55vh] w-auto rounded-lg object-contain"
                  />
                ) : (
                  <span className="text-xs text-muted-foreground">
                    Receipt preview image is unavailable.
                  </span>
                )}
              </div>

              {receiptPreviewItem.status === "rejected" && receiptPreviewItem.rejectionReason && (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  Rejection reason: {receiptPreviewItem.rejectionReason}
                </div>
              )}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setReceiptPreviewItem(null)}>
                  Close
                </Button>
                {receiptPreviewItem.status === "pending" && canOperate && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busyId === receiptPreviewItem.id}
                      onClick={() => openRejectDialog(receiptPreviewItem)}
                      className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      <X className="size-3.5" />
                      Reject
                    </Button>
                    <Button
                      type="button"
                      disabled={busyId === receiptPreviewItem.id}
                      onClick={() => handleApproveManual(receiptPreviewItem)}
                    >
                      <Check className="size-3.5" />
                      {busyId === receiptPreviewItem.id
                        ? "Activating..."
                        : "Approve & Activate 1 yr"}
                    </Button>
                  </>
                )}
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(rejectingItem)}
        onOpenChange={(open) => {
          if (!open && !busyId) {
            setRejectingItem(null);
            setRejectionReason("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reject manual GCash payment</DialogTitle>
          </DialogHeader>

          {rejectingItem && (
            <form onSubmit={handleRejectSubmit} className="space-y-4">
              <div className="text-xs text-muted-foreground">
                {rejectingItem.businessName} · Ref{" "}
                <span className="font-mono font-semibold text-foreground">
                  {rejectingItem.referenceNumber}
                </span>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="manual-gcash-reject-reason"
                  className="text-xs font-semibold text-foreground"
                >
                  Reason shown to the shop owner
                </label>
                <textarea
                  id="manual-gcash-reject-reason"
                  rows={3}
                  required
                  minLength={3}
                  maxLength={500}
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="e.g. Reference number did not match our GCash statement, or receipt image was cropped."
                  className="w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-foreground outline-none transition placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busyId === rejectingItem.id}
                  onClick={() => {
                    setRejectingItem(null);
                    setRejectionReason("");
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={busyId === rejectingItem.id || rejectionReason.trim().length < 3}
                >
                  {busyId === rejectingItem.id ? "Rejecting..." : "Confirm rejection"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </PageStage>
  );
}

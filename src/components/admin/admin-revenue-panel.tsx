import { Calendar, CreditCard, Tag } from "lucide-react";

import {
  ADMIN_DATE_PRESETS,
  formatAdminExactMoney,
  getAdminTodayDate,
  resolveAdminDateBounds,
  type AdminDatePreset,
  type AdminDateRangeInput,
  type AdminPaidPaymentRow,
  type AdminRevenueSummary,
} from "@/lib/admin-revenue";
import { formatPHP, formatUSD } from "@/lib/billing";
import { cn } from "@/lib/utils";

export function AdminDateRangeBar({
  value,
  onChange,
}: {
  value: AdminDateRangeInput;
  onChange: (next: AdminDateRangeInput) => void;
}) {
  const resolved = resolveAdminDateBounds(value);
  const today = getAdminTodayDate();

  function selectPreset(preset: Exclude<AdminDatePreset, "custom">) {
    const bounds = resolveAdminDateBounds({ preset });
    onChange({
      preset,
      startDate: bounds.startDate,
      endDate: bounds.endDate,
    });
  }

  function handleCustomDateChange(field: "startDate" | "endDate", raw: string) {
    if (!raw) return;
    const nextStart = field === "startDate" ? raw : resolved.startDate;
    const nextEnd = field === "endDate" ? raw : resolved.endDate;
    onChange({
      preset: "custom",
      startDate: nextStart <= nextEnd ? nextStart : nextEnd,
      endDate: nextStart <= nextEnd ? nextEnd : nextStart,
    });
  }

  return (
    <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-muted p-1">
        {ADMIN_DATE_PRESETS.map((p) => {
          const active = resolved.preset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => selectPreset(p.id)}
              className={cn(
                "h-8 cursor-pointer whitespace-nowrap rounded-md px-3 text-xs font-semibold transition-colors",
                active
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <Calendar className="size-3.5 shrink-0" />
          <span>Range</span>
        </span>
        <input
          type="date"
          aria-label="Start date"
          max={today}
          value={resolved.startDate}
          onChange={(e) => handleCustomDateChange("startDate", e.target.value)}
          className="h-9 rounded-lg border border-border bg-card px-2.5 text-xs font-medium tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
        />
        <span className="text-muted-foreground">to</span>
        <input
          type="date"
          aria-label="End date"
          max={today}
          value={resolved.endDate}
          onChange={(e) => handleCustomDateChange("endDate", e.target.value)}
          className="h-9 rounded-lg border border-border bg-card px-2.5 text-xs font-medium tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
        />
      </div>
    </div>
  );
}

export function AdminRevenueSummaryGrid({
  summary,
  paidSubscribersCount,
}: {
  summary: AdminRevenueSummary;
  paidSubscribersCount: number;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-xs font-medium text-muted-foreground">USD Revenue · {summary.label}</p>
        <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-foreground">
          {formatUSD(summary.usdTotal, { decimals: true })}
        </p>
        <p className="mt-1 text-xs tabular-nums text-muted-foreground">
          PayPal collections
          {summary.totalDiscountUsd > 0
            ? ` · ${formatUSD(summary.totalDiscountUsd, { decimals: true })} promo off`
            : ""}
        </p>
      </div>

      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-xs font-medium text-muted-foreground">PHP Revenue · {summary.label}</p>
        <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-foreground">
          {formatPHP(summary.phpTotal)}
        </p>
        <p className="mt-1 text-xs tabular-nums text-muted-foreground">
          QR Ph & PayMongo
          {summary.totalDiscountPhp > 0
            ? ` · ${formatPHP(summary.totalDiscountPhp)} promo off`
            : ""}
        </p>
      </div>

      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-xs font-medium text-muted-foreground">Combined PHP Equivalent</p>
        <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-foreground">
          {formatPHP(summary.combinedPhpEquivalent)}
        </p>
        <p className="mt-1 text-xs tabular-nums text-muted-foreground">
          @ ₱{summary.fxRate.toFixed(2)}/USD · {summary.paidPaymentsCount} payment
          {summary.paidPaymentsCount === 1 ? "" : "s"}
        </p>
      </div>

      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-xs font-medium text-muted-foreground">Paid Shops & Promos</p>
        <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-foreground">
          {paidSubscribersCount} active paid
        </p>
        <p className="mt-1 text-xs tabular-nums text-muted-foreground">
          {summary.payingShopsCount} paying in range · {summary.promoRedemptionCount} promo used
        </p>
      </div>
    </div>
  );
}

export function AdminPromoSummaryBadge({
  code,
  ruleLabel,
  discountAmount,
  originalAmount,
  exactPaidAmount,
  currency,
}: {
  code: string | null | undefined;
  ruleLabel?: string | null;
  discountAmount?: number | null;
  originalAmount?: number | null;
  exactPaidAmount?: number | null;
  currency: "USD" | "PHP";
}) {
  if (!code) {
    return <span className="text-xs text-muted-foreground">No promo</span>;
  }

  const discountVal = Number(discountAmount ?? 0);
  const origVal = Number(originalAmount ?? 0);
  const paidVal = Number(exactPaidAmount ?? 0);

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums">
      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-bold tracking-wide text-emerald-700 dark:text-emerald-300">
        <Tag className="size-3 shrink-0" />
        <span>{code}</span>
      </span>
      <span className="font-medium text-foreground">
        {discountVal > 0 ? `-${formatAdminExactMoney(discountVal, currency)}` : ""}
        {discountVal > 0 && ruleLabel ? ` (${ruleLabel})` : (ruleLabel ?? "")}
      </span>
      {origVal > paidVal && paidVal > 0 && (
        <span className="text-muted-foreground">
          <span className="line-through">{formatAdminExactMoney(origVal, currency)}</span>
          {" -> "}
          <span className="font-semibold text-foreground">
            {formatAdminExactMoney(paidVal, currency)}
          </span>
        </span>
      )}
    </div>
  );
}

export function AdminPaidPaymentsList({
  payments,
  rangeLabel,
  allTimePaidCount,
  onExpandRange,
  compact = false,
}: {
  payments: AdminPaidPaymentRow[];
  rangeLabel: string;
  allTimePaidCount: number;
  onExpandRange?: (preset: Exclude<AdminDatePreset, "custom">) => void;
  compact?: boolean;
}) {
  if (payments.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card px-5 py-8 text-center">
        <div className="mx-auto grid size-10 place-items-center rounded-full bg-muted text-muted-foreground">
          <CreditCard className="size-5" />
        </div>
        <p className="mt-3 text-sm font-bold text-foreground">
          No completed live subscription payments for {rangeLabel}
        </p>
        <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
          {allTimePaidCount > 0
            ? `${allTimePaidCount} live paid transaction${allTimePaidCount === 1 ? " is" : "s are"} recorded in earlier dates.`
            : "Completed live PayPal and QR Ph subscription payments appear here with exact paid amounts and promo values."}
        </p>
        {onExpandRange && allTimePaidCount > 0 && (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => onExpandRange("last30")}
              className="h-9 cursor-pointer whitespace-nowrap rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
            >
              View last 30 days
            </button>
            <button
              type="button"
              onClick={() => onExpandRange("all")}
              className="h-9 cursor-pointer whitespace-nowrap rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
            >
              View all time
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card divide-y divide-border/70">
      {payments.map((p) => {
        const paidDate = new Date(p.paidAt);
        const dateText = Number.isNaN(paidDate.getTime())
          ? p.paidAt
          : paidDate.toLocaleString("en-PH", {
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
            });

        return (
          <div
            key={p.id}
            className="flex flex-col gap-2.5 px-4 py-3.5 transition-colors hover:bg-muted/30 sm:flex-row sm:items-center sm:justify-between sm:px-5"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <p className="truncate text-sm font-bold text-foreground">{p.businessName}</p>
                {p.ownerEmail && (
                  <span className="truncate text-xs text-muted-foreground">· {p.ownerEmail}</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                <span>{p.planName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-foreground">{p.gateway}</span>
                <span aria-hidden="true">·</span>
                <span>{dateText}</span>
                {!compact && p.reference && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[11px]">{p.reference}</span>
                  </>
                )}
              </div>

              <AdminPromoSummaryBadge
                code={p.promoCode}
                ruleLabel={p.promoRuleLabel}
                discountAmount={p.promoDiscountAmount}
                originalAmount={p.originalAmount}
                exactPaidAmount={p.exactPaidAmount}
                currency={p.currency}
              />
            </div>

            <div className="flex shrink-0 items-baseline justify-between gap-3 sm:flex-col sm:items-end sm:justify-center">
              <div className="flex items-baseline gap-2 tabular-nums">
                {p.promoCode && p.originalAmount > p.exactPaidAmount && (
                  <span className="text-xs font-medium text-muted-foreground line-through">
                    {formatAdminExactMoney(p.originalAmount, p.currency)}
                  </span>
                )}
                <span className="font-display text-base font-extrabold text-foreground">
                  {formatAdminExactMoney(p.exactPaidAmount, p.currency)}
                </span>
              </div>
              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                Paid {p.currency}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

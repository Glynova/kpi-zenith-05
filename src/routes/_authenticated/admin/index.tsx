import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CreditCard, Handshake, Store, Users } from "lucide-react";

import {
  AdminDateRangeBar,
  AdminPaidPaymentsList,
  AdminRevenueSummaryGrid,
} from "@/components/admin/admin-revenue-panel";
import { PortalErrorState } from "@/components/portal-states";
import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import {
  getDefaultAdminDateSelection,
  resolveAdminDateBounds,
  type AdminDatePreset,
  type AdminDateRangeInput,
  type AdminPaidPaymentRow,
  type AdminRevenueSummary,
} from "@/lib/admin-revenue";
import { formatPHP, formatUSD } from "@/lib/billing";
import { adminOverview } from "@/lib/platform-admin.functions";

export const Route = createFileRoute("/_authenticated/admin/")({
  component: AdminOverviewPage,
});

function formatPhpRounded(n: number) {
  return `₱${Math.round(n).toLocaleString("en-PH")}`;
}

function AdminOverviewPage() {
  const navigate = useNavigate();
  const [dateRange, setDateRange] = useState<AdminDateRangeInput>(() =>
    getDefaultAdminDateSelection(),
  );

  const overview = useQuery({
    queryKey: ["admin", "overview", dateRange],
    queryFn: () => adminOverview({ data: dateRange }),
    placeholderData: keepPreviousData,
  });

  if (overview.isLoading && !overview.data) {
    return (
      <PageStage size="wide">
        <BackHeader title="Admin (staff only)" backTo="/more" />
        <ShopLoadingState label="Loading platform metrics..." />
      </PageStage>
    );
  }

  if (overview.isError) {
    return (
      <PageStage size="wide">
        <BackHeader title="Admin (staff only)" backTo="/more" />
        <PortalErrorState error={overview.error} />
      </PageStage>
    );
  }

  const data = overview.data;
  const fallbackBounds = resolveAdminDateBounds(dateRange);
  const revenueSummary: AdminRevenueSummary = data?.revenueSummary ?? {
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
  const paidPayments = (data?.paidPayments ?? []) as AdminPaidPaymentRow[];
  const paidSubscribersCount = data?.paidSubscribersCount ?? data?.activeSubscriptions ?? 0;

  function handleExpandRange(preset: Exclude<AdminDatePreset, "custom">) {
    const bounds = resolveAdminDateBounds({ preset });
    setDateRange({ preset, startDate: bounds.startDate, endDate: bounds.endDate });
  }

  return (
    <PageStage size="wide">
      <BackHeader
        title="Admin (staff only)"
        subtitle="Live platform shops, verified paid subscriptions, and date-range collections."
        backTo="/more"
        right={<StatusPill tone="navy">Staff</StatusPill>}
      />

      <div className="shop-navy-card grid grid-cols-2 gap-4 p-5 sm:grid-cols-4 sm:p-6">
        <div>
          <p className="text-xs text-white/70">Active shops</p>
          <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">
            {data?.businesses ?? 0}
          </p>
        </div>
        <div>
          <p className="text-xs text-white/70">Paid subscribers</p>
          <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-[#E3B055]">
            {paidSubscribersCount}
          </p>
        </div>
        <div>
          <p className="text-xs text-white/70">Revenue · {revenueSummary.label}</p>
          <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">
            {formatPHP(revenueSummary.combinedPhpEquivalent)}
          </p>
          <p className="mt-0.5 text-[11px] text-white/75 tabular-nums">
            {formatUSD(revenueSummary.usdTotal, { decimals: true })} +{" "}
            {formatPHP(revenueSummary.phpTotal)}
          </p>
        </div>
        <div>
          <p className="text-xs text-white/70">Partners</p>
          <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">
            {data?.partners ?? 0}
          </p>
        </div>
      </div>

      <section className="space-y-3" aria-label="Revenue and paid subscriber collections">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-extrabold text-foreground">
              Paid collections & subscriber revenue
            </h2>
            <p className="text-xs text-muted-foreground">
              Completed PayPal (USD) and QR Ph / PayMongo (PHP) payments · Today by default
            </p>
          </div>
          {overview.isFetching && (
            <span className="text-xs font-medium text-muted-foreground">Refreshing...</span>
          )}
        </div>

        <AdminDateRangeBar value={dateRange} onChange={setDateRange} />

        <AdminRevenueSummaryGrid
          summary={revenueSummary}
          paidSubscribersCount={paidSubscribersCount}
        />

        <div className="flex items-center justify-between gap-2 pt-1">
          <p className="text-xs font-semibold text-muted-foreground tabular-nums">
            {paidPayments.length} payment{paidPayments.length === 1 ? "" : "s"} in{" "}
            {revenueSummary.label}
          </p>
          <button
            type="button"
            onClick={() => navigate({ to: "/admin/subscriptions" })}
            className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            <span>Open Plans & subscriptions</span>
            <ArrowUpRight className="size-3.5" />
          </button>
        </div>

        <AdminPaidPaymentsList
          payments={paidPayments.slice(0, 6)}
          rangeLabel={revenueSummary.label}
          allTimePaidCount={data?.allTimePaidPaymentsCount ?? 0}
          onExpandRange={handleExpandRange}
          compact
        />
      </section>

      <GroupCard>
        <ListRow
          onClick={() => navigate({ to: "/admin/businesses" })}
          leading={
            <IconTile tone="blue">
              <Store className="size-5" />
            </IconTile>
          }
          title="Shops"
          subtitle={`${data?.businesses ?? 0} active registered businesses`}
          trailing={
            <StatusPill tone={(data?.businesses ?? 0) > 0 ? "green" : "slate"}>
              {(data?.businesses ?? 0) > 0 ? "Live" : "Empty"}
            </StatusPill>
          }
          showChevron
        />
        <ListRow
          onClick={() => navigate({ to: "/admin/users" })}
          leading={
            <IconTile tone="green">
              <Users className="size-5" />
            </IconTile>
          }
          title="Users"
          subtitle={`${data?.users ?? 0} registered accounts`}
          showChevron
        />
        <ListRow
          onClick={() => navigate({ to: "/admin/subscriptions" })}
          leading={
            <IconTile tone="amber">
              <CreditCard className="size-5" />
            </IconTile>
          }
          title="Plans & subscriptions"
          subtitle={`${paidSubscribersCount} paid · ${data?.trials ?? 0} trialing · ${data?.pastDue ?? 0} past due`}
          showChevron
        />
        <ListRow
          onClick={() => navigate({ to: "/admin/affiliates" })}
          leading={
            <IconTile tone="violet">
              <Handshake className="size-5" />
            </IconTile>
          }
          title="Partners"
          subtitle={
            (data?.pendingApplications ?? 0) > 0
              ? `${data?.pendingApplications} application waiting · ${formatPhpRounded(data?.pendingCommissions ?? 0)} unpaid`
              : `${data?.partners ?? 0} partners · ${formatPhpRounded(data?.pendingCommissions ?? 0)} unpaid`
          }
          trailing={<ArrowUpRight className="size-4 text-muted-foreground" />}
        />
      </GroupCard>
    </PageStage>
  );
}

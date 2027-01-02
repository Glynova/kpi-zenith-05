import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Building2, CreditCard, Handshake, MessageSquare, Users } from "lucide-react";

import {
  AdminDateRangeBar,
  AdminPaidPaymentsList,
  AdminRevenueSummaryGrid,
} from "@/components/admin/admin-revenue-panel";
import { PageHeader } from "@/components/page-header";
import { PortalErrorState } from "@/components/portal-states";
import { ShopLoadingState } from "@/components/shop-ui";
import { StatCard } from "@/components/stat-card";
import type { AdminDateRangeInput } from "@/lib/admin-revenue";
import { formatPHP } from "@/lib/billing";
import { adminOverview } from "@/lib/platform-admin.functions";

export const Route = createFileRoute("/_authenticated/admin/")({
  component: AdminOverviewPage,
});

function AdminOverviewPage() {
  const [dateRange, setDateRange] = useState<AdminDateRangeInput>({ preset: "last30" });

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "overview", dateRange],
    queryFn: () => adminOverview({ data: dateRange }),
  });

  if (isLoading) {
    return <ShopLoadingState label="Loading platform overview..." />;
  }

  if (error || !data) {
    return <PortalErrorState error={error} backTo="/dashboard" backLabel="Back to workspace" />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform overview"
        showUtilities={false}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/admin/businesses"
              className="inline-flex h-9 items-center rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Businesses ({data.businesses})
            </Link>
            <Link
              to="/admin/affiliates"
              className="inline-flex h-9 items-center rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Affiliates ({data.partners})
            </Link>
            <Link
              to="/admin/demo-requests"
              className="inline-flex h-9 items-center rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Demo requests ({data.demoRequestsNew} new)
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Active businesses"
          value={String(data.businesses)}
          icon={Building2}
          tone="default"
        />
        <StatCard label="Registered users" value={String(data.users)} icon={Users} tone="default" />
        <StatCard
          label="Trials / Past due"
          value={`${data.trials} / ${data.pastDue}`}
          icon={CreditCard}
          tone={data.pastDue > 0 ? "warning" : "success"}
        />
        <StatCard
          label="Pending commissions"
          value={formatPHP(data.pendingCommissions)}
          icon={Handshake}
          tone="gold"
        />
      </div>

      {data.demoRequestsNew > 0 && (
        <div className="shop-card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="size-4 text-primary" />
            <span className="text-sm font-semibold text-foreground">
              {data.demoRequestsNew} new demo request{data.demoRequestsNew === 1 ? "" : "s"} waiting
              for follow-up
            </span>
          </div>
          <Link
            to="/admin/demo-requests"
            className="inline-flex h-9 items-center rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground hover:bg-primary/90"
          >
            Review requests
          </Link>
        </div>
      )}

      <AdminDateRangeBar value={dateRange} onChange={setDateRange} />

      <AdminRevenueSummaryGrid
        summary={data.revenueSummary}
        paidSubscribersCount={data.paidSubscribersCount}
      />

      <div className="space-y-3">
        <h2 className="font-display text-lg font-bold text-foreground">
          Paid collections · {data.revenueSummary.label}
        </h2>
        <AdminPaidPaymentsList
          payments={data.paidPayments}
          rangeLabel={data.revenueSummary.label}
          allTimePaidCount={data.allTimePaidPaymentsCount}
          onExpandRange={(preset) => setDateRange({ preset })}
        />
      </div>
    </div>
  );
}

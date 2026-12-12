import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CreditCard, Handshake, Store, Users } from "lucide-react";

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

  const overview = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: () => adminOverview({ data: {} }),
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
  const revenueSummary = data?.revenueSummary;
  const paidSubscribersCount = data?.paidSubscribersCount ?? data?.activeSubscriptions ?? 0;

  return (
    <PageStage size="wide">
      <BackHeader
        title="Admin (staff only)"
        subtitle="Live platform shops, verified paid subscriptions, and today's revenue."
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
          <p className="text-xs text-white/70">Today's revenue</p>
          <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">
            {formatPHP(revenueSummary?.combinedPhpEquivalent ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-white/75 tabular-nums">
            {formatUSD(revenueSummary?.usdTotal ?? 0, { decimals: true })} +{" "}
            {formatPHP(revenueSummary?.phpTotal ?? 0)}
          </p>
        </div>
        <div>
          <p className="text-xs text-white/70">Partners</p>
          <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">
            {data?.partners ?? 0}
          </p>
        </div>
      </div>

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

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Store, Users, CreditCard, Handshake, ArrowUpRight } from "lucide-react";

import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { PortalErrorState } from "@/components/portal-states";
import { adminOverview } from "@/lib/platform-admin.functions";

export const Route = createFileRoute("/_authenticated/admin/")({
  component: AdminOverviewPage,
});

function formatPhp(n: number) {
  return `₱${Math.round(n).toLocaleString("en-PH")}`;
}

function AdminOverviewPage() {
  const navigate = useNavigate();
  const overview = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: () => adminOverview(),
  });

  if (overview.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Admin (staff only)" backTo="/more" />
        <ShopLoadingState label="Loading platform metrics..." />
      </PageStage>
    );
  }

  if (overview.isError) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Admin (staff only)" backTo="/more" />
        <PortalErrorState error={overview.error} />
      </PageStage>
    );
  }

  const data = overview.data;

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Admin (staff only)"
        subtitle="Live platform shops, plans, and partner payouts."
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
          <p className="text-xs text-white/70">Paid plans</p>
          <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-[#E3B055]">
            {data?.activeSubscriptions ?? 0}
          </p>
        </div>
        <div>
          <p className="text-xs text-white/70">Monthly billing</p>
          <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">
            {formatPhp(data?.mrr ?? 0)}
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
          subtitle={`${data?.businesses ?? 0} registered businesses`}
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
          subtitle={`${data?.activeSubscriptions ?? 0} paid · ${data?.trials ?? 0} trialing · ${data?.pastDue ?? 0} past due`}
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
              ? `${data?.pendingApplications} application waiting · ${formatPhp(data?.pendingCommissions ?? 0)} unpaid`
              : `${data?.partners ?? 0} partners · ${formatPhp(data?.pendingCommissions ?? 0)} unpaid`
          }
          trailing={<ArrowUpRight className="size-4 text-muted-foreground" />}
        />
      </GroupCard>
    </PageStage>
  );
}

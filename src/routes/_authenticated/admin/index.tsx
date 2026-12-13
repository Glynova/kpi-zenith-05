import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CreditCard, Handshake, ShieldCheck, Store, Users } from "lucide-react";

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
import { PLATFORM_ADMIN_ROLE_META } from "@/lib/admin-roles";
import { formatPHP, formatUSD } from "@/lib/billing";
import { formatPhpRounded } from "@/lib/format";
import { adminOverview } from "@/lib/platform-admin.functions";
import { useAdminSession } from "@/lib/use-admin-session";

export const Route = createFileRoute("/_authenticated/admin/")({
  component: AdminOverviewPage,
});

function AdminOverviewPage() {
  const navigate = useNavigate();
  const { role } = useAdminSession();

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
  const roleMeta = role ? PLATFORM_ADMIN_ROLE_META[role] : null;

  return (
    <PageStage size="wide">
      <BackHeader
        title="Admin (staff only)"
        subtitle="Live platform shops, verified paid subscriptions, and today's revenue."
        backTo="/more"
        right={
          <StatusPill tone={roleMeta?.tone ?? "navy"}>{roleMeta?.shortLabel ?? "Staff"}</StatusPill>
        }
      />

      <dl className="shop-navy-card grid grid-cols-2 gap-4 p-5 sm:grid-cols-4 sm:p-6">
        <div>
          <dt className="text-xs text-white/70">Active shops</dt>
          <dd className="mt-1 font-display text-2xl font-extrabold tabular-nums">
            {data?.businesses ?? 0}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-white/70">Paid subscribers</dt>
          <dd className="mt-1 font-display text-2xl font-extrabold tabular-nums text-gold">
            {paidSubscribersCount}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-white/70">Today's revenue</dt>
          <dd className="mt-1 font-display text-2xl font-extrabold tabular-nums">
            {formatPHP(revenueSummary?.combinedPhpEquivalent ?? 0)}
          </dd>
          <dd className="mt-0.5 text-[11px] text-white/75 tabular-nums">
            {formatUSD(revenueSummary?.usdTotal ?? 0, { decimals: true })} +{" "}
            {formatPHP(revenueSummary?.phpTotal ?? 0)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-white/70">Partners</dt>
          <dd className="mt-1 font-display text-2xl font-extrabold tabular-nums">
            {data?.partners ?? 0}
          </dd>
        </div>
      </dl>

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
        <ListRow
          onClick={() => navigate({ to: "/admin/team" })}
          leading={
            <IconTile tone="slate">
              <ShieldCheck className="size-5" />
            </IconTile>
          }
          title="Admin Team"
          subtitle="Manage Superadmins, Operations staff, Read-only reviewers, and invites"
          trailing={
            roleMeta ? (
              <StatusPill tone={roleMeta.tone}>{roleMeta.shortLabel}</StatusPill>
            ) : undefined
          }
          showChevron
        />
      </GroupCard>
    </PageStage>
  );
}

import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CreditCard } from "lucide-react";
import {
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { PortalErrorState, PortalGuidanceCard } from "@/components/portal-states";
import { adminSubscriptions } from "@/lib/platform-admin.functions";
import { formatMoney } from "@/lib/billing";

export const Route = createFileRoute("/_authenticated/admin/subscriptions")({
  component: AdminSubscriptionsPage,
});

function AdminSubscriptionsPage() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<"all" | "active" | "trialing" | "past_due">("all");
  const query = useQuery({
    queryKey: ["admin", "subscriptions"],
    queryFn: () => adminSubscriptions(),
  });

  if (query.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Plans & subscriptions" backTo="/admin" />
        <ShopLoadingState label="Loading subscriptions..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Plans & subscriptions" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  const subs = (query.data?.subscriptions ?? []) as Array<{
    id: string;
    business_name: string;
    plan_name: string;
    plan_price: number;
    plan_currency?: string | null;
    status: string;
    trial_ends_at?: string | null;
    current_period_end?: string | null;
  }>;

  const filtered = subs.filter((s) => (filter === "all" ? true : s.status === filter));

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Plans & subscriptions"
        subtitle={`${subs.length} business subscription${subs.length === 1 ? "" : "s"}`}
        backTo="/admin"
      />

      <FilterPills
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All ${subs.length}` },
          { id: "active", label: "Active" },
          { id: "trialing", label: "Trialing" },
          { id: "past_due", label: "Past due" },
        ]}
      />

      {filtered.length === 0 ? (
        <PortalGuidanceCard
          icon={CreditCard}
          title={
            subs.length === 0 ? "No subscriptions yet" : `No ${filter.replace("_", " ")} plans`
          }
          description={
            subs.length === 0
              ? "Active plans, trials, and renewal dates appear here as businesses enroll."
              : "Try switching to another status filter or check registered shops."
          }
          actionLabel="View registered shops"
          onAction={() => navigate({ to: "/admin/businesses" })}
        />
      ) : (
        <GroupCard>
          {filtered.map((s) => {
            const tone =
              s.status === "active"
                ? ("green" as const)
                : s.status === "trialing"
                  ? ("amber" as const)
                  : s.status === "past_due" || s.status === "unpaid"
                    ? ("red" as const)
                    : ("slate" as const);
            const dateStr = s.current_period_end || s.trial_ends_at;
            const dateLabel = dateStr
              ? ` · Ends ${new Date(dateStr).toLocaleDateString("en-PH", {
                  month: "short",
                  day: "numeric",
                })}`
              : "";
            const priceLabel =
              s.plan_price > 0 ? ` · ${formatMoney(s.plan_price, s.plan_currency ?? "USD")}` : "";
            return (
              <ListRow
                key={s.id}
                leading={
                  <IconTile tone={tone}>
                    <CreditCard className="size-5" />
                  </IconTile>
                }
                title={s.business_name}
                subtitle={`${s.plan_name}${priceLabel}${dateLabel}`}
                trailing={<StatusPill tone={tone}>{s.status}</StatusPill>}
              />
            );
          })}
        </GroupCard>
      )}
    </PageStage>
  );
}

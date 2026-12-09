import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ScrollText } from "lucide-react";
import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  ShopLoadingState,
} from "@/components/shop-ui";
import { PortalErrorState, PortalGuidanceCard } from "@/components/portal-states";
import { adminEvents } from "@/lib/platform-admin.functions";

export const Route = createFileRoute("/_authenticated/admin/activity")({
  component: AdminActivityPage,
});

function AdminActivityPage() {
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ["admin", "activity"],
    queryFn: () => adminEvents(),
  });

  if (query.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Platform activity" backTo="/admin" />
        <ShopLoadingState label="Loading activity log..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Platform activity" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  const events = (query.data?.events ?? []) as Array<{
    id: string;
    event_type?: string | null;
    business_name?: string;
    created_at: string;
  }>;
  const auditLogs = (query.data?.auditLogs ?? []) as Array<{
    id: string;
    action?: string | null;
    table_name?: string | null;
    business_name?: string;
    created_at: string;
  }>;

  const combined = [
    ...events.map((e) => ({
      id: `ev-${e.id}`,
      title: (e.event_type ?? "Subscription event").replace(/[._]/g, " "),
      detail: `${e.business_name ?? "Platform"} · ${new Date(e.created_at).toLocaleString("en-PH", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })}`,
      ts: new Date(e.created_at).getTime(),
    })),
    ...auditLogs.map((l) => ({
      id: `log-${l.id}`,
      title: `${l.action ?? "Change"}${l.table_name ? ` (${l.table_name.replace(/_/g, " ")})` : ""}`,
      detail: `${l.business_name ?? "Platform"} · ${new Date(l.created_at).toLocaleString("en-PH", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })}`,
      ts: new Date(l.created_at).getTime(),
    })),
  ]
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 100);

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Platform activity"
        subtitle="Subscription events and system audit trail."
        backTo="/admin"
      />
      {combined.length === 0 ? (
        <PortalGuidanceCard
          icon={ScrollText}
          title="No platform activity yet"
          description="Subscription lifecycle updates and business audit events will appear here automatically."
          actionLabel="Back to admin overview"
          onAction={() => navigate({ to: "/admin" })}
        />
      ) : (
        <GroupCard>
          {combined.map((ev) => (
            <ListRow
              key={ev.id}
              leading={
                <IconTile tone="slate">
                  <ScrollText className="size-5" />
                </IconTile>
              }
              title={ev.title}
              subtitle={ev.detail}
            />
          ))}
        </GroupCard>
      )}
    </PageStage>
  );
}

import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { PageHeader } from "@/components/page-header";
import { PortalErrorState } from "@/components/portal-states";
import { DataCard, StatusBadge, TableCell, TableRow } from "@/components/portal-table";
import { FilterPills, ShopLoadingState } from "@/components/shop-ui";
import { adminEvents } from "@/lib/platform-admin.functions";

export const Route = createFileRoute("/_authenticated/admin/activity")({
  component: AdminActivityPage,
});

type AdminSubscriptionEventRow = {
  id: string;
  business_name?: string | null;
  event_type?: string | null;
  status?: string | null;
  gateway?: string | null;
  reference?: string | null;
  created_at?: string | null;
};

type AdminAuditLogRow = {
  id: string;
  business_name?: string | null;
  action?: string | null;
  table_name?: string | null;
  created_at?: string | null;
};

function AdminActivityPage() {
  const [tab, setTab] = useState<"events" | "audit">("events");

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "events"],
    queryFn: () => adminEvents(),
  });

  if (isLoading) {
    return <ShopLoadingState label="Loading platform activity..." />;
  }

  if (error || !data) {
    return <PortalErrorState error={error} backTo="/admin" backLabel="Admin home" />;
  }

  const events = data.events as AdminSubscriptionEventRow[];
  const auditLogs = data.auditLogs as AdminAuditLogRow[];

  return (
    <div className="space-y-5">
      <PageHeader title="Platform activity" showUtilities={false} />

      <FilterPills<"events" | "audit">
        singleRow
        value={tab}
        onChange={setTab}
        options={[
          { id: "events", label: `Subscription events (${events.length})` },
          { id: "audit", label: `Audit logs (${auditLogs.length})` },
        ]}
      />

      {tab === "events" ? (
        <DataCard
          title="Subscription events"
          columns={["Business", "Event", "Gateway / Ref", "Date"]}
          rows={events}
          empty={{ title: "No subscription events recorded" }}
          renderRow={(ev) => (
            <TableRow key={ev.id}>
              <TableCell className="font-semibold">{ev.business_name}</TableCell>
              <TableCell>
                <StatusBadge status={ev.event_type ?? ev.status ?? "event"} />
              </TableCell>
              <TableCell className="font-mono text-xs text-muted-foreground">
                {ev.gateway || ev.reference || "—"}
              </TableCell>
              <TableCell className="text-xs tabular-nums text-muted-foreground">
                {ev.created_at ? new Date(ev.created_at).toLocaleString() : "—"}
              </TableCell>
            </TableRow>
          )}
        />
      ) : (
        <DataCard
          title="Tenant audit logs"
          columns={["Business", "Action", "Table", "Date"]}
          rows={auditLogs}
          empty={{ title: "No audit logs recorded" }}
          renderRow={(log) => (
            <TableRow key={log.id}>
              <TableCell className="font-semibold">{log.business_name}</TableCell>
              <TableCell>
                <StatusBadge status={log.action ?? "change"} />
              </TableCell>
              <TableCell className="font-mono text-xs">{log.table_name || "—"}</TableCell>
              <TableCell className="text-xs tabular-nums text-muted-foreground">
                {log.created_at ? new Date(log.created_at).toLocaleString() : "—"}
              </TableCell>
            </TableRow>
          )}
        />
      )}
    </div>
  );
}

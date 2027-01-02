import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { PortalErrorState } from "@/components/portal-states";
import { DataCard, StatusBadge, TableCell, TableRow } from "@/components/portal-table";
import { ShopLoadingState } from "@/components/shop-ui";
import { StatCard } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import type { DemoRequestStatus } from "@/lib/demo-requests";
import { adminDemoRequests, adminUpdateDemoRequest } from "@/lib/platform-admin.functions";
import { extractErrorMessage } from "@/lib/setup-helpers";

export const Route = createFileRoute("/_authenticated/admin/demo-requests")({
  component: AdminDemoRequestsPage,
});

function AdminDemoRequestsPage() {
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "demo-requests"],
    queryFn: () => adminDemoRequests(),
  });

  if (isLoading) {
    return <ShopLoadingState label="Loading demo requests..." />;
  }

  if (error || !data) {
    return <PortalErrorState error={error} backTo="/admin" backLabel="Admin home" />;
  }

  async function updateStatus(id: string, status: DemoRequestStatus, notes: string) {
    setBusyId(id);
    try {
      await adminUpdateDemoRequest({ data: { id, status, notes } });
      toast.success(`Marked request as ${status}`);
      await queryClient.invalidateQueries({ queryKey: ["admin", "demo-requests"] });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update demo request."));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Demo requests" showUtilities={false} />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard label="Total" value={String(data.counts.total)} />
        <StatCard label="New" value={String(data.counts.newCount)} tone="warning" />
        <StatCard label="Scheduled" value={String(data.counts.scheduledCount)} />
        <StatCard label="Completed" value={String(data.counts.completedCount)} tone="success" />
      </div>

      <DataCard
        title={`Inbound demo requests (${data.items.length})`}
        columns={["Contact", "Plan / Source", "Status", "Submitted", "Actions"]}
        rows={data.items}
        empty={{
          title: "No demo requests yet",
          description: "Leads submitted from the public landing and pricing pages appear here.",
        }}
        renderRow={(req) => (
          <TableRow key={req.id}>
            <TableCell>
              <p className="font-semibold text-foreground">{req.email}</p>
              {req.notes && (
                <p className="max-w-xs truncate text-xs text-muted-foreground">{req.notes}</p>
              )}
            </TableCell>
            <TableCell className="text-xs">
              {req.selectedPlanSlug || "General"} · {req.sourcePage || "/"}
            </TableCell>
            <TableCell>
              <StatusBadge status={req.status} />
            </TableCell>
            <TableCell className="text-xs tabular-nums text-muted-foreground">
              {new Date(req.createdAt).toLocaleDateString()}
            </TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-1.5">
                {req.status !== "scheduled" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyId === req.id}
                    onClick={() => void updateStatus(req.id, "scheduled", req.notes)}
                  >
                    Schedule
                  </Button>
                )}
                {req.status !== "completed" && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busyId === req.id}
                    onClick={() => void updateStatus(req.id, "completed", req.notes)}
                  >
                    Complete
                  </Button>
                )}
              </div>
            </TableCell>
          </TableRow>
        )}
      />
    </div>
  );
}

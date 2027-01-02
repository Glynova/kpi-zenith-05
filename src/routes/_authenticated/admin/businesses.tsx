import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, Building2, Plus, RotateCcw, Ban } from "lucide-react";
import { toast } from "sonner";

import {
  AdminBusinessSetupDialog,
  type AdminBusinessSetupTarget,
} from "@/components/admin/admin-business-setup-dialog";
import { AdminTransferOwnershipDialog } from "@/components/admin/admin-transfer-ownership-dialog";
import { PageHeader } from "@/components/page-header";
import { PortalErrorState } from "@/components/portal-states";
import { DataCard, StatusBadge, TableCell, TableRow } from "@/components/portal-table";
import { SearchField, ShopLoadingState } from "@/components/shop-ui";
import { Button } from "@/components/ui/button";
import {
  adminBusinesses,
  adminSetBusinessLifecycle,
  adminUsers,
} from "@/lib/platform-admin.functions";
import { extractErrorMessage } from "@/lib/setup-helpers";

export const Route = createFileRoute("/_authenticated/admin/businesses")({
  component: AdminBusinessesPage,
});

type AdminBusinessRow = AdminBusinessSetupTarget & {
  owner_email?: string | null;
  owner_name?: string | null;
  plan?: string | null;
  status?: string | null;
  lifecycle_status?: string | null;
  members?: number | null;
};

function AdminBusinessesPage() {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupBusiness, setSetupBusiness] = useState<AdminBusinessSetupTarget | null>(null);
  const [transferBiz, setTransferBiz] = useState<{
    id: string;
    name: string;
    owner_user_id?: string | null;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const bizQuery = useQuery({
    queryKey: ["admin", "businesses"],
    queryFn: () => adminBusinesses(),
  });

  const usersQuery = useQuery({
    queryKey: ["admin", "users"],
    queryFn: () => adminUsers(),
  });

  const filtered = useMemo(() => {
    const list = (bizQuery.data?.businesses ?? []) as AdminBusinessRow[];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (b) =>
        String(b.name ?? "")
          .toLowerCase()
          .includes(q) ||
        String(b.owner_email ?? "")
          .toLowerCase()
          .includes(q) ||
        String(b.owner_name ?? "")
          .toLowerCase()
          .includes(q) ||
        String(b.country ?? "")
          .toLowerCase()
          .includes(q),
    );
  }, [bizQuery.data?.businesses, query]);

  if (bizQuery.isLoading) {
    return <ShopLoadingState label="Loading tenant businesses..." />;
  }

  if (bizQuery.error) {
    return <PortalErrorState error={bizQuery.error} backTo="/admin" backLabel="Admin home" />;
  }

  const users = usersQuery.data?.users ?? [];

  async function toggleLifecycle(biz: AdminBusinessRow) {
    const isDeactivated = biz.lifecycle_status === "deactivated";
    setBusyId(biz.id);
    try {
      await adminSetBusinessLifecycle({
        data: {
          businessId: biz.id,
          action: isDeactivated ? "restore" : "deactivate",
        },
      });
      toast.success(isDeactivated ? `Restored ${biz.name}` : `Deactivated ${biz.name}`);
      await queryClient.invalidateQueries({ queryKey: ["admin", "businesses"] });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update business lifecycle."));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Businesses"
        showUtilities={false}
        actions={
          <Button
            type="button"
            onClick={() => {
              setSetupBusiness(null);
              setSetupOpen(true);
            }}
            className="gap-1.5 rounded-xl font-bold"
          >
            <Plus className="size-4" />
            Set up shop
          </Button>
        }
      />

      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Search business name, owner email, or country"
      />

      <DataCard
        title={`Workspaces (${filtered.length})`}
        columns={["Business", "Owner", "Plan", "Status", "Members", "Actions"]}
        rows={filtered}
        empty={{
          title: "No businesses found",
          description: "Tenant shops appear here once onboarded.",
        }}
        renderRow={(b) => (
          <TableRow key={b.id}>
            <TableCell>
              <div className="flex items-center gap-2">
                <Building2 className="size-4 shrink-0 text-primary" />
                <div>
                  <p className="font-semibold text-foreground">{b.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {b.country || "—"} · {b.currency || "PHP"}
                  </p>
                </div>
              </div>
            </TableCell>
            <TableCell>
              <p className="text-sm font-medium text-foreground">{b.owner_name || "—"}</p>
              <p className="text-xs text-muted-foreground">{b.owner_email || "—"}</p>
            </TableCell>
            <TableCell className="text-sm">{b.plan}</TableCell>
            <TableCell>
              <StatusBadge status={b.status} />
            </TableCell>
            <TableCell className="tabular-nums">{b.members}</TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSetupBusiness(b);
                    setSetupOpen(true);
                  }}
                >
                  Configure
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setTransferBiz({
                      id: b.id,
                      name: b.name,
                      owner_user_id: b.owner_user_id,
                    })
                  }
                >
                  <ArrowRightLeft className="size-3.5" />
                  Transfer
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busyId === b.id}
                  onClick={() => void toggleLifecycle(b)}
                >
                  {b.lifecycle_status === "deactivated" ? (
                    <>
                      <RotateCcw className="size-3.5" />
                      Restore
                    </>
                  ) : (
                    <>
                      <Ban className="size-3.5" />
                      Deactivate
                    </>
                  )}
                </Button>
              </div>
            </TableCell>
          </TableRow>
        )}
      />

      <AdminBusinessSetupDialog
        open={setupOpen}
        onOpenChange={setSetupOpen}
        users={users}
        existingBusiness={setupBusiness}
      />

      <AdminTransferOwnershipDialog
        open={Boolean(transferBiz)}
        onOpenChange={(open) => {
          if (!open) setTransferBiz(null);
        }}
        business={transferBiz}
        candidates={users}
      />
    </div>
  );
}

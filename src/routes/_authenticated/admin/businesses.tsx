import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Plus, RotateCcw, Settings2, Store, Trash2 } from "lucide-react";
import { toast } from "sonner";

import {
  AdminBusinessSetupDialog,
  type AdminBusinessSetupTarget,
  type AdminUserOption,
} from "@/components/admin/admin-business-setup-dialog";
import { AdminTransferOwnershipDialog } from "@/components/admin/admin-transfer-ownership-dialog";
import { PortalErrorState, PortalGuidanceCard } from "@/components/portal-states";
import {
  BackHeader,
  GroupCard,
  IconTile,
  PageStage,
  SearchField,
  ShopLoadingState,
} from "@/components/shop-ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  adminBusinesses,
  adminSetBusinessLifecycle,
  adminUsers,
} from "@/lib/platform-admin.functions";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useAdminSession } from "@/lib/use-admin-session";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/businesses")({
  component: AdminBusinessesPage,
});

type AdminBusinessRow = AdminBusinessSetupTarget & {
  city?: string | null;
  plan: string;
  status: string;
  subscription_status?: string;
  lifecycle_status: "active" | "deactivated";
  deactivated_at?: string | null;
  members: number;
  owner_name?: string | null;
  owner_email?: string | null;
};

function formatLifecycleLabel(row: AdminBusinessRow): string {
  if (row.lifecycle_status === "deactivated") return "Deactivated";
  if (row.status === "trialing") return "Trial";
  if (row.status === "active") return "Active";
  if (row.status === "past_due") return "Past due";
  if (row.status === "unpaid") return "Unpaid";
  return "Inactive plan";
}

function AdminBusinessesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { capabilities } = useAdminSession();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"active" | "deactivated" | "all">("active");

  const [setupOpen, setSetupOpen] = useState(false);
  const [setupTargetBiz, setSetupTargetBiz] = useState<AdminBusinessRow | null>(null);
  const [transferTargetBiz, setTransferTargetBiz] = useState<AdminBusinessRow | null>(null);
  const [deactivateTargetBiz, setDeactivateTargetBiz] = useState<AdminBusinessRow | null>(null);
  const [deactivateReason, setDeactivateReason] = useState("");
  const [mutatingBizId, setMutatingBizId] = useState<string | null>(null);

  const bizQuery = useQuery({
    queryKey: ["admin", "businesses"],
    queryFn: () => adminBusinesses(),
  });

  const usersQuery = useQuery({
    queryKey: ["admin", "users"],
    queryFn: () => adminUsers(),
  });

  async function handleDeactivate() {
    if (!deactivateTargetBiz) return;
    setMutatingBizId(deactivateTargetBiz.id);
    try {
      await adminSetBusinessLifecycle({
        data: {
          businessId: deactivateTargetBiz.id,
          action: "deactivate",
          reason: deactivateReason.trim() || undefined,
        },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "businesses"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "users"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "overview"] }),
      ]);
      toast.success(`${deactivateTargetBiz.name} deactivated. Records remain preserved.`);
      setDeactivateTargetBiz(null);
      setDeactivateReason("");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not deactivate shop."));
    } finally {
      setMutatingBizId(null);
    }
  }

  async function handleRestore(biz: AdminBusinessRow) {
    setMutatingBizId(biz.id);
    try {
      await adminSetBusinessLifecycle({
        data: { businessId: biz.id, action: "restore" },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "businesses"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "users"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "overview"] }),
      ]);
      toast.success(`${biz.name} restored to active status.`);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not restore shop."));
    } finally {
      setMutatingBizId(null);
    }
  }

  if (bizQuery.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Shops" backTo="/admin" />
        <ShopLoadingState label="Loading shops..." />
      </PageStage>
    );
  }

  if (bizQuery.isError) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Shops" backTo="/admin" />
        <PortalErrorState error={bizQuery.error} />
      </PageStage>
    );
  }

  const rows = (bizQuery.data?.businesses ?? []) as AdminBusinessRow[];
  const userOptions = (usersQuery.data?.users ?? []) as AdminUserOption[];

  const activeCount = rows.filter((r) => r.lifecycle_status !== "deactivated").length;
  const deactivatedCount = rows.filter((r) => r.lifecycle_status === "deactivated").length;

  const q = search.trim().toLowerCase();
  const filtered = rows.filter((s) => {
    if (filter === "active" && s.lifecycle_status === "deactivated") return false;
    if (filter === "deactivated" && s.lifecycle_status !== "deactivated") return false;
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      (s.city ?? s.address ?? "").toLowerCase().includes(q) ||
      (s.owner_name ?? "").toLowerCase().includes(q) ||
      (s.owner_email ?? "").toLowerCase().includes(q) ||
      s.plan.toLowerCase().includes(q)
    );
  });

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Shops"
        subtitle={`${activeCount} active · ${deactivatedCount} deactivated`}
        backTo="/admin"
        right={
          capabilities.canSetupShops ? (
            <button
              type="button"
              onClick={() => {
                setSetupTargetBiz(null);
                setSetupOpen(true);
              }}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
            >
              <Plus className="size-4" />
              <span>Set up shop</span>
            </button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex items-center gap-1 self-start rounded-lg bg-muted p-1">
          {(
            [
              { id: "active", label: `Active ${activeCount}` },
              { id: "deactivated", label: `Deactivated ${deactivatedCount}` },
              { id: "all", label: `All ${rows.length}` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={cn(
                "h-8 cursor-pointer whitespace-nowrap rounded-md px-3 text-xs font-semibold tabular-nums transition-colors",
                filter === tab.id
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="sm:w-72">
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Search shops, owners, or cities"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <PortalGuidanceCard
          icon={Store}
          title={
            rows.length === 0
              ? "No shops created yet"
              : filter === "deactivated" && deactivatedCount === 0
                ? "No deactivated shops"
                : "No matching shops"
          }
          description={
            rows.length === 0
              ? "Set up a shop on behalf of any registered user or wait for merchants to complete onboarding."
              : filter === "deactivated" && deactivatedCount === 0
                ? "Soft-deactivated shops will appear here with an option to restore them."
                : "Try switching status tabs or clearing your search filter."
          }
          actionLabel={
            rows.length === 0 ? "Set up shop" : search ? "Clear search" : "Show all shops"
          }
          onAction={() => {
            if (rows.length === 0) {
              setSetupTargetBiz(null);
              setSetupOpen(true);
            } else if (search) {
              setSearch("");
            } else {
              setFilter("all");
            }
          }}
        />
      ) : (
        <GroupCard>
          {filtered.map((s) => {
            const isDeactivated = s.lifecycle_status === "deactivated";
            const ownerLabel = s.owner_name || s.owner_email || "No owner";
            const locationLabel = s.city || s.address || s.country || "No location";
            const onboardingLabel = s.onboarding_completed ? "Setup complete" : "Setup pending";
            const statusLabel = formatLifecycleLabel(s);
            const toneClass = isDeactivated
              ? "text-muted-foreground"
              : s.status === "active"
                ? "text-emerald-700 dark:text-emerald-400"
                : s.status === "trialing"
                  ? "text-amber-700 dark:text-amber-400"
                  : s.status === "past_due" || s.status === "unpaid"
                    ? "text-red-600 dark:text-red-400"
                    : "text-muted-foreground";

            return (
              <div
                key={s.id}
                className="flex flex-col gap-3 border-b border-divider px-4 py-3.5 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <IconTile tone={isDeactivated ? "slate" : "blue"}>
                    <Store className="size-5" />
                  </IconTile>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="truncate text-[14.5px] font-bold text-foreground">
                        {s.name}
                      </span>
                      <span className={cn("text-xs font-semibold", toneClass)}>{statusLabel}</span>
                    </div>
                    <div className="truncate text-[12.5px] tabular-nums text-muted-foreground">
                      {[
                        ownerLabel,
                        locationLabel,
                        s.plan,
                        `${s.members} member${s.members === 1 ? "" : "s"}`,
                        onboardingLabel,
                      ].join(" · ")}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 pl-14 sm:pl-0">
                  {!isDeactivated ? (
                    <>
                      {capabilities.canSetupShops && (
                        <button
                          type="button"
                          onClick={() => {
                            setSetupTargetBiz(s);
                            setSetupOpen(true);
                          }}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted/60"
                        >
                          <Settings2 className="size-3.5" />
                          <span>{s.onboarding_completed ? "Configure" : "Finish setup"}</span>
                        </button>
                      )}
                      {capabilities.canTransferShopOwnership && (
                        <button
                          type="button"
                          onClick={() => setTransferTargetBiz(s)}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted/60"
                        >
                          <ArrowLeftRight className="size-3.5" />
                          <span>Transfer owner</span>
                        </button>
                      )}
                      {capabilities.canManageShopLifecycle && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeactivateReason("");
                            setDeactivateTargetBiz(s);
                          }}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-200 bg-card px-3 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="size-3.5" />
                          <span>Deactivate</span>
                        </button>
                      )}
                    </>
                  ) : capabilities.canManageShopLifecycle ? (
                    <button
                      type="button"
                      disabled={mutatingBizId === s.id}
                      onClick={() => handleRestore(s)}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-300 bg-card px-3 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 disabled:opacity-60 dark:border-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
                    >
                      <RotateCcw className="size-3.5" />
                      <span>{mutatingBizId === s.id ? "Restoring..." : "Restore"}</span>
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </GroupCard>
      )}

      {rows.length > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => navigate({ to: "/admin/users" })}
            className="text-xs font-semibold text-primary hover:underline"
          >
            Manage users & ownership
          </button>
        </div>
      )}

      <AdminBusinessSetupDialog
        open={setupOpen}
        onOpenChange={(open) => {
          setSetupOpen(open);
          if (!open) setSetupTargetBiz(null);
        }}
        users={userOptions}
        existingBusiness={setupTargetBiz}
      />

      <AdminTransferOwnershipDialog
        open={Boolean(transferTargetBiz)}
        onOpenChange={(open) => {
          if (!open) setTransferTargetBiz(null);
        }}
        business={transferTargetBiz}
        candidates={userOptions}
        previousOwnerUserId={transferTargetBiz?.owner_user_id ?? null}
        defaultPreviousOwnerAction="demote"
      />

      <Dialog
        open={Boolean(deactivateTargetBiz)}
        onOpenChange={(open) => {
          if (!open && mutatingBizId == null) setDeactivateTargetBiz(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Deactivate business</DialogTitle>
            <DialogDescription>
              {deactivateTargetBiz
                ? `Soft-deactivate ${deactivateTargetBiz.name}. All sales, inventory, and tax records stay preserved, while team members immediately lose workspace access until restored.`
                : "Soft-deactivate this business while preserving its records."}
            </DialogDescription>
          </DialogHeader>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-foreground">Reason (optional)</span>
            <input
              type="text"
              value={deactivateReason}
              onChange={(e) => setDeactivateReason(e.target.value)}
              placeholder="e.g. Requested closure or duplicate test shop"
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
            />
          </label>

          <DialogFooter>
            <button
              type="button"
              onClick={() => setDeactivateTargetBiz(null)}
              disabled={mutatingBizId != null}
              className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={mutatingBizId != null}
              onClick={handleDeactivate}
              className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {mutatingBizId ? "Deactivating..." : "Deactivate business"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageStage>
  );
}

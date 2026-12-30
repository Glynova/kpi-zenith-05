import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Globe2, Mail, MessageSquare, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { PortalErrorState, PortalGuidanceCard } from "@/components/portal-states";
import {
  BackHeader,
  GroupCard,
  IconTile,
  PageStage,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  computeDemoRequestCounts,
  DEMO_REQUEST_STATUSES,
  DEMO_REQUEST_STATUS_META,
  formatDemoPlanLabel,
  formatDemoSourceLabel,
  listPreviewDemoRequests,
  updatePreviewDemoRequest,
  type DemoRequestRecord,
  type DemoRequestStatus,
} from "@/lib/demo-requests";
import { adminDemoRequests, adminUpdateDemoRequest } from "@/lib/platform-admin.functions";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { useAdminSession } from "@/lib/use-admin-session";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/demo-requests")({
  component: AdminDemoRequestsPage,
});

function formatRequestTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function AdminDemoRequestsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { capabilities } = useAdminSession();
  const canEdit = capabilities.canOperate;
  const configured = isSupabaseConfigured();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | DemoRequestStatus>("all");
  const [editing, setEditing] = useState<DemoRequestRecord | null>(null);
  const [draftStatus, setDraftStatus] = useState<DemoRequestStatus>("new");
  const [draftNotes, setDraftNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const query = useQuery({
    queryKey: ["admin", "demo-requests"],
    queryFn: async () => {
      if (!configured) {
        const items = listPreviewDemoRequests();
        return {
          items,
          counts: computeDemoRequestCounts(items),
        };
      }
      return adminDemoRequests();
    },
  });

  const items = useMemo(() => query.data?.items ?? [], [query.data?.items]);
  const counts = query.data?.counts ?? computeDemoRequestCounts(items);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.email.toLowerCase().includes(q) ||
        item.sourcePage.toLowerCase().includes(q) ||
        formatDemoPlanLabel(item.selectedPlanSlug).toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q)
      );
    });
  }, [items, search, statusFilter]);

  function openEditor(item: DemoRequestRecord) {
    setEditing(item);
    setDraftStatus(item.status);
    setDraftNotes(item.notes ?? "");
  }

  async function handleSaveUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editing || !canEdit) return;
    setSaving(true);
    try {
      if (!configured) {
        updatePreviewDemoRequest({
          id: editing.id,
          status: draftStatus,
          notes: draftNotes,
        });
      } else {
        await adminUpdateDemoRequest({
          data: {
            id: editing.id,
            status: draftStatus,
            notes: draftNotes,
          },
        });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "demo-requests"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "overview"] }),
      ]);
      toast.success("Demo request updated.");
      setEditing(null);
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not update demo request."));
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickStatus(item: DemoRequestRecord, nextStatus: DemoRequestStatus) {
    if (!canEdit || item.status === nextStatus) return;
    try {
      if (!configured) {
        updatePreviewDemoRequest({
          id: item.id,
          status: nextStatus,
          notes: item.notes,
        });
      } else {
        await adminUpdateDemoRequest({
          data: {
            id: item.id,
            status: nextStatus,
            notes: item.notes,
          },
        });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "demo-requests"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "overview"] }),
      ]);
      toast.success(`Marked as ${DEMO_REQUEST_STATUS_META[nextStatus].label}.`);
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not update status."));
    }
  }

  if (query.isLoading && !query.data) {
    return (
      <PageStage size="wide">
        <BackHeader title="Demo requests" backTo="/admin" />
        <ShopLoadingState label="Loading demo requests..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="wide">
        <BackHeader title="Demo requests" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  return (
    <PageStage size="wide">
      <BackHeader
        title="Demo requests"
        backTo="/admin"
        right={
          <StatusPill tone={counts.newCount > 0 ? "amber" : "slate"}>
            {counts.newCount} new · {counts.total} total
          </StatusPill>
        }
      />

      {/* Filter pills + search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
          {(
            [
              { key: "all", label: `All (${counts.total})` },
              { key: "new", label: `New (${counts.newCount})` },
              { key: "scheduled", label: `Scheduled (${counts.scheduledCount})` },
              { key: "completed", label: `Completed (${counts.completedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={cn(
                "inline-flex h-9 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition",
                statusFilter === tab.key
                  ? "bg-pill-active text-pill-active-foreground"
                  : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="w-full sm:max-w-xs">
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder="Search email, plan, or notes..."
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <PortalGuidanceCard
          icon={CalendarClock}
          title={
            items.length === 0
              ? "No demo requests yet"
              : "No demo requests match the current filter"
          }
          actionLabel={items.length === 0 ? "Back to admin overview" : "Clear filters"}
          onAction={() => {
            if (items.length === 0) {
              navigate({ to: "/admin" });
            } else {
              setSearch("");
              setStatusFilter("all");
            }
          }}
        />
      ) : (
        <GroupCard>
          {filtered.map((item) => {
            const statusMeta = DEMO_REQUEST_STATUS_META[item.status];
            return (
              <div
                key={item.id}
                className="flex flex-col gap-3 border-b border-divider/80 px-4 py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="flex min-w-0 items-start gap-3.5">
                  <IconTile tone={statusMeta.tone}>
                    <Mail className="size-5" />
                  </IconTile>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-display text-[15px] font-bold text-foreground">
                        {item.email}
                      </span>
                      <StatusPill tone={statusMeta.tone}>{statusMeta.label}</StatusPill>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <CalendarClock className="size-3.5 shrink-0" />
                        {formatRequestTimestamp(item.createdAt)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Globe2 className="size-3.5 shrink-0" />
                        {formatDemoSourceLabel(item.sourcePage)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Sparkles className="size-3.5 shrink-0 text-primary" />
                        {formatDemoPlanLabel(item.selectedPlanSlug)}
                      </span>
                    </div>
                    {item.notes && (
                      <div className="flex items-start gap-1.5 pt-0.5 text-xs text-foreground/85">
                        <MessageSquare className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                        <span className="break-words">{item.notes}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                  {canEdit ? (
                    <>
                      <select
                        aria-label={`Status for ${item.email}`}
                        value={item.status}
                        onChange={(e) =>
                          handleQuickStatus(item, e.target.value as DemoRequestStatus)
                        }
                        className="h-9 cursor-pointer rounded-[10px] border border-border bg-input-bg px-2.5 text-xs font-semibold text-foreground focus:border-primary focus:outline-none"
                      >
                        {DEMO_REQUEST_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {DEMO_REQUEST_STATUS_META[st].label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => openEditor(item)}
                        className="inline-flex h-9 cursor-pointer items-center whitespace-nowrap rounded-[10px] border border-border bg-card px-3 text-xs font-semibold text-foreground transition hover:bg-muted/60"
                      >
                        {item.notes ? "Edit note" : "Add note"}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openEditor(item)}
                      className="inline-flex h-9 cursor-pointer items-center whitespace-nowrap rounded-[10px] border border-border bg-card px-3 text-xs font-semibold text-foreground transition hover:bg-muted/60"
                    >
                      Details
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </GroupCard>
      )}

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>{canEdit ? "Update demo request" : "Demo request details"}</DialogTitle>
          </DialogHeader>
          {editing && (
            <form onSubmit={handleSaveUpdate} className="space-y-4">
              <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs space-y-1">
                <div className="font-bold text-foreground text-sm break-all">{editing.email}</div>
                <div className="text-muted-foreground tabular-nums">
                  Submitted {formatRequestTimestamp(editing.createdAt)}
                </div>
                <div className="text-muted-foreground">
                  {formatDemoSourceLabel(editing.sourcePage)} ·{" "}
                  {formatDemoPlanLabel(editing.selectedPlanSlug)}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-foreground">Status</label>
                <div className="grid grid-cols-3 gap-2">
                  {DEMO_REQUEST_STATUSES.map((st) => {
                    const active = draftStatus === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={!canEdit}
                        onClick={() => setDraftStatus(st)}
                        className={cn(
                          "h-10 cursor-pointer rounded-[10px] border text-xs font-semibold transition disabled:cursor-default",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-foreground hover:bg-muted/60",
                        )}
                      >
                        {DEMO_REQUEST_STATUS_META[st].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="demo-request-notes"
                  className="text-sm font-semibold text-foreground"
                >
                  Staff notes
                </label>
                <textarea
                  id="demo-request-notes"
                  rows={4}
                  disabled={!canEdit}
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  placeholder="Add call date, owner name, or follow-up details..."
                  className="w-full rounded-[12px] border border-border bg-input-bg p-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none disabled:opacity-75"
                />
              </div>

              <DialogFooter className="gap-2 sm:gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="inline-flex h-10 cursor-pointer items-center justify-center rounded-[10px] border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted/60"
                >
                  {canEdit ? "Cancel" : "Close"}
                </button>
                {canEdit && (
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex h-10 cursor-pointer items-center justify-center rounded-[10px] bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
                  >
                    {saving ? "Saving..." : "Save update"}
                  </button>
                )}
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </PageStage>
  );
}

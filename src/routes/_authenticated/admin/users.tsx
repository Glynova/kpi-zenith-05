import { useState } from "react";
import { useNavigate, createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Trash2, Users } from "lucide-react";
import { toast } from "sonner";

import {
  AdminBusinessSetupDialog,
  type AdminUserOption,
} from "@/components/admin/admin-business-setup-dialog";
import { AdminTransferOwnershipDialog } from "@/components/admin/admin-transfer-ownership-dialog";
import { PortalErrorState, PortalGuidanceCard } from "@/components/portal-states";
import {
  BackHeader,
  FabPill,
  GroupCard,
  IconTile,
  InlineAddButton,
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
import { PLATFORM_ADMIN_ROLE_META, normalizePlatformAdminRole } from "@/lib/admin-roles";
import {
  adminDeleteUser,
  adminInspectUserDeletion,
  adminSetBusinessLifecycle,
  adminUsers,
  adminInviteMember,
} from "@/lib/platform-admin.functions";
import type { UserDeletionInspection } from "@/lib/platform-admin.server";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useAdminSession } from "@/lib/use-admin-session";

export const Route = createFileRoute("/_authenticated/admin/users")({
  component: AdminUsersPage,
});

type AdminUserRow = AdminUserOption & {
  is_platform_admin?: boolean;
  platform_admin_role?: string | null;
  created_at?: string;
  memberships?: Array<{
    business_id?: string;
    business_name?: string;
    business_status?: "active" | "deactivated";
    role?: string;
    status?: string;
  }>;
};

function AdminUsersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { capabilities } = useAdminSession();
  const [search, setSearch] = useState("");
  const [setupUserId, setSetupUserId] = useState<string | null>(null);

  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [memberEmail, setMemberEmail] = useState("");
  const [memberFullName, setMemberFullName] = useState("");
  const [memberRole, setMemberRole] = useState<"administrator" | "support" | "user">("user");
  const [inviting, setInviting] = useState(false);
  const [inviteResult, setInviteResult] = useState<{ email: string; inviteLink: string } | null>(
    null,
  );

  const [deleteDialogUser, setDeleteDialogUser] = useState<AdminUserRow | null>(null);
  const [inspection, setInspection] = useState<UserDeletionInspection | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deactivatingBizId, setDeactivatingBizId] = useState<string | null>(null);
  const [transferTargetBiz, setTransferTargetBiz] = useState<{
    id: string;
    name: string;
    owner_user_id?: string | null;
  } | null>(null);

  const query = useQuery({
    queryKey: ["admin", "users"],
    queryFn: () => adminUsers(),
  });

  async function runInspect(targetUserId: string) {
    setInspectLoading(true);
    setInspectError(null);
    try {
      const res = await adminInspectUserDeletion({ data: { targetUserId } });
      setInspection(res);
    } catch (err) {
      setInspectError(extractErrorMessage(err, "Could not inspect user memberships."));
      setInspection(null);
    } finally {
      setInspectLoading(false);
    }
  }

  function openDeleteDialog(u: AdminUserRow) {
    setDeleteDialogUser(u);
    setConfirmText("");
    setInspection(null);
    void runInspect(u.id);
  }

  async function handleDeactivateBlockingBusiness(businessId: string, businessName: string) {
    if (!deleteDialogUser) return;
    setDeactivatingBizId(businessId);
    try {
      await adminSetBusinessLifecycle({
        data: { businessId, action: "deactivate", reason: "Deactivated before owner deletion" },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "businesses"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "users"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "overview"] }),
      ]);
      toast.success(`${businessName} deactivated.`);
      await runInspect(deleteDialogUser.id);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not deactivate shop."));
    } finally {
      setDeactivatingBizId(null);
    }
  }

  async function handleConfirmDeleteUser() {
    if (!deleteDialogUser) return;
    setDeleting(true);
    try {
      await adminDeleteUser({ data: { targetUserId: deleteDialogUser.id } });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "users"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "businesses"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "overview"] }),
      ]);
      toast.success(`Deleted user ${deleteDialogUser.email || deleteDialogUser.id}.`);
      setDeleteDialogUser(null);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not delete user."));
    } finally {
      setDeleting(false);
    }
  }

  async function handleInviteMember(e: React.FormEvent) {
    e.preventDefault();
    const email = memberEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      toast.error("Enter a valid email address.");
      return;
    }
    setInviting(true);
    try {
      const res = await adminInviteMember({
        data: {
          email,
          fullName: memberFullName.trim() || undefined,
          role: memberRole,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
      setInviteResult({ email: res.email, inviteLink: res.inviteLink });
      toast.success(`Invite link generated for ${email}.`);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not invite member."));
    } finally {
      setInviting(false);
    }
  }

  if (query.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Users" backTo="/admin" />
        <ShopLoadingState label="Loading users..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Users" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  const users = (query.data?.users ?? []) as AdminUserRow[];
  const q = search.trim().toLowerCase();
  const filtered = users.filter((u) => {
    if (!q) return true;
    const name = (u.full_name ?? "").toLowerCase();
    const email = (u.email ?? "").toLowerCase();
    const shops = (u.memberships ?? []).map((m) => (m.business_name ?? "").toLowerCase()).join(" ");
    return name.includes(q) || email.includes(q) || shops.includes(q);
  });

  const expectedConfirmPhrase = deleteDialogUser?.email?.trim() || "DELETE";
  const confirmMatches = confirmText.trim().toLowerCase() === expectedConfirmPhrase.toLowerCase();

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Users"
        subtitle={`${users.length} registered account${users.length === 1 ? "" : "s"}`}
        backTo="/admin"
        right={
          capabilities.canInviteStandardUsers ? (
            <InlineAddButton
              label="Add member"
              onClick={() => {
                setMemberEmail("");
                setMemberFullName("");
                setMemberRole("user");
                setInviteResult(null);
                setAddMemberOpen(true);
              }}
            />
          ) : undefined
        }
      />
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="Search users by name, email, or shop"
      />

      {filtered.length === 0 ? (
        <PortalGuidanceCard
          icon={Users}
          title={users.length === 0 ? "No user profiles yet" : "No matching users"}
          description={
            users.length === 0
              ? "Registered shop owners and invited staff members appear here once created."
              : "Try clearing your search filter."
          }
          actionLabel={users.length === 0 ? "Add member" : "Clear search"}
          onAction={() =>
            users.length === 0
              ? (() => {
                  setMemberEmail("");
                  setMemberFullName("");
                  setMemberRole("user");
                  setInviteResult(null);
                  setAddMemberOpen(true);
                })()
              : setSearch("")
          }
        />
      ) : (
        <GroupCard>
          {filtered.map((u) => {
            const displayName = u.full_name?.trim() || u.email?.split("@")[0] || "Account";
            const activeMemberships = (u.memberships ?? []).filter(
              (m) => m.business_status !== "deactivated",
            );
            const membershipSummary =
              activeMemberships.length > 0
                ? activeMemberships
                    .slice(0, 2)
                    .map(
                      (m) =>
                        `${m.business_name ?? "Shop"} (${(m.role ?? "member").replace(/_/g, " ")})`,
                    )
                    .join(", ") +
                  (activeMemberships.length > 2 ? ` +${activeMemberships.length - 2} more` : "")
                : "No active shop";

            const metaParts = [u.email || "No email", membershipSummary];
            if (u.is_platform_admin) {
              const tier = normalizePlatformAdminRole(u.platform_admin_role, {
                hasAnySuperadmin: true,
              });
              metaParts.push(`Admin: ${PLATFORM_ADMIN_ROLE_META[tier].label}`);
            }

            return (
              <div
                key={u.id}
                className="flex flex-col gap-3 border-b border-divider px-4 py-3.5 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <IconTile tone="blue" rounded="full">
                    {displayName.slice(0, 2).toUpperCase()}
                  </IconTile>
                  <div className="min-w-0">
                    <div className="truncate text-[14.5px] font-bold text-foreground">
                      {displayName}
                    </div>
                    <div className="truncate text-[12.5px] text-muted-foreground">
                      {metaParts.join(" · ")}
                    </div>
                  </div>
                </div>

                {(capabilities.canSetupShops || capabilities.canDeleteUsers) && (
                  <div className="flex shrink-0 items-center gap-2 pl-14 sm:pl-0">
                    {capabilities.canSetupShops && (
                      <button
                        type="button"
                        onClick={() => setSetupUserId(u.id)}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted/60"
                      >
                        <Building2 className="size-3.5" />
                        <span>Set up shop</span>
                      </button>
                    )}
                    {capabilities.canDeleteUsers && (
                      <button
                        type="button"
                        onClick={() => openDeleteDialog(u)}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-200 bg-card px-3 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="size-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </GroupCard>
      )}

      {capabilities.canInviteStandardUsers && (
        <FabPill
          label="Add member"
          onClick={() => {
            setMemberEmail("");
            setMemberFullName("");
            setMemberRole("user");
            setInviteResult(null);
            setAddMemberOpen(true);
          }}
        />
      )}

      <AdminBusinessSetupDialog
        open={Boolean(setupUserId)}
        onOpenChange={(open) => {
          if (!open) setSetupUserId(null);
        }}
        users={users}
        initialTargetUserId={setupUserId}
      />

      <Dialog
        open={addMemberOpen}
        onOpenChange={(open) => {
          if (!open && !inviting) setAddMemberOpen(false);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add platform member</DialogTitle>
            <DialogDescription>
              Create an account or issue an invite link for administrators, support staff, or
              platform users.
            </DialogDescription>
          </DialogHeader>

          {inviteResult ? (
            <div className="space-y-4 py-2">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                Member account initialized for{" "}
                <span className="font-semibold">{inviteResult.email}</span>. Share the secure
                sign-in / invite link below:
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Invite link</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={inviteResult.inviteLink}
                    className="h-10 w-full rounded-lg border border-border bg-muted/50 px-3 text-xs font-mono text-foreground"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(inviteResult.inviteLink);
                      toast.success("Invite link copied to clipboard.");
                    }}
                    className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted/60"
                  >
                    Copy
                  </button>
                </div>
              </div>

              <DialogFooter className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setInviteResult(null);
                    setMemberEmail("");
                    setMemberFullName("");
                  }}
                  className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/60"
                >
                  Add another
                </button>
                <button
                  type="button"
                  onClick={() => setAddMemberOpen(false)}
                  className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  Done
                </button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={handleInviteMember} className="space-y-4">
              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-foreground">Email address</span>
                  <input
                    type="email"
                    required
                    value={memberEmail}
                    onChange={(e) => setMemberEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-foreground">Full name (optional)</span>
                  <input
                    type="text"
                    value={memberFullName}
                    onChange={(e) => setMemberFullName(e.target.value)}
                    placeholder="Jane Doe"
                    className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-foreground">Role</span>
                  <select
                    value={memberRole}
                    onChange={(e) =>
                      setMemberRole(e.target.value as "administrator" | "support" | "user")
                    }
                    className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm font-medium text-foreground"
                  >
                    <option value="user">User (Standard account)</option>
                    <option value="support">Support (Support staff)</option>
                    {capabilities.isSuperadmin && (
                      <option value="administrator">Administrator (Operations admin)</option>
                    )}
                  </select>
                  {capabilities.isSuperadmin && (
                    <span className="block pt-1 text-[11px] text-muted-foreground">
                      For Superadmin, Operations, or Read-only oversight invites, use{" "}
                      <button
                        type="button"
                        onClick={() => {
                          setAddMemberOpen(false);
                          void navigate({ to: "/admin/team" });
                        }}
                        className="font-semibold text-primary hover:underline"
                      >
                        Admin Team
                      </button>
                      .
                    </span>
                  )}
                </label>
              </div>

              <DialogFooter>
                <button
                  type="button"
                  onClick={() => setAddMemberOpen(false)}
                  disabled={inviting}
                  className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={inviting || !memberEmail.trim()}
                  className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {inviting ? "Generating..." : "Generate invite link"}
                </button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deleteDialogUser)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteDialogUser(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Delete user account</DialogTitle>
            <DialogDescription>
              {deleteDialogUser
                ? `Inspecting ownership and account access for ${deleteDialogUser.email || deleteDialogUser.full_name || deleteDialogUser.id}.`
                : "Inspecting account access."}
            </DialogDescription>
          </DialogHeader>

          {inspectLoading ? (
            <div className="space-y-2 py-2">
              <div className="h-10 animate-pulse rounded-lg bg-muted" />
              <div className="h-10 animate-pulse rounded-lg bg-muted" />
            </div>
          ) : inspectError ? (
            <div className="rounded-lg border border-red-200 bg-red-50/70 p-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
              {inspectError}
            </div>
          ) : inspection ? (
            <div className="space-y-4">
              {inspection.isSelf ? (
                <span
                  role="alert"
                  className="block rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300"
                >
                  You cannot delete the admin account you are currently signed into.
                </span>
              ) : inspection.isActivePlatformAdmin ? (
                <span
                  role="alert"
                  className="block rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300"
                >
                  Active Platform Admin. Remove platform admin access before deleting.
                </span>
              ) : inspection.blockingBusinesses.length > 0 ? (
                <div className="space-y-3">
                  <span className="block text-xs text-muted-foreground">
                    Sole active owner of{" "}
                    <span className="font-semibold tabular-nums text-foreground">
                      {inspection.blockingBusinesses.length}
                    </span>{" "}
                    active shop{inspection.blockingBusinesses.length === 1 ? "" : "s"}. Transfer
                    ownership or deactivate each shop first.
                  </span>

                  <div className="divide-y divide-border rounded-xl border border-border">
                    {inspection.blockingBusinesses.map((biz) => (
                      <div
                        key={biz.id}
                        className="flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-foreground">
                            {biz.name}
                          </div>
                          <div className="text-xs tabular-nums text-muted-foreground">
                            {biz.members} member{biz.members === 1 ? "" : "s"} · Active
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setTransferTargetBiz({
                                id: biz.id,
                                name: biz.name,
                                owner_user_id: deleteDialogUser?.id ?? null,
                              })
                            }
                            className="inline-flex h-9 cursor-pointer items-center whitespace-nowrap rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted/60"
                          >
                            Transfer owner
                          </button>
                          <button
                            type="button"
                            disabled={deactivatingBizId === biz.id}
                            onClick={() => handleDeactivateBlockingBusiness(biz.id, biz.name)}
                            className="inline-flex h-9 cursor-pointer items-center whitespace-nowrap rounded-lg border border-amber-300 bg-card px-3 text-xs font-semibold text-amber-700 hover:bg-amber-50 disabled:opacity-60 dark:border-amber-800 dark:text-amber-300 dark:hover:bg-amber-950/40"
                          >
                            {deactivatingBizId === biz.id ? "Deactivating..." : "Deactivate shop"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {inspection.memberships.length > 0 && (
                    <div className="rounded-xl border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">Memberships to unlink: </span>
                      {inspection.memberships
                        .map(
                          (m) =>
                            `${m.businessName} (${m.role.replace(/_/g, " ")}${m.businessLifecycle === "deactivated" ? ", deactivated" : ""})`,
                        )
                        .join(" · ")}
                    </div>
                  )}

                  <span className="block text-xs text-muted-foreground">
                    Removes login credentials and user profile while keeping historical sales and
                    audit records.
                  </span>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-foreground">
                      Type{" "}
                      <span className="font-mono font-semibold text-foreground">
                        {expectedConfirmPhrase}
                      </span>{" "}
                      to confirm deletion
                    </span>
                    <input
                      type="text"
                      value={confirmText}
                      onChange={(e) => setConfirmText(e.target.value)}
                      placeholder={expectedConfirmPhrase}
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                    />
                  </label>
                </div>
              )}
            </div>
          ) : null}

          <DialogFooter>
            <button
              type="button"
              onClick={() => setDeleteDialogUser(null)}
              disabled={deleting}
              className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/60"
            >
              Cancel
            </button>
            {inspection?.canDelete && (
              <button
                type="button"
                disabled={deleting || !confirmMatches}
                onClick={handleConfirmDeleteUser}
                className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? "Deleting..." : "Delete user"}
              </button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AdminTransferOwnershipDialog
        open={Boolean(transferTargetBiz)}
        onOpenChange={(open) => {
          if (!open) setTransferTargetBiz(null);
        }}
        business={transferTargetBiz}
        candidates={inspection?.transferCandidates ?? users}
        previousOwnerUserId={deleteDialogUser?.id ?? null}
        defaultPreviousOwnerAction="remove"
        onTransferred={() => {
          if (deleteDialogUser) void runInspect(deleteDialogUser.id);
        }}
      />
    </PageStage>
  );
}

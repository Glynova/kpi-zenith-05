import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
  Wand2,
  XCircle,
} from "lucide-react";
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  PLATFORM_ADMIN_ROLES,
  PLATFORM_ADMIN_ROLE_META,
  type PlatformAdminRole,
} from "@/lib/admin-roles";
import {
  adminTeamCreateInvite,
  adminTeamList,
  adminTeamPromoteUser,
  adminTeamRevokeInvite,
  adminTeamRevokeMember,
  adminTeamRotateInvite,
  adminTeamSetMemberPassword,
  adminTeamUpdateMember,
} from "@/lib/admin-team.functions";
import type {
  AdminCandidateUser,
  AdminTeamInviteRow,
  AdminTeamMemberRow,
} from "@/lib/admin-team.server";
import { buildAdminLoginUrl } from "@/lib/invite-links";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useAdminSession } from "@/lib/use-admin-session";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/team")({
  component: AdminTeamPage,
});

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function generateStrongAdminPassword(length = 16): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%*-_";
  const all = upper + lower + digits + symbols;
  const pick = (charset: string, byte: number) => charset[byte % charset.length];

  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);

  const chars = [
    pick(upper, bytes[0]),
    pick(lower, bytes[1]),
    pick(digits, bytes[2]),
    pick(symbols, bytes[3]),
  ];
  for (let i = 4; i < length; i++) {
    chars.push(pick(all, bytes[i]));
  }
  const shuffleBytes = new Uint8Array(chars.length);
  crypto.getRandomValues(shuffleBytes);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = shuffleBytes[i] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join("");
}

function AdminTeamPage() {
  const queryClient = useQueryClient();
  const { capabilities } = useAdminSession();
  const isSuperadmin = capabilities.canManageAdminTeam;
  const directLoginUrl = buildAdminLoginUrl();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"active" | "suspended" | "all">("active");

  // Add teammate modal (Invite by email / Promote existing user)
  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<"invite" | "promote">("invite");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteFullName, setInviteFullName] = useState("");
  const [inviteRole, setInviteRole] = useState<PlatformAdminRole>("operations");
  const [invitePassword, setInvitePassword] = useState("");
  const [showInvitePassword, setShowInvitePassword] = useState(false);
  const [addResult, setAddResult] = useState<
    | {
        kind: "activated";
        email: string;
        role: PlatformAdminRole;
        loginUrl: string;
        temporaryPassword?: string;
      }
    | {
        kind: "invite";
        email: string;
        role: PlatformAdminRole;
        inviteLink: string;
        reissued: boolean;
      }
    | null
  >(null);

  const [candidateSearch, setCandidateSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [promoteRole, setPromoteRole] = useState<PlatformAdminRole>("operations");
  const [promotePassword, setPromotePassword] = useState("");
  const [showPromotePassword, setShowPromotePassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<AdminTeamMemberRow | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<AdminTeamMemberRow | null>(null);
  const [memberPassword, setMemberPassword] = useState("");
  const [showMemberPassword, setShowMemberPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const query = useQuery({
    queryKey: ["admin", "team"],
    queryFn: () => adminTeamList(),
  });

  const members = useMemo(
    () => (query.data?.members ?? []) as AdminTeamMemberRow[],
    [query.data?.members],
  );
  const invites = useMemo(
    () => (query.data?.invites ?? []) as AdminTeamInviteRow[],
    [query.data?.invites],
  );
  const candidateUsers = useMemo(
    () => (query.data?.candidateUsers ?? []) as AdminCandidateUser[],
    [query.data?.candidateUsers],
  );

  const activeCount = members.filter((m) => m.status === "active").length;
  const superadminCount = members.filter(
    (m) => m.status === "active" && m.role === "superadmin",
  ).length;
  const operationsCount = members.filter(
    (m) => m.status === "active" && m.role === "operations",
  ).length;
  const readonlyCount = members.filter(
    (m) => m.status === "active" && m.role === "readonly",
  ).length;
  const suspendedCount = members.filter((m) => m.status === "suspended").length;
  const pendingInvites = invites.filter((i) => i.status === "pending");

  const q = search.trim().toLowerCase();
  const filteredMembers = useMemo(() => {
    return members.filter((m) => {
      if (statusFilter === "active" && m.status !== "active") return false;
      if (statusFilter === "suspended" && m.status !== "suspended") return false;
      if (!q) return true;
      return (
        (m.fullName ?? "").toLowerCase().includes(q) ||
        (m.email ?? "").toLowerCase().includes(q) ||
        PLATFORM_ADMIN_ROLE_META[m.role].label.toLowerCase().includes(q)
      );
    });
  }, [members, statusFilter, q]);

  const filteredInvites = useMemo(() => {
    if (!q) return pendingInvites;
    return pendingInvites.filter(
      (i) =>
        i.email.toLowerCase().includes(q) ||
        (i.fullName ?? "").toLowerCase().includes(q) ||
        PLATFORM_ADMIN_ROLE_META[i.role].label.toLowerCase().includes(q),
    );
  }, [pendingInvites, q]);

  const filteredCandidates = useMemo(() => {
    const cq = candidateSearch.trim().toLowerCase();
    if (!cq) return candidateUsers.slice(0, 50);
    return candidateUsers
      .filter(
        (u) =>
          (u.fullName ?? "").toLowerCase().includes(cq) ||
          (u.email ?? "").toLowerCase().includes(cq),
      )
      .slice(0, 50);
  }, [candidateUsers, candidateSearch]);

  async function refreshTeamQueries() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "team"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "users"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "session"] }),
    ]);
  }

  function clearSensitiveModalState() {
    setInvitePassword("");
    setShowInvitePassword(false);
    setPromotePassword("");
    setShowPromotePassword(false);
    setAddResult(null);
  }

  function closeAddModal() {
    clearSensitiveModalState();
    setAddOpen(false);
  }

  function openAddModal(mode: "invite" | "promote" = "invite") {
    setAddMode(mode);
    setInviteEmail("");
    setInviteFullName("");
    setInviteRole("operations");
    clearSensitiveModalState();
    setCandidateSearch("");
    setSelectedUserId(candidateUsers[0]?.id ?? "");
    setPromoteRole("operations");
    setAddOpen(true);
  }

  function openPasswordModal(member: AdminTeamMemberRow) {
    setPasswordTarget(member);
    setMemberPassword("");
    setShowMemberPassword(false);
  }

  function closePasswordModal() {
    setPasswordTarget(null);
    setMemberPassword("");
    setShowMemberPassword(false);
  }

  async function handleCreateInvite(e: React.FormEvent) {
    e.preventDefault();
    const email = inviteEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      toast.error("Enter a valid email address.");
      return;
    }
    if (invitePassword.length > 0) {
      if (!invitePassword.trim()) {
        toast.error("Password cannot be blank spaces.");
        return;
      }
      if (invitePassword.length < 8) {
        toast.error("Password must be at least 8 characters.");
        return;
      }
      if (invitePassword.length > 72) {
        toast.error("Password must be 72 characters or fewer.");
        return;
      }
    }

    const submittedPassword = invitePassword;
    setSubmitting(true);
    try {
      const res = await adminTeamCreateInvite({
        data: {
          email,
          fullName: inviteFullName.trim() || undefined,
          role: inviteRole,
          password: submittedPassword || undefined,
        },
      });
      await refreshTeamQueries();

      if (res.activatedImmediately) {
        setAddResult({
          kind: "activated",
          email: res.email,
          role: res.role,
          loginUrl: res.loginUrl,
          temporaryPassword: submittedPassword,
        });
        setInvitePassword("");
        setShowInvitePassword(false);
        toast.success(
          `${res.email} is now active as ${PLATFORM_ADMIN_ROLE_META[res.role].label}. They can sign in at ${res.loginUrl}.`,
        );
      } else {
        setAddResult({
          kind: "invite",
          email: res.email,
          role: res.role,
          inviteLink: res.inviteLink ?? "",
          reissued: res.reissued,
        });
        toast.success(
          res.reissued
            ? `Updated invite link for ${res.email}.`
            : `Invite created for ${res.email}.`,
        );
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not create admin invite."));
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePromoteUser(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedUserId) {
      toast.error("Select a registered account to promote.");
      return;
    }
    if (promotePassword.length > 0) {
      if (!promotePassword.trim()) {
        toast.error("Password cannot be blank spaces.");
        return;
      }
      if (promotePassword.length < 8) {
        toast.error("Password must be at least 8 characters.");
        return;
      }
      if (promotePassword.length > 72) {
        toast.error("Password must be 72 characters or fewer.");
        return;
      }
    }
    setSubmitting(true);
    try {
      const res = await adminTeamPromoteUser({
        data: {
          targetUserId: selectedUserId,
          role: promoteRole,
          password: promotePassword || undefined,
        },
      });
      await refreshTeamQueries();
      toast.success(
        res.passwordUpdated
          ? `${res.email} added as ${PLATFORM_ADMIN_ROLE_META[res.role].label} with an updated password. They can sign in at ${res.loginUrl || directLoginUrl}.`
          : `${res.email} added as ${PLATFORM_ADMIN_ROLE_META[res.role].label}. They can sign in directly at ${res.loginUrl || directLoginUrl}.`,
      );
      closeAddModal();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not grant admin access."));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveMemberPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordTarget) return;
    if (!memberPassword.trim()) {
      toast.error("Password cannot be blank spaces.");
      return;
    }
    if (memberPassword.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }
    if (memberPassword.length > 72) {
      toast.error("Password must be 72 characters or fewer.");
      return;
    }

    setSavingPassword(true);
    try {
      const res = await adminTeamSetMemberPassword({
        data: {
          targetUserId: passwordTarget.userId,
          password: memberPassword,
        },
      });
      await refreshTeamQueries();
      toast.success(
        `Updated password for ${res.email || passwordTarget.fullName || "teammate"}. They can sign in at ${res.loginUrl || directLoginUrl}.`,
      );
      closePasswordModal();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update teammate password."));
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleRoleChange(member: AdminTeamMemberRow, role: PlatformAdminRole) {
    if (member.role === role) return;
    setBusyMemberId(member.userId);
    try {
      await adminTeamUpdateMember({
        data: { targetUserId: member.userId, role },
      });
      await refreshTeamQueries();
      toast.success(
        `Updated ${member.fullName || member.email || "member"} to ${PLATFORM_ADMIN_ROLE_META[role].label}.`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update member role."));
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleToggleStatus(member: AdminTeamMemberRow) {
    const nextStatus = member.status === "active" ? "suspended" : "active";
    setBusyMemberId(member.userId);
    try {
      await adminTeamUpdateMember({
        data: { targetUserId: member.userId, status: nextStatus },
      });
      await refreshTeamQueries();
      toast.success(
        nextStatus === "suspended"
          ? `Suspended admin access for ${member.fullName || member.email}.`
          : `Restored admin access for ${member.fullName || member.email}.`,
      );
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update member status."));
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget) return;
    setBusyMemberId(revokeTarget.userId);
    try {
      await adminTeamRevokeMember({ data: { targetUserId: revokeTarget.userId } });
      await refreshTeamQueries();
      toast.success(`Removed ${revokeTarget.email || revokeTarget.fullName} from Admin Team.`);
      setRevokeTarget(null);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not remove admin teammate."));
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleRotateInvite(inv: AdminTeamInviteRow) {
    setBusyInviteId(inv.id);
    try {
      const res = await adminTeamRotateInvite({ data: { inviteId: inv.id } });
      await refreshTeamQueries();
      clearSensitiveModalState();
      setAddResult({
        kind: "invite",
        email: res.email,
        role: res.role,
        inviteLink: res.inviteLink,
        reissued: true,
      });
      setAddMode("invite");
      setAddOpen(true);
      toast.success(`Generated fresh invite link for ${res.email}.`);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not rotate invite link."));
    } finally {
      setBusyInviteId(null);
    }
  }

  async function handleRevokeInvite(inv: AdminTeamInviteRow) {
    setBusyInviteId(inv.id);
    try {
      await adminTeamRevokeInvite({ data: { inviteId: inv.id } });
      await refreshTeamQueries();
      toast.success(`Revoked invite for ${inv.email}.`);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not revoke invite."));
    } finally {
      setBusyInviteId(null);
    }
  }

  if (query.isLoading) {
    return (
      <PageStage size="wide">
        <BackHeader title="Admin Team" backTo="/admin" />
        <ShopLoadingState label="Loading admin team..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="wide">
        <BackHeader title="Admin Team" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  return (
    <PageStage size="wide">
      <BackHeader
        title="Admin Team"
        subtitle="Manage who oversees the Admin Portal, their role tiers, and pending invitations."
        backTo="/admin"
        right={
          isSuperadmin ? (
            <button
              type="button"
              onClick={() => openAddModal("invite")}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
            >
              <UserPlus className="size-4" />
              <span>Add teammate</span>
            </button>
          ) : (
            <StatusPill tone="slate">
              <Lock className="size-3" />
              Superadmin manages team
            </StatusPill>
          )
        }
      />

      {!isSuperadmin && (
        <div className="flex items-start gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            You have{" "}
            <strong className="font-semibold text-foreground">
              {PLATFORM_ADMIN_ROLE_META[capabilities.role].label}
            </strong>{" "}
            access. Only a Superadmin can invite teammates, change admin tiers, suspend accounts, or
            revoke access.
          </span>
        </div>
      )}

      {/* Flat KPI Summary Strip */}
      <dl className="grid grid-cols-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3.5">
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Active team
          </dt>
          <dd className="mt-1 font-display text-2xl font-extrabold tabular-nums text-foreground">
            {activeCount}
          </dd>
        </div>
        <div className="px-4 py-3.5">
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Superadmins
          </dt>
          <dd className="mt-1 font-display text-2xl font-extrabold tabular-nums text-primary">
            {superadminCount}
          </dd>
        </div>
        <div className="px-4 py-3.5">
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Ops / Read-only
          </dt>
          <dd className="mt-1 font-display text-2xl font-extrabold tabular-nums text-foreground">
            {operationsCount} / {readonlyCount}
          </dd>
        </div>
        <div className="px-4 py-3.5">
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Pending invites
          </dt>
          <dd className="mt-1 font-display text-2xl font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
            {pendingInvites.length}
          </dd>
        </div>
      </dl>

      {/* Tier guide strip */}
      <div className="grid gap-3 md:grid-cols-3">
        {PLATFORM_ADMIN_ROLES.map((tier) => {
          const meta = PLATFORM_ADMIN_ROLE_META[tier];
          return (
            <div key={tier} className="rounded-xl border border-border bg-card px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-foreground">{meta.label}</span>
                <StatusPill tone={meta.tone}>{meta.shortLabel}</StatusPill>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                {meta.description}
              </p>
            </div>
          );
        })}
      </div>

      {/* Filters & search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex items-center gap-1 self-start rounded-lg bg-muted p-1">
          {(
            [
              { id: "active", label: `Active ${activeCount}` },
              { id: "suspended", label: `Suspended ${suspendedCount}` },
              { id: "all", label: `All ${members.length}` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={cn(
                "h-8 cursor-pointer whitespace-nowrap rounded-md px-3 text-xs font-semibold tabular-nums transition-colors",
                statusFilter === tab.id
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="sm:w-72">
          <SearchField value={search} onChange={setSearch} placeholder="Search team or invites" />
        </div>
      </div>

      {/* Team Members Roster */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
            Team roster
          </h2>
          <span className="text-xs tabular-nums text-muted-foreground">
            {filteredMembers.length} member{filteredMembers.length === 1 ? "" : "s"}
          </span>
        </div>

        {filteredMembers.length === 0 ? (
          <PortalGuidanceCard
            icon={ShieldCheck}
            title={members.length === 0 ? "No admin members yet" : "No matching admin members"}
            description={
              statusFilter === "suspended" && suspendedCount === 0
                ? "Suspended admin teammates will appear here."
                : "Try clearing your search or switching status filters."
            }
            actionLabel={search ? "Clear search" : isSuperadmin ? "Add teammate" : "Show all"}
            onAction={() => {
              if (search) setSearch("");
              else if (isSuperadmin && statusFilter !== "suspended") openAddModal("invite");
              else setStatusFilter("all");
            }}
          />
        ) : (
          <GroupCard>
            {filteredMembers.map((m) => {
              const displayName = m.fullName?.trim() || m.email?.split("@")[0] || "Admin";
              const roleMeta = PLATFORM_ADMIN_ROLE_META[m.role];
              const isBusy = busyMemberId === m.userId;
              const isLastSuperadmin =
                m.status === "active" && m.role === "superadmin" && superadminCount <= 1;

              return (
                <div
                  key={m.userId}
                  className="flex flex-col gap-3 border-b border-divider px-4 py-3.5 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <IconTile tone={m.status === "active" ? "blue" : "slate"} rounded="full">
                      {displayName.slice(0, 2).toUpperCase()}
                    </IconTile>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[14.5px] font-bold text-foreground">
                          {displayName}
                        </span>
                        {m.isSelf && <StatusPill tone="green">You</StatusPill>}
                        {m.status === "suspended" && (
                          <StatusPill tone="amber">Suspended</StatusPill>
                        )}
                      </div>
                      <div className="truncate text-[12.5px] tabular-nums text-muted-foreground">
                        {[m.email || "No email", `Added ${formatShortDate(m.createdAt)}`].join(
                          " · ",
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 pl-14 sm:pl-0">
                    {isSuperadmin ? (
                      <>
                        <select
                          aria-label={`Role for ${displayName}`}
                          value={m.role}
                          disabled={isBusy || (isLastSuperadmin && m.role === "superadmin")}
                          onChange={(e) =>
                            void handleRoleChange(m, e.target.value as PlatformAdminRole)
                          }
                          className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs font-semibold text-foreground disabled:opacity-60"
                        >
                          {PLATFORM_ADMIN_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {PLATFORM_ADMIN_ROLE_META[r].label}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openPasswordModal(m)}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted/60 disabled:opacity-50"
                        >
                          <KeyRound className="size-3.5" />
                          <span>Set password</span>
                        </button>

                        {!m.isSelf && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy || isLastSuperadmin}
                              onClick={() => void handleToggleStatus(m)}
                              className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted/60 disabled:opacity-50"
                            >
                              {m.status === "active" ? (
                                <>
                                  <UserX className="size-3.5" />
                                  <span>Suspend</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="size-3.5" />
                                  <span>Restore</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={isBusy || isLastSuperadmin}
                              onClick={() => setRevokeTarget(m)}
                              className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-200 bg-card px-3 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                            >
                              <XCircle className="size-3.5" />
                              <span>Revoke</span>
                            </button>
                          </>
                        )}
                      </>
                    ) : (
                      <StatusPill tone={roleMeta.tone}>{roleMeta.label}</StatusPill>
                    )}
                  </div>
                </div>
              );
            })}
          </GroupCard>
        )}
      </section>

      {/* Pending Email Invitations */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
            Pending email invites
          </h2>
          <span className="text-xs tabular-nums text-muted-foreground">
            {filteredInvites.length} pending
          </span>
        </div>

        {filteredInvites.length === 0 ? (
          <div className="rounded-xl border border-border bg-card px-4 py-5 text-center text-xs text-muted-foreground">
            No pending admin team invitations.{" "}
            {isSuperadmin && (
              <button
                type="button"
                onClick={() => openAddModal("invite")}
                className="font-semibold text-primary hover:underline"
              >
                Invite a teammate by email
              </button>
            )}
          </div>
        ) : (
          <GroupCard>
            {filteredInvites.map((inv) => {
              const roleMeta = PLATFORM_ADMIN_ROLE_META[inv.role];
              const isBusy = busyInviteId === inv.id;
              return (
                <div
                  key={inv.id}
                  className="flex flex-col gap-3 border-b border-divider px-4 py-3.5 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <IconTile tone="amber" rounded="full">
                      <Mail className="size-4" />
                    </IconTile>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[14px] font-bold text-foreground">
                          {inv.fullName ? `${inv.fullName} (${inv.email})` : inv.email}
                        </span>
                        <StatusPill tone={roleMeta.tone}>{roleMeta.label}</StatusPill>
                      </div>
                      <div className="truncate text-xs tabular-nums text-muted-foreground">
                        Expires {formatShortDate(inv.expiresAt)}
                      </div>
                    </div>
                  </div>

                  {isSuperadmin && (
                    <div className="flex shrink-0 items-center gap-2 pl-14 sm:pl-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRotateInvite(inv)}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted/60 disabled:opacity-50"
                      >
                        <RefreshCw className="size-3.5" />
                        <span>New link</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRevokeInvite(inv)}
                        className="inline-flex h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-200 bg-card px-3 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <XCircle className="size-3.5" />
                        <span>Revoke</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </GroupCard>
        )}
      </section>

      {/* Add Admin Teammate Dialog (Invite by Email | Promote Existing User) */}
      <Dialog
        open={addOpen}
        onOpenChange={(open) => {
          if (!open && !submitting) closeAddModal();
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add Admin Portal teammate</DialogTitle>
            <DialogDescription>
              Invite someone by email (with an optional password for instant login) or grant Admin
              Portal access to an existing registered account.
            </DialogDescription>
          </DialogHeader>

          {/* Mode tabs */}
          <div className="grid grid-cols-2 rounded-lg bg-muted p-1">
            <button
              type="button"
              onClick={() => {
                setAddMode("invite");
                clearSensitiveModalState();
              }}
              className={cn(
                "h-9 cursor-pointer rounded-md text-xs font-semibold transition-colors",
                addMode === "invite"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Invite by email
            </button>
            <button
              type="button"
              onClick={() => {
                setAddMode("promote");
                clearSensitiveModalState();
              }}
              className={cn(
                "h-9 cursor-pointer rounded-md text-xs font-semibold transition-colors",
                addMode === "promote"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Promote existing user
            </button>
          </div>

          {addMode === "invite" ? (
            addResult?.kind === "activated" ? (
              <div className="space-y-4 py-1">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                  <span className="font-semibold">{addResult.email}</span> is now active as{" "}
                  <span className="font-semibold">
                    {PLATFORM_ADMIN_ROLE_META[addResult.role].label}
                  </span>
                  . Share their Daraven Admin Portal sign-in link and password securely:
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Daraven Admin Login
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={addResult.loginUrl}
                      className="h-10 w-full rounded-lg border border-border bg-muted/50 px-3 font-mono text-xs text-foreground"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(addResult.loginUrl);
                        toast.success("Admin login link copied.");
                      }}
                      className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-muted/60"
                    >
                      <Copy className="size-3.5" />
                      <span>Copy URL</span>
                    </button>
                  </div>

                  {addResult.temporaryPassword && (
                    <button
                      type="button"
                      onClick={() => {
                        const details = [
                          `Daraven Admin Login: ${addResult.loginUrl}`,
                          `Email: ${addResult.email}`,
                          `Password: ${addResult.temporaryPassword}`,
                        ].join("\n");
                        void navigator.clipboard.writeText(details);
                        toast.success("Login details copied to clipboard.");
                      }}
                      className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted/60"
                    >
                      <Copy className="size-3.5" />
                      <span>Copy login details (URL, email &amp; password)</span>
                    </button>
                  )}
                </div>

                <DialogFooter className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      clearSensitiveModalState();
                      setInviteEmail("");
                      setInviteFullName("");
                    }}
                    className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/60"
                  >
                    Add another
                  </button>
                  <button
                    type="button"
                    onClick={closeAddModal}
                    className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    Done
                  </button>
                </DialogFooter>
              </div>
            ) : addResult?.kind === "invite" ? (
              <div className="space-y-4 py-1">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
                  Admin invite ready for <span className="font-semibold">{addResult.email}</span> (
                  {PLATFORM_ADMIN_ROLE_META[addResult.role].label}). Share this single-use link:
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Admin invitation link
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={addResult.inviteLink}
                      className="h-10 w-full rounded-lg border border-border bg-muted/50 px-3 font-mono text-xs text-foreground"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(addResult.inviteLink);
                        toast.success("Admin invite link copied to clipboard.");
                      }}
                      className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-muted/60"
                    >
                      <Copy className="size-3.5" />
                      <span>Copy</span>
                    </button>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
                    <span>
                      Opens directly on Daraven. If this invite link is not published to{" "}
                      <span className="font-medium text-foreground">daraven.com</span> yet or your
                      teammate already has an account, grant access via{" "}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAddMode("promote");
                        clearSensitiveModalState();
                      }}
                      className="font-semibold text-primary hover:underline"
                    >
                      Promote existing user
                    </button>
                    <span> and share direct sign-in:</span>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={directLoginUrl}
                        className="h-8 w-full rounded-md border border-border bg-background px-2.5 font-mono text-[11px] text-foreground"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(directLoginUrl);
                          toast.success("Admin sign-in link copied.");
                        }}
                        className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-border bg-card px-2.5 text-[11px] font-semibold text-foreground hover:bg-muted/60"
                      >
                        <Copy className="size-3" />
                        <span>Copy</span>
                      </button>
                    </div>
                  </div>
                </div>

                <DialogFooter className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      clearSensitiveModalState();
                      setInviteEmail("");
                      setInviteFullName("");
                    }}
                    className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/60"
                  >
                    Invite another
                  </button>
                  <button
                    type="button"
                    onClick={closeAddModal}
                    className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    Done
                  </button>
                </DialogFooter>
              </div>
            ) : (
              <form onSubmit={handleCreateInvite} className="space-y-4">
                <div className="space-y-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-foreground">Work email</span>
                    <input
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="teammate@daraven.com"
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-foreground">
                      Full name (optional)
                    </span>
                    <input
                      type="text"
                      value={inviteFullName}
                      onChange={(e) => setInviteFullName(e.target.value)}
                      placeholder="Alex Reyes"
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-foreground">Admin role tier</span>
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as PlatformAdminRole)}
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm font-medium text-foreground"
                    >
                      {PLATFORM_ADMIN_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {PLATFORM_ADMIN_ROLE_META[r].label}
                        </option>
                      ))}
                    </select>
                    <span className="block pt-1 text-[11px] leading-relaxed text-muted-foreground">
                      {PLATFORM_ADMIN_ROLE_META[inviteRole].description}
                    </span>
                  </label>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-foreground">
                        Password (optional — activate immediately)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setInvitePassword(generateStrongAdminPassword());
                          setShowInvitePassword(true);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                      >
                        <Wand2 className="size-3" />
                        <span>Generate</span>
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showInvitePassword ? "text" : "password"}
                        autoComplete="new-password"
                        value={invitePassword}
                        onChange={(e) => setInvitePassword(e.target.value)}
                        placeholder="Leave blank to generate an invite link"
                        className="h-10 w-full rounded-lg border border-border bg-background pl-3 pr-10 text-sm text-foreground"
                      />
                      <button
                        type="button"
                        aria-label={showInvitePassword ? "Hide password" : "Show password"}
                        onClick={() => setShowInvitePassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
                      >
                        {showInvitePassword ? (
                          <EyeOff className="size-4" />
                        ) : (
                          <Eye className="size-4" />
                        )}
                      </button>
                    </div>
                    <span className="block text-[11px] leading-relaxed text-muted-foreground">
                      Set a password (8+ chars) so this teammate can sign in immediately at{" "}
                      <span className="font-medium text-foreground">daraven.com/admin/login</span>,
                      or leave blank to generate an invite link.
                    </span>
                  </div>
                </div>

                <DialogFooter>
                  <button
                    type="button"
                    onClick={closeAddModal}
                    disabled={submitting}
                    className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/60"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !inviteEmail.trim()}
                    className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {submitting
                      ? invitePassword
                        ? "Activating..."
                        : "Generating..."
                      : invitePassword
                        ? "Create & activate teammate"
                        : "Generate invite link"}
                  </button>
                </DialogFooter>
              </form>
            )
          ) : (
            <form onSubmit={handlePromoteUser} className="space-y-4">
              {candidateUsers.length === 0 ? (
                <div className="rounded-xl border border-border bg-muted/40 p-4 text-center text-xs text-muted-foreground">
                  Every registered account with an email is already on the Admin Team. Use{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setAddMode("invite");
                      clearSensitiveModalState();
                    }}
                    className="font-semibold text-primary hover:underline"
                  >
                    Invite by email
                  </button>{" "}
                  to onboard someone new.
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-foreground">Filter accounts</span>
                    <input
                      type="text"
                      value={candidateSearch}
                      onChange={(e) => setCandidateSearch(e.target.value)}
                      placeholder="Search by name or email..."
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-foreground">Registered user</span>
                    <select
                      value={selectedUserId}
                      onChange={(e) => setSelectedUserId(e.target.value)}
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm font-medium text-foreground"
                    >
                      {filteredCandidates.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName ? `${u.fullName} (${u.email})` : u.email}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-foreground">Admin role tier</span>
                    <select
                      value={promoteRole}
                      onChange={(e) => setPromoteRole(e.target.value as PlatformAdminRole)}
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm font-medium text-foreground"
                    >
                      {PLATFORM_ADMIN_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {PLATFORM_ADMIN_ROLE_META[r].label}
                        </option>
                      ))}
                    </select>
                    <span className="block pt-1 text-[11px] leading-relaxed text-muted-foreground">
                      {PLATFORM_ADMIN_ROLE_META[promoteRole].description}
                    </span>
                  </label>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-foreground">
                        Set new password (optional)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPromotePassword(generateStrongAdminPassword());
                          setShowPromotePassword(true);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                      >
                        <Wand2 className="size-3" />
                        <span>Generate</span>
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showPromotePassword ? "text" : "password"}
                        autoComplete="new-password"
                        value={promotePassword}
                        onChange={(e) => setPromotePassword(e.target.value)}
                        placeholder="Keep current password if left blank"
                        className="h-10 w-full rounded-lg border border-border bg-background pl-3 pr-10 text-sm text-foreground"
                      />
                      <button
                        type="button"
                        aria-label={showPromotePassword ? "Hide password" : "Show password"}
                        onClick={() => setShowPromotePassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
                      >
                        {showPromotePassword ? (
                          <EyeOff className="size-4" />
                        ) : (
                          <Eye className="size-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="rounded-lg border border-border bg-muted/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
                    <span>After granting access, your teammate signs in directly at:</span>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={directLoginUrl}
                        className="h-8 w-full rounded-md border border-border bg-background px-2.5 font-mono text-[11px] text-foreground"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(directLoginUrl);
                          toast.success("Admin sign-in link copied.");
                        }}
                        className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-border bg-card px-2.5 text-[11px] font-semibold text-foreground hover:bg-muted/60"
                      >
                        <Copy className="size-3" />
                        <span>Copy</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <DialogFooter>
                <button
                  type="button"
                  onClick={closeAddModal}
                  disabled={submitting}
                  className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/60"
                >
                  Cancel
                </button>
                {candidateUsers.length > 0 && (
                  <button
                    type="submit"
                    disabled={submitting || !selectedUserId}
                    className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {submitting ? "Granting access..." : "Grant admin access"}
                  </button>
                )}
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Set / Reset Teammate Password Dialog */}
      <Dialog
        open={Boolean(passwordTarget)}
        onOpenChange={(open) => {
          if (!open && !savingPassword) closePasswordModal();
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Set teammate password</DialogTitle>
            <DialogDescription>
              {passwordTarget
                ? `Set or reset the Daraven Admin Portal password for ${passwordTarget.fullName || passwordTarget.email || "this teammate"}.`
                : "Set or reset the teammate password."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveMemberPassword} className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground">New password</span>
                <button
                  type="button"
                  onClick={() => {
                    setMemberPassword(generateStrongAdminPassword());
                    setShowMemberPassword(true);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                >
                  <Wand2 className="size-3" />
                  <span>Generate strong password</span>
                </button>
              </div>
              <div className="relative">
                <input
                  type={showMemberPassword ? "text" : "password"}
                  required
                  minLength={8}
                  maxLength={72}
                  autoComplete="new-password"
                  value={memberPassword}
                  onChange={(e) => setMemberPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="h-10 w-full rounded-lg border border-border bg-background pl-3 pr-10 text-sm text-foreground"
                />
                <button
                  type="button"
                  aria-label={showMemberPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowMemberPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
                >
                  {showMemberPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <span className="block text-[11px] text-muted-foreground">
                Teammates sign in with their email and this password at{" "}
                <span className="font-mono text-foreground">{directLoginUrl}</span>.
              </span>
            </div>

            {memberPassword.length >= 8 && passwordTarget?.email && (
              <button
                type="button"
                onClick={() => {
                  const details = [
                    `Daraven Admin Login: ${directLoginUrl}`,
                    `Email: ${passwordTarget.email}`,
                    `Password: ${memberPassword}`,
                  ].join("\n");
                  void navigator.clipboard.writeText(details);
                  toast.success("Login details copied to clipboard.");
                }}
                className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted/60"
              >
                <Copy className="size-3.5" />
                <span>Copy login details before saving</span>
              </button>
            )}

            <DialogFooter>
              <button
                type="button"
                onClick={closePasswordModal}
                disabled={savingPassword}
                className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPassword || memberPassword.length < 8}
                className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {savingPassword ? "Updating..." : "Save password"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Confirm Revoke Dialog */}
      <Dialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => {
          if (!open && !busyMemberId) setRevokeTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Revoke Admin Portal access</DialogTitle>
            <DialogDescription>
              {revokeTarget
                ? `Remove ${revokeTarget.fullName || revokeTarget.email || "this teammate"} from the Admin Team and platform allowlist. Their standard user account will remain intact.`
                : "Remove Admin Portal access."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setRevokeTarget(null)}
              disabled={Boolean(busyMemberId)}
              className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/60"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmRevoke()}
              disabled={Boolean(busyMemberId)}
              className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {busyMemberId ? "Revoking..." : "Revoke access"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageStage>
  );
}

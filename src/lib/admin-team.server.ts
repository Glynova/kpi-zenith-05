/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  getAdminCapabilities,
  normalizePlatformAdminRole,
  type AdminCapabilities,
  type PlatformAdminRole,
  type PlatformAdminStatus,
} from "@/lib/admin-roles";
import { readServerEnv, readServerSupabaseEnv } from "@/lib/env";
import {
  APP_URL,
  buildAdminInviteUrl,
  buildAdminLoginUrl,
  resolveDaravenAdminOrigin,
} from "@/lib/invite-links";
import { hashInviteToken, isInviteToken, validateInvite } from "@/lib/invite-validation";
import type { Database, Json } from "@/integrations/supabase/types";

export type AdminClient = any;

export interface ResolvedPlatformAdminAccess {
  userId: string;
  role: PlatformAdminRole;
  rawRole: string;
  capabilities: AdminCapabilities;
}

export interface AdminTeamMemberRow {
  userId: string;
  email: string | null;
  fullName: string | null;
  role: PlatformAdminRole;
  status: PlatformAdminStatus;
  createdAt: string;
  updatedAt: string;
  isSelf: boolean;
}

export interface AdminTeamInviteRow {
  id: string;
  email: string;
  fullName: string | null;
  role: PlatformAdminRole;
  status: "pending" | "accepted" | "revoked" | "expired";
  expiresAt: string;
  createdAt: string;
  invitedBy: string | null;
}

export interface AdminCandidateUser {
  id: string;
  email: string | null;
  fullName: string | null;
}

export interface AdminTeamAuditRow {
  id: string;
  userId: string | null;
  email: string | null;
  action: string;
  success: boolean;
  detail: Json | null;
  createdAt: string;
}

const ROLE_OVERRIDES_SETTINGS_KEY = "platform_admin_roles";
const INVITES_FALLBACK_SETTINGS_KEY = "platform_admin_invites_fallback";

function isMissingRelationOrColumnError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const message = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    message.includes("does not exist") ||
    message.includes("schema cache")
  );
}

function isRoleCheckConstraintError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const message = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return code === "23514" || message.includes("platform_admins_role_check");
}

function getCanonicalAppUrl(): string {
  return resolveDaravenAdminOrigin(
    readServerEnv("APP_URL") || readServerEnv("VITE_PUBLIC_APP_URL") || APP_URL,
  );
}

function generateRawToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const MIN_ADMIN_PASSWORD_LENGTH = 8;
const MAX_ADMIN_PASSWORD_LENGTH = 72;

function validateOptionalPassword(raw: string | undefined): string | undefined {
  if (raw === undefined || raw === "") return undefined;
  if (!raw.trim()) {
    throw new Error("Password cannot be blank spaces.");
  }
  if (raw.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`);
  }
  if (raw.length > MAX_ADMIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be ${MAX_ADMIN_PASSWORD_LENGTH} characters or fewer.`);
  }
  return raw;
}

function validateRequiredPassword(raw: string): string {
  const validated = validateOptionalPassword(raw);
  if (!validated) {
    throw new Error(`Enter a password of at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`);
  }
  return validated;
}

async function closePendingInvitesForEmail(
  admin: AdminClient,
  email: string,
  userId: string,
): Promise<void> {
  const normalized = email.trim().toLowerCase();
  const nowIso = new Date().toISOString();
  try {
    const { error } = await admin
      .from("platform_admin_invites")
      .update({
        status: "accepted",
        accepted_by: userId,
        accepted_at: nowIso,
      })
      .ilike("email", normalized)
      .eq("status", "pending");
    if (error && isMissingRelationOrColumnError(error)) {
      const list = await readFallbackInvites(admin);
      let changed = false;
      for (const inv of list) {
        if (inv.email.toLowerCase() === normalized && inv.status === "pending") {
          inv.status = "accepted";
          inv.accepted_by = userId;
          inv.accepted_at = nowIso;
          inv.updated_at = nowIso;
          changed = true;
        }
      }
      if (changed) await writeFallbackInvites(admin, list);
    }
  } catch {
    // Non-fatal cleanup when invite storage is not yet initialized
  }
}

function supabaseFetch(apiKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    if (
      (apiKey.startsWith("sb_publishable_") || apiKey.startsWith("sb_secret_")) &&
      headers.get("Authorization") === `Bearer ${apiKey}`
    ) {
      headers.delete("Authorization");
    }
    headers.set("apikey", apiKey);
    return fetch(input, { ...init, headers });
  };
}

async function readRoleOverrides(admin: AdminClient): Promise<Record<string, PlatformAdminRole>> {
  try {
    const { data, error } = await admin
      .from("platform_settings")
      .select("value")
      .eq("key", ROLE_OVERRIDES_SETTINGS_KEY)
      .maybeSingle();
    if (error || !data?.value || typeof data.value !== "object") return {};
    const out: Record<string, PlatformAdminRole> = {};
    for (const [uid, val] of Object.entries(data.value as Record<string, unknown>)) {
      if (val === "superadmin" || val === "operations" || val === "readonly") {
        out[uid] = val;
      }
    }
    return out;
  } catch {
    return {};
  }
}

async function writeRoleOverride(
  admin: AdminClient,
  userId: string,
  role: PlatformAdminRole | null,
): Promise<void> {
  try {
    const current = await readRoleOverrides(admin);
    if (role) {
      current[userId] = role;
    } else {
      delete current[userId];
    }
    await admin.from("platform_settings").upsert(
      {
        key: ROLE_OVERRIDES_SETTINGS_KEY,
        value: current,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );
  } catch {
    // Best effort on un-migrated environments
  }
}

type FallbackInviteStored = {
  id: string;
  email: string;
  full_name: string | null;
  role: PlatformAdminRole;
  token_hash: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  expires_at: string;
  invited_by: string | null;
  accepted_by: string | null;
  accepted_at: string | null;
  created_at: string;
  updated_at: string;
};

async function readFallbackInvites(admin: AdminClient): Promise<FallbackInviteStored[]> {
  try {
    const { data, error } = await admin
      .from("platform_settings")
      .select("value")
      .eq("key", INVITES_FALLBACK_SETTINGS_KEY)
      .maybeSingle();
    if (error || !data?.value || !Array.isArray(data.value)) return [];
    return data.value as FallbackInviteStored[];
  } catch {
    return [];
  }
}

async function writeFallbackInvites(
  admin: AdminClient,
  invites: FallbackInviteStored[],
): Promise<void> {
  const { error } = await admin.from("platform_settings").upsert(
    {
      key: INVITES_FALLBACK_SETTINGS_KEY,
      value: invites,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" },
  );
  if (error) throw new Error(error.message ?? "Could not store admin invite.");
}

export async function writePlatformAdminAudit(
  admin: AdminClient,
  row: {
    user_id?: string | null;
    email?: string | null;
    action: string;
    success: boolean;
    detail?: Record<string, unknown> | null;
  },
): Promise<void> {
  try {
    await admin.from("platform_admin_audit").insert({
      user_id: row.user_id ?? null,
      email: row.email ? row.email.slice(0, 200) : null,
      action: row.action,
      success: row.success,
      detail: row.detail ?? null,
    });
  } catch {
    // Never break admin operations if audit insert fails
  }
}

function resolveEffectiveMemberRole(
  row: { user_id: string; role?: string | null },
  overrides: Record<string, PlatformAdminRole>,
  hasAnyExplicitSuperadmin: boolean,
): PlatformAdminRole {
  const raw = typeof row.role === "string" ? row.role.trim().toLowerCase() : "";
  if (raw === "superadmin") return "superadmin";
  const override = overrides[String(row.user_id)];
  if (override) return override;
  return normalizePlatformAdminRole(raw, { hasAnySuperadmin: hasAnyExplicitSuperadmin });
}

export async function resolvePlatformAdminAccess(
  admin: AdminClient,
  userId: string,
): Promise<ResolvedPlatformAdminAccess | null> {
  const [{ data: activeRows, error }, overrides] = await Promise.all([
    admin.from("platform_admins").select("user_id, role, status").eq("status", "active"),
    readRoleOverrides(admin),
  ]);
  if (error) throw new Error(error.message);

  const list = (activeRows ?? []) as Array<{ user_id: string; role: string; status: string }>;
  const mine = list.find((r) => String(r.user_id) === String(userId));
  if (!mine) return null;

  const hasAnyExplicitSuperadmin = list.some(
    (r) =>
      String(r.role ?? "").toLowerCase() === "superadmin" ||
      overrides[String(r.user_id)] === "superadmin",
  );
  const role = resolveEffectiveMemberRole(mine, overrides, hasAnyExplicitSuperadmin);
  return {
    userId: String(userId),
    role,
    rawRole: String(mine.role ?? "admin"),
    capabilities: getAdminCapabilities(role),
  };
}

export async function assertPlatformAdminPermission(
  admin: AdminClient,
  userId: string,
  required: "readonly" | "operations" | "superadmin",
): Promise<ResolvedPlatformAdminAccess> {
  const access = await resolvePlatformAdminAccess(admin, userId);
  if (!access) {
    throw new Error("Forbidden");
  }
  if (required === "superadmin" && !access.capabilities.isSuperadmin) {
    throw new Error("Forbidden: Superadmin access is required for this action.");
  }
  if (required === "operations" && !access.capabilities.canOperate) {
    throw new Error("Forbidden: Read-only admin members cannot modify platform data.");
  }
  return access;
}

async function syncAllowlistEmail(admin: AdminClient, email: string, note: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) {
    throw new Error("A valid email address is required for platform admin access.");
  }
  const { error } = await admin.from("platform_admin_allowlist").upsert(
    {
      email: normalized,
      note,
    },
    { onConflict: "email" },
  );
  if (error && !isMissingRelationOrColumnError(error)) {
    throw new Error(error.message ?? "Could not authorize email on the platform allowlist.");
  }
}

async function removeAllowlistEmail(admin: AdminClient, email: string | null | undefined) {
  const normalized = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!normalized) return;
  try {
    await admin.from("platform_admin_allowlist").delete().eq("email", normalized);
  } catch {
    // Non-fatal cleanup
  }
}

async function upsertPlatformAdminRow(
  admin: AdminClient,
  userId: string,
  role: PlatformAdminRole,
  status: PlatformAdminStatus,
): Promise<void> {
  const { error } = await admin.from("platform_admins").upsert(
    {
      user_id: userId,
      role,
      status,
    },
    { onConflict: "user_id" },
  );
  if (!error) {
    await writeRoleOverride(admin, userId, null);
    return;
  }

  if (isRoleCheckConstraintError(error)) {
    const dbRole = role === "superadmin" ? "superadmin" : "admin";
    const { error: fallbackErr } = await admin.from("platform_admins").upsert(
      {
        user_id: userId,
        role: dbRole,
        status,
      },
      { onConflict: "user_id" },
    );
    if (fallbackErr) throw new Error(fallbackErr.message ?? "Could not save platform admin role.");
    await writeRoleOverride(admin, userId, role);
    return;
  }

  throw new Error(error.message ?? "Could not save platform admin membership.");
}

async function resolveUserInfo(
  admin: AdminClient,
  userId: string,
): Promise<{ id: string; email: string | null; fullName: string | null } | null> {
  const { data: profile, error } = await admin
    .from("profiles")
    .select("id, email, full_name")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);

  let email: string | null = (profile?.email as string | null) ?? null;
  let fullName: string | null = (profile?.full_name as string | null) ?? null;

  if (!email) {
    const getUserById = admin.auth?.admin?.getUserById;
    if (typeof getUserById === "function") {
      try {
        const { data: authRes } = await getUserById.call(admin.auth.admin, userId);
        const u = authRes?.user;
        if (u?.id) {
          email = (u.email as string | null) ?? null;
          if (!fullName && typeof u.user_metadata?.full_name === "string") {
            fullName = u.user_metadata.full_name;
          }
        }
      } catch {
        // Ignore auth fallback failures
      }
    }
  }

  if (!profile && !email) return null;
  return { id: userId, email, fullName };
}

async function collectAllUserDirectory(
  admin: AdminClient,
): Promise<Map<string, { id: string; email: string | null; fullName: string | null }>> {
  const map = new Map<string, { id: string; email: string | null; fullName: string | null }>();
  const { data: profiles } = await admin
    .from("profiles")
    .select("id, email, full_name")
    .order("created_at", { ascending: false })
    .limit(1000);

  for (const p of profiles ?? []) {
    map.set(String(p.id), {
      id: String(p.id),
      email: (p.email as string | null) ?? null,
      fullName: (p.full_name as string | null) ?? null,
    });
  }

  const listUsers = admin.auth?.admin?.listUsers;
  if (typeof listUsers === "function") {
    try {
      const { data: authData } = await listUsers.call(admin.auth.admin, { page: 1, perPage: 500 });
      for (const au of authData?.users ?? []) {
        if (!au?.id) continue;
        const id = String(au.id);
        const existing = map.get(id);
        const authFullName =
          typeof au.user_metadata?.full_name === "string" ? au.user_metadata.full_name : null;
        if (!existing) {
          map.set(id, {
            id,
            email: au.email ?? null,
            fullName: authFullName,
          });
        } else if (!existing.email && au.email) {
          existing.email = au.email;
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return map;
}

async function countActiveSuperadmins(admin: AdminClient): Promise<Set<string>> {
  const [{ data: activeRows }, overrides] = await Promise.all([
    admin.from("platform_admins").select("user_id, role, status").eq("status", "active"),
    readRoleOverrides(admin),
  ]);
  const list = (activeRows ?? []) as Array<{ user_id: string; role: string }>;
  const hasAnyExplicitSuperadmin = list.some(
    (r) =>
      String(r.role ?? "").toLowerCase() === "superadmin" ||
      overrides[String(r.user_id)] === "superadmin",
  );
  const superadminIds = new Set<string>();
  for (const r of list) {
    if (resolveEffectiveMemberRole(r, overrides, hasAnyExplicitSuperadmin) === "superadmin") {
      superadminIds.add(String(r.user_id));
    }
  }
  return superadminIds;
}

export async function listAdminTeamData(admin: AdminClient, callerUserId: string) {
  const [
    callerAccess,
    { data: adminRows, error: adminErr },
    overrides,
    directory,
    invitesResult,
    auditResult,
  ] = await Promise.all([
    assertPlatformAdminPermission(admin, callerUserId, "readonly"),
    admin
      .from("platform_admins")
      .select("user_id, role, status, created_at, updated_at")
      .order("created_at", { ascending: true }),
    readRoleOverrides(admin),
    collectAllUserDirectory(admin),
    admin.from("platform_admin_invites").select("*").order("created_at", { ascending: false }),
    admin
      .from("platform_admin_audit")
      .select("id, user_id, email, action, success, detail, created_at")
      .order("created_at", { ascending: false })
      .limit(40),
  ]);

  if (adminErr) throw new Error(adminErr.message);

  let inviteRows: any[] = [];
  let migrationPending = false;
  if (invitesResult.error) {
    if (isMissingRelationOrColumnError(invitesResult.error)) {
      migrationPending = true;
      inviteRows = await readFallbackInvites(admin);
    } else {
      throw new Error(invitesResult.error.message);
    }
  } else {
    inviteRows = invitesResult.data ?? [];
  }

  const rawAdminRows = (adminRows ?? []) as Array<{
    user_id: string;
    role: string;
    status: string;
    created_at: string;
    updated_at: string;
  }>;

  const hasAnyExplicitSuperadmin = rawAdminRows.some(
    (r) =>
      r.status === "active" &&
      (String(r.role ?? "").toLowerCase() === "superadmin" ||
        overrides[String(r.user_id)] === "superadmin"),
  );

  const adminUserIds = new Set<string>();
  const members: AdminTeamMemberRow[] = rawAdminRows.map((row) => {
    const uid = String(row.user_id);
    adminUserIds.add(uid);
    const info = directory.get(uid);
    return {
      userId: uid,
      email: info?.email ?? null,
      fullName: info?.fullName ?? null,
      role: resolveEffectiveMemberRole(row, overrides, hasAnyExplicitSuperadmin),
      status: row.status === "suspended" ? "suspended" : "active",
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      isSelf: uid === callerUserId,
    };
  });

  const now = Date.now();
  const invites: AdminTeamInviteRow[] = inviteRows.map((inv: any) => {
    const expired =
      inv.status === "pending" && Number.isFinite(Date.parse(inv.expires_at))
        ? Date.parse(inv.expires_at) <= now
        : false;
    return {
      id: String(inv.id),
      email: String(inv.email),
      fullName: (inv.full_name as string | null) ?? null,
      role: normalizePlatformAdminRole(inv.role),
      status: expired ? "expired" : inv.status,
      expiresAt: String(inv.expires_at),
      createdAt: String(inv.created_at),
      invitedBy: (inv.invited_by as string | null) ?? null,
    };
  });

  const candidateUsers: AdminCandidateUser[] = Array.from(directory.values())
    .filter((u) => !adminUserIds.has(u.id) && Boolean(u.email))
    .sort((a, b) => (a.fullName || a.email || "").localeCompare(b.fullName || b.email || ""));

  const recentAudit: AdminTeamAuditRow[] = (auditResult.error ? [] : (auditResult.data ?? [])).map(
    (a: any) => ({
      id: String(a.id),
      userId: (a.user_id as string | null) ?? null,
      email: (a.email as string | null) ?? null,
      action: String(a.action ?? ""),
      success: Boolean(a.success),
      detail: (a.detail as Json | null) ?? null,
      createdAt: String(a.created_at),
    }),
  );

  return {
    caller: callerAccess,
    members,
    invites,
    candidateUsers,
    recentAudit,
    migrationPending,
  };
}

export async function promoteUserToPlatformAdmin(
  admin: AdminClient,
  callerUserId: string,
  input: { targetUserId: string; role: PlatformAdminRole; password?: string },
) {
  await assertPlatformAdminPermission(admin, callerUserId, "superadmin");

  const validatedPassword = validateOptionalPassword(input.password);
  const target = await resolveUserInfo(admin, input.targetUserId);
  if (!target) throw new Error("Registered account was not found.");
  if (!target.email) {
    throw new Error("This account does not have an email address on file.");
  }

  if (input.targetUserId === callerUserId && input.role !== "superadmin") {
    const superadminIds = await countActiveSuperadmins(admin);
    if (superadminIds.has(callerUserId) && superadminIds.size <= 1) {
      throw new Error("At least one active Superadmin is required.");
    }
  }

  if (validatedPassword) {
    const { error: authErr } = await admin.auth.admin.updateUserById(input.targetUserId, {
      password: validatedPassword,
      email_confirm: true,
    });
    if (authErr) {
      throw new Error(authErr.message ?? "Could not update the teammate's password.");
    }
  }

  const email = target.email.trim().toLowerCase();
  await syncAllowlistEmail(admin, email, `Promoted to ${input.role} via Admin Team`);
  await upsertPlatformAdminRow(admin, input.targetUserId, input.role, "active");
  await closePendingInvitesForEmail(admin, email, input.targetUserId);

  await writePlatformAdminAudit(admin, {
    user_id: callerUserId,
    email,
    action: "admin_team_promoted",
    success: true,
    detail: {
      targetUserId: input.targetUserId,
      role: input.role,
      passwordUpdated: Boolean(validatedPassword),
    },
  });

  return {
    ok: true,
    userId: input.targetUserId,
    email,
    role: input.role,
    passwordUpdated: Boolean(validatedPassword),
    loginUrl: buildAdminLoginUrl(getCanonicalAppUrl()),
  };
}

export async function setAdminTeamMemberPassword(
  admin: AdminClient,
  callerUserId: string,
  input: { targetUserId: string; password: string },
) {
  await assertPlatformAdminPermission(admin, callerUserId, "superadmin");
  const validatedPassword = validateRequiredPassword(input.password);

  const { data: existing, error } = await admin
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", input.targetUserId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!existing) throw new Error("Admin team member was not found.");

  const target = await resolveUserInfo(admin, input.targetUserId);
  if (!target) throw new Error("Admin team member account was not found.");

  const { error: authErr } = await admin.auth.admin.updateUserById(input.targetUserId, {
    password: validatedPassword,
    email_confirm: true,
  });
  if (authErr) {
    throw new Error(authErr.message ?? "Could not update teammate password.");
  }

  await writePlatformAdminAudit(admin, {
    user_id: callerUserId,
    email: target.email ?? null,
    action: "admin_member_password_updated",
    success: true,
    detail: { targetUserId: input.targetUserId },
  });

  return {
    ok: true,
    userId: input.targetUserId,
    email: target.email ?? null,
    loginUrl: buildAdminLoginUrl(getCanonicalAppUrl()),
  };
}

export async function updateAdminTeamMember(
  admin: AdminClient,
  callerUserId: string,
  input: { targetUserId: string; role?: PlatformAdminRole; status?: PlatformAdminStatus },
) {
  await assertPlatformAdminPermission(admin, callerUserId, "superadmin");

  const [{ data: existing, error }, overrides] = await Promise.all([
    admin
      .from("platform_admins")
      .select("user_id, role, status")
      .eq("user_id", input.targetUserId)
      .maybeSingle(),
    readRoleOverrides(admin),
  ]);
  if (error) throw new Error(error.message);
  if (!existing) throw new Error("Admin team member was not found.");

  if (input.targetUserId === callerUserId && input.status === "suspended") {
    throw new Error("You cannot suspend your own active admin session.");
  }

  const superadminIds = await countActiveSuperadmins(admin);
  const currentlyActiveSuperadmin =
    existing.status === "active" && superadminIds.has(String(existing.user_id));

  const nextRole =
    input.role ?? resolveEffectiveMemberRole(existing, overrides, superadminIds.size > 0);
  const nextStatus: PlatformAdminStatus =
    input.status ?? (existing.status === "suspended" ? "suspended" : "active");

  if (currentlyActiveSuperadmin && (nextStatus !== "active" || nextRole !== "superadmin")) {
    if (superadminIds.size <= 1) {
      throw new Error("At least one active Superadmin is required.");
    }
  }

  const target = await resolveUserInfo(admin, input.targetUserId);
  if (nextStatus === "active") {
    if (!target?.email) {
      throw new Error("Cannot activate this admin because no email address is attached.");
    }
    await syncAllowlistEmail(admin, target.email, `Admin Team (${nextRole})`);
  }

  await upsertPlatformAdminRow(admin, input.targetUserId, nextRole, nextStatus);

  await writePlatformAdminAudit(admin, {
    user_id: callerUserId,
    email: target?.email ?? null,
    action: "admin_team_updated",
    success: true,
    detail: {
      targetUserId: input.targetUserId,
      role: nextRole,
      status: nextStatus,
    },
  });

  return { ok: true, userId: input.targetUserId, role: nextRole, status: nextStatus };
}

export async function revokeAdminTeamMember(
  admin: AdminClient,
  callerUserId: string,
  targetUserId: string,
) {
  await assertPlatformAdminPermission(admin, callerUserId, "superadmin");

  if (targetUserId === callerUserId) {
    throw new Error("You cannot remove your own admin portal access.");
  }

  const { data: existing, error } = await admin
    .from("platform_admins")
    .select("user_id, role, status")
    .eq("user_id", targetUserId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!existing) throw new Error("Admin team member was not found.");

  const superadminIds = await countActiveSuperadmins(admin);
  if (existing.status === "active" && superadminIds.has(targetUserId) && superadminIds.size <= 1) {
    throw new Error("You cannot remove the last active Superadmin.");
  }

  const target = await resolveUserInfo(admin, targetUserId);

  const { error: delErr } = await admin
    .from("platform_admins")
    .delete()
    .eq("user_id", targetUserId);
  if (delErr) throw new Error(delErr.message);

  await writeRoleOverride(admin, targetUserId, null);
  await removeAllowlistEmail(admin, target?.email);

  await writePlatformAdminAudit(admin, {
    user_id: callerUserId,
    email: target?.email ?? null,
    action: "admin_team_revoked",
    success: true,
    detail: { targetUserId },
  });

  return { ok: true, userId: targetUserId };
}

export async function createAdminTeamInvite(
  admin: AdminClient,
  callerUserId: string,
  input: {
    email: string;
    fullName?: string;
    role: PlatformAdminRole;
    password?: string;
    appUrl?: string;
  },
) {
  await assertPlatformAdminPermission(admin, callerUserId, "superadmin");

  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes("@")) {
    throw new Error("Enter a valid email address.");
  }
  const validatedPassword = validateOptionalPassword(input.password);

  // Check if an existing user with this email is already an active platform admin
  const directory = await collectAllUserDirectory(admin);
  const matchingUser = Array.from(directory.values()).find(
    (u) => u.email?.trim().toLowerCase() === email,
  );
  if (matchingUser) {
    const { data: existingAdmin } = await admin
      .from("platform_admins")
      .select("user_id, status")
      .eq("user_id", matchingUser.id)
      .maybeSingle();
    if (existingAdmin?.status === "active") {
      throw new Error(
        "That email already belongs to an active Admin Team member. Update their role or password from the member list.",
      );
    }
  }

  const resolvedBaseUrl = resolveDaravenAdminOrigin(input.appUrl || getCanonicalAppUrl());
  const loginUrl = buildAdminLoginUrl(resolvedBaseUrl);

  if (validatedPassword) {
    const fullName = input.fullName?.trim() || matchingUser?.fullName || null;
    let userId: string;
    let accountCreated = false;

    if (matchingUser) {
      const { error: authErr } = await admin.auth.admin.updateUserById(matchingUser.id, {
        password: validatedPassword,
        email_confirm: true,
        ...(fullName && !matchingUser.fullName ? { user_metadata: { full_name: fullName } } : {}),
      });
      if (authErr) {
        throw new Error(authErr.message ?? "Could not set the teammate's password.");
      }
      userId = matchingUser.id;
    } else {
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password: validatedPassword,
        email_confirm: true,
        user_metadata: fullName ? { full_name: fullName } : {},
      });

      if (createErr || !created?.user) {
        if (
          createErr?.code === "email_exists" ||
          /already (registered|exists)/i.test(createErr?.message ?? "")
        ) {
          const refreshed = await collectAllUserDirectory(admin);
          const existingAuth = Array.from(refreshed.values()).find(
            (u) => u.email?.trim().toLowerCase() === email,
          );
          if (!existingAuth) {
            throw new Error(createErr?.message ?? "An account with this email already exists.");
          }
          const { error: authErr } = await admin.auth.admin.updateUserById(existingAuth.id, {
            password: validatedPassword,
            email_confirm: true,
          });
          if (authErr) {
            throw new Error(authErr.message ?? "Could not update the teammate's password.");
          }
          userId = existingAuth.id;
        } else {
          throw new Error(createErr?.message ?? "Could not create the teammate's admin account.");
        }
      } else {
        userId = String(created.user.id);
        accountCreated = true;
      }
    }

    try {
      await admin.from("profiles").upsert(
        {
          id: userId,
          email,
          ...(fullName ? { full_name: fullName } : {}),
        },
        { onConflict: "id" },
      );

      await syncAllowlistEmail(admin, email, `Admin Team (${input.role})`);
      await upsertPlatformAdminRow(admin, userId, input.role, "active");
      await closePendingInvitesForEmail(admin, email, userId);

      await writePlatformAdminAudit(admin, {
        user_id: callerUserId,
        email,
        action: "admin_team_provisioned",
        success: true,
        detail: {
          targetUserId: userId,
          role: input.role,
          accountCreated,
          passwordSet: true,
        },
      });

      return {
        ok: true as const,
        activatedImmediately: true as const,
        userId,
        email,
        role: input.role,
        loginUrl,
        inviteId: null,
        inviteLink: null,
        reissued: false,
        hasAccount: true,
      };
    } catch (err) {
      if (accountCreated) {
        await admin.auth.admin.deleteUser(userId);
      }
      throw err;
    }
  }

  const token = generateRawToken();
  const tokenHash = await hashInviteToken(token);
  const expiresAt = new Date(Date.now() + 7 * 864e5).toISOString();
  const fullName = input.fullName?.trim() || null;
  const inviteLink = buildAdminInviteUrl(token, resolvedBaseUrl);

  const { data: pending, error: pendingErr } = await admin
    .from("platform_admin_invites")
    .select("id")
    .ilike("email", email)
    .eq("status", "pending")
    .maybeSingle();

  let inviteId: string;
  let reissued = false;

  if (pendingErr && isMissingRelationOrColumnError(pendingErr)) {
    const existingList = await readFallbackInvites(admin);
    const idx = existingList.findIndex(
      (i) => i.email.toLowerCase() === email && i.status === "pending",
    );
    const nowIso = new Date().toISOString();
    if (idx >= 0) {
      reissued = true;
      inviteId = existingList[idx].id;
      existingList[idx] = {
        ...existingList[idx],
        full_name: fullName,
        role: input.role,
        token_hash: tokenHash,
        expires_at: expiresAt,
        invited_by: callerUserId,
        updated_at: nowIso,
      };
    } else {
      inviteId = crypto.randomUUID();
      existingList.unshift({
        id: inviteId,
        email,
        full_name: fullName,
        role: input.role,
        token_hash: tokenHash,
        status: "pending",
        expires_at: expiresAt,
        invited_by: callerUserId,
        accepted_by: null,
        accepted_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
    await writeFallbackInvites(admin, existingList);
  } else if (pendingErr) {
    throw new Error(pendingErr.message);
  } else if (pending?.id) {
    reissued = true;
    inviteId = String(pending.id);
    const { error: updErr } = await admin
      .from("platform_admin_invites")
      .update({
        full_name: fullName,
        role: input.role,
        token_hash: tokenHash,
        expires_at: expiresAt,
        invited_by: callerUserId,
      })
      .eq("id", inviteId);
    if (updErr) throw new Error(updErr.message);
  } else {
    const { data: inserted, error: insErr } = await admin
      .from("platform_admin_invites")
      .insert({
        email,
        full_name: fullName,
        role: input.role,
        token_hash: tokenHash,
        status: "pending",
        expires_at: expiresAt,
        invited_by: callerUserId,
      })
      .select("id")
      .single();
    if (insErr) throw new Error(insErr.message);
    inviteId = String(inserted.id);
  }

  await writePlatformAdminAudit(admin, {
    user_id: callerUserId,
    email,
    action: reissued ? "admin_invite_reissued" : "admin_invite_created",
    success: true,
    detail: { inviteId, role: input.role },
  });

  return {
    ok: true as const,
    activatedImmediately: false as const,
    userId: null,
    email,
    role: input.role,
    loginUrl,
    inviteId,
    inviteLink,
    reissued,
    hasAccount: Boolean(matchingUser),
  };
}

export async function rotateAdminTeamInvite(
  admin: AdminClient,
  callerUserId: string,
  inviteId: string,
  appUrl?: string,
) {
  await assertPlatformAdminPermission(admin, callerUserId, "superadmin");

  const token = generateRawToken();
  const tokenHash = await hashInviteToken(token);
  const expiresAt = new Date(Date.now() + 7 * 864e5).toISOString();
  const resolvedBaseUrl = resolveDaravenAdminOrigin(appUrl || getCanonicalAppUrl());
  const inviteLink = buildAdminInviteUrl(token, resolvedBaseUrl);

  const { data: existing, error } = await admin
    .from("platform_admin_invites")
    .select("id, email, role, status")
    .eq("id", inviteId)
    .maybeSingle();

  let email: string;
  let role: PlatformAdminRole;

  if (error && isMissingRelationOrColumnError(error)) {
    const list = await readFallbackInvites(admin);
    const target = list.find((i) => i.id === inviteId && i.status === "pending");
    if (!target) throw new Error("Pending admin invitation was not found.");
    target.token_hash = tokenHash;
    target.expires_at = expiresAt;
    target.invited_by = callerUserId;
    target.updated_at = new Date().toISOString();
    await writeFallbackInvites(admin, list);
    email = target.email;
    role = target.role;
  } else if (error) {
    throw new Error(error.message);
  } else {
    if (!existing || existing.status !== "pending") {
      throw new Error("Pending admin invitation was not found.");
    }
    const { error: updErr } = await admin
      .from("platform_admin_invites")
      .update({
        token_hash: tokenHash,
        expires_at: expiresAt,
        invited_by: callerUserId,
      })
      .eq("id", inviteId);
    if (updErr) throw new Error(updErr.message);
    email = String(existing.email);
    role = normalizePlatformAdminRole(existing.role);
  }

  await writePlatformAdminAudit(admin, {
    user_id: callerUserId,
    email,
    action: "admin_invite_reissued",
    success: true,
    detail: { inviteId, role },
  });

  return { ok: true, inviteId, email, role, inviteLink };
}

export async function revokeAdminTeamInvite(
  admin: AdminClient,
  callerUserId: string,
  inviteId: string,
) {
  await assertPlatformAdminPermission(admin, callerUserId, "superadmin");

  const { data: existing, error } = await admin
    .from("platform_admin_invites")
    .select("id, email, status")
    .eq("id", inviteId)
    .maybeSingle();

  let email: string | null = null;

  if (error && isMissingRelationOrColumnError(error)) {
    const list = await readFallbackInvites(admin);
    const target = list.find((i) => i.id === inviteId);
    if (!target) throw new Error("Invitation was not found.");
    target.status = "revoked";
    target.updated_at = new Date().toISOString();
    email = target.email;
    await writeFallbackInvites(admin, list);
  } else if (error) {
    throw new Error(error.message);
  } else {
    if (!existing) throw new Error("Invitation was not found.");
    email = String(existing.email);
    const { error: updErr } = await admin
      .from("platform_admin_invites")
      .update({ status: "revoked" })
      .eq("id", inviteId);
    if (updErr) throw new Error(updErr.message);
  }

  await writePlatformAdminAudit(admin, {
    user_id: callerUserId,
    email,
    action: "admin_invite_revoked",
    success: true,
    detail: { inviteId },
  });

  return { ok: true, inviteId };
}

async function findInviteByRawToken(admin: AdminClient, rawToken: string) {
  const tokenHash = await hashInviteToken(rawToken);
  const { data: row, error } = await admin
    .from("platform_admin_invites")
    .select("*")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error && isMissingRelationOrColumnError(error)) {
    const list = await readFallbackInvites(admin);
    const found = list.find((i) => i.token_hash === tokenHash) ?? null;
    return { row: found, fallbackList: list, isFallback: true };
  }
  if (error) throw new Error(error.message);
  return {
    row: row ?? null,
    fallbackList: null as FallbackInviteStored[] | null,
    isFallback: false,
  };
}

async function markInviteAccepted(
  admin: AdminClient,
  inviteId: string,
  userId: string,
  fallbackState: { isFallback: boolean; fallbackList: FallbackInviteStored[] | null },
) {
  const nowIso = new Date().toISOString();
  if (fallbackState.isFallback && fallbackState.fallbackList) {
    const target = fallbackState.fallbackList.find((i) => i.id === inviteId);
    if (target) {
      target.status = "accepted";
      target.accepted_by = userId;
      target.accepted_at = nowIso;
      target.updated_at = nowIso;
      await writeFallbackInvites(admin, fallbackState.fallbackList);
    }
    return;
  }
  await admin
    .from("platform_admin_invites")
    .update({
      status: "accepted",
      accepted_by: userId,
      accepted_at: nowIso,
    })
    .eq("id", inviteId);
}

export async function lookupAdminTeamInvite(admin: AdminClient, rawToken: string) {
  const token = rawToken.trim();
  if (!isInviteToken(token)) {
    return { valid: false as const, status: "invalid" as const };
  }

  const { row } = await findInviteByRawToken(admin, token);
  if (!row) {
    return { valid: false as const, status: "invalid" as const };
  }

  const expired =
    row.status === "pending" && Number.isFinite(Date.parse(row.expires_at))
      ? Date.parse(row.expires_at) <= Date.now()
      : false;

  const email = String(row.email).trim().toLowerCase();
  const directory = await collectAllUserDirectory(admin);
  const hasAccount = Array.from(directory.values()).some(
    (u) => u.email?.trim().toLowerCase() === email,
  );

  return {
    valid: row.status === "pending" && !expired,
    status: (expired ? "expired" : row.status) as "pending" | "accepted" | "revoked" | "expired",
    expired,
    email,
    fullName: (row.full_name as string | null) ?? null,
    role: normalizePlatformAdminRole(row.role),
    hasAccount,
  };
}

export async function acceptAdminTeamInviteNewUser(
  admin: AdminClient,
  input: { token: string; email: string; password: string; fullName: string },
): Promise<
  | {
      ok: true;
      role: PlatformAdminRole;
      session: { access_token: string; refresh_token: string };
    }
  | { ok: false; code: string; message: string }
> {
  const token = input.token.trim();
  const email = input.email.trim().toLowerCase();
  if (!isInviteToken(token)) {
    return { ok: false, code: "invalid", message: "This admin invitation link is not valid." };
  }

  const found = await findInviteByRawToken(admin, token);
  const invalidReason = validateInvite(found.row, email);
  if (invalidReason || !found.row) {
    const messages = {
      invalid: "This admin invitation link is not valid.",
      used: "This admin invitation was already used or revoked.",
      expired: "This admin invitation has expired. Ask a Superadmin for a new link.",
      email_mismatch: "This invitation was issued for a different email address.",
    };
    return {
      ok: false,
      code: invalidReason ?? "invalid",
      message: messages[invalidReason ?? "invalid"],
    };
  }

  const targetRole = normalizePlatformAdminRole(found.row.role);
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: input.fullName.trim() },
  });

  if (createError || !created?.user) {
    if (
      createError?.code === "email_exists" ||
      /already (registered|exists)/i.test(createError?.message ?? "")
    ) {
      return {
        ok: false,
        code: "account_exists",
        message: "An account already exists for this email. Sign in below to accept the invite.",
      };
    }
    return {
      ok: false,
      code: "account_creation_failed",
      message: createError?.message ?? "Could not create your admin account.",
    };
  }

  try {
    const { url: supabaseUrl, publishableKey } = readServerSupabaseEnv();
    if (!supabaseUrl || !publishableKey) {
      throw new Error(
        "Supabase public client configuration is missing (SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY).",
      );
    }
    const { createClient } = await import("@supabase/supabase-js");
    const userClient = createClient<Database>(supabaseUrl, publishableKey, {
      global: { fetch: supabaseFetch(publishableKey) },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    const { data: authData, error: signInError } = await userClient.auth.signInWithPassword({
      email,
      password: input.password,
    });
    if (signInError || !authData.session) {
      throw new Error(signInError?.message ?? "Could not sign in the new admin account.");
    }

    await admin.from("profiles").upsert(
      {
        id: created.user.id,
        email,
        full_name: input.fullName.trim(),
      },
      { onConflict: "id" },
    );

    await syncAllowlistEmail(admin, email, `Admin invite accepted (${targetRole})`);
    await upsertPlatformAdminRow(admin, created.user.id, targetRole, "active");
    await markInviteAccepted(admin, String(found.row.id), created.user.id, found);

    await writePlatformAdminAudit(admin, {
      user_id: created.user.id,
      email,
      action: "admin_invite_accepted",
      success: true,
      detail: { inviteId: found.row.id, role: targetRole },
    });

    return {
      ok: true,
      role: targetRole,
      session: {
        access_token: authData.session.access_token,
        refresh_token: authData.session.refresh_token,
      },
    };
  } catch (err) {
    await admin.auth.admin.deleteUser(created.user.id);
    return {
      ok: false,
      code: "invite_acceptance_failed",
      message:
        err instanceof Error
          ? err.message
          : "Could not complete admin invitation acceptance. Please try again.",
    };
  }
}

export async function acceptAdminTeamInviteSignedIn(
  admin: AdminClient,
  caller: { userId: string; email: string | null; emailVerified?: boolean },
  rawToken: string,
): Promise<{ ok: true; role: PlatformAdminRole } | { ok: false; code: string; message: string }> {
  const token = rawToken.trim();
  if (!isInviteToken(token)) {
    return { ok: false, code: "invalid", message: "This admin invitation link is not valid." };
  }
  const email = (caller.email ?? "").trim().toLowerCase();
  if (!email || caller.emailVerified === false) {
    return {
      ok: false,
      code: "unverified_email",
      message: "A verified email address is required to accept an admin invitation.",
    };
  }

  const found = await findInviteByRawToken(admin, token);
  const invalidReason = validateInvite(found.row, email);
  if (invalidReason || !found.row) {
    const messages = {
      invalid: "This admin invitation link is not valid.",
      used: "This admin invitation was already used or revoked.",
      expired: "This admin invitation has expired. Ask a Superadmin for a new link.",
      email_mismatch: `You are signed in as ${email}, which does not match the invited email.`,
    };
    return {
      ok: false,
      code: invalidReason ?? "invalid",
      message: messages[invalidReason ?? "invalid"],
    };
  }

  const targetRole = normalizePlatformAdminRole(found.row.role);
  await syncAllowlistEmail(admin, email, `Admin invite accepted (${targetRole})`);
  await upsertPlatformAdminRow(admin, caller.userId, targetRole, "active");
  await markInviteAccepted(admin, String(found.row.id), caller.userId, found);

  await writePlatformAdminAudit(admin, {
    user_id: caller.userId,
    email,
    action: "admin_invite_accepted",
    success: true,
    detail: { inviteId: found.row.id, role: targetRole },
  });

  return { ok: true, role: targetRole };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
import { readServerEnv } from "@/lib/env";
import { DEFAULT_SETTINGS, defaultsForType } from "@/lib/business-config";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { ensureTrialSubscription, performServerShopSetup } from "@/lib/setup.server";
import type { CountryCode, TaxStatus } from "@/lib/tax/types";

type AdminClient = any;

export type BusinessLifecycleStatus = "active" | "deactivated";

export interface AdminUserSetupInput {
  mode: "full" | "starter";
  targetUserId: string;
  existingBusinessId?: string | null;
  shopName: string;
  dbType: string;
  country?: string;
  countryName?: string;
  packCountryCode?: CountryCode;
  taxStatus?: TaxStatus;
  currencyCode?: string;
  timezone?: string;
  city?: string;
  multiShop?: boolean;
}

export interface TransferOwnershipInput {
  businessId: string;
  newOwnerUserId: string;
  previousOwnerAction?: "demote" | "remove";
  previousOwnerUserId?: string;
}

export interface BlockingOwnedBusiness {
  id: string;
  name: string;
  members: number;
  status: string;
}

export interface UserDeletionInspection {
  user: {
    id: string;
    email: string | null;
    fullName: string | null;
  };
  isSelf: boolean;
  isActivePlatformAdmin: boolean;
  canDelete: boolean;
  blockingBusinesses: BlockingOwnedBusiness[];
  memberships: Array<{
    businessId: string;
    businessName: string;
    role: string;
    status: string;
    businessLifecycle: BusinessLifecycleStatus;
  }>;
  transferCandidates: Array<{
    id: string;
    email: string | null;
    fullName: string | null;
  }>;
}

function getCanonicalAppUrl(): string {
  return (
    readServerEnv("APP_URL") ||
    readServerEnv("VITE_PUBLIC_APP_URL") ||
    "https://daraven.com"
  ).replace(/\/$/, "");
}

function isMissingBusinessesLifecycleColumnError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const message = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    ((message.includes("does not exist") || message.includes("schema cache")) &&
      (message.includes("status") ||
        message.includes("deactivated_at") ||
        message.includes("deactivated_by")))
  );
}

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

export function resolveBusinessLifecycleStatus(
  businessRow: Record<string, any> | null | undefined,
  settingsExtra?: Record<string, any> | null,
): BusinessLifecycleStatus {
  if (businessRow?.status === "deactivated" || settingsExtra?.deactivation_snapshot) {
    return "deactivated";
  }
  return "active";
}

async function resolveProfileOrAuthUser(admin: AdminClient, userId: string) {
  const { data: profile, error: profErr } = await admin
    .from("profiles")
    .select("id, email, full_name")
    .eq("id", userId)
    .maybeSingle();
  if (profErr) throw new Error(profErr.message);
  if (profile?.id) {
    return {
      id: String(profile.id),
      email: (profile.email as string | null) ?? null,
      fullName: (profile.full_name as string | null) ?? null,
    };
  }

  const getUserById = admin.auth?.admin?.getUserById;
  if (typeof getUserById === "function") {
    const { data: authRes, error: authErr } = await getUserById.call(admin.auth.admin, userId);
    const authUser = authRes?.user;
    if (!authErr && authUser?.id) {
      const fullName =
        typeof authUser.user_metadata?.full_name === "string"
          ? authUser.user_metadata.full_name
          : null;
      try {
        await admin.from("profiles").upsert(
          {
            id: authUser.id,
            email: authUser.email ?? null,
            full_name: fullName,
          },
          { onConflict: "id", ignoreDuplicates: true },
        );
      } catch {
        // Non-fatal profile backfill
      }
      return {
        id: String(authUser.id),
        email: (authUser.email as string | null) ?? null,
        fullName,
      };
    }
  }

  return null;
}

async function safeAuditLog(
  admin: AdminClient,
  entry: {
    business_id?: string | null;
    user_id: string;
    action: string;
    entity_type: string;
    entity_id?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  if (!entry.business_id) return;
  try {
    await admin.from("audit_logs").insert({
      business_id: entry.business_id,
      user_id: entry.user_id,
      action: entry.action,
      entity_type: entry.entity_type,
      entity_id: entry.entity_id ?? null,
      metadata: entry.metadata ?? {},
    });
  } catch {
    // Audit write is best-effort and must not block admin operations if schema differs.
  }
}

export async function resolveAdminOverview(admin: AdminClient) {
  const [
    { data: businesses },
    { data: settingsRows },
    { count: users },
    { data: subs },
    { data: plans },
    { data: commissions },
    { data: referrals },
    { count: partners },
    { count: pendingApplications },
  ] = await Promise.all([
    admin.from("businesses").select("id, status").limit(2000),
    admin.from("business_settings").select("business_id, extra").limit(2000),
    admin.from("profiles").select("id", { count: "exact", head: true }),
    admin.from("subscriptions").select("id, business_id, plan_id, status"),
    admin.from("subscription_plans").select("id, slug, name, price"),
    admin.from("affiliate_commissions").select("commission_amount, status, business_id"),
    admin.from("affiliate_referrals").select("business_id"),
    admin.from("affiliate_partners").select("id", { count: "exact", head: true }),
    admin
      .from("affiliate_applications")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending"),
  ]);

  const extraByBiz = new Map<string, any>(
    (settingsRows ?? []).map((row: any) => [String(row.business_id), row.extra ?? {}]),
  );
  const activeBusinessIds = new Set<string>();
  for (const b of businesses ?? []) {
    const extra = extraByBiz.get(String(b.id));
    if (resolveBusinessLifecycleStatus(b, extra) === "active") {
      activeBusinessIds.add(String(b.id));
    }
  }

  const planMap = new Map<string, any>((plans ?? []).map((p: any) => [p.id, p]));
  const priceOf = (s: any) => Number(planMap.get(s.plan_id)?.price ?? 0);
  const activeSubs = (subs ?? []).filter(
    (s: any) => s.status === "active" && activeBusinessIds.has(String(s.business_id)),
  );
  const mrr = activeSubs.reduce((sum: number, s: any) => sum + priceOf(s), 0);
  const referredIds = new Set((referrals ?? []).map((r: any) => r.business_id));
  const affiliateMrr = activeSubs
    .filter((s: any) => referredIds.has(s.business_id))
    .reduce((sum: number, s: any) => sum + priceOf(s), 0);
  const pendingCommissions = (commissions ?? [])
    .filter((c: any) => c.status === "pending" || c.status === "approved")
    .reduce((s: number, c: any) => s + Number(c.commission_amount ?? 0), 0);

  return {
    businesses: activeBusinessIds.size,
    totalBusinesses: (businesses ?? []).length,
    users: users ?? 0,
    activeSubscriptions: activeSubs.length,
    trials: (subs ?? []).filter(
      (s: any) => s.status === "trialing" && activeBusinessIds.has(String(s.business_id)),
    ).length,
    pastDue: (subs ?? []).filter(
      (s: any) =>
        ["past_due", "unpaid"].includes(s.status) && activeBusinessIds.has(String(s.business_id)),
    ).length,
    mrr: Math.round(mrr * 100) / 100,
    affiliateMrr: Math.round(affiliateMrr * 100) / 100,
    pendingCommissions: Math.round(pendingCommissions * 100) / 100,
    referredBusinesses: referredIds.size,
    partners: partners ?? 0,
    pendingApplications: pendingApplications ?? 0,
  };
}

export async function resolveAdminBusinessesList(admin: AdminClient) {
  const [
    { data: businesses },
    { data: subs },
    { data: plans },
    { data: members },
    { data: settingsRows },
    { data: onboardingRows },
    { data: profiles },
  ] = await Promise.all([
    admin.from("businesses").select("*").order("created_at", { ascending: false }).limit(500),
    admin
      .from("subscriptions")
      .select("business_id, status, plan_id, trial_ends_at, current_period_end"),
    admin.from("subscription_plans").select("id, name, slug, price"),
    admin.from("user_businesses").select("business_id, user_id, role, status"),
    admin.from("business_settings").select("business_id, extra"),
    admin.from("business_onboarding").select("business_id, completed"),
    admin.from("profiles").select("id, full_name, email"),
  ]);

  const planMap = new Map<string, any>((plans ?? []).map((p: any) => [p.id, p]));
  const subMap = new Map<string, any>((subs ?? []).map((s: any) => [s.business_id, s]));
  const extraMap = new Map<string, any>(
    (settingsRows ?? []).map((s: any) => [s.business_id, s.extra ?? {}]),
  );
  const onboardingMap = new Map<string, boolean>(
    (onboardingRows ?? []).map((o: any) => [o.business_id, Boolean(o.completed)]),
  );
  const profileMap = new Map<string, any>((profiles ?? []).map((p: any) => [p.id, p]));

  return {
    businesses: (businesses ?? []).map((b: any) => {
      const s = subMap.get(b.id);
      const extra = extraMap.get(b.id);
      const lifecycleStatus = resolveBusinessLifecycleStatus(b, extra);
      const bizMembers = (members ?? []).filter((m: any) => m.business_id === b.id);
      const ownerMember =
        bizMembers.find((m: any) => m.role === "owner" && m.status === "active") ??
        bizMembers.find((m: any) => m.role === "owner") ??
        null;
      const ownerUserId = (ownerMember?.user_id ?? b.created_by ?? null) as string | null;
      const ownerProfile = ownerUserId ? profileMap.get(ownerUserId) : null;
      const snapshotDeactivatedAt = extra?.deactivation_snapshot?.deactivatedAt ?? null;
      return {
        ...b,
        lifecycle_status: lifecycleStatus,
        deactivated_at: b.deactivated_at ?? snapshotDeactivatedAt ?? null,
        subscription_status: s?.status ?? "inactive",
        status: lifecycleStatus === "deactivated" ? "deactivated" : (s?.status ?? "inactive"),
        plan: planMap.get(s?.plan_id)?.name ?? "No active plan",
        price: Number(planMap.get(s?.plan_id)?.price ?? 0),
        trial_ends_at: s?.trial_ends_at ?? null,
        current_period_end: s?.current_period_end ?? null,
        members: bizMembers.length,
        onboarding_completed: onboardingMap.get(b.id) ?? false,
        owner_user_id: ownerUserId,
        owner_name: ownerProfile?.full_name ?? null,
        owner_email: ownerProfile?.email ?? null,
      };
    }),
  };
}

export async function resolveAdminUsersList(admin: AdminClient) {
  const [
    { data: profiles },
    { data: memberships },
    { data: businesses },
    { data: settingsRows },
    { data: platformAdmins },
  ] = await Promise.all([
    admin.from("profiles").select("*").order("created_at", { ascending: false }).limit(500),
    admin.from("user_businesses").select("user_id, business_id, role, status"),
    admin.from("businesses").select("id, name, status"),
    admin.from("business_settings").select("business_id, extra"),
    admin.from("platform_admins").select("user_id, status").eq("status", "active"),
  ]);

  const extraMap = new Map<string, any>(
    (settingsRows ?? []).map((s: any) => [s.business_id, s.extra ?? {}]),
  );
  const bizMap = new Map<string, { name: string; lifecycleStatus: BusinessLifecycleStatus }>(
    (businesses ?? []).map((b: any) => [
      b.id,
      {
        name: b.name,
        lifecycleStatus: resolveBusinessLifecycleStatus(b, extraMap.get(b.id)),
      },
    ]),
  );
  const activePlatformAdminIds = new Set<string>(
    (platformAdmins ?? []).map((pa: any) => String(pa.user_id)),
  );

  // Merge Auth users if any signed-up account lacks a synced profile row.
  const mergedProfiles = new Map<string, any>((profiles ?? []).map((p: any) => [String(p.id), p]));
  const listUsers = admin.auth?.admin?.listUsers;
  if (typeof listUsers === "function") {
    try {
      const { data: authData } = await listUsers.call(admin.auth.admin, { page: 1, perPage: 500 });
      for (const au of authData?.users ?? []) {
        if (!au?.id || mergedProfiles.has(String(au.id))) continue;
        mergedProfiles.set(String(au.id), {
          id: au.id,
          email: au.email ?? null,
          full_name:
            typeof au.user_metadata?.full_name === "string" ? au.user_metadata.full_name : null,
          created_at: au.created_at ?? new Date().toISOString(),
        });
      }
    } catch {
      // Non-fatal fallback to profiles only
    }
  }

  return {
    users: Array.from(mergedProfiles.values()).map((p: any) => ({
      ...p,
      is_platform_admin: activePlatformAdminIds.has(String(p.id)),
      memberships: (memberships ?? [])
        .filter((m: any) => m.user_id === p.id)
        .map((m: any) => {
          const bizInfo = bizMap.get(m.business_id);
          return {
            ...m,
            business_name: bizInfo?.name ?? "—",
            business_status: bizInfo?.lifecycleStatus ?? "active",
          };
        }),
    })),
  };
}

export async function inspectUserDeletion(
  admin: AdminClient,
  callerUserId: string,
  targetUserId: string,
): Promise<UserDeletionInspection> {
  const targetUser = await resolveProfileOrAuthUser(admin, targetUserId);
  if (!targetUser) throw new Error("User account was not found.");

  const [
    { data: platformAdminRow },
    { data: allMemberships },
    { data: businesses },
    { data: settingsRows },
    { data: allProfiles },
  ] = await Promise.all([
    admin
      .from("platform_admins")
      .select("user_id, status")
      .eq("user_id", targetUserId)
      .eq("status", "active")
      .maybeSingle(),
    admin.from("user_businesses").select("id, user_id, business_id, role, status"),
    admin.from("businesses").select("id, name, created_by, status"),
    admin.from("business_settings").select("business_id, extra"),
    admin.from("profiles").select("id, email, full_name").order("full_name"),
  ]);

  const extraMap = new Map<string, any>(
    (settingsRows ?? []).map((s: any) => [String(s.business_id), s.extra ?? {}]),
  );
  const bizMap = new Map<string, any>((businesses ?? []).map((b: any) => [String(b.id), b]));

  const membersByBiz = new Map<string, any[]>();
  for (const m of allMemberships ?? []) {
    const key = String(m.business_id);
    const list = membersByBiz.get(key) ?? [];
    list.push(m);
    membersByBiz.set(key, list);
  }

  const userMemberships = (allMemberships ?? []).filter(
    (m: any) => String(m.user_id) === targetUserId,
  );
  const blockingBusinesses: BlockingOwnedBusiness[] = [];
  const blockingSeen = new Set<string>();

  for (const b of businesses ?? []) {
    const bizId = String(b.id);
    const lifecycle = resolveBusinessLifecycleStatus(b, extraMap.get(bizId));
    if (lifecycle === "deactivated") continue;

    const bizMembers = membersByBiz.get(bizId) ?? [];
    const activeOwners = bizMembers.filter((m: any) => m.role === "owner" && m.status === "active");
    const otherActiveOwners = activeOwners.filter((m: any) => String(m.user_id) !== targetUserId);
    const targetIsActiveOwner = activeOwners.some((m: any) => String(m.user_id) === targetUserId);
    const targetIsSoleCreatorWithoutOwner =
      activeOwners.length === 0 && String(b.created_by) === targetUserId;

    if (
      (targetIsActiveOwner && otherActiveOwners.length === 0) ||
      targetIsSoleCreatorWithoutOwner
    ) {
      if (!blockingSeen.has(bizId)) {
        blockingSeen.add(bizId);
        blockingBusinesses.push({
          id: bizId,
          name: String(b.name),
          members: bizMembers.length,
          status: lifecycle,
        });
      }
    }
  }

  const isSelf = targetUserId === callerUserId;
  const isActivePlatformAdmin = Boolean(platformAdminRow?.user_id);

  return {
    user: targetUser,
    isSelf,
    isActivePlatformAdmin,
    canDelete: !isSelf && !isActivePlatformAdmin && blockingBusinesses.length === 0,
    blockingBusinesses,
    memberships: userMemberships.map((m: any) => {
      const biz = bizMap.get(String(m.business_id));
      const lifecycle = resolveBusinessLifecycleStatus(biz, extraMap.get(String(m.business_id)));
      return {
        businessId: String(m.business_id),
        businessName: String(biz?.name ?? "—"),
        role: String(m.role),
        status: String(m.status),
        businessLifecycle: lifecycle,
      };
    }),
    transferCandidates: (allProfiles ?? [])
      .filter((p: any) => String(p.id) !== targetUserId)
      .map((p: any) => ({
        id: String(p.id),
        email: (p.email as string | null) ?? null,
        fullName: (p.full_name as string | null) ?? null,
      })),
  };
}

export async function transferBusinessOwnership(
  admin: AdminClient,
  adminUserId: string,
  input: TransferOwnershipInput,
) {
  const { businessId, newOwnerUserId } = input;
  const previousAction = input.previousOwnerAction ?? "demote";

  const [{ data: biz, error: bizErr }, newOwner] = await Promise.all([
    admin.from("businesses").select("id, name, created_by").eq("id", businessId).maybeSingle(),
    resolveProfileOrAuthUser(admin, newOwnerUserId),
  ]);
  if (bizErr) throw new Error(bizErr.message);
  if (!biz?.id) throw new Error("Business was not found.");
  if (!newOwner) throw new Error("Selected new owner account was not found.");

  const { data: existingOwners, error: ownReadErr } = await admin
    .from("user_businesses")
    .select("id, user_id, role, status")
    .eq("business_id", businessId)
    .eq("role", "owner");
  if (ownReadErr) throw new Error(ownReadErr.message);

  const { error: upsertErr } = await admin.from("user_businesses").upsert(
    {
      business_id: businessId,
      user_id: newOwnerUserId,
      role: "owner",
      status: "active",
    },
    { onConflict: "user_id,business_id" },
  );
  if (upsertErr) throw new Error(extractErrorMessage(upsertErr, "Could not assign new owner."));

  const targetsToAdjust = (existingOwners ?? []).filter((m: any) => {
    const uid = String(m.user_id);
    if (uid === newOwnerUserId) return false;
    if (input.previousOwnerUserId) return uid === input.previousOwnerUserId;
    return true;
  });

  if (targetsToAdjust.length > 0) {
    const ids = targetsToAdjust.map((m: any) => m.id);
    if (previousAction === "remove") {
      const { error: delErr } = await admin.from("user_businesses").delete().in("id", ids);
      if (delErr) {
        throw new Error(extractErrorMessage(delErr, "Could not remove previous owner."));
      }
    } else {
      const { error: demoteErr } = await admin
        .from("user_businesses")
        .update({ role: "admin" })
        .in("id", ids);
      if (demoteErr) {
        throw new Error(extractErrorMessage(demoteErr, "Could not update previous owner role."));
      }
    }
  }

  const { error: bizUpdErr } = await admin
    .from("businesses")
    .update({ created_by: newOwnerUserId })
    .eq("id", businessId);
  if (bizUpdErr) throw new Error(extractErrorMessage(bizUpdErr, "Could not update shop creator."));

  await safeAuditLog(admin, {
    business_id: businessId,
    user_id: adminUserId,
    action: "admin_transfer_ownership",
    entity_type: "businesses",
    entity_id: businessId,
    metadata: {
      newOwnerUserId,
      newOwnerEmail: newOwner.email,
      previousOwnerAction: previousAction,
      previousOwnerUserId: input.previousOwnerUserId ?? null,
    },
  });

  return { ok: true, businessId, newOwnerUserId };
}

export async function setBusinessLifecycle(
  admin: AdminClient,
  adminUserId: string,
  input: { businessId: string; action: "deactivate" | "restore"; reason?: string },
) {
  const { businessId, action } = input;
  const [{ data: biz, error: bizErr }, { data: settingsRow }, { data: memberRows }] =
    await Promise.all([
      admin.from("businesses").select("*").eq("id", businessId).maybeSingle(),
      admin
        .from("business_settings")
        .select("business_id, extra")
        .eq("business_id", businessId)
        .maybeSingle(),
      admin
        .from("user_businesses")
        .select("id, user_id, role, status")
        .eq("business_id", businessId),
    ]);

  if (bizErr) throw new Error(bizErr.message);
  if (!biz?.id) throw new Error("Business was not found.");

  const prevExtra =
    settingsRow?.extra && typeof settingsRow.extra === "object"
      ? (settingsRow.extra as Record<string, any>)
      : {};
  const currentLifecycle = resolveBusinessLifecycleStatus(biz, prevExtra);
  const nowIso = new Date().toISOString();

  if (action === "deactivate") {
    if (currentLifecycle === "deactivated") {
      return { ok: true, businessId, lifecycleStatus: "deactivated" as const };
    }

    const snapshot = {
      deactivatedAt: nowIso,
      deactivatedBy: adminUserId,
      reason: input.reason?.trim() || null,
      priorMembers: (memberRows ?? []).map((m: any) => ({
        id: m.id,
        user_id: m.user_id,
        role: m.role,
        status: m.status,
      })),
    };

    const nextExtra = {
      ...prevExtra,
      deactivation_snapshot: snapshot,
    };

    if (settingsRow) {
      const { error: setErr } = await admin
        .from("business_settings")
        .update({ extra: nextExtra })
        .eq("business_id", businessId);
      if (setErr) {
        throw new Error(extractErrorMessage(setErr, "Could not store deactivation snapshot."));
      }
    } else {
      const preset = defaultsForType(String(biz.type || "other"));
      const { error: setErr } = await admin.from("business_settings").upsert(
        {
          business_id: businessId,
          ...DEFAULT_SETTINGS,
          ...preset,
          extra: nextExtra,
        },
        { onConflict: "business_id" },
      );
      if (setErr) {
        throw new Error(extractErrorMessage(setErr, "Could not initialize deactivation state."));
      }
    }

    const activeMemberIds = (memberRows ?? [])
      .filter((m: any) => m.status !== "suspended")
      .map((m: any) => m.id);
    if (activeMemberIds.length > 0) {
      const { error: memErr } = await admin
        .from("user_businesses")
        .update({ status: "suspended" })
        .in("id", activeMemberIds);
      if (memErr) {
        throw new Error(extractErrorMessage(memErr, "Could not suspend business memberships."));
      }
    }

    const { error: bizUpdErr } = await admin
      .from("businesses")
      .update({
        status: "deactivated",
        deactivated_at: nowIso,
        deactivated_by: adminUserId,
      })
      .eq("id", businessId);
    if (bizUpdErr && !isMissingBusinessesLifecycleColumnError(bizUpdErr)) {
      throw new Error(extractErrorMessage(bizUpdErr, "Could not deactivate business."));
    }

    await safeAuditLog(admin, {
      business_id: businessId,
      user_id: adminUserId,
      action: "admin_deactivate_business",
      entity_type: "businesses",
      entity_id: businessId,
      metadata: { reason: input.reason?.trim() || null },
    });

    return { ok: true, businessId, lifecycleStatus: "deactivated" as const };
  }

  // Restore business
  if (currentLifecycle === "active") {
    return { ok: true, businessId, lifecycleStatus: "active" as const };
  }

  const snapshot = prevExtra.deactivation_snapshot as
    | {
        priorMembers?: Array<{ id?: string; user_id: string; status: string }>;
      }
    | undefined;

  const priorByUserId = new Map<string, string>(
    (snapshot?.priorMembers ?? []).map((m) => [String(m.user_id), String(m.status || "active")]),
  );

  for (const m of memberRows ?? []) {
    const targetStatus =
      priorByUserId.get(String(m.user_id)) ?? (m.status === "suspended" ? "active" : m.status);
    if (targetStatus !== m.status) {
      const { error: memRestoreErr } = await admin
        .from("user_businesses")
        .update({ status: targetStatus })
        .eq("id", m.id);
      if (memRestoreErr) {
        throw new Error(
          extractErrorMessage(memRestoreErr, "Could not restore business memberships."),
        );
      }
    }
  }

  const cleanedExtra = { ...prevExtra };
  delete cleanedExtra.deactivation_snapshot;

  if (settingsRow) {
    const { error: setErr } = await admin
      .from("business_settings")
      .update({ extra: cleanedExtra })
      .eq("business_id", businessId);
    if (setErr) {
      throw new Error(extractErrorMessage(setErr, "Could not clear deactivation snapshot."));
    }
  }

  const { error: bizUpdErr } = await admin
    .from("businesses")
    .update({
      status: "active",
      deactivated_at: null,
      deactivated_by: null,
    })
    .eq("id", businessId);
  if (bizUpdErr && !isMissingBusinessesLifecycleColumnError(bizUpdErr)) {
    throw new Error(extractErrorMessage(bizUpdErr, "Could not restore business."));
  }

  await safeAuditLog(admin, {
    business_id: businessId,
    user_id: adminUserId,
    action: "admin_restore_business",
    entity_type: "businesses",
    entity_id: businessId,
    metadata: {},
  });

  return { ok: true, businessId, lifecycleStatus: "active" as const };
}

export async function setUpUserBusinessByAdmin(
  admin: AdminClient,
  adminUserId: string,
  input: AdminUserSetupInput,
) {
  const cleanName = input.shopName.trim();
  if (!cleanName) throw new Error("Enter a shop name.");

  const targetUser = await resolveProfileOrAuthUser(admin, input.targetUserId);
  if (!targetUser) throw new Error("Selected owner user was not found.");

  let existingBizId = input.existingBusinessId ?? null;
  if (existingBizId) {
    const [{ data: existingBiz, error: readErr }, { data: settingsRow }] = await Promise.all([
      admin.from("businesses").select("*").eq("id", existingBizId).maybeSingle(),
      admin
        .from("business_settings")
        .select("extra")
        .eq("business_id", existingBizId)
        .maybeSingle(),
    ]);
    if (readErr) throw new Error(readErr.message);
    if (!existingBiz?.id) throw new Error("Target business was not found.");
    if (resolveBusinessLifecycleStatus(existingBiz, settingsRow?.extra) === "deactivated") {
      throw new Error("Restore this business before changing its setup.");
    }
  }

  const appUrl = getCanonicalAppUrl();

  if (input.mode === "full") {
    if (
      !input.country ||
      !input.countryName ||
      !input.packCountryCode ||
      !input.taxStatus ||
      !input.currencyCode ||
      !input.timezone
    ) {
      throw new Error("Country, tax status, currency, and timezone are required for full setup.");
    }

    const result = await performServerShopSetup(
      admin,
      targetUser.id,
      targetUser.email,
      {
        dbType: input.dbType,
        shopName: cleanName,
        country: input.country,
        countryName: input.countryName,
        packCountryCode: input.packCountryCode,
        taxStatus: input.taxStatus,
        currencyCode: input.currencyCode,
        timezone: input.timezone,
        city: input.city ?? "",
        multiShop: Boolean(input.multiShop),
        createNew: !existingBizId,
        businessId: existingBizId,
      },
      undefined,
      { allowAdminOverride: true },
    );

    if (existingBizId) {
      await admin.from("user_businesses").upsert(
        {
          business_id: result.businessId,
          user_id: targetUser.id,
          role: "owner",
          status: "active",
        },
        { onConflict: "user_id,business_id" },
      );
      await admin
        .from("businesses")
        .update({ created_by: targetUser.id })
        .eq("id", result.businessId);
    }

    await safeAuditLog(admin, {
      business_id: result.businessId,
      user_id: adminUserId,
      action: "admin_setup_business_full",
      entity_type: "businesses",
      entity_id: result.businessId,
      metadata: {
        targetUserId: targetUser.id,
        targetEmail: targetUser.email,
        createdNew: result.createdNew,
      },
    });

    return {
      ok: true,
      mode: "full" as const,
      businessId: result.businessId,
      createdNew: result.createdNew,
      onboardingUrl: `${appUrl}/dashboard`,
    };
  }

  // Starter Shell mode
  const cleanCountry = (input.country ?? "PH").trim().toUpperCase();
  const cleanCurrency = (input.currencyCode ?? "PHP").trim().toUpperCase();
  const cleanTimezone = (input.timezone ?? "Asia/Manila").trim();
  const cleanCity = (input.city ?? "").trim();

  let createdNew = false;
  if (existingBizId) {
    const { error: updErr } = await admin
      .from("businesses")
      .update({
        name: cleanName,
        type: input.dbType,
        country: cleanCountry,
        currency: cleanCurrency,
        timezone: cleanTimezone,
        address: cleanCity || null,
        created_by: targetUser.id,
      })
      .eq("id", existingBizId);
    if (updErr) throw new Error(extractErrorMessage(updErr, "Could not update starter shop."));
  } else {
    createdNew = true;
    const { data: inserted, error: insErr } = await admin
      .from("businesses")
      .insert({
        name: cleanName,
        type: input.dbType,
        country: cleanCountry,
        currency: cleanCurrency,
        timezone: cleanTimezone,
        address: cleanCity || null,
        created_by: targetUser.id,
      })
      .select("id")
      .single();
    if (insErr || !inserted?.id) {
      if (
        insErr &&
        String(insErr.code ?? "") === "23502" &&
        String(insErr.message ?? "").includes("user_id")
      ) {
        throw new Error(
          "Database trigger handle_new_business requires the latest SQL migration before admin shop creation.",
        );
      }
      throw new Error(extractErrorMessage(insErr, "Could not create starter shop."));
    }
    existingBizId = String(inserted.id);
  }

  const { error: memErr } = await admin.from("user_businesses").upsert(
    {
      business_id: existingBizId,
      user_id: targetUser.id,
      role: "owner",
      status: "active",
    },
    { onConflict: "user_id,business_id" },
  );
  if (memErr) throw new Error(extractErrorMessage(memErr, "Could not assign shop ownership."));

  try {
    await admin.rpc("seed_business_defaults", { _business_id: existingBizId });
  } catch {
    // Non-fatal; trial, warehouse, and onboarding state are guaranteed below.
  }

  await ensureTrialSubscription(admin, existingBizId).catch(() => null);

  const { data: whRows } = await admin
    .from("warehouses")
    .select("id")
    .eq("business_id", existingBizId)
    .limit(1);
  if (!whRows?.length) {
    try {
      await admin.from("warehouses").insert({
        business_id: existingBizId,
        name: cleanName,
        location: cleanCity || null,
        type: "store",
        is_default: true,
        is_active: true,
      });
    } catch {
      // Non-fatal default location creation
    }
  }

  const { error: onbErr } = await admin.from("business_onboarding").upsert(
    {
      business_id: existingBizId,
      completed: false,
      completed_at: null,
      current_step: 1,
    },
    { onConflict: "business_id" },
  );
  if (onbErr) throw new Error(extractErrorMessage(onbErr, "Could not initialize onboarding."));

  await safeAuditLog(admin, {
    business_id: existingBizId,
    user_id: adminUserId,
    action: "admin_setup_business_starter",
    entity_type: "businesses",
    entity_id: existingBizId,
    metadata: {
      targetUserId: targetUser.id,
      targetEmail: targetUser.email,
      createdNew,
    },
  });

  return {
    ok: true,
    mode: "starter" as const,
    businessId: existingBizId,
    createdNew,
    onboardingUrl: `${appUrl}/setup`,
  };
}

export async function deleteUserAccountByAdmin(
  admin: AdminClient,
  callerUserId: string,
  targetUserId: string,
) {
  const inspection = await inspectUserDeletion(admin, callerUserId, targetUserId);
  if (inspection.isSelf) {
    throw new Error("You cannot delete your own active admin account.");
  }
  if (inspection.isActivePlatformAdmin) {
    throw new Error("Suspend or remove platform admin access before deleting this user.");
  }
  if (inspection.blockingBusinesses.length > 0) {
    const names = inspection.blockingBusinesses.map((b) => b.name).join(", ");
    throw new Error(
      `Transfer ownership or deactivate these businesses before deleting this user: ${names}.`,
    );
  }

  // Decouple optional foreign-key references before deleting the Supabase Auth record.
  try {
    const { error: nsaErr } = await admin
      .from("negative_stock_approvals")
      .update({ approved_by: null })
      .eq("approved_by", targetUserId);
    if (nsaErr && !isMissingRelationOrColumnError(nsaErr)) {
      // If approved_by is still NOT NULL on an un-migrated DB, deleteUser will surface a clear error.
    }
  } catch {
    // Table may not exist yet on partially migrated databases.
  }

  try {
    await admin
      .from("platform_admins")
      .delete()
      .eq("user_id", targetUserId)
      .neq("status", "active");
  } catch {
    // Non-fatal cleanup
  }

  const { error: memDelErr } = await admin
    .from("user_businesses")
    .delete()
    .eq("user_id", targetUserId);
  if (memDelErr) {
    throw new Error(extractErrorMessage(memDelErr, "Could not clear user memberships."));
  }

  const deleteUserFn = admin.auth?.admin?.deleteUser;
  if (typeof deleteUserFn === "function") {
    const { error: authDelErr } = await deleteUserFn.call(admin.auth.admin, targetUserId);
    if (authDelErr && !/not found|user_not_found/i.test(String(authDelErr.message ?? ""))) {
      throw new Error(
        extractErrorMessage(
          authDelErr,
          "Could not delete the authentication record. Apply pending database migrations and try again.",
        ),
      );
    }
  }

  const { error: profDelErr } = await admin.from("profiles").delete().eq("id", targetUserId);
  if (profDelErr) {
    throw new Error(extractErrorMessage(profDelErr, "Could not delete user profile."));
  }

  return { ok: true, deletedUserId: targetUserId };
}

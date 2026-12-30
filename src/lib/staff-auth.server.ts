/* eslint-disable @typescript-eslint/no-explicit-any */
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { readServerEnv } from "@/lib/env";
import {
  normalizeStaffLoginEmail,
  resolveStaffHomeRoute,
  staffPositionToAppRole,
  type StaffLoginResult,
  type StaffWorkspaceOption,
} from "@/lib/staff-auth";
import {
  normalizeStaffRole,
  STAFF_PIN_LOCKOUT_MS,
  STAFF_PIN_MAX_FAILED_ATTEMPTS,
  validateStaffPin,
} from "@/lib/staff-pins";
import { resolveBusinessLifecycleStatus } from "@/lib/platform-admin.server";
import { parseFallbackPinMap, verifyServerStaffPinHash } from "@/lib/staff-pins.server";

type AttemptRecord = {
  failedAttempts: number;
  lockedUntilMs: number | null;
};

const memoryAttemptStore = new Map<string, AttemptRecord>();

type MatchedStaffCandidate = {
  employeeId: string;
  businessId: string;
  businessName: string;
  businessType: string | null;
  fullName: string;
  position: string;
  userId: string | null;
  memberRole: string | null;
  memberStatus: string | null;
};

export interface StaffPinSignInDeps {
  admin: any;
  supabaseUrl: string;
  publishableKey: string;
  nowMs?: () => number;
  createPublicClient?: (url: string, key: string) => any;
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

function defaultCreatePublicClient(supabaseUrl: string, publishableKey: string) {
  return createClient<Database>(supabaseUrl, publishableKey, {
    global: { fetch: supabaseFetch(publishableKey) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function hashEmailKey(email: string): string {
  return crypto.createHash("sha256").update(email).digest("hex");
}

function computePinDigest(businessId: string, pin: string): string {
  return crypto.createHash("sha256").update(`${businessId}:${pin}`).digest("hex");
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

function isMissingRelationOrFunction(
  error: { code?: string; message?: string } | null | undefined,
) {
  if (!error) return false;
  const code = String(error.code ?? "");
  const msg = String(error.message ?? "").toLowerCase();
  return (
    code === "42703" ||
    code === "42883" ||
    code === "42P01" ||
    code === "PGRST202" ||
    code === "PGRST205" ||
    msg.includes("could not find the function") ||
    msg.includes("does not exist")
  );
}

async function readAttemptState(
  admin: any,
  emailHash: string,
  nowMs: number,
): Promise<AttemptRecord> {
  try {
    const { data, error } = await admin
      .from("staff_email_login_attempts")
      .select("failed_attempts, locked_until")
      .eq("email_hash", emailHash)
      .maybeSingle();
    if (!error) {
      if (!data) {
        return { failedAttempts: 0, lockedUntilMs: null };
      }
      const lockedMs = data.locked_until ? Date.parse(String(data.locked_until)) : NaN;
      if (Number.isFinite(lockedMs) && lockedMs <= nowMs) {
        return { failedAttempts: 0, lockedUntilMs: null };
      }
      return {
        failedAttempts: Number(data.failed_attempts ?? 0),
        lockedUntilMs: Number.isFinite(lockedMs) ? lockedMs : null,
      };
    }
    if (error && !isMissingRelationOrFunction(error)) {
      // fall through to memory fallback
    }
  } catch {
    // fall through to memory fallback
  }
  const mem = memoryAttemptStore.get(emailHash);
  if (!mem) return { failedAttempts: 0, lockedUntilMs: null };
  if (mem.lockedUntilMs && mem.lockedUntilMs <= nowMs) {
    return { failedAttempts: 0, lockedUntilMs: null };
  }
  return mem;
}

async function writeAttemptState(
  admin: any,
  emailHash: string,
  next: AttemptRecord,
  nowMs: number,
): Promise<void> {
  if (next.failedAttempts === 0 && !next.lockedUntilMs) {
    memoryAttemptStore.delete(emailHash);
  } else {
    memoryAttemptStore.set(emailHash, next);
  }
  try {
    if (next.failedAttempts === 0 && !next.lockedUntilMs) {
      await admin.from("staff_email_login_attempts").delete().eq("email_hash", emailHash);
      return;
    }
    await admin.from("staff_email_login_attempts").upsert(
      {
        email_hash: emailHash,
        failed_attempts: next.failedAttempts,
        locked_until: next.lockedUntilMs ? new Date(next.lockedUntilMs).toISOString() : null,
        updated_at: new Date(nowMs).toISOString(),
      },
      { onConflict: "email_hash" },
    );
  } catch {
    // memory store already updated if table not yet migrated
  }
}

async function findMatchedCandidates(
  admin: any,
  cleanEmail: string,
  cleanPin: string,
): Promise<MatchedStaffCandidate[]> {
  // Primary path: Postgres pgcrypto crypt() verification via service_role-only RPC
  const rpcRes = await admin.rpc("verify_staff_email_pin_login", {
    _email: cleanEmail,
    _pin: cleanPin,
  });

  if (!rpcRes.error && Array.isArray(rpcRes.data)) {
    return (rpcRes.data as any[]).map((row) => ({
      employeeId: String(row.employee_id),
      businessId: String(row.business_id),
      businessName: String(row.business_name ?? "My Shop"),
      businessType: row.business_type ? String(row.business_type) : null,
      fullName: String(row.full_name ?? cleanEmail),
      position: String(row.position ?? "Cashier"),
      userId: row.user_id ? String(row.user_id) : null,
      memberRole: row.member_role ? String(row.member_role) : null,
      memberStatus: row.member_status ? String(row.member_status) : null,
    }));
  }

  if (rpcRes.error && !isMissingRelationOrFunction(rpcRes.error)) {
    throw new Error(rpcRes.error.message || "Could not verify staff PIN.");
  }

  // Fallback path (pre-migration compatibility): query employees + staff_pin_credentials
  // and verify salted per-business SHA-256 PIN digest with timingSafeEqual.
  const { data: empRows, error: empErr } = await admin
    .from("employees")
    .select("id, business_id, full_name, position, email, user_id, status")
    .ilike("email", cleanEmail)
    .eq("status", "active");
  if (empErr) throw new Error(empErr.message);

  const employees = (empRows ?? []) as Array<{
    id: string;
    business_id: string;
    full_name: string;
    position: string | null;
    email: string | null;
    user_id: string | null;
  }>;
  if (!employees.length) return [];

  const empIds = employees.map((e) => e.id);
  const bizIds = Array.from(new Set(employees.map((e) => e.business_id)));

  const [credRes, bizRes, settingsRes] = await Promise.all([
    admin
      .from("staff_pin_credentials")
      .select("employee_id, business_id, pin_digest")
      .in("employee_id", empIds),
    admin.from("businesses").select("id, name, type").in("id", bizIds),
    admin.from("business_settings").select("business_id, extra").in("business_id", bizIds),
  ]);
  if (credRes.error && !isMissingRelationOrFunction(credRes.error)) {
    throw new Error(credRes.error.message);
  }
  if (bizRes.error) throw new Error(bizRes.error.message);

  const credByEmpId = new Map<string, { business_id: string; pin_digest: string }>();
  for (const c of (credRes.data ?? []) as Array<{
    employee_id: string;
    business_id: string;
    pin_digest: string;
  }>) {
    credByEmpId.set(c.employee_id, c);
  }

  const fallbackCredsByBizId = new Map<string, ReturnType<typeof parseFallbackPinMap>>();
  const settingsExtraByBizId = new Map<string, Record<string, any> | null>();
  if (!settingsRes.error) {
    for (const s of (settingsRes.data ?? []) as Array<{
      business_id: string;
      extra: unknown;
    }>) {
      const bizIdKey = String(s.business_id);
      fallbackCredsByBizId.set(bizIdKey, parseFallbackPinMap(s.extra));
      settingsExtraByBizId.set(
        bizIdKey,
        s.extra && typeof s.extra === "object" && !Array.isArray(s.extra)
          ? (s.extra as Record<string, any>)
          : null,
      );
    }
  }

  const bizById = new Map<
    string,
    { id: string; name: string; type: string | null; status?: string | null }
  >();
  for (const b of (bizRes.data ?? []) as Array<{
    id: string;
    name: string;
    type: string | null;
    status?: string | null;
  }>) {
    bizById.set(b.id, b);
  }

  const userIds = Array.from(
    new Set(employees.map((e) => e.user_id).filter((id): id is string => Boolean(id))),
  );
  const membershipMap = new Map<string, { role: string | null; status: string | null }>();
  if (userIds.length > 0) {
    const { data: ubRows } = await admin
      .from("user_businesses")
      .select("business_id, user_id, role, status")
      .in("business_id", bizIds)
      .in("user_id", userIds);
    for (const ub of (ubRows ?? []) as Array<{
      business_id: string;
      user_id: string;
      role: string | null;
      status: string | null;
    }>) {
      membershipMap.set(`${ub.business_id}:${ub.user_id}`, {
        role: ub.role,
        status: ub.status,
      });
    }
  }

  const matched: MatchedStaffCandidate[] = [];
  const seenBusinessIds = new Set<string>();
  for (const emp of employees) {
    if (normalizeStaffLoginEmail(emp.email ?? "") !== cleanEmail) continue;
    const biz = bizById.get(emp.business_id);
    if (!biz) continue;
    const lifecycleStatus = resolveBusinessLifecycleStatus(
      biz,
      settingsExtraByBizId.get(emp.business_id),
    );
    if (lifecycleStatus === "deactivated") continue;
    const cred = credByEmpId.get(emp.id);
    const tableMatched = Boolean(
      cred &&
      cred.business_id === emp.business_id &&
      timingSafeHexEqual(
        computePinDigest(emp.business_id, cleanPin),
        String(cred.pin_digest ?? ""),
      ),
    );
    const fallbackEntry = fallbackCredsByBizId.get(emp.business_id)?.[emp.id];
    const fallbackMatched = Boolean(
      fallbackEntry && verifyServerStaffPinHash(cleanPin, fallbackEntry.pinHash),
    );
    if (!tableMatched && !fallbackMatched) continue;
    if (seenBusinessIds.has(emp.business_id)) continue;
    seenBusinessIds.add(emp.business_id);

    const member = emp.user_id ? membershipMap.get(`${emp.business_id}:${emp.user_id}`) : undefined;
    matched.push({
      employeeId: emp.id,
      businessId: emp.business_id,
      businessName: biz.name || "My Shop",
      businessType: biz.type ?? null,
      fullName: emp.full_name || cleanEmail,
      position: emp.position || "Cashier",
      userId: emp.user_id ?? null,
      memberRole: member?.role ?? null,
      memberStatus: member?.status ?? null,
    });
  }

  return matched;
}

async function resolveOrProvisionAuthUser(
  admin: any,
  email: string,
  fullName: string,
  existingUserId: string | null,
): Promise<string> {
  if (existingUserId) {
    return existingUserId;
  }

  // Check profiles table first (fast indexed lookup)
  try {
    const { data: profileRow } = await admin
      .from("profiles")
      .select("id")
      .ilike("email", email)
      .maybeSingle();
    if (profileRow?.id) {
      return String(profileRow.id);
    }
  } catch {
    // ignore and try createUser / listUsers
  }

  // Create confirmed user with zero manual signup required
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: {
      full_name: fullName,
      staff_pin_login: true,
    },
  });

  if (!createErr && created?.user?.id) {
    return String(created.user.id);
  }

  const isAlreadyRegistered =
    createErr?.code === "email_exists" ||
    /already (registered|exists)/i.test(String(createErr?.message ?? ""));

  if (!isAlreadyRegistered) {
    throw new Error(createErr?.message ?? "Could not prepare your staff sign-in account.");
  }

  // Account already exists in auth.users — look up user id cleanly
  let page = 1;
  const perPage = 200;
  while (page <= 10) {
    const { data: listData, error: listErr } = await admin.auth.admin.listUsers({
      page,
      perPage,
    });
    if (listErr) break;
    const users = (listData?.users ?? []) as Array<{ id: string; email?: string | null }>;
    const found = users.find((u) => normalizeStaffLoginEmail(u.email ?? "") === email);
    if (found?.id) return String(found.id);
    if (users.length < perPage) break;
    page += 1;
  }

  throw new Error("Could not locate your existing staff account. Contact the business owner.");
}

export async function performStaffPinSignIn(
  deps: StaffPinSignInDeps,
  input: {
    email: string;
    pin: string;
    businessId?: string;
  },
): Promise<StaffLoginResult> {
  const nowMs = (deps.nowMs ?? Date.now)();
  const cleanEmail = normalizeStaffLoginEmail(input.email);
  const cleanPin = String(input.pin ?? "").trim();

  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      status: "error",
      code: "invalid_email",
      message: "Please enter a valid work email address.",
    };
  }

  const pinErr = validateStaffPin(cleanPin, { required: true });
  if (pinErr) {
    return { status: "error", code: "invalid_pin", message: pinErr };
  }

  const emailHash = hashEmailKey(cleanEmail);
  const attempt = await readAttemptState(deps.admin, emailHash, nowMs);
  if (attempt.lockedUntilMs && attempt.lockedUntilMs > nowMs) {
    return {
      status: "error",
      code: "locked",
      message: "Too many incorrect PIN attempts. Try again in 15 minutes.",
    };
  }

  const allMatched = await findMatchedCandidates(deps.admin, cleanEmail, cleanPin);

  if (allMatched.length === 0) {
    const nextFailed = attempt.failedAttempts + 1;
    const lockedUntilMs =
      nextFailed >= STAFF_PIN_MAX_FAILED_ATTEMPTS ? nowMs + STAFF_PIN_LOCKOUT_MS : null;
    await writeAttemptState(
      deps.admin,
      emailHash,
      {
        failedAttempts: lockedUntilMs ? 0 : nextFailed,
        lockedUntilMs,
      },
      nowMs,
    );
    return {
      status: "error",
      code: lockedUntilMs ? "locked" : "invalid_credentials",
      message: lockedUntilMs
        ? "Too many incorrect PIN attempts. Locked for 15 minutes."
        : "Invalid email or staff PIN. Check with your shop owner if needed.",
    };
  }

  // Exclude workspaces where an existing membership was explicitly suspended/revoked
  const activeWorkspaces = allMatched.filter((m) => !m.memberStatus || m.memberStatus === "active");
  if (activeWorkspaces.length === 0) {
    return {
      status: "error",
      code: "access_suspended",
      message: "Your access to this workspace is currently suspended. Contact the business owner.",
    };
  }

  // Valid PIN — clear lockout counter
  await writeAttemptState(deps.admin, emailHash, { failedAttempts: 0, lockedUntilMs: null }, nowMs);

  const options: StaffWorkspaceOption[] = activeWorkspaces.map((m) => ({
    businessId: m.businessId,
    businessName: m.businessName,
    businessType: m.businessType,
    employeeId: m.employeeId,
    fullName: m.fullName,
    position: m.position,
    role: staffPositionToAppRole(m.position, m.memberRole),
    staffRole: normalizeStaffRole(m.position),
  }));

  if (options.length > 1 && !input.businessId) {
    return {
      status: "choose_workspace",
      workspaces: options,
    };
  }

  const targetCandidate = input.businessId
    ? activeWorkspaces.find((w) => w.businessId === input.businessId)
    : activeWorkspaces[0];

  if (!targetCandidate) {
    return {
      status: "error",
      code: "workspace_not_found",
      message: "Selected workspace was not found for your email and PIN.",
    };
  }

  const authUserId = await resolveOrProvisionAuthUser(
    deps.admin,
    cleanEmail,
    targetCandidate.fullName,
    targetCandidate.userId,
  );

  // Bind employee record to auth user when unlinked
  if (!targetCandidate.userId || targetCandidate.userId !== authUserId) {
    await deps.admin
      .from("employees")
      .update({ user_id: authUserId })
      .eq("id", targetCandidate.employeeId)
      .eq("business_id", targetCandidate.businessId);
  }

  // Ensure active user_businesses membership with owner-granted role
  const { data: existingMembership, error: membershipErr } = await deps.admin
    .from("user_businesses")
    .select("id, role, status")
    .eq("business_id", targetCandidate.businessId)
    .eq("user_id", authUserId)
    .maybeSingle();
  if (membershipErr) {
    throw new Error(membershipErr.message || "Could not verify workspace membership.");
  }

  let effectiveRole = staffPositionToAppRole(targetCandidate.position, targetCandidate.memberRole);

  if (existingMembership) {
    if (existingMembership.status !== "active") {
      return {
        status: "error",
        code: "access_suspended",
        message:
          "Your access to this workspace is currently suspended. Contact the business owner.",
      };
    }
    effectiveRole = staffPositionToAppRole(targetCandidate.position, existingMembership.role);
  } else {
    let pendingInviteId: string | null = null;
    try {
      const { data: inviteRow } = await deps.admin
        .from("team_invitations")
        .select("id, role, expires_at")
        .eq("business_id", targetCandidate.businessId)
        .ilike("email", cleanEmail)
        .eq("status", "pending")
        .maybeSingle();
      if (inviteRow?.id) {
        const expMs = inviteRow.expires_at ? Date.parse(String(inviteRow.expires_at)) : NaN;
        if (!Number.isFinite(expMs) || expMs > nowMs) {
          effectiveRole = staffPositionToAppRole(
            targetCandidate.position,
            inviteRow.role ? String(inviteRow.role) : null,
          );
          pendingInviteId = String(inviteRow.id);
        }
      }
    } catch {
      // ignore if team_invitations lookup fails
    }

    const { error: insertMemberErr } = await deps.admin.from("user_businesses").insert({
      business_id: targetCandidate.businessId,
      user_id: authUserId,
      role: effectiveRole,
      status: "active",
    });
    if (insertMemberErr) {
      const msg = String(insertMemberErr.message ?? "");
      if (/limit reached|does not allow additional/i.test(msg)) {
        return {
          status: "error",
          code: "seat_limit",
          message: "This shop's team seat limit has been reached. Ask the owner to check Billing.",
        };
      }
      throw new Error(msg || "Could not grant workspace access.");
    }

    if (pendingInviteId) {
      try {
        await deps.admin
          .from("team_invitations")
          .update({ status: "accepted", accepted_at: new Date(nowMs).toISOString() })
          .eq("id", pendingInviteId)
          .eq("business_id", targetCandidate.businessId);
      } catch {
        // non-fatal
      }
    }
  }

  // Mint real Supabase session via one-time magiclink token verification (preserves any existing user password)
  const { data: linkData, error: linkErr } = await deps.admin.auth.admin.generateLink({
    type: "magiclink",
    email: cleanEmail,
  });
  const tokenHash = linkData?.properties?.hashed_token ?? linkData?.properties?.email_otp ?? null;
  if (linkErr || !tokenHash) {
    throw new Error(linkErr?.message ?? "Could not start staff sign-in session.");
  }

  const publicClient = (deps.createPublicClient ?? defaultCreatePublicClient)(
    deps.supabaseUrl,
    deps.publishableKey,
  );
  const { data: otpData, error: otpErr } = await publicClient.auth.verifyOtp({
    token_hash: String(tokenHash),
    type: "magiclink",
  });
  if (otpErr || !otpData?.session?.access_token || !otpData?.session?.refresh_token) {
    throw new Error(otpErr?.message ?? "Could not verify staff sign-in session.");
  }

  try {
    await deps.admin.from("audit_logs").insert({
      business_id: targetCandidate.businessId,
      user_id: authUserId,
      user_email: cleanEmail,
      action: "staff_pin_login",
      module: "auth",
      record_id: targetCandidate.employeeId,
      new_value: {
        role: effectiveRole,
        employee_name: targetCandidate.fullName,
      },
    });
  } catch {
    // audit logging must never break login
  }

  const resolvedStaffRole = normalizeStaffRole(targetCandidate.position);
  return {
    status: "authenticated",
    businessId: targetCandidate.businessId,
    businessName: targetCandidate.businessName,
    employeeId: targetCandidate.employeeId,
    fullName: targetCandidate.fullName,
    role: effectiveRole,
    staffRole: resolvedStaffRole,
    redirectTo: resolveStaffHomeRoute(effectiveRole, resolvedStaffRole),
    session: {
      access_token: otpData.session.access_token,
      refresh_token: otpData.session.refresh_token,
    },
  };
}

export async function runServerStaffPinSignIn(input: {
  email: string;
  pin: string;
  businessId?: string;
}): Promise<StaffLoginResult> {
  const { assertSupabaseAdminReady } = await import("@/lib/supabase-recovery.server");
  assertSupabaseAdminReady();
  const supabaseUrl = readServerEnv("SUPABASE_URL");
  const publishableKey = readServerEnv("SUPABASE_PUBLISHABLE_KEY");
  if (!supabaseUrl || !publishableKey) {
    throw new Error("Supabase public client configuration is missing.");
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return performStaffPinSignIn(
    {
      admin: supabaseAdmin,
      supabaseUrl,
      publishableKey,
    },
    input,
  );
}

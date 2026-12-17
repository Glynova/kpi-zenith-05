/* eslint-disable @typescript-eslint/no-explicit-any */
import crypto from "node:crypto";

import {
  normalizeStaffRole,
  STAFF_PIN_FALLBACK_EXTRA_KEY,
  STAFF_PIN_LOCKOUT_MS,
  STAFF_PIN_MAX_FAILED_ATTEMPTS,
  validateStaffPin,
  type StaffPinVerifyResult,
} from "@/lib/staff-pins";

export interface FallbackPinRecord {
  pinHash: string;
  updatedAt: string;
  updatedBy?: string | null;
}

type AttemptState = {
  failedAttempts: number;
  lockedUntilMs: number | null;
};

const workspacePinAttempts = new Map<string, AttemptState>();

export interface StaffPinServerDeps {
  db: any;
  userClient: any;
  userId: string;
  hasAdminConfig: boolean;
  nowMs?: () => number;
}

export function hashServerStaffPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(pin, salt, 32).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyServerStaffPinHash(pin: string, storedHash: string): boolean {
  const parts = String(storedHash ?? "").split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex || expectedHex.length !== 64) return false;
  try {
    const derived = crypto.scryptSync(pin, salt, 32);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function parseFallbackPinMap(extra: unknown): Record<string, FallbackPinRecord> {
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return {};
  const raw = (extra as Record<string, unknown>)[STAFF_PIN_FALLBACK_EXTRA_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, FallbackPinRecord> = {};
  for (const [empId, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== "object" || Array.isArray(val)) continue;
    const rec = val as Record<string, unknown>;
    if (typeof rec.pinHash === "string" && rec.pinHash.startsWith("scrypt:")) {
      out[empId] = {
        pinHash: rec.pinHash,
        updatedAt: typeof rec.updatedAt === "string" ? rec.updatedAt : new Date().toISOString(),
        updatedBy: typeof rec.updatedBy === "string" ? rec.updatedBy : null,
      };
    }
  }
  return out;
}

async function assertActiveMembership(
  deps: StaffPinServerDeps,
  businessId: string,
): Promise<{ role: string }> {
  const reader = deps.hasAdminConfig ? deps.db : deps.userClient;
  const { data, error } = await reader
    .from("user_businesses")
    .select("role, status")
    .eq("business_id", businessId)
    .eq("user_id", deps.userId)
    .eq("status", "active")
    .maybeSingle();

  if (error || !data) {
    throw new Error("You must be an active member of this business.");
  }
  return { role: String(data.role ?? "employee").toLowerCase() };
}

async function readBusinessSettingsExtra(
  client: any,
  businessId: string,
): Promise<{ exists: boolean; extra: Record<string, unknown> }> {
  const { data, error } = await client
    .from("business_settings")
    .select("business_id, extra")
    .eq("business_id", businessId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || "Could not load business settings.");
  }

  const rawExtra =
    data?.extra && typeof data.extra === "object" && !Array.isArray(data.extra)
      ? { ...(data.extra as Record<string, unknown>) }
      : {};
  return { exists: Boolean(data), extra: rawExtra };
}

export async function runGetStaffPinStatusesFallback(
  deps: StaffPinServerDeps,
  input: { businessId: string },
): Promise<Array<{ employee_id: string; has_pin: boolean; updated_at: string | null }>> {
  await assertActiveMembership(deps, input.businessId);
  const client = deps.hasAdminConfig ? deps.db : deps.userClient;

  const [{ data: employees, error: empErr }, settingsRes] = await Promise.all([
    client.from("employees").select("id").eq("business_id", input.businessId),
    readBusinessSettingsExtra(client, input.businessId),
  ]);

  if (empErr) {
    throw new Error(empErr.message || "Could not load staff records.");
  }

  const pinMap = parseFallbackPinMap(settingsRes.extra);
  return ((employees ?? []) as Array<{ id: string }>).map((emp) => {
    const rec = pinMap[emp.id];
    return {
      employee_id: String(emp.id),
      has_pin: Boolean(rec),
      updated_at: rec?.updatedAt ?? null,
    };
  });
}

export async function runSetStaffPinFallback(
  deps: StaffPinServerDeps,
  input: { businessId: string; employeeId: string; pin: string | null },
): Promise<{ ok: true; hasPin: boolean }> {
  const membership = await assertActiveMembership(deps, input.businessId);
  if (!["owner", "admin", "manager"].includes(membership.role)) {
    throw new Error("Only an Owner, Admin, or Manager can set staff PINs.");
  }

  const cleanPin = String(input.pin ?? "").trim();
  if (cleanPin) {
    const err = validateStaffPin(cleanPin, { required: true });
    if (err) throw new Error(err);
  }

  const client = deps.hasAdminConfig ? deps.db : deps.userClient;
  const { data: employeeRow, error: empErr } = await client
    .from("employees")
    .select("id")
    .eq("id", input.employeeId)
    .eq("business_id", input.businessId)
    .maybeSingle();

  if (empErr || !employeeRow?.id) {
    throw new Error("Staff member not found in this business.");
  }

  const settingsState = await readBusinessSettingsExtra(client, input.businessId);
  const pinMap = parseFallbackPinMap(settingsState.extra);

  if (cleanPin) {
    // Prune stale credentials for removed employees while verifying uniqueness against active staff
    const { data: activeEmployees } = await client
      .from("employees")
      .select("id")
      .eq("business_id", input.businessId);
    const activeIds = new Set(
      ((activeEmployees ?? []) as Array<{ id: string }>).map((e) => String(e.id)),
    );

    for (const [otherId, entry] of Object.entries(pinMap)) {
      if (otherId === input.employeeId) continue;
      if (!activeIds.has(otherId)) {
        delete pinMap[otherId];
        continue;
      }
      if (verifyServerStaffPinHash(cleanPin, entry.pinHash)) {
        throw new Error("This PIN is already assigned to another staff member.");
      }
    }

    const nowIso = new Date((deps.nowMs ?? Date.now)()).toISOString();
    pinMap[input.employeeId] = {
      pinHash: hashServerStaffPin(cleanPin),
      updatedAt: nowIso,
      updatedBy: deps.userId,
    };
  } else {
    delete pinMap[input.employeeId];
  }

  const nextExtra = {
    ...settingsState.extra,
    [STAFF_PIN_FALLBACK_EXTRA_KEY]: pinMap,
  };

  const writeRes = settingsState.exists
    ? await client
        .from("business_settings")
        .update({ extra: nextExtra })
        .eq("business_id", input.businessId)
    : await client.from("business_settings").insert({
        business_id: input.businessId,
        extra: nextExtra,
      });

  if (writeRes.error) {
    const msg = String(writeRes.error.message ?? "");
    if (/row-level security|permission denied/i.test(msg)) {
      throw new Error("Only Owners or Admins can save staff PIN settings right now.");
    }
    throw new Error(msg || "Could not save staff PIN.");
  }

  try {
    await client.from("audit_logs").insert({
      business_id: input.businessId,
      user_id: deps.userId,
      action: cleanPin ? "set_staff_pin" : "clear_staff_pin",
      module: "employees",
      record_id: input.employeeId,
      new_value: { has_pin: Boolean(cleanPin), fallback: true },
    });
  } catch {
    // non-fatal audit log insert
  }

  return { ok: true, hasPin: Boolean(cleanPin) };
}

export async function runVerifyStaffPinFallback(
  deps: StaffPinServerDeps,
  input: {
    businessId: string;
    pin: string;
    requiredRoles?: string[] | null;
    employeeId?: string | null;
  },
): Promise<StaffPinVerifyResult> {
  await assertActiveMembership(deps, input.businessId);
  const nowMs = (deps.nowMs ?? Date.now)();
  const attemptKey = `${input.businessId}:${deps.userId}`;
  const currentAttempt = workspacePinAttempts.get(attemptKey);

  if (currentAttempt?.lockedUntilMs && currentAttempt.lockedUntilMs > nowMs) {
    return {
      verified: false,
      message: "PIN attempts are temporarily locked. Try again in a few minutes.",
    };
  }

  const cleanPin = String(input.pin ?? "").trim();
  const validationErr = validateStaffPin(cleanPin, { required: true });
  if (validationErr) {
    return { verified: false, message: validationErr };
  }

  const client = deps.hasAdminConfig ? deps.db : deps.userClient;
  const [settingsState, empRes] = await Promise.all([
    readBusinessSettingsExtra(client, input.businessId),
    client
      .from("employees")
      .select("id, full_name, position, status")
      .eq("business_id", input.businessId)
      .eq("status", "active"),
  ]);

  if (empRes.error) {
    throw new Error(empRes.error.message || "Could not verify staff PIN.");
  }

  const pinMap = parseFallbackPinMap(settingsState.extra);
  const employees = (empRes.data ?? []) as Array<{
    id: string;
    full_name: string;
    position: string | null;
  }>;

  let matchedEmp: { id: string; full_name: string; position: string | null } | null = null;
  for (const emp of employees) {
    if (input.employeeId && emp.id !== input.employeeId) continue;
    const entry = pinMap[emp.id];
    if (!entry) continue;
    if (verifyServerStaffPinHash(cleanPin, entry.pinHash)) {
      matchedEmp = emp;
      break;
    }
  }

  if (!matchedEmp) {
    const failed = (currentAttempt?.failedAttempts ?? 0) + 1;
    const lockedUntilMs =
      failed >= STAFF_PIN_MAX_FAILED_ATTEMPTS ? nowMs + STAFF_PIN_LOCKOUT_MS : null;
    workspacePinAttempts.set(attemptKey, {
      failedAttempts: lockedUntilMs ? 0 : failed,
      lockedUntilMs,
    });
    return {
      verified: false,
      message: lockedUntilMs
        ? "Too many incorrect PINs. Locked for 15 minutes."
        : input.employeeId
          ? "Incorrect PIN for this staff member."
          : "Invalid staff PIN.",
    };
  }

  workspacePinAttempts.delete(attemptKey);

  const staffRole = normalizeStaffRole(matchedEmp.position);
  if (input.requiredRoles && input.requiredRoles.length > 0) {
    const allowed = new Set(input.requiredRoles.map((r) => r.trim().toLowerCase()));
    const posLower = String(matchedEmp.position ?? "")
      .trim()
      .toLowerCase();
    const roleLower = staffRole.toLowerCase();
    const isAdminPos = posLower.includes("admin") && allowed.has("manager");
    if (!allowed.has(roleLower) && !allowed.has(posLower) && !isAdminPos) {
      return {
        verified: false,
        employeeId: matchedEmp.id,
        fullName: matchedEmp.full_name,
        role: staffRole,
        message: "A Manager or Owner PIN is required for this approval.",
      };
    }
  }

  return {
    verified: true,
    employeeId: matchedEmp.id,
    fullName: matchedEmp.full_name,
    role: staffRole,
    position: matchedEmp.position || staffRole,
  };
}

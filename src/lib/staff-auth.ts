import { canAccessRoute, type AppRole } from "@/lib/permissions";
import {
  hashPreviewStaffPin,
  normalizeStaffRole,
  STAFF_PIN_LOCKOUT_MS,
  STAFF_PIN_MAX_FAILED_ATTEMPTS,
  validateStaffPin,
  type PreviewStaffPinAttempt,
  type PreviewStaffPinCredential,
  type StaffRoleLabel,
} from "@/lib/staff-pins";

export const APP_ROLE_VALUES: readonly AppRole[] = [
  "owner",
  "admin",
  "manager",
  "accountant",
  "hr",
  "cashier",
  "inventory_staff",
  "warehouse_staff",
  "employee",
  "auditor",
] as const;

export interface StaffWorkspaceOption {
  businessId: string;
  businessName: string;
  businessType?: string | null;
  employeeId: string;
  fullName: string;
  position: string;
  role: AppRole;
  staffRole: StaffRoleLabel;
}

export type StaffLoginResult =
  | {
      status: "authenticated";
      businessId: string;
      businessName: string;
      employeeId: string;
      fullName: string;
      role: AppRole;
      staffRole: StaffRoleLabel;
      redirectTo: string;
      session?: {
        access_token: string;
        refresh_token: string;
      };
    }
  | {
      status: "choose_workspace";
      workspaces: StaffWorkspaceOption[];
    }
  | {
      status: "error";
      code: string;
      message: string;
    };

export function isAppRole(value: unknown): value is AppRole {
  return typeof value === "string" && (APP_ROLE_VALUES as readonly string[]).includes(value);
}

export function normalizeStaffLoginEmail(raw: string): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase();
}

export function formatAppRoleLabel(role: AppRole): string {
  switch (role) {
    case "owner":
      return "Owner";
    case "admin":
      return "Admin";
    case "manager":
      return "Manager";
    case "accountant":
      return "Accountant";
    case "hr":
      return "HR";
    case "cashier":
      return "Cashier";
    case "inventory_staff":
      return "Inventory staff";
    case "warehouse_staff":
      return "Warehouse staff";
    case "auditor":
      return "Auditor";
    case "employee":
      return "Staff";
  }
}

/**
 * Resolves the workspace AppRole granted to a staff member.
 * Honors an existing active `user_businesses.role` when already assigned by the owner;
 * otherwise maps the employee's `position` to the corresponding AppRole.
 */
export function staffPositionToAppRole(
  position: string | null | undefined,
  existingMemberRole?: string | null,
): AppRole {
  const existing = String(existingMemberRole ?? "")
    .trim()
    .toLowerCase();
  if (isAppRole(existing)) {
    return existing;
  }

  const pos = String(position ?? "")
    .trim()
    .toLowerCase();
  if (!pos) return "cashier";
  if (pos.includes("owner") || pos.includes("admin")) return "admin";
  if (pos.includes("manager") || pos.includes("supervisor")) return "manager";
  if (pos.includes("accountant") || pos.includes("bookkeeper") || pos.includes("finance")) {
    return "accountant";
  }
  if (/\bhr\b/.test(pos) || pos.includes("human resource") || pos.includes("payroll")) {
    return "hr";
  }
  if (pos.includes("warehouse")) return "warehouse_staff";
  if (pos.includes("stock") || pos.includes("inventory")) return "inventory_staff";
  if (pos.includes("auditor")) return "auditor";
  if (pos === "employee" || pos === "staff" || pos.includes("regular")) return "employee";
  return "cashier";
}

export function isRegularTimeClockOnly(params: {
  workspaceRole?: AppRole | null;
  staffRole?: string | null;
}): boolean {
  if (isManagementWorkspaceRole(params.workspaceRole)) return false;
  const raw = String(params.staffRole ?? "")
    .trim()
    .toLowerCase();
  if (!raw) return false;
  return raw === "regular" || raw.includes("regular");
}

/**
 * Computes the dedicated landing route for a staff member based on the role granted
 * by the business owner, verified against route RBAC permissions so no role lands
 * on a blocked page.
 */
export function resolveStaffHomeRoute(role: AppRole, staffRole?: string | null): string {
  if (isRegularTimeClockOnly({ workspaceRole: role, staffRole })) {
    return "/time-clock";
  }
  let candidate: string;
  switch (role) {
    case "cashier":
      candidate = "/cashier-home";
      break;
    case "warehouse_staff":
    case "inventory_staff":
      candidate = "/stock";
      break;
    case "hr":
      candidate = "/employees";
      break;
    default:
      candidate = "/dashboard";
      break;
  }

  if (canAccessRoute(role, candidate)) {
    return candidate;
  }
  const fallbacks = ["/cashier-home", "/pos", "/stock", "/employees", "/dashboard", "/settings"];
  for (const path of fallbacks) {
    if (canAccessRoute(role, path)) return path;
  }
  return "/settings";
}

export function isManagementWorkspaceRole(role: AppRole | null | undefined): boolean {
  return role === "owner" || role === "admin" || role === "manager";
}

export function shouldAutoRedirectAfterTimeIn(
  role: AppRole | null | undefined,
  action: "time_in" | "time_out",
): boolean {
  return role === "cashier" && action === "time_in";
}

export interface PreviewStaffLoginShopInput {
  businessId: string;
  shopName: string;
  staff: ReadonlyArray<{
    id: string;
    name: string;
    email?: string | null;
    role: string;
  }>;
  credentials: ReadonlyArray<PreviewStaffPinCredential>;
}

/**
 * Pure verification helper for local preview mode when Supabase credentials are absent.
 */
export function verifyPreviewStaffEmailPin(args: {
  email: string;
  pin: string;
  shops: ReadonlyArray<PreviewStaffLoginShopInput>;
  businessId?: string | null;
  attempt?: PreviewStaffPinAttempt | null;
  nowMs?: number;
}): {
  result: StaffLoginResult;
  nextAttempt: PreviewStaffPinAttempt;
} {
  const nowMs = args.nowMs ?? Date.now();
  const curAttempt: PreviewStaffPinAttempt = args.attempt ?? {
    failedAttempts: 0,
    lockedUntil: null,
  };

  if (curAttempt.lockedUntil) {
    const lockedMs = Date.parse(curAttempt.lockedUntil);
    if (Number.isFinite(lockedMs) && lockedMs > nowMs) {
      return {
        result: {
          status: "error",
          code: "locked",
          message: "Too many incorrect attempts. Try again in 15 minutes.",
        },
        nextAttempt: curAttempt,
      };
    }
  }

  const cleanEmail = normalizeStaffLoginEmail(args.email);
  const cleanPin = String(args.pin ?? "").trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return {
      result: {
        status: "error",
        code: "invalid_email",
        message: "Please enter a valid work email address.",
      },
      nextAttempt: curAttempt,
    };
  }

  const pinErr = validateStaffPin(cleanPin, { required: true });
  if (pinErr) {
    return {
      result: { status: "error", code: "invalid_pin", message: pinErr },
      nextAttempt: curAttempt,
    };
  }

  const matched: StaffWorkspaceOption[] = [];
  for (const shop of args.shops) {
    const digest = hashPreviewStaffPin(shop.businessId, cleanPin);
    for (const member of shop.staff) {
      if (normalizeStaffLoginEmail(member.email ?? "") !== cleanEmail) continue;
      const hasCred = shop.credentials.some(
        (c) => c.employeeId === member.id && c.pinDigest === digest,
      );
      if (!hasCred) continue;
      const role = staffPositionToAppRole(member.role);
      matched.push({
        businessId: shop.businessId,
        businessName: shop.shopName || "My Shop",
        employeeId: member.id,
        fullName: member.name,
        position: member.role,
        role,
        staffRole: normalizeStaffRole(member.role),
      });
    }
  }

  if (matched.length === 0) {
    const failed = curAttempt.failedAttempts + 1;
    const lockedUntil =
      failed >= STAFF_PIN_MAX_FAILED_ATTEMPTS
        ? new Date(nowMs + STAFF_PIN_LOCKOUT_MS).toISOString()
        : null;
    return {
      result: {
        status: "error",
        code: lockedUntil ? "locked" : "invalid_credentials",
        message: lockedUntil
          ? "Too many incorrect attempts. Locked for 15 minutes."
          : "Invalid email or staff PIN. Ask your shop owner to verify your email and PIN.",
      },
      nextAttempt: {
        failedAttempts: lockedUntil ? 0 : failed,
        lockedUntil,
      },
    };
  }

  if (matched.length > 1 && !args.businessId) {
    return {
      result: {
        status: "choose_workspace",
        workspaces: matched,
      },
      nextAttempt: { failedAttempts: 0, lockedUntil: null },
    };
  }

  const selected = args.businessId
    ? matched.find((w) => w.businessId === args.businessId)
    : matched[0];
  if (!selected) {
    return {
      result: {
        status: "error",
        code: "workspace_not_found",
        message: "Selected workspace was not found for this email and PIN.",
      },
      nextAttempt: { failedAttempts: 0, lockedUntil: null },
    };
  }

  return {
    result: {
      status: "authenticated",
      businessId: selected.businessId,
      businessName: selected.businessName,
      employeeId: selected.employeeId,
      fullName: selected.fullName,
      role: selected.role,
      staffRole: selected.staffRole,
      redirectTo: resolveStaffHomeRoute(selected.role, selected.staffRole),
    },
    nextAttempt: { failedAttempts: 0, lockedUntil: null },
  };
}

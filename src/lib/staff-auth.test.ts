import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import { canAccessRoute } from "@/lib/permissions";
import {
  APP_ROLE_VALUES,
  formatAppRoleLabel,
  isManagementWorkspaceRole,
  isRegularTimeClockOnly,
  normalizeStaffLoginEmail,
  resolveStaffHomeRoute,
  shouldAutoRedirectAfterTimeIn,
  staffPositionToAppRole,
  verifyPreviewStaffEmailPin,
  type PreviewStaffLoginShopInput,
} from "@/lib/staff-auth";
import { performStaffPinSignIn } from "@/lib/staff-auth.server";
import { hashPreviewStaffPin, STAFF_PIN_FALLBACK_EXTRA_KEY } from "@/lib/staff-pins";
import { hashServerStaffPin } from "@/lib/staff-pins.server";

function sha256Hex(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function createTableBuilder(
  table: string,
  state: {
    attempts: Map<string, { failed_attempts: number; locked_until: string | null }>;
    employees: Array<{
      id: string;
      business_id: string;
      full_name: string;
      position: string | null;
      email: string | null;
      user_id: string | null;
      status: string;
    }>;
    credentials: Array<{ employee_id: string; business_id: string; pin_digest: string }>;
    businesses: Array<{ id: string; name: string; type: string | null; status?: string | null }>;
    businessesMissingStatusColumn?: boolean;
    memberships: Array<{
      id: string;
      business_id: string;
      user_id: string;
      role: string;
      status: string;
    }>;
    profiles: Array<{ id: string; email: string }>;
    invitations: Array<{
      id: string;
      business_id: string;
      email: string;
      role: string;
      status: string;
      expires_at: string;
      accepted_at?: string | null;
    }>;
    settings?: Array<{ business_id: string; extra: Record<string, unknown> }>;
    auditLogs: Array<Record<string, unknown>>;
    seatLimitError?: boolean;
    credentialsMissing?: boolean;
  },
) {
  const filters: Array<{ kind: "eq" | "ilike" | "in"; col: string; val: unknown }> = [];
  let mode: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  let selectedCols: string | null = null;
  let payload: unknown = null;

  const matchesRow = (row: Record<string, unknown>) =>
    filters.every((f) => {
      const colVal = row[f.col];
      if (f.kind === "eq") return colVal === f.val;
      if (f.kind === "ilike") {
        return String(colVal ?? "").toLowerCase() === String(f.val ?? "").toLowerCase();
      }
      if (f.kind === "in") {
        return Array.isArray(f.val) && f.val.includes(colVal);
      }
      return true;
    });

  const execute = async (): Promise<{
    data: unknown;
    error: { code?: string; message: string } | null;
  }> => {
    if (table === "staff_email_login_attempts") {
      const eqHash = filters.find((f) => f.col === "email_hash")?.val as string | undefined;
      if (mode === "delete" && eqHash) {
        state.attempts.delete(eqHash);
        return { data: null, error: null };
      }
      if (mode === "upsert" && payload && typeof payload === "object") {
        const p = payload as {
          email_hash: string;
          failed_attempts: number;
          locked_until: string | null;
        };
        state.attempts.set(p.email_hash, {
          failed_attempts: p.failed_attempts,
          locked_until: p.locked_until,
        });
        return { data: null, error: null };
      }
      if (mode === "select" && eqHash) {
        const rec = state.attempts.get(eqHash);
        return {
          data: rec
            ? { failed_attempts: rec.failed_attempts, locked_until: rec.locked_until }
            : null,
          error: null,
        };
      }
    }

    if (table === "employees") {
      if (mode === "update" && payload && typeof payload === "object") {
        const patch = payload as Record<string, unknown>;
        for (const emp of state.employees) {
          if (matchesRow(emp as unknown as Record<string, unknown>)) {
            Object.assign(emp, patch);
          }
        }
        return { data: null, error: null };
      }
      return {
        data: state.employees.filter((row) =>
          matchesRow(row as unknown as Record<string, unknown>),
        ),
        error: null,
      };
    }

    if (table === "staff_pin_credentials") {
      if (state.credentialsMissing) {
        return {
          data: null,
          error: {
            code: "PGRST205",
            message: "Could not find the table public.staff_pin_credentials",
          },
        };
      }
      return {
        data: state.credentials.filter((row) =>
          matchesRow(row as unknown as Record<string, unknown>),
        ),
        error: null,
      };
    }

    if (table === "business_settings") {
      return {
        data: (state.settings ?? []).filter((row) =>
          matchesRow(row as unknown as Record<string, unknown>),
        ),
        error: null,
      };
    }

    if (table === "businesses") {
      if (
        state.businessesMissingStatusColumn &&
        selectedCols &&
        selectedCols
          .split(",")
          .map((c) => c.trim())
          .includes("status")
      ) {
        return {
          data: null,
          error: {
            code: "42703",
            message: 'column "status" of relation "businesses" does not exist',
          },
        };
      }
      return {
        data: state.businesses.filter((row) =>
          matchesRow(row as unknown as Record<string, unknown>),
        ),
        error: null,
      };
    }

    if (table === "user_businesses") {
      if (mode === "insert" && payload && typeof payload === "object") {
        if (state.seatLimitError) {
          return {
            data: null,
            error: { message: "Team seat limit reached for this subscription plan." },
          };
        }
        const row = payload as {
          business_id: string;
          user_id: string;
          role: string;
          status: string;
        };
        state.memberships.push({
          id: `ub-${state.memberships.length + 1}`,
          ...row,
        });
        return { data: null, error: null };
      }
      return {
        data: state.memberships.filter((row) =>
          matchesRow(row as unknown as Record<string, unknown>),
        ),
        error: null,
      };
    }

    if (table === "profiles") {
      return {
        data: state.profiles.filter((row) => matchesRow(row as unknown as Record<string, unknown>)),
        error: null,
      };
    }

    if (table === "team_invitations") {
      if (mode === "update" && payload && typeof payload === "object") {
        const patch = payload as Record<string, unknown>;
        for (const inv of state.invitations) {
          if (matchesRow(inv as unknown as Record<string, unknown>)) {
            Object.assign(inv, patch);
          }
        }
        return { data: null, error: null };
      }
      return {
        data: state.invitations.filter((row) =>
          matchesRow(row as unknown as Record<string, unknown>),
        ),
        error: null,
      };
    }

    if (table === "audit_logs" && mode === "insert" && payload) {
      state.auditLogs.push(payload as Record<string, unknown>);
      return { data: null, error: null };
    }

    return { data: [], error: null };
  };

  const builder = {
    select: (cols?: string) => {
      mode = "select";
      selectedCols = cols ?? null;
      return builder;
    },
    insert: (p: unknown) => {
      mode = "insert";
      payload = p;
      return execute();
    },
    update: (p: unknown) => {
      mode = "update";
      payload = p;
      return builder;
    },
    upsert: (p: unknown) => {
      mode = "upsert";
      payload = p;
      return execute();
    },
    delete: () => {
      mode = "delete";
      return builder;
    },
    eq: (col: string, val: unknown) => {
      filters.push({ kind: "eq", col, val });
      return builder;
    },
    ilike: (col: string, val: unknown) => {
      filters.push({ kind: "ilike", col, val });
      return builder;
    },
    in: (col: string, val: unknown) => {
      filters.push({ kind: "in", col, val });
      return builder;
    },
    maybeSingle: async () => {
      const res = await execute();
      const first = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
      return { data: first, error: res.error };
    },
    then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
      execute().then(resolve, reject),
  };

  return builder;
}

describe("staff-auth role resolution and routing", () => {
  it("normalizes login email consistently", () => {
    expect(normalizeStaffLoginEmail("  Cashier.One@Shop.COM ")).toBe("cashier.one@shop.com");
  });

  it("maps employee positions to valid AppRoles and preserves owner-granted member roles", () => {
    expect(staffPositionToAppRole("Cashier")).toBe("cashier");
    expect(staffPositionToAppRole("Warehouse Clerk")).toBe("warehouse_staff");
    expect(staffPositionToAppRole("Inventory Encoder")).toBe("inventory_staff");
    expect(staffPositionToAppRole("HR & Payroll Specialist")).toBe("hr");
    expect(staffPositionToAppRole("Branch Manager")).toBe("manager");
    expect(staffPositionToAppRole("Store Admin")).toBe("admin");
    expect(staffPositionToAppRole("Bookkeeper")).toBe("accountant");
    expect(staffPositionToAppRole("Auditor")).toBe("auditor");
    expect(staffPositionToAppRole("Staff")).toBe("employee");
    expect(staffPositionToAppRole("Regular")).toBe("employee");
    // Owner-assigned membership role overrides position text
    expect(staffPositionToAppRole("Cashier", "manager")).toBe("manager");
  });

  it("routes every AppRole only to a route permitted by RBAC and locks Regular staff to /time-clock", () => {
    expect(resolveStaffHomeRoute("cashier")).toBe("/cashier-home");
    expect(resolveStaffHomeRoute("warehouse_staff")).toBe("/stock");
    expect(resolveStaffHomeRoute("inventory_staff")).toBe("/stock");
    expect(resolveStaffHomeRoute("hr")).toBe("/employees");
    expect(resolveStaffHomeRoute("manager")).toBe("/dashboard");
    expect(resolveStaffHomeRoute("accountant")).toBe("/dashboard");
    expect(resolveStaffHomeRoute("employee")).toBe("/dashboard");
    expect(resolveStaffHomeRoute("employee", "Regular")).toBe("/time-clock");

    expect(isRegularTimeClockOnly({ workspaceRole: "employee", staffRole: "Regular" })).toBe(true);
    expect(isRegularTimeClockOnly({ workspaceRole: "cashier", staffRole: "Regular" })).toBe(true);
    expect(isRegularTimeClockOnly({ workspaceRole: "employee", staffRole: "Cashier" })).toBe(false);
    expect(isRegularTimeClockOnly({ workspaceRole: "employee", staffRole: null })).toBe(false);
    expect(isRegularTimeClockOnly({ workspaceRole: "owner", staffRole: "Regular" })).toBe(false);
    expect(isRegularTimeClockOnly({ workspaceRole: "manager", staffRole: "Regular" })).toBe(false);

    for (const role of APP_ROLE_VALUES) {
      const home = resolveStaffHomeRoute(role);
      expect(canAccessRoute(role, home)).toBe(true);
      expect(formatAppRoleLabel(role).length).toBeGreaterThan(0);
    }
  });

  it("limits Time Clock self-status and workspace continue controls to owners, admins, and managers", () => {
    expect(isManagementWorkspaceRole("owner")).toBe(true);
    expect(isManagementWorkspaceRole("admin")).toBe(true);
    expect(isManagementWorkspaceRole("manager")).toBe(true);
    expect(isManagementWorkspaceRole("cashier")).toBe(false);
    expect(isManagementWorkspaceRole("employee")).toBe(false);
    expect(isManagementWorkspaceRole(null)).toBe(false);
  });

  it("auto-redirects only cashiers after time_in so time_out stays visible", () => {
    expect(shouldAutoRedirectAfterTimeIn("cashier", "time_in")).toBe(true);
    expect(shouldAutoRedirectAfterTimeIn("cashier", "time_out")).toBe(false);
    expect(shouldAutoRedirectAfterTimeIn("owner", "time_in")).toBe(false);
    expect(shouldAutoRedirectAfterTimeIn("manager", "time_in")).toBe(false);
  });
});

describe("verifyPreviewStaffEmailPin", () => {
  const shops: PreviewStaffLoginShopInput[] = [
    {
      businessId: "biz-1",
      shopName: "North Bakery",
      staff: [
        { id: "emp-1", name: "Ana Cruz", email: "ana@bakery.com", role: "Cashier" },
        { id: "emp-2", name: "Ben Santos", email: "ben@bakery.com", role: "Warehouse Staff" },
        { id: "emp-reg", name: "Leo Reyes", email: "leo@bakery.com", role: "Regular" },
      ],
      credentials: [
        {
          employeeId: "emp-1",
          pinDigest: hashPreviewStaffPin("biz-1", "4827"),
          updatedAt: "2026-12-17T00:00:00.000Z",
        },
        {
          employeeId: "emp-2",
          pinDigest: hashPreviewStaffPin("biz-1", "5591"),
          updatedAt: "2026-12-17T00:00:00.000Z",
        },
        {
          employeeId: "emp-reg",
          pinDigest: hashPreviewStaffPin("biz-1", "7744"),
          updatedAt: "2026-12-17T00:00:00.000Z",
        },
      ],
    },
    {
      businessId: "biz-2",
      shopName: "South Bakery",
      staff: [{ id: "emp-3", name: "Ana Cruz", email: "ana@bakery.com", role: "Manager" }],
      credentials: [
        {
          employeeId: "emp-3",
          pinDigest: hashPreviewStaffPin("biz-2", "4827"),
          updatedAt: "2026-12-17T00:00:00.000Z",
        },
      ],
    },
  ];

  it("authenticates a single matching business and redirects to role home", () => {
    const out = verifyPreviewStaffEmailPin({
      email: "BEN@BAKERY.COM",
      pin: "5591",
      shops,
    });
    expect(out.result.status).toBe("authenticated");
    if (out.result.status === "authenticated") {
      expect(out.result.businessId).toBe("biz-1");
      expect(out.result.role).toBe("warehouse_staff");
      expect(out.result.redirectTo).toBe("/stock");
    }

    const regularOut = verifyPreviewStaffEmailPin({
      email: "leo@bakery.com",
      pin: "7744",
      shops,
    });
    expect(regularOut.result.status).toBe("authenticated");
    if (regularOut.result.status === "authenticated") {
      expect(regularOut.result.businessId).toBe("biz-1");
      expect(regularOut.result.role).toBe("employee");
      expect(regularOut.result.staffRole).toBe("Regular");
      expect(regularOut.result.redirectTo).toBe("/time-clock");
    }
  });

  it("returns choose_workspace only when email and PIN match multiple shops", () => {
    const first = verifyPreviewStaffEmailPin({
      email: "ana@bakery.com",
      pin: "4827",
      shops,
    });
    expect(first.result.status).toBe("choose_workspace");
    if (first.result.status === "choose_workspace") {
      expect(first.result.workspaces).toHaveLength(2);
    }

    const picked = verifyPreviewStaffEmailPin({
      email: "ana@bakery.com",
      pin: "4827",
      businessId: "biz-2",
      shops,
    });
    expect(picked.result.status).toBe("authenticated");
    if (picked.result.status === "authenticated") {
      expect(picked.result.businessId).toBe("biz-2");
      expect(picked.result.role).toBe("manager");
      expect(picked.result.redirectTo).toBe("/dashboard");
    }
  });

  it("locks out after 5 failed attempts for 15 minutes", () => {
    let attempt = undefined;
    const baseMs = Date.parse("2026-12-17T08:00:00.000Z");
    for (let i = 0; i < 5; i++) {
      const res = verifyPreviewStaffEmailPin({
        email: "ben@bakery.com",
        pin: "0000",
        shops,
        attempt,
        nowMs: baseMs + i * 1000,
      });
      attempt = res.nextAttempt;
      expect(res.result.status).toBe("error");
      if (i === 4 && res.result.status === "error") {
        expect(res.result.code).toBe("locked");
      }
    }

    const lockedTry = verifyPreviewStaffEmailPin({
      email: "ben@bakery.com",
      pin: "5591",
      shops,
      attempt,
      nowMs: baseMs + 60_000,
    });
    expect(lockedTry.result.status).toBe("error");
    if (lockedTry.result.status === "error") {
      expect(lockedTry.result.code).toBe("locked");
    }

    const afterExpiry = verifyPreviewStaffEmailPin({
      email: "ben@bakery.com",
      pin: "5591",
      shops,
      attempt,
      nowMs: baseMs + 16 * 60_000,
    });
    expect(afterExpiry.result.status).toBe("authenticated");
  });
});

describe("performStaffPinSignIn server flow", () => {
  const BIZ_A = "11111111-1111-4111-8111-111111111111";
  const BIZ_B = "22222222-2222-4222-8222-222222222222";
  const EMP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const EMP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  function makeMockDeps(options?: {
    rpcRows?: Array<Record<string, unknown>>;
    rpcMissing?: boolean;
    existingAuthUserId?: string;
    seatLimitError?: boolean;
    invitations?: Array<{
      id: string;
      business_id: string;
      email: string;
      role: string;
      status: string;
      expires_at: string;
      accepted_at?: string | null;
    }>;
    settings?: Array<{ business_id: string; extra: Record<string, unknown> }>;
    credentialsMissing?: boolean;
    businessesMissingStatusColumn?: boolean;
    initialMemberships?: Array<{
      id: string;
      business_id: string;
      user_id: string;
      role: string;
      status: string;
    }>;
  }) {
    const state = {
      attempts: new Map<string, { failed_attempts: number; locked_until: string | null }>(),
      employees: [
        {
          id: EMP_A,
          business_id: BIZ_A,
          full_name: "Maria Cashier",
          position: "Cashier",
          email: "maria@shop.com",
          user_id: options?.existingAuthUserId ?? null,
          status: "active",
        },
        {
          id: EMP_B,
          business_id: BIZ_B,
          full_name: "Maria Warehouse",
          position: "Warehouse Staff",
          email: "maria@shop.com",
          user_id: options?.existingAuthUserId ?? null,
          status: "active",
        },
      ],
      credentials: [
        { employee_id: EMP_A, business_id: BIZ_A, pin_digest: sha256Hex(`${BIZ_A}:2468`) },
        { employee_id: EMP_B, business_id: BIZ_B, pin_digest: sha256Hex(`${BIZ_B}:2468`) },
      ],
      businesses: options?.businessesMissingStatusColumn
        ? [
            { id: BIZ_A, name: "Downtown Store", type: "retail" },
            { id: BIZ_B, name: "Central Depot", type: "wholesale" },
          ]
        : [
            { id: BIZ_A, name: "Downtown Store", type: "retail", status: "active" },
            { id: BIZ_B, name: "Central Depot", type: "wholesale", status: "active" },
          ],
      businessesMissingStatusColumn: options?.businessesMissingStatusColumn,
      memberships: options?.initialMemberships ? [...options.initialMemberships] : [],
      profiles: options?.existingAuthUserId
        ? [{ id: options.existingAuthUserId, email: "maria@shop.com" }]
        : [],
      invitations: options?.invitations ? [...options.invitations] : [],
      settings: options?.settings ? [...options.settings] : [],
      auditLogs: [] as Array<Record<string, unknown>>,
      seatLimitError: options?.seatLimitError,
      credentialsMissing: options?.credentialsMissing,
    };

    const createUser = vi.fn(async ({ email }: { email: string }) => {
      const id = `auth-user-${email}`;
      state.profiles.push({ id, email });
      return { data: { user: { id } }, error: null };
    });

    const generateLink = vi.fn(async ({ email }: { email: string }) => ({
      data: { properties: { hashed_token: `token-for-${email}` } },
      error: null,
    }));

    const verifyOtp = vi.fn(async ({ token_hash }: { token_hash: string }) => ({
      data: {
        session: {
          access_token: `access-${token_hash}`,
          refresh_token: `refresh-${token_hash}`,
        },
      },
      error: null,
    }));

    const admin = {
      from: (table: string) => createTableBuilder(table, state),
      rpc: vi.fn(async () => {
        if (options?.rpcMissing) {
          return {
            data: null,
            error: {
              code: "PGRST202",
              message: "Could not find the function public.verify_staff_email_pin_login",
            },
          };
        }
        return { data: options?.rpcRows ?? [], error: null };
      }),
      auth: {
        admin: {
          createUser,
          listUsers: vi.fn(async () => ({ data: { users: [] }, error: null })),
          generateLink,
        },
      },
    };

    return {
      state,
      createUser,
      verifyOtp,
      deps: {
        admin,
        supabaseUrl: "https://example.supabase.co",
        publishableKey: "sb_publishable_test",
        createPublicClient: () => ({ auth: { verifyOtp } }),
      },
    };
  }

  it("auto-provisions an unlinked staff user without signup and redirects to role home", async () => {
    const { deps, state, createUser } = makeMockDeps({
      rpcRows: [
        {
          employee_id: EMP_A,
          business_id: BIZ_A,
          business_name: "Downtown Store",
          business_type: "retail",
          full_name: "Maria Cashier",
          position: "Cashier",
          user_id: null,
          member_role: null,
          member_status: null,
        },
      ],
    });

    const res = await performStaffPinSignIn(deps, {
      email: "  MARIA@SHOP.COM ",
      pin: "2468",
    });

    expect(res.status).toBe("authenticated");
    if (res.status === "authenticated") {
      expect(res.businessId).toBe(BIZ_A);
      expect(res.role).toBe("cashier");
      expect(res.redirectTo).toBe("/cashier-home");
      expect(res.session?.access_token).toBe("access-token-for-maria@shop.com");
    }
    expect(createUser).toHaveBeenCalledTimes(1);
    expect(state.employees[0].user_id).toBe("auth-user-maria@shop.com");
    expect(state.memberships).toHaveLength(1);
    expect(state.memberships[0]).toMatchObject({
      business_id: BIZ_A,
      role: "cashier",
      status: "active",
    });
    expect(state.auditLogs).toHaveLength(1);
  });

  it("supports pre-migration digest fallback and multi-business selection without leaking pre-PIN", async () => {
    const { deps } = makeMockDeps({ rpcMissing: true });

    // Wrong PIN must not disclose any workspaces
    const badAttempt = await performStaffPinSignIn(deps, {
      email: "maria@shop.com",
      pin: "9999",
    });
    expect(badAttempt.status).toBe("error");
    if (badAttempt.status === "error") {
      expect(badAttempt.code).toBe("invalid_credentials");
    }

    // Valid PIN matching 2 businesses prompts picker
    const pick = await performStaffPinSignIn(deps, {
      email: "maria@shop.com",
      pin: "2468",
    });
    expect(pick.status).toBe("choose_workspace");
    if (pick.status === "choose_workspace") {
      expect(pick.workspaces.map((w) => w.businessId)).toEqual([BIZ_A, BIZ_B]);
    }

    // Choosing second business lands warehouse staff on /stock
    const chosen = await performStaffPinSignIn(deps, {
      email: "maria@shop.com",
      pin: "2468",
      businessId: BIZ_B,
    });
    expect(chosen.status).toBe("authenticated");
    if (chosen.status === "authenticated") {
      expect(chosen.businessId).toBe(BIZ_B);
      expect(chosen.role).toBe("warehouse_staff");
      expect(chosen.redirectTo).toBe("/stock");
    }
  });

  it("rejects suspended staff memberships even with a valid PIN", async () => {
    const { deps } = makeMockDeps({
      existingAuthUserId: "user-99",
      rpcRows: [
        {
          employee_id: EMP_A,
          business_id: BIZ_A,
          business_name: "Downtown Store",
          business_type: "retail",
          full_name: "Maria Cashier",
          position: "Cashier",
          user_id: "user-99",
          member_role: "cashier",
          member_status: "suspended",
        },
      ],
    });

    const res = await performStaffPinSignIn(deps, {
      email: "maria@shop.com",
      pin: "2468",
    });
    expect(res.status).toBe("error");
    if (res.status === "error") {
      expect(res.code).toBe("access_suspended");
    }
  });

  it("reuses existing auth user and returns clear error when seat limit is hit", async () => {
    const { deps, createUser } = makeMockDeps({
      existingAuthUserId: "user-existing-1",
      seatLimitError: true,
      rpcRows: [
        {
          employee_id: EMP_A,
          business_id: BIZ_A,
          business_name: "Downtown Store",
          business_type: "retail",
          full_name: "Maria Cashier",
          position: "Cashier",
          user_id: "user-existing-1",
          member_role: null,
          member_status: null,
        },
      ],
    });

    const res = await performStaffPinSignIn(deps, {
      email: "maria@shop.com",
      pin: "2468",
    });
    expect(createUser).not.toHaveBeenCalled();
    expect(res.status).toBe("error");
    if (res.status === "error") {
      expect(res.code).toBe("seat_limit");
    }
  });

  it("enforces server-side 5-attempt lockout", async () => {
    const { deps } = makeMockDeps({ rpcRows: [] });

    let latest = null;
    for (let i = 0; i < 5; i++) {
      latest = await performStaffPinSignIn(deps, {
        email: "maria@shop.com",
        pin: "1111",
      });
    }
    expect(latest?.status).toBe("error");
    if (latest?.status === "error") {
      expect(latest.code).toBe("locked");
    }
  });

  it("honors a matching pending team invitation role and marks it accepted", async () => {
    const { deps, state } = makeMockDeps({
      invitations: [
        {
          id: "inv-1",
          business_id: BIZ_A,
          email: "maria@shop.com",
          role: "hr",
          status: "pending",
          expires_at: "2099-01-01T00:00:00.000Z",
        },
      ],
      rpcRows: [
        {
          employee_id: EMP_A,
          business_id: BIZ_A,
          business_name: "Downtown Store",
          business_type: "retail",
          full_name: "Maria Cashier",
          position: "Cashier",
          user_id: null,
          member_role: null,
          member_status: null,
        },
      ],
    });

    const res = await performStaffPinSignIn(deps, {
      email: "maria@shop.com",
      pin: "2468",
    });
    expect(res.status).toBe("authenticated");
    if (res.status === "authenticated") {
      expect(res.role).toBe("hr");
      expect(res.redirectTo).toBe("/employees");
    }
    expect(state.memberships[0]?.role).toBe("hr");
    expect(state.invitations[0]?.status).toBe("accepted");
  });

  it("authenticates on /auth/staff using pre-migration business_settings fallback hashes", async () => {
    const { deps } = makeMockDeps({
      rpcMissing: true,
      credentialsMissing: true,
      settings: [
        {
          business_id: BIZ_A,
          extra: {
            [STAFF_PIN_FALLBACK_EXTRA_KEY]: {
              [EMP_A]: {
                pinHash: hashServerStaffPin("3690"),
                updatedAt: "2026-12-17T00:00:00.000Z",
              },
            },
          },
        },
      ],
    });

    const res = await performStaffPinSignIn(deps, {
      email: "maria@shop.com",
      pin: "3690",
    });
    expect(res.status).toBe("authenticated");
    if (res.status === "authenticated") {
      expect(res.businessId).toBe(BIZ_A);
      expect(res.redirectTo).toBe("/cashier-home");
    }
  });

  it("succeeds seamlessly when businesses.status is absent and skips snapshot-deactivated businesses", async () => {
    const { deps } = makeMockDeps({
      rpcMissing: true,
      businessesMissingStatusColumn: true,
      settings: [
        {
          business_id: BIZ_B,
          extra: {
            deactivation_snapshot: {
              deactivatedAt: "2026-12-15T00:00:00.000Z",
            },
          },
        },
      ],
    });

    const res = await performStaffPinSignIn(deps, {
      email: "maria@shop.com",
      pin: "2468",
    });
    expect(res.status).toBe("authenticated");
    if (res.status === "authenticated") {
      expect(res.businessId).toBe(BIZ_A);
      expect(res.role).toBe("cashier");
      expect(res.redirectTo).toBe("/cashier-home");
    }
  });

  it("routes Regular staff PIN sign-in strictly to /time-clock with employee membership", async () => {
    const { deps, state } = makeMockDeps({
      rpcRows: [
        {
          employee_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          business_id: BIZ_A,
          business_name: "Downtown Store",
          business_type: "retail",
          full_name: "Leo Regular",
          position: "Regular",
          user_id: null,
          member_role: null,
          member_status: null,
        },
      ],
    });

    const res = await performStaffPinSignIn(deps, {
      email: "leo@shop.com",
      pin: "7744",
    });
    expect(res.status).toBe("authenticated");
    if (res.status === "authenticated") {
      expect(res.businessId).toBe(BIZ_A);
      expect(res.role).toBe("employee");
      expect(res.staffRole).toBe("Regular");
      expect(res.redirectTo).toBe("/time-clock");
    }
    expect(state.memberships[0]?.role).toBe("employee");
  });
});

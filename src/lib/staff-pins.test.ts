import { describe, expect, it } from "vitest";
import { formatSaleFulfillmentNotes, parseSaleFulfillmentNotes } from "@/lib/pos-order-details";
import {
  STAFF_PIN_LOCKOUT_MS,
  STAFF_PIN_MAX_FAILED_ATTEMPTS,
  appendCashierToSaleNotes,
  extractCashierFromSaleNotes,
  generateRandomStaffPin,
  isManagerOrOwnerStaffRole,
  isMissingStaffPinBackendError,
  normalizeStaffRole,
  sanitizeStaffPinInput,
  STAFF_PIN_FALLBACK_EXTRA_KEY,
  upsertPreviewStaffPinCredential,
  validateStaffPin,
  verifyPreviewStaffPinCredential,
} from "@/lib/staff-pins";
import {
  hashServerStaffPin,
  runGetStaffPinStatusesFallback,
  runSetStaffPinFallback,
  runVerifyStaffPinFallback,
  verifyServerStaffPinHash,
} from "@/lib/staff-pins.server";

describe("staff-pins validation and formatting", () => {
  it("sanitizes non-digits and enforces 6-digit cap", () => {
    expect(sanitizeStaffPinInput("12a3-4b5678")).toBe("123456");
    expect(sanitizeStaffPinInput("abc")).toBe("");
  });

  it("validates 4 to 6 numeric digits optionally or when required", () => {
    expect(validateStaffPin("")).toBeNull();
    expect(validateStaffPin("", { required: true })).toContain("4 to 6 digit");
    expect(validateStaffPin("123")).toContain("4 to 6 digits");
    expect(validateStaffPin("1234567")).toContain("4 to 6 digits");
    expect(validateStaffPin("12a4")).toContain("4 to 6 digits");
    expect(validateStaffPin("1234", { required: true })).toBeNull();
    expect(validateStaffPin("12345", { required: true })).toBeNull();
    expect(validateStaffPin("123456", { required: true })).toBeNull();
  });

  it("normalizes staff roles and recognizes Owner/Manager/Admin", () => {
    expect(normalizeStaffRole("Owner")).toBe("Owner");
    expect(normalizeStaffRole("Store Manager")).toBe("Manager");
    expect(normalizeStaffRole("Shop Admin")).toBe("Manager");
    expect(normalizeStaffRole("Stock person")).toBe("Stock person");
    expect(normalizeStaffRole("Inventory clerk")).toBe("Stock person");
    expect(normalizeStaffRole("Regular")).toBe("Regular");
    expect(normalizeStaffRole("Regular Staff")).toBe("Regular");
    expect(normalizeStaffRole("Cashier")).toBe("Cashier");

    expect(isManagerOrOwnerStaffRole("Owner")).toBe(true);
    expect(isManagerOrOwnerStaffRole("manager")).toBe(true);
    expect(isManagerOrOwnerStaffRole("admin")).toBe(true);
    expect(isManagerOrOwnerStaffRole("Cashier")).toBe(false);
    expect(isManagerOrOwnerStaffRole("Stock person")).toBe(false);
    expect(isManagerOrOwnerStaffRole("Regular")).toBe(false);
  });

  it("generates non-sequential 4 to 6 digit PINs", () => {
    for (let i = 0; i < 15; i++) {
      const pin = generateRandomStaffPin(4);
      expect(pin).toMatch(/^\d{4}$/);
      expect(validateStaffPin(pin, { required: true })).toBeNull();
    }
    expect(generateRandomStaffPin(6)).toMatch(/^\d{6}$/);
  });
});

describe("staff-pins preview credentials & lockout", () => {
  const bizId = "biz-test-1";
  const staff = [
    { id: "emp-owner", name: "Alex Owner", role: "Owner" as const },
    { id: "emp-mgr", name: "Mina Manager", role: "Manager" as const },
    { id: "emp-cashier", name: "Carlo Cashier", role: "Cashier" as const },
  ];

  it("enforces uniqueness per business, allows replacing own PIN, and allows removal", () => {
    let creds = upsertPreviewStaffPinCredential({
      businessId: bizId,
      employeeId: "emp-mgr",
      pin: "4827",
      credentials: [],
    });
    expect(creds).toHaveLength(1);
    // Hash digest must never equal raw PIN
    expect(creds[0]?.pinDigest).not.toContain("4827");

    // Duplicate PIN on a different employee is rejected
    expect(() =>
      upsertPreviewStaffPinCredential({
        businessId: bizId,
        employeeId: "emp-cashier",
        pin: "4827",
        credentials: creds,
      }),
    ).toThrow(/already assigned/i);

    // Replacing own PIN with a 6-digit PIN succeeds
    creds = upsertPreviewStaffPinCredential({
      businessId: bizId,
      employeeId: "emp-mgr",
      pin: "908172",
      credentials: creds,
    });
    expect(creds).toHaveLength(1);

    // Now the old PIN can be assigned to the cashier
    creds = upsertPreviewStaffPinCredential({
      businessId: bizId,
      employeeId: "emp-cashier",
      pin: "4827",
      credentials: creds,
    });
    expect(creds).toHaveLength(2);

    // Clearing cashier PIN removes the credential
    creds = upsertPreviewStaffPinCredential({
      businessId: bizId,
      employeeId: "emp-cashier",
      pin: "",
      credentials: creds,
    });
    expect(creds).toHaveLength(1);
    expect(creds[0]?.employeeId).toBe("emp-mgr");
  });

  it("verifies staff PINs, employee filters, and required Owner/Manager roles", () => {
    let creds = upsertPreviewStaffPinCredential({
      businessId: bizId,
      employeeId: "emp-mgr",
      pin: "51509",
      credentials: [],
    });
    creds = upsertPreviewStaffPinCredential({
      businessId: bizId,
      employeeId: "emp-cashier",
      pin: "2468",
      credentials: creds,
    });

    // Any active staff match
    const cashierMatch = verifyPreviewStaffPinCredential({
      businessId: bizId,
      pin: "2468",
      staff,
      credentials: creds,
    });
    expect(cashierMatch.result.verified).toBe(true);
    expect(cashierMatch.result.employeeId).toBe("emp-cashier");
    expect(cashierMatch.result.role).toBe("Cashier");

    // Employee-specific match rejects someone else's valid PIN
    const wrongPerson = verifyPreviewStaffPinCredential({
      businessId: bizId,
      pin: "51509",
      staff,
      credentials: creds,
      employeeId: "emp-cashier",
    });
    expect(wrongPerson.result.verified).toBe(false);
    expect(wrongPerson.result.message).toContain("Incorrect PIN");

    // Required Owner/Manager check rejects cashier PIN cleanly
    const cashierForOverride = verifyPreviewStaffPinCredential({
      businessId: bizId,
      pin: "2468",
      staff,
      credentials: creds,
      requiredRoles: ["Owner", "Manager"],
    });
    expect(cashierForOverride.result.verified).toBe(false);
    expect(cashierForOverride.result.message).toContain("Manager or Owner PIN");

    // Manager 5-digit PIN succeeds for override
    const mgrForOverride = verifyPreviewStaffPinCredential({
      businessId: bizId,
      pin: "51509",
      staff,
      credentials: creds,
      requiredRoles: ["Owner", "Manager"],
    });
    expect(mgrForOverride.result.verified).toBe(true);
    expect(mgrForOverride.result.fullName).toBe("Mina Manager");
  });

  it("locks out after 5 failed attempts for 15 minutes and allows recovery afterward", () => {
    const creds = upsertPreviewStaffPinCredential({
      businessId: bizId,
      employeeId: "emp-mgr",
      pin: "7391",
      credentials: [],
    });

    let attempt = { failedAttempts: 0, lockedUntil: null as string | null };
    const startMs = 1_700_000_000_000;

    for (let i = 1; i <= STAFF_PIN_MAX_FAILED_ATTEMPTS; i++) {
      const res = verifyPreviewStaffPinCredential({
        businessId: bizId,
        pin: "0000",
        staff,
        credentials: creds,
        attempt,
        nowMs: startMs + i * 1000,
      });
      expect(res.result.verified).toBe(false);
      attempt = res.nextAttempt;
    }

    expect(attempt.lockedUntil).not.toBeNull();

    // Even valid PIN is blocked during the 15-minute lockout
    const blocked = verifyPreviewStaffPinCredential({
      businessId: bizId,
      pin: "7391",
      staff,
      credentials: creds,
      attempt,
      nowMs: startMs + 60_000,
    });
    expect(blocked.result.verified).toBe(false);
    expect(blocked.result.message).toContain("temporarily locked");

    // After lockout expires, valid PIN succeeds and resets attempt state
    const unlocked = verifyPreviewStaffPinCredential({
      businessId: bizId,
      pin: "7391",
      staff,
      credentials: creds,
      attempt,
      nowMs: startMs + STAFF_PIN_LOCKOUT_MS + 10_000,
    });
    expect(unlocked.result.verified).toBe(true);
    expect(unlocked.nextAttempt).toEqual({ failedAttempts: 0, lockedUntil: null });
  });
});

describe("sale notes cashier attribution", () => {
  it("appends and extracts cashier attribution without breaking fulfillment notes", () => {
    const base = formatSaleFulfillmentNotes({
      orderType: "deliver",
      fulfillmentNote: "Ring bell",
    });
    const combined = appendCashierToSaleNotes(base, "Carlo Cashier");
    expect(combined).toBe("[Fulfillment: Deliver]\nNote: Ring bell\n[Cashier: Carlo Cashier]");
    expect(extractCashierFromSaleNotes(combined)).toBe("Carlo Cashier");
    expect(parseSaleFulfillmentNotes(combined)).toEqual({
      orderType: "deliver",
      orderTypeLabel: "Deliver",
      tableLabel: undefined,
      fulfillmentNote: "Ring bell",
    });

    const cashierOnly = appendCashierToSaleNotes(null, "Mina Manager");
    expect(cashierOnly).toBe("[Cashier: Mina Manager]");
    expect(extractCashierFromSaleNotes(cashierOnly)).toBe("Mina Manager");
  });
});

function createFallbackPinMockClient(state: {
  memberships: Array<{ business_id: string; user_id: string; role: string; status: string }>;
  employees: Array<{
    id: string;
    business_id: string;
    full_name: string;
    position: string;
    status: string;
  }>;
  settings: Array<{ business_id: string; extra: Record<string, unknown> }>;
  auditLogs: Array<Record<string, unknown>>;
}) {
  return {
    from: (table: string) => {
      const filters: Array<{ col: string; val: unknown }> = [];
      let mode: "select" | "insert" | "update" = "select";
      let payload: unknown = null;

      const matches = (row: Record<string, unknown>) => filters.every((f) => row[f.col] === f.val);

      const exec = async () => {
        if (table === "user_businesses") {
          return {
            data: state.memberships.filter((r) => matches(r as unknown as Record<string, unknown>)),
            error: null,
          };
        }
        if (table === "employees") {
          return {
            data: state.employees.filter((r) => matches(r as unknown as Record<string, unknown>)),
            error: null,
          };
        }
        if (table === "business_settings") {
          if (mode === "insert" && payload && typeof payload === "object") {
            const p = payload as { business_id: string; extra: Record<string, unknown> };
            state.settings.push({ business_id: p.business_id, extra: p.extra });
            return { data: null, error: null };
          }
          if (mode === "update" && payload && typeof payload === "object") {
            const patch = payload as Record<string, unknown>;
            for (const row of state.settings) {
              if (matches(row as unknown as Record<string, unknown>)) {
                Object.assign(row, patch);
              }
            }
            return { data: null, error: null };
          }
          return {
            data: state.settings.filter((r) => matches(r as unknown as Record<string, unknown>)),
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
        select: () => {
          mode = "select";
          return builder;
        },
        insert: (p: unknown) => {
          mode = "insert";
          payload = p;
          return exec();
        },
        update: (p: unknown) => {
          mode = "update";
          payload = p;
          return builder;
        },
        eq: (col: string, val: unknown) => {
          filters.push({ col, val });
          return builder;
        },
        maybeSingle: async () => {
          const res = await exec();
          const first = Array.isArray(res.data) ? (res.data[0] ?? null) : res.data;
          return { data: first, error: res.error };
        },
        then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
          exec().then(resolve, reject),
      };
      return builder;
    },
  };
}

describe("staff-pins server fallback engine", () => {
  it("detects schema-cache and missing RPC errors accurately", () => {
    expect(
      isMissingStaffPinBackendError({
        code: "PGRST202",
        message:
          "Could not find the function public.set_staff_pin(_business_id, _employee_id, _pin) in the schema cache",
      }),
    ).toBe(true);
    expect(
      isMissingStaffPinBackendError({ code: "42883", message: "function does not exist" }),
    ).toBe(true);
    expect(isMissingStaffPinBackendError({ code: "23505", message: "duplicate key value" })).toBe(
      false,
    );
  });

  it("hashes and verifies server scrypt PINs safely", () => {
    const hash = hashServerStaffPin("4827");
    expect(hash.startsWith("scrypt:")).toBe(true);
    expect(hash).not.toContain("4827");
    expect(verifyServerStaffPinHash("4827", hash)).toBe(true);
    expect(verifyServerStaffPinHash("9999", hash)).toBe(false);
  });

  it("sets, lists, verifies, deduplicates, and clears PINs via business_settings fallback", async () => {
    const bizId = "11111111-1111-4111-8111-111111111111";
    const state = {
      memberships: [
        { business_id: bizId, user_id: "owner-1", role: "owner", status: "active" },
        { business_id: bizId, user_id: "cashier-user", role: "cashier", status: "active" },
      ],
      employees: [
        {
          id: "emp-mgr",
          business_id: bizId,
          full_name: "Mina Manager",
          position: "Manager",
          status: "active",
        },
        {
          id: "emp-cash",
          business_id: bizId,
          full_name: "Carlo Cashier",
          position: "Cashier",
          status: "active",
        },
      ],
      settings: [
        { business_id: bizId, extra: { unrelated_setting: "keep-me" } as Record<string, unknown> },
      ],
      auditLogs: [] as Array<Record<string, unknown>>,
    };
    const db = createFallbackPinMockClient(state);

    // Non-manager cannot set PINs
    await expect(
      runSetStaffPinFallback(
        { db, userClient: db, userId: "cashier-user", hasAdminConfig: false },
        { businessId: bizId, employeeId: "emp-cash", pin: "2468" },
      ),
    ).rejects.toThrow(/Only an Owner, Admin, or Manager/i);

    // Owner saves Manager PIN and Cashier PIN while preserving unrelated extra keys
    await runSetStaffPinFallback(
      { db, userClient: db, userId: "owner-1", hasAdminConfig: false },
      { businessId: bizId, employeeId: "emp-mgr", pin: "5150" },
    );
    await runSetStaffPinFallback(
      { db, userClient: db, userId: "owner-1", hasAdminConfig: false },
      { businessId: bizId, employeeId: "emp-cash", pin: "2468" },
    );
    expect(state.settings[0]?.extra.unrelated_setting).toBe("keep-me");
    expect(state.settings[0]?.extra[STAFF_PIN_FALLBACK_EXTRA_KEY]).toBeTruthy();

    // Duplicate PIN on different staff is rejected
    await expect(
      runSetStaffPinFallback(
        { db, userClient: db, userId: "owner-1", hasAdminConfig: false },
        { businessId: bizId, employeeId: "emp-cash", pin: "5150" },
      ),
    ).rejects.toThrow(/already assigned/i);

    // Status endpoint exposes only has_pin and timestamps
    const statuses = await runGetStaffPinStatusesFallback(
      { db, userClient: db, userId: "cashier-user", hasAdminConfig: false },
      { businessId: bizId },
    );
    expect(statuses).toHaveLength(2);
    expect(statuses.every((s) => s.has_pin && !("pinHash" in s))).toBe(true);

    // Verify supports role restrictions & employee filtering
    const cashierForMgrOnly = await runVerifyStaffPinFallback(
      { db, userClient: db, userId: "cashier-user", hasAdminConfig: false },
      { businessId: bizId, pin: "2468", requiredRoles: ["Owner", "Manager"] },
    );
    expect(cashierForMgrOnly.verified).toBe(false);
    expect(cashierForMgrOnly.message).toContain("Manager or Owner PIN");

    const mgrOk = await runVerifyStaffPinFallback(
      { db, userClient: db, userId: "cashier-user", hasAdminConfig: false },
      { businessId: bizId, pin: "5150", requiredRoles: ["Owner", "Manager"] },
    );
    expect(mgrOk.verified).toBe(true);
    expect(mgrOk.employeeId).toBe("emp-mgr");

    // Clear Cashier PIN cleanly
    await runSetStaffPinFallback(
      { db, userClient: db, userId: "owner-1", hasAdminConfig: false },
      { businessId: bizId, employeeId: "emp-cash", pin: null },
    );
    const statusesAfterClear = await runGetStaffPinStatusesFallback(
      { db, userClient: db, userId: "owner-1", hasAdminConfig: false },
      { businessId: bizId },
    );
    const cashRow = statusesAfterClear.find((r) => r.employee_id === "emp-cash");
    expect(cashRow?.has_pin).toBe(false);
  });

  it("creates business_settings when absent and locks after 5 invalid fallback checks", async () => {
    const bizId = "22222222-2222-4222-8222-222222222222";
    const state = {
      memberships: [{ business_id: bizId, user_id: "owner-2", role: "owner", status: "active" }],
      employees: [
        {
          id: "emp-1",
          business_id: bizId,
          full_name: "Alex Owner",
          position: "Owner",
          status: "active",
        },
      ],
      settings: [] as Array<{ business_id: string; extra: Record<string, unknown> }>,
      auditLogs: [] as Array<Record<string, unknown>>,
    };
    const db = createFallbackPinMockClient(state);

    await runSetStaffPinFallback(
      { db, userClient: db, userId: "owner-2", hasAdminConfig: true },
      { businessId: bizId, employeeId: "emp-1", pin: "7391" },
    );
    expect(state.settings).toHaveLength(1);

    const baseMs = 1_750_000_000_000;
    let last = null;
    for (let i = 0; i < 5; i++) {
      last = await runVerifyStaffPinFallback(
        {
          db,
          userClient: db,
          userId: "owner-2",
          hasAdminConfig: true,
          nowMs: () => baseMs + i * 1000,
        },
        { businessId: bizId, pin: "0000" },
      );
      expect(last.verified).toBe(false);
    }
    expect(last?.message).toContain("Locked for 15 minutes");

    const lockedTry = await runVerifyStaffPinFallback(
      {
        db,
        userClient: db,
        userId: "owner-2",
        hasAdminConfig: true,
        nowMs: () => baseMs + 60_000,
      },
      { businessId: bizId, pin: "7391" },
    );
    expect(lockedTry.verified).toBe(false);
    expect(lockedTry.message).toContain("temporarily locked");

    const unlocked = await runVerifyStaffPinFallback(
      {
        db,
        userClient: db,
        userId: "owner-2",
        hasAdminConfig: true,
        nowMs: () => baseMs + STAFF_PIN_LOCKOUT_MS + 10_000,
      },
      { businessId: bizId, pin: "7391" },
    );
    expect(unlocked.verified).toBe(true);
  });
});

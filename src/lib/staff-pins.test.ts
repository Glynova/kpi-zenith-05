import { describe, expect, it } from "vitest";
import { formatSaleFulfillmentNotes, parseSaleFulfillmentNotes } from "@/lib/pos-order-details";
import {
  STAFF_PIN_LOCKOUT_MS,
  STAFF_PIN_MAX_FAILED_ATTEMPTS,
  appendCashierToSaleNotes,
  extractCashierFromSaleNotes,
  generateRandomStaffPin,
  isManagerOrOwnerStaffRole,
  normalizeStaffRole,
  sanitizeStaffPinInput,
  upsertPreviewStaffPinCredential,
  validateStaffPin,
  verifyPreviewStaffPinCredential,
} from "@/lib/staff-pins";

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
    expect(normalizeStaffRole("Cashier")).toBe("Cashier");

    expect(isManagerOrOwnerStaffRole("Owner")).toBe(true);
    expect(isManagerOrOwnerStaffRole("manager")).toBe(true);
    expect(isManagerOrOwnerStaffRole("admin")).toBe(true);
    expect(isManagerOrOwnerStaffRole("Cashier")).toBe(false);
    expect(isManagerOrOwnerStaffRole("Stock person")).toBe(false);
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

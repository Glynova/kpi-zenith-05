import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import type { PayrollKeyRing } from "./payroll-crypto.server";
import {
  getEmployeeGovIdEncryptionStatusCore,
  listMaskedEmployeeGovIdsCore,
  REVEAL_AUTO_MASK_MS,
  revealEmployeeGovIdCore,
  saveEmployeeGovIdCore,
} from "./payroll-gov-ids.server";

function createTestKeyRing(): PayrollKeyRing {
  return {
    activeKeyId: "test-v1",
    keys: new Map([["test-v1", randomBytes(32)]]),
  };
}

const BUSINESS_ID = "00000000-0000-4000-8000-000000000001";
const EMPLOYEE_ID = "00000000-0000-4000-8000-000000000002";

function createMockSupabase(options: {
  role: string;
  employeeExists?: boolean;
  storedRow?: Record<string, unknown> | null;
  auditError?: { message: string } | null;
  onCall?: (event: string, payload?: unknown) => void;
}) {
  const selectCalls: string[] = [];
  const upsertPayloads: Record<string, unknown>[] = [];
  const rpcCalls: Array<{ fn: string; args: unknown }> = [];

  const supabase = {
    rpc: vi.fn(async (fn: string, args: unknown) => {
      rpcCalls.push({ fn, args });
      options.onCall?.(`rpc:${fn}`, args);
      if (fn === "business_role") {
        return { data: options.role, error: null };
      }
      if (fn === "log_gov_id_reveal") {
        return { data: null, error: options.auditError ?? null };
      }
      return { data: null, error: null };
    }),
    from: vi.fn((table: string) => {
      const chain: Record<string, unknown> = {};
      chain.select = vi.fn((cols: string) => {
        selectCalls.push(`${table}:${cols}`);
        options.onCall?.(`select:${table}`, cols);
        return chain;
      });
      chain.eq = vi.fn(() => chain);
      chain.order = vi.fn(async () => ({
        data: options.storedRow ? [options.storedRow] : [],
        error: null,
      }));
      chain.maybeSingle = vi.fn(async () => {
        if (table === "employees") {
          return {
            data: options.employeeExists === false ? null : { id: EMPLOYEE_ID },
            error: null,
          };
        }
        return {
          data: options.storedRow ?? null,
          error: null,
        };
      });
      chain.upsert = vi.fn((payload: Record<string, unknown>) => {
        upsertPayloads.push(payload);
        options.onCall?.(`upsert:${table}`, payload);
        return {
          select: vi.fn((cols: string) => {
            selectCalls.push(`${table}:upsert:${cols}`);
            return {
              single: vi.fn(async () => ({
                data: {
                  id: "row-1",
                  country_code: payload.country_code,
                  id_type: payload.id_type,
                  masked_last4: payload.masked_last4,
                  key_id: payload.key_id,
                  updated_at: "2026-12-20T00:00:00Z",
                },
                error: null,
              })),
            };
          }),
        };
      });
      return chain;
    }),
  };

  return { supabase, selectCalls, upsertPayloads, rpcCalls };
}

describe("employee government IDs server helpers", () => {
  it("lists only masked metadata and never selects ciphertext", async () => {
    const mock = createMockSupabase({
      role: "hr",
      storedRow: {
        id: "row-1",
        country_code: "PH",
        id_type: "SSS",
        masked_last4: "••••-6789",
        key_id: "test-v1",
        updated_at: "2026-12-20T00:00:00Z",
      },
    });

    const rows = await listMaskedEmployeeGovIdsCore({
      supabase: mock.supabase,
      businessId: BUSINESS_ID,
      employeeId: EMPLOYEE_ID,
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]!.maskedLast4).toBe("••••-6789");
    expect(rows[0]).not.toHaveProperty("ciphertext");
    expect(rows[0]).not.toHaveProperty("plaintext");
    expect(mock.selectCalls.every((c) => !c.includes("ciphertext"))).toBe(true);
  });

  it("encrypts values server-side on save, rejects bad format, and returns masked metadata only", async () => {
    const keyRing = createTestKeyRing();
    const mock = createMockSupabase({ role: "owner" });

    await expect(
      saveEmployeeGovIdCore({
        supabase: mock.supabase,
        businessId: BUSINESS_ID,
        employeeId: EMPLOYEE_ID,
        countryCode: "PH",
        idType: "SSS",
        value: "BAD-FORMAT",
        pattern: "^\\d{2}-\\d{7}-\\d$",
        keyRing,
      }),
    ).rejects.toThrow(/expected SSS format/i);

    const saved = await saveEmployeeGovIdCore({
      supabase: mock.supabase,
      businessId: BUSINESS_ID,
      employeeId: EMPLOYEE_ID,
      countryCode: "PH",
      idType: "SSS",
      value: "12-3456789-0",
      pattern: "^\\d{2}-\\d{7}-\\d$",
      actorUserId: "user-1",
      keyRing,
    });

    expect(saved.maskedLast4).toContain("890");
    expect(saved).not.toHaveProperty("ciphertext");
    expect(saved).not.toHaveProperty("plaintext");
    expect(mock.upsertPayloads).toHaveLength(1);
    const payload = mock.upsertPayloads[0]!;
    expect(String(payload.ciphertext)).not.toContain("12-3456789-0");
    expect(payload.key_id).toBe("test-v1");
  });

  it("rejects save when employee does not belong to the business", async () => {
    const mock = createMockSupabase({ role: "admin", employeeExists: false });
    await expect(
      saveEmployeeGovIdCore({
        supabase: mock.supabase,
        businessId: BUSINESS_ID,
        employeeId: EMPLOYEE_ID,
        countryCode: "PH",
        idType: "TIN",
        value: "123-456-789-000",
        keyRing: createTestKeyRing(),
      }),
    ).rejects.toThrow(/not found in this workspace/i);
    expect(mock.upsertPayloads).toHaveLength(0);
  });

  it("calls log_gov_id_reveal BEFORE decrypting and returns plaintext with auto-mask TTL", async () => {
    const keyRing = createTestKeyRing();
    const events: string[] = [];

    const saveMock = createMockSupabase({ role: "owner" });
    await saveEmployeeGovIdCore({
      supabase: saveMock.supabase,
      businessId: BUSINESS_ID,
      employeeId: EMPLOYEE_ID,
      countryCode: "PH",
      idType: "SSS",
      value: "34-5678901-2",
      keyRing,
    });
    const stored = saveMock.upsertPayloads[0]!;

    const revealMock = createMockSupabase({
      role: "admin",
      storedRow: {
        ciphertext: stored.ciphertext,
        key_id: stored.key_id,
        masked_last4: stored.masked_last4,
        country_code: "PH",
        id_type: "SSS",
      },
      onCall: (event) => events.push(event),
    });

    const revealed = await revealEmployeeGovIdCore({
      supabase: revealMock.supabase,
      businessId: BUSINESS_ID,
      employeeId: EMPLOYEE_ID,
      countryCode: "PH",
      idType: "SSS",
      keyRing,
    });

    expect(revealed.plaintext).toBe("34-5678901-2");
    expect(revealed.autoMaskAfterMs).toBe(REVEAL_AUTO_MASK_MS);
    expect(revealMock.rpcCalls.some((c) => c.fn === "log_gov_id_reveal")).toBe(true);
    expect(events).toEqual([
      "rpc:business_role",
      "select:employee_government_ids",
      "rpc:log_gov_id_reveal",
    ]);
  });

  it("aborts reveal and never returns plaintext when log_gov_id_reveal fails", async () => {
    const keyRing = createTestKeyRing();
    const saveMock = createMockSupabase({ role: "owner" });
    await saveEmployeeGovIdCore({
      supabase: saveMock.supabase,
      businessId: BUSINESS_ID,
      employeeId: EMPLOYEE_ID,
      countryCode: "PH",
      idType: "TIN",
      value: "123-456-789-000",
      keyRing,
    });
    const stored = saveMock.upsertPayloads[0]!;

    const revealMock = createMockSupabase({
      role: "hr",
      storedRow: {
        ciphertext: stored.ciphertext,
        key_id: stored.key_id,
        masked_last4: stored.masked_last4,
        country_code: "PH",
        id_type: "TIN",
      },
      auditError: { message: "audit sink down" },
    });

    await expect(
      revealEmployeeGovIdCore({
        supabase: revealMock.supabase,
        businessId: BUSINESS_ID,
        employeeId: EMPLOYEE_ID,
        countryCode: "PH",
        idType: "TIN",
        keyRing,
      }),
    ).rejects.toThrow(/audit logging failed/i);
  });

  it.each(["cashier", "manager", "accountant", "staff", ""])(
    "blocks unauthorized role '%s' from list, save, and reveal",
    async (role) => {
      const mock = createMockSupabase({ role });
      await expect(
        listMaskedEmployeeGovIdsCore({
          supabase: mock.supabase,
          businessId: BUSINESS_ID,
          employeeId: EMPLOYEE_ID,
        }),
      ).rejects.toThrow(/owner, admin, or HR/i);

      await expect(
        saveEmployeeGovIdCore({
          supabase: mock.supabase,
          businessId: BUSINESS_ID,
          employeeId: EMPLOYEE_ID,
          countryCode: "PH",
          idType: "SSS",
          value: "12-3456789-0",
          keyRing: createTestKeyRing(),
        }),
      ).rejects.toThrow(/owner, admin, or HR/i);

      await expect(
        revealEmployeeGovIdCore({
          supabase: mock.supabase,
          businessId: BUSINESS_ID,
          employeeId: EMPLOYEE_ID,
          countryCode: "PH",
          idType: "SSS",
          keyRing: createTestKeyRing(),
        }),
      ).rejects.toThrow(/owner, admin, or HR/i);

      await expect(
        getEmployeeGovIdEncryptionStatusCore({
          supabase: mock.supabase,
          businessId: BUSINESS_ID,
          env: {},
        }),
      ).rejects.toThrow(/owner, admin, or HR/i);
    },
  );

  it.each(["owner", "admin", "hr"])(
    "returns encryption readiness status for authorized role '%s'",
    async (role) => {
      const dbReadyMock = createMockSupabase({ role });
      (dbReadyMock.supabase.rpc as ReturnType<typeof vi.fn>).mockImplementation(
        async (fn: string) => {
          if (fn === "business_role") return { data: role, error: null };
          if (fn === "payroll_gov_id_db_crypto_ready") return { data: true, error: null };
          return { data: null, error: null };
        },
      );
      const dbReadyStatus = await getEmployeeGovIdEncryptionStatusCore({
        supabase: dbReadyMock.supabase,
        businessId: BUSINESS_ID,
        env: {},
      });
      expect(dbReadyStatus).toEqual({ configured: true, message: null });

      const missingMigrationMock = createMockSupabase({ role });
      (missingMigrationMock.supabase.rpc as ReturnType<typeof vi.fn>).mockImplementation(
        async (fn: string) => {
          if (fn === "business_role") return { data: role, error: null };
          if (fn === "payroll_gov_id_db_crypto_ready") {
            return {
              data: null,
              error: {
                code: "PGRST202",
                message: "Could not find the function public.payroll_gov_id_db_crypto_ready",
              },
            };
          }
          return { data: null, error: null };
        },
      );
      const missingStatus = await getEmployeeGovIdEncryptionStatusCore({
        supabase: missingMigrationMock.supabase,
        businessId: BUSINESS_ID,
        env: {},
      });
      expect(missingStatus.configured).toBe(false);
      expect(missingStatus.message).toMatch(/20261228000100_payroll_gov_id_db_encryption\.sql/);

      const autoReadyStatus = await getEmployeeGovIdEncryptionStatusCore({
        supabase: missingMigrationMock.supabase,
        businessId: BUSINESS_ID,
        env: {
          SUPABASE_SERVICE_ROLE_KEY: "sb_secret_runtime_key_for_test",
        },
      });
      expect(autoReadyStatus).toEqual({ configured: true, message: null });

      const validKey = randomBytes(32).toString("base64");
      const readyStatus = await getEmployeeGovIdEncryptionStatusCore({
        supabase: missingMigrationMock.supabase,
        businessId: BUSINESS_ID,
        env: {
          PAYROLL_ID_ACTIVE_KEY_ID: "v1",
          PAYROLL_ID_ENCRYPTION_KEYS: JSON.stringify({ v1: validKey }),
        },
      });
      expect(readyStatus).toEqual({ configured: true, message: null });
    },
  );

  it("uses database-managed save and reveal RPCs when server env secrets are unset", async () => {
    const saveMock = createMockSupabase({ role: "hr" });
    (saveMock.supabase.rpc as ReturnType<typeof vi.fn>).mockImplementation(
      async (fn: string, args: unknown) => {
        saveMock.rpcCalls.push({ fn, args });
        if (fn === "business_role") return { data: "hr", error: null };
        if (fn === "save_employee_gov_id_db_encrypted") {
          return {
            data: {
              id: "row-db-1",
              country_code: "PH",
              id_type: "SSS",
              masked_last4: "••••7890",
              key_id: "db-v1",
              updated_at: "2026-12-28T00:00:00Z",
            },
            error: null,
          };
        }
        return { data: null, error: null };
      },
    );

    const saved = await saveEmployeeGovIdCore({
      supabase: saveMock.supabase,
      businessId: BUSINESS_ID,
      employeeId: EMPLOYEE_ID,
      countryCode: "PH",
      idType: "SSS",
      value: "12-3456789-0",
      pattern: "^\\d{2}-\\d{7}-\\d$",
      env: {},
    });

    expect(saved.keyId).toBe("db-v1");
    expect(saved.maskedLast4).toBe("••••7890");
    expect(saveMock.upsertPayloads).toHaveLength(0);
    expect(saveMock.rpcCalls.some((c) => c.fn === "save_employee_gov_id_db_encrypted")).toBe(true);

    const revealMock = createMockSupabase({
      role: "owner",
      storedRow: {
        ciphertext: "pgcrypto-base64",
        key_id: "db-v1",
        masked_last4: "••••7890",
        country_code: "PH",
        id_type: "SSS",
      },
    });
    (revealMock.supabase.rpc as ReturnType<typeof vi.fn>).mockImplementation(
      async (fn: string, args: unknown) => {
        revealMock.rpcCalls.push({ fn, args });
        if (fn === "business_role") return { data: "owner", error: null };
        if (fn === "reveal_employee_gov_id_db_encrypted") {
          return {
            data: {
              country_code: "PH",
              id_type: "SSS",
              plaintext: "12-3456789-0",
              masked_last4: "••••7890",
            },
            error: null,
          };
        }
        return { data: null, error: null };
      },
    );

    const revealed = await revealEmployeeGovIdCore({
      supabase: revealMock.supabase,
      businessId: BUSINESS_ID,
      employeeId: EMPLOYEE_ID,
      countryCode: "PH",
      idType: "SSS",
    });

    expect(revealed.plaintext).toBe("12-3456789-0");
    expect(revealed.autoMaskAfterMs).toBe(REVEAL_AUTO_MASK_MS);
    expect(revealMock.rpcCalls.some((c) => c.fn === "reveal_employee_gov_id_db_encrypted")).toBe(
      true,
    );
    expect(revealMock.rpcCalls.some((c) => c.fn === "log_gov_id_reveal")).toBe(false);
  });
});

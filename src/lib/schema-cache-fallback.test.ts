import { describe, expect, it, vi } from "vitest";

import {
  executeWithMissingColumnFallback,
  extractMissingSchemaColumn,
  isMissingSchemaColumnError,
  isMissingZReadingRegisterColumnError,
} from "@/lib/schema-cache-fallback";

describe("schema-cache-fallback helpers", () => {
  it("extracts missing column from PostgREST PGRST204 errors", () => {
    const err = {
      code: "PGRST204",
      message:
        "Could not find the 'pos_serial_no' column of 'business_compliance' in the schema cache",
    };
    expect(extractMissingSchemaColumn(err)).toBe("pos_serial_no");
    expect(isMissingSchemaColumnError(err)).toBe(true);
    expect(isMissingZReadingRegisterColumnError(err)).toBe(false);
  });

  it("extracts missing column from PostgreSQL 42703 errors", () => {
    const quoted = {
      code: "42703",
      message: 'column "machine_id_no" of relation "cash_registers" does not exist',
    };
    expect(extractMissingSchemaColumn(quoted)).toBe("machine_id_no");
    expect(isMissingZReadingRegisterColumnError(quoted)).toBe(true);

    const unquoted = {
      code: "42703",
      message: "column cash_registers.pos_ptu_no does not exist",
    };
    expect(extractMissingSchemaColumn(unquoted)).toBe("pos_ptu_no");
    expect(isMissingZReadingRegisterColumnError(unquoted)).toBe(true);
  });

  it("retries upsert by stripping only reported optional missing columns", async () => {
    const seenPayloads: Array<Record<string, unknown>> = [];
    const run = vi.fn(async (payload: Record<string, unknown>) => {
      seenPayloads.push({ ...payload });
      if ("pos_serial_no" in payload) {
        return {
          error: {
            code: "PGRST204",
            message:
              "Could not find the 'pos_serial_no' column of 'business_compliance' in the schema cache",
          },
        };
      }
      if ("pos_ptu_no" in payload) {
        return {
          error: {
            code: "PGRST204",
            message:
              "Could not find the 'pos_ptu_no' column of 'business_compliance' in the schema cache",
          },
        };
      }
      return { data: { ok: true }, error: null };
    });

    const result = await executeWithMissingColumnFallback(
      {
        business_id: "biz-1",
        legal_name: "Demo Shop",
        pos_serial_no: "SN-01",
        pos_ptu_no: "PTU-01",
      },
      run,
      { allowedColumnsToStrip: ["pos_serial_no", "pos_ptu_no"] },
    );

    expect(result.error).toBeNull();
    expect(result.strippedColumns).toEqual(["pos_serial_no", "pos_ptu_no"]);
    expect(seenPayloads).toHaveLength(3);
    expect(seenPayloads[2]).toEqual({
      business_id: "biz-1",
      legal_name: "Demo Shop",
    });
  });

  it("does not strip non-allowlisted columns or swallow unrelated errors", async () => {
    const nonAllowlisted = await executeWithMissingColumnFallback(
      { business_id: "biz-1", legal_name: "Demo Shop" },
      async () => ({
        error: {
          code: "PGRST204",
          message:
            "Could not find the 'legal_name' column of 'business_compliance' in the schema cache",
        },
      }),
      { allowedColumnsToStrip: ["pos_serial_no"] },
    );
    expect(nonAllowlisted.error).toBeTruthy();
    expect(nonAllowlisted.strippedColumns).toEqual([]);

    const rlsError = await executeWithMissingColumnFallback(
      { business_id: "biz-1", pos_serial_no: "SN-01" },
      async () => ({
        error: { code: "42501", message: "new row violates row-level security policy" },
      }),
      { allowedColumnsToStrip: ["pos_serial_no"] },
    );
    expect(rlsError.error).toEqual({
      code: "42501",
      message: "new row violates row-level security policy",
    });
    expect(rlsError.strippedColumns).toEqual([]);
  });
});

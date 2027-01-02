import { describe, expect, it, vi } from "vitest";

import {
  executeWithMissingColumnFallback,
  extractMissingSchemaColumn,
  extractMissingSchemaTable,
  isMissingSchemaColumnError,
  isMissingSchemaRpcError,
  isMissingSchemaTableError,
  isMissingZReadingRegisterColumnError,
  OPTIONAL_PRODUCT_SCHEMA_COLUMNS,
  PRODUCTS_MIGRATION_MESSAGE,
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

  it("extracts and scopes missing tables from PostgREST PGRST205 and Postgres 42P01 errors", () => {
    const postgrest = {
      code: "PGRST205",
      message: "Could not find the table 'public.legal_entities' in the schema cache",
    };
    expect(extractMissingSchemaTable(postgrest)).toBe("legal_entities");
    expect(isMissingSchemaTableError(postgrest)).toBe(true);
    expect(isMissingSchemaTableError(postgrest, "legal_entities")).toBe(true);
    expect(isMissingSchemaTableError(postgrest, "public.legal_entities")).toBe(true);
    expect(isMissingSchemaTableError(postgrest, "employments")).toBe(false);

    const wrapped = new Error(
      "Could not load legal entities: Could not find the table 'public.legal_entities' in the schema cache",
    );
    expect(extractMissingSchemaTable(wrapped)).toBe("legal_entities");
    expect(isMissingSchemaTableError(wrapped, "legal_entities")).toBe(true);

    const pgQuoted = {
      code: "42P01",
      message: 'relation "public.legal_entities" does not exist',
    };
    expect(extractMissingSchemaTable(pgQuoted)).toBe("legal_entities");
    expect(isMissingSchemaTableError(pgQuoted, "legal_entities")).toBe(true);

    const pgUnquoted = {
      code: "42P01",
      message: "relation legal_entities does not exist",
    };
    expect(extractMissingSchemaTable(pgUnquoted)).toBe("legal_entities");
    expect(isMissingSchemaTableError(pgUnquoted, "legal_entities")).toBe(true);
  });

  it("does not misclassify missing-column, RLS, or network errors as missing tables", () => {
    const missingCol = {
      code: "PGRST204",
      message:
        "Could not find the 'pos_serial_no' column of 'business_compliance' in the schema cache",
    };
    expect(extractMissingSchemaTable(missingCol)).toBeNull();
    expect(isMissingSchemaTableError(missingCol)).toBe(false);

    const pgMissingCol = {
      code: "42703",
      message: 'column "machine_id_no" of relation "cash_registers" does not exist',
    };
    expect(extractMissingSchemaTable(pgMissingCol)).toBeNull();
    expect(isMissingSchemaTableError(pgMissingCol, "cash_registers")).toBe(false);

    const rlsError = {
      code: "42501",
      message: "new row violates row-level security policy",
    };
    expect(isMissingSchemaTableError(rlsError, "legal_entities")).toBe(false);

    const networkError = new Error("Failed to fetch");
    expect(isMissingSchemaTableError(networkError, "legal_entities")).toBe(false);
    expect(isMissingSchemaTableError(null, "legal_entities")).toBe(false);
  });

  it("strips missing made-from and extended item columns on product saves", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const result = await executeWithMissingColumnFallback(
      {
        id: "prod-1",
        business_id: "biz-1",
        name: "Iced Latte",
        selling_price: 150,
        cost_price: 60,
        status: "active",
        consumption_mode: "on_sale",
        is_purchasable: true,
        is_sellable: true,
        inventory_model: "stocked_item",
        product_type: "standard",
        average_cost: 60,
        item_subtype: "standard_product",
        negative_stock_mode: "inherit",
      },
      async (payload) => {
        seen.push({ ...payload });
        for (const col of [
          "consumption_mode",
          "is_purchasable",
          "is_sellable",
          "inventory_model",
          "product_type",
          "average_cost",
        ]) {
          if (col in payload) {
            return {
              error: {
                code: "PGRST204",
                message: `Could not find the '${col}' column of 'products' in the schema cache`,
              },
            };
          }
        }
        if ("negative_stock_mode" in payload) {
          return {
            error: {
              code: "42703",
              message: 'column "negative_stock_mode" of relation "products" does not exist',
            },
          };
        }
        return { data: { id: "prod-1" }, error: null };
      },
      {
        allowedColumnsToStrip: OPTIONAL_PRODUCT_SCHEMA_COLUMNS,
        maxRetries: OPTIONAL_PRODUCT_SCHEMA_COLUMNS.length,
      },
    );

    expect(result.error).toBeNull();
    expect(result.data).toEqual({ id: "prod-1" });
    expect(result.strippedColumns).toEqual([
      "consumption_mode",
      "is_purchasable",
      "is_sellable",
      "inventory_model",
      "product_type",
      "average_cost",
      "negative_stock_mode",
    ]);
    expect(seen).toHaveLength(8);
    expect(seen[7]).toEqual({
      id: "prod-1",
      business_id: "biz-1",
      name: "Iced Latte",
      selling_price: 150,
      cost_price: 60,
      status: "active",
      item_subtype: "standard_product",
    });
    expect(PRODUCTS_MIGRATION_MESSAGE).toContain(
      "20261231000300_sync_full_products_schema_parity.sql",
    );
  });

  it("never strips core required product columns", async () => {
    const coreCols = [
      "id",
      "business_id",
      "name",
      "selling_price",
      "cost_price",
      "stock",
      "status",
    ];
    for (const col of coreCols) {
      expect(OPTIONAL_PRODUCT_SCHEMA_COLUMNS).not.toContain(col);
      const res = await executeWithMissingColumnFallback(
        {
          business_id: "biz-1",
          name: "Item",
          selling_price: 100,
          cost_price: 50,
          status: "active",
        },
        async () => ({
          error: {
            code: "PGRST204",
            message: `Could not find the '${col}' column of 'products' in the schema cache`,
          },
        }),
        {
          allowedColumnsToStrip: OPTIONAL_PRODUCT_SCHEMA_COLUMNS,
          maxRetries: OPTIONAL_PRODUCT_SCHEMA_COLUMNS.length,
        },
      );
      expect(res.error).toBeTruthy();
      expect(res.strippedColumns).toEqual([]);
    }
  });

  it("detects missing RPC functions from PostgREST PGRST202 and Postgres 42883 errors", () => {
    const pgrst202 = {
      code: "PGRST202",
      details:
        "Searched for the function public.get_software_provider_settings without parameters or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache.",
      hint: null,
      message:
        "Could not find the function public.get_software_provider_settings without parameters in the schema cache",
    };
    expect(isMissingSchemaRpcError(pgrst202)).toBe(true);
    expect(isMissingSchemaRpcError(pgrst202, "get_software_provider_settings")).toBe(true);
    expect(isMissingSchemaRpcError(pgrst202, "other_rpc")).toBe(true);

    const pg42883 = {
      code: "42883",
      message: "function public.get_software_provider_settings() does not exist",
    };
    expect(isMissingSchemaRpcError(pg42883, "get_software_provider_settings")).toBe(true);

    const rlsError = { code: "42501", message: "permission denied for function" };
    expect(isMissingSchemaRpcError(rlsError)).toBe(false);
    expect(isMissingSchemaRpcError(null)).toBe(false);
  });
});

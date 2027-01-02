import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { isMissingSchemaTableError } from "@/lib/schema-cache-fallback";

import {
  deleteLegalEntity,
  formatLegalEntityDbError,
  saveLegalEntity,
} from "./legal-entity-service";

function makeChain(result: unknown) {
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  chain.select = vi.fn(self);
  chain.eq = vi.fn(self);
  chain.neq = vi.fn(self);
  chain.limit = vi.fn(() => Promise.resolve(result));
  chain.single = vi.fn(() => Promise.resolve(result));
  chain.insert = vi.fn(self);
  chain.update = vi.fn(self);
  chain.delete = vi.fn(self);
  chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return chain;
}

describe("legal-entity-service", () => {
  it("formats common Postgres errors into actionable messages while keeping missing-table detection", () => {
    expect(
      formatLegalEntityDbError("save legal entity", {
        code: "23505",
        message:
          'duplicate key value violates unique constraint "legal_entities_business_code_uniq"',
      }),
    ).toMatch(/unique entity code/i);

    expect(
      formatLegalEntityDbError("save legal entity", {
        code: "42501",
        message: "new row violates row-level security policy",
      }),
    ).toMatch(/owners or admins/i);

    expect(
      formatLegalEntityDbError("delete legal entity", {
        code: "23503",
        message: "update or delete on table violates foreign key constraint",
      }),
    ).toMatch(/linked to employees or payslips/i);

    const missingMsg = formatLegalEntityDbError("load legal entities", {
      code: "PGRST205",
      message: "Could not find the table 'public.legal_entities' in the schema cache",
    });
    expect(isMissingSchemaTableError(missingMsg, "legal_entities")).toBe(true);
  });

  it("rolls back the previous default entity if inserting a new default fails", async () => {
    const updateCalls: Array<{
      payload: Record<string, unknown>;
      eqCalls: Array<[string, unknown]>;
    }> = [];
    let selectPhase = 0;

    const client = {
      from: vi.fn((table: string) => {
        expect(table).toBe("legal_entities");
        return {
          select: vi.fn(() => {
            selectPhase += 1;
            return makeChain(
              selectPhase === 1
                ? { data: [{ id: "prev-default-id" }], error: null }
                : { data: null, error: null },
            );
          }),
          update: vi.fn((payload: Record<string, unknown>) => {
            const eqCalls: Array<[string, unknown]> = [];
            updateCalls.push({ payload, eqCalls });
            const c: Record<string, unknown> = {};
            c.eq = vi.fn((col: string, val: unknown) => {
              eqCalls.push([col, val]);
              return c;
            });
            c.neq = vi.fn(() => c);
            c.then = (resolve: (v: unknown) => unknown) =>
              Promise.resolve({ data: null, error: null }).then(resolve);
            return c;
          }),
          insert: vi.fn(() =>
            makeChain({
              data: null,
              error: {
                code: "23505",
                message:
                  'duplicate key value violates unique constraint "legal_entities_business_code_uniq"',
              },
            }),
          ),
        };
      }),
    };

    await expect(
      saveLegalEntity(client as never, {
        businessId: "biz-1",
        code: "DEFAULT",
        legalName: "Duplicate Entity",
        countryCode: "PH",
        currencyCode: "PHP",
        locale: "en-PH",
        isDefault: true,
      }),
    ).rejects.toThrow(/unique entity code/i);

    expect(updateCalls).toHaveLength(2);
    expect(updateCalls[0]?.payload).toEqual({ is_default: false });
    expect(updateCalls[1]?.payload).toEqual({ is_default: true });
    expect(updateCalls[1]?.eqCalls).toContainEqual(["id", "prev-default-id"]);
  });

  it("preserves existingEmploymentCount when editing an entity", async () => {
    const client = {
      from: vi.fn(() => ({
        update: vi.fn(() =>
          makeChain({
            data: {
              id: "ent-1",
              business_id: "biz-1",
              code: "MAIN",
              legal_name: "Acme PH Inc.",
              country_code: "PH",
              currency_code: "PHP",
              locale: "en-PH",
              tax_id_last4: null,
              fiscal_year_start_month: 1,
              fiscal_year_start_day: 1,
              is_default: false,
            },
            error: null,
          }),
        ),
      })),
    };

    const saved = await saveLegalEntity(client as never, {
      id: "ent-1",
      businessId: "biz-1",
      code: "MAIN",
      legalName: "Acme PH Inc.",
      countryCode: "PH",
      currencyCode: "PHP",
      locale: "en-PH",
      isDefault: false,
      existingEmploymentCount: 7,
    });

    expect(saved.employmentCount).toBe(7);
    expect(saved.needsCountryConfirmation).toBe(false);
  });

  it("blocks deleting an entity with assigned employees", async () => {
    const deleteSpy = vi.fn();
    const client = {
      from: vi.fn((table: string) => {
        if (table === "employments") {
          return makeChain({ data: [{ id: "emp-1" }], error: null });
        }
        return { delete: deleteSpy };
      }),
    };

    await expect(deleteLegalEntity(client as never, "biz-1", "ent-1")).rejects.toThrow(
      /employees are assigned/i,
    );
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it("bundles real payroll SQL migrations into PayrollSchemaSetupNotice with no stubs", () => {
    const noticePath = path.resolve("src/components/payroll/payroll-schema-setup-notice.tsx");
    const source = fs.readFileSync(noticePath, "utf8");
    expect(source).not.toMatch(/Missing migration file:/);
    expect(source).toContain("20261220000100_multi_country_payroll_schema.sql?raw");
    expect(source).toContain("20261220000200_multi_country_payroll_backfill.sql?raw");
    expect(source).toContain("20261220000300_payroll_role_alignment.sql?raw");
    expect(source).toContain("20261220000400_generic_payroll_rulesets.sql?raw");
    expect(source).toContain("20261220000500_shadow_evaluations.sql?raw");

    for (const file of [
      "supabase/migrations/20261220000100_multi_country_payroll_schema.sql",
      "supabase/migrations/20261220000200_multi_country_payroll_backfill.sql",
      "supabase/migrations/20261220000300_payroll_role_alignment.sql",
      "supabase/migrations/20261220000400_generic_payroll_rulesets.sql",
      "supabase/migrations/20261220000500_shadow_evaluations.sql",
    ]) {
      expect(fs.existsSync(path.resolve(file))).toBe(true);
    }
  });
});

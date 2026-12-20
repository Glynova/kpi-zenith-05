import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { describe, expect, it } from "vitest";

import {
  buildPayslipLineSnapshots,
  finalizePayslipSnapshot,
  isPayrollRowImmutable,
} from "./payslip-snapshot";
import type { PayrollProfileDbClient } from "./profile-repository";
import type { StatutoryLine } from "./types";

const BIZ_ID = "11111111-1111-4111-8111-111111111111";
const EMP_ID = "22222222-2222-4222-8222-222222222222";
const LEGACY_PAYROLL_ID = "33333333-3333-4333-8333-333333333333";
const NEW_PAYROLL_ID = "44444444-4444-4444-8444-444444444444";

const SAMPLE_LINES: StatutoryLine[] = [
  {
    componentCode: "SSS_EE",
    label: "SSS Contribution",
    side: "employee_deduction",
    amountMinor: 85000,
    currencyCode: "PHP",
    currencyMinorUnit: 2,
    isManualOverride: false,
    jurisdiction: "work",
  },
  {
    componentCode: "BIR_WHT",
    label: "Withholding Tax (BIR)",
    side: "tax",
    amountMinor: 78120,
    currencyCode: "PHP",
    currencyMinorUnit: 2,
    isManualOverride: false,
    jurisdiction: "work",
  },
];

async function createPgliteWithSchema() {
  const db = new PGlite({ extensions: { btree_gist } });
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid $$;
    CREATE TABLE public.businesses (id uuid PRIMARY KEY, name text, currency text, country text);
    CREATE TABLE public.business_settings (business_id uuid PRIMARY KEY, extra jsonb DEFAULT '{}'::jsonb);
    CREATE TABLE public.business_compliance (business_id uuid PRIMARY KEY, tin text, base_currency text);
    CREATE TABLE public.employees (id uuid PRIMARY KEY, business_id uuid REFERENCES public.businesses(id), user_id uuid, full_name text);
    CREATE TABLE public.payroll (id uuid PRIMARY KEY, business_id uuid REFERENCES public.businesses(id), employee_id uuid);
    CREATE TABLE public.audit_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid, user_id uuid, action text, module text, record_id text,
      old_value jsonb, new_value jsonb, created_at timestamptz DEFAULT now()
    );
    CREATE FUNCTION public.is_business_member(_business_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
    CREATE FUNCTION public.business_role(_business_id uuid) RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'owner' $$;
    CREATE FUNCTION public.can_manage_sensitive(_business_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;

    INSERT INTO public.businesses (id, name, currency, country) VALUES ('${BIZ_ID}', 'Test Biz', 'PHP', 'PH');
    INSERT INTO public.employees (id, business_id, full_name) VALUES ('${EMP_ID}', '${BIZ_ID}', 'Maria');
    INSERT INTO public.payroll (id, business_id, employee_id) VALUES ('${LEGACY_PAYROLL_ID}', '${BIZ_ID}', '${EMP_ID}');
  `);

  const migrationSql = fs.readFileSync(
    path.resolve("supabase/migrations/20261220000100_multi_country_payroll_schema.sql"),
    "utf8",
  );
  await db.exec(migrationSql);

  // New payroll row inserted AFTER migration defaults to is_legacy = false
  await db.exec(
    `INSERT INTO public.payroll (id, business_id, employee_id) VALUES ('${NEW_PAYROLL_ID}', '${BIZ_ID}', '${EMP_ID}');`,
  );

  return db;
}

function wrapPgliteClient(pg: PGlite): PayrollProfileDbClient {
  return {
    from(table: string) {
      return {
        select(_cols: string) {
          const filters: Array<[string, unknown]> = [];
          const q = {
            eq(col: string, val: unknown) {
              filters.push([col, val]);
              return q;
            },
            maybeSingle: async () => {
              const where = filters.map(([c], i) => `${c} = $${i + 1}`).join(" AND ");
              const res = await pg.query(
                `SELECT * FROM public.${table} WHERE ${where} LIMIT 1`,
                filters.map(([, v]) => v),
              );
              return { data: res.rows[0] ?? null, error: null };
            },
            then: (
              onFulfilled: (val: unknown) => unknown,
              onRejected?: (err: unknown) => unknown,
            ) => {
              const where = filters.map(([c], i) => `${c} = $${i + 1}`).join(" AND ");
              return pg
                .query(
                  `SELECT * FROM public.${table}${where ? ` WHERE ${where}` : ""}`,
                  filters.map(([, v]) => v),
                )
                .then((res) => ({ data: res.rows, error: null }))
                .then(onFulfilled, onRejected);
            },
          };
          return q;
        },
        insert: async (rows: Record<string, unknown>[]) => {
          for (const row of rows) {
            const cols = Object.keys(row);
            const placeholders = cols.map((_, i) => `$${i + 1}`).join(", ");
            await pg.query(
              `INSERT INTO public.${table} (${cols.join(", ")}) VALUES (${placeholders})`,
              cols.map((c) => {
                const v = row[c];
                return c === "metadata_json" ? JSON.stringify(v) : v;
              }),
            );
          }
          return { error: null };
        },
        update(patch: Record<string, unknown>) {
          const filters: Array<[string, unknown]> = [];
          const q = {
            eq(col: string, val: unknown) {
              filters.push([col, val]);
              return q;
            },
            then: (
              onFulfilled: (val: unknown) => unknown,
              onRejected?: (err: unknown) => unknown,
            ) => {
              const patchCols = Object.keys(patch);
              const setClause = patchCols.map((c, i) => `${c} = $${i + 1}`).join(", ");
              const where = filters
                .map(([c], i) => `${c} = $${patchCols.length + i + 1}`)
                .join(" AND ");
              return pg
                .query(`UPDATE public.${table} SET ${setClause} WHERE ${where}`, [
                  ...patchCols.map((c) => patch[c]),
                  ...filters.map(([, v]) => v),
                ])
                .then(() => ({ error: null }))
                .then(onFulfilled, onRejected);
            },
          };
          return q;
        },
      };
    },
  };
}

describe("finalized payslip_lines snapshots & legacy immutability (real PGlite)", () => {
  it("marks legacy/finalized rows immutable and records ruleset_id & currency_minor_unit", () => {
    expect(isPayrollRowImmutable({ id: "1", isLegacy: true, finalizedAt: null })).toBe(true);
    expect(
      isPayrollRowImmutable({ id: "2", isLegacy: false, finalizedAt: "2026-06-15T00:00:00Z" }),
    ).toBe(true);
    expect(
      isPayrollRowImmutable({ id: "3", isLegacy: false, finalizedAt: null }, [
        { is_finalized: true },
      ]),
    ).toBe(true);
    expect(isPayrollRowImmutable({ id: "4", isLegacy: false, finalizedAt: null }, [])).toBe(false);

    const inserts = buildPayslipLineSnapshots({
      businessId: BIZ_ID,
      payrollId: NEW_PAYROLL_ID,
      rulesetId: "rs-1",
      rulesetCode: "PH_STATUTORY",
      rulesetVersion: "2025.1",
      lines: SAMPLE_LINES,
      warnings: [{ code: "CROSS_BORDER", message: "Work country differs." }],
    });
    expect(inserts).toHaveLength(2);
    expect(inserts[0]?.ruleset_id).toBe("rs-1");
    expect(inserts[0]?.currency_minor_unit).toBe(2);
    expect(inserts[0]?.is_finalized).toBe(true);
    expect(inserts[0]?.metadata_json.warnings).toBeDefined();
  });

  it("skips legacy rows, finalizes new rows once, skips re-finalization, and enforces DB immutability trigger", async () => {
    const pg = await createPgliteWithSchema();
    try {
      const client = wrapPgliteClient(pg);
      const rs = await pg.query<{ id: string }>(
        `SELECT id FROM public.statutory_rulesets WHERE country_code = 'PH' LIMIT 1`,
      );
      const rulesetId = rs.rows[0]!.id;

      // 1. Legacy row must be skipped with zero payslip_lines inserted
      const legacyOutcome = await finalizePayslipSnapshot({
        client,
        businessId: BIZ_ID,
        payrollId: LEGACY_PAYROLL_ID,
        currencyCode: "PHP",
        rulesetId,
        lines: SAMPLE_LINES,
      });
      expect(legacyOutcome.status).toBe("skipped_legacy");

      // 2. New row finalizes and snapshots exact ruleset_id & currency_minor_unit
      const newOutcome = await finalizePayslipSnapshot({
        client,
        businessId: BIZ_ID,
        payrollId: NEW_PAYROLL_ID,
        currencyCode: "PHP",
        rulesetId,
        rulesetCode: "PH_STATUTORY",
        rulesetVersion: "2025.1",
        lines: SAMPLE_LINES,
        warnings: [
          {
            code: "LEGACY_COUNTRY_UNCONFIRMED",
            message: "payroll country unconfirmed",
          },
        ],
      });
      expect(newOutcome.status).toBe("finalized");
      if (newOutcome.status === "finalized") {
        expect(newOutcome.insertedLines).toBe(2);
      }

      // 3. Re-running finalization must NOT recompute or duplicate lines
      const secondOutcome = await finalizePayslipSnapshot({
        client,
        businessId: BIZ_ID,
        payrollId: NEW_PAYROLL_ID,
        currencyCode: "PHP",
        rulesetId,
        lines: SAMPLE_LINES,
      });
      expect(secondOutcome.status).toBe("skipped_already_finalized");

      const stored = await pg.query<{
        ruleset_id: string;
        currency_minor_unit: number;
        amount_minor: string;
      }>(
        `SELECT ruleset_id, currency_minor_unit, amount_minor FROM public.payslip_lines WHERE payroll_id = $1 ORDER BY component_code`,
        [NEW_PAYROLL_ID],
      );
      expect(stored.rows).toHaveLength(2);
      expect(stored.rows[0]?.ruleset_id).toBe(rulesetId);
      expect(Number(stored.rows[0]?.currency_minor_unit)).toBe(2);

      // 4. Direct SQL UPDATE/DELETE on finalized line must be blocked by DB trigger
      await expect(
        pg.query(`UPDATE public.payslip_lines SET amount_minor = 1 WHERE payroll_id = $1`, [
          NEW_PAYROLL_ID,
        ]),
      ).rejects.toThrow(/immutable/i);
    } finally {
      await pg.close();
    }
  }, 30_000);
});

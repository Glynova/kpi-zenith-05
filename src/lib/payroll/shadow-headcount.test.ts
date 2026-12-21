import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { describe, expect, it } from "vitest";

import {
  buildServerShadowMismatchReport,
  getShadowCycleHeadcountServer,
} from "../payroll-orchestrator.server";
import { buildShadowMismatchReport, type ShadowEvaluationEvent } from "./orchestrator";

const ROOT = process.cwd();
const MIGRATION_0100 = readFileSync(
  path.join(ROOT, "supabase/migrations/20261220000100_multi_country_payroll_schema.sql"),
  "utf8",
);
const MIGRATION_0200 = readFileSync(
  path.join(ROOT, "supabase/migrations/20261220000200_multi_country_payroll_backfill.sql"),
  "utf8",
);
const MIGRATION_0300 = readFileSync(
  path.join(ROOT, "supabase/migrations/20261220000300_payroll_role_alignment.sql"),
  "utf8",
);
const MIGRATION_0400 = readFileSync(
  path.join(ROOT, "supabase/migrations/20261220000400_generic_payroll_rulesets.sql"),
  "utf8",
);

const BIZ_A = "00000000-0000-4000-8000-0000000000a1";
const BIZ_B = "00000000-0000-4000-8000-0000000000b2";
const USER_A = "00000000-0000-4000-8000-00000000aa01";
const USER_B = "00000000-0000-4000-8000-00000000bb02";
const ENT_A1 = "00000000-0000-4000-8000-00000000e0a1";
const ENT_A2 = "00000000-0000-4000-8000-00000000e0a2";
const ENT_B1 = "00000000-0000-4000-8000-00000000e0b1";

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Minimal Supabase-compatible query adapter backed by a real PGlite instance running as
 * `authenticated` with `request.jwt.claim.sub` set, so RLS policies enforce tenant isolation.
 */
function createPGliteSupabaseAdapter(db: PGlite, userId: string) {
  return {
    from(table: string) {
      const filters: Array<{ col: string; val: unknown }> = [];
      let selectedCols = "*";
      const builder = {
        select(cols: string) {
          selectedCols = cols;
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push({ col, val });
          return builder;
        },
        then<TResult1 = { data: unknown[]; error: null }, TResult2 = never>(
          onfulfilled?:
            ((value: { data: unknown[]; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          return (async () => {
            await db.exec(`RESET ROLE;`);
            await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [userId]);
            await db.exec(`SET ROLE authenticated;`);
            try {
              const where =
                filters.length > 0
                  ? `WHERE ${filters.map((f, i) => `${f.col} = $${i + 1}`).join(" AND ")}`
                  : "";
              const res = await db.query(
                `SELECT ${selectedCols} FROM public.${table} ${where}`,
                filters.map((f) => f.val),
              );
              const rows = res.rows.map((row) =>
                Object.fromEntries(
                  Object.entries(row as Record<string, unknown>).map(([k, v]) => [
                    k,
                    v instanceof Date ? v.toISOString().slice(0, 10) : v,
                  ]),
                ),
              );
              return { data: rows, error: null as null };
            } catch (error) {
              return { data: null, error };
            } finally {
              await db.exec(`RESET ROLE;`);
            }
          })().then(onfulfilled, onrejected);
        },
      };
      return builder;
    },
  };
}

async function setupPGliteWithFixtures(): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { btree_gist } });
  await db.exec(`
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE service_role NOLOGIN;

    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    CREATE TABLE public.businesses (
      id uuid PRIMARY KEY,
      name text NOT NULL,
      country text,
      currency text
    );
    CREATE TABLE public.business_compliance (
      business_id uuid PRIMARY KEY REFERENCES public.businesses(id),
      jurisdiction text,
      base_currency text,
      legal_name text,
      tin text
    );
    CREATE TABLE public.business_settings (
      business_id uuid PRIMARY KEY REFERENCES public.businesses(id),
      extra jsonb DEFAULT '{}'::jsonb
    );
    CREATE TABLE public.business_members (
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      user_id uuid NOT NULL,
      role text NOT NULL,
      PRIMARY KEY (business_id, user_id)
    );
    CREATE TABLE public.employees (
      id uuid PRIMARY KEY,
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      user_id uuid,
      hire_date date
    );
    CREATE TABLE public.payroll (
      id uuid PRIMARY KEY,
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      employee_id uuid NOT NULL REFERENCES public.employees(id),
      period_end date NOT NULL
    );
    CREATE TABLE public.audit_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid,
      user_id uuid,
      action text,
      module text,
      record_id text,
      old_value jsonb,
      new_value jsonb,
      created_at timestamptz DEFAULT now()
    );

    CREATE OR REPLACE FUNCTION public.is_business_member(_business_id uuid)
    RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS (
        SELECT 1 FROM public.business_members
        WHERE business_id = _business_id AND user_id = auth.uid()
      );
    $$;

    CREATE OR REPLACE FUNCTION public.business_role(_business_id uuid)
    RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT role FROM public.business_members
      WHERE business_id = _business_id AND user_id = auth.uid()
      LIMIT 1;
    $$;

    CREATE OR REPLACE FUNCTION public.can_manage_sensitive(_business_id uuid)
    RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT public.business_role(_business_id) IN ('owner', 'admin');
    $$;
  `);

  await db.exec(MIGRATION_0100);
  await db.exec(MIGRATION_0200);
  await db.exec(MIGRATION_0300);
  await db.exec(MIGRATION_0400);
  await db.exec(`GRANT USAGE ON SCHEMA public TO authenticated;`);
  await db.exec(
    `GRANT SELECT ON public.employments, public.payroll_profiles, public.employees TO authenticated;`,
  );

  await db.exec(`
    INSERT INTO auth.users (id) VALUES ('${USER_A}'), ('${USER_B}');
    INSERT INTO public.businesses (id, name, country, currency) VALUES
      ('${BIZ_A}', 'Tenant A', 'PH', 'PHP'),
      ('${BIZ_B}', 'Tenant B', 'PH', 'PHP');
    INSERT INTO public.business_members (business_id, user_id, role) VALUES
      ('${BIZ_A}', '${USER_A}', 'owner'),
      ('${BIZ_B}', '${USER_B}', 'owner');
    INSERT INTO public.legal_entities (id, business_id, code, legal_name, country_code, currency_code) VALUES
      ('${ENT_A1}', '${BIZ_A}', 'ENT_A1', 'Entity A1', 'PH', 'PHP'),
      ('${ENT_A2}', '${BIZ_A}', 'ENT_A2', 'Entity A2', 'PH', 'PHP'),
      ('${ENT_B1}', '${BIZ_B}', 'ENT_B1', 'Entity B1', 'PH', 'PHP');
  `);

  return db;
}

describe("Server-side shadow headcount helper, cycle rules & boundary checks", () => {
  it("keeps payroll .server modules out of client components and non-API routes", () => {
    const clientDirs = [path.join(ROOT, "src/components"), path.join(ROOT, "src/routes")];
    const forbiddenRe =
      /from\s+["'][^"']*payroll(?:-[a-z]+)*\.server(?:\.[tj]s)?["']|import\(\s*["'][^"']*payroll(?:-[a-z]+)*\.server(?:\.[tj]s)?["']\s*\)/;

    for (const dir of clientDirs) {
      for (const file of walkFiles(dir)) {
        const rel = path.relative(ROOT, file);
        if (rel.startsWith(`src${path.sep}routes${path.sep}api${path.sep}`)) continue;
        const content = readFileSync(file, "utf8");
        expect(
          content,
          `Client module ${rel} must not import a payroll .server module`,
        ).not.toMatch(forbiddenRe);
      }
    }
  });

  it("enforces stored-date cycle window rules, AUTO-only filter, missing hire_date, and tenant isolation on PGlite", async () => {
    const db = await setupPGliteWithFixtures();
    try {
      // Cycle under test: 2026-06-01 .. 2026-06-15
      const fixtures: Array<{
        empId: string;
        employmentId: string;
        bizId: string;
        entId: string;
        hire: string | null;
        term: string | null;
        mode: "AUTO" | "OFF" | "MANUAL";
      }> = [
        // 1. Active whole cycle (AUTO) -> INCLUDED
        {
          empId: "10000000-0000-4000-8000-000000000001",
          employmentId: "20000000-0000-4000-8000-000000000001",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2025-01-01",
          term: null,
          mode: "AUTO",
        },
        // 2. Hired ON period_end (2026-06-15, AUTO) -> INCLUDED
        {
          empId: "10000000-0000-4000-8000-000000000002",
          employmentId: "20000000-0000-4000-8000-000000000002",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2026-06-15",
          term: null,
          mode: "AUTO",
        },
        // 3. Hired the day AFTER period_end (2026-06-16, AUTO) -> EXCLUDED
        {
          empId: "10000000-0000-4000-8000-000000000003",
          employmentId: "20000000-0000-4000-8000-000000000003",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2026-06-16",
          term: null,
          mode: "AUTO",
        },
        // 4. Terminated ON period_start (2026-06-01, AUTO) -> INCLUDED
        {
          empId: "10000000-0000-4000-8000-000000000004",
          employmentId: "20000000-0000-4000-8000-000000000004",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2025-01-01",
          term: "2026-06-01",
          mode: "AUTO",
        },
        // 5. Terminated the day BEFORE period_start (2026-05-31, AUTO) -> EXCLUDED
        {
          empId: "10000000-0000-4000-8000-000000000005",
          employmentId: "20000000-0000-4000-8000-000000000005",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2025-01-01",
          term: "2026-05-31",
          mode: "AUTO",
        },
        // 6. OFF profile -> EXCLUDED
        {
          empId: "10000000-0000-4000-8000-000000000006",
          employmentId: "20000000-0000-4000-8000-000000000006",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2025-01-01",
          term: null,
          mode: "OFF",
        },
        // 7. MANUAL profile -> EXCLUDED
        {
          empId: "10000000-0000-4000-8000-000000000007",
          employmentId: "20000000-0000-4000-8000-000000000007",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2025-01-01",
          term: null,
          mode: "MANUAL",
        },
        // 8. Missing hire_date (AUTO) -> counted in missingHireDateCount (EMPLOYMENT_DATES_MISSING)
        {
          empId: "10000000-0000-4000-8000-000000000008",
          employmentId: "20000000-0000-4000-8000-000000000008",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: null,
          term: null,
          mode: "AUTO",
        },
        // 9. Different legal entity in same business (ENT_A2) -> EXCLUDED from ENT_A1
        {
          empId: "10000000-0000-4000-8000-000000000009",
          employmentId: "20000000-0000-4000-8000-000000000009",
          bizId: BIZ_A,
          entId: ENT_A2,
          hire: "2025-01-01",
          term: null,
          mode: "AUTO",
        },
        // 10. Different tenant (BIZ_B) -> ISOLATED by RLS
        {
          empId: "10000000-0000-4000-8000-000000000010",
          employmentId: "20000000-0000-4000-8000-000000000010",
          bizId: BIZ_B,
          entId: ENT_B1,
          hire: "2025-01-01",
          term: null,
          mode: "AUTO",
        },
      ];

      for (const f of fixtures) {
        await db.query(
          `INSERT INTO public.employees (id, business_id, hire_date) VALUES ($1, $2, $3)`,
          [f.empId, f.bizId, f.hire],
        );
        await db.query(
          `INSERT INTO public.employments (id, business_id, employee_id, legal_entity_id, hire_date, termination_date)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [f.employmentId, f.bizId, f.empId, f.entId, f.hire, f.term],
        );
        await db.query(
          `INSERT INTO public.payroll_profiles (business_id, employment_id, statutory_mode)
           VALUES ($1, $2, $3)`,
          [f.bizId, f.employmentId, f.mode],
        );
      }

      const supabaseA = createPGliteSupabaseAdapter(db, USER_A);
      const lookupA = await getShadowCycleHeadcountServer({
        supabase: supabaseA,
        businessId: BIZ_A,
        legalEntityId: ENT_A1,
        periodStart: "2026-06-01",
        periodEnd: "2026-06-15",
      });
      // Expected: #1 (full cycle), #2 (hired on period_end), #4 (terminated on period_start) = 3; missing hire_date: #8 = 1
      expect(lookupA).toEqual({
        ok: true,
        cycle: {
          periodStart: "2026-06-01",
          periodEnd: "2026-06-15",
          expectedEmployeeCount: 3,
          missingHireDateCount: 1,
        },
      });
      const serializedLookup = JSON.stringify(lookupA);
      for (const f of fixtures) {
        expect(serializedLookup).not.toContain(f.empId);
        expect(serializedLookup).not.toContain(f.employmentId);
      }

      // Cross-tenant attempt: USER_A querying BIZ_B gets 0 rows (RLS isolated)
      const crossTenant = await getShadowCycleHeadcountServer({
        supabase: supabaseA,
        businessId: BIZ_B,
        legalEntityId: ENT_B1,
        periodStart: "2026-06-01",
        periodEnd: "2026-06-15",
      });
      expect(crossTenant).toEqual({
        ok: true,
        cycle: {
          periodStart: "2026-06-01",
          periodEnd: "2026-06-15",
          expectedEmployeeCount: 0,
          missingHireDateCount: 0,
        },
      });

      // Mid-cycle hire missing from evaluations -> EMPLOYEE_COVERAGE_INCOMPLETE + EMPLOYMENT_DATES_MISSING
      const evals: ShadowEvaluationEvent[] = [
        // Only #1 and #4 evaluated (mid-cycle hire #2 missing)
        {
          businessId: BIZ_A,
          employeeId: fixtures[0].empId,
          periodStart: "2026-06-01",
          periodEnd: "2026-06-15",
          countryCode: "PH",
          rulesetId: "r-1",
          rulesetVersion: "2025.1",
          outcome: "compared_match",
          mismatchCount: 0,
          durationMs: 1,
        },
        {
          businessId: BIZ_A,
          employeeId: fixtures[3].empId,
          periodStart: "2026-06-01",
          periodEnd: "2026-06-15",
          countryCode: "PH",
          rulesetId: "r-1",
          rulesetVersion: "2025.1",
          outcome: "compared_match",
          mismatchCount: 0,
          durationMs: 1,
        },
      ];
      const serverReport = await buildServerShadowMismatchReport({
        supabase: supabaseA,
        businessId: BIZ_A,
        legalEntityId: ENT_A1,
        cycles: [{ periodStart: "2026-06-01", periodEnd: "2026-06-15" }],
        entries: [],
        evaluations: evals,
      });
      expect(serverReport.ok).toBe(true);
      if (serverReport.ok) {
        expect(serverReport.reports[0]).toMatchObject({
          businessId: BIZ_A,
          headcountKnown: true,
          missingHireDateCount: 1,
          evaluationsCounted: 2,
          requiredMinEvaluations: 10,
          distinctEmployeesByCycle: [
            {
              cycleKey: "2026-06-01..2026-06-15",
              periodStart: "2026-06-01",
              periodEnd: "2026-06-15",
              expectedEmployeeCount: 3,
              evaluatedEmployeeCount: 2,
              missingEmployeeCount: 1,
            },
          ],
          meetsExitCriteria: false,
          exitBlockers: [
            "EMPLOYMENT_DATES_MISSING",
            "INSUFFICIENT_PAY_CYCLES",
            "INSUFFICIENT_EVALUATIONS",
            "EMPLOYEE_COVERAGE_INCOMPLETE",
          ],
        });
        const serializedReport = JSON.stringify(serverReport);
        for (const f of fixtures) {
          expect(serializedReport).not.toContain(f.empId);
          expect(serializedReport).not.toContain(f.employmentId);
        }
      }
    } finally {
      await db.close();
    }
  });

  it("handles query errors with PII-free logging and HEADCOUNT_UNKNOWN even with explicit override", async () => {
    const loggedErrors: unknown[] = [];
    const failingSupabase = {
      from() {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          then(resolve: (v: unknown) => unknown) {
            return Promise.resolve(
              resolve({ data: null, error: new Error("sensitive db error: emp-secret-xyz") }),
            );
          },
        };
      },
    };

    const res = await buildServerShadowMismatchReport({
      supabase: failingSupabase,
      businessId: BIZ_A,
      legalEntityId: ENT_A1,
      cycles: [
        { periodStart: "2026-06-01", periodEnd: "2026-06-15" },
        { periodStart: "2026-06-16", periodEnd: "2026-06-30" },
      ],
      entries: [],
      evaluations: [
        {
          businessId: BIZ_A,
          employeeId: "emp-secret-xyz",
          periodStart: "2026-06-01",
          periodEnd: "2026-06-15",
          countryCode: "PH",
          rulesetId: "r-1",
          rulesetVersion: "2025.1",
          outcome: "compared_match",
          mismatchCount: 0,
          durationMs: 1,
        },
        {
          businessId: BIZ_A,
          employeeId: "emp-secret-xyz",
          periodStart: "2026-06-16",
          periodEnd: "2026-06-30",
          countryCode: "PH",
          rulesetId: "r-1",
          rulesetVersion: "2025.1",
          outcome: "compared_match",
          mismatchCount: 0,
          durationMs: 1,
        },
      ],
      minEvaluations: 2,
      logger: { logError: (e) => loggedErrors.push(e) },
    });

    expect(loggedErrors).toHaveLength(1);
    expect(JSON.stringify(loggedErrors)).not.toContain("emp-secret-xyz");
    expect(JSON.stringify(loggedErrors)).not.toContain("sensitive db error");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.reports[0]).toMatchObject({
        headcountKnown: false,
        requiredMinEvaluations: 2,
        minEvaluationsOverridden: true,
        meetsExitCriteria: false,
        exitBlockers: ["HEADCOUNT_UNKNOWN"],
      });
    }
  });

  it("catches RangeError for invalid headcount and returns a blocked report error state", async () => {
    const loggedErrors: unknown[] = [];
    const res = await buildServerShadowMismatchReport({
      supabase: null,
      businessId: BIZ_A,
      legalEntityId: ENT_A1,
      cycles: [{ periodStart: "2026-06-01", periodEnd: "2026-06-15" }],
      entries: [],
      evaluations: [],
      headcountByCycleOverride: [
        {
          periodStart: "2026-06-01",
          periodEnd: "2026-06-15",
          expectedEmployeeCount: -3,
          missingHireDateCount: 0,
        },
      ],
      logger: { logError: (e) => loggedErrors.push(e) },
    });

    expect(res).toEqual({
      ok: false,
      status: "blocked",
      blocker: "INVALID_HEADCOUNT",
      error: "Invalid headcount value; shadow exit report is blocked.",
      reports: [],
    });
    expect(loggedErrors).toEqual([{ code: "INVALID_HEADCOUNT" }]);
  });

  it("sums expected employees across counted cycles and clamps requiredMinEvaluations to [10, 20]", () => {
    const evals: ShadowEvaluationEvent[] = [
      ...Array.from({ length: 6 }, (_, i) => ({
        businessId: "biz-clamp",
        employeeId: `emp-${i}`,
        periodStart: "2026-06-01",
        periodEnd: "2026-06-15",
        countryCode: "PH",
        rulesetId: "r-1",
        rulesetVersion: "2025.1",
        outcome: "compared_match" as const,
        mismatchCount: 0,
        durationMs: 1,
      })),
      ...Array.from({ length: 8 }, (_, i) => ({
        businessId: "biz-clamp",
        employeeId: `emp-${i}`,
        periodStart: "2026-06-16",
        periodEnd: "2026-06-30",
        countryCode: "PH",
        rulesetId: "r-1",
        rulesetVersion: "2025.1",
        outcome: "compared_match" as const,
        mismatchCount: 0,
        durationMs: 1,
      })),
    ];

    const [report] = buildShadowMismatchReport([], {
      evaluations: evals,
      cycleHeadcountByBusiness: {
        "biz-clamp": [
          {
            periodStart: "2026-06-01",
            periodEnd: "2026-06-15",
            expectedEmployeeCount: 6,
            missingHireDateCount: 0,
          },
          {
            periodStart: "2026-06-16",
            periodEnd: "2026-06-30",
            expectedEmployeeCount: 8,
            missingHireDateCount: 0,
          },
        ],
      },
    });
    expect(report).toMatchObject({
      headcountKnown: true,
      evaluationsCounted: 14,
      requiredMinEvaluations: 14,
      minEvaluationsOverridden: false,
      meetsExitCriteria: true,
      exitBlockers: [],
    });
  });
});

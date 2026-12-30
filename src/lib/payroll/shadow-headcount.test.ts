import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { describe, expect, it } from "vitest";

import {
  buildServerShadowMismatchReport,
  computePayrollBatchCore,
  createPersistentShadowLogger,
  getShadowCycleHeadcountServer,
  getShadowEvaluationReportCore,
  resetGlobalShadowWriteMetricsForTests,
} from "../payroll-orchestrator.server";
import {
  buildShadowMismatchReport,
  type ShadowEvaluationEvent,
  type ShadowMismatchEntry,
} from "./orchestrator";
import type { StatutoryRulesetRepository } from "./types";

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
const MIGRATION_0500 = readFileSync(
  path.join(ROOT, "supabase/migrations/20261220000500_shadow_evaluations.sql"),
  "utf8",
);
const ROLLBACK_0500 = readFileSync(
  path.join(ROOT, "supabase/migrations/rollbacks/20261220000500_shadow_evaluations.down.sql"),
  "utf8",
);

const BIZ_A = "00000000-0000-4000-8000-0000000000a1";
const BIZ_B = "00000000-0000-4000-8000-0000000000b2";
const USER_A = "00000000-0000-4000-8000-00000000aa01";
const USER_A_ADMIN = "00000000-0000-4000-8000-00000000aa02";
const USER_A_MANAGER = "00000000-0000-4000-8000-00000000aa03";
const USER_A_HR = "00000000-0000-4000-8000-00000000aa04";
const USER_A_ACCOUNTANT = "00000000-0000-4000-8000-00000000aa05";
const USER_A_CASHIER = "00000000-0000-4000-8000-00000000aa06";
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
 * `authenticated` (or `service_role`) with `request.jwt.claim.sub` set, so RLS policies
 * enforce tenant and role isolation.
 */
function createPGliteSupabaseAdapter(
  db: PGlite,
  userId: string,
  role: "authenticated" | "service_role" = "authenticated",
) {
  const normalizeRows = (rows: unknown[]) =>
    rows.map((row) =>
      Object.fromEntries(
        Object.entries(row as Record<string, unknown>).map(([k, v]) => [
          k,
          v instanceof Date ? v.toISOString().slice(0, 10) : v,
        ]),
      ),
    );

  return {
    async rpc(fnName: string, args?: Record<string, unknown>) {
      await db.exec(`RESET ROLE;`);
      await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [userId]);
      await db.exec(`SET ROLE ${role};`);
      try {
        if (fnName === "is_business_member") {
          const res = await db.query(`SELECT public.is_business_member($1::uuid) AS val`, [
            args?._business_id,
          ]);
          return { data: (res.rows[0] as { val: boolean } | undefined)?.val ?? false, error: null };
        }
        if (fnName === "business_role") {
          const res = await db.query(`SELECT public.business_role($1::uuid) AS val`, [
            args?._business_id,
          ]);
          return {
            data: (res.rows[0] as { val: string | null } | undefined)?.val ?? null,
            error: null,
          };
        }
        return { data: null, error: new Error(`Unsupported RPC: ${fnName}`) };
      } catch (error) {
        return { data: null, error };
      } finally {
        await db.exec(`RESET ROLE;`);
      }
    },
    from(table: string) {
      const filters: Array<{ col: string; op: "=" | ">=" | "<="; val: unknown }> = [];
      let selectedCols = "*";
      let orderClause = "";
      let limitVal: number | null = null;
      let isMaybeSingle = false;
      let insertPayload: Record<string, unknown> | null = null;

      const execQuery = async () => {
        await db.exec(`RESET ROLE;`);
        await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [userId]);
        await db.exec(`SET ROLE ${role};`);
        try {
          if (insertPayload) {
            const keys = Object.keys(insertPayload);
            const placeholders = keys.map((_, i) => `$${i + 1}`).join(", ");
            const values = keys.map((k) => {
              const v = insertPayload?.[k];
              return v !== null && typeof v === "object" && !Array.isArray(v)
                ? JSON.stringify(v)
                : v;
            });
            await db.query(
              `INSERT INTO public.${table} (${keys.join(", ")}) VALUES (${placeholders})`,
              values,
            );
            return { data: null, error: null as null };
          }

          const where =
            filters.length > 0
              ? `WHERE ${filters.map((f, i) => `${f.col} ${f.op} $${i + 1}`).join(" AND ")}`
              : "";
          const limitSql = limitVal !== null ? `LIMIT ${limitVal}` : "";
          const res = await db.query(
            `SELECT ${selectedCols} FROM public.${table} ${where} ${orderClause} ${limitSql}`,
            filters.map((f) => f.val),
          );
          const rows = normalizeRows(res.rows);
          return {
            data: isMaybeSingle ? (rows[0] ?? null) : rows,
            error: null as null,
          };
        } catch (error) {
          return { data: null, error };
        } finally {
          await db.exec(`RESET ROLE;`);
        }
      };

      const builder = {
        select(cols: string) {
          selectedCols = cols;
          return builder;
        },
        insert(payload: Record<string, unknown>) {
          insertPayload = payload;
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push({ col, op: "=", val });
          return builder;
        },
        gte(col: string, val: unknown) {
          filters.push({ col, op: ">=", val });
          return builder;
        },
        lte(col: string, val: unknown) {
          filters.push({ col, op: "<=", val });
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderClause = `ORDER BY ${col} ${opts?.ascending === false ? "DESC" : "ASC"}`;
          return builder;
        },
        limit(n: number) {
          limitVal = n;
          return builder;
        },
        maybeSingle() {
          isMaybeSingle = true;
          return execQuery();
        },
        then<TResult1 = { data: unknown; error: unknown }, TResult2 = never>(
          onfulfilled?:
            ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>) | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          return execQuery().then(onfulfilled, onrejected);
        },
      };
      return builder;
    },
  };
}

async function setupPGliteWithFixtures(options?: { include0500?: boolean }): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { btree_gist } });
  await db.exec(`
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;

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
  if (options?.include0500 !== false) {
    await db.exec(MIGRATION_0500);
  }
  await db.exec(`GRANT USAGE ON SCHEMA public TO authenticated, service_role;`);
  await db.exec(
    `GRANT SELECT ON public.employments, public.payroll_profiles, public.employees, public.business_settings TO authenticated, service_role;`,
  );

  await db.exec(`
    INSERT INTO auth.users (id) VALUES
      ('${USER_A}'),
      ('${USER_A_ADMIN}'),
      ('${USER_A_MANAGER}'),
      ('${USER_A_HR}'),
      ('${USER_A_ACCOUNTANT}'),
      ('${USER_A_CASHIER}'),
      ('${USER_B}');
    INSERT INTO public.businesses (id, name, country, currency) VALUES
      ('${BIZ_A}', 'Tenant A', 'PH', 'PHP'),
      ('${BIZ_B}', 'Tenant B', 'PH', 'PHP');
    INSERT INTO public.business_members (business_id, user_id, role) VALUES
      ('${BIZ_A}', '${USER_A}', 'owner'),
      ('${BIZ_A}', '${USER_A_ADMIN}', 'admin'),
      ('${BIZ_A}', '${USER_A_MANAGER}', 'manager'),
      ('${BIZ_A}', '${USER_A_HR}', 'hr'),
      ('${BIZ_A}', '${USER_A_ACCOUNTANT}', 'accountant'),
      ('${BIZ_A}', '${USER_A_CASHIER}', 'cashier'),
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
      const fixtures: Array<{
        empId: string;
        employmentId: string;
        bizId: string;
        entId: string;
        hire: string | null;
        term: string | null;
        mode: "AUTO" | "OFF" | "MANUAL";
      }> = [
        {
          empId: "10000000-0000-4000-8000-000000000001",
          employmentId: "20000000-0000-4000-8000-000000000001",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2025-01-01",
          term: null,
          mode: "AUTO",
        },
        {
          empId: "10000000-0000-4000-8000-000000000002",
          employmentId: "20000000-0000-4000-8000-000000000002",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2026-06-15",
          term: null,
          mode: "AUTO",
        },
        {
          empId: "10000000-0000-4000-8000-000000000003",
          employmentId: "20000000-0000-4000-8000-000000000003",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2026-06-16",
          term: null,
          mode: "AUTO",
        },
        {
          empId: "10000000-0000-4000-8000-000000000004",
          employmentId: "20000000-0000-4000-8000-000000000004",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2025-01-01",
          term: "2026-06-01",
          mode: "AUTO",
        },
        {
          empId: "10000000-0000-4000-8000-000000000005",
          employmentId: "20000000-0000-4000-8000-000000000005",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2025-01-01",
          term: "2026-05-31",
          mode: "AUTO",
        },
        {
          empId: "10000000-0000-4000-8000-000000000006",
          employmentId: "20000000-0000-4000-8000-000000000006",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2025-01-01",
          term: null,
          mode: "OFF",
        },
        {
          empId: "10000000-0000-4000-8000-000000000007",
          employmentId: "20000000-0000-4000-8000-000000000007",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: "2025-01-01",
          term: null,
          mode: "MANUAL",
        },
        {
          empId: "10000000-0000-4000-8000-000000000008",
          employmentId: "20000000-0000-4000-8000-000000000008",
          bizId: BIZ_A,
          entId: ENT_A1,
          hire: null,
          term: null,
          mode: "AUTO",
        },
        {
          empId: "10000000-0000-4000-8000-000000000009",
          employmentId: "20000000-0000-4000-8000-000000000009",
          bizId: BIZ_A,
          entId: ENT_A2,
          hire: "2025-01-01",
          term: null,
          mode: "AUTO",
        },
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
      expect(lookupA).toEqual({
        ok: true,
        cycle: {
          periodStart: "2026-06-01",
          periodEnd: "2026-06-15",
          expectedEmployeeCount: 3,
          missingHireDateCount: 1,
          legacyOnlyEmployeeCount: 0,
        },
      });
      const serializedLookup = JSON.stringify(lookupA);
      for (const f of fixtures) {
        expect(serializedLookup).not.toContain(f.empId);
        expect(serializedLookup).not.toContain(f.employmentId);
      }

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
          legacyOnlyEmployeeCount: 0,
        },
      });

      const evals: ShadowEvaluationEvent[] = [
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
          legacyOnlyEmployeeCount: 0,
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
      }
    } finally {
      await db.close();
    }
  }, 15_000);

  it("detects legacy-only staff_statutory_configs employees as LEGACY_PROFILES_PRESENT without adding to expected headcount", async () => {
    const db = await setupPGliteWithFixtures();
    try {
      const empAuto = "30000000-0000-4000-8000-000000000001";
      const empOff = "30000000-0000-4000-8000-000000000002";
      const empManual = "30000000-0000-4000-8000-000000000003";
      const empOtherEntity = "30000000-0000-4000-8000-000000000004";
      const legacyOnly1 = "legacy-only-emp-secret-1";
      const legacyOnly2 = "legacy-only-emp-secret-2";

      for (const [empId, entId, mode] of [
        [empAuto, ENT_A1, "AUTO"],
        [empOff, ENT_A1, "OFF"],
        [empManual, ENT_A1, "MANUAL"],
        [empOtherEntity, ENT_A2, "AUTO"],
      ] as const) {
        const employmentId = `4${empId.slice(1)}`;
        await db.query(
          `INSERT INTO public.employees (id, business_id, hire_date) VALUES ($1, $2, '2025-01-01')`,
          [empId, BIZ_A],
        );
        await db.query(
          `INSERT INTO public.employments (id, business_id, employee_id, legal_entity_id, hire_date)
           VALUES ($1, $2, $3, $4, '2025-01-01')`,
          [employmentId, BIZ_A, empId, entId],
        );
        await db.query(
          `INSERT INTO public.payroll_profiles (business_id, employment_id, statutory_mode)
           VALUES ($1, $2, $3)`,
          [BIZ_A, employmentId, mode],
        );
      }

      const legacyJson = {
        staff_statutory_configs: {
          [empAuto]: { mode: "auto" },
          [empOff]: { mode: "off" },
          [empManual]: { mode: "manual" },
          [empOtherEntity]: { mode: "auto" },
          [legacyOnly1]: { mode: "auto" },
          [legacyOnly2]: { mode: "manual" },
        },
      };
      await db.query(
        `INSERT INTO public.business_settings (business_id, extra) VALUES ($1, $2::jsonb)`,
        [BIZ_A, JSON.stringify(legacyJson)],
      );

      const supabaseA = createPGliteSupabaseAdapter(db, USER_A);
      const lookup = await getShadowCycleHeadcountServer({
        supabase: supabaseA,
        businessId: BIZ_A,
        legalEntityId: ENT_A1,
        periodStart: "2026-06-01",
        periodEnd: "2026-06-15",
      });

      expect(lookup).toEqual({
        ok: true,
        cycle: {
          periodStart: "2026-06-01",
          periodEnd: "2026-06-15",
          expectedEmployeeCount: 1, // legacy-only employees NOT added
          missingHireDateCount: 0,
          legacyOnlyEmployeeCount: 2,
        },
      });
      const serialized = JSON.stringify(lookup);
      expect(serialized).not.toContain(legacyOnly1);
      expect(serialized).not.toContain(legacyOnly2);

      // Report emits LEGACY_PROFILES_PRESENT blocker even when cycles & coverage otherwise pass.
      const [report] = buildShadowMismatchReport([], {
        evaluations: [
          ...Array.from({ length: 5 }, (_, i) => ({
            businessId: BIZ_A,
            employeeId: empAuto,
            periodStart: `2026-0${i + 1}-01`,
            periodEnd: `2026-0${i + 1}-15`,
            countryCode: "PH",
            rulesetId: "r-1",
            rulesetVersion: "2025.1",
            outcome: "compared_match" as const,
            mismatchCount: 0,
            durationMs: 1,
          })),
          ...Array.from({ length: 5 }, (_, i) => ({
            businessId: BIZ_A,
            employeeId: empAuto,
            periodStart: `2026-0${i + 1}-16`,
            periodEnd: `2026-0${i + 1}-28`,
            countryCode: "PH",
            rulesetId: "r-1",
            rulesetVersion: "2025.1",
            outcome: "compared_match" as const,
            mismatchCount: 0,
            durationMs: 1,
          })),
        ],
        cycleHeadcountByBusiness: {
          [BIZ_A]: Array.from({ length: 5 }, (_, i) => [
            {
              periodStart: `2026-0${i + 1}-01`,
              periodEnd: `2026-0${i + 1}-15`,
              expectedEmployeeCount: 1,
              missingHireDateCount: 0,
              legacyOnlyEmployeeCount: 2,
            },
            {
              periodStart: `2026-0${i + 1}-16`,
              periodEnd: `2026-0${i + 1}-28`,
              expectedEmployeeCount: 1,
              missingHireDateCount: 0,
              legacyOnlyEmployeeCount: 0,
            },
          ]).flat(),
        },
      });
      expect(report).toMatchObject({
        headcountKnown: true,
        legacyOnlyEmployeeCount: 2,
        meetsExitCriteria: false,
        exitBlockers: ["LEGACY_PROFILES_PRESENT"],
      });

      // Invalid negative legacyOnlyEmployeeCount triggers INVALID_HEADCOUNT blocker.
      const invalidRes = await buildServerShadowMismatchReport({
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
            expectedEmployeeCount: 1,
            missingHireDateCount: 0,
            legacyOnlyEmployeeCount: -1,
          },
        ],
      });
      expect(invalidRes.ok).toBe(false);
      if (!invalidRes.ok) expect(invalidRes.blocker).toBe("INVALID_HEADCOUNT");
    } finally {
      await db.close();
    }
  }, 15_000);

  it("returns HEADCOUNT_UNKNOWN when business_settings read fails or staff_statutory_configs is malformed", async () => {
    const db = await setupPGliteWithFixtures();
    try {
      // Malformed staff_statutory_configs (array instead of plain object)
      await db.query(
        `INSERT INTO public.business_settings (business_id, extra) VALUES ($1, $2::jsonb)`,
        [BIZ_A, JSON.stringify({ staff_statutory_configs: ["bad-shape"] })],
      );
      const loggedErrors: unknown[] = [];
      const supabaseA = createPGliteSupabaseAdapter(db, USER_A);
      const malformedRes = await getShadowCycleHeadcountServer({
        supabase: supabaseA,
        businessId: BIZ_A,
        legalEntityId: ENT_A1,
        periodStart: "2026-06-01",
        periodEnd: "2026-06-15",
        logger: { logError: (e) => loggedErrors.push(e) },
      });
      expect(malformedRes).toEqual({ ok: false, reason: "HEADCOUNT_UNKNOWN" });
      expect(loggedErrors).toEqual([
        {
          code: "LEGACY_CONFIG_READ_FAILED",
          periodStart: "2026-06-01",
          periodEnd: "2026-06-15",
        },
      ]);

      // DB error specifically on business_settings
      const settingsErrorSupabase = {
        from(table: string) {
          const empty = { data: [], error: null };
          const err = { data: null, error: new Error("secret settings failure") };
          return {
            select() {
              return this;
            },
            eq() {
              return this;
            },
            maybeSingle() {
              return Promise.resolve(table === "business_settings" ? err : empty);
            },
            then(resolve: (v: unknown) => unknown) {
              return Promise.resolve(resolve(table === "business_settings" ? err : empty));
            },
          };
        },
      };
      const errorLogs: unknown[] = [];
      const errRes = await getShadowCycleHeadcountServer({
        supabase: settingsErrorSupabase,
        businessId: BIZ_A,
        legalEntityId: ENT_A1,
        periodStart: "2026-06-01",
        periodEnd: "2026-06-15",
        logger: { logError: (e) => errorLogs.push(e) },
      });
      expect(errRes).toEqual({ ok: false, reason: "HEADCOUNT_UNKNOWN" });
      expect(JSON.stringify(errorLogs)).not.toContain("secret settings failure");
      expect(errorLogs).toEqual([
        {
          code: "LEGACY_CONFIG_READ_FAILED",
          periodStart: "2026-06-01",
          periodEnd: "2026-06-15",
        },
      ]);
    } finally {
      await db.close();
    }
  }, 15_000);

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

  it("applies 20261220000500 forward/rollback migrations, enforces RLS & write-isolation, and supports owner/admin report + safe CSV", async () => {
    const db = await setupPGliteWithFixtures();
    try {
      const empId = "50000000-0000-4000-8000-000000000001";
      const employmentId = "60000000-0000-4000-8000-000000000001";
      await db.query(
        `INSERT INTO public.employees (id, business_id, hire_date) VALUES ($1, $2, '2025-01-01')`,
        [empId, BIZ_A],
      );
      await db.query(
        `INSERT INTO public.employments (id, business_id, employee_id, legal_entity_id, hire_date)
         VALUES ($1, $2, $3, $4, '2025-01-01')`,
        [employmentId, BIZ_A, empId, ENT_A1],
      );
      await db.query(
        `INSERT INTO public.payroll_profiles (business_id, employment_id, statutory_mode)
         VALUES ($1, $2, 'AUTO')`,
        [BIZ_A, employmentId],
      );

      // service_role can insert into shadow_evaluations.
      const serviceClient = createPGliteSupabaseAdapter(db, USER_A, "service_role");
      const { error: insertErr } = await serviceClient.from("shadow_evaluations").insert({
        business_id: BIZ_A,
        legal_entity_id: ENT_A1,
        employment_id: employmentId,
        cycle_key: "2026-06-01..2026-06-15",
        period_start: "2026-06-01",
        period_end: "2026-06-15",
        country_code: "PH",
        ruleset_id: null,
        ruleset_version: "=SUM(1+1)",
        outcome: "compared_mismatch",
        blocked_reason: "+cmd",
        mismatch_count: 1,
        mismatched_fields: ["@sss_ee"],
        deltas_minor: { "@sss_ee": { legacyMinor: 50000, packMinor: 50100, deltaMinor: 100 } },
        duration_ms: 12,
      });
      expect(insertErr).toBeNull();

      // Insert a row for tenant B to verify cross-tenant RLS isolation.
      const { error: insertBErr } = await serviceClient.from("shadow_evaluations").insert({
        business_id: BIZ_B,
        legal_entity_id: ENT_B1,
        employment_id: null,
        cycle_key: "2026-06-01..2026-06-15",
        period_start: "2026-06-01",
        period_end: "2026-06-15",
        country_code: "PH",
        ruleset_id: null,
        ruleset_version: "2025.1",
        outcome: "compared_match",
        blocked_reason: null,
        mismatch_count: 0,
        mismatched_fields: [],
        deltas_minor: {},
        duration_ms: 5,
      });
      expect(insertBErr).toBeNull();

      // Owner and admin see tenant A rows only.
      for (const userId of [USER_A, USER_A_ADMIN]) {
        await db.exec(`RESET ROLE;`);
        await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [userId]);
        await db.exec(`SET ROLE authenticated;`);
        const res = await db.query(`SELECT business_id FROM public.shadow_evaluations`);
        await db.exec(`RESET ROLE;`);
        expect(res.rows).toEqual([{ business_id: BIZ_A }]);
      }

      // Non-owner/admin roles see 0 rows.
      for (const userId of [USER_A_MANAGER, USER_A_HR, USER_A_ACCOUNTANT, USER_A_CASHIER]) {
        await db.exec(`RESET ROLE;`);
        await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [userId]);
        await db.exec(`SET ROLE authenticated;`);
        const res = await db.query(`SELECT id FROM public.shadow_evaluations`);
        await db.exec(`RESET ROLE;`);
        expect(res.rows).toHaveLength(0);
      }

      // Direct client INSERT/UPDATE/DELETE denied for authenticated & anon.
      for (const role of ["authenticated", "anon"] as const) {
        await db.exec(`RESET ROLE;`);
        await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [USER_A]);
        await db.exec(`SET ROLE ${role};`);
        await expect(
          db.query(
            `INSERT INTO public.shadow_evaluations (business_id, cycle_key, period_end, outcome)
             VALUES ($1, '2026-06-15', '2026-06-15', 'compared_match')`,
            [BIZ_A],
          ),
        ).rejects.toThrow();
        await expect(
          db.query(`UPDATE public.shadow_evaluations SET outcome = 'error'`),
        ).rejects.toThrow();
        await expect(db.query(`DELETE FROM public.shadow_evaluations`)).rejects.toThrow();
        await db.exec(`RESET ROLE;`);
      }

      // Retention purge enforces >= 90 day floor and removes expired rows for service_role.
      await db.exec(`SET ROLE service_role;`);
      await expect(db.query(`SELECT public.purge_expired_shadow_evaluations(30)`)).rejects.toThrow(
        /at least 90 days/,
      );
      await db.exec(`RESET ROLE;`);
      await db.query(
        `UPDATE public.shadow_evaluations SET created_at = now() - interval '200 days' WHERE business_id = $1`,
        [BIZ_B],
      );
      await db.exec(`SET ROLE service_role;`);
      const purged = await db.query(`SELECT public.purge_expired_shadow_evaluations(180) AS count`);
      await db.exec(`RESET ROLE;`);
      expect(purged.rows).toEqual([{ count: 1 }]);

      // Owner report + formula-neutralized CSV.
      const ownerClient = createPGliteSupabaseAdapter(db, USER_A);
      const reportRes = await getShadowEvaluationReportCore({
        supabase: ownerClient,
        input: {
          businessId: BIZ_A,
          legalEntityId: ENT_A1,
        },
      });
      expect(reportRes.ok).toBe(true);
      expect(reportRes.report).toMatchObject({
        businessId: BIZ_A,
        totalMismatches: 1,
        evaluationsCounted: 1,
        headcountKnown: true,
        legacyOnlyEmployeeCount: 0,
        meetsExitCriteria: false,
      });
      // Formula-leading values must be single-quote neutralized by csvCell.
      expect(reportRes.csv).toContain(`"'=SUM(1+1)"`);
      expect(reportRes.csv).toContain(`"'+cmd"`);
      expect(reportRes.csv).toContain(`"'@sss_ee"`);

      // Non-owner/admin roles rejected by server function.
      for (const userId of [USER_A_MANAGER, USER_A_HR, USER_A_ACCOUNTANT, USER_A_CASHIER, USER_B]) {
        const deniedClient = createPGliteSupabaseAdapter(db, userId);
        await expect(
          getShadowEvaluationReportCore({
            supabase: deniedClient,
            input: { businessId: BIZ_A, legalEntityId: ENT_A1 },
          }),
        ).rejects.toThrow();
      }

      // Check constraint rejects invalid outcomes & non-object deltas_minor.
      await expect(
        db.query(
          `INSERT INTO public.shadow_evaluations (business_id, cycle_key, period_end, outcome)
           VALUES ($1, '2026-06-15', '2026-06-15', 'invalid_outcome')`,
          [BIZ_A],
        ),
      ).rejects.toThrow();
      await expect(
        db.query(
          `INSERT INTO public.shadow_evaluations (business_id, cycle_key, period_end, outcome, deltas_minor)
           VALUES ($1, '2026-06-15', '2026-06-15', 'compared_match', '[]'::jsonb)`,
          [BIZ_A],
        ),
      ).rejects.toThrow();

      // Rollback drops purge function & table cleanly.
      await db.exec(ROLLBACK_0500);
      const checkTable = await db.query(`SELECT to_regclass('public.shadow_evaluations') AS tbl`);
      expect(checkTable.rows).toEqual([{ tbl: null }]);
    } finally {
      await db.close();
    }
  }, 15_000);

  it("isolates fire-and-forget shadow write timeouts/failures, preserves PII-free payloads, and skips writes in LEGACY/PACK", async () => {
    resetGlobalShadowWriteMetricsForTests();
    const failures: unknown[] = [];

    // 1. Timeout isolation
    const metricsTimeout = {
      attemptedCount: 0,
      succeededCount: 0,
      failedCount: 0,
      timedOutCount: 0,
      lastErrorCode: null,
    };
    const hangingAdmin = {
      from() {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          maybeSingle() {
            return Promise.resolve({ data: null, error: null });
          },
          insert() {
            return new Promise(() => {
              // never resolves
            });
          },
        };
      },
    };
    const timeoutLogger = createPersistentShadowLogger({
      adminClient: hangingAdmin,
      timeoutMs: 25,
      baseLogger: { logMismatch: () => undefined, logEvaluation: () => undefined },
      onFailure: (e) => failures.push(e),
      metricsTarget: metricsTimeout,
    });
    const entry: ShadowMismatchEntry = {
      businessId: BIZ_A,
      employeeId: "emp-secret-name-check",
      periodEnd: "2026-06-15",
      rulesetId: "not-a-uuid",
      rulesetVersion: "2025.1",
      countryCode: "PH",
      field: "sss_ee",
      legacyMinor: 50000,
      packMinor: 50200,
    };
    timeoutLogger.logMismatch(entry);
    timeoutLogger.logEvaluation?.({
      businessId: BIZ_A,
      employeeId: "emp-secret-name-check",
      periodStart: "2026-06-01",
      periodEnd: "2026-06-15",
      countryCode: "PH",
      rulesetId: "not-a-uuid",
      rulesetVersion: "2025.1",
      outcome: "compared_mismatch",
      mismatchCount: 1,
      durationMs: 4,
    });
    await timeoutLogger.flush();
    expect(metricsTimeout).toEqual({
      attemptedCount: 1,
      succeededCount: 0,
      failedCount: 1,
      timedOutCount: 1,
      lastErrorCode: "SHADOW_WRITE_TIMEOUT",
    });
    expect(failures).toEqual([
      {
        code: "SHADOW_WRITE_TIMEOUT",
        outcome: "compared_mismatch",
        periodEnd: "2026-06-15",
      },
    ]);

    // 2. Rejecting write & PII-free payload check
    const capturedInserts: Array<{ table: string; payload: Record<string, unknown> }> = [];
    const failingMetrics = {
      attemptedCount: 0,
      succeededCount: 0,
      failedCount: 0,
      timedOutCount: 0,
      lastErrorCode: null,
    };
    const capturingAdmin = {
      from(table: string) {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          maybeSingle() {
            return Promise.resolve({ data: null, error: null });
          },
          insert(payload: Record<string, unknown>) {
            capturedInserts.push({ table, payload });
            return Promise.resolve({ error: new Error("secret insert failure") });
          },
        };
      },
    };
    const failLogger = createPersistentShadowLogger({
      adminClient: capturingAdmin,
      timeoutMs: 100,
      baseLogger: { logMismatch: () => undefined, logEvaluation: () => undefined },
      onFailure: () => undefined,
      metricsTarget: failingMetrics,
    });
    failLogger.logMismatch(entry);
    failLogger.logEvaluation?.({
      businessId: BIZ_A,
      employeeId: "emp-secret-name-check",
      periodStart: "2026-06-01",
      periodEnd: "2026-06-15",
      countryCode: "PH",
      rulesetId: "not-a-uuid",
      rulesetVersion: "2025.1",
      outcome: "compared_mismatch",
      mismatchCount: 1,
      durationMs: 4,
    });
    await failLogger.flush();
    expect(capturedInserts).toHaveLength(1);
    expect(capturedInserts[0].table).toBe("shadow_evaluations");
    expect(capturedInserts[0].payload.ruleset_id).toBeNull();
    expect(JSON.stringify(capturedInserts[0].payload)).not.toContain("emp-secret-name-check");
    expect(failingMetrics.failedCount).toBe(1);
    expect(failingMetrics.lastErrorCode).toBe("SHADOW_WRITE_FAILED");

    // 3. LEGACY mode does zero shadow writes even when shadowAdminClient is provided.
    let legacyAdminCalls = 0;
    const legacyAdmin = {
      from() {
        legacyAdminCalls += 1;
        return { insert: () => Promise.resolve({ error: null }) };
      },
    };
    const legacySupabase = {
      rpc(fn: string) {
        if (fn === "is_business_member") return Promise.resolve({ data: true, error: null });
        if (fn === "business_role") return Promise.resolve({ data: "owner", error: null });
        return Promise.resolve({ data: null, error: null });
      },
      from() {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          maybeSingle() {
            return Promise.resolve({
              data: { extra: { payroll_engine_mode: "LEGACY" } },
              error: null,
            });
          },
        };
      },
    };
    const emptyRulesetRepo: StatutoryRulesetRepository = {
      findEffective: async () => null,
      findById: async () => null,
    };
    const legacyRes = await computePayrollBatchCore({
      supabase: legacySupabase,
      businessId: BIZ_A,
      items: [
        {
          employeeId: "emp-1",
          periodStart: "2026-06-01",
          periodEnd: "2026-06-15",
          periodGrossPay: 20000,
          periodFactor: 0.5,
          config: { mode: "auto" },
        },
      ],
      rulesetRepository: emptyRulesetRepo,
      shadowAdminClient: legacyAdmin,
      maxModeReader: () => null,
    });
    expect(legacyRes.results["emp-1"].servedBy).toBe("LEGACY");
    expect(legacyAdminCalls).toBe(0);

    // 4. SHADOW mode with hanging shadowAdminClient still serves exact LEGACY result promptly.
    const shadowSupabase = {
      rpc(fn: string) {
        if (fn === "is_business_member") return Promise.resolve({ data: true, error: null });
        if (fn === "business_role") return Promise.resolve({ data: "owner", error: null });
        return Promise.resolve({ data: null, error: null });
      },
      from() {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          maybeSingle() {
            return Promise.resolve({
              data: { extra: { payroll_engine_mode: "SHADOW" } },
              error: null,
            });
          },
        };
      },
    };
    const shadowRes = await computePayrollBatchCore({
      supabase: shadowSupabase,
      businessId: BIZ_A,
      items: [
        {
          employeeId: "emp-1",
          periodStart: "2026-06-01",
          periodEnd: "2026-06-15",
          periodGrossPay: 20000,
          periodFactor: 0.5,
          config: { mode: "auto" },
          legalEntityId: ENT_A1,
          legalEntityCountryCode: "PH",
          legalEntityCurrencyCode: "PHP",
        },
      ],
      rulesetRepository: emptyRulesetRepo,
      shadowAdminClient: hangingAdmin,
      shadowWriteTimeoutMs: 25,
      maxModeReader: () => null,
    });
    expect(shadowRes.results["emp-1"].servedBy).toBe("LEGACY");
    expect(shadowRes.results["emp-1"].statutory).toEqual(legacyRes.results["emp-1"].statutory);
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { afterEach, describe, expect, it, vi } from "vitest";

import { computePayrollBatchCore } from "../payroll-orchestrator.server";
import { readServerMaxPayrollEngineMode } from "./engine-flag";
import { createDefaultPackRegistry } from "./index";
import {
  buildShadowMismatchReport,
  computeEmployeePayrollStatutory,
  type ShadowEvaluationEvent,
} from "./orchestrator";
import { GENERIC_RULESET_CODE, type GenericRulesetV1 } from "./packs/generic-pack";
import { resolvePackWithGenericFallback } from "./registry";
import { InMemoryStatutoryRulesetRepository } from "./ruleset-repository";
import type { StatutoryRulesetRecord } from "./types";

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

const SAMPLE_GENERIC_RULESET: GenericRulesetV1 = {
  schemaVersion: 1,
  currencyCode: "EUR",
  components: [
    {
      code: "TEST_TAX",
      label: "Test Tax",
      side: "tax",
      basis: "gross",
      method: "percent",
      rate: "0.10",
    },
  ],
};

function makeGenericRecord(
  overrides: Partial<StatutoryRulesetRecord> = {},
): StatutoryRulesetRecord {
  return {
    id: "generic-1",
    businessId: "biz-1",
    legalEntityId: "ent-de",
    countryCode: "DE",
    code: GENERIC_RULESET_CODE,
    version: "2025.1",
    effectiveFrom: "2025-01-01",
    effectiveTo: null,
    status: "active",
    data: SAMPLE_GENERIC_RULESET,
    ...overrides,
  };
}

async function createBasePGliteSchema(): Promise<PGlite> {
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
    RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
      SELECT EXISTS (
        SELECT 1 FROM public.business_members m
        WHERE m.business_id = _business_id AND m.user_id = auth.uid()
      );
    $$;

    CREATE OR REPLACE FUNCTION public.business_role(_business_id uuid)
    RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
      SELECT m.role FROM public.business_members m
      WHERE m.business_id = _business_id AND m.user_id = auth.uid()
      LIMIT 1;
    $$;

    CREATE OR REPLACE FUNCTION public.can_manage_sensitive(_business_id uuid)
    RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
      SELECT COALESCE(public.business_role(_business_id) IN ('owner', 'admin'), false);
    $$;
  `);
  return db;
}

describe("Phase 5 acceptance verification: precedence, LEGACY isolation, kill switch & migration chain", () => {
  const prevMaxMode = process.env.PAYROLL_ENGINE_MAX_MODE;

  afterEach(() => {
    if (prevMaxMode === undefined) {
      delete process.env.PAYROLL_ENGINE_MAX_MODE;
    } else {
      process.env.PAYROLL_ENGINE_MAX_MODE = prevMaxMode;
    }
  });

  it("3(a): never selects GenericPack for PH even when PH has NO active PH_STATUTORY ruleset", async () => {
    const registry = createDefaultPackRegistry();
    // Only an active GENERIC row for PH exists; zero PH_STATUTORY rows.
    const repo = new InMemoryStatutoryRulesetRepository([
      makeGenericRecord({
        id: "generic-ph-only",
        legalEntityId: "ent-ph",
        countryCode: "PH",
        data: { ...SAMPLE_GENERIC_RULESET, currencyCode: "PHP" },
      }),
    ]);
    const resolveSpy = vi.spyOn(repo, "resolveRuleset");

    // 1. Registry fallback helper returns PHPack and does NOT query GENERIC.
    const resolved = await resolvePackWithGenericFallback({
      registry,
      rulesetRepository: repo,
      context: { workCountry: "PH", legalEntityCountryCode: "PH" },
      periodEnd: "2026-06-15",
      businessId: "biz-1",
      legalEntityId: "ent-ph",
    });
    expect(resolved.pack?.rulesetCode).toBe("PH_STATUTORY");
    expect(resolved.genericRuleset).toBeUndefined();
    expect(resolveSpy).not.toHaveBeenCalled();

    // 2. Orchestrator blocks with MISSING_RULESET rather than falling back to GenericPack.
    const result = await computeEmployeePayrollStatutory({
      registry,
      rulesetRepository: repo,
      request: {
        businessId: "biz-1",
        employeeId: "emp-ph",
        legalEntityId: "ent-ph",
        workCountry: "PH",
        legalEntityCountryCode: "PH",
        legalEntityCurrencyCode: "PHP",
        periodEnd: "2026-06-15",
        periodGrossPay: 20000,
        periodFactor: 1,
        config: { mode: "auto" },
        tenantEngineMode: "PACK",
      },
    });
    expect(result.blocked).toBe(true);
    expect(result.blockedReason).toBe("MISSING_RULESET");
    expect(result.rulesetCode).toBeNull();
    expect(result.packResult).toBeNull();
    expect(result.warnings.some((w) => w.code === "GENERIC_RULES_UNVERIFIED")).toBe(false);
    expect(resolveSpy).toHaveBeenCalledTimes(1);
    expect(resolveSpy).toHaveBeenCalledWith(
      expect.objectContaining({ countryCode: "PH", code: "PH_STATUTORY" }),
    );
  });

  it("3(b): in LEGACY mode Generic cannot affect any result or even be queried", async () => {
    const registry = createDefaultPackRegistry();
    const repo = new InMemoryStatutoryRulesetRepository([makeGenericRecord()]);
    const resolveSpy = vi.spyOn(repo, "resolveRuleset");

    const result = await computeEmployeePayrollStatutory({
      registry,
      rulesetRepository: repo,
      request: {
        businessId: "biz-1",
        employeeId: "emp-de",
        legalEntityId: "ent-de",
        legalEntityCountryCode: "DE",
        legalEntityCurrencyCode: "EUR",
        periodEnd: "2026-06-15",
        periodGrossPay: 2000,
        periodFactor: 1,
        config: { mode: "auto" },
        tenantEngineMode: "LEGACY",
      },
    });

    expect(result.effectiveMode).toBe("LEGACY");
    expect(result.servedBy).toBe("LEGACY");
    expect(result.blocked).toBe(false);
    expect(result.rulesetId).toBeNull();
    expect(result.rulesetCode).toBeNull();
    expect(result.rulesetVersion).toBeNull();
    expect(result.packResult).toBeNull();
    expect(result.warnings).toEqual([]);
    expect(resolveSpy).not.toHaveBeenCalled();
  });

  it("3(c): PAYROLL_ENGINE_MAX_MODE kill switch disables Generic", async () => {
    const registry = createDefaultPackRegistry();
    const repo = new InMemoryStatutoryRulesetRepository([makeGenericRecord()]);
    const resolveSpy = vi.spyOn(repo, "resolveRuleset");

    process.env.PAYROLL_ENGINE_MAX_MODE = "LEGACY";
    const killedRes = await computeEmployeePayrollStatutory({
      registry,
      rulesetRepository: repo,
      request: {
        businessId: "biz-1",
        employeeId: "emp-de",
        legalEntityId: "ent-de",
        legalEntityCountryCode: "DE",
        legalEntityCurrencyCode: "EUR",
        periodEnd: "2026-06-15",
        periodGrossPay: 2000,
        periodFactor: 1,
        config: { mode: "auto" },
        tenantEngineMode: "PACK",
        globalMaxEngineMode: readServerMaxPayrollEngineMode(),
      },
    });

    expect(killedRes.requestedMode).toBe("PACK");
    expect(killedRes.effectiveMode).toBe("LEGACY");
    expect(killedRes.servedBy).toBe("LEGACY");
    expect(killedRes.rulesetCode).toBeNull();
    expect(killedRes.packResult).toBeNull();
    expect(killedRes.warnings).toEqual([]);
    expect(resolveSpy).not.toHaveBeenCalled();

    process.env.PAYROLL_ENGINE_MAX_MODE = "SHADOW";
    const shadowRes = await computeEmployeePayrollStatutory({
      registry,
      rulesetRepository: repo,
      request: {
        businessId: "biz-1",
        employeeId: "emp-de",
        legalEntityId: "ent-de",
        legalEntityCountryCode: "DE",
        legalEntityCurrencyCode: "EUR",
        periodEnd: "2026-06-15",
        periodGrossPay: 2000,
        periodFactor: 1,
        config: { mode: "auto" },
        tenantEngineMode: "PACK",
        globalMaxEngineMode: readServerMaxPayrollEngineMode(),
      },
      shadowLogger: { logMismatch: () => {} },
    });

    expect(shadowRes.requestedMode).toBe("PACK");
    expect(shadowRes.effectiveMode).toBe("SHADOW");
    expect(shadowRes.servedBy).toBe("LEGACY");
    expect(shadowRes.shadowOutcome).toBe("no_legacy_baseline");
    expect(shadowRes.shadowMismatches).toEqual([]);
    expect(shadowRes.rulesetCode).toBe("GENERIC");
    expect(shadowRes.statutory).toEqual(killedRes.statutory);
    expect(shadowRes.totalEmployeeStatutoryMinor).toBe(killedRes.totalEmployeeStatutoryMinor);
  });

  it("1(a): attendance client route delegates exclusively to computePayrollBatchFn (no browser pack/Generic path)", () => {
    const attendanceSrc = readFileSync(
      path.join(ROOT, "src/routes/_authenticated/_shell/attendance.tsx"),
      "utf8",
    );
    expect(attendanceSrc).toContain("computePayrollBatchFn");
    expect(attendanceSrc).not.toContain("computeEmployeePayrollStatutory");
    expect(attendanceSrc).not.toContain("createDefaultPackRegistry");
    expect(attendanceSrc).not.toContain("SupabaseStatutoryRulesetRepository");
  });

  it("1(b): server computePayrollBatchCore enforces membership, tenant scope, payroll role, and PAYROLL_ENGINE_MAX_MODE=LEGACY", async () => {
    const registry = createDefaultPackRegistry();
    const repo = new InMemoryStatutoryRulesetRepository([makeGenericRecord()]);
    const resolveSpy = vi.spyOn(repo, "resolveRuleset");

    const makeMockSupabase = (
      memberships: Record<string, string>,
      tenantModeByBiz: Record<string, string>,
    ) => ({
      rpc: vi.fn(async (fn: string, args: { _business_id: string }) => {
        const role = memberships[args._business_id] ?? null;
        if (fn === "is_business_member") return { data: role !== null, error: null };
        if (fn === "business_role") return { data: role, error: null };
        return { data: null, error: { message: `Unexpected RPC ${fn}` } };
      }),
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn((_col: string, bizId: string) => ({
            maybeSingle: vi.fn(async () => ({
              data: { extra: { payroll_engine_mode: tenantModeByBiz[bizId] ?? "LEGACY" } },
              error: null,
            })),
          })),
        })),
      })),
    });

    const sampleItems = [
      {
        employeeId: "emp-de",
        periodEnd: "2026-06-15",
        periodGrossPay: 2000,
        periodFactor: 1,
        config: { mode: "auto" as const },
        legalEntityId: "ent-de",
        legalEntityCountryCode: "DE",
        legalEntityCurrencyCode: "EUR",
      },
    ];

    // 1. Non-member rejected before reading settings or rulesets
    const nonMemberDb = makeMockSupabase({}, { "biz-1": "PACK" });
    await expect(
      computePayrollBatchCore({
        supabase: nonMemberDb,
        businessId: "biz-1",
        items: sampleItems,
        registry,
        rulesetRepository: repo,
      }),
    ).rejects.toThrow(/access/i);
    expect(nonMemberDb.rpc).toHaveBeenCalledWith("is_business_member", { _business_id: "biz-1" });
    expect(nonMemberDb.from).not.toHaveBeenCalled();

    // 2. Member (owner) of tenant A rejected when requesting tenant B
    const crossTenantDb = makeMockSupabase({ "biz-a": "owner" }, { "biz-b": "PACK" });
    await expect(
      computePayrollBatchCore({
        supabase: crossTenantDb,
        businessId: "biz-b",
        items: sampleItems,
        registry,
        rulesetRepository: repo,
      }),
    ).rejects.toThrow(/access/i);
    expect(crossTenantDb.rpc).toHaveBeenCalledWith("is_business_member", { _business_id: "biz-b" });
    expect(crossTenantDb.from).not.toHaveBeenCalled();

    // 3. Roles without payroll access rejected even when they are members of businessId
    for (const disallowedRole of [
      "cashier",
      "employee",
      "auditor",
      "inventory_staff",
      "warehouse_staff",
    ]) {
      const deniedRoleDb = makeMockSupabase({ "biz-1": disallowedRole }, { "biz-1": "PACK" });
      await expect(
        computePayrollBatchCore({
          supabase: deniedRoleDb,
          businessId: "biz-1",
          items: sampleItems,
          registry,
          rulesetRepository: repo,
        }),
      ).rejects.toThrow(/permission/i);
      expect(deniedRoleDb.from).not.toHaveBeenCalled();
    }

    // 4. Authorized role (accountant) with tenant PACK mode still forced to LEGACY when PAYROLL_ENGINE_MAX_MODE=LEGACY
    process.env.PAYROLL_ENGINE_MAX_MODE = "LEGACY";
    const batchRes = await computePayrollBatchCore({
      supabase: makeMockSupabase({ "biz-1": "accountant" }, { "biz-1": "PACK" }),
      businessId: "biz-1",
      items: sampleItems,
      registry,
      rulesetRepository: repo,
    });

    expect(batchRes.tenantEngineMode).toBe("PACK");
    expect(batchRes.globalMaxEngineMode).toBe("LEGACY");
    expect(batchRes.results["emp-de"]?.effectiveMode).toBe("LEGACY");
    expect(batchRes.results["emp-de"]?.servedBy).toBe("LEGACY");
    expect(batchRes.results["emp-de"]?.rulesetCode).toBeNull();
    expect(batchRes.results["emp-de"]?.packResult).toBeNull();
    expect(resolveSpy).not.toHaveBeenCalled();
  });

  it("SHADOW on a non-PH tenant flags no_legacy_baseline instead of emitting false mismatches", async () => {
    const registry = createDefaultPackRegistry();
    const repo = new InMemoryStatutoryRulesetRepository([
      makeGenericRecord({ businessId: "biz-de" }),
    ]);
    const mismatches: unknown[] = [];
    const evaluations: ShadowEvaluationEvent[] = [];

    const res = await computeEmployeePayrollStatutory({
      registry,
      rulesetRepository: repo,
      request: {
        businessId: "biz-de",
        employeeId: "emp-de",
        legalEntityId: "ent-de",
        legalEntityCountryCode: "DE",
        legalEntityCurrencyCode: "EUR",
        periodEnd: "2026-06-15",
        periodGrossPay: 2000,
        periodFactor: 1,
        config: { mode: "auto" },
        tenantEngineMode: "SHADOW",
      },
      shadowLogger: {
        logMismatch: (entry) => mismatches.push(entry),
        logEvaluation: (ev) => evaluations.push(ev),
      },
    });

    expect(res.effectiveMode).toBe("SHADOW");
    expect(res.servedBy).toBe("LEGACY");
    expect(res.shadowOutcome).toBe("no_legacy_baseline");
    expect(res.shadowMismatches).toEqual([]);
    expect(mismatches).toEqual([]);
    expect(evaluations).toHaveLength(1);
    expect(evaluations[0]).toMatchObject({
      businessId: "biz-de",
      countryCode: "DE",
      outcome: "no_legacy_baseline",
      mismatchCount: 0,
    });

    const report = buildShadowMismatchReport([], { evaluations });
    expect(report).toHaveLength(1);
    expect(report[0]).toMatchObject({
      businessId: "biz-de",
      totalMismatches: 0,
      comparedCount: 0,
      noLegacyBaselineCount: 1,
      totalEvaluations: 1,
      comparedCoveragePct: 0,
      minEvaluations: 20,
      minComparedCoveragePct: 95,
      headcountKnown: false,
      meetsExitCriteria: false,
      exitBlockers: [
        "HEADCOUNT_UNKNOWN",
        "INSUFFICIENT_PAY_CYCLES",
        "INSUFFICIENT_EVALUATIONS",
        "NO_LEGACY_BASELINE",
      ],
    });
  });

  it("5(a): applies migrations 100, 200, 300, 400 in order on a clean PGlite DB", async () => {
    const db = await createBasePGliteSchema();
    try {
      await db.exec(MIGRATION_0100);
      await db.exec(MIGRATION_0200);
      await db.exec(MIGRATION_0300);
      await db.exec(MIGRATION_0400);

      // Global PH_STATUTORY row is active with generated is_active = true
      const rows = await db.query<{ code: string; status: string; is_active: boolean }>(
        `SELECT code, status, is_active FROM public.statutory_rulesets ORDER BY code`,
      );
      expect(rows.rows).toEqual([{ code: "PH_STATUTORY", status: "active", is_active: true }]);

      // Generated column rejects direct writes
      await expect(
        db.exec(
          `UPDATE public.statutory_rulesets SET is_active = false WHERE code = 'PH_STATUTORY'`,
        ),
      ).rejects.toThrow();

      // Migration 200 backfill RPC exists, executes dry run, and is revoked from anon/authenticated
      const dryRun = await db.query<{
        res: { dry_run: boolean; counts: { businesses_total: number } };
      }>(`SELECT public.payroll_backfill_run(true) AS res`);
      expect(dryRun.rows[0]?.res.dry_run).toBe(true);
      expect(dryRun.rows[0]?.res.counts.businesses_total).toBe(0);

      await db.exec(`GRANT USAGE ON SCHEMA public TO anon, authenticated;`);
      const privs = await db.query<{ anon_exec: boolean; auth_exec: boolean; svc_exec: boolean }>(
        `SELECT
           has_function_privilege('anon', 'public.payroll_backfill_run(boolean)', 'EXECUTE') AS anon_exec,
           has_function_privilege('authenticated', 'public.payroll_backfill_run(boolean)', 'EXECUTE') AS auth_exec,
           has_function_privilege('service_role', 'public.payroll_backfill_run(boolean)', 'EXECUTE') AS svc_exec`,
      );
      expect(privs.rows[0]).toEqual({ anon_exec: false, auth_exec: false, svc_exec: true });
    } finally {
      await db.close();
    }
  }, 30_000);

  it("5(b): applies migration 400 cleanly onto a DB that already had 100-300 applied with existing rows", async () => {
    const db = await createBasePGliteSchema();
    try {
      await db.exec(MIGRATION_0100);
      await db.exec(MIGRATION_0200);
      await db.exec(MIGRATION_0300);

      const bizId = "11111111-0000-4000-8000-000000000010";
      const entId = "22222222-0000-4000-8000-000000000010";
      const empId = "33333333-0000-4000-8000-000000000010";
      const payload = JSON.stringify(SAMPLE_GENERIC_RULESET);

      await db.exec(`
        INSERT INTO public.businesses (id, name, country, currency)
          VALUES ('${bizId}', 'DE Test Biz', 'DE', 'EUR');
        INSERT INTO public.employees (id, business_id, hire_date)
          VALUES ('${empId}', '${bizId}', DATE '2025-01-15');
        INSERT INTO public.legal_entities (id, business_id, code, legal_name, country_code, currency_code)
          VALUES ('${entId}', '${bizId}', 'DE1', 'DE Entity', 'DE', 'EUR');
        INSERT INTO public.statutory_rulesets (
          business_id, legal_entity_id, country_code, code, version, effective_from, effective_to, data_json, is_active
        ) VALUES
          ('${bizId}', '${entId}', 'DE', 'GENERIC', '2024.0', DATE '2024-01-01', DATE '2024-12-31', '${payload}'::jsonb, false),
          ('${bizId}', '${entId}', 'DE', 'GENERIC', '2025.0', DATE '2025-01-01', NULL, '${payload}'::jsonb, true);
      `);

      // Now apply migration 400 over the already-populated 100-300 DB
      await db.exec(MIGRATION_0400);

      const rows = await db.query<{
        code: string;
        version: string;
        status: string;
        is_active: boolean;
      }>(
        `SELECT code, version, status, is_active FROM public.statutory_rulesets ORDER BY code, version`,
      );
      expect(rows.rows).toEqual([
        { code: "GENERIC", version: "2024.0", status: "retired", is_active: false },
        { code: "GENERIC", version: "2025.0", status: "active", is_active: true },
        { code: "PH_STATUTORY", version: "2025.1", status: "active", is_active: true },
      ]);

      // Migration 200 dry-run still works after migration 400
      const dryRun = await db.query<{
        res: { dry_run: boolean; counts: { businesses_total: number; employees_total: number } };
      }>(`SELECT public.payroll_backfill_run(true) AS res`);
      expect(dryRun.rows[0]?.res.dry_run).toBe(true);
      expect(dryRun.rows[0]?.res.counts.businesses_total).toBe(1);
      expect(dryRun.rows[0]?.res.counts.employees_total).toBe(1);
    } finally {
      await db.close();
    }
  }, 30_000);
});

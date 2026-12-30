import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SCHEMA_SQL = readFileSync(
  path.join(ROOT, "supabase/migrations/20261220000100_multi_country_payroll_schema.sql"),
  "utf8",
);
const BACKFILL_SQL = readFileSync(
  path.join(ROOT, "supabase/migrations/20261220000200_multi_country_payroll_backfill.sql"),
  "utf8",
);
const BACKFILL_DOWN_SQL = readFileSync(
  path.join(
    ROOT,
    "supabase/migrations/rollbacks/20261220000200_multi_country_payroll_backfill.down.sql",
  ),
  "utf8",
);
const SCHEMA_DOWN_SQL = readFileSync(
  path.join(
    ROOT,
    "supabase/migrations/rollbacks/20261220000100_multi_country_payroll_schema.down.sql",
  ),
  "utf8",
);

const BIZ_PH = "10000000-0000-4000-8000-000000000001";
const BIZ_SG = "10000000-0000-4000-8000-000000000002";
const BIZ_US = "10000000-0000-4000-8000-000000000003";
const BIZ_MISSING_HIGH = "10000000-0000-4000-8000-000000000004"; // missing country + AUTO config + PHP/TIN
const BIZ_MISSING_LOW = "10000000-0000-4000-8000-000000000005"; // missing country + no AUTO

const EMP_PH_AUTO = "20000000-0000-4000-8000-000000000001";
const EMP_PH_MANUAL = "20000000-0000-4000-8000-000000000002";
const EMP_PH_NONE = "20000000-0000-4000-8000-000000000003"; // no entry => defaults OFF
const EMP_SG_OFF = "20000000-0000-4000-8000-000000000004";
const EMP_US_NONE = "20000000-0000-4000-8000-000000000005";
const EMP_MISS_AUTO = "20000000-0000-4000-8000-000000000006";
const EMP_MISS_NONE = "20000000-0000-4000-8000-000000000007";

const LEGACY_PAYROLL_ID = "30000000-0000-4000-8000-000000000001";
const USER_OWNER = "40000000-0000-4000-8000-000000000001"; // owner of BIZ_PH (Tenant A)
const USER_TENANT_B_OWNER = "40000000-0000-4000-8000-000000000002"; // owner of BIZ_SG (Tenant B)
const USER_CASHIER = "40000000-0000-4000-8000-000000000003"; // non-payroll role in BIZ_PH
const USER_OUTSIDER = "40000000-0000-4000-8000-000000000004"; // member of neither tenant
const SG_PAYROLL_ID = "30000000-0000-4000-8000-000000000002";

/**
 * NOTE — What is STILL stubbed in PGlite (must be re-verified on staging Postgres):
 * - Roles: anon, authenticated, service_role (no Supabase role inheritance/authenticator)
 * - Auth: auth.users table and auth.uid() reading request.jwt.claim.sub
 * - Membership table: public.business_members (stands in for production membership table)
 * - Helpers: is_business_member, business_role, can_manage_sensitive (returns text, not prod enum)
 * - Minimal host tables: businesses, business_compliance, business_settings, employees, payroll, audit_logs
 * - Table GRANTs standing in for Supabase default privileges on public schema
 */
async function bootstrapHostSchema(db: PGlite) {
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;

    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
    INSERT INTO auth.users (id, email) VALUES
      ('${USER_OWNER}', 'owner-a@example.com'),
      ('${USER_TENANT_B_OWNER}', 'owner-b@example.com'),
      ('${USER_CASHIER}', 'cashier-a@example.com'),
      ('${USER_OUTSIDER}', 'outsider@example.com');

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
      extra jsonb NOT NULL DEFAULT '{}'::jsonb
    );
    CREATE TABLE public.employees (
      id uuid PRIMARY KEY,
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      user_id uuid,
      full_name text NOT NULL,
      hire_date date
    );
    CREATE TABLE public.payroll (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      employee_id uuid NOT NULL REFERENCES public.employees(id),
      period_start date NOT NULL,
      period_end date NOT NULL,
      net_pay numeric(12,2) NOT NULL DEFAULT 0,
      status text NOT NULL DEFAULT 'paid'
    );
    CREATE TABLE public.audit_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid,
      user_id uuid,
      action text NOT NULL,
      module text,
      record_id text,
      old_value jsonb,
      new_value jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE public.business_members (
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      user_id uuid NOT NULL REFERENCES auth.users(id),
      role text NOT NULL,
      can_manage_sensitive boolean NOT NULL DEFAULT false,
      PRIMARY KEY (business_id, user_id)
    );

    CREATE OR REPLACE FUNCTION public.is_business_member(_business_id uuid)
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT EXISTS (
          SELECT 1 FROM public.business_members bm
          WHERE bm.business_id = _business_id
            AND bm.user_id = auth.uid()
        );
      $$;
    CREATE OR REPLACE FUNCTION public.business_role(_business_id uuid)
      RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT bm.role FROM public.business_members bm
        WHERE bm.business_id = _business_id
          AND bm.user_id = auth.uid()
        LIMIT 1;
      $$;
    CREATE OR REPLACE FUNCTION public.can_manage_sensitive(_business_id uuid)
      RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT COALESCE(
          (SELECT bm.can_manage_sensitive FROM public.business_members bm
           WHERE bm.business_id = _business_id
             AND bm.user_id = auth.uid()
           LIMIT 1),
          false
        );
      $$;

    -- Seed production-like fixtures
    INSERT INTO public.businesses (id, name, country, currency) VALUES
      ('${BIZ_PH}', 'Kape Manila', 'PH', 'PHP'),
      ('${BIZ_SG}', 'Kopitiam SG', 'SG', 'SGD'),
      ('${BIZ_US}', 'Seattle Roasters', 'US', 'USD'),
      ('${BIZ_MISSING_HIGH}', 'Unconfigured Cafe', NULL, 'PHP'),
      ('${BIZ_MISSING_LOW}', 'Fresh Shop', '', NULL);

    INSERT INTO public.business_compliance (business_id, jurisdiction, base_currency, legal_name, tin) VALUES
      ('${BIZ_PH}', 'PH', 'PHP', 'Kape Manila Corp.', '123-456-789-000'),
      ('${BIZ_MISSING_HIGH}', '', 'PHP', 'Unconfigured Cafe Inc.', '987-654-321-000');

    INSERT INTO public.business_settings (business_id, extra) VALUES
      ('${BIZ_PH}', jsonb_build_object('staff_statutory_configs', jsonb_build_object(
        '${EMP_PH_AUTO}', jsonb_build_object('mode','auto','taxStatus','Regular','includeSss',true,'includePhilHealth',true,'includePagIbig',true,'includeWithholdingTax',true,'allowanceLabel','Rice'),
        '${EMP_PH_MANUAL}', jsonb_build_object('mode','manual','taxStatus','MWE','manualSss',400,'manualPhilHealth',250,'manualPagIbig',100,'manualWithholdingTax',0)
      ))),
      ('${BIZ_SG}', jsonb_build_object('staff_statutory_configs', jsonb_build_object(
        '${EMP_SG_OFF}', jsonb_build_object('mode','off')
      ))),
      ('${BIZ_MISSING_HIGH}', jsonb_build_object('staff_statutory_configs', jsonb_build_object(
        '${EMP_MISS_AUTO}', jsonb_build_object('mode','auto','taxStatus','Regular')
      )));

    INSERT INTO public.employees (id, business_id, user_id, full_name, hire_date) VALUES
      ('${EMP_PH_AUTO}', '${BIZ_PH}', '${USER_OWNER}', 'Ana Reyes', '2024-01-15'),
      ('${EMP_PH_MANUAL}', '${BIZ_PH}', NULL, 'Ben Cruz', '2024-03-01'),
      ('${EMP_PH_NONE}', '${BIZ_PH}', NULL, 'Cara Lim', '2025-01-10'),
      ('${EMP_SG_OFF}', '${BIZ_SG}', NULL, 'Wei Tan', '2024-06-01'),
      ('${EMP_US_NONE}', '${BIZ_US}', NULL, 'Sam Lee', '2024-08-20'),
      ('${EMP_MISS_AUTO}', '${BIZ_MISSING_HIGH}', NULL, 'Dana Ong', '2024-05-05'),
      ('${EMP_MISS_NONE}', '${BIZ_MISSING_LOW}', NULL, 'Eli Yap', '2025-02-01');

    -- Pre-existing flat-total payroll rows (must be marked is_legacy = true automatically)
    INSERT INTO public.payroll (id, business_id, employee_id, period_start, period_end, net_pay, status) VALUES
      ('${LEGACY_PAYROLL_ID}', '${BIZ_PH}', '${EMP_PH_AUTO}', '2026-05-01', '2026-05-15', 12000.00, 'paid'),
      ('${SG_PAYROLL_ID}', '${BIZ_SG}', '${EMP_SG_OFF}', '2026-05-01', '2026-05-15', 3000.00, 'paid');

    -- Membership rows driving RLS helper stubs
    INSERT INTO public.business_members (business_id, user_id, role, can_manage_sensitive) VALUES
      ('${BIZ_PH}', '${USER_OWNER}', 'owner', true),
      ('${BIZ_PH}', '${USER_CASHIER}', 'cashier', false),
      ('${BIZ_SG}', '${USER_TENANT_B_OWNER}', 'owner', true);
  `);
}

async function withAuthenticatedUser<T>(
  db: PGlite,
  userId: string,
  fn: () => Promise<T>,
): Promise<T> {
  await db.query(`SELECT set_config('request.jwt.claim.sub', $1, false)`, [userId]);
  await db.exec(`SET ROLE authenticated;`);
  try {
    return await fn();
  } finally {
    await db.exec(`RESET ROLE;`);
    await db.query(`SELECT set_config('request.jwt.claim.sub', '', false)`);
  }
}

describe("Phase 1 real Postgres migration, backfill, constraints, immutability, RLS, and audit tests", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite({ extensions: { btree_gist } });
    await bootstrapHostSchema(db);
    await db.exec(SCHEMA_SQL);
    await db.exec(BACKFILL_SQL);
    // Stand in for Supabase default table grants so authenticated role hits RLS evaluation.
    await db.exec(`
      GRANT USAGE ON SCHEMA public TO authenticated;
      GRANT SELECT, INSERT, UPDATE, DELETE ON
        public.legal_entities,
        public.employments,
        public.payroll_profiles,
        public.employee_government_ids,
        public.statutory_rulesets,
        public.payslip_lines
      TO authenticated;
      GRANT SELECT ON public.employees, public.payroll TO authenticated;
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  it("marks pre-existing payroll rows is_legacy=true and sets default false for new rows", async () => {
    const legacy = await db.query<{ is_legacy: boolean }>(
      `SELECT is_legacy FROM public.payroll WHERE id = '${LEGACY_PAYROLL_ID}'`,
    );
    expect(legacy.rows[0]?.is_legacy).toBe(true);

    const inserted = await db.query<{ id: string; is_legacy: boolean }>(
      `INSERT INTO public.payroll (business_id, employee_id, period_start, period_end, net_pay, status)
       VALUES ('${BIZ_PH}', '${EMP_PH_AUTO}', '2026-06-01', '2026-06-15', 13000.00, 'draft')
       RETURNING id, is_legacy`,
    );
    expect(inserted.rows[0]?.is_legacy).toBe(false);
  });

  it("does NOT execute backfill at migration time", async () => {
    const le = await db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.legal_entities`,
    );
    const em = await db.query<{ c: string }>(`SELECT count(*)::text AS c FROM public.employments`);
    const pp = await db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.payroll_profiles`,
    );
    expect(Number(le.rows[0]?.c)).toBe(0);
    expect(Number(em.rows[0]?.c)).toBe(0);
    expect(Number(pp.rows[0]?.c)).toBe(0);
  });

  it("revokes payroll_backfill_run from public, anon, and authenticated roles", async () => {
    const grants = await db.query<{ grantee: string }>(
      `SELECT grantee FROM information_schema.routine_privileges
       WHERE routine_schema = 'public' AND routine_name = 'payroll_backfill_run'`,
    );
    const grantees = grants.rows.map((r) => r.grantee);
    expect(grantees).toContain("service_role");
    expect(grantees).not.toContain("authenticated");
    expect(grantees).not.toContain("anon");
    expect(grantees).not.toContain("PUBLIC");

    await expect(
      db.exec(`SET ROLE authenticated; SELECT public.payroll_backfill_run(true);`),
    ).rejects.toThrow();
    await db.exec(`RESET ROLE;`);
  });

  it("enforces statutory_rulesets global uniqueness and btree_gist non-overlapping effective ranges", async () => {
    const seed = await db.query<{
      country_code: string;
      code: string;
      version: string;
      effective_from: string;
      effective_to: string | null;
    }>(
      `SELECT country_code, code, version, effective_from::text, effective_to::text
       FROM public.statutory_rulesets WHERE business_id IS NULL`,
    );
    expect(seed.rows).toEqual([
      {
        country_code: "PH",
        code: "PH_STATUTORY",
        version: "2025.1",
        effective_from: "2025-01-01",
        effective_to: null,
      },
    ]);

    // Overlapping active PH_STATUTORY range must be rejected by btree_gist EXCLUDE constraint
    await expect(
      db.exec(`
        INSERT INTO public.statutory_rulesets (business_id, country_code, code, version, effective_from, effective_to, data_json, is_active)
        VALUES (NULL, 'PH', 'PH_STATUTORY', '2026.1', '2026-01-01', NULL, '{}'::jsonb, true);
      `),
    ).rejects.toThrow();
  });

  it("runs payroll_backfill_run(true) dry-run without writing and flags missing-country HIGH_PRIORITY", async () => {
    type BackfillManualReviewFlag = {
      business_id: string;
      priority: "HIGH_PRIORITY" | "REVIEW";
      reason: string;
      existing_auto_count: number;
      currency_code: string | null;
      suggested_country: string | null;
      applied_country: string | null;
    };
    type BackfillReport = {
      dry_run: boolean;
      backfill_batch_id: string | null;
      counts: Record<string, number>;
      manual_review_flags: BackfillManualReviewFlag[];
    };
    const res = await db.query<{ report: BackfillReport }>(
      `SELECT public.payroll_backfill_run(true) AS report`,
    );
    const report = res.rows[0]!.report;

    expect(report.dry_run).toBe(true);
    expect(report.backfill_batch_id).toBeNull();
    expect(report.counts).toEqual({
      businesses_total: 5,
      legal_entities_to_create: 5,
      employees_total: 7,
      employments_to_create: 7,
      payroll_profiles_to_create: 7,
      profiles_auto: 2,
      profiles_manual: 1,
      profiles_off: 4, // SG off + PH none + US none + missing-low none
      legacy_payroll_rows_marked: 2,
      missing_country_businesses: 2,
      high_priority_manual_review: 1,
    });

    const highFlag = report.manual_review_flags.find((f) => f.business_id === BIZ_MISSING_HIGH);
    expect(highFlag).toEqual({
      business_id: BIZ_MISSING_HIGH,
      priority: "HIGH_PRIORITY",
      reason: "Missing country with existing AUTO statutory configs",
      existing_auto_count: 1,
      currency_code: "PHP",
      suggested_country: "PH",
      applied_country: null,
    });

    const lowFlag = report.manual_review_flags.find((f) => f.business_id === BIZ_MISSING_LOW);
    expect(lowFlag?.priority).toBe("REVIEW");
    expect(lowFlag?.suggested_country).toBeNull();
    expect(lowFlag?.applied_country).toBeNull();

    // Still zero rows written during dry run
    const afterDry = await db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.legal_entities`,
    );
    expect(Number(afterDry.rows[0]?.c)).toBe(0);
  });

  it("executes real backfill idempotently, preserves missing countries as NULL, and defaults missing configs to OFF", async () => {
    type BackfillRunReport = {
      dry_run: boolean;
      counts: Record<string, number>;
    };
    const run1 = await db.query<{ report: BackfillRunReport }>(
      `SELECT public.payroll_backfill_run(false) AS report`,
    );
    expect(run1.rows[0]!.report.dry_run).toBe(false);
    expect(run1.rows[0]!.report.counts.legal_entities_to_create).toBe(5);
    expect(run1.rows[0]!.report.counts.employments_to_create).toBe(7);
    expect(run1.rows[0]!.report.counts.payroll_profiles_to_create).toBe(7);

    // Check PH, SG, US, and missing-country entities (NEVER defaulted to PH)
    const entities = await db.query<{
      business_id: string;
      country_code: string | null;
      currency_code: string | null;
      created_by_backfill: boolean;
    }>(
      `SELECT business_id, country_code, currency_code, created_by_backfill
       FROM public.legal_entities ORDER BY business_id`,
    );
    const byBiz = new Map(entities.rows.map((r) => [r.business_id, r]));
    expect(byBiz.get(BIZ_PH)?.country_code).toBe("PH");
    expect(byBiz.get(BIZ_SG)?.country_code).toBe("SG");
    expect(byBiz.get(BIZ_US)?.country_code).toBe("US");
    expect(byBiz.get(BIZ_MISSING_HIGH)?.country_code).toBeNull();
    expect(byBiz.get(BIZ_MISSING_LOW)?.country_code).toBeNull();
    expect(entities.rows.every((r) => r.created_by_backfill)).toBe(true);

    // Check modes mirrored exactly (no entry => OFF)
    const profiles = await db.query<{
      employee_id: string;
      statutory_mode: string;
      country_pack_version: string | null;
    }>(
      `SELECT e.employee_id, p.statutory_mode, p.country_pack_version
       FROM public.payroll_profiles p
       JOIN public.employments e ON e.id = p.employment_id`,
    );
    const modeByEmp = new Map(profiles.rows.map((r) => [r.employee_id, r]));
    expect(modeByEmp.get(EMP_PH_AUTO)?.statutory_mode).toBe("AUTO");
    expect(modeByEmp.get(EMP_PH_AUTO)?.country_pack_version).toBe("2025.1");
    expect(modeByEmp.get(EMP_PH_MANUAL)?.statutory_mode).toBe("MANUAL");
    expect(modeByEmp.get(EMP_PH_NONE)?.statutory_mode).toBe("OFF");
    expect(modeByEmp.get(EMP_SG_OFF)?.statutory_mode).toBe("OFF");
    expect(modeByEmp.get(EMP_US_NONE)?.statutory_mode).toBe("OFF");
    expect(modeByEmp.get(EMP_MISS_AUTO)?.statutory_mode).toBe("AUTO");
    expect(modeByEmp.get(EMP_MISS_AUTO)?.country_pack_version).toBeNull();
    expect(modeByEmp.get(EMP_MISS_NONE)?.statutory_mode).toBe("OFF");

    // Re-run must be a complete no-op (idempotent)
    const run2 = await db.query<{ report: BackfillRunReport }>(
      `SELECT public.payroll_backfill_run(false) AS report`,
    );
    expect(run2.rows[0]!.report.counts.legal_entities_to_create).toBe(0);
    expect(run2.rows[0]!.report.counts.employments_to_create).toBe(0);
    expect(run2.rows[0]!.report.counts.payroll_profiles_to_create).toBe(0);

    // Legacy JSON configs remain intact for dual-read transition
    const jsonCheck = await db.query<{ has_cfg: boolean }>(
      `SELECT (extra ? 'staff_statutory_configs') AS has_cfg
       FROM public.business_settings WHERE business_id = '${BIZ_PH}'`,
    );
    expect(jsonCheck.rows[0]?.has_cfg).toBe(true);
  });

  it("never writes ciphertext into audit_logs (explicit columns only)", async () => {
    await db.exec(`
      INSERT INTO public.employee_government_ids (business_id, employee_id, country_code, id_type, ciphertext, key_id, masked_last4)
      VALUES ('${BIZ_PH}', '${EMP_PH_AUTO}', 'PH', 'sss', 'TOP_SECRET_CIPHERTEXT_XYZ', 'v1', '••••5678');
    `);
    const logs = await db.query<{ new_value: Record<string, unknown> }>(
      `SELECT new_value FROM public.audit_logs WHERE action = 'employee_gov_id_insert'`,
    );
    expect(logs.rows.length).toBeGreaterThan(0);
    const serialized = JSON.stringify(logs.rows[0]!.new_value);
    expect(serialized).not.toContain("TOP_SECRET_CIPHERTEXT_XYZ");
    expect(serialized).not.toContain("ciphertext");
    expect(logs.rows[0]!.new_value.masked_last4).toBe("••••5678");
    expect(logs.rows[0]!.new_value.key_id).toBe("v1");
  });

  it("blocks UPDATE, DELETE, and is_finalized true->false on finalized payslip_lines", async () => {
    const lineRes = await db.query<{ id: string }>(
      `INSERT INTO public.payslip_lines (business_id, payroll_id, component_code, label, side, amount_minor, currency_code, currency_minor_unit, is_finalized)
       VALUES ('${BIZ_PH}', '${LEGACY_PAYROLL_ID}', 'SSS_EE', 'SSS Contribution', 'employee_deduction', 85000, 'PHP', 2, true)
       RETURNING id`,
    );
    const lineId = lineRes.rows[0]!.id;

    // Flipping is_finalized true -> false blocked
    await expect(
      db.exec(`UPDATE public.payslip_lines SET is_finalized = false WHERE id = '${lineId}'`),
    ).rejects.toThrow(/immutable/);

    // Modifying amount blocked
    await expect(
      db.exec(`UPDATE public.payslip_lines SET amount_minor = 0 WHERE id = '${lineId}'`),
    ).rejects.toThrow(/immutable/);

    // Direct delete blocked
    await expect(
      db.exec(`DELETE FROM public.payslip_lines WHERE id = '${lineId}'`),
    ).rejects.toThrow(/immutable/);

    // Parent payroll delete blocked (ON DELETE RESTRICT)
    await expect(
      db.exec(`DELETE FROM public.payroll WHERE id = '${LEGACY_PAYROLL_ID}'`),
    ).rejects.toThrow();

    // Clean up test row using explicit maintenance setting before rollback parity check
    await db.exec(`
      SET app.allow_finalized_payslip_maintenance = 'on';
      DELETE FROM public.payslip_lines WHERE id = '${lineId}';
      RESET app.allow_finalized_payslip_maintenance;
    `);
  });

  it("enforces cross-tenant RLS isolation on all six new tables", async () => {
    // Seed Tenant B (BIZ_SG) rows on tables not populated by backfill
    const sgEntity = await db.query<{ id: string }>(
      `SELECT id FROM public.legal_entities WHERE business_id = '${BIZ_SG}' LIMIT 1`,
    );
    const sgEntityId = sgEntity.rows[0]!.id;
    const sgEmp = await db.query<{ id: string }>(
      `SELECT id FROM public.employments WHERE business_id = '${BIZ_SG}' LIMIT 1`,
    );
    const sgEmploymentId = sgEmp.rows[0]!.id;
    const sgGov = await db.query<{ id: string }>(
      `INSERT INTO public.employee_government_ids (business_id, employee_id, country_code, id_type, ciphertext, key_id, masked_last4)
       VALUES ('${BIZ_SG}', '${EMP_SG_OFF}', 'SG', 'nric', 'TENANT_B_CIPHERTEXT', 'v1', '••••999Z')
       RETURNING id`,
    );
    const sgGovId = sgGov.rows[0]!.id;
    const sgRuleset = await db.query<{ id: string }>(
      `INSERT INTO public.statutory_rulesets (business_id, country_code, code, version, effective_from, data_json, is_active)
       VALUES ('${BIZ_SG}', 'SG', 'GENERIC_TEST', '1.0', '2026-01-01', '{}'::jsonb, true)
       RETURNING id`,
    );
    const sgRulesetId = sgRuleset.rows[0]!.id;
    const sgLine = await db.query<{ id: string }>(
      `INSERT INTO public.payslip_lines (business_id, payroll_id, component_code, label, side, amount_minor, currency_code, currency_minor_unit, is_finalized)
       VALUES ('${BIZ_SG}', '${SG_PAYROLL_ID}', 'CPF_EE', 'CPF Employee', 'employee_deduction', 10000, 'SGD', 2, false)
       RETURNING id`,
    );
    const sgLineId = sgLine.rows[0]!.id;

    try {
      // Tenant A owner can read Tenant A rows, NEVER Tenant B rows
      await withAuthenticatedUser(db, USER_OWNER, async () => {
        const leA = await db.query(
          `SELECT id FROM public.legal_entities WHERE business_id = '${BIZ_PH}'`,
        );
        expect(leA.rows.length).toBeGreaterThan(0);

        for (const table of [
          "legal_entities",
          "employments",
          "payroll_profiles",
          "employee_government_ids",
          "statutory_rulesets",
          "payslip_lines",
        ]) {
          const rows = await db.query(
            `SELECT id FROM public.${table} WHERE business_id = '${BIZ_SG}'`,
          );
          expect(rows.rows, `Tenant A must not SELECT Tenant B from ${table}`).toHaveLength(0);
        }

        // Cross-tenant INSERTs must be rejected by WITH CHECK
        await expect(
          db.exec(
            `INSERT INTO public.legal_entities (business_id, code, legal_name) VALUES ('${BIZ_SG}', 'X', 'Evil')`,
          ),
        ).rejects.toThrow(/row-level security/i);
        await expect(
          db.exec(
            `INSERT INTO public.employments (business_id, employee_id, legal_entity_id, is_primary) VALUES ('${BIZ_SG}', '${EMP_SG_OFF}', '${sgEntityId}', false)`,
          ),
        ).rejects.toThrow(/row-level security/i);
        await expect(
          db.exec(
            `INSERT INTO public.payroll_profiles (business_id, employment_id, statutory_mode) VALUES ('${BIZ_SG}', '${sgEmploymentId}', 'OFF')`,
          ),
        ).rejects.toThrow(/row-level security/i);
        await expect(
          db.exec(
            `INSERT INTO public.employee_government_ids (business_id, employee_id, country_code, id_type, ciphertext, key_id, masked_last4) VALUES ('${BIZ_SG}', '${EMP_SG_OFF}', 'SG', 'tin', 'X', 'v1', '••••0000')`,
          ),
        ).rejects.toThrow(/row-level security/i);
        await expect(
          db.exec(
            `INSERT INTO public.statutory_rulesets (business_id, country_code, code, version, effective_from, data_json, is_active) VALUES ('${BIZ_SG}', 'SG', 'EVIL', '1.0', '2026-01-01', '{}'::jsonb, true)`,
          ),
        ).rejects.toThrow(/row-level security/i);
        await expect(
          db.exec(
            `INSERT INTO public.payslip_lines (business_id, payroll_id, component_code, label, side, amount_minor, currency_code, currency_minor_unit, is_finalized) VALUES ('${BIZ_SG}', '${SG_PAYROLL_ID}', 'X', 'Evil', 'earning', 1, 'SGD', 2, false)`,
          ),
        ).rejects.toThrow(/row-level security/i);

        // Cross-tenant UPDATE/DELETE must affect 0 rows
        const updLe = await db.query(
          `UPDATE public.legal_entities SET legal_name = 'Hacked' WHERE id = '${sgEntityId}'`,
        );
        expect(updLe.affectedRows ?? 0).toBe(0);
        const updEmp = await db.query(
          `UPDATE public.employments SET work_country = 'XX' WHERE id = '${sgEmploymentId}'`,
        );
        expect(updEmp.affectedRows ?? 0).toBe(0);
        const updPp = await db.query(
          `UPDATE public.payroll_profiles SET statutory_mode = 'AUTO' WHERE business_id = '${BIZ_SG}'`,
        );
        expect(updPp.affectedRows ?? 0).toBe(0);
        const updGov = await db.query(
          `UPDATE public.employee_government_ids SET masked_last4 = 'HACK' WHERE id = '${sgGovId}'`,
        );
        expect(updGov.affectedRows ?? 0).toBe(0);
        const updRs = await db.query(
          `UPDATE public.statutory_rulesets SET is_active = false WHERE id = '${sgRulesetId}'`,
        );
        expect(updRs.affectedRows ?? 0).toBe(0);
        const updPl = await db.query(
          `UPDATE public.payslip_lines SET amount_minor = 999 WHERE id = '${sgLineId}'`,
        );
        expect(updPl.affectedRows ?? 0).toBe(0);
        const delGov = await db.query(
          `DELETE FROM public.employee_government_ids WHERE id = '${sgGovId}'`,
        );
        expect(delGov.affectedRows ?? 0).toBe(0);
      });

      // Outsider (no membership) sees zero tenant rows
      await withAuthenticatedUser(db, USER_OUTSIDER, async () => {
        const le = await db.query(`SELECT id FROM public.legal_entities`);
        expect(le.rows).toHaveLength(0);
        await expect(
          db.query(`SELECT public.log_gov_id_reveal('${BIZ_PH}', '${EMP_PH_AUTO}', 'sss')`),
        ).rejects.toThrow(/Unauthorized/i);
      });
    } finally {
      await db.exec(`
        DELETE FROM public.payslip_lines WHERE id = '${sgLineId}';
        DELETE FROM public.statutory_rulesets WHERE id = '${sgRulesetId}';
        DELETE FROM public.employee_government_ids WHERE id = '${sgGovId}';
      `);
    }
  });

  it("blocks non-payroll role writes on all six tables and protects log_gov_id_reveal", async () => {
    const phEntity = await db.query<{ id: string }>(
      `SELECT id FROM public.legal_entities WHERE business_id = '${BIZ_PH}' LIMIT 1`,
    );
    const phEntityId = phEntity.rows[0]!.id;
    const phEmp = await db.query<{ id: string }>(
      `SELECT id FROM public.employments WHERE business_id = '${BIZ_PH}' LIMIT 1`,
    );
    const phEmploymentId = phEmp.rows[0]!.id;

    await withAuthenticatedUser(db, USER_CASHIER, async () => {
      // Non-payroll role cannot read sensitive payroll tables
      const pp = await db.query(
        `SELECT id FROM public.payroll_profiles WHERE business_id = '${BIZ_PH}'`,
      );
      expect(pp.rows).toHaveLength(0);
      const gov = await db.query(
        `SELECT id FROM public.employee_government_ids WHERE business_id = '${BIZ_PH}'`,
      );
      expect(gov.rows).toHaveLength(0);

      // Non-payroll role cannot INSERT into any of the 6 tables
      await expect(
        db.exec(
          `INSERT INTO public.legal_entities (business_id, code, legal_name) VALUES ('${BIZ_PH}', 'C', 'Cashier')`,
        ),
      ).rejects.toThrow(/row-level security/i);
      await expect(
        db.exec(
          `INSERT INTO public.employments (business_id, employee_id, legal_entity_id, is_primary) VALUES ('${BIZ_PH}', '${EMP_PH_AUTO}', '${phEntityId}', false)`,
        ),
      ).rejects.toThrow(/row-level security/i);
      await expect(
        db.exec(
          `INSERT INTO public.payroll_profiles (business_id, employment_id, statutory_mode) VALUES ('${BIZ_PH}', '${phEmploymentId}', 'OFF')`,
        ),
      ).rejects.toThrow(/row-level security/i);
      await expect(
        db.exec(
          `INSERT INTO public.employee_government_ids (business_id, employee_id, country_code, id_type, ciphertext, key_id, masked_last4) VALUES ('${BIZ_PH}', '${EMP_PH_AUTO}', 'PH', 'tin', 'X', 'v1', '••••0000')`,
        ),
      ).rejects.toThrow(/row-level security/i);
      await expect(
        db.exec(
          `INSERT INTO public.statutory_rulesets (business_id, country_code, code, version, effective_from, data_json, is_active) VALUES ('${BIZ_PH}', 'PH', 'CUSTOM', '1.0', '2026-01-01', '{}'::jsonb, true)`,
        ),
      ).rejects.toThrow(/row-level security/i);
      await expect(
        db.exec(
          `INSERT INTO public.payslip_lines (business_id, payroll_id, component_code, label, side, amount_minor, currency_code, currency_minor_unit, is_finalized) VALUES ('${BIZ_PH}', '${LEGACY_PAYROLL_ID}', 'X', 'X', 'earning', 1, 'PHP', 2, false)`,
        ),
      ).rejects.toThrow(/row-level security/i);

      // Reveal RPC rejected for non-payroll role
      await expect(
        db.query(`SELECT public.log_gov_id_reveal('${BIZ_PH}', '${EMP_PH_AUTO}', 'sss')`),
      ).rejects.toThrow(/Insufficient role/i);
    });

    // Authorized owner can invoke log_gov_id_reveal
    await withAuthenticatedUser(db, USER_OWNER, async () => {
      await db.query(`SELECT public.log_gov_id_reveal('${BIZ_PH}', '${EMP_PH_AUTO}', 'sss')`);
    });
  });

  it("keeps global statutory_rulesets read-only to authenticated users (even owners)", async () => {
    await withAuthenticatedUser(db, USER_OWNER, async () => {
      const globalRows = await db.query<{ code: string }>(
        `SELECT code FROM public.statutory_rulesets WHERE business_id IS NULL`,
      );
      expect(globalRows.rows).toEqual([{ code: "PH_STATUTORY" }]);

      await expect(
        db.exec(`
          INSERT INTO public.statutory_rulesets (business_id, country_code, code, version, effective_from, data_json, is_active)
          VALUES (NULL, 'SG', 'SG_CPF', '2026.1', '2026-01-01', '{}'::jsonb, true);
        `),
      ).rejects.toThrow(/row-level security/i);

      const upd = await db.query(
        `UPDATE public.statutory_rulesets SET is_active = false WHERE business_id IS NULL`,
      );
      expect(upd.affectedRows ?? 0).toBe(0);

      const del = await db.query(`DELETE FROM public.statutory_rulesets WHERE business_id IS NULL`);
      expect(del.affectedRows ?? 0).toBe(0);
    });

    // Confirm global seed row is untouched
    const check = await db.query<{ is_active: boolean }>(
      `SELECT is_active FROM public.statutory_rulesets WHERE business_id IS NULL AND code = 'PH_STATUTORY'`,
    );
    expect(check.rows).toEqual([{ is_active: true }]);
  });

  it("rolls back only backfill-created rows and schema down reverses cleanly", async () => {
    // Insert a manual (non-backfill) legal_entity to ensure rollback leaves user rows intact
    await db.exec(`
      INSERT INTO public.legal_entities (business_id, code, legal_name, country_code, currency_code, is_default, created_by_backfill)
      VALUES ('${BIZ_PH}', 'BRANCH_2', 'Kape Cebu', 'PH', 'PHP', false, false);
    `);

    await db.exec(BACKFILL_DOWN_SQL);

    const remainingLe = await db.query<{ code: string }>(`SELECT code FROM public.legal_entities`);
    expect(remainingLe.rows).toEqual([{ code: "BRANCH_2" }]);

    const remainingEm = await db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.employments`,
    );
    const remainingPp = await db.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM public.payroll_profiles`,
    );
    expect(Number(remainingEm.rows[0]?.c)).toBe(0);
    expect(Number(remainingPp.rows[0]?.c)).toBe(0);

    // Schema down reverses cleanly
    await db.exec(SCHEMA_DOWN_SQL);
    const check = await db.query<{ exists: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'legal_entities'
      ) AS exists`,
    );
    expect(check.rows[0]?.exists).toBe(false);
  });
});

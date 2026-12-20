import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  createGenericRulesetDraftCore,
  deleteGenericRulesetDraftCore,
  listGenericRulesetsCore,
  retireOrCloseGenericRulesetCore,
} from "../payroll-generic-rulesets.server";

const ROOT = process.cwd();
const MIGRATION_0100 = readFileSync(
  path.join(ROOT, "supabase/migrations/20261220000100_multi_country_payroll_schema.sql"),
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
const ROLLBACK_0400 = readFileSync(
  path.join(ROOT, "supabase/migrations/rollbacks/20261220000400_generic_payroll_rulesets.down.sql"),
  "utf8",
);

const BIZ_A = "11111111-0000-4000-8000-000000000001";
const BIZ_B = "11111111-0000-4000-8000-000000000002";
const ENT_DE = "22222222-0000-4000-8000-000000000001";
const ENT_PH = "22222222-0000-4000-8000-000000000002";
const EMP_DE = "33333333-0000-4000-8000-000000000001";
const PAY_DE = "44444444-0000-4000-8000-000000000001";

const USERS = {
  owner: "55555555-0000-4000-8000-000000000001",
  admin: "55555555-0000-4000-8000-000000000002",
  accountant: "55555555-0000-4000-8000-000000000003",
  hr: "55555555-0000-4000-8000-000000000004",
  cashier: "55555555-0000-4000-8000-000000000005",
  outsider: "55555555-0000-4000-8000-000000000006",
} as const;

const VALID_GENERIC_JSON = JSON.stringify({
  schemaVersion: 1,
  currencyCode: "EUR",
  components: [
    {
      code: "DE_SECRET_MARKER_TAX",
      label: "Income Tax",
      side: "tax",
      basis: "gross",
      method: "percent",
      rate: "0.10",
    },
  ],
});

async function withUser<T>(db: PGlite, userId: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`
    RESET ROLE;
    SELECT set_config('request.jwt.claim.sub', '${userId}', false);
    SELECT set_config('request.jwt.claim.role', 'authenticated', false);
    SET ROLE authenticated;
  `);
  try {
    return await fn();
  } finally {
    await db.exec(`
      RESET ROLE;
      SELECT set_config('request.jwt.claim.sub', '', false);
      SELECT set_config('request.jwt.claim.role', '', false);
    `);
  }
}

describe("Phase 5 DB lifecycle, RLS, audit safety & rollback (PGlite)", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await PGlite.create({ extensions: { btree_gist } });

    await db.exec(`
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE service_role NOLOGIN;

      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;

      CREATE TABLE public.businesses (id uuid PRIMARY KEY, name text NOT NULL);
      CREATE TABLE public.business_members (
        business_id uuid NOT NULL REFERENCES public.businesses(id),
        user_id uuid NOT NULL,
        role text NOT NULL,
        PRIMARY KEY (business_id, user_id)
      );
      CREATE TABLE public.employees (
        id uuid PRIMARY KEY,
        business_id uuid NOT NULL REFERENCES public.businesses(id),
        user_id uuid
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

    await db.exec(MIGRATION_0100);
    await db.exec(MIGRATION_0300);

    // Seed pre-0400 data: an inactive row to verify backfill -> 'retired'
    await db.exec(`
      INSERT INTO public.businesses (id, name) VALUES
        ('${BIZ_A}', 'Biz A'),
        ('${BIZ_B}', 'Biz B');
      INSERT INTO public.business_members (business_id, user_id, role) VALUES
        ('${BIZ_A}', '${USERS.owner}', 'owner'),
        ('${BIZ_A}', '${USERS.admin}', 'admin'),
        ('${BIZ_A}', '${USERS.accountant}', 'accountant'),
        ('${BIZ_A}', '${USERS.hr}', 'hr'),
        ('${BIZ_A}', '${USERS.cashier}', 'cashier');
      INSERT INTO public.legal_entities (id, business_id, code, legal_name, country_code, currency_code) VALUES
        ('${ENT_DE}', '${BIZ_A}', 'DE1', 'Berlin Entity', 'DE', 'EUR'),
        ('${ENT_PH}', '${BIZ_A}', 'PH1', 'Manila Entity', 'PH', 'PHP');
      INSERT INTO public.employees (id, business_id) VALUES ('${EMP_DE}', '${BIZ_A}');
      INSERT INTO public.employments (business_id, employee_id, legal_entity_id, work_country)
        VALUES ('${BIZ_A}', '${EMP_DE}', '${ENT_DE}', 'DE');
      INSERT INTO public.payroll (id, business_id, employee_id, period_end)
        VALUES ('${PAY_DE}', '${BIZ_A}', '${EMP_DE}', DATE '2025-03-31');

      INSERT INTO public.statutory_rulesets (
        business_id, legal_entity_id, country_code, code, version, effective_from, effective_to, data_json, is_active
      ) VALUES (
        '${BIZ_A}', '${ENT_DE}', 'DE', 'GENERIC', '2024.0', DATE '2024-01-01', DATE '2024-12-31', '${VALID_GENERIC_JSON}'::jsonb, false
      );
    `);

    await db.exec(MIGRATION_0400);

    await db.exec(`
      GRANT USAGE ON SCHEMA public TO authenticated, anon;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
    `);
  }, 30_000);

  afterAll(async () => {
    await db.close();
  });

  it("backfills status correctly, derives generated is_active, and keeps PH global active", async () => {
    const res = await db.query<{
      code: string;
      version: string;
      status: string;
      is_active: boolean;
    }>(
      `SELECT code, version, status, is_active FROM public.statutory_rulesets ORDER BY code, version`,
    );
    const ph = res.rows.find((r) => r.code === "PH_STATUTORY");
    const oldGeneric = res.rows.find((r) => r.version === "2024.0");
    expect(ph).toMatchObject({ status: "active", is_active: true });
    expect(oldGeneric).toMatchObject({ status: "retired", is_active: false });

    // Generated column rejects direct writes
    await expect(
      db.exec(`UPDATE public.statutory_rulesets SET is_active = false WHERE code = 'PH_STATUTORY'`),
    ).rejects.toThrow();
  });

  it("allows overlapping drafts, rejects overlapping actives, and protects global PH row", async () => {
    // Two overlapping drafts succeed
    const d1 = await db.query<{ id: string }>(
      `INSERT INTO public.statutory_rulesets (business_id, legal_entity_id, country_code, code, version, effective_from, status, data_json)
       VALUES ('${BIZ_A}', '${ENT_DE}', 'DE', 'GENERIC', '2025.1', DATE '2025-01-01', 'draft', '${VALID_GENERIC_JSON}'::jsonb)
       RETURNING id`,
    );
    const d2 = await db.query<{ id: string }>(
      `INSERT INTO public.statutory_rulesets (business_id, legal_entity_id, country_code, code, version, effective_from, status, data_json)
       VALUES ('${BIZ_A}', '${ENT_DE}', 'DE', 'GENERIC', '2025.2', DATE '2025-01-01', 'draft', '${VALID_GENERIC_JSON}'::jsonb)
       RETURNING id`,
    );

    // Activate d1 -> ok; activate d2 overlapping -> rejected by btree_gist exclusion
    await db.exec(
      `UPDATE public.statutory_rulesets SET status = 'active' WHERE id = '${d1.rows[0]!.id}'`,
    );
    await expect(
      db.exec(
        `UPDATE public.statutory_rulesets SET status = 'active' WHERE id = '${d2.rows[0]!.id}'`,
      ),
    ).rejects.toThrow();

    // Global PH row still protected from overlapping active insert
    await expect(
      db.exec(`
        INSERT INTO public.statutory_rulesets (business_id, legal_entity_id, country_code, code, version, effective_from, status, data_json)
        VALUES (NULL, NULL, 'PH', 'PH_STATUTORY', '2025.dup', DATE '2025-06-01', 'active', '{}'::jsonb)
      `),
    ).rejects.toThrow();

    // Cleanup d2
    await db.exec(`DELETE FROM public.statutory_rulesets WHERE id = '${d2.rows[0]!.id}'`);
  });

  it("enforces immutability, terminal retired state, and finalized-payslip guards", async () => {
    const active = await db.query<{ id: string }>(
      `SELECT id FROM public.statutory_rulesets WHERE version = '2025.1' AND code = 'GENERIC'`,
    );
    const activeId = active.rows[0]!.id;

    // Cannot mutate data_json on active row
    await expect(
      db.exec(
        `UPDATE public.statutory_rulesets SET data_json = '{}'::jsonb WHERE id = '${activeId}'`,
      ),
    ).rejects.toThrow(/immutable/i);

    // Cannot revert active -> draft
    await expect(
      db.exec(`UPDATE public.statutory_rulesets SET status = 'draft' WHERE id = '${activeId}'`),
    ).rejects.toThrow(/Illegal/i);

    // Cannot delete active row
    await expect(
      db.exec(`DELETE FROM public.statutory_rulesets WHERE id = '${activeId}'`),
    ).rejects.toThrow(/draft/i);

    // Retired row is terminal
    const retired = await db.query<{ id: string }>(
      `SELECT id FROM public.statutory_rulesets WHERE version = '2024.0' AND code = 'GENERIC'`,
    );
    await expect(
      db.exec(
        `UPDATE public.statutory_rulesets SET status = 'active' WHERE id = '${retired.rows[0]!.id}'`,
      ),
    ).rejects.toThrow(/terminal/i);

    // Attach finalized payslip_line referencing activeId
    await db.exec(`
      INSERT INTO public.payslip_lines (
        business_id, payroll_id, ruleset_id,
        component_code, label, side, amount_minor, currency_code, currency_minor_unit, is_finalized
      ) VALUES (
        '${BIZ_A}', '${PAY_DE}', '${activeId}',
        'DE_SECRET_MARKER_TAX', 'Income Tax', 'tax', 10000, 'EUR', 2, true
      );
    `);

    // Cannot retire active ruleset overlapping finalized payslip_lines
    await expect(
      db.exec(`UPDATE public.statutory_rulesets SET status = 'retired' WHERE id = '${activeId}'`),
    ).rejects.toThrow(/finalized/i);

    // Cannot close effective_to before finalized period_end (2025-03-31)
    await expect(
      db.exec(
        `UPDATE public.statutory_rulesets SET effective_to = DATE '2025-02-28' WHERE id = '${activeId}'`,
      ),
    ).rejects.toThrow(/finalized/i);

    // FK is ON DELETE RESTRICT
    const fk = await db.query<{ confdeltype: string }>(`
      SELECT c.confdeltype::text AS confdeltype
      FROM pg_constraint c
      WHERE c.conrelid = 'public.payslip_lines'::regclass
        AND c.confrelid = 'public.statutory_rulesets'::regclass
        AND c.contype = 'f'
    `);
    expect(fk.rows[0]?.confdeltype).toBe("r");
  });

  it("hides drafts from non-admin roles, enforces owner/admin writes, and never logs data_json in audit_logs", async () => {
    // Owner inserts a draft via authenticated role
    let draftId = "";
    await withUser(db, USERS.owner, async () => {
      const res = await db.query<{ id: string }>(
        `INSERT INTO public.statutory_rulesets (business_id, legal_entity_id, country_code, code, version, effective_from, status, data_json)
         VALUES ('${BIZ_A}', '${ENT_DE}', 'DE', 'GENERIC', '2026.draft', DATE '2026-01-01', 'draft', '${VALID_GENERIC_JSON}'::jsonb)
         RETURNING id`,
      );
      draftId = res.rows[0]!.id;
    });

    // Authenticated insert directly as active is rejected
    await withUser(db, USERS.owner, async () => {
      await expect(
        db.exec(
          `INSERT INTO public.statutory_rulesets (business_id, legal_entity_id, country_code, code, version, effective_from, status, data_json)
           VALUES ('${BIZ_A}', '${ENT_DE}', 'DE', 'GENERIC', '2026.active', DATE '2026-01-01', 'active', '${VALID_GENERIC_JSON}'::jsonb)`,
        ),
      ).rejects.toThrow(/draft/i);
    });

    // Accountant, HR, Cashier cannot see drafts
    for (const role of ["accountant", "hr", "cashier"] as const) {
      await withUser(db, USERS[role], async () => {
        const res = await db.query(
          `SELECT id FROM public.statutory_rulesets WHERE id = '${draftId}'`,
        );
        expect(res.rows).toHaveLength(0);
      });
    }

    // Accountant can no longer write statutory_rulesets
    await withUser(db, USERS.accountant, async () => {
      await expect(
        db.exec(
          `INSERT INTO public.statutory_rulesets (business_id, legal_entity_id, country_code, code, version, effective_from, status, data_json)
           VALUES ('${BIZ_A}', '${ENT_DE}', 'DE', 'GENERIC', '2026.acct', DATE '2026-01-01', 'draft', '${VALID_GENERIC_JSON}'::jsonb)`,
        ),
      ).rejects.toThrow();
    });

    // Outsider cannot read tenant rulesets or write
    await withUser(db, USERS.outsider, async () => {
      const res = await db.query(
        `SELECT id FROM public.statutory_rulesets WHERE business_id = '${BIZ_A}'`,
      );
      expect(res.rows).toHaveLength(0);
    });

    // Global PH row is read-only even to owner
    await withUser(db, USERS.owner, async () => {
      const upd = await db.query(
        `UPDATE public.statutory_rulesets SET version = 'hack' WHERE code = 'PH_STATUTORY'`,
      );
      expect(upd.affectedRows ?? 0).toBe(0);
    });

    // Audit trigger logs explicit columns only and NEVER data_json
    const logs = await db.query<{ old_value: unknown; new_value: unknown }>(
      `SELECT old_value, new_value FROM public.audit_logs WHERE action LIKE 'statutory_ruleset_%'`,
    );
    expect(logs.rows.length).toBeGreaterThan(0);
    const serializedLogs = JSON.stringify(logs.rows);
    expect(serializedLogs).not.toContain("DE_SECRET_MARKER_TAX");
    expect(serializedLogs).not.toContain("data_json");
    expect(serializedLogs).toContain("payload_bytes");

    await db.exec(`DELETE FROM public.statutory_rulesets WHERE id = '${draftId}'`);
  });

  it("enforces server-core RBAC and rejects custom GENERIC rulesets on real-pack PH entities", async () => {
    const inSpy = vi.fn();
    const makeMockSupabase = (role: string, entityCountry: string | null) => ({
      rpc: vi.fn(async (fn: string) =>
        fn === "business_role" ? { data: role, error: null } : { data: false, error: null },
      ),
      from: vi.fn((table: string) => {
        const result = { data: [], error: null };
        const chain: Record<string, unknown> = {};
        chain.select = vi.fn(() => chain);
        chain.eq = vi.fn(() => chain);
        chain.in = vi.fn((...args: unknown[]) => {
          inSpy(...args);
          return chain;
        });
        chain.order = vi.fn(() => chain);
        chain.then = (resolve: (val: unknown) => unknown) => Promise.resolve(result).then(resolve);
        chain.maybeSingle = vi.fn(async () =>
          table === "legal_entities"
            ? {
                data: { id: ENT_PH, country_code: entityCountry, currency_code: "PHP" },
                error: null,
              }
            : { data: null, error: null },
        );
        return chain;
      }),
    });

    // Non-admin rejected on create/delete/retire
    for (const fn of [
      () =>
        createGenericRulesetDraftCore({
          supabase: makeMockSupabase("accountant", "DE"),
          businessId: BIZ_A,
          legalEntityId: ENT_DE,
          version: "2026.1",
          effectiveFrom: "2026-01-01",
          data: JSON.parse(VALID_GENERIC_JSON),
        }),
      () =>
        deleteGenericRulesetDraftCore({
          supabase: makeMockSupabase("hr", "DE"),
          businessId: BIZ_A,
          legalEntityId: ENT_DE,
          rulesetId: ENT_DE,
        }),
      () =>
        retireOrCloseGenericRulesetCore({
          supabase: makeMockSupabase("cashier", "DE"),
          businessId: BIZ_A,
          legalEntityId: ENT_DE,
          rulesetId: ENT_DE,
          action: "retire",
        }),
    ]) {
      await expect(fn()).rejects.toThrow(/owner or admin/i);
    }

    // Non-admin list excludes drafts
    const listRes = await listGenericRulesetsCore({
      supabase: makeMockSupabase("accountant", "DE"),
      businessId: BIZ_A,
      legalEntityId: ENT_DE,
    });
    expect(listRes.isAdmin).toBe(false);
    expect(inSpy).toHaveBeenCalledWith("status", ["active", "retired"]);

    // Owner blocked from creating GENERIC ruleset for PH entity
    await expect(
      createGenericRulesetDraftCore({
        supabase: makeMockSupabase("owner", "PH"),
        businessId: BIZ_A,
        legalEntityId: ENT_PH,
        version: "2026.1",
        effectiveFrom: "2026-01-01",
        data: JSON.parse(VALID_GENERIC_JSON),
      }),
    ).rejects.toThrow(/built-in PH pack/i);
  });

  it("rolls back 20261220000400 cleanly to 20261220000100 schema", async () => {
    const rbDb = await PGlite.create({ extensions: { btree_gist } });
    try {
      await rbDb.exec(`
        CREATE ROLE authenticated NOLOGIN;
        CREATE ROLE anon NOLOGIN;
        CREATE ROLE service_role NOLOGIN;
        CREATE SCHEMA IF NOT EXISTS auth;
        CREATE TABLE auth.users (id uuid PRIMARY KEY);
        CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
          SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
        $$;
        CREATE TABLE public.businesses (id uuid PRIMARY KEY, name text NOT NULL);
        CREATE TABLE public.business_members (
          business_id uuid NOT NULL REFERENCES public.businesses(id),
          user_id uuid NOT NULL,
          role text NOT NULL,
          PRIMARY KEY (business_id, user_id)
        );
        CREATE TABLE public.employees (id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES public.businesses(id), user_id uuid);
        CREATE TABLE public.payroll (id uuid PRIMARY KEY, business_id uuid NOT NULL REFERENCES public.businesses(id), employee_id uuid NOT NULL REFERENCES public.employees(id), period_end date NOT NULL);
        CREATE TABLE public.audit_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid, user_id uuid, action text, module text, record_id text, old_value jsonb, new_value jsonb, created_at timestamptz DEFAULT now());
        CREATE OR REPLACE FUNCTION public.is_business_member(_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT false; $$;
        CREATE OR REPLACE FUNCTION public.business_role(_business_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT NULL::text; $$;
        CREATE OR REPLACE FUNCTION public.can_manage_sensitive(_business_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT false; $$;
      `);

      await rbDb.exec(MIGRATION_0100);
      await rbDb.exec(MIGRATION_0300);
      await rbDb.exec(MIGRATION_0400);
      await rbDb.exec(ROLLBACK_0400);

      const cols = await rbDb.query<{ column_name: string; is_generated: string }>(
        `SELECT column_name, is_generated
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'statutory_rulesets'`,
      );
      expect(cols.rows.find((c) => c.column_name === "status")).toBeUndefined();
      expect(cols.rows.find((c) => c.column_name === "is_active")?.is_generated).toBe("NEVER");

      const ph = await rbDb.query<{ is_active: boolean }>(
        `SELECT is_active FROM public.statutory_rulesets WHERE code = 'PH_STATUTORY'`,
      );
      expect(ph.rows[0]?.is_active).toBe(true);
    } finally {
      await rbDb.close();
    }
  });
});

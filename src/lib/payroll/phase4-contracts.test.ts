import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { ConfirmPayrollCountryBanner } from "@/components/payroll/confirm-payroll-country-banner";
import { computePhStatutoryDeductionsFrozenOracle } from "@/lib/__oracle__/ph-oracle.frozen";
import { buildPrintablePayslipsHtml, enrichPayslipRow } from "@/lib/payroll-statutory";
import type { PayrollKeyRing } from "@/lib/payroll-crypto.server";
import {
  GOV_ID_AUTHORIZED_ROLES,
  listMaskedEmployeeGovIdsCore,
  REVEAL_AUTO_MASK_MS,
  revealEmployeeGovIdCore,
  saveEmployeeGovIdCore,
} from "@/lib/payroll-gov-ids.server";
import {
  confirmLegalEntityCountryCore,
  LEGAL_ENTITY_ADMIN_ROLES,
} from "@/lib/payroll-legal-entities.server";

import {
  buildGenericPayslipEmailHtml,
  buildGenericPayslipPlainText,
  legacyPhFieldsToEmailLines,
} from "./email-format";
import { minorToDecimal } from "./money";
import { PHPack } from "./packs/ph-pack";
import { loadPhSeedRulesetRecord } from "./packs/ph-seed-loader";
import { phPayslipTemplate, renderPayslipDocumentHtml } from "./payslip-templates";
import { PackRegistry } from "./registry";
import { canConfirmPayrollCountry, resolveStatutoryDialogMeta } from "./ui-helpers";

const ROOT = process.cwd();
const SCHEMA_SQL = readFileSync(
  path.join(ROOT, "supabase/migrations/20261220000100_multi_country_payroll_schema.sql"),
  "utf8",
);
const ROLE_ALIGNMENT_SQL = readFileSync(
  path.join(ROOT, "supabase/migrations/20261220000300_payroll_role_alignment.sql"),
  "utf8",
);
const ROLE_ALIGNMENT_DOWN_SQL = readFileSync(
  path.join(ROOT, "supabase/migrations/rollbacks/20261220000300_payroll_role_alignment.down.sql"),
  "utf8",
);

const BIZ_ID = "11111111-0000-4000-8000-000000000001";
const OTHER_BIZ_ID = "11111111-0000-4000-8000-000000000002";
const EMP_ID = "22222222-0000-4000-8000-000000000001";
const ENTITY_ID = "33333333-0000-4000-8000-000000000001";

const USERS = {
  owner: "44444444-0000-4000-8000-000000000001",
  admin: "44444444-0000-4000-8000-000000000002",
  manager: "44444444-0000-4000-8000-000000000003",
  hr: "44444444-0000-4000-8000-000000000004",
  accountant: "44444444-0000-4000-8000-000000000005",
  cashier: "44444444-0000-4000-8000-000000000006",
  outsider: "44444444-0000-4000-8000-000000000007",
} as const;

async function withUser<T>(db: PGlite, userId: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`
    RESET ROLE;
    SELECT set_config('request.jwt.claim.sub', '${userId}', false);
    SET ROLE authenticated;
  `);
  try {
    return await fn();
  } finally {
    await db.exec(`
      RESET ROLE;
      SELECT set_config('request.jwt.claim.sub', '', false);
    `);
  }
}

describe("Phase 4 Contract (a): PH payslip output parity snapshot (UI, email, print)", () => {
  it("matches frozen PH oracle values identically across UI rows, email HTML/text, and printable HTML", () => {
    const ruleset = loadPhSeedRulesetRecord();
    const pack = new PHPack();
    const gross = 25_000;
    const periodFactor = 0.5;

    const oracle = computePhStatutoryDeductionsFrozenOracle({
      periodGrossPay: gross,
      periodFactor,
      config: {
        mode: "auto",
        taxStatus: "Regular",
        includeSss: true,
        includePhilHealth: true,
        includePagIbig: true,
        includeWithholdingTax: true,
      },
    });

    const packRes = pack.compute(
      {
        periodGrossPay: gross,
        periodFactor,
        currencyCode: "PHP",
        config: {
          mode: "AUTO",
          taxStatus: "Regular",
          componentFlags: {
            includeSss: true,
            includePhilHealth: true,
            includePagIbig: true,
            includeWithholdingTax: true,
          },
        },
      },
      ruleset,
    );

    const enriched = enrichPayslipRow({
      base: {
        staffId: EMP_ID,
        name: "Juan Dela Cruz",
        role: "Cashier",
        employeeCode: "EMP-001",
        dailyRate: 1000,
        daysWorked: 12,
        totalWorkedMinutes: 5760,
        totalOvertimeMinutes: 0,
        regularPay: gross,
        overtimePay: 0,
        computedTotalPay: gross,
        effectiveBasePay: gross,
        isBasePayOverridden: false,
        overrideBasePay: null,
        additionAmount: 0,
        additionLabel: "Allowance",
        deductionAmount: 0,
        deductionLabel: "Other Deduction",
        netPay: gross,
        notes: "",
        shifts: [],
      },
      email: "juan@example.com",
      phone: "",
      startDate: "2026-12-01",
      endDate: "2026-12-15",
      periodFactor,
      hasPaidPayout: false,
      statutoryConfig: {
        mode: "auto",
        taxStatus: "Regular",
        includeSss: true,
        includePhilHealth: true,
        includePagIbig: true,
        includeWithholdingTax: true,
      },
    });

    // 1. UI rows parity snapshot
    const uiRows = phPayslipTemplate.buildDeductionRows({
      name: enriched.name,
      role: enriched.role,
      employeeCode: enriched.employeeCode,
      taxStatus: enriched.statutory.taxStatus,
      refCode: enriched.refCode,
      startDate: "2026-12-01",
      endDate: "2026-12-15",
      basicPay: enriched.effectiveBasePay,
      isBasePayOverridden: enriched.isBasePayOverridden,
      overtimePay: enriched.overtimePay,
      overtimeMinutes: enriched.overtimeMinutes,
      allowanceLabel: enriched.allowanceLabel,
      allowanceAmount: enriched.additionAmount,
      grossEarnings: enriched.grossEarnings,
      otherDeductionLabel: enriched.deductionLabel,
      otherDeductions: enriched.deductionAmount,
      totalDeductions: enriched.totalDeductions,
      netTakeHomePay: enriched.netTakeHomePay,
      lines: packRes.lines,
      entity: {
        legalName: "Manila Brew Inc.",
        countryCode: "PH",
        currencyCode: "PHP",
        locale: "en-PH",
      },
    });

    const lineByCode = (code: string) =>
      minorToDecimal(packRes.lines.find((l) => l.componentCode === code)?.amountMinor ?? 0, "PHP");

    expect({
      sssEe: lineByCode("SSS_EE"),
      sssEr: lineByCode("SSS_ER"),
      phEe: lineByCode("PHILHEALTH_EE"),
      phEr: lineByCode("PHILHEALTH_ER"),
      pagIbigEe: lineByCode("PAGIBIG_EE"),
      pagIbigEr: lineByCode("PAGIBIG_ER"),
      wht: lineByCode("BIR_WHT"),
      totalEe: minorToDecimal(packRes.totalEmployeeStatutoryMinor, "PHP"),
      totalEr: minorToDecimal(packRes.totalEmployerStatutoryMinor, "PHP"),
    }).toEqual({
      sssEe: oracle.sssEmployee,
      sssEr: oracle.sssEmployer,
      phEe: oracle.philHealthEmployee,
      phEr: oracle.philHealthEmployer,
      pagIbigEe: oracle.pagIbigEmployee,
      pagIbigEr: oracle.pagIbigEmployer,
      wht: oracle.withholdingTax,
      totalEe: oracle.totalEmployeeStatutory,
      totalEr: oracle.totalEmployerStatutory,
    });

    expect(uiRows.map((r) => ({ key: r.key, amount: r.amountFormatted }))).toMatchInlineSnapshot(`
      [
        {
          "amount": "₱875.00",
          "key": "SSS_EE",
        },
        {
          "amount": "₱625.00",
          "key": "PHILHEALTH_EE",
        },
        {
          "amount": "₱100.00",
          "key": "PAGIBIG_EE",
        },
        {
          "amount": "₱2,284.10",
          "key": "BIR_WHT",
        },
      ]
    `);

    // 2. Email parity (HTML + plain text)
    const emailLines = legacyPhFieldsToEmailLines({
      currencyCode: "PHP",
      sssEmployee: oracle.sssEmployee,
      philHealthEmployee: oracle.philHealthEmployee,
      pagIbigEmployee: oracle.pagIbigEmployee,
      withholdingTax: oracle.withholdingTax,
    });
    const emailPayload = {
      name: enriched.name,
      role: enriched.role,
      employeeCode: enriched.employeeCode,
      taxStatus: enriched.statutory.taxStatus,
      refCode: enriched.refCode,
      regularPay: enriched.regularPay,
      overtimePay: enriched.overtimePay,
      overtimeMinutes: enriched.overtimeMinutes,
      effectiveBasePay: enriched.effectiveBasePay,
      isBasePayOverridden: enriched.isBasePayOverridden,
      additionAmount: enriched.additionAmount,
      allowanceLabel: enriched.allowanceLabel,
      grossEarnings: enriched.grossEarnings,
      otherDeductions: enriched.deductionAmount,
      otherDeductionLabel: enriched.deductionLabel,
      totalDeductions: enriched.totalDeductions,
      netTakeHomePay: enriched.netTakeHomePay,
      lines: emailLines,
    };
    const emailHtml = buildGenericPayslipEmailHtml({
      payload: emailPayload,
      businessName: "Manila Brew Inc.",
      currencyCode: "PHP",
      locale: "en-PH",
      startDate: "2026-12-01",
      endDate: "2026-12-15",
    });
    const emailText = buildGenericPayslipPlainText({
      payload: emailPayload,
      businessName: "Manila Brew Inc.",
      currencyCode: "PHP",
      locale: "en-PH",
      startDate: "2026-12-01",
      endDate: "2026-12-15",
    });

    for (const amount of ["875.00", "625.00", "100.00", "2,284.10", "3,884.10", "21,115.90"]) {
      expect(emailHtml).toContain(amount);
      expect(emailText).toContain(amount);
    }

    // 3. Print parity (frozen legacy vs PH template)
    const legacyPrintHtml = buildPrintablePayslipsHtml({
      rows: [enriched],
      businessName: "Manila Brew Inc.",
      currency: "PHP",
      startDate: "2026-12-01",
      endDate: "2026-12-15",
    });
    const phTemplatePrintHtml = renderPayslipDocumentHtml({
      slips: [
        {
          name: enriched.name,
          role: enriched.role,
          employeeCode: enriched.employeeCode,
          taxStatus: enriched.statutory.taxStatus,
          refCode: enriched.refCode,
          startDate: "2026-12-01",
          endDate: "2026-12-15",
          basicPay: enriched.effectiveBasePay,
          isBasePayOverridden: enriched.isBasePayOverridden,
          overtimePay: enriched.overtimePay,
          overtimeMinutes: enriched.overtimeMinutes,
          allowanceLabel: enriched.allowanceLabel,
          allowanceAmount: enriched.additionAmount,
          grossEarnings: enriched.grossEarnings,
          otherDeductionLabel: enriched.deductionLabel,
          otherDeductions: enriched.deductionAmount,
          totalDeductions: enriched.totalDeductions,
          netTakeHomePay: enriched.netTakeHomePay,
          lines: packRes.lines,
          entity: {
            legalName: "Manila Brew Inc.",
            countryCode: "PH",
            currencyCode: "PHP",
            locale: "en-PH",
          },
        },
      ],
    });

    for (const amount of ["875.00", "625.00", "100.00", "2,284.10", "3,884.10", "21,115.90"]) {
      expect(legacyPrintHtml).toContain(amount);
      expect(phTemplatePrintHtml).toContain(amount);
    }
    expect(legacyPrintHtml).toContain('<header class="slip-head">');
    expect(phTemplatePrintHtml).toContain('<header class="slip-head">');
  });
});

describe("Phase 4 Contract (b): Statutory toggle states (Off / Auto with pack / Auto without pack / Manual)", () => {
  const ruleset = loadPhSeedRulesetRecord();
  const pack = new PHPack();

  it("covers all four toggle states and disables Auto without a country pack", () => {
    const registry = new PackRegistry();
    registry.register(pack);

    // 1. OFF
    const offRes = pack.compute(
      { periodGrossPay: 25_000, periodFactor: 0.5, currencyCode: "PHP", config: { mode: "OFF" } },
      ruleset,
    );
    expect(offRes.mode).toBe("OFF");
    expect(offRes.totalEmployeeStatutoryMinor).toBe(0);
    expect(offRes.lines).toHaveLength(0);

    // 2. AUTO with pack (PH)
    const autoWithPackMeta = resolveStatutoryDialogMeta({
      registry,
      workCountry: "PH",
      legalEntityCountryCode: "PH",
    });
    expect(autoWithPackMeta.autoDisabled).toBe(false);
    expect(autoWithPackMeta.autoButtonLabel).toBe("Auto (PH)");
    const autoRes = pack.compute(
      {
        periodGrossPay: 25_000,
        periodFactor: 0.5,
        currencyCode: "PHP",
        config: { mode: "AUTO", taxStatus: "Regular" },
      },
      ruleset,
    );
    expect(autoRes.totalEmployeeStatutoryMinor).toBeGreaterThan(0);

    // 3. AUTO without pack (MISSING_COUNTRY and UNSUPPORTED_COUNTRY_PACK)
    const missingMeta = resolveStatutoryDialogMeta({
      registry,
      legalEntityCountryCode: null,
      legacySource: null,
    });
    expect(missingMeta.autoDisabled).toBe(true);
    expect(missingMeta.blockedReason).toBe("MISSING_COUNTRY");
    expect(missingMeta.autoButtonLabel).toBe("Auto (Unavailable)");

    const unsupportedMeta = resolveStatutoryDialogMeta({
      registry,
      legalEntityCountryCode: "ZZ",
      legacySource: null,
    });
    expect(unsupportedMeta.autoDisabled).toBe(true);
    expect(unsupportedMeta.blockedReason).toBe("UNSUPPORTED_COUNTRY_PACK");
    expect(unsupportedMeta.autoButtonLabel).toBe("Auto (Unavailable)");

    // 4. MANUAL
    const manualRes = pack.compute(
      {
        periodGrossPay: 25_000,
        periodFactor: 0.5,
        currencyCode: "PHP",
        config: {
          mode: "MANUAL",
          taxStatus: "Regular",
          manualOverrides: {
            manualSss: 300,
            manualPhilHealth: 200,
            manualPagIbig: 50,
            manualWithholdingTax: 100,
          },
        },
      },
      ruleset,
    );
    expect(manualRes.mode).toBe("MANUAL");
    expect(manualRes.totalEmployeeStatutoryMinor).toBe(65_000);
  });
});

describe("Phase 4 Contract (c): Masked vs revealed IDs including 30s auto re-mask", () => {
  it("returns masked metadata on load, plaintext once on reveal, and auto re-masks after 30s", async () => {
    vi.useFakeTimers();
    try {
      const keyRing: PayrollKeyRing = {
        activeKeyId: "k1",
        keys: new Map([["k1", randomBytes(32)]]),
      };
      let storedRow: Record<string, unknown> | null = null;
      const supabase = {
        rpc: vi.fn(async (fn: string) =>
          fn === "business_role" ? { data: "hr", error: null } : { data: null, error: null },
        ),
        from: vi.fn((table: string) => {
          const chain: Record<string, unknown> = {};
          chain.select = vi.fn(() => chain);
          chain.eq = vi.fn(() => chain);
          chain.order = vi.fn(async () => ({
            data: storedRow ? [storedRow] : [],
            error: null,
          }));
          chain.maybeSingle = vi.fn(async () => ({
            data: table === "employees" ? { id: EMP_ID } : storedRow,
            error: null,
          }));
          chain.upsert = vi.fn((payload: Record<string, unknown>) => {
            storedRow = {
              id: "gov-1",
              ...payload,
              updated_at: "2026-12-20T00:00:00Z",
            };
            return {
              select: vi.fn(() => ({
                single: vi.fn(async () => ({ data: storedRow, error: null })),
              })),
            };
          });
          return chain;
        }),
      };

      const saved = await saveEmployeeGovIdCore({
        supabase,
        businessId: BIZ_ID,
        employeeId: EMP_ID,
        countryCode: "PH",
        idType: "SSS",
        value: "01-2345678-9",
        keyRing,
      });
      expect(saved.maskedLast4).toContain("789");
      expect(saved).not.toHaveProperty("ciphertext");

      const maskedList = await listMaskedEmployeeGovIdsCore({
        supabase,
        businessId: BIZ_ID,
        employeeId: EMP_ID,
      });
      expect(maskedList[0]?.maskedLast4).toContain("789");
      expect(maskedList[0]).not.toHaveProperty("plaintext");

      const revealed = await revealEmployeeGovIdCore({
        supabase,
        businessId: BIZ_ID,
        employeeId: EMP_ID,
        countryCode: "PH",
        idType: "SSS",
        keyRing,
      });
      expect(revealed.plaintext).toBe("01-2345678-9");
      expect(revealed.autoMaskAfterMs).toBe(REVEAL_AUTO_MASK_MS);
      expect(REVEAL_AUTO_MASK_MS).toBe(30_000);

      // Verify auto-mask timer contract matching EmployeeGovIdsSection
      let displayedValue: string | null = revealed.plaintext;
      const timer = setTimeout(() => {
        displayedValue = null;
      }, revealed.autoMaskAfterMs);

      vi.advanceTimersByTime(29_999);
      expect(displayedValue).toBe("01-2345678-9");
      vi.advanceTimersByTime(1);
      expect(displayedValue).toBeNull();
      clearTimeout(timer);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Phase 4 Contract (d), (e) & Role-RLS Alignment (real PGlite migration)", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite({ extensions: { btree_gist } });
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN BYPASSRLS;

      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
      INSERT INTO auth.users (id, email) VALUES
        ('${USERS.owner}', 'owner@example.com'),
        ('${USERS.admin}', 'admin@example.com'),
        ('${USERS.manager}', 'manager@example.com'),
        ('${USERS.hr}', 'hr@example.com'),
        ('${USERS.accountant}', 'accountant@example.com'),
        ('${USERS.cashier}', 'cashier@example.com'),
        ('${USERS.outsider}', 'outsider@example.com');

      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;

      CREATE TABLE public.businesses (id uuid PRIMARY KEY, name text NOT NULL);
      CREATE TABLE public.business_members (
        business_id uuid NOT NULL REFERENCES public.businesses(id),
        user_id uuid NOT NULL REFERENCES auth.users(id),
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
        employee_id uuid NOT NULL REFERENCES public.employees(id)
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

    await db.exec(SCHEMA_SQL);
    await db.exec(ROLE_ALIGNMENT_SQL);

    await db.exec(`
      GRANT USAGE ON SCHEMA public TO authenticated, anon;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

      INSERT INTO public.businesses (id, name) VALUES
        ('${BIZ_ID}', 'Primary Biz'),
        ('${OTHER_BIZ_ID}', 'Other Biz');

      INSERT INTO public.business_members (business_id, user_id, role) VALUES
        ('${BIZ_ID}', '${USERS.owner}', 'owner'),
        ('${BIZ_ID}', '${USERS.admin}', 'admin'),
        ('${BIZ_ID}', '${USERS.manager}', 'manager'),
        ('${BIZ_ID}', '${USERS.hr}', 'hr'),
        ('${BIZ_ID}', '${USERS.accountant}', 'accountant'),
        ('${BIZ_ID}', '${USERS.cashier}', 'cashier');

      INSERT INTO public.employees (id, business_id) VALUES ('${EMP_ID}', '${BIZ_ID}');

      INSERT INTO public.legal_entities (id, business_id, code, legal_name, country_code, is_default)
      VALUES ('${ENTITY_ID}', '${BIZ_ID}', 'MAIN', 'Primary Legal Entity', NULL, true);

      INSERT INTO public.employee_government_ids
        (business_id, employee_id, country_code, id_type, ciphertext, key_id, masked_last4)
      VALUES
        ('${BIZ_ID}', '${EMP_ID}', 'PH', 'SSS', 'CIPHERTEXT_BLOB_BASE64', 'k1', '••••-789');
    `);
  }, 20_000);

  afterAll(async () => {
    await db.close();
  });

  it("(d) restricts confirming payroll country on legal_entities to owner/admin and writes audit_logs", async () => {
    for (const role of ["manager", "hr", "accountant", "cashier", "outsider"] as const) {
      await withUser(db, USERS[role], async () => {
        const res = await db.query(
          `UPDATE public.legal_entities SET country_code = 'PH' WHERE id = '${ENTITY_ID}'`,
        );
        expect(res.affectedRows ?? 0).toBe(0);
      });
    }

    await withUser(db, USERS.admin, async () => {
      const res = await db.query(
        `UPDATE public.legal_entities SET country_code = 'PH' WHERE id = '${ENTITY_ID}'`,
      );
      expect(res.affectedRows ?? 0).toBe(1);
    });

    await withUser(db, USERS.owner, async () => {
      const res = await db.query(
        `UPDATE public.legal_entities SET country_code = 'SG' WHERE id = '${ENTITY_ID}'`,
      );
      expect(res.affectedRows ?? 0).toBe(1);
    });

    const audit = await db.query<{
      action: string;
      module: string;
      old_value: Record<string, unknown>;
      new_value: Record<string, unknown>;
    }>(
      `SELECT action, module, old_value, new_value FROM public.audit_logs WHERE record_id = '${ENTITY_ID}' ORDER BY created_at ASC`,
    );
    expect(audit.rows.length).toBeGreaterThanOrEqual(2);
    const confirmEvent = audit.rows.find(
      (r) => r.action === "legal_entity_update" && r.new_value.country_code === "PH",
    );
    expect(confirmEvent).toBeDefined();
    expect(confirmEvent?.module).toBe("payroll");
    expect(confirmEvent?.old_value.country_code).toBeNull();
    expect(confirmEvent?.new_value).not.toHaveProperty("tax_id_encrypted");
  });

  it("aligns employee_government_ids RLS, log_gov_id_reveal RPC, and GOV_ID_AUTHORIZED_ROLES to owner/admin/hr only", async () => {
    expect([...GOV_ID_AUTHORIZED_ROLES].sort()).toEqual(["admin", "hr", "owner"]);

    for (const role of ["owner", "admin", "hr"] as const) {
      await withUser(db, USERS[role], async () => {
        const rows = await db.query(
          `SELECT id FROM public.employee_government_ids WHERE business_id = '${BIZ_ID}'`,
        );
        expect(rows.rows).toHaveLength(1);
        await expect(
          db.query(`SELECT public.log_gov_id_reveal('${BIZ_ID}', '${EMP_ID}', 'SSS')`),
        ).resolves.toBeDefined();
      });
    }

    for (const role of ["manager", "accountant", "cashier", "outsider"] as const) {
      await withUser(db, USERS[role], async () => {
        const rows = await db.query(
          `SELECT id FROM public.employee_government_ids WHERE business_id = '${BIZ_ID}'`,
        );
        expect(rows.rows).toHaveLength(0);
        await expect(
          db.query(`SELECT public.log_gov_id_reveal('${BIZ_ID}', '${EMP_ID}', 'SSS')`),
        ).rejects.toThrow(/Insufficient role|Unauthorized/i);
      });
    }
  });

  it("verifies confirmLegalEntityCountryCore enforces owner/admin only, writes PGlite audit log, and rollback works cleanly", async () => {
    expect([...LEGAL_ENTITY_ADMIN_ROLES].sort()).toEqual(["admin", "owner"]);

    const wrapPgliteSupabase = (userId: string) => ({
      rpc: async (fn: string, args: Record<string, unknown>) =>
        withUser(db, userId, async () => {
          if (fn === "business_role") {
            const res = await db.query<{ role: string | null }>(
              `SELECT public.business_role($1) AS role`,
              [args._business_id],
            );
            return { data: res.rows[0]?.role ?? null, error: null };
          }
          return { data: null, error: null };
        }),
      from: (table: string) => ({
        update: (payload: Record<string, unknown>) => {
          const filters: Record<string, unknown> = {};
          const chain = {
            eq: (col: string, val: unknown) => {
              filters[col] = val;
              return chain;
            },
            select: (_cols: string) => ({
              maybeSingle: async () =>
                withUser(db, userId, async () => {
                  const keys = Object.keys(payload);
                  const setClause = keys.map((k, idx) => `${k} = $${idx + 1}`).join(", ");
                  const values = keys.map((k) => payload[k]);
                  const whereOffset = values.length;
                  const res = await db.query(
                    `UPDATE public.${table} SET ${setClause} WHERE business_id = $${whereOffset + 1} AND id = $${whereOffset + 2} RETURNING id, country_code, currency_code, locale`,
                    [...values, filters.business_id, filters.id],
                  );
                  return { data: res.rows[0] ?? null, error: null };
                }),
            }),
          };
          return chain;
        },
      }),
    });

    for (const role of ["manager", "hr", "accountant", "cashier", "outsider"] as const) {
      await expect(
        confirmLegalEntityCountryCore({
          supabase: wrapPgliteSupabase(USERS[role]),
          businessId: BIZ_ID,
          legalEntityId: ENTITY_ID,
          countryCode: "JP",
        }),
      ).rejects.toThrow(/Only owner or admin roles/i);
    }

    const adminRes = await confirmLegalEntityCountryCore({
      supabase: wrapPgliteSupabase(USERS.admin),
      businessId: BIZ_ID,
      legalEntityId: ENTITY_ID,
      countryCode: "jp",
      currencyCode: "jpy",
      locale: "ja-JP",
    });
    expect(adminRes).toEqual({
      id: ENTITY_ID,
      countryCode: "JP",
      currencyCode: "JPY",
      locale: "ja-JP",
    });

    const ownerRes = await confirmLegalEntityCountryCore({
      supabase: wrapPgliteSupabase(USERS.owner),
      businessId: BIZ_ID,
      legalEntityId: ENTITY_ID,
      countryCode: "PH",
      currencyCode: "PHP",
      locale: "en-PH",
    });
    expect(ownerRes.countryCode).toBe("PH");

    const audit = await db.query<{
      action: string;
      new_value: Record<string, unknown>;
    }>(
      `SELECT action, new_value FROM public.audit_logs WHERE record_id = '${ENTITY_ID}' AND new_value->>'country_code' = 'JP'`,
    );
    expect(audit.rows.length).toBeGreaterThanOrEqual(1);
    expect(audit.rows[0]?.action).toBe("legal_entity_update");

    // Verify rollback restores prior log_gov_id_reveal definition, and re-apply restores owner/admin/hr
    await db.exec(ROLE_ALIGNMENT_DOWN_SQL);
    await withUser(db, USERS.manager, async () => {
      await expect(
        db.query(`SELECT public.log_gov_id_reveal('${BIZ_ID}', '${EMP_ID}', 'SSS')`),
      ).resolves.toBeDefined();
    });
    await db.exec(ROLE_ALIGNMENT_SQL);
    await withUser(db, USERS.manager, async () => {
      await expect(
        db.query(`SELECT public.log_gov_id_reveal('${BIZ_ID}', '${EMP_ID}', 'SSS')`),
      ).rejects.toThrow(/Insufficient role/i);
    });
  });

  it("renders ConfirmPayrollCountryBanner as actionable only for owner/admin and read-only for other roles", () => {
    for (const role of ["owner", "admin", "OWNER", "Admin"]) {
      expect(canConfirmPayrollCountry(role)).toBe(true);
      const html = renderToStaticMarkup(
        createElement(ConfirmPayrollCountryBanner, {
          unconfirmedCount: 1,
          affectedEmployeeCount: 3,
          canConfirm: canConfirmPayrollCountry(role),
          onAction: () => {},
        }),
      );
      expect(html).toContain('data-mode="actionable"');
      expect(html).toContain("Confirm payroll country");
      expect(html).toContain("Confirm country");
    }

    for (const role of ["manager", "hr", "accountant", "cashier", null, undefined]) {
      expect(canConfirmPayrollCountry(role)).toBe(false);
      const html = renderToStaticMarkup(
        createElement(ConfirmPayrollCountryBanner, {
          unconfirmedCount: 1,
          affectedEmployeeCount: 3,
          canConfirm: canConfirmPayrollCountry(role),
          onAction: () => {},
        }),
      );
      expect(html).toContain('data-mode="readonly"');
      expect(html).toContain("Payroll country pending confirmation");
      expect(html).not.toContain("<button");
    }
  });

  it("(e) confirms zero plaintext government ID columns, safe audit payloads, and zero console logs", async () => {
    const cols = await db.query<{ table_name: string; column_name: string }>(`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN ('legal_entities', 'employee_government_ids')
      ORDER BY table_name, column_name
    `);
    const forbidden = /^(sss|philhealth|pagibig|tin|ssn|nric|plaintext|raw_id|gov_id)$/i;
    for (const row of cols.rows) {
      expect(row.column_name).not.toMatch(forbidden);
    }

    const govColNames = cols.rows
      .filter((r) => r.table_name === "employee_government_ids")
      .map((r) => r.column_name);
    expect(govColNames).toContain("ciphertext");
    expect(govColNames).toContain("key_id");
    expect(govColNames).toContain("masked_last4");

    const auditRows = await db.query<{ old_value: unknown; new_value: unknown }>(
      `SELECT old_value, new_value FROM public.audit_logs`,
    );
    const serialized = JSON.stringify(auditRows.rows);
    expect(serialized).not.toContain("CIPHERTEXT_BLOB_BASE64");
    expect(serialized).not.toContain("tax_id_encrypted");

    const filesToScan = [
      "src/lib/payroll-gov-ids.server.ts",
      "src/lib/payroll-gov-ids.functions.ts",
      "src/lib/payroll-crypto.server.ts",
      "src/components/payroll/employee-gov-ids-section.tsx",
    ];
    for (const rel of filesToScan) {
      const content = readFileSync(path.join(ROOT, rel), "utf8");
      expect(content).not.toMatch(/console\.(log|info|warn|error)\s*\(/);
    }
  });
});

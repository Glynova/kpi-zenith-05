import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

import {
  clearPendingBirFinalizationsForTest,
  drainPendingBirFinalizations,
  enqueuePendingBirFinalization,
  listPendingBirFinalizations,
} from "./pos-queue";
import {
  buildA4SalesInvoiceHtml,
  buildBirEJournalCsv,
  buildBirSalesInvoiceGmailPayload,
  buildBirSalesSummaryCsv,
  buildThermalSalesInvoiceHtml,
  canShareOrEmailBirDocument,
  canVoidBirDocument,
  computeBirRetryBackoffMs,
  computeDueDate,
  computeUnifiedDocumentTotals,
  formatDocumentNumber,
  formatPaymentReference,
  isAlreadyVoidedBirDocument,
  isMissingUnifiedBirRpcError,
  isMissingUnifiedBirSchemaError,
  PENDING_INVOICE_LABEL,
  requiresCustomerForPosSale,
  type UnifiedSalesDocument,
} from "./unified-sales";

const MIGRATION_SQL = readFileSync(
  path.join(
    process.cwd(),
    "supabase/migrations/20261221000200_unified_sales_pos_invoicing_bir.sql",
  ),
  "utf8",
);
const FINALIZER_MIGRATION_SQL = readFileSync(
  path.join(
    process.cwd(),
    "supabase/migrations/20261221000300_pos_bir_finalization_and_void_reversal.sql",
  ),
  "utf8",
);
const IDEMPOTENCY_MIGRATION_SQL = readFileSync(
  path.join(process.cwd(), "supabase/migrations/20261221000400_bir_idempotency_and_void_guard.sql"),
  "utf8",
);
const ROLLBACK_SQL = readFileSync(
  path.join(
    process.cwd(),
    "supabase/migrations/rollbacks/20261221000200_unified_sales_pos_invoicing_bir.down.sql",
  ),
  "utf8",
);
const FINALIZER_ROLLBACK_SQL = readFileSync(
  path.join(
    process.cwd(),
    "supabase/migrations/rollbacks/20261221000300_pos_bir_finalization_and_void_reversal.down.sql",
  ),
  "utf8",
);
const IDEMPOTENCY_ROLLBACK_SQL = readFileSync(
  path.join(
    process.cwd(),
    "supabase/migrations/rollbacks/20261221000400_bir_idempotency_and_void_guard.down.sql",
  ),
  "utf8",
);

const BIZ_ID = "00000000-0000-4000-8000-000000000101";
const USER_ID = "00000000-0000-4000-8000-000000000202";
const PROD_ID = "00000000-0000-4000-8000-000000000303";
const CUST_ID = "00000000-0000-4000-8000-000000000404";

async function setupDb(): Promise<PGlite> {
  const db = await PGlite.create();
  await db.exec(`
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE service_role NOLOGIN;

    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT '${USER_ID}'::uuid;
    $$;

    CREATE TABLE public.businesses (
      id uuid PRIMARY KEY,
      name text NOT NULL
    );
    CREATE TABLE public.customers (
      id uuid PRIMARY KEY,
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      name text NOT NULL
    );
    CREATE TABLE public.products (
      id uuid PRIMARY KEY,
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      name text NOT NULL,
      stock numeric(14,3) NOT NULL DEFAULT 100
    );
    CREATE TABLE public.inventory_movements (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      product_id uuid NOT NULL REFERENCES public.products(id),
      type text NOT NULL,
      quantity numeric(14,3) NOT NULL,
      unit_cost numeric(14,2) NOT NULL DEFAULT 0,
      reference text,
      reference_type text,
      reference_id uuid,
      notes text,
      created_by uuid,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE OR REPLACE FUNCTION public.apply_inventory_movement() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      UPDATE public.products
        SET stock = stock + CASE WHEN NEW.type IN ('stock_in','return_in','adjustment_in','transfer_in')
          THEN NEW.quantity ELSE -NEW.quantity END
      WHERE id = NEW.product_id;
      RETURN NEW;
    END; $$;
    CREATE TRIGGER on_inventory_movement AFTER INSERT ON public.inventory_movements
      FOR EACH ROW EXECUTE FUNCTION public.apply_inventory_movement();

    CREATE TABLE public.sales (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      customer_id uuid REFERENCES public.customers(id),
      sale_number text NOT NULL,
      sale_type text NOT NULL DEFAULT 'walk_in',
      status text NOT NULL DEFAULT 'completed',
      payment_method text NOT NULL DEFAULT 'cash',
      payment_status text NOT NULL DEFAULT 'paid',
      sale_date date NOT NULL DEFAULT CURRENT_DATE,
      subtotal numeric(14,2) NOT NULL DEFAULT 0,
      discount numeric(14,2) NOT NULL DEFAULT 0,
      tax numeric(14,2) NOT NULL DEFAULT 0,
      total numeric(14,2) NOT NULL DEFAULT 0,
      paid numeric(14,2) NOT NULL DEFAULT 0,
      notes text,
      created_by uuid,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.sale_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      sale_id uuid NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
      product_id uuid REFERENCES public.products(id),
      product_name text,
      quantity numeric(14,3) NOT NULL DEFAULT 1,
      unit_price numeric(14,2) NOT NULL DEFAULT 0,
      total numeric(14,2) NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.sale_payments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      sale_id uuid NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
      method text NOT NULL DEFAULT 'cash',
      amount numeric NOT NULL,
      tendered numeric,
      change_given numeric NOT NULL DEFAULT 0,
      notes text,
      paid_at timestamptz NOT NULL DEFAULT now(),
      created_by uuid,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.chart_of_accounts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      code text NOT NULL,
      name text NOT NULL,
      account_type text NOT NULL,
      normal_balance text NOT NULL,
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (business_id, code)
    );
    CREATE TABLE public.journal_entries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      entry_number text NOT NULL,
      reference_type text,
      reference_id uuid,
      entry_date date NOT NULL DEFAULT CURRENT_DATE,
      description text,
      status text NOT NULL DEFAULT 'posted',
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (business_id, entry_number)
    );
    CREATE TABLE public.general_ledger_lines (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      journal_entry_id uuid NOT NULL REFERENCES public.journal_entries(id) ON DELETE CASCADE,
      account_id uuid NOT NULL REFERENCES public.chart_of_accounts(id),
      debit numeric(14,2) NOT NULL DEFAULT 0,
      credit numeric(14,2) NOT NULL DEFAULT 0,
      memo text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.audit_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      user_id uuid,
      action text NOT NULL,
      module text NOT NULL,
      record_id text,
      old_value jsonb,
      new_value jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE OR REPLACE FUNCTION public.is_business_member(_business_id uuid)
    RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT _business_id = '${BIZ_ID}'::uuid; $$;
    CREATE OR REPLACE FUNCTION public.business_role(_business_id uuid)
    RETURNS text LANGUAGE sql STABLE AS $$ SELECT 'owner'; $$;

    INSERT INTO public.businesses (id, name) VALUES ('${BIZ_ID}', 'Sample PH Store');
    INSERT INTO public.customers (id, business_id, name) VALUES ('${CUST_ID}', '${BIZ_ID}', 'Acme Corp');
    INSERT INTO public.products (id, business_id, name, stock) VALUES ('${PROD_ID}', '${BIZ_ID}', 'Coffee Beans 1kg', 100);
  `);

  await db.exec(MIGRATION_SQL);
  await db.exec(FINALIZER_MIGRATION_SQL);
  await db.exec(IDEMPOTENCY_MIGRATION_SQL);
  return db;
}

describe("Unified Sales, POS & Invoicing (BIR EOPT)", () => {
  it("computes VATable, VAT-Exempt, Zero-Rated, and EWT breakdowns accurately", () => {
    const totals = computeUnifiedDocumentTotals({
      isVatRegistered: true,
      ewtRate: 0.02,
      lines: [
        { description: "Service A", quantity: 1, unitPrice: 1120, taxType: "VATABLE" },
        { description: "Book B", quantity: 1, unitPrice: 200, taxType: "VAT_EXEMPT" },
        { description: "Export C", quantity: 1, unitPrice: 300, taxType: "ZERO_RATED" },
      ],
    });

    expect(totals.subtotal).toBe(1620);
    expect(totals.vatableSales).toBe(1000);
    expect(totals.vatAmount).toBe(120);
    expect(totals.vatExemptSales).toBe(200);
    expect(totals.zeroRatedSales).toBe(300);
    // EWT base = net of VAT = 1000 + 200 + 300 = 1500; 2% = 30
    expect(totals.ewtAmount).toBe(30);
    expect(totals.netPayable).toBe(1590);

    const nonVat = computeUnifiedDocumentTotals({
      isVatRegistered: false,
      lines: [{ description: "Goods", quantity: 2, unitPrice: 500, taxType: "VATABLE" }],
    });
    expect(nonVat.vatAmount).toBe(0);
    expect(nonVat.vatExemptSales).toBe(1000);
  });

  it("enforces ₱1,000 customer rule, due dates, formatting, and formula-safe CSV", () => {
    expect(requiresCustomerForPosSale({ totalAmount: 999.99 })).toBe(false);
    expect(requiresCustomerForPosSale({ totalAmount: 1000 })).toBe(true);
    expect(requiresCustomerForPosSale({ totalAmount: 200, wantsTinOnInvoice: true })).toBe(true);
    expect(
      requiresCustomerForPosSale({ totalAmount: 2000, customerRegisteredName: "Acme Corp" }),
    ).toBe(false);

    expect(formatDocumentNumber("POS01-SI-", 7)).toBe("POS01-SI-000007");
    expect(formatPaymentReference(42)).toBe("PAY-000042");
    expect(PENDING_INVOICE_LABEL).toBe("Pending Invoice No.");
    expect(isMissingUnifiedBirRpcError(new Error("Could not find the function public.foo"))).toBe(
      true,
    );
    expect(isMissingUnifiedBirRpcError(new Error("Network timeout"))).toBe(false);
    expect(
      isMissingUnifiedBirSchemaError(
        new Error("Could not find the table 'public.document_series' in the schema cache"),
      ),
    ).toBe(true);
    expect(isMissingUnifiedBirSchemaError({ code: "PGRST205", message: "missing" })).toBe(true);
    expect(isMissingUnifiedBirSchemaError({ code: "42P01", message: "relation missing" })).toBe(
      true,
    );
    expect(
      isMissingUnifiedBirSchemaError(new Error("Could not find the function public.foo")),
    ).toBe(true);
    expect(isMissingUnifiedBirSchemaError(new Error("Network timeout"))).toBe(false);
    expect(computeDueDate("2026-12-01", "NET_15")).toBe("2026-12-16");
    expect(computeDueDate("2026-12-01", "NET_30")).toBe("2026-12-31");

    const sampleDoc: UnifiedSalesDocument = {
      id: "doc-1",
      business_id: BIZ_ID,
      document_number: "INV-SI-000001",
      channel: "INVOICING",
      status: "PARTIAL",
      customer_id: CUST_ID,
      customer_registered_name: "=SUM(A1:A2)",
      customer_tin: "123-456-789-000",
      customer_address: "Makati City",
      customer_business_style: "Trading",
      issue_date: "2026-12-21",
      due_date: "2027-01-05",
      payment_terms: "NET_15",
      subtotal: 1120,
      discount: 0,
      vatable_sales: 1000,
      vat_exempt_sales: 0,
      zero_rated_sales: 0,
      vat_amount: 120,
      ewt_rate: 0.02,
      ewt_amount: 20,
      total_amount: 1120,
      amount_paid: 500,
      balance_due: 620,
      void_reason: null,
      voided_at: null,
      reprint_count: 1,
      notes: null,
      items: [
        {
          product_id: PROD_ID,
          description: "Coffee Beans",
          quantity: 1,
          unit_price: 1120,
          tax_type: "VATABLE",
          line_total: 1120,
        },
      ],
      payments: [
        {
          id: "pay-1",
          payment_reference_no: "PAY-000001",
          sales_document_id: "doc-1",
          payment_date: "2026-12-21",
          payment_method: "BANK_TRANSFER",
          amount_tendered: 500,
          change_amount: 0,
          amount_applied: 500,
          ewt_withheld_amount: 0,
          ewt_certificate_no: null,
          notes: null,
        },
      ],
    };

    const csv = buildBirSalesSummaryCsv([sampleDoc]);
    expect(csv).toContain(`"'=SUM(A1:A2)"`);
    const eCsv = buildBirEJournalCsv([
      {
        id: "log-1",
        business_id: BIZ_ID,
        user_id: USER_ID,
        action: "ISSUE_INVOICE",
        document_number: "INV-SI-000001",
        payload_snapshot: { note: "+malicious" },
        created_at: "2026-12-21T00:00:00Z",
      },
    ]);
    expect(eCsv).toContain("ISSUE_INVOICE");

    const thermal = buildThermalSalesInvoiceHtml(sampleDoc, {
      businessName: "Sample PH Store",
      vatRegTin: "000-111-222-000",
      permitNo: "PTU-2026-001",
    });
    expect(thermal).toContain("SALES INVOICE");
    expect(thermal).toContain("REPRINT");
    expect(thermal).toContain("V");

    const a4 = buildA4SalesInvoiceHtml(sampleDoc, {
      businessName: "Sample PH Store",
      vatRegTin: "000-111-222-000",
      permitNo: "CAS-2026-001",
    });
    expect(a4).toContain("SALES INVOICE");
    expect(a4).toContain("PAY-000001");
    expect(a4).toContain("REPRINT");

    const nullTermsDoc = {
      ...sampleDoc,
      payment_terms: null as unknown as string,
      payments: [
        {
          ...sampleDoc.payments![0],
          payment_method: null as unknown as UnifiedSalesDocument["payments"] extends
            | (infer P)[]
            | undefined
            ? P extends { payment_method: infer M }
              ? M
              : never
            : never,
        },
      ],
    };
    const nullTermsA4 = buildA4SalesInvoiceHtml(nullTermsDoc, {
      businessName: "Sample PH Store",
      vatRegTin: "000-111-222-000",
      permitNo: "CAS-2026-001",
    });
    expect(nullTermsA4).toContain("Due on Receipt");
    expect(nullTermsA4).toContain("SALES INVOICE");
  });

  it("runs atomic POS sale, B2B Draft->Issue->Partial/Full Payment, Void reversal, Reprint, Immutability, and Rollback on PGlite", async () => {
    const db = await setupDb();
    try {
      // 1. Flow A: Atomic POS Sale (deducts stock, assigns POS01-SI-000001, balanced GL, E-Journal)
      const posRes = await db.query<{ res: Record<string, unknown> }>(
        `SELECT public.complete_pos_sale($1::jsonb) AS res`,
        [
          JSON.stringify({
            business_id: BIZ_ID,
            payment_method: "CASH",
            issue_date: "2026-12-21",
            subtotal: 560,
            discount: 0,
            vatable_sales: 500,
            vat_exempt_sales: 0,
            zero_rated_sales: 0,
            vat_amount: 60,
            total_amount: 560,
            amount_tendered: 1000,
            items: [
              {
                product_id: PROD_ID,
                description: "Coffee Beans 1kg",
                quantity: 2,
                unit_price: 280,
                tax_type: "VATABLE",
                line_total: 560,
              },
            ],
          }),
        ],
      );
      expect(posRes.rows[0].res.document_number).toBe("POS01-SI-000001");
      expect(posRes.rows[0].res.payment_reference_no).toBe("PAY-000001");
      expect(Number(posRes.rows[0].res.change_amount)).toBe(440);

      // Stock deducted: 100 - 2 = 98
      const stockAfterPos = await db.query<{ stock: string }>(
        `SELECT stock FROM public.products WHERE id = $1`,
        [PROD_ID],
      );
      expect(Number(stockAfterPos.rows[0].stock)).toBe(98);

      // 2. POS >= 1,000 without customer rejected
      await expect(
        db.query(`SELECT public.complete_pos_sale($1::jsonb)`, [
          JSON.stringify({
            business_id: BIZ_ID,
            payment_method: "CASH",
            vatable_sales: 1000,
            vat_amount: 120,
            total_amount: 1120,
            amount_tendered: 1200,
            items: [],
          }),
        ]),
      ).rejects.toThrow(/1,000 PHP/);

      // 3. Flow B: Draft saves with NO document number, NO stock change, NO GL entry
      const draftRes = await db.query<{ res: { sales_document_id: string } }>(
        `SELECT public.save_sales_invoice_draft($1::jsonb) AS res`,
        [
          JSON.stringify({
            business_id: BIZ_ID,
            customer_id: CUST_ID,
            customer_registered_name: "Acme Corp",
            customer_tin: "123-456-789-000",
            customer_address: "Makati City",
            customer_business_style: "Services",
            issue_date: "2026-12-21",
            due_date: "2027-01-05",
            payment_terms: "NET_15",
            subtotal: 2240,
            discount: 0,
            vatable_sales: 2000,
            vat_exempt_sales: 0,
            zero_rated_sales: 0,
            vat_amount: 240,
            ewt_rate: 0.02,
            ewt_amount: 40,
            total_amount: 2240,
            items: [
              {
                product_id: PROD_ID,
                description: "Coffee Beans 1kg",
                quantity: 8,
                unit_price: 280,
                tax_type: "VATABLE",
                line_total: 2240,
              },
            ],
          }),
        ],
      );
      const draftId = draftRes.rows[0].res.sales_document_id;
      const stockAfterDraft = await db.query<{ stock: string }>(
        `SELECT stock FROM public.products WHERE id = $1`,
        [PROD_ID],
      );
      expect(Number(stockAfterDraft.rows[0].stock)).toBe(98);

      // 4. Issue invoice -> assigns INV-SI-000001, deducts 8 (98 -> 90), status UNPAID
      const issued = await db.query<{ res: { document_number: string; status: string } }>(
        `SELECT public.issue_sales_invoice($1) AS res`,
        [draftId],
      );
      expect(issued.rows[0].res.document_number).toBe("INV-SI-000001");
      expect(issued.rows[0].res.status).toBe("UNPAID");
      const stockAfterIssue = await db.query<{ stock: string }>(
        `SELECT stock FROM public.products WHERE id = $1`,
        [PROD_ID],
      );
      expect(Number(stockAfterIssue.rows[0].stock)).toBe(90);

      // 5. Partial payment (1,000 cash) -> keeps INV-SI-000001, status PARTIAL, balance 1240
      const p1 = await db.query<{
        res: { payment_reference_no: string; status: string; balance_due: number };
      }>(`SELECT public.record_document_payment($1::jsonb) AS res`, [
        JSON.stringify({
          sales_document_id: draftId,
          payment_method: "BANK_TRANSFER",
          payment_date: "2026-12-22",
          amount_applied: 1000,
          ewt_withheld_amount: 0,
        }),
      ]);
      expect(p1.rows[0].res.payment_reference_no).toBe("PAY-000002");
      expect(p1.rows[0].res.status).toBe("PARTIAL");
      expect(Number(p1.rows[0].res.balance_due)).toBe(1240);

      // 6. Final payment (1,200 + 40 Form 2307 EWT) -> status PAID, balance 0
      const p2 = await db.query<{
        res: { payment_reference_no: string; status: string; balance_due: number };
      }>(`SELECT public.record_document_payment($1::jsonb) AS res`, [
        JSON.stringify({
          sales_document_id: draftId,
          payment_method: "CHECK",
          payment_date: "2026-12-28",
          amount_applied: 1200,
          ewt_withheld_amount: 40,
          ewt_certificate_no: "2307-2026-999",
        }),
      ]);
      expect(p2.rows[0].res.payment_reference_no).toBe("PAY-000003");
      expect(p2.rows[0].res.status).toBe("PAID");
      expect(Number(p2.rows[0].res.balance_due)).toBe(0);

      // 7. Reprint increments reprint_count and logs REPRINT
      const reprint = await db.query<{ res: { reprint_count: number } }>(
        `SELECT public.log_document_reprint($1) AS res`,
        [draftId],
      );
      expect(reprint.rows[0].res.reprint_count).toBe(1);

      // 8. Immutability triggers block UPDATE/DELETE on finalized sales, sale_items, and audit_logs
      await expect(
        db.query(`UPDATE public.sales SET total_amount = 1 WHERE id = $1`, [draftId]),
      ).rejects.toThrow(/immutable/i);
      await expect(db.query(`DELETE FROM public.sales WHERE id = $1`, [draftId])).rejects.toThrow(
        /cannot be deleted/i,
      );
      await expect(
        db.query(`UPDATE public.audit_logs SET action = 'HACK' WHERE business_id = $1`, [BIZ_ID]),
      ).rejects.toThrow(/immutable/i);
      await expect(
        db.query(`DELETE FROM public.audit_logs WHERE business_id = $1`, [BIZ_ID]),
      ).rejects.toThrow(/immutable/i);

      // 9. Void restores inventory (90 -> 98), logs approved_by, blocks already-voided & unnumbered pending sales
      await expect(
        db.query(`SELECT public.void_sales_document($1, '', 'Owner')`, [draftId]),
      ).rejects.toThrow(/void reason/i);
      const voidRes = await db.query<{
        res: { status: string; approved_by: string; reversed_journal_count: number };
      }>(`SELECT public.void_sales_document($1, 'Wrong TIN entered', 'Maria Santos') AS res`, [
        draftId,
      ]);
      expect(voidRes.rows[0].res.status).toBe("VOID");
      expect(voidRes.rows[0].res.approved_by).toBe("Maria Santos");
      // 1 invoice JE + 2 payment/2307 JEs = 3 reversed journal entries
      expect(voidRes.rows[0].res.reversed_journal_count).toBe(3);

      const voidAudit = await db.query<{ payload_snapshot: { approved_by?: string } }>(
        `SELECT payload_snapshot FROM public.audit_logs WHERE action = 'VOID_INVOICE' AND document_number = 'INV-SI-000001' LIMIT 1`,
      );
      expect(voidAudit.rows[0].payload_snapshot.approved_by).toBe("Maria Santos");

      // Already-voided document cannot be re-voided
      await expect(
        db.query(`SELECT public.void_sales_document($1, 'Retry void', 'Owner')`, [draftId]),
      ).rejects.toThrow(/already voided/i);

      const stockAfterVoid = await db.query<{ stock: string }>(
        `SELECT stock FROM public.products WHERE id = $1`,
        [PROD_ID],
      );
      expect(Number(stockAfterVoid.rows[0].stock)).toBe(98);

      // Every GL account tied to the voided PAID invoice (including AR 1200, Bank 1020, CWT 1350, VAT 2100, Revenue 4000) nets to 0.00
      const voidAccountNet = await db.query<{ code: string; net: string }>(
        `SELECT coa.code, COALESCE(SUM(gll.debit - gll.credit), 0) AS net
           FROM public.general_ledger_lines gll
           JOIN public.journal_entries je ON je.id = gll.journal_entry_id
           JOIN public.chart_of_accounts coa ON coa.id = gll.account_id
           WHERE (je.reference_type = 'sales_document' AND je.reference_id = $1)
              OR (je.reference_type = 'void_sales_document' AND je.reference_id = $1)
              OR (je.reference_type = 'payment' AND je.reference_id IN (SELECT id FROM public.sale_payments WHERE sale_id = $1))
           GROUP BY coa.code
           ORDER BY coa.code`,
        [draftId],
      );
      expect(voidAccountNet.rows.length).toBeGreaterThanOrEqual(4);
      for (const row of voidAccountNet.rows) {
        expect(Math.abs(Number(row.net))).toBeLessThan(0.01);
      }

      // All journal entries are balanced (sum(debit) == sum(credit))
      const balanceCheck = await db.query<{ diff: string }>(
        `SELECT COALESCE(SUM(debit - credit), 0) AS diff FROM public.general_ledger_lines`,
      );
      expect(Math.abs(Number(balanceCheck.rows[0].diff))).toBeLessThan(0.01);

      // 10. Unified view exposes exact record with balance_due cleared
      const viewRow = await db.query<{
        document_number: string;
        status: string;
        void_reason: string;
        balance_due: string;
      }>(
        `SELECT document_number, status, void_reason, balance_due FROM public.sales_documents WHERE id = $1`,
        [draftId],
      );
      expect(viewRow.rows[0]).toEqual({
        document_number: "INV-SI-000001",
        status: "VOID",
        void_reason: "Wrong TIN entered",
        balance_due: "0.00",
      });

      // 11. Post-checkout idempotent finalize_pos_bir_document (pairs with live create_complete_pos_sale)
      const legacySaleId = "00000000-0000-4000-8000-000000000909";
      await db.query(
        `INSERT INTO public.sales (
           id, business_id, sale_number, document_number, channel,
           sale_type, status, payment_method, payment_status, document_status,
           sale_date, subtotal, discount, tax, total, paid
         ) VALUES (
           $1, $2, 'LOCAL-TMP-1', NULL, 'POS',
           'walk_in', 'completed', 'split', 'paid', 'PAID',
           '2026-12-21', 1120, 0, 120, 1120, 1120
         )`,
        [legacySaleId, BIZ_ID],
      );
      await db.query(
        `INSERT INTO public.sale_items (business_id, sale_id, product_id, product_name, quantity, unit_price, tax_type, total)
         VALUES ($1, $2, $3, 'Coffee Beans 1kg', 4, 280, 'VATABLE', 1120)`,
        [BIZ_ID, legacySaleId, PROD_ID],
      );
      await db.query(
        `INSERT INTO public.sale_payments (business_id, sale_id, method, amount, tendered, change_given)
         VALUES ($1, $2, 'cash', 500, 500, 0), ($1, $2, 'gcash', 620, 620, 0)`,
        [BIZ_ID, legacySaleId],
      );

      // Unnumbered pending sale cannot be officially voided (must be canceled locally before sync)
      const pendingSaleId = "00000000-0000-4000-8000-000000000910";
      await db.query(
        `INSERT INTO public.sales (
           id, business_id, sale_number, document_number, channel,
           sale_type, status, payment_method, payment_status, document_status,
           sale_date, subtotal, discount, tax, total, paid
         ) VALUES (
           $1, $2, 'LOCAL-PENDING-2', NULL, 'POS',
           'walk_in', 'completed', 'cash', 'paid', 'PAID',
           '2026-12-21', 100, 0, 0, 100, 100
         )`,
        [pendingSaleId, BIZ_ID],
      );
      await expect(
        db.query(`SELECT public.void_sales_document($1, 'Mistake', 'Owner')`, [pendingSaleId]),
      ).rejects.toThrow(/unnumbered or pending/i);

      // client_tx_id replay idempotency: finalizing with a different row sharing client_tx_id returns original document_number
      const fin1 = await db.query<{
        res: {
          document_number: string;
          status: string;
          already_finalized: boolean;
          idempotency_hit: boolean;
          payment_references: string[];
        };
      }>(
        `SELECT public.finalize_pos_bir_document($1, 'REG-01', 'Acme Corp', '123-456-789-000', 'Makati', 'Trading', 'tx-uuid-001') AS res`,
        [legacySaleId],
      );
      expect(fin1.rows[0].res.document_number).toBe("POS-REG01-SI-000001");
      expect(fin1.rows[0].res.status).toBe("PAID");
      expect(fin1.rows[0].res.already_finalized).toBe(false);
      expect(fin1.rows[0].res.idempotency_hit).toBe(false);
      expect(fin1.rows[0].res.payment_references).toEqual(["PAY-000004", "PAY-000005"]);

      // Re-running with the same client_tx_id on a retry row returns the already-minted invoice with idempotency_hit: true
      const finReplay = await db.query<{
        res: { document_number: string; already_finalized: boolean; idempotency_hit: boolean };
      }>(
        `SELECT public.finalize_pos_bir_document($1, 'REG-01', NULL, NULL, NULL, NULL, 'tx-uuid-001') AS res`,
        [pendingSaleId],
      );
      expect(finReplay.rows[0].res.document_number).toBe("POS-REG01-SI-000001");
      expect(finReplay.rows[0].res.already_finalized).toBe(true);
      expect(finReplay.rows[0].res.idempotency_hit).toBe(true);

      // Re-running on the finalized sale row itself is also idempotent (no new sequence number or duplicate GL)
      const fin2 = await db.query<{
        res: { document_number: string; already_finalized: boolean };
      }>(
        `SELECT public.finalize_pos_bir_document($1, 'REG-01', NULL, NULL, NULL, NULL, 'tx-uuid-other') AS res`,
        [legacySaleId],
      );
      expect(fin2.rows[0].res.document_number).toBe("POS-REG01-SI-000001");
      expect(fin2.rows[0].res.already_finalized).toBe(true);

      const finJeCount = await db.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM public.journal_entries WHERE reference_type = 'sales_document' AND reference_id = $1`,
        [legacySaleId],
      );
      expect(Number(finJeCount.rows[0].cnt)).toBe(1);

      // 12. Rollbacks run cleanly in strict reverse order
      await db.exec(IDEMPOTENCY_ROLLBACK_SQL);
      await db.exec(FINALIZER_ROLLBACK_SQL);
      await db.exec(ROLLBACK_SQL);
    } finally {
      await db.close();
    }
  });

  it("enforces FIFO order and exponential backoff on pending BIR finalization retry queue", async () => {
    clearPendingBirFinalizationsForTest(BIZ_ID);
    expect(computeBirRetryBackoffMs(0)).toBe(5_000);
    expect(computeBirRetryBackoffMs(1)).toBe(15_000);
    expect(computeBirRetryBackoffMs(2)).toBe(45_000);
    expect(computeBirRetryBackoffMs(3)).toBe(135_000);
    expect(computeBirRetryBackoffMs(4)).toBe(300_000);
    expect(computeBirRetryBackoffMs(10)).toBe(300_000);

    enqueuePendingBirFinalization({
      saleId: "sale-1",
      businessId: BIZ_ID,
      clientTxId: "tx-1",
      createdAt: "2026-12-21T08:00:00.000Z",
    });
    enqueuePendingBirFinalization({
      saleId: "sale-2",
      businessId: BIZ_ID,
      clientTxId: "tx-2",
      createdAt: "2026-12-21T08:01:00.000Z",
    });

    const seen: string[] = [];
    // Head fails -> must stop before sale-2 (strict FIFO)
    const r1 = await drainPendingBirFinalizations({
      businessId: BIZ_ID,
      nowMs: 1_000,
      finalize: async (rec) => {
        seen.push(rec.clientTxId);
        if (rec.saleId === "sale-1") throw new Error("timeout");
      },
    });
    expect(r1).toEqual({ finalized: 0, skippedBackoff: 0, failed: 1 });
    expect(seen).toEqual(["tx-1"]);

    // Within 5s backoff window -> head is skipped and sale-2 must NOT overtake it
    const r2 = await drainPendingBirFinalizations({
      businessId: BIZ_ID,
      nowMs: 4_000,
      finalize: async (rec) => {
        seen.push(rec.clientTxId);
      },
    });
    expect(r2).toEqual({ finalized: 0, skippedBackoff: 1, failed: 0 });
    expect(seen).toEqual(["tx-1"]);

    // ignoreBackoff forces FIFO retry immediately and drains both in order
    const r3 = await drainPendingBirFinalizations({
      businessId: BIZ_ID,
      nowMs: 4_500,
      ignoreBackoff: true,
      finalize: async (rec) => {
        seen.push(rec.clientTxId);
        return { document_number: `POS01-SI-${rec.saleId}` };
      },
    });
    expect(r3).toEqual({ finalized: 2, skippedBackoff: 0, failed: 0 });
    expect(seen).toEqual(["tx-1", "tx-1", "tx-2"]);
    expect(listPendingBirFinalizations(BIZ_ID)).toEqual([]);
  });

  it("gates BIR share/email and void helpers strictly to finalized numbered invoices", () => {
    const base: UnifiedSalesDocument = {
      id: "doc-gate",
      business_id: BIZ_ID,
      document_number: "INV-SI-000010",
      channel: "INVOICING",
      status: "PAID",
      customer_id: CUST_ID,
      customer_registered_name: "Acme Corp",
      customer_tin: "123-456-789-000",
      customer_address: "Makati",
      customer_business_style: "Trading",
      issue_date: "2026-12-21",
      due_date: "2026-12-21",
      payment_terms: "DUE_ON_RECEIPT",
      subtotal: 1120,
      discount: 0,
      vatable_sales: 1000,
      vat_exempt_sales: 0,
      zero_rated_sales: 0,
      vat_amount: 120,
      ewt_rate: 0,
      ewt_amount: 0,
      total_amount: 1120,
      amount_paid: 1120,
      balance_due: 0,
      void_reason: null,
      voided_at: null,
      reprint_count: 0,
      notes: null,
      items: [],
      payments: [],
    };

    expect(canShareOrEmailBirDocument(base)).toBe(true);
    expect(canVoidBirDocument(base)).toBe(true);
    expect(isAlreadyVoidedBirDocument(base)).toBe(false);

    const draftDoc: UnifiedSalesDocument = { ...base, status: "DRAFT", document_number: null };
    expect(canShareOrEmailBirDocument(draftDoc)).toBe(false);
    expect(canVoidBirDocument(draftDoc)).toBe(false);

    const pendingDoc: UnifiedSalesDocument = {
      ...base,
      status: "PAID",
      document_number: PENDING_INVOICE_LABEL,
    };
    expect(canShareOrEmailBirDocument(pendingDoc)).toBe(false);
    expect(canVoidBirDocument(pendingDoc)).toBe(false);

    const unnumberedDoc: UnifiedSalesDocument = { ...base, status: "PAID", document_number: null };
    expect(canShareOrEmailBirDocument(unnumberedDoc)).toBe(false);
    expect(canVoidBirDocument(unnumberedDoc)).toBe(false);

    const voidDoc: UnifiedSalesDocument = {
      ...base,
      status: "VOID",
      void_reason: "Entered wrong customer TIN",
    };
    expect(canShareOrEmailBirDocument(voidDoc)).toBe(true);
    expect(canVoidBirDocument(voidDoc)).toBe(false);
    expect(isAlreadyVoidedBirDocument(voidDoc)).toBe(true);

    const printProfile = {
      businessName: "Sample PH Store",
      registeredAddress: "Makati City",
      vatRegTin: "000-111-222-000",
      permitNo: "CAS-2026-001",
    };
    expect(() =>
      buildBirSalesInvoiceGmailPayload({
        doc: draftDoc,
        printProfile,
        recipientEmail: "buyer@acme.ph",
      }),
    ).toThrow(/finalized, numbered/i);
    expect(() =>
      buildBirSalesInvoiceGmailPayload({
        doc: pendingDoc,
        printProfile,
        recipientEmail: "buyer@acme.ph",
      }),
    ).toThrow(/finalized, numbered/i);

    const paidEmail = buildBirSalesInvoiceGmailPayload({
      doc: base,
      printProfile,
      recipientEmail: "buyer@acme.ph",
    });
    expect(paidEmail.to).toBe("buyer@acme.ph");
    expect(paidEmail.subject).toContain("INV-SI-000010");
    expect(paidEmail.bodyText).toContain("INV-SI-000010");
    expect(paidEmail.bodyHtml).toContain("SALES INVOICE");

    const voidEmail = buildBirSalesInvoiceGmailPayload({
      doc: voidDoc,
      printProfile,
      recipientEmail: "buyer@acme.ph",
    });
    expect(voidEmail.subject).toContain("[VOID]");
    expect(voidEmail.bodyText).toContain("Entered wrong customer TIN");
    expect(voidEmail.bodyHtml).toContain("VOID");
  });
});

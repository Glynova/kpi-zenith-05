import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const FORWARD_SQL_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/20261222000100_erp_doc_sequences_and_quote_conversion.sql",
);
const ROLLBACK_SQL_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/rollbacks/20261222000100_erp_doc_sequences_and_quote_conversion.down.sql",
);

const BIZ_ID = "11111111-1111-1111-1111-111111111111";
const CUST_ID = "22222222-2222-2222-2222-222222222222";
const PROD_A = "33333333-3333-3333-3333-333333333333";
const PROD_B = "44444444-4444-4444-4444-444444444444";
const QT_CLEAN = "55555555-5555-5555-5555-555555555555";
const QT_LEGACY = "66666666-6666-6666-6666-666666666666";

async function bootstrapDb() {
  const db = new PGlite();
  await db.exec(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated;
      END IF;
    END $$;

    CREATE TABLE public.businesses (
      id uuid PRIMARY KEY,
      name text NOT NULL
    );
    CREATE TABLE public.customers (
      id uuid PRIMARY KEY,
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      name text NOT NULL,
      tin text
    );
    CREATE TABLE public.products (
      id uuid PRIMARY KEY,
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      name text NOT NULL,
      stock numeric(14,3) NOT NULL DEFAULT 0,
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.inventory_movements (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      product_id uuid NOT NULL REFERENCES public.products(id),
      type text NOT NULL,
      quantity numeric(14,3) NOT NULL,
      unit_cost numeric(14,2) NOT NULL DEFAULT 0,
      reference text,
      notes text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE OR REPLACE FUNCTION public.apply_inventory_movement() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      UPDATE public.products
        SET stock = stock + CASE WHEN NEW.type IN ('stock_in','return_in','adjustment_in','transfer_in')
          THEN NEW.quantity ELSE -NEW.quantity END,
          updated_at = now()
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
      status text NOT NULL DEFAULT 'completed',
      payment_method text NOT NULL DEFAULT 'Cash',
      payment_status text NOT NULL DEFAULT 'paid',
      sale_date date NOT NULL DEFAULT current_date,
      total numeric(14,2) NOT NULL DEFAULT 0,
      tax numeric(14,2) NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.invoices (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid NOT NULL REFERENCES public.businesses(id),
      customer_id uuid REFERENCES public.customers(id),
      invoice_number text NOT NULL,
      status text NOT NULL DEFAULT 'unpaid',
      issue_date date NOT NULL DEFAULT current_date,
      due_date date,
      subtotal numeric(14,2) NOT NULL DEFAULT 0,
      discount numeric(14,2) NOT NULL DEFAULT 0,
      tax numeric(14,2) NOT NULL DEFAULT 0,
      total numeric(14,2) NOT NULL DEFAULT 0,
      paid numeric(14,2) NOT NULL DEFAULT 0,
      terms text,
      notes text,
      payment_method text,
      paid_at timestamptz,
      invoice_lines jsonb DEFAULT '[]'::jsonb,
      customer_name_snapshot text,
      customer_tin_snapshot text,
      show_estimated_cwt boolean DEFAULT false,
      estimated_cwt_atc text,
      estimated_cwt_rate numeric(8,4) DEFAULT 0,
      estimated_cwt_amount numeric(14,2) DEFAULT 0,
      vat_registered_snapshot boolean DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE public.doc_sequences (
      business_id uuid NOT NULL,
      prefix text NOT NULL,
      year integer NOT NULL,
      last_number integer NOT NULL DEFAULT 0,
      PRIMARY KEY (business_id, prefix, year)
    );

    CREATE OR REPLACE FUNCTION public.is_business_member(_business_id uuid)
    RETURNS boolean LANGUAGE sql AS $$
      SELECT _business_id = '${BIZ_ID}'::uuid;
    $$;

    CREATE OR REPLACE FUNCTION public.next_doc_number(_business_id uuid, _prefix text)
    RETURNS text LANGUAGE plpgsql AS $$
    DECLARE
      y integer := 2026;
      n integer;
    BEGIN
      INSERT INTO public.doc_sequences (business_id, prefix, year, last_number)
      VALUES (_business_id, _prefix, y, 1)
      ON CONFLICT (business_id, prefix, year)
      DO UPDATE SET last_number = public.doc_sequences.last_number + 1
      RETURNING last_number INTO n;
      RETURN _prefix || '-' || y || '-' || lpad(n::text, 6, '0');
    END; $$;

    INSERT INTO public.businesses (id, name) VALUES ('${BIZ_ID}', 'Daraven Test');
    INSERT INTO public.customers (id, business_id, name, tin)
      VALUES ('${CUST_ID}', '${BIZ_ID}', 'Acme Corp', '123-456-789-000');
    INSERT INTO public.products (id, business_id, name, stock) VALUES
      ('${PROD_A}', '${BIZ_ID}', 'Arabica Beans', 20),
      ('${PROD_B}', '${BIZ_ID}', 'Roast Syrup', 10);

    -- Clean accepted quotation (no prior stock deduction)
    INSERT INTO public.invoices (
      id, business_id, customer_id, invoice_number, status, issue_date,
      subtotal, total, paid, customer_name_snapshot, customer_tin_snapshot,
      invoice_lines
    ) VALUES (
      '${QT_CLEAN}', '${BIZ_ID}', '${CUST_ID}', 'QT-2026-000001', 'quotation', '2026-12-20',
      1120, 1120, 0, 'Acme Corp', '123-456-789-000',
      '[{"productId":"${PROD_A}","name":"Arabica Beans","qty":3,"price":300,"isCustom":false},{"name":"Delivery Fee","qty":1,"price":220,"isCustom":true}]'::jsonb
    );

    -- Legacy contaminated quotation (already paid + stock already deducted under QT-)
    INSERT INTO public.invoices (
      id, business_id, customer_id, invoice_number, status, issue_date,
      subtotal, total, paid, payment_method, paid_at, customer_name_snapshot,
      invoice_lines
    ) VALUES (
      '${QT_LEGACY}', '${BIZ_ID}', '${CUST_ID}', 'QT-2026-000002', 'paid', '2026-10-15',
      1500, 1500, 1500, 'Bank', '2026-10-15T10:00:00Z', 'Acme Corp',
      '[{"productId":"${PROD_B}","name":"Roast Syrup","qty":2,"price":750,"isCustom":false}]'::jsonb
    );
    INSERT INTO public.inventory_movements (business_id, product_id, type, quantity, reference, notes)
      VALUES ('${BIZ_ID}', '${PROD_B}', 'sale_out', 2, 'QT-2026-000002', 'Legacy deduction');
  `);

  return db;
}

describe("ERP doc sequences & quote conversion SQL migration", () => {
  it("applies cleanly, enforces POS{N}- sequences, converts QT->INV atomically, repairs legacy QT- without double deduction, excludes QT- from ledger view, and rolls back cleanly", async () => {
    const db = await bootstrapDb();
    try {
      const forwardSql = fs.readFileSync(FORWARD_SQL_PATH, "utf8");
      const rollbackSql = fs.readFileSync(ROLLBACK_SQL_PATH, "utf8");
      await db.exec(forwardSql);

      // 1. Per-register POS terminal sequences
      const p1a = await db.query<{ n: string }>(
        "SELECT public.next_pos_receipt_number($1, 1) AS n",
        [BIZ_ID],
      );
      const p1b = await db.query<{ n: string }>(
        "SELECT public.next_pos_receipt_number($1, 1) AS n",
        [BIZ_ID],
      );
      const p2a = await db.query<{ n: string }>(
        "SELECT public.next_pos_receipt_number($1, 2) AS n",
        [BIZ_ID],
      );
      expect(p1a.rows[0].n).toBe("POS1-000001");
      expect(p1b.rows[0].n).toBe("POS1-000002");
      expect(p2a.rows[0].n).toBe("POS2-000001");

      await db.query(
        `INSERT INTO public.sales (business_id, customer_id, sale_number, total, tax)
         VALUES ($1, $2, 'POS1-000001', 224, 24)`,
        [BIZ_ID, CUST_ID],
      );

      // 2. Atomic conversion QT-2026-000001 -> INV-2026-000001
      const convRes = await db.query<{ res: { invoice_id: string; invoice_number: string } }>(
        "SELECT public.convert_quotation_to_invoice($1, $2, 'unpaid', NULL) AS res",
        [BIZ_ID, QT_CLEAN],
      );
      expect(convRes.rows[0].res.invoice_number).toBe("INV-2026-000001");

      const prodAAfter = await db.query<{ stock: string }>(
        "SELECT stock FROM public.products WHERE id = $1",
        [PROD_A],
      );
      expect(Number(prodAAfter.rows[0].stock)).toBe(17); // 20 - 3 once

      const movsForInv1 = await db.query<{ reference: string; quantity: string }>(
        "SELECT reference, quantity FROM public.inventory_movements WHERE product_id = $1",
        [PROD_A],
      );
      expect(movsForInv1.rows).toHaveLength(1);
      expect(movsForInv1.rows[0].reference).toBe("INV-2026-000001");

      const qtCleanAfter = await db.query<{
        status: string;
        quotation_status: string;
        converted_invoice_number: string;
        paid: string;
      }>(
        "SELECT status, quotation_status, converted_invoice_number, paid FROM public.invoices WHERE id = $1",
        [QT_CLEAN],
      );
      expect(qtCleanAfter.rows[0]).toMatchObject({
        status: "quotation",
        quotation_status: "Invoiced",
        converted_invoice_number: "INV-2026-000001",
      });
      expect(Number(qtCleanAfter.rows[0].paid)).toBe(0);

      // Reject duplicate conversion
      await expect(
        db.query("SELECT public.convert_quotation_to_invoice($1, $2, 'paid', 'Cash')", [
          BIZ_ID,
          QT_CLEAN,
        ]),
      ).rejects.toThrow(/already been converted/i);

      // 3. Safe legacy repair QT-2026-000002 -> INV-2026-000002 (no double deduction!)
      const prodBBefore = await db.query<{ stock: string }>(
        "SELECT stock FROM public.products WHERE id = $1",
        [PROD_B],
      );
      expect(Number(prodBBefore.rows[0].stock)).toBe(8); // 10 - 2 from legacy deduction

      const repairRes = await db.query<{
        res: { invoice_number: string; movements_relinked: number };
      }>("SELECT public.repair_legacy_quotation_to_invoice($1, $2, NULL, NULL) AS res", [
        BIZ_ID,
        QT_LEGACY,
      ]);
      expect(repairRes.rows[0].res.invoice_number).toBe("INV-2026-000002");
      expect(repairRes.rows[0].res.movements_relinked).toBe(1);

      const prodBAfter = await db.query<{ stock: string }>(
        "SELECT stock FROM public.products WHERE id = $1",
        [PROD_B],
      );
      expect(Number(prodBAfter.rows[0].stock)).toBe(8); // STILL 8 — NO double deduction!

      const inv2Row = await db.query<{
        issue_date: Date | string;
        status: string;
        payment_method: string;
        paid: string;
        source_quotation_number: string;
      }>(
        "SELECT issue_date::text, status, payment_method, paid, source_quotation_number FROM public.invoices WHERE invoice_number = 'INV-2026-000002'",
      );
      expect(inv2Row.rows[0]).toMatchObject({
        issue_date: "2026-10-15",
        status: "paid",
        payment_method: "Bank",
        source_quotation_number: "QT-2026-000002",
      });
      expect(Number(inv2Row.rows[0].paid)).toBe(1500);

      const movB = await db.query<{ reference: string }>(
        "SELECT reference FROM public.inventory_movements WHERE product_id = $1",
        [PROD_B],
      );
      expect(movB.rows).toHaveLength(1);
      expect(movB.rows[0].reference).toBe("INV-2026-000002");

      const qtLegacyAfter = await db.query<{
        status: string;
        quotation_status: string;
        paid: string;
        payment_method: string | null;
      }>(
        "SELECT status, quotation_status, paid, payment_method FROM public.invoices WHERE id = $1",
        [QT_LEGACY],
      );
      expect(qtLegacyAfter.rows[0]).toMatchObject({
        status: "quotation",
        quotation_status: "Invoiced",
        payment_method: null,
      });
      expect(Number(qtLegacyAfter.rows[0].paid)).toBe(0);

      // 4. Unified Sales Ledger SQL view strictly excludes QT- rows
      const ledgerRows = await db.query<{ doc_number: string; channel: string }>(
        "SELECT doc_number, channel FROM public.unified_sales_ledger_v ORDER BY doc_number",
      );
      expect(ledgerRows.rows).toEqual([
        { doc_number: "INV-2026-000001", channel: "Invoice" },
        { doc_number: "INV-2026-000002", channel: "Invoice" },
        { doc_number: "POS1-000001", channel: "POS" },
      ]);

      // 5. Rollback cleanly removes added view, RPCs, table, and columns
      await db.exec(rollbackSql);
      const viewCheck = await db.query<{ cnt: string }>(
        "SELECT count(*)::text AS cnt FROM information_schema.views WHERE table_schema = 'public' AND table_name = 'unified_sales_ledger_v'",
      );
      expect(viewCheck.rows[0].cnt).toBe("0");
    } finally {
      await db.close();
    }
  });
});

import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const REPAIR_SQL_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/20261222000200_repair_inv_2026_000017_sequence_and_link.sql",
);
const ROLLBACK_SQL_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/rollbacks/20261222000200_repair_inv_2026_000017_sequence_and_link.down.sql",
);

const BIZ_ID = "11111111-1111-1111-1111-111111111111";
const QT_ID = "55555555-5555-5555-5555-555555555555";
const INV_16_ID = "66666666-6666-6666-6666-666666666666";
const INV_18_ID = "77777777-7777-7777-7777-777777777777";
const INV_17_COLLISION_ID = "88888888-8888-8888-8888-888888888888";

describe("INV-2026-000017 sequence & link repair migration", () => {
  it("realigns INV-2026-000018 -> INV-2026-000017, links QT-2026-000001, updates refs & counter, is idempotent, and rolls back cleanly", async () => {
    const db = new PGlite();
    await db.exec(`
      CREATE TABLE public.invoices (
        id uuid PRIMARY KEY,
        business_id uuid NOT NULL,
        invoice_number text NOT NULL,
        status text NOT NULL,
        terms text,
        converted_invoice_id uuid,
        converted_invoice_number text,
        updated_at timestamptz
      );
      CREATE TABLE public.inventory_movements (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        business_id uuid NOT NULL,
        reference text,
        notes text
      );
      CREATE TABLE public.document_tax_snapshots (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        business_id uuid NOT NULL,
        document_number text,
        inputs_json jsonb
      );
      CREATE TABLE public.doc_sequences (
        business_id uuid NOT NULL,
        prefix text NOT NULL,
        year integer NOT NULL,
        scope_type text NOT NULL DEFAULT 'business',
        scope_id uuid,
        last_number integer NOT NULL
      );

      INSERT INTO public.invoices (id, business_id, invoice_number, status, terms, converted_invoice_id, converted_invoice_number)
      VALUES
        ('${QT_ID}', '${BIZ_ID}', 'QT-2026-000001', 'quotation', '__DARAVEN_INV_V1__:{"v":1,"documentKind":"quotation","quotationStatus":"Invoiced","convertedInvoiceNumber":"INV-2026-000017"}', NULL, 'INV-2026-000017'),
        ('${INV_16_ID}', '${BIZ_ID}', 'INV-2026-000016', 'paid', NULL, NULL, NULL),
        ('${INV_18_ID}', '${BIZ_ID}', 'INV-2026-000018', 'unpaid', '__DARAVEN_INV_V1__:{"v":1,"documentKind":"invoice","sourceQuotationNumber":"QT-2026-000001"}', NULL, NULL);

      INSERT INTO public.inventory_movements (business_id, reference, notes)
      VALUES ('${BIZ_ID}', 'INV-2026-000018', 'Converted QT-2026-000001 to INV-2026-000018');

      INSERT INTO public.document_tax_snapshots (business_id, document_number, inputs_json)
      VALUES ('${BIZ_ID}', 'INV-2026-000018', '{"invoiceNumber":"INV-2026-000018"}'::jsonb);

      INSERT INTO public.doc_sequences (business_id, prefix, year, scope_type, scope_id, last_number)
      VALUES ('${BIZ_ID}', 'INV', 2026, 'business', NULL, 18);
    `);

    const repairSql = fs.readFileSync(REPAIR_SQL_PATH, "utf8");
    const rollbackSql = fs.readFileSync(ROLLBACK_SQL_PATH, "utf8");

    // Forward run
    await db.exec(repairSql);
    // Idempotent second run
    await db.exec(repairSql);

    const invRes = await db.query<{ id: string; invoice_number: string }>(
      "SELECT id, invoice_number FROM public.invoices WHERE id = $1",
      [INV_18_ID],
    );
    expect(invRes.rows[0].invoice_number).toBe("INV-2026-000017");

    const qtRes = await db.query<{
      terms: string;
      converted_invoice_id: string;
      converted_invoice_number: string;
    }>(
      "SELECT terms, converted_invoice_id, converted_invoice_number FROM public.invoices WHERE id = $1",
      [QT_ID],
    );
    expect(qtRes.rows[0].converted_invoice_id).toBe(INV_18_ID);
    expect(qtRes.rows[0].converted_invoice_number).toBe("INV-2026-000017");
    const parsedMeta = JSON.parse(qtRes.rows[0].terms.replace(/^__DARAVEN_INV_V1__:/, "")) as {
      convertedInvoiceNumber?: string;
      convertedInvoiceId?: string;
    };
    expect(parsedMeta.convertedInvoiceNumber).toBe("INV-2026-000017");
    expect(parsedMeta.convertedInvoiceId).toBe(INV_18_ID);

    const movRes = await db.query<{ reference: string }>(
      "SELECT reference FROM public.inventory_movements WHERE business_id = $1",
      [BIZ_ID],
    );
    expect(movRes.rows[0].reference).toBe("INV-2026-000017");

    const snapRes = await db.query<{
      document_number: string;
      inputs_json: { invoiceNumber: string };
    }>(
      "SELECT document_number, inputs_json FROM public.document_tax_snapshots WHERE business_id = $1",
      [BIZ_ID],
    );
    expect(snapRes.rows[0].document_number).toBe("INV-2026-000017");
    expect(snapRes.rows[0].inputs_json.invoiceNumber).toBe("INV-2026-000017");

    const seqRes = await db.query<{ last_number: number }>(
      "SELECT last_number FROM public.doc_sequences WHERE business_id = $1",
      [BIZ_ID],
    );
    expect(seqRes.rows[0].last_number).toBe(17);

    // Rollback
    await db.exec(rollbackSql);
    const reverted = await db.query<{ invoice_number: string }>(
      "SELECT invoice_number FROM public.invoices WHERE id = $1",
      [INV_18_ID],
    );
    expect(reverted.rows[0].invoice_number).toBe("INV-2026-000018");
    const seqReverted = await db.query<{ last_number: number }>(
      "SELECT last_number FROM public.doc_sequences WHERE business_id = $1",
      [BIZ_ID],
    );
    expect(seqReverted.rows[0].last_number).toBe(18);
  });

  it("skips renaming safely if INV-2026-000017 already exists and works on legacy schemas without converted_invoice_* columns", async () => {
    const db = new PGlite();
    await db.exec(`
      CREATE TABLE public.invoices (
        id uuid PRIMARY KEY,
        business_id uuid NOT NULL,
        invoice_number text NOT NULL,
        status text NOT NULL,
        terms text
      );
      INSERT INTO public.invoices (id, business_id, invoice_number, status, terms)
      VALUES
        ('${QT_ID}', '${BIZ_ID}', 'QT-2026-000001', 'quotation', '__DARAVEN_INV_V1__:{"v":1,"convertedInvoiceNumber":"INV-2026-000017"}'),
        ('${INV_17_COLLISION_ID}', '${BIZ_ID}', 'INV-2026-000017', 'paid', NULL),
        ('${INV_18_ID}', '${BIZ_ID}', 'INV-2026-000018', 'unpaid', '__DARAVEN_INV_V1__:{"v":1,"sourceQuotationNumber":"QT-2026-000001"}');
    `);

    const repairSql = fs.readFileSync(REPAIR_SQL_PATH, "utf8");
    await db.exec(repairSql);

    const inv18 = await db.query<{ invoice_number: string }>(
      "SELECT invoice_number FROM public.invoices WHERE id = $1",
      [INV_18_ID],
    );
    expect(inv18.rows[0].invoice_number).toBe("INV-2026-000018");
  });

  it("repairs legacy schemas without converted_invoice_* columns when no collision exists", async () => {
    const db = new PGlite();
    await db.exec(`
      CREATE TABLE public.invoices (
        id uuid PRIMARY KEY,
        business_id uuid NOT NULL,
        invoice_number text NOT NULL,
        status text NOT NULL,
        terms text
      );
      INSERT INTO public.invoices (id, business_id, invoice_number, status, terms)
      VALUES
        ('${QT_ID}', '${BIZ_ID}', 'QT-2026-000001', 'quotation', '__DARAVEN_INV_V1__:{"v":1,"convertedInvoiceNumber":"INV-2026-000017"}'),
        ('${INV_18_ID}', '${BIZ_ID}', 'INV-2026-000018', 'unpaid', '__DARAVEN_INV_V1__:{"v":1,"sourceQuotationNumber":"QT-2026-000001"}');
    `);

    const repairSql = fs.readFileSync(REPAIR_SQL_PATH, "utf8");
    await db.exec(repairSql);

    const inv = await db.query<{ invoice_number: string }>(
      "SELECT invoice_number FROM public.invoices WHERE id = $1",
      [INV_18_ID],
    );
    expect(inv.rows[0].invoice_number).toBe("INV-2026-000017");
  });
});

-- Rollback migration for 20261222000100_erp_doc_sequences_and_quote_conversion.sql

DROP VIEW IF EXISTS public.unified_sales_ledger_v;

DROP FUNCTION IF EXISTS public.repair_legacy_quotation_to_invoice(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.convert_quotation_to_invoice(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.next_pos_receipt_number(uuid, integer);

DROP TABLE IF EXISTS public.pos_terminal_sequences;

DROP INDEX IF EXISTS public.idx_invoices_converted_invoice;
DROP INDEX IF EXISTS public.idx_invoices_source_quotation;

ALTER TABLE public.invoices
  DROP COLUMN IF EXISTS converted_at,
  DROP COLUMN IF EXISTS converted_invoice_number,
  DROP COLUMN IF EXISTS converted_invoice_id,
  DROP COLUMN IF EXISTS source_quotation_number,
  DROP COLUMN IF EXISTS source_quotation_id,
  DROP COLUMN IF EXISTS accepted_at,
  DROP COLUMN IF EXISTS quotation_status;

-- Rollback for 20261221000200_unified_sales_pos_invoicing_bir.sql
-- Removes added RPCs, triggers, unified views, and series tables without dropping existing sales/audit history.

DROP FUNCTION IF EXISTS public.log_document_reprint(uuid);
DROP FUNCTION IF EXISTS public.void_sales_document(uuid, text);
DROP FUNCTION IF EXISTS public.record_document_payment(jsonb);
DROP FUNCTION IF EXISTS public.issue_sales_invoice(uuid);
DROP FUNCTION IF EXISTS public.save_sales_invoice_draft(jsonb);
DROP FUNCTION IF EXISTS public.complete_pos_sale(jsonb);
DROP FUNCTION IF EXISTS public.post_sales_journal_entry(uuid, text, uuid, date, text, jsonb);
DROP FUNCTION IF EXISTS public.next_payment_reference(uuid);
DROP FUNCTION IF EXISTS public.next_document_number(uuid, text, text);
DROP FUNCTION IF EXISTS public.ensure_default_bir_coa(uuid);

DROP TRIGGER IF EXISTS trg_guard_sale_items_finalized_immutable ON public.sale_items;
DROP FUNCTION IF EXISTS public.guard_sale_items_finalized_immutable();
DROP TRIGGER IF EXISTS trg_guard_sales_finalized_immutable ON public.sales;
DROP FUNCTION IF EXISTS public.guard_sales_finalized_immutable();
DROP TRIGGER IF EXISTS trg_guard_audit_logs_immutable ON public.audit_logs;
DROP FUNCTION IF EXISTS public.guard_audit_logs_immutable();

DROP VIEW IF EXISTS public.payments;
DROP VIEW IF EXISTS public.sales_document_items;
DROP VIEW IF EXISTS public.sales_documents;

DROP INDEX IF EXISTS public.audit_logs_bir_ejournal_idx;
DROP INDEX IF EXISTS public.sale_payments_business_ref_uniq;
DROP INDEX IF EXISTS public.sales_business_channel_status_idx;
DROP INDEX IF EXISTS public.sales_business_document_number_uniq;

ALTER TABLE public.audit_logs
  DROP COLUMN IF EXISTS payload_snapshot,
  DROP COLUMN IF EXISTS document_number;

ALTER TABLE public.sale_payments
  DROP COLUMN IF EXISTS ewt_certificate_no,
  DROP COLUMN IF EXISTS ewt_withheld_amount,
  DROP COLUMN IF EXISTS amount_applied,
  DROP COLUMN IF EXISTS payment_reference_no;

ALTER TABLE public.sale_items
  DROP COLUMN IF EXISTS line_total,
  DROP COLUMN IF EXISTS tax_type,
  DROP COLUMN IF EXISTS description;

ALTER TABLE public.sales
  DROP CONSTRAINT IF EXISTS sales_void_reason_required_chk,
  DROP COLUMN IF EXISTS finalized_at,
  DROP COLUMN IF EXISTS print_snapshot,
  DROP COLUMN IF EXISTS reprint_count,
  DROP COLUMN IF EXISTS voided_at,
  DROP COLUMN IF EXISTS void_reason,
  DROP COLUMN IF EXISTS balance_due,
  DROP COLUMN IF EXISTS amount_paid,
  DROP COLUMN IF EXISTS total_amount,
  DROP COLUMN IF EXISTS ewt_amount,
  DROP COLUMN IF EXISTS ewt_rate,
  DROP COLUMN IF EXISTS vat_amount,
  DROP COLUMN IF EXISTS zero_rated_sales,
  DROP COLUMN IF EXISTS vat_exempt_sales,
  DROP COLUMN IF EXISTS vatable_sales,
  DROP COLUMN IF EXISTS payment_terms,
  DROP COLUMN IF EXISTS due_date,
  DROP COLUMN IF EXISTS issue_date,
  DROP COLUMN IF EXISTS customer_business_style,
  DROP COLUMN IF EXISTS customer_address,
  DROP COLUMN IF EXISTS customer_tin,
  DROP COLUMN IF EXISTS customer_registered_name,
  DROP COLUMN IF EXISTS document_series_id,
  DROP COLUMN IF EXISTS document_status,
  DROP COLUMN IF EXISTS document_number,
  DROP COLUMN IF EXISTS channel;

DROP TABLE IF EXISTS public.payment_series;
DROP TABLE IF EXISTS public.document_series;

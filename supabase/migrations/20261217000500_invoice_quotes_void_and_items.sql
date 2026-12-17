-- Support Quotation / Paid / Unpaid / Void invoice statuses, linked line items, and payment method snapshots.

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS payment_method TEXT,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS invoice_lines JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.sync_invoice_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(NEW.document_status, '') = 'void' OR LOWER(COALESCE(NEW.status, '')) IN ('void', 'quotation') THEN
    RETURN NEW;
  END IF;
  IF COALESCE(NEW.paid, 0) + 0.009 >= COALESCE(NEW.total, 0) AND COALESCE(NEW.total, 0) > 0 THEN
    NEW.status := 'paid';
  ELSIF COALESCE(NEW.paid, 0) > 0.009 THEN
    NEW.status := 'partially_paid';
  ELSIF NEW.due_date IS NOT NULL AND NEW.due_date < CURRENT_DATE THEN
    NEW.status := 'overdue';
  ELSE
    NEW.status := 'unpaid';
  END IF;
  RETURN NEW;
END;
$function$;

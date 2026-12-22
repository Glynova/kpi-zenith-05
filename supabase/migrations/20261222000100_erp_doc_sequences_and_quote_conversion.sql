-- Forward migration: Strict 3-series ERP document sequences (QT- / INV- / POS{N}-),
-- atomic Quotation-to-Invoice conversion, safe legacy QT- repair with movement re-association,
-- and a unified Sales Ledger view strictly excluding non-financial Quotations.

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS quotation_status text,
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS source_quotation_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_quotation_number text,
  ADD COLUMN IF NOT EXISTS converted_invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS converted_invoice_number text,
  ADD COLUMN IF NOT EXISTS converted_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_invoices_source_quotation
  ON public.invoices (business_id, source_quotation_id)
  WHERE source_quotation_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_converted_invoice
  ON public.invoices (business_id, converted_invoice_id)
  WHERE converted_invoice_id IS NOT NULL;

-- Per-register POS terminal sequence allocator: POS1-000001, POS2-000001, etc.
CREATE TABLE IF NOT EXISTS public.pos_terminal_sequences (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  terminal_id integer NOT NULL CHECK (terminal_id >= 1),
  last_number integer NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, terminal_id)
);

ALTER TABLE public.pos_terminal_sequences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pos_terminal_sequences_member_select ON public.pos_terminal_sequences;
CREATE POLICY pos_terminal_sequences_member_select
  ON public.pos_terminal_sequences
  FOR SELECT
  TO authenticated
  USING (public.is_business_member(business_id));

CREATE OR REPLACE FUNCTION public.next_pos_receipt_number(
  _business_id uuid,
  _terminal_id integer DEFAULT 1
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_terminal integer := GREATEST(1, COALESCE(_terminal_id, 1));
  v_next integer;
BEGIN
  IF NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'Unauthorized workspace access' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.pos_terminal_sequences (business_id, terminal_id, last_number, updated_at)
  VALUES (_business_id, v_terminal, 1, now())
  ON CONFLICT (business_id, terminal_id)
  DO UPDATE SET
    last_number = public.pos_terminal_sequences.last_number + 1,
    updated_at = now()
  RETURNING last_number INTO v_next;

  RETURN 'POS' || v_terminal::text || '-' || lpad(v_next::text, 6, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.next_pos_receipt_number(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_pos_receipt_number(uuid, integer) TO authenticated;

-- Atomic Quotation -> Sales Invoice conversion.
-- Allocates INV-YYYY-000000, copies customer & lines, deducts stock against the new INV- number,
-- and locks the source QT- row as Invoiced with bidirectional links.
CREATE OR REPLACE FUNCTION public.convert_quotation_to_invoice(
  _business_id uuid,
  _quotation_id uuid,
  _initial_status text DEFAULT 'unpaid',
  _payment_method text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_quote public.invoices%ROWTYPE;
  v_new_inv_id uuid := gen_random_uuid();
  v_inv_no text;
  v_is_paid boolean := lower(COALESCE(_initial_status, 'unpaid')) = 'paid';
  v_method text := CASE
    WHEN lower(COALESCE(_initial_status, 'unpaid')) = 'paid'
      THEN COALESCE(NULLIF(btrim(COALESCE(_payment_method, '')), ''), 'Cash')
    ELSE NULL
  END;
  v_now timestamptz := now();
  v_today date := current_date;
  v_paid_amount numeric(14,2);
  v_line jsonb;
  v_product_id uuid;
  v_qty numeric(14,3);
BEGIN
  IF NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'Unauthorized workspace access' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_quote
    FROM public.invoices
    WHERE id = _quotation_id AND business_id = _business_id
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quotation not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (v_quote.invoice_number ~* '^(QT|QUO)-' OR lower(COALESCE(v_quote.status, '')) IN ('quotation', 'draft', 'sent', 'accepted', 'declined', 'expired', 'invoiced', 'converted')) THEN
    RAISE EXCEPTION 'Record % is not a quotation.', v_quote.invoice_number USING ERRCODE = '22023';
  END IF;

  IF v_quote.converted_invoice_id IS NOT NULL OR lower(COALESCE(v_quote.quotation_status, '')) IN ('invoiced', 'converted') THEN
    RAISE EXCEPTION 'Quotation % has already been converted to %.', v_quote.invoice_number, COALESCE(v_quote.converted_invoice_number, 'an invoice')
      USING ERRCODE = '23505';
  END IF;

  v_inv_no := public.next_doc_number(_business_id, 'INV');
  v_paid_amount := CASE WHEN v_is_paid THEN v_quote.total ELSE 0 END;

  INSERT INTO public.invoices (
    id,
    business_id,
    customer_id,
    invoice_number,
    status,
    issue_date,
    due_date,
    subtotal,
    discount,
    tax,
    total,
    paid,
    terms,
    notes,
    source_quotation_id,
    source_quotation_number,
    payment_method,
    paid_at,
    invoice_lines,
    customer_name_snapshot,
    customer_tin_snapshot,
    show_estimated_cwt,
    estimated_cwt_atc,
    estimated_cwt_rate,
    estimated_cwt_amount,
    vat_registered_snapshot
  ) VALUES (
    v_new_inv_id,
    _business_id,
    v_quote.customer_id,
    v_inv_no,
    CASE WHEN v_is_paid THEN 'paid' ELSE 'unpaid' END,
    v_today,
    v_quote.due_date,
    v_quote.subtotal,
    v_quote.discount,
    v_quote.tax,
    v_quote.total,
    v_paid_amount,
    '__DARAVEN_INV_V1__:' || jsonb_build_object(
      'v', 1,
      'documentKind', 'invoice',
      'sourceQuotationId', v_quote.id,
      'sourceQuotationNumber', v_quote.invoice_number,
      'paymentMethod', v_method,
      'paidAt', CASE WHEN v_is_paid THEN v_now ELSE NULL END,
      'stockDeducted', true
    )::text,
    v_quote.notes,
    v_quote.id,
    v_quote.invoice_number,
    v_method,
    CASE WHEN v_is_paid THEN v_now ELSE NULL END,
    v_quote.invoice_lines,
    v_quote.customer_name_snapshot,
    v_quote.customer_tin_snapshot,
    COALESCE(v_quote.show_estimated_cwt, false),
    v_quote.estimated_cwt_atc,
    COALESCE(v_quote.estimated_cwt_rate, 0),
    COALESCE(v_quote.estimated_cwt_amount, 0),
    COALESCE(v_quote.vat_registered_snapshot, false)
  );

  -- Deduct inventory against the NEW INV- invoice number (never QT-).
  IF jsonb_typeof(COALESCE(v_quote.invoice_lines, '[]'::jsonb)) = 'array' THEN
    FOR v_line IN SELECT * FROM jsonb_array_elements(COALESCE(v_quote.invoice_lines, '[]'::jsonb))
    LOOP
      IF COALESCE((v_line->>'isCustom')::boolean, false) THEN
        CONTINUE;
      END IF;
      v_product_id := NULLIF(btrim(COALESCE(v_line->>'productId', '')), '')::uuid;
      v_qty := GREATEST(0, COALESCE((v_line->>'qty')::numeric, 0));
      IF v_product_id IS NOT NULL AND v_qty > 0 THEN
        INSERT INTO public.inventory_movements (
          business_id,
          product_id,
          type,
          quantity,
          reference,
          notes
        ) VALUES (
          _business_id,
          v_product_id,
          'sale_out',
          v_qty,
          v_inv_no,
          'Converted from ' || v_quote.invoice_number || ' to ' || v_inv_no
        );
      END IF;
    END LOOP;
  END IF;

  -- Lock original quotation as Invoiced and clear any financial fields.
  UPDATE public.invoices
    SET
      status = 'quotation',
      quotation_status = 'Invoiced',
      accepted_at = COALESCE(accepted_at, v_now),
      paid = 0,
      payment_method = NULL,
      paid_at = NULL,
      converted_invoice_id = v_new_inv_id,
      converted_invoice_number = v_inv_no,
      converted_at = v_now,
      terms = '__DARAVEN_INV_V1__:' || jsonb_build_object(
        'v', 1,
        'documentKind', 'quotation',
        'quotationStatus', 'Invoiced',
        'acceptedAt', COALESCE(v_quote.accepted_at, v_now),
        'convertedInvoiceId', v_new_inv_id,
        'convertedInvoiceNumber', v_inv_no,
        'convertedAt', v_now,
        'paymentMethod', NULL,
        'paidAt', NULL,
        'stockDeducted', false
      )::text,
      updated_at = v_now
    WHERE id = v_quote.id AND business_id = _business_id;

  RETURN jsonb_build_object(
    'invoice_id', v_new_inv_id,
    'invoice_number', v_inv_no,
    'quotation_id', v_quote.id,
    'quotation_number', v_quote.invoice_number
  );
END;
$$;

REVOKE ALL ON FUNCTION public.convert_quotation_to_invoice(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.convert_quotation_to_invoice(uuid, uuid, text, text) TO authenticated;

-- Safe legacy QT- repair RPC:
-- Preserves original issue_date, payment method, and paid amount;
-- re-associates existing inventory_movements from the QT- reference to the new INV- number
-- WITHOUT deducting stock a second time; resets QT- to Invoiced.
CREATE OR REPLACE FUNCTION public.repair_legacy_quotation_to_invoice(
  _business_id uuid,
  _quotation_id uuid,
  _initial_status text DEFAULT NULL,
  _payment_method text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_quote public.invoices%ROWTYPE;
  v_new_inv_id uuid := gen_random_uuid();
  v_inv_no text;
  v_now timestamptz := now();
  v_has_payment boolean;
  v_is_paid boolean;
  v_method text;
  v_paid_amount numeric(14,2);
  v_relinked_count integer := 0;
BEGIN
  IF NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'Unauthorized workspace access' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_quote
    FROM public.invoices
    WHERE id = _quotation_id AND business_id = _business_id
    FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quotation not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_quote.converted_invoice_id IS NOT NULL OR lower(COALESCE(v_quote.quotation_status, '')) IN ('invoiced', 'converted') THEN
    RAISE EXCEPTION 'Quotation % has already been migrated to %.', v_quote.invoice_number, COALESCE(v_quote.converted_invoice_number, 'an invoice')
      USING ERRCODE = '23505';
  END IF;

  v_has_payment := lower(COALESCE(v_quote.status, '')) = 'paid'
    OR COALESCE(v_quote.paid, 0) > 0
    OR NULLIF(btrim(COALESCE(v_quote.payment_method, '')), '') IS NOT NULL;
  v_is_paid := CASE
    WHEN _initial_status IS NOT NULL THEN lower(_initial_status) = 'paid'
    ELSE v_has_payment AND (COALESCE(v_quote.paid, 0) + 0.009 >= COALESCE(v_quote.total, 0) OR lower(COALESCE(v_quote.status, '')) = 'paid')
  END;
  v_method := CASE
    WHEN v_is_paid OR COALESCE(v_quote.paid, 0) > 0
      THEN COALESCE(NULLIF(btrim(COALESCE(_payment_method, '')), ''), NULLIF(btrim(COALESCE(v_quote.payment_method, '')), ''), 'Cash')
    ELSE NULL
  END;
  v_paid_amount := CASE
    WHEN v_is_paid THEN GREATEST(COALESCE(v_quote.paid, 0), COALESCE(v_quote.total, 0))
    ELSE GREATEST(0, COALESCE(v_quote.paid, 0))
  END;

  v_inv_no := public.next_doc_number(_business_id, 'INV');

  INSERT INTO public.invoices (
    id,
    business_id,
    customer_id,
    invoice_number,
    status,
    issue_date,
    due_date,
    subtotal,
    discount,
    tax,
    total,
    paid,
    terms,
    notes,
    source_quotation_id,
    source_quotation_number,
    payment_method,
    paid_at,
    invoice_lines,
    customer_name_snapshot,
    customer_tin_snapshot,
    show_estimated_cwt,
    estimated_cwt_atc,
    estimated_cwt_rate,
    estimated_cwt_amount,
    vat_registered_snapshot
  ) VALUES (
    v_new_inv_id,
    _business_id,
    v_quote.customer_id,
    v_inv_no,
    CASE WHEN v_is_paid THEN 'paid' ELSE 'unpaid' END,
    v_quote.issue_date, -- Preserve original issue date on safe legacy repair
    v_quote.due_date,
    v_quote.subtotal,
    v_quote.discount,
    v_quote.tax,
    v_quote.total,
    v_paid_amount,
    '__DARAVEN_INV_V1__:' || jsonb_build_object(
      'v', 1,
      'documentKind', 'invoice',
      'sourceQuotationId', v_quote.id,
      'sourceQuotationNumber', v_quote.invoice_number,
      'legacyRepairedAt', v_now,
      'paymentMethod', v_method,
      'paidAt', COALESCE(v_quote.paid_at, CASE WHEN v_is_paid THEN v_quote.issue_date::timestamptz ELSE NULL END),
      'stockDeducted', true
    )::text,
    v_quote.notes,
    v_quote.id,
    v_quote.invoice_number,
    v_method,
    COALESCE(v_quote.paid_at, CASE WHEN v_is_paid THEN v_quote.issue_date::timestamptz ELSE NULL END),
    v_quote.invoice_lines,
    v_quote.customer_name_snapshot,
    v_quote.customer_tin_snapshot,
    COALESCE(v_quote.show_estimated_cwt, false),
    v_quote.estimated_cwt_atc,
    COALESCE(v_quote.estimated_cwt_rate, 0),
    COALESCE(v_quote.estimated_cwt_amount, 0),
    COALESCE(v_quote.vat_registered_snapshot, false)
  );

  -- Re-associate existing stock deduction movements WITHOUT creating duplicate stock deductions.
  UPDATE public.inventory_movements
    SET
      reference = v_inv_no,
      notes = COALESCE(notes || ' ', '') || '(Migrated from ' || v_quote.invoice_number || ' to ' || v_inv_no || ')'
    WHERE business_id = _business_id
      AND reference = v_quote.invoice_number;
  GET DIAGNOSTICS v_relinked_count = ROW_COUNT;

  -- Clean and lock the original QT- record as non-financial Invoiced.
  UPDATE public.invoices
    SET
      status = 'quotation',
      quotation_status = 'Invoiced',
      accepted_at = COALESCE(accepted_at, v_now),
      paid = 0,
      payment_method = NULL,
      paid_at = NULL,
      converted_invoice_id = v_new_inv_id,
      converted_invoice_number = v_inv_no,
      converted_at = v_now,
      terms = '__DARAVEN_INV_V1__:' || jsonb_build_object(
        'v', 1,
        'documentKind', 'quotation',
        'quotationStatus', 'Invoiced',
        'acceptedAt', COALESCE(v_quote.accepted_at, v_now),
        'convertedInvoiceId', v_new_inv_id,
        'convertedInvoiceNumber', v_inv_no,
        'convertedAt', v_now,
        'legacyRepairedAt', v_now,
        'paymentMethod', NULL,
        'paidAt', NULL,
        'stockDeducted', false
      )::text,
      updated_at = v_now
    WHERE id = v_quote.id AND business_id = _business_id;

  RETURN jsonb_build_object(
    'invoice_id', v_new_inv_id,
    'invoice_number', v_inv_no,
    'quotation_id', v_quote.id,
    'quotation_number', v_quote.invoice_number,
    'movements_relinked', v_relinked_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.repair_legacy_quotation_to_invoice(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.repair_legacy_quotation_to_invoice(uuid, uuid, text, text) TO authenticated;

-- Unified Sales Ledger view combining finalized INV- invoices and POS retail sales.
-- Strictly excludes all QT- / QUO- / quotation rows.
CREATE OR REPLACE VIEW public.unified_sales_ledger_v
WITH (security_invoker = true) AS
SELECT
  i.business_id,
  'Invoice'::text AS channel,
  i.id AS source_id,
  i.invoice_number AS doc_number,
  i.issue_date AS sale_date,
  COALESCE(i.customer_name_snapshot, c.name, 'Customer') AS customer_name,
  COALESCE(i.customer_tin_snapshot, c.tin, '') AS customer_tin,
  CASE
    WHEN i.source_quotation_number IS NOT NULL THEN 'From ' || i.source_quotation_number
    ELSE 'Direct Invoice'
  END AS source_reference,
  i.total AS gross_amount,
  i.tax AS vat_amount,
  COALESCE(i.payment_method, '—') AS payment_method,
  CASE
    WHEN lower(COALESCE(i.status, '')) = 'void' THEN 'Void'
    WHEN lower(COALESCE(i.status, '')) = 'paid' OR (i.total > 0 AND i.paid + 0.009 >= i.total) THEN 'Paid'
    WHEN i.paid > 0.009 AND i.paid + 0.009 < i.total THEN 'Partially Paid'
    ELSE 'Unpaid'
  END AS payment_status,
  i.created_at
FROM public.invoices i
LEFT JOIN public.customers c ON c.id = i.customer_id
WHERE i.invoice_number !~* '^(QT|QUO)-'
  AND lower(COALESCE(i.status, '')) NOT IN ('quotation', 'draft', 'sent', 'accepted', 'declined', 'expired', 'invoiced', 'converted')

UNION ALL

SELECT
  s.business_id,
  'POS'::text AS channel,
  s.id AS source_id,
  s.sale_number AS doc_number,
  s.sale_date,
  COALESCE(c.name, 'Walk-in customer') AS customer_name,
  COALESCE(c.tin, '') AS customer_tin,
  'POS Terminal'::text AS source_reference,
  s.total AS gross_amount,
  s.tax AS vat_amount,
  s.payment_method,
  CASE
    WHEN lower(COALESCE(s.status, '')) = 'refunded' THEN 'Refunded'
    WHEN lower(COALESCE(s.payment_status, '')) = 'paid' THEN 'Paid'
    ELSE 'Unpaid'
  END AS payment_status,
  s.created_at
FROM public.sales s
LEFT JOIN public.customers c ON c.id = s.customer_id
WHERE s.sale_number !~* '^(QT|QUO)-';

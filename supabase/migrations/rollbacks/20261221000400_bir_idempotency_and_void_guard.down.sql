-- Rollback for 20261221000400_bir_idempotency_and_void_guard.sql
-- Restores 6-arg finalize_pos_bir_document and 2-arg void_sales_document, removes client_tx_id column/index.

DROP FUNCTION IF EXISTS public.finalize_pos_bir_document(uuid, text, text, text, text, text, text);
DROP FUNCTION IF EXISTS public.void_sales_document(uuid, text, text);

DROP INDEX IF EXISTS public.sales_business_client_tx_id_uniq;
ALTER TABLE public.sales DROP COLUMN IF EXISTS client_tx_id;

CREATE OR REPLACE FUNCTION public.finalize_pos_bir_document(
  _sale_id uuid,
  _terminal_id text DEFAULT NULL,
  _customer_registered_name text DEFAULT NULL,
  _customer_tin text DEFAULT NULL,
  _customer_address text DEFAULT NULL,
  _customer_business_style text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sale public.sales%ROWTYPE;
  v_series_id uuid;
  v_doc_no text;
  v_permit_no text;
  v_primary_pay_ref text := NULL;
BEGIN
  SELECT * INTO v_sale FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_sale.document_number IS NOT NULL THEN
    RETURN jsonb_build_object(
      'sales_document_id', _sale_id,
      'document_number', v_sale.document_number,
      'status', v_sale.document_status,
      'already_finalized', true
    );
  END IF;
  SELECT nd.series_id, nd.document_number, nd.permit_no
    INTO v_series_id, v_doc_no, v_permit_no
    FROM public.next_document_number(v_sale.business_id, 'POS', _terminal_id) nd;
  UPDATE public.sales
    SET document_number = v_doc_no,
        sale_number = v_doc_no,
        document_series_id = v_series_id,
        finalized_at = now()
    WHERE id = _sale_id;
  RETURN jsonb_build_object(
    'sales_document_id', _sale_id,
    'document_number', v_doc_no,
    'payment_reference_no', v_primary_pay_ref,
    'status', v_sale.document_status,
    'already_finalized', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.void_sales_document(_sale_id uuid, _reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sale public.sales%ROWTYPE;
  v_clean_reason text := btrim(COALESCE(_reason, ''));
BEGIN
  IF length(v_clean_reason) = 0 THEN
    RAISE EXCEPTION 'A void reason is required.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_sale FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sales document not found.' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.sales
    SET document_status = 'VOID',
        status = 'void',
        balance_due = 0,
        void_reason = v_clean_reason,
        voided_at = now()
    WHERE id = _sale_id;
  RETURN jsonb_build_object(
    'sales_document_id', _sale_id,
    'document_number', v_sale.document_number,
    'status', 'VOID',
    'void_reason', v_clean_reason
  );
END;
$$;

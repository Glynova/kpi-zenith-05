-- Rollback for 20261221000300_pos_bir_finalization_and_void_reversal.sql
-- Drops finalize_pos_bir_document and restores previous next_document_number and void_sales_document definitions.

DROP FUNCTION IF EXISTS public.finalize_pos_bir_document(uuid, text, text, text, text, text);

CREATE OR REPLACE FUNCTION public.next_document_number(
  _business_id uuid,
  _channel text,
  _terminal_id text DEFAULT NULL
)
RETURNS TABLE(series_id uuid, document_number text, permit_no text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_terminal text := NULLIF(btrim(COALESCE(_terminal_id, '')), '');
  v_default_prefix text := CASE WHEN _channel = 'POS' THEN 'POS01-SI-' ELSE 'INV-SI-' END;
  v_series public.document_series%ROWTYPE;
  v_next bigint;
BEGIN
  IF _channel NOT IN ('POS', 'INVOICING') THEN
    RAISE EXCEPTION 'Invalid document channel: %', _channel USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.document_series (business_id, channel, terminal_id, prefix, current_number, padding)
  VALUES (_business_id, _channel, v_clean_terminal, v_default_prefix, 0, 6)
  ON CONFLICT (business_id, channel, COALESCE(terminal_id, '')) DO NOTHING;

  SELECT *
    INTO v_series
    FROM public.document_series ds
    WHERE ds.business_id = _business_id
      AND ds.channel = _channel
      AND COALESCE(ds.terminal_id, '') = COALESCE(v_clean_terminal, '')
    FOR UPDATE;

  v_next := v_series.current_number + 1;

  UPDATE public.document_series
    SET current_number = v_next,
        updated_at = now()
    WHERE id = v_series.id;

  series_id := v_series.id;
  document_number := v_series.prefix || lpad(v_next::text, v_series.padding, '0');
  permit_no := v_series.ptu_or_cas_permit_no;
  RETURN NEXT;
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
  v_item record;
  v_je record;
  v_rev_lines jsonb;
BEGIN
  IF length(v_clean_reason) = 0 THEN
    RAISE EXCEPTION 'A void reason is required.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_sale FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sales document not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.is_business_member(v_sale.business_id) THEN
    RAISE EXCEPTION 'Unauthorized workspace access' USING ERRCODE = '42501';
  END IF;
  IF v_sale.document_status = 'VOID' THEN
    RAISE EXCEPTION 'Document is already voided.' USING ERRCODE = '22023';
  END IF;
  IF v_sale.document_status = 'DRAFT' THEN
    RAISE EXCEPTION 'Draft invoices should be edited or removed instead of voided.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.sales
    SET document_status = 'VOID',
        status = 'void',
        void_reason = v_clean_reason,
        voided_at = now(),
        updated_at = now()
    WHERE id = _sale_id;

  FOR v_item IN
    SELECT product_id, ABS(quantity) AS qty
      FROM public.inventory_movements
      WHERE business_id = v_sale.business_id
        AND reference_type = 'sale'
        AND reference_id = _sale_id
        AND type = 'sale'
  LOOP
    INSERT INTO public.inventory_movements (
      business_id, product_id, type, quantity,
      reference, reference_type, reference_id, notes, created_by
    )
    VALUES (
      v_sale.business_id, v_item.product_id, 'return_in', v_item.qty,
      v_sale.document_number, 'void_sale', _sale_id, 'Void ' || v_sale.document_number || ': ' || v_clean_reason, auth.uid()
    );
  END LOOP;

  FOR v_je IN
    SELECT id FROM public.journal_entries
      WHERE business_id = v_sale.business_id
        AND reference_type = 'sales_document'
        AND reference_id = _sale_id
        AND status = 'posted'
  LOOP
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'account_code', coa.code,
      'debit', gll.credit,
      'credit', gll.debit,
      'memo', 'Reversal of ' || v_sale.document_number
    )), '[]'::jsonb)
      INTO v_rev_lines
      FROM public.general_ledger_lines gll
      JOIN public.chart_of_accounts coa ON coa.id = gll.account_id
      WHERE gll.journal_entry_id = v_je.id;

    IF jsonb_array_length(v_rev_lines) > 0 THEN
      PERFORM public.post_sales_journal_entry(
        v_sale.business_id,
        'void_sales_document',
        _sale_id,
        CURRENT_DATE,
        'Void reversal for ' || v_sale.document_number,
        v_rev_lines
      );
    END IF;
  END LOOP;

  INSERT INTO public.audit_logs (
    business_id, user_id, action, module, record_id, document_number, payload_snapshot
  )
  VALUES (
    v_sale.business_id, auth.uid(), 'VOID_INVOICE', 'bir_sales_journal', _sale_id::text, v_sale.document_number,
    jsonb_build_object(
      'document_number', v_sale.document_number,
      'void_reason', v_clean_reason,
      'total_amount', v_sale.total_amount
    )
  );

  RETURN jsonb_build_object(
    'sales_document_id', _sale_id,
    'document_number', v_sale.document_number,
    'status', 'VOID',
    'void_reason', v_clean_reason
  );
END;
$$;

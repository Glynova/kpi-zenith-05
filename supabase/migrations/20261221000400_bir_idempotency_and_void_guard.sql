-- Forward migration: client_tx_id idempotency on finalize_pos_bir_document
-- and BIR CAS void hardening (unnumbered/pending guard + approved_by audit attribution).

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS client_tx_id text;

CREATE UNIQUE INDEX IF NOT EXISTS sales_business_client_tx_id_uniq
  ON public.sales (business_id, client_tx_id)
  WHERE client_tx_id IS NOT NULL;

DROP FUNCTION IF EXISTS public.finalize_pos_bir_document(uuid, text, text, text, text, text);

CREATE OR REPLACE FUNCTION public.finalize_pos_bir_document(
  _sale_id uuid,
  _terminal_id text DEFAULT NULL,
  _customer_registered_name text DEFAULT NULL,
  _customer_tin text DEFAULT NULL,
  _customer_address text DEFAULT NULL,
  _customer_business_style text DEFAULT NULL,
  _client_tx_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_tx_id text := NULLIF(btrim(COALESCE(_client_tx_id, '')), '');
  v_existing public.sales%ROWTYPE;
  v_sale public.sales%ROWTYPE;
  v_series_id uuid;
  v_doc_no text;
  v_permit_no text;
  v_cust_name text;
  v_cust_tin text;
  v_cust_addr text;
  v_cust_style text;
  v_pay record;
  v_pay_ref text;
  v_primary_pay_ref text := NULL;
  v_pay_refs jsonb := '[]'::jsonb;
  v_cash_debit numeric(14,2) := 0;
  v_bank_debit numeric(14,2) := 0;
  v_ar_debit numeric(14,2) := 0;
  v_total_paid numeric(14,2) := 0;
  v_total numeric(14,2);
  v_vat numeric(14,2);
  v_revenue numeric(14,2);
  v_vatable numeric(14,2) := 0;
  v_exempt numeric(14,2) := 0;
  v_zero_rated numeric(14,2) := 0;
  v_doc_status text;
  v_balance numeric(14,2);
  v_items_json jsonb;
  v_snapshot jsonb;
  v_je_lines jsonb := '[]'::jsonb;
  v_je_id uuid;
BEGIN
  SELECT * INTO v_sale FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_business_member(v_sale.business_id) THEN
    RAISE EXCEPTION 'Unauthorized workspace access' USING ERRCODE = '42501';
  END IF;

  -- Idempotency check 1: matching client_tx_id already minted in this business
  IF v_clean_tx_id IS NOT NULL THEN
    SELECT * INTO v_existing
      FROM public.sales
      WHERE business_id = v_sale.business_id
        AND client_tx_id = v_clean_tx_id
        AND document_number IS NOT NULL
      LIMIT 1;
    IF FOUND THEN
      SELECT payment_reference_no
        INTO v_primary_pay_ref
        FROM public.sale_payments
        WHERE sale_id = v_existing.id AND payment_reference_no IS NOT NULL
        ORDER BY created_at ASC
        LIMIT 1;

      RETURN jsonb_build_object(
        'sales_document_id', v_existing.id,
        'document_number', v_existing.document_number,
        'payment_reference_no', v_primary_pay_ref,
        'status', v_existing.document_status,
        'client_tx_id', v_clean_tx_id,
        'already_finalized', true,
        'idempotency_hit', true
      );
    END IF;
  END IF;

  -- Idempotency check 2: sale row already finalized with an official document_number
  IF v_sale.document_number IS NOT NULL THEN
    SELECT payment_reference_no
      INTO v_primary_pay_ref
      FROM public.sale_payments
      WHERE sale_id = _sale_id AND payment_reference_no IS NOT NULL
      ORDER BY created_at ASC
      LIMIT 1;

    RETURN jsonb_build_object(
      'sales_document_id', _sale_id,
      'document_number', v_sale.document_number,
      'payment_reference_no', v_primary_pay_ref,
      'status', v_sale.document_status,
      'client_tx_id', COALESCE(v_sale.client_tx_id, v_clean_tx_id),
      'already_finalized', true,
      'idempotency_hit', false
    );
  END IF;

  v_cust_name := COALESCE(NULLIF(btrim(COALESCE(_customer_registered_name, '')), ''), v_sale.customer_registered_name);
  v_cust_tin := COALESCE(NULLIF(btrim(COALESCE(_customer_tin, '')), ''), v_sale.customer_tin);
  v_cust_addr := COALESCE(NULLIF(btrim(COALESCE(_customer_address, '')), ''), v_sale.customer_address);
  v_cust_style := COALESCE(NULLIF(btrim(COALESCE(_customer_business_style, '')), ''), v_sale.customer_business_style);

  v_total := round(COALESCE(NULLIF(v_sale.total_amount, 0), v_sale.total, 0), 2);
  v_vat := round(COALESCE(NULLIF(v_sale.vat_amount, 0), v_sale.tax, 0), 2);
  v_revenue := round(GREATEST(0, v_total - v_vat), 2);

  IF COALESCE(v_sale.vatable_sales, 0) = 0
     AND COALESCE(v_sale.vat_exempt_sales, 0) = 0
     AND COALESCE(v_sale.zero_rated_sales, 0) = 0 THEN
    SELECT
      COALESCE(SUM(CASE
        WHEN upper(COALESCE(si.tax_type, 'VATABLE')) NOT IN ('EXEMPT', 'VAT_EXEMPT', 'NON_VAT', 'ZERO_RATED')
          THEN COALESCE(NULLIF(si.line_total, 0), si.total, 0)
        ELSE 0 END), 0),
      COALESCE(SUM(CASE
        WHEN upper(COALESCE(si.tax_type, '')) IN ('EXEMPT', 'VAT_EXEMPT', 'NON_VAT')
          THEN COALESCE(NULLIF(si.line_total, 0), si.total, 0)
        ELSE 0 END), 0),
      COALESCE(SUM(CASE
        WHEN upper(COALESCE(si.tax_type, '')) = 'ZERO_RATED'
          THEN COALESCE(NULLIF(si.line_total, 0), si.total, 0)
        ELSE 0 END), 0)
    INTO v_vatable, v_exempt, v_zero_rated
    FROM public.sale_items si
    WHERE si.sale_id = _sale_id;

    IF v_vat > 0 AND v_vatable > v_vat THEN
      v_vatable := round(v_vatable - v_vat, 2);
    ELSIF v_vatable = 0 AND v_exempt = 0 AND v_zero_rated = 0 THEN
      IF v_vat > 0 THEN
        v_vatable := v_revenue;
      ELSE
        v_exempt := v_total;
      END IF;
    END IF;
  ELSE
    v_vatable := round(v_sale.vatable_sales, 2);
    v_exempt := round(v_sale.vat_exempt_sales, 2);
    v_zero_rated := round(v_sale.zero_rated_sales, 2);
  END IF;

  SELECT nd.series_id, nd.document_number, nd.permit_no
    INTO v_series_id, v_doc_no, v_permit_no
    FROM public.next_document_number(v_sale.business_id, 'POS', _terminal_id) nd;

  FOR v_pay IN
    SELECT * FROM public.sale_payments
      WHERE sale_id = _sale_id
      ORDER BY created_at ASC, id ASC
      FOR UPDATE
  LOOP
    v_pay_ref := COALESCE(v_pay.payment_reference_no, public.next_payment_reference(v_sale.business_id));

    UPDATE public.sale_payments
      SET payment_reference_no = v_pay_ref,
          amount_applied = CASE WHEN COALESCE(amount_applied, 0) > 0 THEN amount_applied ELSE COALESCE(amount, 0) END
      WHERE id = v_pay.id;

    IF v_primary_pay_ref IS NULL THEN
      v_primary_pay_ref := v_pay_ref;
    END IF;
    v_pay_refs := v_pay_refs || jsonb_build_array(v_pay_ref);

    IF lower(COALESCE(v_pay.method, 'cash')) = 'cash' THEN
      v_cash_debit := v_cash_debit + round(COALESCE(v_pay.amount, 0), 2);
      v_total_paid := v_total_paid + round(COALESCE(v_pay.amount, 0), 2);
    ELSIF lower(COALESCE(v_pay.method, '')) IN ('pay later', 'pay_later', 'credit', 'ar') THEN
      v_ar_debit := v_ar_debit + round(COALESCE(v_pay.amount, 0), 2);
    ELSE
      v_bank_debit := v_bank_debit + round(COALESCE(v_pay.amount, 0), 2);
      v_total_paid := v_total_paid + round(COALESCE(v_pay.amount, 0), 2);
    END IF;
  END LOOP;

  IF (v_cash_debit + v_bank_debit + v_ar_debit) < v_total THEN
    IF lower(COALESCE(v_sale.payment_method, '')) IN ('pay later', 'pay_later', 'credit', 'ar') THEN
      v_ar_debit := v_ar_debit + round(v_total - (v_cash_debit + v_bank_debit + v_ar_debit), 2);
    ELSIF lower(COALESCE(v_sale.payment_method, 'cash')) = 'cash' THEN
      v_cash_debit := v_cash_debit + round(v_total - (v_cash_debit + v_bank_debit + v_ar_debit), 2);
      v_total_paid := v_total - v_ar_debit;
    ELSE
      v_bank_debit := v_bank_debit + round(v_total - (v_cash_debit + v_bank_debit + v_ar_debit), 2);
      v_total_paid := v_total - v_ar_debit;
    END IF;
  END IF;

  v_total_paid := LEAST(v_total, round(v_total_paid, 2));
  v_balance := GREATEST(0, round(v_total - v_total_paid, 2));
  v_doc_status := CASE
    WHEN v_balance <= 0.009 THEN 'PAID'
    WHEN v_total_paid > 0.009 THEN 'PARTIAL'
    ELSE 'UNPAID'
  END;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'product_id', si.product_id,
    'description', COALESCE(NULLIF(btrim(si.description), ''), si.product_name, 'Item'),
    'quantity', si.quantity,
    'unit_price', si.unit_price,
    'tax_type', COALESCE(si.tax_type, 'VATABLE'),
    'line_total', COALESCE(NULLIF(si.line_total, 0), si.total, 0)
  )), '[]'::jsonb)
    INTO v_items_json
    FROM public.sale_items si
    WHERE si.sale_id = _sale_id;

  v_snapshot := jsonb_build_object(
    'document_number', v_doc_no,
    'channel', 'POS',
    'permit_no', v_permit_no,
    'client_tx_id', v_clean_tx_id,
    'issue_date', COALESCE(v_sale.issue_date, v_sale.sale_date, CURRENT_DATE),
    'customer_registered_name', v_cust_name,
    'customer_tin', v_cust_tin,
    'customer_address', v_cust_addr,
    'customer_business_style', v_cust_style,
    'vatable_sales', v_vatable,
    'vat_exempt_sales', v_exempt,
    'zero_rated_sales', v_zero_rated,
    'vat_amount', v_vat,
    'total_amount', v_total,
    'amount_paid', v_total_paid,
    'balance_due', v_balance,
    'payment_reference_no', v_primary_pay_ref,
    'payment_references', v_pay_refs,
    'items', v_items_json
  );

  UPDATE public.sales
    SET channel = 'POS',
        document_number = v_doc_no,
        sale_number = v_doc_no,
        document_series_id = v_series_id,
        client_tx_id = COALESCE(client_tx_id, v_clean_tx_id),
        document_status = v_doc_status,
        payment_status = lower(v_doc_status),
        customer_registered_name = v_cust_name,
        customer_tin = v_cust_tin,
        customer_address = v_cust_addr,
        customer_business_style = v_cust_style,
        issue_date = COALESCE(v_sale.issue_date, v_sale.sale_date, CURRENT_DATE),
        due_date = COALESCE(v_sale.due_date, v_sale.sale_date, CURRENT_DATE),
        vatable_sales = v_vatable,
        vat_exempt_sales = v_exempt,
        zero_rated_sales = v_zero_rated,
        vat_amount = v_vat,
        total_amount = v_total,
        amount_paid = v_total_paid,
        balance_due = v_balance,
        print_snapshot = v_snapshot,
        finalized_at = now(),
        updated_at = now()
    WHERE id = _sale_id;

  IF v_cash_debit > 0 THEN
    v_je_lines := v_je_lines || jsonb_build_array(
      jsonb_build_object('account_code', '1010', 'debit', v_cash_debit, 'credit', 0, 'memo', COALESCE(v_primary_pay_ref, v_doc_no))
    );
  END IF;
  IF v_bank_debit > 0 THEN
    v_je_lines := v_je_lines || jsonb_build_array(
      jsonb_build_object('account_code', '1020', 'debit', v_bank_debit, 'credit', 0, 'memo', COALESCE(v_primary_pay_ref, v_doc_no))
    );
  END IF;
  IF v_ar_debit > 0 THEN
    v_je_lines := v_je_lines || jsonb_build_array(
      jsonb_build_object('account_code', '1200', 'debit', v_ar_debit, 'credit', 0, 'memo', 'Accounts Receivable ' || v_doc_no)
    );
  END IF;

  v_je_lines := v_je_lines || jsonb_build_array(
    jsonb_build_object('account_code', '4000', 'debit', 0, 'credit', v_revenue, 'memo', 'Sales Revenue'),
    jsonb_build_object('account_code', '2100', 'debit', 0, 'credit', v_vat, 'memo', 'Output VAT 12%')
  );

  v_je_id := public.post_sales_journal_entry(
    v_sale.business_id,
    'sales_document',
    _sale_id,
    COALESCE(v_sale.issue_date, v_sale.sale_date, CURRENT_DATE),
    'POS Sales Invoice ' || v_doc_no,
    v_je_lines
  );

  INSERT INTO public.audit_logs (
    business_id, user_id, action, module, record_id, document_number, payload_snapshot
  )
  VALUES (
    v_sale.business_id, auth.uid(), 'ISSUE_INVOICE', 'bir_sales_journal', _sale_id::text, v_doc_no, v_snapshot
  );

  RETURN jsonb_build_object(
    'sales_document_id', _sale_id,
    'document_number', v_doc_no,
    'payment_reference_no', v_primary_pay_ref,
    'payment_references', v_pay_refs,
    'journal_entry_id', v_je_id,
    'status', v_doc_status,
    'client_tx_id', v_clean_tx_id,
    'already_finalized', false,
    'idempotency_hit', false
  );
END;
$$;

DROP FUNCTION IF EXISTS public.void_sales_document(uuid, text);

CREATE OR REPLACE FUNCTION public.void_sales_document(
  _sale_id uuid,
  _reason text,
  _approved_by text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sale public.sales%ROWTYPE;
  v_clean_reason text := btrim(COALESCE(_reason, ''));
  v_approver text := COALESCE(NULLIF(btrim(COALESCE(_approved_by, '')), ''), 'workspace_member');
  v_item record;
  v_je record;
  v_rev_lines jsonb;
  v_reversed_count integer := 0;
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
    RAISE EXCEPTION 'Document is already voided and cannot be modified.' USING ERRCODE = '55000';
  END IF;
  IF v_sale.document_status = 'DRAFT' THEN
    RAISE EXCEPTION 'Draft invoices should be edited or removed instead of voided.' USING ERRCODE = '22023';
  END IF;
  IF v_sale.document_number IS NULL OR length(btrim(v_sale.document_number)) = 0 THEN
    RAISE EXCEPTION 'Unnumbered or pending sales must be canceled locally before sync instead of voided.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.sales
    SET document_status = 'VOID',
        status = 'void',
        balance_due = 0,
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
      v_sale.document_number, 'void_sale', _sale_id,
      'Void ' || v_sale.document_number || ' (' || v_approver || '): ' || v_clean_reason,
      auth.uid()
    );
  END LOOP;

  FOR v_je IN
    SELECT id, reference_type
      FROM public.journal_entries
      WHERE business_id = v_sale.business_id
        AND status = 'posted'
        AND (
          (reference_type = 'sales_document' AND reference_id = _sale_id)
          OR (
            reference_type = 'payment'
            AND reference_id IN (
              SELECT sp.id FROM public.sale_payments sp WHERE sp.sale_id = _sale_id
            )
          )
        )
      ORDER BY created_at ASC, id ASC
  LOOP
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'account_code', coa.code,
      'debit', gll.credit,
      'credit', gll.debit,
      'memo', 'Reversal (' || v_je.reference_type || ') of ' || v_sale.document_number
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
        'Void reversal (' || v_je.reference_type || ') for ' || v_sale.document_number,
        v_rev_lines
      );
      v_reversed_count := v_reversed_count + 1;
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
      'approved_by', v_approver,
      'total_amount', v_sale.total_amount,
      'reversed_journal_count', v_reversed_count
    )
  );

  RETURN jsonb_build_object(
    'sales_document_id', _sale_id,
    'document_number', v_sale.document_number,
    'status', 'VOID',
    'void_reason', v_clean_reason,
    'approved_by', v_approver,
    'reversed_journal_count', v_reversed_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_pos_bir_document(uuid, text, text, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_sales_document(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_pos_bir_document(uuid, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_sales_document(uuid, text, text) TO authenticated;

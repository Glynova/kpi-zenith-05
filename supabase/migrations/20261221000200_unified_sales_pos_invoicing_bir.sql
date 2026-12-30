-- Unified Sales, POS, and Invoicing architecture (Philippine BIR EOPT & CAS Readiness)
-- Additive over existing public.sales, public.sale_items, public.sale_payments,
-- public.chart_of_accounts, public.journal_entries, public.general_ledger_lines, and public.audit_logs.
-- Preserves all existing sales history and unit-conversion stock ledger logic.

-- ---------------------------------------------------------------------------
-- 1. Document Series (Gap-free sequential numbering per channel/terminal)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.document_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('POS', 'INVOICING')),
  terminal_id text,
  prefix text NOT NULL,
  current_number bigint NOT NULL DEFAULT 0 CHECK (current_number >= 0),
  padding integer NOT NULL DEFAULT 6 CHECK (padding BETWEEN 4 AND 12),
  ptu_or_cas_permit_no text,
  date_issued date,
  valid_until date,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until IS NULL OR date_issued IS NULL OR valid_until >= date_issued)
);

CREATE UNIQUE INDEX IF NOT EXISTS document_series_business_channel_terminal_uniq
  ON public.document_series (business_id, channel, COALESCE(terminal_id, ''));

CREATE TABLE IF NOT EXISTS public.payment_series (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  prefix text NOT NULL DEFAULT 'PAY-',
  current_number bigint NOT NULL DEFAULT 0 CHECK (current_number >= 0),
  padding integer NOT NULL DEFAULT 6 CHECK (padding BETWEEN 4 AND 12),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON public.document_series TO authenticated;
GRANT ALL ON public.document_series TO service_role;
ALTER TABLE public.document_series ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS document_series_select ON public.document_series;
CREATE POLICY document_series_select ON public.document_series
  FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

DROP POLICY IF EXISTS document_series_manage ON public.document_series;
CREATE POLICY document_series_manage ON public.document_series
  FOR ALL TO authenticated
  USING (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'accountant')
  )
  WITH CHECK (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'accountant')
  );

GRANT SELECT ON public.payment_series TO authenticated;
GRANT ALL ON public.payment_series TO service_role;
ALTER TABLE public.payment_series ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payment_series_select ON public.payment_series;
CREATE POLICY payment_series_select ON public.payment_series
  FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

-- ---------------------------------------------------------------------------
-- 2. Extend existing live tables additively for BIR EOPT Sales Invoices
-- ---------------------------------------------------------------------------
ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'POS'
    CHECK (channel IN ('POS', 'INVOICING')),
  ADD COLUMN IF NOT EXISTS document_number text,
  ADD COLUMN IF NOT EXISTS document_status text NOT NULL DEFAULT 'PAID'
    CHECK (document_status IN ('DRAFT', 'UNPAID', 'PARTIAL', 'PAID', 'VOID')),
  ADD COLUMN IF NOT EXISTS document_series_id uuid REFERENCES public.document_series(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS customer_registered_name text,
  ADD COLUMN IF NOT EXISTS customer_tin text,
  ADD COLUMN IF NOT EXISTS customer_address text,
  ADD COLUMN IF NOT EXISTS customer_business_style text,
  ADD COLUMN IF NOT EXISTS issue_date date NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS due_date date,
  ADD COLUMN IF NOT EXISTS payment_terms text NOT NULL DEFAULT 'DUE_ON_RECEIPT',
  ADD COLUMN IF NOT EXISTS vatable_sales numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS vat_exempt_sales numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS zero_rated_sales numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS vat_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ewt_rate numeric(6,4) NOT NULL DEFAULT 0 CHECK (ewt_rate >= 0 AND ewt_rate <= 1),
  ADD COLUMN IF NOT EXISTS ewt_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (ewt_amount >= 0),
  ADD COLUMN IF NOT EXISTS total_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS amount_paid numeric(14,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  ADD COLUMN IF NOT EXISTS balance_due numeric(14,2) NOT NULL DEFAULT 0 CHECK (balance_due >= 0),
  ADD COLUMN IF NOT EXISTS void_reason text,
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS reprint_count integer NOT NULL DEFAULT 0 CHECK (reprint_count >= 0),
  ADD COLUMN IF NOT EXISTS print_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS finalized_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS sales_business_document_number_uniq
  ON public.sales (business_id, document_number)
  WHERE document_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS sales_business_channel_status_idx
  ON public.sales (business_id, channel, document_status, issue_date DESC);

ALTER TABLE public.sales
  DROP CONSTRAINT IF EXISTS sales_void_reason_required_chk;
ALTER TABLE public.sales
  ADD CONSTRAINT sales_void_reason_required_chk CHECK (
    document_status <> 'VOID' OR length(btrim(COALESCE(void_reason, ''))) > 0
  );

ALTER TABLE public.sale_items
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS tax_type text NOT NULL DEFAULT 'VATABLE'
    CHECK (tax_type IN ('VATABLE', 'VAT_EXEMPT', 'ZERO_RATED')),
  ADD COLUMN IF NOT EXISTS line_total numeric(14,2) NOT NULL DEFAULT 0;

ALTER TABLE public.sale_payments
  ADD COLUMN IF NOT EXISTS payment_reference_no text,
  ADD COLUMN IF NOT EXISTS amount_applied numeric(14,2) NOT NULL DEFAULT 0 CHECK (amount_applied >= 0),
  ADD COLUMN IF NOT EXISTS ewt_withheld_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (ewt_withheld_amount >= 0),
  ADD COLUMN IF NOT EXISTS ewt_certificate_no text;

CREATE UNIQUE INDEX IF NOT EXISTS sale_payments_business_ref_uniq
  ON public.sale_payments (business_id, payment_reference_no)
  WHERE payment_reference_no IS NOT NULL;

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS document_number text,
  ADD COLUMN IF NOT EXISTS payload_snapshot jsonb;

CREATE INDEX IF NOT EXISTS audit_logs_bir_ejournal_idx
  ON public.audit_logs (business_id, created_at DESC)
  WHERE module = 'bir_sales_journal';

-- ---------------------------------------------------------------------------
-- 3. Unified Read Views (Single source of truth for POS & Invoicing)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.sales_documents AS
SELECT
  s.id,
  s.business_id,
  s.document_number,
  s.channel,
  s.document_status AS status,
  s.customer_id,
  s.customer_registered_name,
  s.customer_tin,
  s.customer_address,
  s.customer_business_style,
  s.issue_date,
  s.due_date,
  s.payment_terms,
  s.subtotal,
  s.discount,
  s.vatable_sales,
  s.vat_exempt_sales,
  s.zero_rated_sales,
  s.vat_amount,
  s.ewt_rate,
  s.ewt_amount,
  s.total_amount,
  s.amount_paid,
  s.balance_due,
  s.void_reason,
  s.voided_at,
  s.reprint_count,
  s.print_snapshot,
  s.notes,
  s.document_series_id,
  s.created_by,
  s.finalized_at,
  s.created_at,
  s.updated_at
FROM public.sales s;

CREATE OR REPLACE VIEW public.sales_document_items AS
SELECT
  si.id,
  si.business_id,
  si.sale_id AS sales_document_id,
  si.product_id,
  COALESCE(NULLIF(btrim(si.description), ''), si.product_name, 'Item') AS description,
  si.quantity,
  si.unit_price,
  si.tax_type,
  CASE WHEN si.line_total > 0 THEN si.line_total ELSE si.total END AS line_total
FROM public.sale_items si;

CREATE OR REPLACE VIEW public.payments AS
SELECT
  sp.id,
  sp.business_id,
  sp.payment_reference_no,
  sp.sale_id AS sales_document_id,
  sp.paid_at AS payment_date,
  upper(sp.method) AS payment_method,
  COALESCE(sp.tendered, sp.amount) AS amount_tendered,
  sp.change_given AS change_amount,
  CASE WHEN sp.amount_applied > 0 THEN sp.amount_applied ELSE sp.amount END AS amount_applied,
  sp.ewt_withheld_amount,
  sp.ewt_certificate_no,
  sp.notes,
  sp.created_by,
  sp.created_at
FROM public.sale_payments sp;

GRANT SELECT ON public.sales_documents, public.sales_document_items, public.payments TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Immutability Triggers (BIR E-Journal & Finalized Sales Documents)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_audit_logs_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is immutable (BIR E-Journal): % is forbidden', TG_OP
    USING ERRCODE = '55000';
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_guard_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_audit_logs_immutable();

CREATE OR REPLACE FUNCTION public.guard_sales_finalized_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.document_number IS NOT NULL AND OLD.document_status <> 'DRAFT' THEN
      RAISE EXCEPTION 'Finalized sales document % cannot be deleted; use VOID with a reason.', OLD.document_number
        USING ERRCODE = '55000';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.document_number IS NOT NULL AND OLD.document_status <> 'DRAFT' THEN
    -- Block changes to core financial, customer snapshot, and numbering fields.
    IF NEW.document_number IS DISTINCT FROM OLD.document_number
       OR NEW.channel IS DISTINCT FROM OLD.channel
       OR NEW.issue_date IS DISTINCT FROM OLD.issue_date
       OR NEW.vatable_sales IS DISTINCT FROM OLD.vatable_sales
       OR NEW.vat_exempt_sales IS DISTINCT FROM OLD.vat_exempt_sales
       OR NEW.zero_rated_sales IS DISTINCT FROM OLD.zero_rated_sales
       OR NEW.vat_amount IS DISTINCT FROM OLD.vat_amount
       OR NEW.ewt_rate IS DISTINCT FROM OLD.ewt_rate
       OR NEW.ewt_amount IS DISTINCT FROM OLD.ewt_amount
       OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
       OR NEW.customer_registered_name IS DISTINCT FROM OLD.customer_registered_name
       OR NEW.customer_tin IS DISTINCT FROM OLD.customer_tin
       OR NEW.customer_address IS DISTINCT FROM OLD.customer_address
       OR NEW.customer_business_style IS DISTINCT FROM OLD.customer_business_style
    THEN
      RAISE EXCEPTION 'Finalized sales document % is immutable; create a VOID record with a reason instead.', OLD.document_number
        USING ERRCODE = '55000';
    END IF;

    IF OLD.document_status = 'VOID' AND NEW.document_status <> 'VOID' THEN
      RAISE EXCEPTION 'Voided sales document % cannot be reopened.', OLD.document_number
        USING ERRCODE = '55000';
    END IF;

    IF NEW.document_status = 'VOID' AND length(btrim(COALESCE(NEW.void_reason, ''))) = 0 THEN
      RAISE EXCEPTION 'A void reason is required to void document %.', OLD.document_number
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_sales_finalized_immutable ON public.sales;
CREATE TRIGGER trg_guard_sales_finalized_immutable
  BEFORE UPDATE OR DELETE ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_sales_finalized_immutable();

CREATE OR REPLACE FUNCTION public.guard_sale_items_finalized_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_sale_id uuid;
  v_doc_no text;
  v_doc_status text;
BEGIN
  v_sale_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.sale_id ELSE NEW.sale_id END;
  SELECT document_number, document_status
    INTO v_doc_no, v_doc_status
    FROM public.sales
    WHERE id = v_sale_id;

  IF v_doc_no IS NOT NULL AND v_doc_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Line items of finalized sales document % cannot be modified.', v_doc_no
      USING ERRCODE = '55000';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_sale_items_finalized_immutable ON public.sale_items;
CREATE TRIGGER trg_guard_sale_items_finalized_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.sale_items
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_sale_items_finalized_immutable();

-- ---------------------------------------------------------------------------
-- 5. Helper Functions: Default CoA Seeding & Atomic Number Generators
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_default_bir_coa(_business_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.chart_of_accounts (business_id, code, name, account_type, normal_balance)
  VALUES
    (_business_id, '1010', 'Cash on Hand', 'asset', 'debit'),
    (_business_id, '1020', 'Cash in Bank / E-Wallet', 'asset', 'debit'),
    (_business_id, '1200', 'Accounts Receivable', 'asset', 'debit'),
    (_business_id, '1350', 'Creditable Withholding Tax (Form 2307)', 'asset', 'debit'),
    (_business_id, '2100', 'Output VAT Payable', 'liability', 'credit'),
    (_business_id, '4000', 'Sales Revenue', 'revenue', 'credit')
  ON CONFLICT (business_id, code) DO NOTHING;
END;
$$;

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

CREATE OR REPLACE FUNCTION public.next_payment_reference(_business_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.payment_series%ROWTYPE;
  v_next bigint;
BEGIN
  INSERT INTO public.payment_series (business_id)
  VALUES (_business_id)
  ON CONFLICT (business_id) DO NOTHING;

  SELECT * INTO v_row
    FROM public.payment_series
    WHERE business_id = _business_id
    FOR UPDATE;

  v_next := v_row.current_number + 1;

  UPDATE public.payment_series
    SET current_number = v_next,
        updated_at = now()
    WHERE business_id = _business_id;

  RETURN v_row.prefix || lpad(v_next::text, v_row.padding, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.post_sales_journal_entry(
  _business_id uuid,
  _reference_type text,
  _reference_id uuid,
  _entry_date date,
  _description text,
  _lines jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_je_id uuid;
  v_entry_no text;
  v_line jsonb;
  v_account_id uuid;
  v_debit numeric(14,2);
  v_credit numeric(14,2);
  v_total_debit numeric(14,2) := 0;
  v_total_credit numeric(14,2) := 0;
BEGIN
  PERFORM public.ensure_default_bir_coa(_business_id);

  v_entry_no := 'JE-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  INSERT INTO public.journal_entries (business_id, entry_number, reference_type, reference_id, entry_date, description, status)
  VALUES (_business_id, v_entry_no, _reference_type, _reference_id, COALESCE(_entry_date, CURRENT_DATE), _description, 'posted')
  RETURNING id INTO v_je_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(_lines)
  LOOP
    v_debit := round(COALESCE((v_line->>'debit')::numeric, 0), 2);
    v_credit := round(COALESCE((v_line->>'credit')::numeric, 0), 2);
    IF v_debit = 0 AND v_credit = 0 THEN
      CONTINUE;
    END IF;

    SELECT id INTO v_account_id
      FROM public.chart_of_accounts
      WHERE business_id = _business_id AND code = v_line->>'account_code';

    IF v_account_id IS NULL THEN
      RAISE EXCEPTION 'Missing Chart of Accounts code % for business %', v_line->>'account_code', _business_id;
    END IF;

    INSERT INTO public.general_ledger_lines (business_id, journal_entry_id, account_id, debit, credit, memo)
    VALUES (_business_id, v_je_id, v_account_id, v_debit, v_credit, v_line->>'memo');

    v_total_debit := v_total_debit + v_debit;
    v_total_credit := v_total_credit + v_credit;
  END LOOP;

  IF abs(v_total_debit - v_total_credit) > 0.01 THEN
    RAISE EXCEPTION 'Unbalanced journal entry: debit=% credit=%', v_total_debit, v_total_credit
      USING ERRCODE = '22000';
  END IF;

  RETURN v_je_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Atomic Workflows (POS Checkout, Draft, Issue, Payment, Void, Reprint)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_pos_sale(_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_business_id uuid := (_payload->>'business_id')::uuid;
  v_terminal_id text := NULLIF(btrim(COALESCE(_payload->>'terminal_id', '')), '');
  v_customer_id uuid := NULLIF(btrim(COALESCE(_payload->>'customer_id', '')), '')::uuid;
  v_cust_name text := NULLIF(btrim(COALESCE(_payload->>'customer_registered_name', '')), '');
  v_cust_tin text := NULLIF(btrim(COALESCE(_payload->>'customer_tin', '')), '');
  v_cust_addr text := NULLIF(btrim(COALESCE(_payload->>'customer_address', '')), '');
  v_cust_style text := NULLIF(btrim(COALESCE(_payload->>'customer_business_style', '')), '');
  v_method text := upper(COALESCE(_payload->>'payment_method', 'CASH'));
  v_issue_date date := COALESCE(NULLIF(_payload->>'issue_date', '')::date, CURRENT_DATE);
  v_subtotal numeric(14,2) := round(COALESCE((_payload->>'subtotal')::numeric, 0), 2);
  v_discount numeric(14,2) := round(COALESCE((_payload->>'discount')::numeric, 0), 2);
  v_vatable numeric(14,2) := round(COALESCE((_payload->>'vatable_sales')::numeric, 0), 2);
  v_vat_exempt numeric(14,2) := round(COALESCE((_payload->>'vat_exempt_sales')::numeric, 0), 2);
  v_zero_rated numeric(14,2) := round(COALESCE((_payload->>'zero_rated_sales')::numeric, 0), 2);
  v_vat numeric(14,2) := round(COALESCE((_payload->>'vat_amount')::numeric, 0), 2);
  v_total numeric(14,2) := round(COALESCE((_payload->>'total_amount')::numeric, 0), 2);
  v_tendered numeric(14,2) := round(COALESCE((_payload->>'amount_tendered')::numeric, v_total), 2);
  v_change numeric(14,2) := GREATEST(0, round(v_tendered - v_total, 2));
  v_revenue numeric(14,2) := round(v_total - v_vat, 2);
  v_series_id uuid;
  v_doc_no text;
  v_permit_no text;
  v_pay_ref text;
  v_sale_id uuid;
  v_item jsonb;
  v_qty numeric(14,3);
  v_price numeric(14,2);
  v_line_total numeric(14,2);
  v_tax_type text;
  v_prod_id uuid;
  v_cash_acct text;
  v_je_id uuid;
  v_snapshot jsonb;
BEGIN
  IF NOT public.is_business_member(v_business_id) THEN
    RAISE EXCEPTION 'Unauthorized workspace access' USING ERRCODE = '42501';
  END IF;

  IF v_total >= 1000 AND v_customer_id IS NULL AND v_cust_name IS NULL THEN
    RAISE EXCEPTION 'Customer registered name is required for Sales Invoices of 1,000 PHP or more.'
      USING ERRCODE = '22023';
  END IF;

  IF v_tendered + 0.009 < v_total THEN
    RAISE EXCEPTION 'Amount tendered must be at least the total amount due.'
      USING ERRCODE = '22023';
  END IF;

  SELECT nd.series_id, nd.document_number, nd.permit_no
    INTO v_series_id, v_doc_no, v_permit_no
    FROM public.next_document_number(v_business_id, 'POS', v_terminal_id) nd;

  v_pay_ref := public.next_payment_reference(v_business_id);

  v_snapshot := jsonb_build_object(
    'document_number', v_doc_no,
    'channel', 'POS',
    'permit_no', v_permit_no,
    'issue_date', v_issue_date,
    'customer_registered_name', v_cust_name,
    'customer_tin', v_cust_tin,
    'customer_address', v_cust_addr,
    'customer_business_style', v_cust_style,
    'vatable_sales', v_vatable,
    'vat_exempt_sales', v_vat_exempt,
    'zero_rated_sales', v_zero_rated,
    'vat_amount', v_vat,
    'total_amount', v_total,
    'amount_tendered', v_tendered,
    'change_amount', v_change,
    'payment_method', v_method,
    'payment_reference_no', v_pay_ref,
    'items', COALESCE(_payload->'items', '[]'::jsonb)
  );

  INSERT INTO public.sales (
    business_id, customer_id, sale_number, document_number, channel,
    sale_type, status, payment_method, payment_status, document_status,
    document_series_id, customer_registered_name, customer_tin, customer_address,
    customer_business_style, sale_date, issue_date, due_date, payment_terms,
    subtotal, discount, tax, total, paid,
    vatable_sales, vat_exempt_sales, zero_rated_sales, vat_amount,
    ewt_rate, ewt_amount, total_amount, amount_paid, balance_due,
    reprint_count, print_snapshot, notes, created_by, finalized_at
  )
  VALUES (
    v_business_id, v_customer_id, v_doc_no, v_doc_no, 'POS',
    'walk_in', 'completed', lower(v_method), 'paid', 'DRAFT',
    v_series_id, v_cust_name, v_cust_tin, v_cust_addr,
    v_cust_style, v_issue_date, v_issue_date, v_issue_date, 'DUE_ON_RECEIPT',
    v_subtotal, v_discount, v_vat, v_total, v_total,
    v_vatable, v_vat_exempt, v_zero_rated, v_vat,
    0, 0, v_total, v_total, 0,
    0, v_snapshot, _payload->>'notes', auth.uid(), NULL
  )
  RETURNING id INTO v_sale_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(_payload->'items', '[]'::jsonb))
  LOOP
    v_qty := COALESCE((v_item->>'quantity')::numeric, 1);
    v_price := round(COALESCE((v_item->>'unit_price')::numeric, 0), 2);
    v_line_total := round(COALESCE((v_item->>'line_total')::numeric, v_qty * v_price), 2);
    v_tax_type := COALESCE(NULLIF(upper(v_item->>'tax_type'), ''), 'VATABLE');
    v_prod_id := NULLIF(btrim(COALESCE(v_item->>'product_id', '')), '')::uuid;

    INSERT INTO public.sale_items (
      business_id, sale_id, product_id, product_name, description,
      quantity, unit_price, tax_type, line_total, total
    )
    VALUES (
      v_business_id, v_sale_id, v_prod_id, v_item->>'description', v_item->>'description',
      v_qty, v_price, v_tax_type, v_line_total, v_line_total
    );

    IF v_prod_id IS NOT NULL THEN
      INSERT INTO public.inventory_movements (
        business_id, product_id, type, quantity,
        reference, reference_type, reference_id, notes, created_by
      )
      VALUES (
        v_business_id, v_prod_id, 'sale', abs(v_qty),
        v_doc_no, 'sale', v_sale_id, 'POS Sales Invoice ' || v_doc_no, auth.uid()
      );
    END IF;
  END LOOP;

  UPDATE public.sales
    SET document_status = 'PAID',
        finalized_at = now(),
        updated_at = now()
    WHERE id = v_sale_id;

  INSERT INTO public.sale_payments (
    business_id, sale_id, payment_reference_no, method,
    amount, tendered, change_given, amount_applied, notes, created_by
  )
  VALUES (
    v_business_id, v_sale_id, v_pay_ref, lower(v_method),
    v_total, v_tendered, v_change, v_total, _payload->>'notes', auth.uid()
  );

  v_cash_acct := CASE WHEN v_method = 'CASH' THEN '1010' ELSE '1020' END;
  v_je_id := public.post_sales_journal_entry(
    v_business_id,
    'sales_document',
    v_sale_id,
    v_issue_date,
    'POS Sales Invoice ' || v_doc_no,
    jsonb_build_array(
      jsonb_build_object('account_code', v_cash_acct, 'debit', v_total, 'credit', 0, 'memo', v_pay_ref),
      jsonb_build_object('account_code', '4000', 'debit', 0, 'credit', v_revenue, 'memo', 'Sales Revenue'),
      jsonb_build_object('account_code', '2100', 'debit', 0, 'credit', v_vat, 'memo', 'Output VAT 12%')
    )
  );

  INSERT INTO public.audit_logs (
    business_id, user_id, action, module, record_id, document_number, payload_snapshot
  )
  VALUES (
    v_business_id, auth.uid(), 'ISSUE_INVOICE', 'bir_sales_journal', v_sale_id::text, v_doc_no, v_snapshot
  );

  RETURN jsonb_build_object(
    'sales_document_id', v_sale_id,
    'document_number', v_doc_no,
    'payment_reference_no', v_pay_ref,
    'journal_entry_id', v_je_id,
    'status', 'PAID',
    'total_amount', v_total,
    'amount_tendered', v_tendered,
    'change_amount', v_change
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.save_sales_invoice_draft(_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_business_id uuid := (_payload->>'business_id')::uuid;
  v_sale_id uuid := NULLIF(btrim(COALESCE(_payload->>'sales_document_id', '')), '')::uuid;
  v_customer_id uuid := NULLIF(btrim(COALESCE(_payload->>'customer_id', '')), '')::uuid;
  v_issue_date date := COALESCE(NULLIF(_payload->>'issue_date', '')::date, CURRENT_DATE);
  v_due_date date := NULLIF(_payload->>'due_date', '')::date;
  v_terms text := COALESCE(NULLIF(_payload->>'payment_terms', ''), 'NET_15');
  v_subtotal numeric(14,2) := round(COALESCE((_payload->>'subtotal')::numeric, 0), 2);
  v_discount numeric(14,2) := round(COALESCE((_payload->>'discount')::numeric, 0), 2);
  v_vatable numeric(14,2) := round(COALESCE((_payload->>'vatable_sales')::numeric, 0), 2);
  v_vat_exempt numeric(14,2) := round(COALESCE((_payload->>'vat_exempt_sales')::numeric, 0), 2);
  v_zero_rated numeric(14,2) := round(COALESCE((_payload->>'zero_rated_sales')::numeric, 0), 2);
  v_vat numeric(14,2) := round(COALESCE((_payload->>'vat_amount')::numeric, 0), 2);
  v_ewt_rate numeric(6,4) := COALESCE((_payload->>'ewt_rate')::numeric, 0);
  v_ewt_amount numeric(14,2) := round(COALESCE((_payload->>'ewt_amount')::numeric, 0), 2);
  v_total numeric(14,2) := round(COALESCE((_payload->>'total_amount')::numeric, 0), 2);
  v_item jsonb;
  v_qty numeric(14,3);
  v_price numeric(14,2);
  v_line_total numeric(14,2);
BEGIN
  IF NOT public.is_business_member(v_business_id) THEN
    RAISE EXCEPTION 'Unauthorized workspace access' USING ERRCODE = '42501';
  END IF;

  IF v_sale_id IS NULL THEN
    INSERT INTO public.sales (
      business_id, customer_id, sale_number, document_number, channel,
      sale_type, status, payment_method, payment_status, document_status,
      customer_registered_name, customer_tin, customer_address, customer_business_style,
      sale_date, issue_date, due_date, payment_terms,
      subtotal, discount, tax, total, paid,
      vatable_sales, vat_exempt_sales, zero_rated_sales, vat_amount,
      ewt_rate, ewt_amount, total_amount, amount_paid, balance_due,
      notes, created_by
    )
    VALUES (
      v_business_id, v_customer_id, 'DRAFT-' || substr(gen_random_uuid()::text, 1, 8), NULL, 'INVOICING',
      'invoice', 'draft', 'credit', 'unpaid', 'DRAFT',
      NULLIF(btrim(COALESCE(_payload->>'customer_registered_name', '')), ''),
      NULLIF(btrim(COALESCE(_payload->>'customer_tin', '')), ''),
      NULLIF(btrim(COALESCE(_payload->>'customer_address', '')), ''),
      NULLIF(btrim(COALESCE(_payload->>'customer_business_style', '')), ''),
      v_issue_date, v_issue_date, v_due_date, v_terms,
      v_subtotal, v_discount, v_vat, v_total, 0,
      v_vatable, v_vat_exempt, v_zero_rated, v_vat,
      v_ewt_rate, v_ewt_amount, v_total, 0, GREATEST(0, v_total - v_ewt_amount),
      _payload->>'notes', auth.uid()
    )
    RETURNING id INTO v_sale_id;
  ELSE
    UPDATE public.sales
      SET customer_id = v_customer_id,
          customer_registered_name = NULLIF(btrim(COALESCE(_payload->>'customer_registered_name', '')), ''),
          customer_tin = NULLIF(btrim(COALESCE(_payload->>'customer_tin', '')), ''),
          customer_address = NULLIF(btrim(COALESCE(_payload->>'customer_address', '')), ''),
          customer_business_style = NULLIF(btrim(COALESCE(_payload->>'customer_business_style', '')), ''),
          issue_date = v_issue_date,
          due_date = v_due_date,
          payment_terms = v_terms,
          subtotal = v_subtotal,
          discount = v_discount,
          tax = v_vat,
          total = v_total,
          vatable_sales = v_vatable,
          vat_exempt_sales = v_vat_exempt,
          zero_rated_sales = v_zero_rated,
          vat_amount = v_vat,
          ewt_rate = v_ewt_rate,
          ewt_amount = v_ewt_amount,
          total_amount = v_total,
          balance_due = GREATEST(0, v_total - v_ewt_amount),
          notes = _payload->>'notes',
          updated_at = now()
      WHERE id = v_sale_id
        AND business_id = v_business_id
        AND document_status = 'DRAFT';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Draft invoice not found or already finalized.' USING ERRCODE = '22023';
    END IF;

    DELETE FROM public.sale_items WHERE sale_id = v_sale_id AND business_id = v_business_id;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(_payload->'items', '[]'::jsonb))
  LOOP
    v_qty := COALESCE((v_item->>'quantity')::numeric, 1);
    v_price := round(COALESCE((v_item->>'unit_price')::numeric, 0), 2);
    v_line_total := round(COALESCE((v_item->>'line_total')::numeric, v_qty * v_price), 2);

    INSERT INTO public.sale_items (
      business_id, sale_id, product_id, product_name, description,
      quantity, unit_price, tax_type, line_total, total
    )
    VALUES (
      v_business_id, v_sale_id,
      NULLIF(btrim(COALESCE(v_item->>'product_id', '')), '')::uuid,
      v_item->>'description', v_item->>'description',
      v_qty, v_price,
      COALESCE(NULLIF(upper(v_item->>'tax_type'), ''), 'VATABLE'),
      v_line_total, v_line_total
    );
  END LOOP;

  RETURN jsonb_build_object('sales_document_id', v_sale_id, 'status', 'DRAFT');
END;
$$;

CREATE OR REPLACE FUNCTION public.issue_sales_invoice(_sale_id uuid)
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
  v_item record;
  v_items_json jsonb;
  v_snapshot jsonb;
  v_revenue numeric(14,2);
  v_je_id uuid;
BEGIN
  SELECT * INTO v_sale FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.is_business_member(v_sale.business_id) THEN
    RAISE EXCEPTION 'Unauthorized workspace access' USING ERRCODE = '42501';
  END IF;
  IF v_sale.document_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Only DRAFT invoices can be issued.' USING ERRCODE = '22023';
  END IF;
  IF v_sale.customer_id IS NULL AND length(btrim(COALESCE(v_sale.customer_registered_name, ''))) = 0 THEN
    RAISE EXCEPTION 'Customer Registered Name is required to issue a B2B Sales Invoice.'
      USING ERRCODE = '22023';
  END IF;

  SELECT nd.series_id, nd.document_number, nd.permit_no
    INTO v_series_id, v_doc_no, v_permit_no
    FROM public.next_document_number(v_sale.business_id, 'INVOICING', NULL) nd;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'product_id', si.product_id,
    'description', COALESCE(si.description, si.product_name),
    'quantity', si.quantity,
    'unit_price', si.unit_price,
    'tax_type', si.tax_type,
    'line_total', CASE WHEN si.line_total > 0 THEN si.line_total ELSE si.total END
  )), '[]'::jsonb)
    INTO v_items_json
    FROM public.sale_items si
    WHERE si.sale_id = _sale_id;

  v_snapshot := jsonb_build_object(
    'document_number', v_doc_no,
    'channel', 'INVOICING',
    'permit_no', v_permit_no,
    'issue_date', v_sale.issue_date,
    'due_date', v_sale.due_date,
    'payment_terms', v_sale.payment_terms,
    'customer_registered_name', v_sale.customer_registered_name,
    'customer_tin', v_sale.customer_tin,
    'customer_address', v_sale.customer_address,
    'customer_business_style', v_sale.customer_business_style,
    'vatable_sales', v_sale.vatable_sales,
    'vat_exempt_sales', v_sale.vat_exempt_sales,
    'zero_rated_sales', v_sale.zero_rated_sales,
    'vat_amount', v_sale.vat_amount,
    'ewt_rate', v_sale.ewt_rate,
    'ewt_amount', v_sale.ewt_amount,
    'total_amount', v_sale.total_amount,
    'items', v_items_json
  );

  UPDATE public.sales
    SET document_number = v_doc_no,
        sale_number = v_doc_no,
        document_series_id = v_series_id,
        document_status = 'UNPAID',
        status = 'completed',
        payment_status = 'unpaid',
        amount_paid = 0,
        balance_due = v_sale.total_amount,
        print_snapshot = v_snapshot,
        finalized_at = now(),
        updated_at = now()
    WHERE id = _sale_id;

  FOR v_item IN SELECT * FROM public.sale_items WHERE sale_id = _sale_id AND product_id IS NOT NULL
  LOOP
    INSERT INTO public.inventory_movements (
      business_id, product_id, type, quantity,
      reference, reference_type, reference_id, notes, created_by
    )
    VALUES (
      v_sale.business_id, v_item.product_id, 'sale', abs(v_item.quantity),
      v_doc_no, 'sale', _sale_id, 'Sales Invoice ' || v_doc_no, auth.uid()
    );
  END LOOP;

  v_revenue := round(v_sale.total_amount - v_sale.vat_amount, 2);
  v_je_id := public.post_sales_journal_entry(
    v_sale.business_id,
    'sales_document',
    _sale_id,
    v_sale.issue_date,
    'Sales Invoice ' || v_doc_no,
    jsonb_build_array(
      jsonb_build_object('account_code', '1200', 'debit', v_sale.total_amount, 'credit', 0, 'memo', 'Accounts Receivable ' || v_doc_no),
      jsonb_build_object('account_code', '4000', 'debit', 0, 'credit', v_revenue, 'memo', 'Sales Revenue'),
      jsonb_build_object('account_code', '2100', 'debit', 0, 'credit', v_sale.vat_amount, 'memo', 'Output VAT 12%')
    )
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
    'status', 'UNPAID',
    'journal_entry_id', v_je_id,
    'balance_due', v_sale.total_amount
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_document_payment(_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sale_id uuid := (_payload->>'sales_document_id')::uuid;
  v_sale public.sales%ROWTYPE;
  v_method text := upper(COALESCE(_payload->>'payment_method', 'BANK_TRANSFER'));
  v_pay_date date := COALESCE(NULLIF(_payload->>'payment_date', '')::date, CURRENT_DATE);
  v_applied numeric(14,2) := round(COALESCE((_payload->>'amount_applied')::numeric, 0), 2);
  v_ewt numeric(14,2) := round(COALESCE((_payload->>'ewt_withheld_amount')::numeric, 0), 2);
  v_tendered numeric(14,2) := round(COALESCE((_payload->>'amount_tendered')::numeric, v_applied), 2);
  v_change numeric(14,2) := GREATEST(0, round(v_tendered - v_applied, 2));
  v_cert_no text := NULLIF(btrim(COALESCE(_payload->>'ewt_certificate_no', '')), '');
  v_notes text := NULLIF(btrim(COALESCE(_payload->>'notes', '')), '');
  v_pay_ref text;
  v_payment_id uuid;
  v_new_paid numeric(14,2);
  v_new_balance numeric(14,2);
  v_new_status text;
  v_settled numeric(14,2);
  v_cash_acct text;
  v_je_id uuid;
BEGIN
  SELECT * INTO v_sale FROM public.sales WHERE id = v_sale_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sales document not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.is_business_member(v_sale.business_id) THEN
    RAISE EXCEPTION 'Unauthorized workspace access' USING ERRCODE = '42501';
  END IF;
  IF v_sale.document_status NOT IN ('UNPAID', 'PARTIAL') THEN
    RAISE EXCEPTION 'Payments can only be recorded on UNPAID or PARTIAL invoices.' USING ERRCODE = '22023';
  END IF;

  v_settled := round(v_applied + v_ewt, 2);
  IF v_settled <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.' USING ERRCODE = '22023';
  END IF;
  IF v_settled > v_sale.balance_due + 0.01 THEN
    RAISE EXCEPTION 'Payment plus withholding tax exceeds remaining balance due.' USING ERRCODE = '22023';
  END IF;

  v_pay_ref := public.next_payment_reference(v_sale.business_id);

  INSERT INTO public.sale_payments (
    business_id, sale_id, payment_reference_no, method,
    amount, tendered, change_given, amount_applied,
    ewt_withheld_amount, ewt_certificate_no, notes, paid_at, created_by
  )
  VALUES (
    v_sale.business_id, v_sale_id, v_pay_ref, lower(v_method),
    v_applied, v_tendered, v_change, v_applied,
    v_ewt, v_cert_no, v_notes, (v_pay_date::timestamptz), auth.uid()
  )
  RETURNING id INTO v_payment_id;

  v_new_paid := round(v_sale.amount_paid + v_settled, 2);
  v_new_balance := GREATEST(0, round(v_sale.total_amount - v_new_paid, 2));
  v_new_status := CASE WHEN v_new_balance <= 0.009 THEN 'PAID' ELSE 'PARTIAL' END;

  UPDATE public.sales
    SET amount_paid = v_new_paid,
        paid = v_new_paid,
        balance_due = CASE WHEN v_new_status = 'PAID' THEN 0 ELSE v_new_balance END,
        document_status = v_new_status,
        payment_status = lower(v_new_status),
        updated_at = now()
    WHERE id = v_sale_id;

  v_cash_acct := CASE WHEN v_method = 'CASH' THEN '1010' ELSE '1020' END;
  v_je_id := public.post_sales_journal_entry(
    v_sale.business_id,
    'payment',
    v_payment_id,
    v_pay_date,
    'Collection ' || v_pay_ref || ' for ' || v_sale.document_number,
    jsonb_build_array(
      jsonb_build_object('account_code', v_cash_acct, 'debit', v_applied, 'credit', 0, 'memo', v_pay_ref),
      jsonb_build_object('account_code', '1350', 'debit', v_ewt, 'credit', 0, 'memo', COALESCE('Form 2307: ' || v_cert_no, 'CWT')),
      jsonb_build_object('account_code', '1200', 'debit', 0, 'credit', v_settled, 'memo', 'Settle AR ' || v_sale.document_number)
    )
  );

  INSERT INTO public.audit_logs (
    business_id, user_id, action, module, record_id, document_number, payload_snapshot
  )
  VALUES (
    v_sale.business_id, auth.uid(), 'RECORD_PAYMENT', 'bir_sales_journal', v_payment_id::text, v_sale.document_number,
    jsonb_build_object(
      'payment_reference_no', v_pay_ref,
      'document_number', v_sale.document_number,
      'payment_method', v_method,
      'amount_applied', v_applied,
      'ewt_withheld_amount', v_ewt,
      'ewt_certificate_no', v_cert_no,
      'balance_due', CASE WHEN v_new_status = 'PAID' THEN 0 ELSE v_new_balance END,
      'status', v_new_status
    )
  );

  RETURN jsonb_build_object(
    'payment_id', v_payment_id,
    'payment_reference_no', v_pay_ref,
    'sales_document_id', v_sale_id,
    'document_number', v_sale.document_number,
    'status', v_new_status,
    'amount_paid', v_new_paid,
    'balance_due', CASE WHEN v_new_status = 'PAID' THEN 0 ELSE v_new_balance END,
    'journal_entry_id', v_je_id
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

  -- Restore deducted stock via reversing inventory movements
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

  -- Reverse all posted journal entries linked to this invoice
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

CREATE OR REPLACE FUNCTION public.log_document_reprint(_sale_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sale public.sales%ROWTYPE;
  v_next_count integer;
BEGIN
  SELECT * INTO v_sale FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sales document not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.is_business_member(v_sale.business_id) THEN
    RAISE EXCEPTION 'Unauthorized workspace access' USING ERRCODE = '42501';
  END IF;

  v_next_count := v_sale.reprint_count + 1;
  UPDATE public.sales
    SET reprint_count = v_next_count,
        updated_at = now()
    WHERE id = _sale_id;

  INSERT INTO public.audit_logs (
    business_id, user_id, action, module, record_id, document_number, payload_snapshot
  )
  VALUES (
    v_sale.business_id, auth.uid(), 'REPRINT', 'bir_sales_journal', _sale_id::text, v_sale.document_number,
    jsonb_build_object('document_number', v_sale.document_number, 'reprint_count', v_next_count)
  );

  RETURN jsonb_build_object(
    'sales_document_id', _sale_id,
    'document_number', v_sale.document_number,
    'reprint_count', v_next_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.next_document_number(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.next_payment_reference(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_pos_sale(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_sales_invoice_draft(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.issue_sales_invoice(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_document_payment(jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_sales_document(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.log_document_reprint(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.complete_pos_sale(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_sales_invoice_draft(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.issue_sales_invoice(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_document_payment(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_sales_document(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.log_document_reprint(uuid) TO authenticated;

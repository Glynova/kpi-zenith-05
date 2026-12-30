-- Z-Reading reconciliation parity, strict sequential non-resettable numbering,
-- shift-aware duplicate-close guard, and BIR POS terminal metadata overrides.

-- 1. Persist full cash drawer components on z_readings and x_readings.
ALTER TABLE public.z_readings
  ADD COLUMN IF NOT EXISTS cash_sales numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cash_added numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cash_removed numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cash_refunds numeric NOT NULL DEFAULT 0;

ALTER TABLE public.x_readings
  ADD COLUMN IF NOT EXISTS cash_sales numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cash_refunds numeric NOT NULL DEFAULT 0;

-- 2. Preserve legacy duplicate Z-0001 rows unchanged; enforce strict uniqueness going forward.
ALTER TABLE public.z_readings
  ADD COLUMN IF NOT EXISTS sequence_enforced boolean NOT NULL DEFAULT false;

ALTER TABLE public.z_readings
  ALTER COLUMN sequence_enforced SET DEFAULT true;

CREATE UNIQUE INDEX IF NOT EXISTS z_readings_number_enforced_idx
  ON public.z_readings (
    business_id,
    COALESCE(register_id, '00000000-0000-0000-0000-000000000000'::uuid),
    z_number
  )
  WHERE sequence_enforced;

-- 3. Optional BIR POS header metadata defaults & per-register terminal overrides.
ALTER TABLE public.business_compliance
  ADD COLUMN IF NOT EXISTS pos_serial_no text;

ALTER TABLE public.cash_registers
  ADD COLUMN IF NOT EXISTS machine_id_no text,
  ADD COLUMN IF NOT EXISTS serial_number text,
  ADD COLUMN IF NOT EXISTS pos_ptu_no text;

-- 4. Guard z_readings inserts atomically so duplicate z_numbers can never be created going forward.
CREATE OR REPLACE FUNCTION public.guard_z_reading_sequence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_zero_uuid constant uuid := '00000000-0000-0000-0000-000000000000'::uuid;
BEGIN
  NEW.sequence_enforced := true;

  INSERT INTO public.business_compliance (business_id)
  VALUES (NEW.business_id)
  ON CONFLICT DO NOTHING;

  PERFORM 1
    FROM public.business_compliance
   WHERE business_id = NEW.business_id
   FOR UPDATE;

  IF EXISTS (
    SELECT 1
      FROM public.z_readings z
     WHERE z.business_id = NEW.business_id
       AND COALESCE(z.register_id, v_zero_uuid) = COALESCE(NEW.register_id, v_zero_uuid)
       AND z.z_number = NEW.z_number
       AND z.sequence_enforced
  ) THEN
    RAISE EXCEPTION 'Duplicate Z-Reading number Z-% for this register scope',
      LPAD(NEW.z_number::text, 4, '0');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS z_readings_sequence_guard ON public.z_readings;
CREATE TRIGGER z_readings_sequence_guard
  BEFORE INSERT ON public.z_readings
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_z_reading_sequence();

-- 5. Helper predicate identifying manual drawer pay-ins / pay-outs (never automatic cash sales).
CREATE OR REPLACE FUNCTION public.is_manual_cash_drawer_txn(
  _type text,
  _category text,
  _description text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT COALESCE(LOWER(TRIM(_category)), '') NOT IN ('sales', 'sale', 'sale_refund', 'refund')
     AND NOT (
       LOWER(TRIM(COALESCE(_type, ''))) = 'in'
       AND COALESCE(_description, '') ILIKE 'Cash from %'
     );
$$;

-- 6. Update z_reading_preview to normalize tender keys lowercase and expose separated cash components.
CREATE OR REPLACE FUNCTION public.z_reading_preview(
  _business_id uuid,
  _date date,
  _register_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r jsonb;
  pays jsonb;
  stat_disc jsonb;
  v_last_gt numeric := 0;
  v_cash_sales numeric := 0;
  v_cash_refunds numeric := 0;
  v_cash_added numeric := 0;
  v_cash_removed numeric := 0;
  v_opening_cash numeric := 0;
  v_expected_cash numeric := 0;
BEGIN
  IF NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'Not a member of this business';
  END IF;

  SELECT COALESCE(bc.last_grand_total, 0)
    INTO v_last_gt
    FROM public.business_compliance bc
   WHERE bc.business_id = _business_id;
  v_last_gt := COALESCE(v_last_gt, 0);

  IF _register_id IS NOT NULL THEN
    SELECT COALESCE(opening_cash, 0)
      INTO v_opening_cash
      FROM public.cash_registers
     WHERE id = _register_id AND business_id = _business_id;
  END IF;
  v_opening_cash := COALESCE(v_opening_cash, 0);

  SELECT COALESCE(jsonb_object_agg(method, amt), '{}'::jsonb)
    INTO pays
    FROM (
      SELECT LOWER(TRIM(COALESCE(p.method, 'cash'))) AS method,
             ROUND(SUM(CASE WHEN p.is_refund THEN -p.amount ELSE p.amount END), 2) AS amt
        FROM public.sale_payments p
        JOIN public.sales s ON s.id = p.sale_id
       WHERE s.business_id = _business_id
         AND s.inventory_posted
         AND s.status <> 'voided'
         AND s.sale_date = _date
         AND (_register_id IS NULL OR s.register_id IS NOT DISTINCT FROM _register_id)
       GROUP BY LOWER(TRIM(COALESCE(p.method, 'cash')))
    ) x;

  SELECT
    ROUND(COALESCE(SUM(p.amount) FILTER (WHERE NOT p.is_refund), 0), 2),
    ROUND(COALESCE(SUM(p.amount) FILTER (WHERE p.is_refund), 0), 2)
    INTO v_cash_sales, v_cash_refunds
    FROM public.sale_payments p
    JOIN public.sales s ON s.id = p.sale_id
   WHERE s.business_id = _business_id
     AND s.inventory_posted
     AND s.status <> 'voided'
     AND s.sale_date = _date
     AND LOWER(TRIM(COALESCE(p.method, ''))) = 'cash'
     AND (_register_id IS NULL OR s.register_id IS NOT DISTINCT FROM _register_id);

  SELECT
    ROUND(COALESCE(SUM(ct.amount) FILTER (WHERE LOWER(TRIM(ct.type)) IN ('cash_in', 'in')), 0), 2),
    ROUND(COALESCE(SUM(ct.amount) FILTER (WHERE LOWER(TRIM(ct.type)) IN ('cash_out', 'out')), 0), 2)
    INTO v_cash_added, v_cash_removed
    FROM public.cash_transactions ct
   WHERE ct.business_id = _business_id
     AND ct.transaction_date = _date
     AND public.is_manual_cash_drawer_txn(ct.type, ct.category, ct.description);

  v_expected_cash := GREATEST(
    0,
    ROUND(
      COALESCE(v_opening_cash, 0)
      + COALESCE(v_cash_sales, 0)
      + COALESCE(v_cash_added, 0)
      - COALESCE(v_cash_removed, 0)
      - COALESCE(v_cash_refunds, 0),
      2
    )
  );

  SELECT COALESCE(jsonb_object_agg(statutory_discount_type, amount), '{}'::jsonb)
    INTO stat_disc
    FROM (
      SELECT statutory_discount_type, SUM(statutory_discount_amount) AS amount
        FROM public.sales
       WHERE business_id = _business_id
         AND inventory_posted
         AND sale_date = _date
         AND status <> 'voided'
         AND document_type IN ('sale', 'pos_sale')
         AND statutory_discount_type IS NOT NULL
         AND (_register_id IS NULL OR register_id IS NOT DISTINCT FROM _register_id)
       GROUP BY statutory_discount_type
    ) d;

  SELECT jsonb_build_object(
    'reading_date', _date,
    'reset_counter', 0,
    'transaction_count', count(*) FILTER (WHERE status <> 'voided' AND document_type IN ('sale', 'pos_sale')),
    'beginning_invoice', min(sale_number) FILTER (WHERE document_type IN ('sale', 'pos_sale')),
    'ending_invoice', max(sale_number) FILTER (WHERE document_type IN ('sale', 'pos_sale')),
    'beginning_grand_total', COALESCE(min(grand_total_before) FILTER (WHERE grand_total_before IS NOT NULL), v_last_gt),
    'ending_grand_total', COALESCE(max(grand_total_after) FILTER (WHERE grand_total_after IS NOT NULL), v_last_gt),
    'gross_sales', COALESCE(sum(subtotal) FILTER (WHERE status <> 'voided' AND document_type IN ('sale', 'pos_sale')), 0),
    'vatable_sales', COALESCE(sum(vatable_amount) FILTER (WHERE status <> 'voided' AND document_type IN ('sale', 'pos_sale')), 0),
    'vat_amount', COALESCE(sum(vat_amount) FILTER (WHERE status <> 'voided' AND document_type IN ('sale', 'pos_sale')), 0),
    'vat_exempt_sales', COALESCE(sum(vat_exempt_amount) FILTER (WHERE status <> 'voided' AND document_type IN ('sale', 'pos_sale')), 0),
    'zero_rated_sales', COALESCE(sum(zero_rated_amount) FILTER (WHERE status <> 'voided' AND document_type IN ('sale', 'pos_sale')), 0),
    'non_vat_sales', COALESCE(sum(non_vat_amount) FILTER (WHERE status <> 'voided' AND document_type IN ('sale', 'pos_sale')), 0),
    'discounts', COALESCE(sum(discount) FILTER (WHERE status <> 'voided' AND document_type IN ('sale', 'pos_sale')), 0),
    'statutory_discounts', stat_disc,
    'voids', COALESCE(sum(total) FILTER (WHERE status = 'voided'), 0),
    'void_count', count(*) FILTER (WHERE status = 'voided'),
    'refunds', COALESCE(sum(total) FILTER (WHERE status <> 'voided' AND document_type NOT IN ('sale', 'pos_sale', 'quote', 'sales_order')), 0),
    'net_sales', COALESCE(sum(total) FILTER (WHERE status <> 'voided' AND document_type IN ('sale', 'pos_sale')), 0)
               - COALESCE(sum(total) FILTER (WHERE status <> 'voided' AND document_type NOT IN ('sale', 'pos_sale', 'quote', 'sales_order')), 0),
    'payment_totals', pays,
    'opening_cash', ROUND(COALESCE(v_opening_cash, 0), 2),
    'cash_sales', ROUND(COALESCE(v_cash_sales, 0), 2),
    'cash_added', ROUND(COALESCE(v_cash_added, 0), 2),
    'cash_removed', ROUND(COALESCE(v_cash_removed, 0), 2),
    'cash_refunds', ROUND(COALESCE(v_cash_refunds, 0), 2),
    'expected_cash', v_expected_cash
  )
    INTO r
    FROM public.sales
   WHERE business_id = _business_id
     AND inventory_posted
     AND sale_date = _date
     AND (_register_id IS NULL OR register_id IS NOT DISTINCT FROM _register_id);

  RETURN r;
END;
$$;
REVOKE ALL ON FUNCTION public.z_reading_preview(uuid, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.z_reading_preview(uuid, date, uuid) TO authenticated;

-- 7. Update close_day_z with atomic locking, shift-aware duplicate close guard,
--    lowercase-safe cash tender calculation, separated drawer components, and counted cash capture.
DROP FUNCTION IF EXISTS public.close_day_z(uuid, date, uuid);

CREATE OR REPLACE FUNCTION public.close_day_z(
  _business_id uuid,
  _date date,
  _register_id uuid DEFAULT NULL,
  _counted_cash numeric DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  p jsonb;
  n integer;
  zid uuid;
  loc uuid;
  v_open_cash numeric := 0;
  v_reg_status text;
  v_reg_opened_at timestamptz;
  v_last_z_created_at timestamptz;
  v_cash_sales numeric := 0;
  v_cash_added numeric := 0;
  v_cash_removed numeric := 0;
  v_cash_refunds numeric := 0;
  v_expected_cash numeric := 0;
  v_counted_cash numeric;
  v_cash_variance numeric;
  v_actor text;
BEGIN
  IF NOT public.can_manage_sensitive(_business_id) THEN
    RAISE EXCEPTION 'Only an owner, admin or manager can close the day';
  END IF;
  IF _date > public.business_today(_business_id) THEN
    RAISE EXCEPTION 'Cannot close a future day';
  END IF;

  INSERT INTO public.business_compliance (business_id)
  VALUES (_business_id)
  ON CONFLICT DO NOTHING;

  PERFORM 1 FROM public.business_compliance WHERE business_id = _business_id FOR UPDATE;

  IF _register_id IS NOT NULL THEN
    SELECT location_id, COALESCE(opening_cash, 0), status, opened_at
      INTO loc, v_open_cash, v_reg_status, v_reg_opened_at
      FROM public.cash_registers
     WHERE id = _register_id AND business_id = _business_id
     FOR UPDATE;
  END IF;

  SELECT max(created_at)
    INTO v_last_z_created_at
    FROM public.z_readings
   WHERE business_id = _business_id
     AND register_id IS NOT DISTINCT FROM _register_id
     AND reading_date = _date;

  IF v_last_z_created_at IS NOT NULL THEN
    IF _register_id IS NULL THEN
      RAISE EXCEPTION 'This day is already closed for all registers';
    ELSIF COALESCE(v_reg_status, 'closed') <> 'open'
       OR v_reg_opened_at IS NULL
       OR v_reg_opened_at <= v_last_z_created_at THEN
      RAISE EXCEPTION 'This day is already closed for this register. Open a new shift before closing again.';
    END IF;
  END IF;

  p := public.z_reading_preview(_business_id, _date, _register_id);

  SELECT COALESCE(max(z_number), 0) + 1
    INTO n
    FROM public.z_readings
   WHERE business_id = _business_id
     AND register_id IS NOT DISTINCT FROM _register_id;

  v_open_cash := ROUND(COALESCE(v_open_cash, 0), 2);
  v_cash_sales := ROUND(COALESCE((p->>'cash_sales')::numeric, 0), 2);
  v_cash_added := ROUND(COALESCE((p->>'cash_added')::numeric, 0), 2);
  v_cash_removed := ROUND(COALESCE((p->>'cash_removed')::numeric, 0), 2);
  v_cash_refunds := ROUND(COALESCE((p->>'cash_refunds')::numeric, 0), 2);
  v_expected_cash := GREATEST(
    0,
    ROUND(v_open_cash + v_cash_sales + v_cash_added - v_cash_removed - v_cash_refunds, 2)
  );

  IF _counted_cash IS NOT NULL THEN
    v_counted_cash := ROUND(_counted_cash, 2);
    v_cash_variance := ROUND(v_counted_cash - v_expected_cash, 2);
  END IF;

  SELECT full_name INTO v_actor FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.z_readings (
    business_id, location_id, register_id, z_number, reset_counter, reading_date,
    beginning_invoice, ending_invoice, transaction_count,
    beginning_grand_total, ending_grand_total,
    gross_sales, vatable_sales, vat_amount, vat_exempt_sales, zero_rated_sales, non_vat_sales,
    discounts, statutory_discounts, voids, void_count, refunds, net_sales, payment_totals,
    opening_cash, cash_sales, cash_added, cash_removed, cash_refunds,
    expected_cash, counted_cash, cash_variance, generated_by_name, sequence_enforced
  )
  VALUES (
    _business_id, loc, _register_id, n, 0, _date,
    p->>'beginning_invoice', p->>'ending_invoice', COALESCE((p->>'transaction_count')::int, 0),
    COALESCE((p->>'beginning_grand_total')::numeric, 0), COALESCE((p->>'ending_grand_total')::numeric, 0),
    COALESCE((p->>'gross_sales')::numeric, 0), COALESCE((p->>'vatable_sales')::numeric, 0),
    COALESCE((p->>'vat_amount')::numeric, 0), COALESCE((p->>'vat_exempt_sales')::numeric, 0),
    COALESCE((p->>'zero_rated_sales')::numeric, 0), COALESCE((p->>'non_vat_sales')::numeric, 0),
    COALESCE((p->>'discounts')::numeric, 0), COALESCE(p->'statutory_discounts', '{}'::jsonb),
    COALESCE((p->>'voids')::numeric, 0), COALESCE((p->>'void_count')::int, 0),
    COALESCE((p->>'refunds')::numeric, 0), COALESCE((p->>'net_sales')::numeric, 0),
    COALESCE(p->'payment_totals', '{}'::jsonb),
    v_open_cash, v_cash_sales, v_cash_added, v_cash_removed, v_cash_refunds,
    v_expected_cash, v_counted_cash, v_cash_variance, v_actor, true
  )
  RETURNING id INTO zid;

  PERFORM public._audit(
    _business_id,
    'Z_CLOSE',
    'daily_close',
    zid::text,
    NULL,
    p || jsonb_build_object(
      'z_number', n,
      'reset_counter', 0,
      'register_id', _register_id,
      'opening_cash', v_open_cash,
      'cash_sales', v_cash_sales,
      'cash_added', v_cash_added,
      'cash_removed', v_cash_removed,
      'cash_refunds', v_cash_refunds,
      'expected_cash', v_expected_cash,
      'counted_cash', v_counted_cash,
      'cash_variance', v_cash_variance
    )
  );

  RETURN zid;
END;
$$;
REVOKE ALL ON FUNCTION public.close_day_z(uuid, date, uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_day_z(uuid, date, uuid, numeric) TO authenticated;

-- 8. Case-insensitive cash tender check inside close_register for parity.
CREATE OR REPLACE FUNCTION public.close_register(_register_id uuid, _actual numeric, _reason text)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  reg public.cash_registers%ROWTYPE;
  expected numeric;
  var numeric;
BEGIN
  SELECT * INTO reg FROM public.cash_registers WHERE id = _register_id FOR UPDATE;
  IF reg.id IS NULL THEN RAISE EXCEPTION 'Register not found'; END IF;
  IF NOT public.can_write_business(reg.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF reg.status <> 'open' THEN RAISE EXCEPTION 'Register is already closed'; END IF;

  SELECT GREATEST(
    0,
    ROUND(
      COALESCE(reg.opening_cash, 0)
      + COALESCE((SELECT SUM(CASE WHEN is_refund THEN -amount ELSE amount END)
                    FROM public.sale_payments
                   WHERE register_id = reg.id
                     AND LOWER(TRIM(COALESCE(method, ''))) = 'cash'), 0)
      + COALESCE((SELECT SUM(CASE WHEN type IN ('cash_in','float') THEN amount ELSE -amount END)
                    FROM public.register_movements
                   WHERE register_id = reg.id), 0),
      2
    )
  ) INTO expected;

  var := ROUND(COALESCE(_actual, 0) - expected, 2);
  IF ABS(var) > 0.009 AND (_reason IS NULL OR _reason = '') THEN
    RAISE EXCEPTION 'A reason is required when the counted cash does not match';
  END IF;

  UPDATE public.cash_registers
     SET status = 'closed', closed_at = now(), expected_cash = expected,
         actual_cash = _actual, variance = var, variance_reason = _reason, updated_at = now()
   WHERE id = reg.id;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (reg.business_id, auth.uid(), 'register_closed', 'sales', reg.name,
          jsonb_build_object('expected', expected, 'actual', _actual, 'variance', var, 'reason', _reason));
  RETURN var;
END;
$$;

NOTIFY pgrst, 'reload schema';

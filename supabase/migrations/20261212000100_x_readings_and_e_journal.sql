-- POS X-Readings, non-resettable Z-Reading continuity, drawer snapshots, and E-Journal support

CREATE TABLE IF NOT EXISTS public.x_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  location_id uuid REFERENCES public.warehouses(id),
  register_id uuid REFERENCES public.cash_registers(id),
  x_number integer NOT NULL,
  reading_date date NOT NULL,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL DEFAULT now(),
  beginning_invoice text,
  ending_invoice text,
  transaction_count integer NOT NULL DEFAULT 0,
  beginning_grand_total numeric NOT NULL DEFAULT 0,
  ending_grand_total numeric NOT NULL DEFAULT 0,
  gross_sales numeric NOT NULL DEFAULT 0,
  vatable_sales numeric NOT NULL DEFAULT 0,
  vat_amount numeric NOT NULL DEFAULT 0,
  vat_exempt_sales numeric NOT NULL DEFAULT 0,
  zero_rated_sales numeric NOT NULL DEFAULT 0,
  non_vat_sales numeric NOT NULL DEFAULT 0,
  discounts numeric NOT NULL DEFAULT 0,
  statutory_discounts jsonb NOT NULL DEFAULT '{}'::jsonb,
  voids numeric NOT NULL DEFAULT 0,
  void_count integer NOT NULL DEFAULT 0,
  refunds numeric NOT NULL DEFAULT 0,
  net_sales numeric NOT NULL DEFAULT 0,
  payment_totals jsonb NOT NULL DEFAULT '{}'::jsonb,
  opening_cash numeric NOT NULL DEFAULT 0,
  cash_added numeric NOT NULL DEFAULT 0,
  cash_removed numeric NOT NULL DEFAULT 0,
  expected_cash numeric NOT NULL DEFAULT 0,
  generated_by_name text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS x_readings_number_idx
  ON public.x_readings (
    business_id,
    COALESCE(register_id, '00000000-0000-0000-0000-000000000000'::uuid),
    x_number
  );

CREATE INDEX IF NOT EXISTS x_readings_business_date_idx
  ON public.x_readings (business_id, reading_date DESC, created_at DESC);

GRANT SELECT ON public.x_readings TO authenticated;
GRANT ALL ON public.x_readings TO service_role;
ALTER TABLE public.x_readings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "members read x" ON public.x_readings;
CREATE POLICY "members read x" ON public.x_readings
  FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

DROP TRIGGER IF EXISTS x_readings_immutable ON public.x_readings;
CREATE TRIGGER x_readings_immutable
  BEFORE UPDATE OR DELETE ON public.x_readings
  FOR EACH ROW EXECUTE FUNCTION public.block_delete();

ALTER TABLE public.z_readings
  ADD COLUMN IF NOT EXISTS reset_counter integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS opening_cash numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS expected_cash numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS counted_cash numeric,
  ADD COLUMN IF NOT EXISTS cash_variance numeric,
  ADD COLUMN IF NOT EXISTS generated_by_name text;

-- Ensure zero-sale days preserve the accumulating grand total instead of falling back to 0.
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
BEGIN
  IF NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'Not a member of this business';
  END IF;

  SELECT COALESCE(bc.last_grand_total, 0)
    INTO v_last_gt
    FROM public.business_compliance bc
   WHERE bc.business_id = _business_id;
  v_last_gt := COALESCE(v_last_gt, 0);

  SELECT COALESCE(jsonb_object_agg(method, amt), '{}'::jsonb)
    INTO pays
    FROM (
      SELECT p.method, SUM(CASE WHEN p.is_refund THEN -p.amount ELSE p.amount END) AS amt
        FROM public.sale_payments p
        JOIN public.sales s ON s.id = p.sale_id
       WHERE s.business_id = _business_id
         AND s.inventory_posted
         AND s.status <> 'voided'
         AND s.sale_date = _date
         AND (_register_id IS NULL OR s.register_id IS NOT DISTINCT FROM _register_id)
       GROUP BY p.method
    ) x;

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
    'payment_totals', pays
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

CREATE OR REPLACE FUNCTION public.x_reading_preview(
  _business_id uuid,
  _date date DEFAULT NULL,
  _register_id uuid DEFAULT NULL,
  _since timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_date date := COALESCE(_date, public.business_today(_business_id));
  v_since timestamptz;
  v_now timestamptz := now();
  v_last_gt numeric := 0;
  pays jsonb;
  stat_disc jsonb;
  r jsonb;
BEGIN
  IF NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'Not a member of this business';
  END IF;

  IF _since IS NOT NULL THEN
    v_since := _since;
  ELSIF _register_id IS NOT NULL THEN
    SELECT COALESCE(
      (SELECT opened_at FROM public.cash_registers WHERE id = _register_id AND business_id = _business_id),
      v_date::timestamptz
    ) INTO v_since;
  ELSE
    v_since := v_date::timestamptz;
  END IF;

  SELECT COALESCE(bc.last_grand_total, 0)
    INTO v_last_gt
    FROM public.business_compliance bc
   WHERE bc.business_id = _business_id;
  v_last_gt := COALESCE(v_last_gt, 0);

  SELECT COALESCE(jsonb_object_agg(method, amt), '{}'::jsonb)
    INTO pays
    FROM (
      SELECT p.method, SUM(CASE WHEN p.is_refund THEN -p.amount ELSE p.amount END) AS amt
        FROM public.sale_payments p
        JOIN public.sales s ON s.id = p.sale_id
       WHERE s.business_id = _business_id
         AND s.inventory_posted
         AND s.status <> 'voided'
         AND s.sale_date = v_date
         AND s.created_at >= v_since
         AND (_register_id IS NULL OR s.register_id IS NOT DISTINCT FROM _register_id)
       GROUP BY p.method
    ) x;

  SELECT COALESCE(jsonb_object_agg(statutory_discount_type, amount), '{}'::jsonb)
    INTO stat_disc
    FROM (
      SELECT statutory_discount_type, SUM(statutory_discount_amount) AS amount
        FROM public.sales
       WHERE business_id = _business_id
         AND inventory_posted
         AND sale_date = v_date
         AND created_at >= v_since
         AND status <> 'voided'
         AND document_type IN ('sale', 'pos_sale')
         AND statutory_discount_type IS NOT NULL
         AND (_register_id IS NULL OR register_id IS NOT DISTINCT FROM _register_id)
       GROUP BY statutory_discount_type
    ) d;

  SELECT jsonb_build_object(
    'reading_date', v_date,
    'period_start', v_since,
    'period_end', v_now,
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
    'payment_totals', pays
  )
    INTO r
    FROM public.sales
   WHERE business_id = _business_id
     AND inventory_posted
     AND sale_date = v_date
     AND created_at >= v_since
     AND (_register_id IS NULL OR register_id IS NOT DISTINCT FROM _register_id);

  RETURN r;
END;
$$;
REVOKE ALL ON FUNCTION public.x_reading_preview(uuid, date, uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.x_reading_preview(uuid, date, uuid, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.generate_x_reading(
  _business_id uuid,
  _date date DEFAULT NULL,
  _register_id uuid DEFAULT NULL,
  _since timestamptz DEFAULT NULL,
  _opening_cash numeric DEFAULT 0,
  _cash_added numeric DEFAULT 0,
  _cash_removed numeric DEFAULT 0,
  _expected_cash numeric DEFAULT 0,
  _generated_by_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_date date := COALESCE(_date, public.business_today(_business_id));
  p jsonb;
  next_x integer;
  loc uuid;
  row_rec public.x_readings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_write_business(_business_id) THEN
    RAISE EXCEPTION 'Not authorized to generate an X-Reading for this business';
  END IF;

  INSERT INTO public.business_compliance (business_id)
  VALUES (_business_id)
  ON CONFLICT DO NOTHING;

  PERFORM 1 FROM public.business_compliance WHERE business_id = _business_id FOR UPDATE;

  p := public.x_reading_preview(_business_id, v_date, _register_id, _since);

  SELECT COALESCE(max(x_number), 0) + 1
    INTO next_x
    FROM public.x_readings
   WHERE business_id = _business_id
     AND register_id IS NOT DISTINCT FROM _register_id;

  IF _register_id IS NOT NULL THEN
    SELECT location_id INTO loc
      FROM public.cash_registers
     WHERE id = _register_id AND business_id = _business_id;
  END IF;

  INSERT INTO public.x_readings (
    business_id, location_id, register_id, x_number, reading_date,
    period_start, period_end,
    beginning_invoice, ending_invoice, transaction_count,
    beginning_grand_total, ending_grand_total,
    gross_sales, vatable_sales, vat_amount, vat_exempt_sales, zero_rated_sales, non_vat_sales,
    discounts, statutory_discounts, voids, void_count, refunds, net_sales, payment_totals,
    opening_cash, cash_added, cash_removed, expected_cash, generated_by_name
  )
  VALUES (
    _business_id, loc, _register_id, next_x, v_date,
    COALESCE(NULLIF(p->>'period_start', '')::timestamptz, now()),
    COALESCE(NULLIF(p->>'period_end', '')::timestamptz, now()),
    NULLIF(p->>'beginning_invoice', ''),
    NULLIF(p->>'ending_invoice', ''),
    COALESCE((p->>'transaction_count')::int, 0),
    COALESCE((p->>'beginning_grand_total')::numeric, 0),
    COALESCE((p->>'ending_grand_total')::numeric, 0),
    COALESCE((p->>'gross_sales')::numeric, 0),
    COALESCE((p->>'vatable_sales')::numeric, 0),
    COALESCE((p->>'vat_amount')::numeric, 0),
    COALESCE((p->>'vat_exempt_sales')::numeric, 0),
    COALESCE((p->>'zero_rated_sales')::numeric, 0),
    COALESCE((p->>'non_vat_sales')::numeric, 0),
    COALESCE((p->>'discounts')::numeric, 0),
    COALESCE(p->'statutory_discounts', '{}'::jsonb),
    COALESCE((p->>'voids')::numeric, 0),
    COALESCE((p->>'void_count')::int, 0),
    COALESCE((p->>'refunds')::numeric, 0),
    COALESCE((p->>'net_sales')::numeric, 0),
    COALESCE(p->'payment_totals', '{}'::jsonb),
    COALESCE(_opening_cash, 0),
    COALESCE(_cash_added, 0),
    COALESCE(_cash_removed, 0),
    COALESCE(_expected_cash, 0),
    NULLIF(btrim(COALESCE(_generated_by_name, '')), '')
  )
  RETURNING * INTO row_rec;

  PERFORM public._audit(
    _business_id,
    'X_READING',
    'daily_close',
    row_rec.id::text,
    NULL,
    p || jsonb_build_object('x_number', next_x, 'register_id', _register_id)
  );

  RETURN to_jsonb(row_rec);
END;
$$;
REVOKE ALL ON FUNCTION public.generate_x_reading(uuid, date, uuid, timestamptz, numeric, numeric, numeric, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_x_reading(uuid, date, uuid, timestamptz, numeric, numeric, numeric, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.close_day_z(
  _business_id uuid,
  _date date,
  _register_id uuid DEFAULT NULL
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

  IF EXISTS (
    SELECT 1 FROM public.z_readings
     WHERE business_id = _business_id
       AND register_id IS NOT DISTINCT FROM _register_id
       AND reading_date = _date
  ) THEN
    RAISE EXCEPTION 'This day is already closed for this register';
  END IF;

  p := public.z_reading_preview(_business_id, _date, _register_id);

  SELECT COALESCE(max(z_number), 0) + 1
    INTO n
    FROM public.z_readings
   WHERE business_id = _business_id
     AND register_id IS NOT DISTINCT FROM _register_id;

  IF _register_id IS NOT NULL THEN
    SELECT location_id, COALESCE(opening_cash, 0)
      INTO loc, v_open_cash
      FROM public.cash_registers
     WHERE id = _register_id AND business_id = _business_id;
  END IF;

  SELECT full_name INTO v_actor FROM public.profiles WHERE id = auth.uid();

  INSERT INTO public.z_readings (
    business_id, location_id, register_id, z_number, reset_counter, reading_date,
    beginning_invoice, ending_invoice, transaction_count,
    beginning_grand_total, ending_grand_total,
    gross_sales, vatable_sales, vat_amount, vat_exempt_sales, zero_rated_sales, non_vat_sales,
    discounts, statutory_discounts, voids, void_count, refunds, net_sales, payment_totals,
    opening_cash, expected_cash, generated_by_name
  )
  VALUES (
    _business_id, loc, _register_id, n, 0, _date,
    p->>'beginning_invoice', p->>'ending_invoice', (p->>'transaction_count')::int,
    (p->>'beginning_grand_total')::numeric, (p->>'ending_grand_total')::numeric,
    (p->>'gross_sales')::numeric, (p->>'vatable_sales')::numeric,
    (p->>'vat_amount')::numeric, (p->>'vat_exempt_sales')::numeric,
    (p->>'zero_rated_sales')::numeric, (p->>'non_vat_sales')::numeric,
    (p->>'discounts')::numeric, COALESCE(p->'statutory_discounts', '{}'::jsonb),
    (p->>'voids')::numeric, (p->>'void_count')::int,
    (p->>'refunds')::numeric, (p->>'net_sales')::numeric,
    COALESCE(p->'payment_totals', '{}'::jsonb),
    COALESCE(v_open_cash, 0),
    COALESCE(v_open_cash, 0) + COALESCE((p->'payment_totals'->>'Cash')::numeric, 0),
    v_actor
  )
  RETURNING id INTO zid;

  PERFORM public._audit(
    _business_id,
    'Z_CLOSE',
    'daily_close',
    zid::text,
    NULL,
    p || jsonb_build_object('z_number', n, 'reset_counter', 0, 'register_id', _register_id)
  );

  RETURN zid;
END;
$$;
REVOKE ALL ON FUNCTION public.close_day_z(uuid, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_day_z(uuid, date, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';

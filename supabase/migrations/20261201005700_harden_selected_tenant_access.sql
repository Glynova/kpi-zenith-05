-- Ordered copy of drizzle/migrations/0057_harden_selected_tenant_access.sql
-- Part of reconstructed Daraven migration suite for pjbnnblwmwnijfhgqyeq

CREATE OR REPLACE FUNCTION public.business_today(_business_id uuid)
RETURNS date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT (now() AT TIME ZONE COALESCE(NULLIF(b.timezone, ''), 'UTC'))::date
    FROM public.businesses b
   WHERE b.id = _business_id
     AND (auth.uid() IS NULL OR public.is_business_member(_business_id));
$function$;

CREATE OR REPLACE FUNCTION public.business_has_costed_stock(_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NOT NULL AND NOT public.is_business_member(_business_id) THEN false
    ELSE EXISTS (
      SELECT 1
        FROM public.inventory_balances b
        JOIN public.products p ON p.id = b.product_id
       WHERE b.business_id = _business_id
         AND b.quantity <> 0
         AND p.costing_method IS NULL
    ) OR EXISTS (
      SELECT 1
        FROM public.inventory_cost_layers l
        JOIN public.products p ON p.id = l.product_id
       WHERE l.business_id = _business_id
         AND l.remaining_quantity > 0
         AND p.costing_method IS NULL
    )
  END;
$function$;

CREATE OR REPLACE FUNCTION public.business_has_feature(_business_id uuid, _key text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  s record;
  _plan uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_business_member(_business_id) THEN
    RETURN false;
  END IF;

  SELECT plan_id, status, trial_ends_at
    INTO s
    FROM public.subscriptions
   WHERE business_id = _business_id
   LIMIT 1;

  IF FOUND AND s.status IN ('trialing', 'active', 'past_due')
     AND NOT (s.status = 'trialing' AND s.trial_ends_at IS NOT NULL AND s.trial_ends_at <= now()) THEN
    _plan := s.plan_id;
  ELSE
    SELECT id INTO _plan
      FROM public.subscription_plans
     WHERE slug = 'free'
     LIMIT 1;
  END IF;

  RETURN COALESCE((
    SELECT enabled
      FROM public.plan_entitlements
     WHERE plan_id = _plan
       AND feature_key = _key
     LIMIT 1
  ), false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.capability_enabled(_business_id uuid, _key text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  bs public.business_settings%ROWTYPE;
  deps text[];
  d text;
  own boolean;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_business_member(_business_id) THEN
    RETURN false;
  END IF;

  SELECT * INTO bs FROM public.business_settings WHERE business_id = _business_id;
  IF bs.business_id IS NULL THEN
    RETURN true;
  END IF;

  own := CASE _key
    WHEN 'track_quantity' THEN COALESCE(bs.track_quantity, true)
    WHEN 'track_cost' THEN COALESCE(bs.track_cost, true)
    WHEN 'track_locations' THEN COALESCE(bs.track_locations, false)
    WHEN 'track_batch' THEN COALESCE(bs.track_batch, false)
    WHEN 'track_lot' THEN COALESCE(bs.track_lot, false)
    WHEN 'track_expiry' THEN COALESCE(bs.track_expiry, false)
    WHEN 'track_serial' THEN COALESCE(bs.track_serial, false)
    WHEN 'track_variants' THEN COALESCE(bs.track_variants, false)
    WHEN 'enable_bom' THEN COALESCE(bs.enable_bom, false)
    WHEN 'enable_production' THEN COALESCE(bs.enable_production, false)
    WHEN 'enable_food_costing' THEN COALESCE(bs.enable_food_costing, false)
    WHEN 'enable_waste' THEN COALESCE(bs.enable_waste, false)
    WHEN 'enable_unit_conversion' THEN COALESCE(bs.enable_unit_conversion, false)
    WHEN 'enable_purchasing' THEN COALESCE(bs.enable_purchasing, true)
    WHEN 'enable_sales' THEN COALESCE(bs.enable_sales, true)
    WHEN 'enable_services' THEN COALESCE(bs.enable_services, false)
    WHEN 'enable_returns' THEN COALESCE(bs.enable_returns, true)
    WHEN 'enable_barcode' THEN COALESCE(bs.enable_barcode, true)
    WHEN 'enable_projects' THEN COALESCE(bs.enable_projects, false)
    WHEN 'enable_stock_transfers' THEN COALESCE(bs.enable_stock_transfers, false)
    WHEN 'enable_stock_counts' THEN COALESCE(bs.enable_stock_counts, true)
    WHEN 'enable_low_stock_alerts' THEN COALESCE(bs.enable_low_stock_alerts, true)
    WHEN 'enable_pos' THEN COALESCE(bs.enable_pos, true)
    WHEN 'enable_quotes' THEN COALESCE(bs.enable_quotes, false)
    WHEN 'enable_sales_orders' THEN COALESCE(bs.enable_sales_orders, false)
    WHEN 'enable_shipping' THEN COALESCE(bs.enable_shipping, false)
    WHEN 'enable_customer_credit' THEN COALESCE(bs.enable_customer_credit, false)
    WHEN 'enable_cash_register' THEN COALESCE(bs.enable_cash_register, false)
    ELSE true
  END;

  IF NOT own THEN RETURN false; END IF;

  deps := CASE _key
    WHEN 'enable_stock_transfers' THEN ARRAY['track_locations','track_quantity']
    WHEN 'enable_stock_counts' THEN ARRAY['track_quantity']
    WHEN 'enable_low_stock_alerts' THEN ARRAY['track_quantity']
    WHEN 'track_batch' THEN ARRAY['track_quantity']
    WHEN 'track_lot' THEN ARRAY['track_quantity','track_batch']
    WHEN 'track_expiry' THEN ARRAY['track_quantity']
    WHEN 'track_serial' THEN ARRAY['track_quantity']
    WHEN 'enable_production' THEN ARRAY['enable_bom','track_quantity']
    WHEN 'enable_food_costing' THEN ARRAY['enable_bom','track_cost']
    WHEN 'enable_waste' THEN ARRAY['track_quantity']
    WHEN 'enable_unit_conversion' THEN ARRAY['track_quantity']
    WHEN 'enable_pos' THEN ARRAY['enable_sales']
    WHEN 'enable_quotes' THEN ARRAY['enable_sales']
    WHEN 'enable_sales_orders' THEN ARRAY['enable_sales']
    WHEN 'enable_shipping' THEN ARRAY['enable_sales']
    WHEN 'enable_customer_credit' THEN ARRAY['enable_sales']
    WHEN 'enable_cash_register' THEN ARRAY['enable_pos']
    ELSE ARRAY[]::text[]
  END;

  FOREACH d IN ARRAY deps LOOP
    IF NOT public.capability_enabled(_business_id, d) THEN RETURN false; END IF;
  END LOOP;

  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.ar_aging(_business_id uuid, _as_of date)
RETURNS TABLE(
  customer_id uuid,
  customer_name text,
  current_amt numeric,
  d1_30 numeric,
  d31_60 numeric,
  d61_90 numeric,
  d91_120 numeric,
  d121_plus numeric,
  total numeric,
  open_items integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH open_ar AS (
    SELECT ar.customer_id,
           GREATEST(ar.amount - COALESCE(ar.paid, 0), 0) AS bal,
           (_as_of - COALESCE(ar.due_date, s.due_date, s.sale_date, ar.created_at::date)) AS days
      FROM public.accounts_receivable ar
      LEFT JOIN public.sales s ON s.id = ar.sale_id
     WHERE ar.business_id = _business_id
       AND public.is_business_member(_business_id)
       AND public.business_has_feature(_business_id, 'ar_ap')
       AND ar.status NOT IN ('settled', 'written_off')
       AND COALESCE(s.status, '') <> 'voided'
       AND COALESCE(s.sale_date, ar.created_at::date) <= _as_of
       AND ar.amount - COALESCE(ar.paid, 0) > 0.009
  )
  SELECT o.customer_id,
         COALESCE(c.name, 'No customer'),
         SUM(CASE WHEN days <= 0 THEN bal ELSE 0 END),
         SUM(CASE WHEN days BETWEEN 1 AND 30 THEN bal ELSE 0 END),
         SUM(CASE WHEN days BETWEEN 31 AND 60 THEN bal ELSE 0 END),
         SUM(CASE WHEN days BETWEEN 61 AND 90 THEN bal ELSE 0 END),
         SUM(CASE WHEN days BETWEEN 91 AND 120 THEN bal ELSE 0 END),
         SUM(CASE WHEN days > 120 THEN bal ELSE 0 END),
         SUM(bal),
         count(*)::int
    FROM open_ar o
    LEFT JOIN public.customers c ON c.id = o.customer_id
   GROUP BY o.customer_id, c.name
   ORDER BY SUM(bal) DESC;
$function$;

CREATE OR REPLACE FUNCTION public.post_sales_return(_return_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  r public.sales%ROWTYPE;
  it record;
  cost numeric;
  total_cogs numeric := 0;
  sold numeric;
  already numeric;
  bnum text;
  resellable boolean;
BEGIN
  SELECT * INTO r FROM public.sales WHERE id = _return_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Return not found'; END IF;
  IF NOT public.can_write_business(r.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF r.original_sale_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
      FROM public.sales original_sale
     WHERE original_sale.id = r.original_sale_id
       AND original_sale.business_id = r.business_id
  ) THEN
    RAISE EXCEPTION 'Original sale does not belong to this business';
  END IF;
  IF r.inventory_posted THEN RAISE EXCEPTION 'This return was already posted'; END IF;

  PERFORM public.require_capability(r.business_id, 'enable_returns', 'Sales returns');

  FOR it IN
    SELECT si.*, p.inventory_model
      FROM public.sale_items si
      JOIN public.products p ON p.id = si.product_id
     WHERE si.sale_id = _return_id
  LOOP
    IF it.quantity <= 0 THEN RAISE EXCEPTION 'Return quantity must be positive'; END IF;

    IF r.original_sale_id IS NOT NULL THEN
      SELECT COALESCE(SUM(quantity), 0), COALESCE(SUM(returned_quantity), 0)
        INTO sold, already
        FROM public.sale_items
       WHERE sale_id = r.original_sale_id
         AND product_id = it.product_id
         AND variant_id IS NOT DISTINCT FROM it.variant_id;
      IF it.quantity + already > sold THEN
        RAISE EXCEPTION 'Cannot return more than was sold (sold %, already returned %)', sold, already;
      END IF;
      UPDATE public.sale_items
         SET returned_quantity = COALESCE(returned_quantity, 0) + it.quantity
       WHERE sale_id = r.original_sale_id
         AND product_id = it.product_id
         AND variant_id IS NOT DISTINCT FROM it.variant_id;
    END IF;

    CONTINUE WHEN it.inventory_model IN ('service', 'non_stock', 'digital');

    PERFORM public.validate_return_identity(
      r.business_id, it.product_id, it.variant_id, r.location_id,
      it.batch_id, it.serial_ids, it.quantity, 'Return line'
    );

    cost := COALESCE(
      NULLIF(it.unit_cost, 0),
      (SELECT COALESCE(average_cost, cost_price, 0) FROM public.products WHERE id = it.product_id)
    );

    resellable := COALESCE(it.condition, 'resellable') = 'resellable';
    bnum := NULL;
    IF it.batch_id IS NOT NULL THEN
      SELECT batch_number INTO bnum FROM public.batches WHERE id = it.batch_id;
      IF resellable THEN
        UPDATE public.batches
           SET remaining_quantity = COALESCE(remaining_quantity, 0) + it.quantity,
               updated_at = now()
         WHERE id = it.batch_id;
      END IF;
    END IF;

    IF it.serial_ids IS NOT NULL THEN
      UPDATE public.serial_numbers
         SET status = CASE WHEN resellable THEN 'returned' ELSE 'written_off' END,
             warehouse_id = CASE WHEN resellable THEN r.location_id ELSE NULL END,
             updated_at = now()
       WHERE id = ANY(it.serial_ids)
         AND business_id = r.business_id;
    END IF;

    INSERT INTO public.inventory_movements (
      business_id, product_id, variant_id, warehouse_id, batch_id, batch_number,
      type, quantity, base_quantity, unit_cost, total_cost, reference,
      reference_type, reference_id, movement_date, reason, created_by
    )
    VALUES (
      r.business_id, it.product_id, it.variant_id, r.location_id, it.batch_id, bnum,
      'return_in', it.quantity, it.quantity, cost, cost * it.quantity, r.sale_number,
      'sales_return', r.id, r.sale_date, COALESCE(it.condition, 'resellable'),
      COALESCE(r.created_by, auth.uid())
    );
    total_cogs := total_cogs + (cost * it.quantity);

    IF NOT resellable THEN
      INSERT INTO public.inventory_movements (
        business_id, product_id, variant_id, warehouse_id, batch_id, batch_number,
        type, quantity, base_quantity, unit_cost, total_cost, reference,
        reference_type, reference_id, movement_date, reason, created_by
      )
      VALUES (
        r.business_id, it.product_id, it.variant_id, r.location_id, it.batch_id, bnum,
        'damage', it.quantity, it.quantity, cost, cost * it.quantity, r.sale_number,
        'sales_return', r.id, r.sale_date, it.condition, COALESCE(r.created_by, auth.uid())
      );
    END IF;
  END LOOP;

  UPDATE public.sales
     SET inventory_posted = true,
         posted_at = now(),
         status = 'completed',
         cost_total = -total_cogs,
         updated_at = now()
   WHERE id = r.id;

  IF r.original_sale_id IS NOT NULL AND r.total > 0 THEN
    UPDATE public.accounts_receivable ar
       SET amount = GREATEST(ar.amount - r.total, 0),
           updated_at = now()
     WHERE ar.sale_id = r.original_sale_id
       AND ar.business_id = r.business_id
       AND ar.status <> 'paid';
  END IF;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (
    r.business_id, auth.uid(), 'sales_return', 'sales', r.sale_number,
    jsonb_build_object('total', r.total, 'cogs_reversed', total_cogs)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_stock_transfer(
  _source_business_id uuid,
  _source_warehouse_id uuid,
  _dest_business_id uuid,
  _dest_warehouse_id uuid,
  _items jsonb,
  _notes text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _cross boolean := _source_business_id IS DISTINCT FROM _dest_business_id;
  _ref text;
  _tid uuid;
  _item jsonb;
  _pid uuid;
  _batch_id uuid;
  _qty numeric;
  _entered_qty numeric;
  _entered_unit text;
  _factor numeric;
  _cost numeric;
  _unit text;
  _avail numeric;
  _total numeric := 0;
  _lines text := '';
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  IF NOT public.can_write_business(_source_business_id) THEN
    RAISE EXCEPTION 'not authorized for the source business';
  END IF;
  IF NOT public.can_write_business(_dest_business_id) THEN
    RAISE EXCEPTION 'not authorized for the destination business';
  END IF;
  IF _source_warehouse_id IS NULL OR _dest_warehouse_id IS NULL THEN
    RAISE EXCEPTION 'source and destination locations are required';
  END IF;
  IF NOT _cross AND _source_warehouse_id = _dest_warehouse_id THEN
    RAISE EXCEPTION 'source and destination locations must differ';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.warehouses w
     WHERE w.id = _source_warehouse_id AND w.business_id = _source_business_id
  ) THEN
    RAISE EXCEPTION 'source location does not belong to the source business';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.warehouses w
     WHERE w.id = _dest_warehouse_id AND w.business_id = _dest_business_id
  ) THEN
    RAISE EXCEPTION 'destination location does not belong to the destination business';
  END IF;
  IF _items IS NULL OR jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) = 0 THEN
    RAISE EXCEPTION 'add at least one product';
  END IF;

  _ref := public.next_doc_number(_source_business_id, 'TRF');
  INSERT INTO public.stock_transfers (
    reference, source_business_id, source_warehouse_id,
    dest_business_id, dest_warehouse_id, is_cross_business,
    status, notes, created_by
  )
  VALUES (
    _ref, _source_business_id, _source_warehouse_id,
    _dest_business_id, _dest_warehouse_id, _cross,
    CASE WHEN _cross THEN 'pending_receipt' ELSE 'received' END, _notes, auth.uid()
  )
  RETURNING id INTO _tid;

  FOR _item IN SELECT * FROM jsonb_array_elements(_items) LOOP
    _pid := (_item->>'product_id')::uuid;
    _batch_id := NULLIF(_item->>'batch_id', '')::uuid;
    _qty := (_item->>'quantity')::numeric;
    _entered_qty := COALESCE(NULLIF(_item->>'entered_quantity', '')::numeric, _qty);
    IF _pid IS NULL OR _qty IS NULL OR _qty <= 0 OR _entered_qty <= 0 THEN
      RAISE EXCEPTION 'each line needs a product and a quantity greater than zero';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.products p
       WHERE p.id = _pid AND p.business_id = _source_business_id
    ) THEN
      RAISE EXCEPTION 'product does not belong to the source business';
    END IF;
    IF _batch_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.batches b
       WHERE b.id = _batch_id
         AND b.business_id = _source_business_id
         AND b.product_id = _pid
    ) THEN
      RAISE EXCEPTION 'batch does not belong to the source product and business';
    END IF;

    SELECT p.unit, COALESCE(NULLIF(p.average_cost, 0), p.cost_price, 0)
      INTO _unit, _cost
      FROM public.products p
     WHERE p.id = _pid;
    _entered_unit := COALESCE(NULLIF(_item->>'entered_unit', ''), _unit);
    IF lower(btrim(_entered_unit)) = lower(btrim(_unit)) THEN
      _factor := 1;
    ELSE
      SELECT c.factor INTO _factor
        FROM public.unit_conversions c
       WHERE c.business_id = _source_business_id
         AND lower(btrim(c.from_unit)) = lower(btrim(_entered_unit))
         AND lower(btrim(c.to_unit)) = lower(btrim(_unit))
         AND (c.product_id IS NULL OR c.product_id = _pid)
         AND c.variant_id IS NULL
       ORDER BY CASE WHEN c.product_id IS NULL THEN 1 ELSE 0 END
       LIMIT 1;
      IF _factor IS NULL THEN
        SELECT 1 / c.factor INTO _factor
          FROM public.unit_conversions c
         WHERE c.business_id = _source_business_id
           AND lower(btrim(c.to_unit)) = lower(btrim(_entered_unit))
           AND lower(btrim(c.from_unit)) = lower(btrim(_unit))
           AND (c.product_id IS NULL OR c.product_id = _pid)
           AND c.variant_id IS NULL
         ORDER BY CASE WHEN c.product_id IS NULL THEN 1 ELSE 0 END
         LIMIT 1;
      END IF;
    END IF;
    IF _factor IS NULL OR abs(round(_entered_qty * _factor, 3) - _qty) > 0.001 THEN
      RAISE EXCEPTION 'Unit conversion does not match the requested stock quantity for %', _pid;
    END IF;

    SELECT COALESCE(b.quantity, 0), COALESCE(NULLIF(b.average_cost, 0), _cost)
      INTO _avail, _cost
      FROM public.inventory_balances b
     WHERE b.business_id = _source_business_id
       AND b.product_id = _pid
       AND b.warehouse_id IS NOT DISTINCT FROM _source_warehouse_id
       AND b.variant_id IS NULL;
    _avail := COALESCE(_avail, 0);
    IF _avail < _qty THEN
      RAISE EXCEPTION 'Not enough stock at the source location: % available, % requested', _avail, _qty;
    END IF;

    INSERT INTO public.stock_transfer_items (
      transfer_id, product_id, dest_product_id, quantity, unit, unit_cost,
      batch_id, received_quantity, entered_quantity, entered_unit
    )
    VALUES (
      _tid, _pid, CASE WHEN _cross THEN NULLIF(_item->>'dest_product_id', '')::uuid ELSE _pid END,
      _qty, _unit, COALESCE(_cost, 0), _batch_id,
      CASE WHEN _cross THEN NULL ELSE _qty END, _entered_qty, _entered_unit
    );

    _total := _total + (_qty * COALESCE(_cost, 0));

    INSERT INTO public.inventory_movements (
      business_id, product_id, warehouse_id, to_warehouse_id, type,
      quantity, base_quantity, unit, entered_quantity, entered_unit,
      unit_cost, total_cost, reference, reference_type, reference_id,
      notes, created_by, batch_id
    )
    VALUES (
      _source_business_id, _pid, _source_warehouse_id,
      CASE WHEN _cross THEN NULL ELSE _dest_warehouse_id END, 'transfer_out',
      _qty, _qty, _unit, _entered_qty, _entered_unit,
      COALESCE(_cost, 0), _qty * COALESCE(_cost, 0), _ref, 'stock_transfer', _tid,
      _notes, auth.uid(), _batch_id
    );
  END LOOP;

  UPDATE public.stock_transfers SET total_value = _total WHERE id = _tid;
  PERFORM public.log_audit_event(
    _source_business_id, 'transfer_created', 'inventory', _tid::text, NULL,
    jsonb_build_object('reference', _ref, 'cross_business', _cross,
      'dest_business_id', _dest_business_id, 'total_value', _total)
  );

  IF _cross THEN
    SELECT string_agg(p.name || ' x ' || (i.quantity::text), ', ')
      INTO _lines
      FROM public.stock_transfer_items i
      JOIN public.products p ON p.id = i.product_id
     WHERE i.transfer_id = _tid;
    INSERT INTO public.notifications (business_id, type, title, message, link, is_read)
    SELECT _dest_business_id,
      'transfer',
      'Incoming stock transfer ' || _ref,
      'From ' || (SELECT name FROM public.businesses WHERE id = _source_business_id)
        || ' (' || COALESCE((SELECT name FROM public.warehouses WHERE id = _source_warehouse_id), 'source') || ')'
        || ' to ' || COALESCE((SELECT name FROM public.warehouses WHERE id = _dest_warehouse_id), 'your location')
        || '. ' || COALESCE(_lines, '') || '. Estimated value ' || round(_total, 2) || '. Review and confirm receipt.',
      '/transfers?incoming=' || _tid::text,
      false;
  END IF;
  RETURN _tid;
END;
$function$;

DROP POLICY IF EXISTS "members or creator read business" ON public.businesses;
DROP POLICY IF EXISTS "members read business" ON public.businesses;
CREATE POLICY "members read business" ON public.businesses
  FOR SELECT TO authenticated
  USING (public.is_business_member(id));

DROP POLICY IF EXISTS "members read" ON public.invoices;
CREATE POLICY "members read" ON public.invoices
  FOR SELECT TO authenticated
  USING (
    public.is_business_member(business_id)
    AND public.business_has_feature(business_id, 'invoices')
  );

DROP POLICY IF EXISTS "Writers insert bundle components" ON public.bundle_components;
CREATE POLICY "Writers insert bundle components" ON public.bundle_components
  FOR INSERT TO authenticated
  WITH CHECK (
    public.can_write_business(business_id)
    AND public.can_manage_sensitive(business_id)
  );

DROP POLICY IF EXISTS "Writers update bundle components" ON public.bundle_components;
CREATE POLICY "Writers update bundle components" ON public.bundle_components
  FOR UPDATE TO authenticated
  USING (
    public.can_write_business(business_id)
    AND public.can_manage_sensitive(business_id)
  )
  WITH CHECK (
    public.can_write_business(business_id)
    AND public.can_manage_sensitive(business_id)
  );

DROP POLICY IF EXISTS "Writers delete bundle components" ON public.bundle_components;
CREATE POLICY "Writers delete bundle components" ON public.bundle_components
  FOR DELETE TO authenticated
  USING (
    public.can_write_business(business_id)
    AND public.can_manage_sensitive(business_id)
  );

REVOKE ALL ON FUNCTION public.business_today(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.business_today(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.business_has_costed_stock(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.business_has_costed_stock(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.business_has_feature(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.business_has_feature(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.capability_enabled(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.capability_enabled(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.ar_aging(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ar_aging(uuid, date) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.post_sales_return(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_sales_return(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.create_stock_transfer(uuid, uuid, uuid, uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_stock_transfer(uuid, uuid, uuid, uuid, jsonb, text) TO authenticated, service_role;
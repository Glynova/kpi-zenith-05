-- Allow queued offline POS sales (source = 'pos_offline') to auto-sync once Wi-Fi returns
-- without requiring a Manager PIN for negative-stock or cashier-discount overrides,
-- while preserving strict Manager PIN enforcement for live online POS checkouts and direct writes.

CREATE OR REPLACE FUNCTION public.guard_negative_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  bs public.business_settings%ROWTYPE;
  p public.products%ROWTYPE;
  fallback_wh_id uuid;
  current_qty numeric := 0;
  requested_qty numeric := COALESCE(NEW.base_quantity, NEW.quantity);
  resulting_qty numeric;
  actor_role text;
  approval_user uuid;
  current_unit_cost numeric;
  v_is_offline_sync boolean := false;
BEGIN
  IF NEW.warehouse_id IS NULL THEN
    SELECT w.id INTO fallback_wh_id
      FROM public.warehouses w
     WHERE w.business_id = NEW.business_id
       AND COALESCE(w.is_active, true) = true
     ORDER BY COALESCE(w.is_default, false) DESC, w.created_at ASC
     LIMIT 1;

    IF fallback_wh_id IS NULL THEN
      INSERT INTO public.warehouses (business_id, name, code, type, is_default, is_active)
      VALUES (NEW.business_id, 'Main Location', 'MAIN', 'store', true, true)
      RETURNING id INTO fallback_wh_id;
    END IF;

    NEW.warehouse_id := fallback_wh_id;
  END IF;

  IF public.movement_sign(NEW.type) >= 0 OR NEW.type = 'stock_count' THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    NEW.business_id::text || ':' || NEW.product_id::text || ':' ||
    COALESCE(NEW.variant_id::text, '-') || ':' || COALESCE(NEW.warehouse_id::text, '-'), 0
  ));

  SELECT * INTO p
    FROM public.products
   WHERE id = NEW.product_id AND business_id = NEW.business_id;
  IF p.id IS NULL THEN
    RAISE EXCEPTION 'Product does not belong to this business';
  END IF;
  IF p.inventory_model IN ('service', 'non_stock', 'digital', 'non_stocked_item')
     OR p.item_type IN ('service', 'non_stock')
     OR NOT COALESCE(p.track_stock, true) THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(quantity), 0) INTO current_qty
    FROM public.inventory_balances
   WHERE business_id = NEW.business_id
     AND product_id = NEW.product_id
     AND variant_id IS NOT DISTINCT FROM NEW.variant_id
     AND warehouse_id IS NOT DISTINCT FROM NEW.warehouse_id;
  resulting_qty := current_qty - requested_qty;
  IF resulting_qty >= 0 THEN
    RETURN NEW;
  END IF;

  v_is_offline_sync := (
    current_setting('app.offline_queue_sync', true) = 'true'
    AND NEW.reference_type = 'sale'
    AND NEW.reference_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.sales s
       WHERE s.id = NEW.reference_id
         AND s.business_id = NEW.business_id
         AND s.source = 'pos_offline'
    )
  );

  IF NOT v_is_offline_sync THEN
    SELECT * INTO bs
      FROM public.business_settings
     WHERE business_id = NEW.business_id;

    IF NEW.type <> 'sale' THEN
      IF NOT COALESCE(bs.allow_negative_stock, false) THEN
        RAISE EXCEPTION 'Insufficient stock: % available, % requested', current_qty, requested_qty;
      END IF;
      RETURN NEW;
    END IF;

    IF p.negative_stock_mode = 'block' THEN
      IF NOT COALESCE(bs.allow_negative_stock, false) THEN
        RAISE EXCEPTION 'Insufficient stock: % available, % requested', current_qty, requested_qty;
      END IF;
      RAISE EXCEPTION 'Negative stock is blocked for %', p.name;
    END IF;
    IF p.negative_stock_mode <> 'allow' AND NOT COALESCE(bs.allow_negative_stock, false) THEN
      RAISE EXCEPTION 'Insufficient stock: % available, % requested', current_qty, requested_qty;
    END IF;

    actor_role := public.business_role(NEW.business_id)::text;
    IF actor_role IS NULL OR NOT (actor_role = ANY(bs.negative_stock_allowed_roles)) THEN
      RAISE EXCEPTION 'Your role is not allowed to sell into negative stock';
    END IF;
    IF bs.max_negative_qty IS NOT NULL AND -resulting_qty > bs.max_negative_qty THEN
      RAISE EXCEPTION 'Maximum negative stock is % units; this sale would result in %',
        bs.max_negative_qty, resulting_qty;
    END IF;

    IF NEW.reference_type IS DISTINCT FROM 'sale'
       OR NEW.reference_id IS NULL
       OR NOT EXISTS (
         SELECT 1 FROM public.sales s
          WHERE s.id = NEW.reference_id AND s.business_id = NEW.business_id
       ) THEN
      RAISE EXCEPTION 'Sale reference is required to post negative stock';
    END IF;

    IF COALESCE(bs.negative_stock_requires_approval, false) THEN
      SELECT a.approved_by INTO approval_user
        FROM public.negative_stock_approvals a
       WHERE a.business_id = NEW.business_id AND a.sale_id = NEW.reference_id;
      IF approval_user IS NULL THEN
        RAISE EXCEPTION 'Manager approval required before completing this sale';
      END IF;
      NEW.approved_by := approval_user;
    END IF;
  END IF;

  NEW.caused_negative_stock := true;
  SELECT COALESCE(NULLIF(v.cost_price, 0), NULLIF(pr.cost_price, 0), pr.average_cost, 0)
    INTO current_unit_cost
    FROM public.products pr
    LEFT JOIN public.product_variants v
      ON v.id = NEW.variant_id AND v.business_id = NEW.business_id
   WHERE pr.id = NEW.product_id AND pr.business_id = NEW.business_id;
  NEW.unit_cost := current_unit_cost;
  NEW.total_cost := current_unit_cost * requested_qty;

  IF NEW.type = 'sale' THEN
    UPDATE public.sale_items
       SET unit_cost = current_unit_cost
     WHERE sale_id = NEW.reference_id
       AND product_id = NEW.product_id
       AND variant_id IS NOT DISTINCT FROM NEW.variant_id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_negative_stock() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_discount_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  limit_pct numeric;
  gross numeric;
  pct numeric;
  r app_role;
  v_pin_approved text;
BEGIN
  IF current_setting('app.offline_queue_sync', true) = 'true'
     AND NEW.source = 'pos_offline' THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(discount_limit_percent, 0) INTO limit_pct
    FROM public.business_settings WHERE business_id = NEW.business_id;
  IF COALESCE(limit_pct, 0) <= 0 THEN RETURN NEW; END IF;

  gross := COALESCE(NEW.subtotal, 0) + COALESCE(NEW.discount, 0);
  IF gross <= 0 THEN RETURN NEW; END IF;
  pct := (COALESCE(NEW.discount, 0) / gross) * 100;
  IF pct <= limit_pct + 0.0001 THEN RETURN NEW; END IF;

  v_pin_approved := NULLIF(current_setting('app.discount_pin_approved_by', true), '');
  IF v_pin_approved IS NOT NULL THEN
    RETURN NEW;
  END IF;

  r := public.business_role(NEW.business_id);
  IF r IS NULL OR r NOT IN ('owner','admin','manager') THEN
    RAISE EXCEPTION 'Discounts above %%% need manager approval (this one is %%%)',
      ROUND(limit_pct, 2), ROUND(pct, 2);
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.enforce_discount_limit() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_complete_pos_sale(
  _sale jsonb,
  _items jsonb,
  _payments jsonb,
  _pin text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  v_business_id uuid;
  v_sale_id uuid;
  v_location_id uuid;
  sale_row public.sales%ROWTYPE;
  item jsonb;
  addon jsonb;
  payment jsonb;
  sale_item_id uuid;
  approval_result jsonb;
  final_paid numeric;
  final_refunds numeric;
  item_net numeric;
  item_discount numeric;
  item_tax numeric;
  order_discount numeric;
  v_subtotal numeric;
  v_discount numeric;
  v_tax numeric;
  v_total numeric;
  v_exchange_rate numeric;
  v_line_tax_type text;
  v_line_tax_rate numeric;
  v_is_ph_non_vat boolean := false;
  v_product_id uuid;
  v_track_serial boolean;
  v_explicit_serial_ids uuid[];
  v_auto_serial_ids uuid[];
  v_final_serial_ids uuid[];
  v_needed_serials integer;
  line_result record;
  v_discount_approver text;
  v_needs_neg_stock boolean := false;
  v_is_offline_queue boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in before completing a POS sale';
  END IF;
  IF jsonb_typeof(_sale) IS DISTINCT FROM 'object'
     OR jsonb_typeof(_items) IS DISTINCT FROM 'array'
     OR (_payments IS NOT NULL AND jsonb_typeof(_payments) IS DISTINCT FROM 'array') THEN
    RAISE EXCEPTION 'Invalid POS sale payload';
  END IF;
  IF jsonb_array_length(_items) = 0 THEN
    RAISE EXCEPTION 'A POS sale must contain at least one item';
  END IF;

  v_business_id := NULLIF(_sale->>'business_id', '')::uuid;
  v_sale_id := NULLIF(_sale->>'id', '')::uuid;
  v_location_id := NULLIF(_sale->>'location_id', '')::uuid;
  IF v_business_id IS NULL OR v_sale_id IS NULL
     OR NOT public.can_write_business(v_business_id) THEN
    RAISE EXCEPTION 'Not allowed to complete a sale for this business';
  END IF;

  v_is_offline_queue := COALESCE(NULLIF(_sale->>'source', ''), 'pos') = 'pos_offline';
  IF v_is_offline_queue THEN
    PERFORM set_config('app.offline_queue_sync', 'true', true);
    PERFORM set_config('app.discount_pin_approved_by', auth.uid()::text, true);
  END IF;

  IF NULLIF(_sale->>'customer_id', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.customers c
     WHERE c.id = (_sale->>'customer_id')::uuid AND c.business_id = v_business_id
  ) THEN
    RAISE EXCEPTION 'Customer does not belong to this business';
  END IF;
  IF v_location_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.warehouses w
     WHERE w.id = v_location_id AND w.business_id = v_business_id
  ) THEN
    RAISE EXCEPTION 'Location does not belong to this business';
  END IF;
  IF NULLIF(_sale->>'register_id', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.cash_registers r
     WHERE r.id = (_sale->>'register_id')::uuid AND r.business_id = v_business_id AND r.status = 'open'
  ) THEN
    RAISE EXCEPTION 'Cash register is not open for this business';
  END IF;

  SELECT * INTO sale_row FROM public.sales WHERE id = v_sale_id FOR UPDATE;
  IF FOUND THEN
    IF sale_row.business_id <> v_business_id THEN
      RAISE EXCEPTION 'POS sale request is not available';
    END IF;
    IF sale_row.inventory_posted AND sale_row.status = 'completed' THEN
      RETURN to_jsonb(sale_row);
    END IF;
    RAISE EXCEPTION 'An incomplete sale already exists for this request';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements(_items) AS line(value)
     WHERE NULLIF(line.value->>'product_id', '') IS NULL
        OR COALESCE(NULLIF(line.value->>'quantity', '')::numeric, 0) <= 0
        OR COALESCE(NULLIF(line.value->>'unit_price', '')::numeric, 0) < 0
  ) THEN
    RAISE EXCEPTION 'Each POS line must have a product, positive quantity, and non-negative price';
  END IF;

  -- For live online POS checkouts, validate Manager PIN for discount overrides
  IF NOT v_is_offline_queue AND NULLIF(_pin, '') IS NOT NULL THEN
    SELECT COALESCE(e.user_id, e.id)::text
      INTO v_discount_approver
      FROM public.staff_pin_credentials sc
      JOIN public.employees e
        ON e.id = sc.employee_id
       AND e.business_id = sc.business_id
     WHERE sc.business_id = v_business_id
       AND e.status = 'active'
       AND sc.pin_hash = extensions.crypt(COALESCE(_pin, ''), sc.pin_hash)
       AND (
         lower(COALESCE(e.position, '')) LIKE '%owner%'
         OR lower(COALESCE(e.position, '')) LIKE '%manager%'
         OR lower(COALESCE(e.position, '')) LIKE '%admin%'
         OR EXISTS (
           SELECT 1
             FROM public.user_businesses ub
            WHERE ub.business_id = v_business_id
              AND ub.user_id = e.user_id
              AND ub.status = 'active'
              AND ub.role::text IN ('owner', 'admin', 'manager')
         )
       )
     LIMIT 1;

    IF v_discount_approver IS NULL THEN
      SELECT c.user_id::text
        INTO v_discount_approver
        FROM public.negative_stock_pin_credentials c
        JOIN public.user_businesses ub
          ON ub.business_id = c.business_id
         AND ub.user_id = c.user_id
         AND ub.status = 'active'
       WHERE c.business_id = v_business_id
         AND ub.role::text IN ('owner', 'admin', 'manager')
         AND c.pin_hash = extensions.crypt(COALESCE(_pin, ''), c.pin_hash)
       LIMIT 1;
    END IF;

    IF v_discount_approver IS NOT NULL THEN
      PERFORM set_config('app.discount_pin_approved_by', v_discount_approver, true);
    END IF;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.business_compliance bc
     WHERE bc.business_id = v_business_id
       AND bc.jurisdiction = 'PH'
       AND bc.vat_registration_type <> 'vat'
  ) INTO v_is_ph_non_vat;

  SELECT
    ROUND(COALESCE(SUM(t.net), 0), 2),
    ROUND(COALESCE(SUM(t.discount), 0), 2),
    ROUND(COALESCE(SUM(t.tax), 0), 2)
  INTO item_net, item_discount, item_tax
  FROM jsonb_array_elements(_items) AS line(value)
  CROSS JOIN LATERAL public.sale_line_totals(
    NULLIF(line.value->>'quantity', '')::numeric,
    NULLIF(line.value->>'unit_price', '')::numeric,
    COALESCE(NULLIF(line.value->>'discount', '')::numeric, 0),
    COALESCE(NULLIF(line.value->>'discount_type', ''), 'amount'),
    CASE
      WHEN COALESCE(
        NULLIF(line.value->>'tax_type', ''),
        (SELECT p.default_tax_type FROM public.products p WHERE p.id = NULLIF(line.value->>'product_id', '')::uuid AND p.business_id = v_business_id),
        'VAT'
      ) IN ('VAT_EXEMPT', 'ZERO_RATED') OR v_is_ph_non_vat
      THEN 0
      ELSE COALESCE(NULLIF(line.value->>'tax_rate', '')::numeric, 0)
    END,
    COALESCE(NULLIF(_sale->>'tax_inclusive', '')::boolean, false)
  ) AS t;

  v_subtotal := ROUND(item_net, 2);
  order_discount := CASE
    WHEN COALESCE(NULLIF(_sale->>'discount_type', ''), 'amount') = 'percent'
      THEN ROUND(v_subtotal * LEAST(GREATEST(COALESCE(NULLIF(_sale->>'discount_value', '')::numeric, 0), 0), 100) / 100, 2)
    ELSE ROUND(LEAST(GREATEST(COALESCE(NULLIF(_sale->>'discount_value', '')::numeric, 0), 0), v_subtotal), 2)
  END;
  v_discount := ROUND(item_discount + order_discount, 2);
  v_tax := ROUND(
    item_tax * CASE WHEN v_subtotal > 0 THEN (v_subtotal - order_discount) / v_subtotal ELSE 1 END,
    2
  );
  v_total := GREATEST(ROUND(
    v_subtotal - order_discount + v_tax
      + ROUND(COALESCE(NULLIF(_sale->>'shipping', '')::numeric, 0), 2)
      + ROUND(COALESCE(NULLIF(_sale->>'other_charges', '')::numeric, 0), 2),
    2
  ), 0);
  v_exchange_rate := COALESCE(NULLIF(_sale->>'exchange_rate', '')::numeric, 1);

  INSERT INTO public.sales (
    id, business_id, document_type, sale_number, sale_type, channel, source,
    customer_id, location_id, register_id, currency, exchange_rate,
    tax_inclusive, status, payment_status, payment_method, sale_date,
    salesperson_id, created_by, subtotal, discount, discount_type,
    discount_value, tax, shipping, other_charges, total, paid, cost_total,
    base_total, statutory_discount_type, statutory_buyer_name,
    statutory_buyer_id, statutory_buyer_tin, statutory_discount_amount,
    statutory_eligibility_confirmed, notes
  ) VALUES (
    v_sale_id, v_business_id, 'pos_sale', NULL, 'pos_sale', 'pos',
    COALESCE(NULLIF(_sale->>'source', ''), 'pos'),
    NULLIF(_sale->>'customer_id', '')::uuid,
    v_location_id,
    NULLIF(_sale->>'register_id', '')::uuid,
    NULLIF(_sale->>'currency', ''), v_exchange_rate,
    COALESCE(NULLIF(_sale->>'tax_inclusive', '')::boolean, false),
    'draft', 'unpaid',
    COALESCE(NULLIF(_sale->>'payment_method', ''), 'cash'),
    COALESCE(NULLIF(_sale->>'sale_date', '')::date, CURRENT_DATE),
    auth.uid(), auth.uid(),
    v_subtotal, v_discount,
    COALESCE(NULLIF(_sale->>'discount_type', ''), 'amount'),
    COALESCE(NULLIF(_sale->>'discount_value', '')::numeric, 0),
    v_tax,
    ROUND(COALESCE(NULLIF(_sale->>'shipping', '')::numeric, 0), 2),
    ROUND(COALESCE(NULLIF(_sale->>'other_charges', '')::numeric, 0), 2),
    v_total, 0, 0, ROUND(v_total * v_exchange_rate, 2),
    NULLIF(_sale->>'statutory_discount_type', ''),
    NULLIF(_sale->>'statutory_buyer_name', ''),
    NULLIF(_sale->>'statutory_buyer_id', ''),
    NULLIF(_sale->>'statutory_buyer_tin', ''),
    COALESCE(NULLIF(_sale->>'statutory_discount_amount', '')::numeric, 0),
    COALESCE(NULLIF(_sale->>'statutory_eligibility_confirmed', '')::boolean, false),
    NULLIF(_sale->>'notes', '')
  );

  FOR item IN SELECT value FROM jsonb_array_elements(_items) AS lines(value) LOOP
    v_product_id := NULLIF(item->>'product_id', '')::uuid;
    SELECT p.track_serial INTO v_track_serial
      FROM public.products p
     WHERE p.id = v_product_id AND p.business_id = v_business_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'A POS item does not belong to this business';
    END IF;
    IF NULLIF(item->>'variant_id', '') IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.product_variants v
       WHERE v.id = (item->>'variant_id')::uuid AND v.product_id = v_product_id
    ) THEN
      RAISE EXCEPTION 'A POS variant does not belong to its product';
    END IF;

    v_line_tax_type := COALESCE(
      NULLIF(item->>'tax_type', ''),
      (SELECT p.default_tax_type FROM public.products p WHERE p.id = v_product_id AND p.business_id = v_business_id),
      'VAT'
    );
    v_line_tax_rate := CASE
      WHEN v_line_tax_type IN ('VAT_EXEMPT', 'ZERO_RATED') OR v_is_ph_non_vat THEN 0
      ELSE COALESCE(NULLIF(item->>'tax_rate', '')::numeric, 0)
    END;

    v_explicit_serial_ids := CASE
      WHEN jsonb_typeof(item->'serial_ids') = 'array'
        THEN ARRAY(
          SELECT DISTINCT s.id
            FROM public.serial_numbers s
           WHERE s.business_id = v_business_id
             AND s.product_id = v_product_id
             AND s.id = ANY(ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(item->'serial_ids')))
        )
      ELSE ARRAY[]::uuid[]
    END;

    v_needed_serials := GREATEST(ROUND((item->>'quantity')::numeric)::integer - COALESCE(array_length(v_explicit_serial_ids, 1), 0), 0);
    IF COALESCE(v_track_serial, false) AND v_needed_serials > 0 THEN
      SELECT ARRAY(
        SELECT s.id
          FROM public.serial_numbers s
         WHERE s.business_id = v_business_id
           AND s.product_id = v_product_id
           AND s.status = 'in_stock'
           AND NOT (s.id = ANY(v_explicit_serial_ids))
         ORDER BY
           CASE
             WHEN v_location_id IS NOT NULL AND s.warehouse_id = v_location_id THEN 0
             WHEN s.warehouse_id IS NULL THEN 1
             ELSE 2
           END,
           s.created_at ASC,
           s.id ASC
         LIMIT v_needed_serials
         FOR UPDATE SKIP LOCKED
      ) INTO v_auto_serial_ids;
      v_final_serial_ids := v_explicit_serial_ids || COALESCE(v_auto_serial_ids, ARRAY[]::uuid[]);
    ELSE
      v_final_serial_ids := v_explicit_serial_ids;
    END IF;

    IF COALESCE(array_length(v_final_serial_ids, 1), 0) > 0 THEN
      UPDATE public.serial_numbers
         SET status = 'sold',
             updated_at = now()
       WHERE business_id = v_business_id
         AND product_id = v_product_id
         AND id = ANY(v_final_serial_ids)
         AND status <> 'sold';
    END IF;

    sale_item_id := gen_random_uuid();
    SELECT * INTO line_result
      FROM public.sale_line_totals(
        NULLIF(item->>'quantity', '')::numeric,
        NULLIF(item->>'unit_price', '')::numeric,
        COALESCE(NULLIF(item->>'discount', '')::numeric, 0),
        COALESCE(NULLIF(item->>'discount_type', ''), 'amount'),
        v_line_tax_rate,
        COALESCE(NULLIF(_sale->>'tax_inclusive', '')::boolean, false)
      );

    INSERT INTO public.sale_items (
      id, business_id, sale_id, product_id, variant_id, product_name, sku,
      unit, serial_ids, quantity, unit_price, unit_cost, discount, discount_type,
      tax_rate, tax_type, tax, total, condition, notes
    ) VALUES (
      sale_item_id, v_business_id, v_sale_id,
      v_product_id,
      NULLIF(item->>'variant_id', '')::uuid,
      NULLIF(item->>'product_name', ''), NULLIF(item->>'sku', ''),
      NULLIF(item->>'unit', ''),
      NULLIF(v_final_serial_ids, ARRAY[]::uuid[]),
      (item->>'quantity')::numeric,
      (item->>'unit_price')::numeric, COALESCE(NULLIF(item->>'unit_cost', '')::numeric, 0),
      line_result.discount, COALESCE(NULLIF(item->>'discount_type', ''), 'amount'),
      v_line_tax_rate, v_line_tax_type, line_result.tax, line_result.total,
      NULLIF(item->>'condition', ''), NULLIF(item->>'notes', '')
    );

    FOR addon IN SELECT value FROM jsonb_array_elements(COALESCE(item->'addons', '[]'::jsonb)) AS addons(value) LOOP
      IF NULLIF(addon->>'option_id', '') IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.addon_options o
         WHERE o.id = (addon->>'option_id')::uuid AND o.business_id = v_business_id
      ) THEN
        RAISE EXCEPTION 'A POS add-on does not belong to this business';
      END IF;
      INSERT INTO public.sale_item_addons (
        business_id, sale_item_id, option_id, group_name, option_name, extra_price, extra_cost
      ) VALUES (
        v_business_id, sale_item_id, NULLIF(addon->>'option_id', '')::uuid,
        addon->>'group_name', addon->>'option_name',
        COALESCE(NULLIF(addon->>'extra_price', '')::numeric, 0),
        COALESCE(NULLIF(addon->>'extra_cost', '')::numeric, 0)
      );
    END LOOP;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_payments, '[]'::jsonb)) AS p(value)
     WHERE COALESCE(NULLIF(p.value->>'amount', '')::numeric, 0) <= 0
        OR COALESCE(NULLIF(p.value->>'tendered', '')::numeric, 0) < 0
  ) THEN
    RAISE EXCEPTION 'Payment amounts must be positive and tendered amounts cannot be negative';
  END IF;
  IF (
    SELECT COALESCE(SUM(NULLIF(p.value->>'amount', '')::numeric), 0)
      FROM jsonb_array_elements(COALESCE(_payments, '[]'::jsonb)) AS p(value)
  ) > v_total + 0.009 THEN
    RAISE EXCEPTION 'Payments exceed the sale total';
  END IF;

  PERFORM public.validate_sale_tax_for_items(
    v_sale_id, v_business_id, v_subtotal,
    COALESCE(NULLIF(_sale->>'discount_type', ''), 'amount'),
    COALESCE(NULLIF(_sale->>'discount_value', '')::numeric, 0),
    v_tax, COALESCE(NULLIF(_sale->>'tax_inclusive', '')::boolean, false)
  );

  FOR payment IN SELECT value FROM jsonb_array_elements(COALESCE(_payments, '[]'::jsonb)) AS p(value) LOOP
    INSERT INTO public.sale_payments (
      business_id, sale_id, register_id, method, amount, tendered,
      change_given, is_refund, reference, notes, created_by
    ) VALUES (
      v_business_id, v_sale_id, NULLIF(_sale->>'register_id', '')::uuid,
      COALESCE(NULLIF(payment->>'method', ''), 'cash'),
      (payment->>'amount')::numeric, NULLIF(payment->>'tendered', '')::numeric,
      CASE WHEN NULLIF(payment->>'tendered', '') IS NOT NULL
        THEN GREATEST(ROUND(
          (payment->>'tendered')::numeric - (payment->>'amount')::numeric, 2
        ), 0)
        ELSE 0
      END,
      false, NULLIF(payment->>'reference', ''), NULLIF(payment->>'notes', ''), auth.uid()
    );
  END LOOP;

  IF NOT v_is_offline_queue AND NULLIF(_pin, '') IS NOT NULL THEN
    approval_result := public.approve_negative_stock_sale(v_sale_id, _pin);
    SELECT COALESCE(bs.negative_stock_requires_approval, false)
      INTO v_needs_neg_stock
      FROM public.business_settings bs
     WHERE bs.business_id = v_business_id;
    IF v_needs_neg_stock
       AND NOT COALESCE((approval_result->>'approved')::boolean, false)
       AND COALESCE(approval_result->>'message', '') NOT ILIKE '%not enabled%' THEN
      RAISE EXCEPTION '%',
        COALESCE(approval_result->>'message', 'Manager approval was not granted');
    END IF;
  END IF;

  PERFORM public.complete_sale(v_sale_id);

  SELECT COALESCE(SUM(CASE WHEN is_refund THEN -amount ELSE amount END), 0),
         COALESCE(SUM(CASE WHEN is_refund THEN amount ELSE 0 END), 0)
    INTO final_paid, final_refunds
    FROM public.sale_payments
   WHERE sale_id = v_sale_id;
  UPDATE public.sales
     SET paid = final_paid,
         payment_status = CASE
           WHEN final_refunds > 0 AND final_paid <= 0.009 THEN 'refunded'
           WHEN final_refunds > 0 THEN 'partially_refunded'
           WHEN final_paid <= 0.009 THEN 'unpaid'
           WHEN final_paid + 0.009 >= total THEN 'paid'
           ELSE 'partially_paid'
         END,
         updated_at = now()
   WHERE id = v_sale_id;

  SELECT * INTO sale_row FROM public.sales WHERE id = v_sale_id;
  RETURN to_jsonb(sale_row);
END;
$$;

REVOKE ALL ON FUNCTION public.create_complete_pos_sale(jsonb, jsonb, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_complete_pos_sale(jsonb, jsonb, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

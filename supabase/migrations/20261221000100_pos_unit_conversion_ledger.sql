-- Convert POS sold quantities to base stock units in complete_sale() and post_sales_return()
-- so inventory_balances, inventory_movements, COGS, and inventory valuation remain exact
-- when selling items in configured unit conversions (e.g. box <-> pcs, kg <-> g).

CREATE OR REPLACE FUNCTION public.resolve_unit_conversion_factor(
  _business_id uuid,
  _product_id uuid,
  _variant_id uuid,
  _from_unit text,
  _to_unit text
)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  f text := lower(btrim(COALESCE(_from_unit, '')));
  t text := lower(btrim(COALESCE(_to_unit, '')));
  rec record;
  w_f numeric;
  w_t numeric;
  v_f numeric;
  v_t numeric;
BEGIN
  IF f = '' THEN f := 'pcs'; END IF;
  IF t = '' THEN t := 'pcs'; END IF;

  -- Canonicalize common aliases to match src/lib/units.ts
  f := CASE f
    WHEN 'gram' THEN 'g' WHEN 'grams' THEN 'g' WHEN 'gm' THEN 'g' WHEN 'gr' THEN 'g'
    WHEN 'kilogram' THEN 'kg' WHEN 'kilograms' THEN 'kg' WHEN 'kilo' THEN 'kg' WHEN 'kgs' THEN 'kg'
    WHEN 'pound' THEN 'lb' WHEN 'pounds' THEN 'lb' WHEN 'lbs' THEN 'lb'
    WHEN 'ounce' THEN 'oz' WHEN 'ounces' THEN 'oz'
    WHEN 'milliliter' THEN 'ml' WHEN 'millilitre' THEN 'ml' WHEN 'mls' THEN 'ml'
    WHEN 'liter' THEN 'l' WHEN 'litre' THEN 'l' WHEN 'liters' THEN 'l' WHEN 'litres' THEN 'l' WHEN 'ltr' THEN 'l'
    WHEN 'teaspoon' THEN 'tsp' WHEN 'tablespoon' THEN 'tbsp' WHEN 'cups' THEN 'cup'
    ELSE f
  END;

  t := CASE t
    WHEN 'gram' THEN 'g' WHEN 'grams' THEN 'g' WHEN 'gm' THEN 'g' WHEN 'gr' THEN 'g'
    WHEN 'kilogram' THEN 'kg' WHEN 'kilograms' THEN 'kg' WHEN 'kilo' THEN 'kg' WHEN 'kgs' THEN 'kg'
    WHEN 'pound' THEN 'lb' WHEN 'pounds' THEN 'lb' WHEN 'lbs' THEN 'lb'
    WHEN 'ounce' THEN 'oz' WHEN 'ounces' THEN 'oz'
    WHEN 'milliliter' THEN 'ml' WHEN 'millilitre' THEN 'ml' WHEN 'mls' THEN 'ml'
    WHEN 'liter' THEN 'l' WHEN 'litre' THEN 'l' WHEN 'liters' THEN 'l' WHEN 'litres' THEN 'l' WHEN 'ltr' THEN 'l'
    WHEN 'teaspoon' THEN 'tsp' WHEN 'tablespoon' THEN 'tbsp' WHEN 'cups' THEN 'cup'
    ELSE t
  END;

  IF f = t THEN
    RETURN 1;
  END IF;

  -- Priority: product+variant -> product -> global; supports both stored rule directions
  FOR rec IN
    SELECT
      lower(btrim(uc.from_unit)) AS rf,
      lower(btrim(uc.to_unit)) AS rt,
      uc.factor,
      CASE
        WHEN uc.product_id IS NULL THEN 2
        WHEN uc.variant_id IS NULL THEN 1
        ELSE 0
      END AS prio
    FROM public.unit_conversions uc
    WHERE uc.business_id = _business_id
      AND uc.factor > 0
      AND (
        uc.product_id IS NULL
        OR (
          uc.product_id = _product_id
          AND (uc.variant_id IS NULL OR uc.variant_id = _variant_id)
        )
      )
    ORDER BY prio ASC
  LOOP
    rec.rf := CASE rec.rf
      WHEN 'gram' THEN 'g' WHEN 'grams' THEN 'g' WHEN 'gm' THEN 'g' WHEN 'gr' THEN 'g'
      WHEN 'kilogram' THEN 'kg' WHEN 'kilograms' THEN 'kg' WHEN 'kilo' THEN 'kg' WHEN 'kgs' THEN 'kg'
      WHEN 'pound' THEN 'lb' WHEN 'pounds' THEN 'lb' WHEN 'lbs' THEN 'lb'
      WHEN 'ounce' THEN 'oz' WHEN 'ounces' THEN 'oz'
      WHEN 'milliliter' THEN 'ml' WHEN 'millilitre' THEN 'ml' WHEN 'mls' THEN 'ml'
      WHEN 'liter' THEN 'l' WHEN 'litre' THEN 'l' WHEN 'liters' THEN 'l' WHEN 'litres' THEN 'l' WHEN 'ltr' THEN 'l'
      WHEN 'teaspoon' THEN 'tsp' WHEN 'tablespoon' THEN 'tbsp' WHEN 'cups' THEN 'cup'
      ELSE rec.rf
    END;
    rec.rt := CASE rec.rt
      WHEN 'gram' THEN 'g' WHEN 'grams' THEN 'g' WHEN 'gm' THEN 'g' WHEN 'gr' THEN 'g'
      WHEN 'kilogram' THEN 'kg' WHEN 'kilograms' THEN 'kg' WHEN 'kilo' THEN 'kg' WHEN 'kgs' THEN 'kg'
      WHEN 'pound' THEN 'lb' WHEN 'pounds' THEN 'lb' WHEN 'lbs' THEN 'lb'
      WHEN 'ounce' THEN 'oz' WHEN 'ounces' THEN 'oz'
      WHEN 'milliliter' THEN 'ml' WHEN 'millilitre' THEN 'ml' WHEN 'mls' THEN 'ml'
      WHEN 'liter' THEN 'l' WHEN 'litre' THEN 'l' WHEN 'liters' THEN 'l' WHEN 'litres' THEN 'l' WHEN 'ltr' THEN 'l'
      WHEN 'teaspoon' THEN 'tsp' WHEN 'tablespoon' THEN 'tbsp' WHEN 'cups' THEN 'cup'
      ELSE rec.rt
    END;

    IF rec.rf = f AND rec.rt = t THEN
      RETURN rec.factor;
    ELSIF rec.rf = t AND rec.rt = f THEN
      RETURN 1 / rec.factor;
    END IF;
  END LOOP;

  -- Fallback: standard weight family
  w_f := CASE f WHEN 'g' THEN 1 WHEN 'kg' THEN 1000 WHEN 'lb' THEN 453.592 WHEN 'oz' THEN 28.3495 ELSE NULL END;
  w_t := CASE t WHEN 'g' THEN 1 WHEN 'kg' THEN 1000 WHEN 'lb' THEN 453.592 WHEN 'oz' THEN 28.3495 ELSE NULL END;
  IF w_f IS NOT NULL AND w_t IS NOT NULL THEN
    RETURN w_f / w_t;
  END IF;

  -- Fallback: standard volume family
  v_f := CASE f WHEN 'ml' THEN 1 WHEN 'l' THEN 1000 WHEN 'tsp' THEN 5 WHEN 'tbsp' THEN 15 WHEN 'cup' THEN 240 ELSE NULL END;
  v_t := CASE t WHEN 'ml' THEN 1 WHEN 'l' THEN 1000 WHEN 'tsp' THEN 5 WHEN 'tbsp' THEN 15 WHEN 'cup' THEN 240 ELSE NULL END;
  IF v_f IS NOT NULL AND v_t IS NOT NULL THEN
    RETURN v_f / v_t;
  END IF;

  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_sale(_sale_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  s public.sales%ROWTYPE;
  bs public.business_settings%ROWTYPE;
  it record;
  comp record;
  cost numeric;
  total_cogs numeric := 0;
  outstanding numeric;
  need numeric;
  fg_qty numeric;
  fg_cost numeric;
  from_stock numeric;
  remaining numeric;
  conv_factor numeric;
  base_qty numeric;
  sold_unit text;
  line_cogs_val numeric;
  cust public.customers%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Sale not found'; END IF;
  IF NOT public.can_write_business(s.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF s.inventory_posted THEN RAISE EXCEPTION 'This sale was already completed'; END IF;
  IF s.status = 'voided' OR s.status = 'cancelled' THEN RAISE EXCEPTION 'Cannot complete a % sale', s.status; END IF;
  IF s.total < 0 THEN RAISE EXCEPTION 'Sale total cannot be negative'; END IF;
  IF EXISTS (SELECT 1 FROM public.inventory_movements WHERE reference_type = 'sale' AND reference_id = s.id) THEN
    RAISE EXCEPTION 'Stock for this sale was already posted';
  END IF;

  SELECT * INTO bs FROM public.business_settings WHERE business_id = s.business_id;

  outstanding := s.total - COALESCE(s.paid, 0);
  IF outstanding > 0.009 AND s.customer_id IS NOT NULL THEN
    SELECT * INTO cust FROM public.customers WHERE id = s.customer_id;
    IF COALESCE(bs.enable_customer_credit, false) AND COALESCE(cust.credit_limit, 0) > 0
       AND COALESCE(cust.balance, 0) + outstanding > cust.credit_limit THEN
      RAISE EXCEPTION 'Credit limit exceeded: available % of %',
        GREATEST(cust.credit_limit - COALESCE(cust.balance,0), 0), cust.credit_limit;
    END IF;
  END IF;

  FOR it IN
    SELECT si.*, p.unit AS product_unit, p.has_bom, p.inventory_model, p.average_cost, p.standard_cost, p.cost_price,
           v.cost_price AS variant_cost, p.item_type AS item_type,
           p.costing_method AS item_costing, p.last_purchase_cost AS p_lpc, v.last_purchase_cost AS v_lpc,
           p.consumption_mode, p.output_quantity, p.track_stock,
           EXISTS (
             SELECT 1 FROM public.bundle_components bc
              WHERE bc.bundle_product_id = p.id AND bc.business_id = s.business_id
           ) AS has_components
      FROM public.sale_items si
      JOIN public.products p ON p.id = si.product_id AND p.business_id = s.business_id
      LEFT JOIN public.product_variants v ON v.id = si.variant_id
     WHERE si.sale_id = _sale_id
  LOOP
    IF it.item_type = 'bundle' AND NOT it.has_components THEN
      RAISE EXCEPTION 'Bundle has no components';
    END IF;

    sold_unit := COALESCE(NULLIF(btrim(it.unit), ''), NULLIF(btrim(it.product_unit), ''), 'pc');
    conv_factor := COALESCE(
      public.resolve_unit_conversion_factor(
        s.business_id,
        it.product_id,
        it.variant_id,
        sold_unit,
        COALESCE(NULLIF(btrim(it.product_unit), ''), sold_unit)
      ),
      1
    );
    base_qty := ROUND(it.quantity * conv_factor, 4);

    IF it.has_components AND COALESCE(it.consumption_mode, 'on_sale') = 'on_sale' THEN
      IF COALESCE(bs.track_quantity, true) THEN
        SELECT COALESCE(SUM(b.quantity), 0),
               COALESCE(SUM(b.quantity * b.average_cost) / NULLIF(SUM(b.quantity), 0), 0)
          INTO fg_qty, fg_cost
          FROM public.inventory_balances b
         WHERE b.business_id = s.business_id AND b.product_id = it.product_id
           AND b.variant_id IS NOT DISTINCT FROM it.variant_id
           AND b.warehouse_id IS NOT DISTINCT FROM s.location_id AND b.quantity > 0;
        from_stock := LEAST(GREATEST(fg_qty, 0), base_qty);
        remaining := ROUND(base_qty - from_stock, 4);
        line_cogs_val := 0;

        IF from_stock > 0 THEN
          fg_cost := COALESCE(NULLIF(fg_cost, 0), it.variant_cost, it.average_cost, it.cost_price, 0);
          INSERT INTO public.inventory_movements
            (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity,
             entered_quantity, entered_unit, unit,
             unit_cost, total_cost, reference, reference_type, reference_id, movement_date, notes, created_by)
          VALUES (s.business_id, it.product_id, it.variant_id, s.location_id, 'sale',
                  from_stock, from_stock, it.quantity, sold_unit, COALESCE(it.product_unit, sold_unit),
                  fg_cost, ROUND(fg_cost * from_stock, 2),
                  s.sale_number, 'sale', s.id, s.sale_date,
                  'Sale ' || s.sale_number || ' (from produced stock)',
                  COALESCE(s.created_by, auth.uid()));
          line_cogs_val := line_cogs_val + ROUND(fg_cost * from_stock, 2);
        END IF;

        IF remaining > 0 THEN
          FOR comp IN
            SELECT bc.component_product_id, bc.variant_id, bc.quantity, COALESCE(bc.waste_percent, 0) AS waste_percent, p.unit,
                   COALESCE(NULLIF(b.average_cost, 0), NULLIF(v.cost_price, 0),
                            CASE WHEN bc.variant_id IS NULL THEN COALESCE(NULLIF(p.average_cost, 0), p.cost_price) END, 0) AS component_cost
              FROM public.bundle_components bc
              JOIN public.products p ON p.id = bc.component_product_id AND p.business_id = s.business_id
              LEFT JOIN public.product_variants v ON v.id = bc.variant_id
              LEFT JOIN public.inventory_balances b ON b.business_id = s.business_id
                AND b.product_id = p.id AND b.variant_id IS NOT DISTINCT FROM bc.variant_id
                AND b.warehouse_id IS NOT DISTINCT FROM s.location_id AND b.batch_id IS NULL
             WHERE bc.bundle_product_id = it.product_id AND bc.business_id = s.business_id
          LOOP
            need := ROUND(comp.quantity * (1 + COALESCE(comp.waste_percent,0) / 100) / NULLIF(COALESCE(it.output_quantity,1), 0) * remaining, 4);
            INSERT INTO public.inventory_movements
              (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit, unit_cost, total_cost,
               reference, reference_type, reference_id, movement_date, notes, created_by)
            VALUES (s.business_id, comp.component_product_id, comp.variant_id, s.location_id, 'consumption',
                    need, need, comp.unit, comp.component_cost, ROUND(comp.component_cost * need, 2),
                    s.sale_number, 'sale', s.id, s.sale_date,
                    'Component for ' || s.sale_number, COALESCE(s.created_by, auth.uid()));
            line_cogs_val := line_cogs_val + ROUND(comp.component_cost * need, 2);
            total_cogs := total_cogs + ROUND(comp.component_cost * need, 2);
          END LOOP;
        END IF;

        UPDATE public.sale_items
           SET unit_cost = CASE WHEN it.quantity > 0 THEN ROUND(line_cogs_val / it.quantity, 4) ELSE 0 END,
               line_cogs = ROUND(line_cogs_val, 2)
         WHERE id = it.id;
      END IF;
      CONTINUE;
    END IF;

    CONTINUE WHEN it.inventory_model IN ('service','non_stock','digital','non_stocked_item')
               OR it.item_type IN ('service', 'non_stock')
               OR NOT COALESCE(it.track_stock, true);
    IF NOT COALESCE(bs.track_quantity, true) THEN CONTINUE; END IF;

    IF it.has_bom AND COALESCE(it.consumption_mode, 'on_sale') <> 'on_production'
       AND COALESCE(bs.sales_bom_mode, 'finished_good') = 'consume_components' THEN
      line_cogs_val := 0;
      FOR comp IN
        SELECT bi.component_product_id, bi.quantity, b.output_quantity
          FROM public.bill_of_materials b
          JOIN public.bom_items bi ON bi.bom_id = b.id
         WHERE b.product_id = it.product_id AND b.business_id = s.business_id
         LIMIT 200
      LOOP
        SELECT COALESCE(NULLIF(average_cost,0), cost_price, 0) INTO cost
          FROM public.products
         WHERE id = comp.component_product_id AND business_id = s.business_id;
        need := ROUND(comp.quantity / NULLIF(COALESCE(comp.output_quantity,1),0) * base_qty, 4);
        INSERT INTO public.inventory_movements
          (business_id, product_id, warehouse_id, type, quantity, base_quantity, unit_cost, total_cost,
           reference, reference_type, reference_id, movement_date, notes, created_by)
        VALUES (s.business_id, comp.component_product_id, s.location_id, 'consumption',
                need, need, cost, ROUND(cost * need, 2), s.sale_number, 'sale', s.id, s.sale_date,
                'Recipe consumption for ' || s.sale_number, COALESCE(s.created_by, auth.uid()));
        line_cogs_val := line_cogs_val + ROUND(cost * need, 2);
        total_cogs := total_cogs + ROUND(cost * need, 2);
      END LOOP;

      UPDATE public.sale_items
         SET unit_cost = CASE WHEN it.quantity > 0 THEN ROUND(line_cogs_val / it.quantity, 4) ELSE 0 END,
             line_cogs = ROUND(line_cogs_val, 2)
       WHERE id = it.id;
      CONTINUE;
    END IF;

    IF it.item_costing = 'last_purchase' THEN
      cost := CASE WHEN it.variant_id IS NOT NULL
                   THEN COALESCE(NULLIF(it.v_lpc,0), it.variant_cost, 0)
                   ELSE COALESCE(NULLIF(it.p_lpc,0), it.cost_price, 0) END;
    ELSIF COALESCE(it.item_costing, bs.costing_method, 'weighted_average') = 'standard' THEN
      cost := CASE WHEN it.variant_id IS NOT NULL
                   THEN COALESCE(it.variant_cost, it.standard_cost, 0)
                   ELSE COALESCE(it.standard_cost, it.average_cost, it.cost_price, 0) END;
    ELSE
      SELECT COALESCE(b.average_cost, 0) INTO cost
        FROM public.inventory_balances b
       WHERE b.business_id = s.business_id AND b.product_id = it.product_id
         AND b.variant_id IS NOT DISTINCT FROM it.variant_id
         AND b.warehouse_id IS NOT DISTINCT FROM s.location_id
       ORDER BY (b.batch_id IS NULL) DESC
       LIMIT 1;
      cost := CASE WHEN it.variant_id IS NOT NULL
                   THEN COALESCE(NULLIF(cost, 0), it.variant_cost, 0)
                   ELSE COALESCE(NULLIF(cost, 0), it.average_cost, it.cost_price, 0) END;
    END IF;

    line_cogs_val := ROUND(cost * base_qty, 2);

    INSERT INTO public.inventory_movements
      (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity,
       entered_quantity, entered_unit, unit,
       unit_cost, total_cost, reference, reference_type, reference_id, movement_date, notes, created_by)
    VALUES (s.business_id, it.product_id, it.variant_id, s.location_id, 'sale',
            base_qty, base_qty, it.quantity, sold_unit, COALESCE(it.product_unit, sold_unit),
            cost, line_cogs_val,
            s.sale_number, 'sale', s.id, s.sale_date,
            CASE WHEN lower(btrim(sold_unit)) <> lower(btrim(COALESCE(it.product_unit, sold_unit)))
                 THEN 'Sale ' || s.sale_number || ' (' || it.quantity || ' ' || sold_unit || ')'
                 ELSE 'Sale ' || s.sale_number END,
            COALESCE(s.created_by, auth.uid()));

    UPDATE public.sale_items
       SET unit_cost = ROUND(cost * conv_factor, 4),
           line_cogs = line_cogs_val
     WHERE id = it.id;
  END LOOP;

  SELECT COALESCE(SUM(COALESCE(total_cost, unit_cost * quantity)), 0) INTO cost
    FROM public.inventory_movements
   WHERE reference_id = s.id AND reference_type = 'sale';
  total_cogs := GREATEST(total_cogs, COALESCE(cost, 0));

  UPDATE public.inventory_reservations SET status = 'released', updated_at = now()
   WHERE sale_id = s.id AND status = 'active';

  UPDATE public.sales
     SET inventory_posted = true, posted_at = now(),
         status = CASE WHEN document_type IN ('sale','pos_sale') THEN 'completed' ELSE 'fulfilled' END,
         fulfillment_status = 'fulfilled', customer_status = 'delivered',
         cost_total = total_cogs,
         base_total = ROUND(total * COALESCE(NULLIF(exchange_rate,0),1), 2),
         updated_at = now()
   WHERE id = s.id;

  UPDATE public.sale_items SET fulfilled_quantity = quantity WHERE sale_id = s.id;

  IF outstanding > 0.009 THEN
    INSERT INTO public.accounts_receivable (business_id, customer_id, sale_id, amount, paid, due_date, status, notes)
    VALUES (s.business_id, s.customer_id, s.id, s.total, COALESCE(s.paid, 0),
            COALESCE(s.due_date, s.sale_date + public.payment_terms_days(COALESCE(s.payment_terms,'due_on_receipt'))),
            'open', 'Sale ' || s.sale_number);
    IF s.customer_id IS NOT NULL THEN
      UPDATE public.customers SET balance = COALESCE(balance,0) + outstanding WHERE id = s.customer_id;
    END IF;
  END IF;

  INSERT INTO public.cash_transactions (business_id, type, amount, category, description, reference, transaction_date, created_by)
  SELECT s.business_id, 'in', SUM(amount), 'sales', 'Cash from ' || s.sale_number, s.sale_number, s.sale_date, COALESCE(s.created_by, auth.uid())
    FROM public.sale_payments
   WHERE sale_id = s.id AND method = 'cash' AND NOT is_refund
  HAVING SUM(amount) > 0;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (s.business_id, auth.uid(), 'sale_completed', 'sales', s.sale_number,
          jsonb_build_object('total', s.total, 'cogs', total_cogs, 'location', s.location_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.post_sales_return(_return_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  r public.sales%ROWTYPE;
  it record;
  cost numeric;
  total_cogs numeric := 0;
  sold numeric;
  already numeric;
  ret_unit text;
  conv_factor numeric;
  base_qty numeric;
  base_unit_cost numeric;
BEGIN
  SELECT * INTO r FROM public.sales WHERE id = _return_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Return not found'; END IF;
  IF NOT public.can_write_business(r.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF r.inventory_posted THEN RAISE EXCEPTION 'This return was already posted'; END IF;

  FOR it IN
    SELECT si.*, p.inventory_model, p.unit AS product_unit
      FROM public.sale_items si
      JOIN public.products p ON p.id = si.product_id
     WHERE si.sale_id = _return_id
  LOOP
    IF it.quantity <= 0 THEN RAISE EXCEPTION 'Return quantity must be positive'; END IF;

    IF r.original_sale_id IS NOT NULL THEN
      SELECT COALESCE(SUM(quantity),0), COALESCE(SUM(returned_quantity),0) INTO sold, already
        FROM public.sale_items
       WHERE sale_id = r.original_sale_id
         AND product_id = it.product_id
         AND variant_id IS NOT DISTINCT FROM it.variant_id;
      IF it.quantity + already > sold THEN
        RAISE EXCEPTION 'Cannot return more than was sold (sold %, already returned %)', sold, already;
      END IF;
      UPDATE public.sale_items SET returned_quantity = COALESCE(returned_quantity,0) + it.quantity
       WHERE sale_id = r.original_sale_id
         AND product_id = it.product_id
         AND variant_id IS NOT DISTINCT FROM it.variant_id;
    END IF;

    CONTINUE WHEN it.inventory_model IN ('service','non_stock','digital');

    ret_unit := COALESCE(NULLIF(btrim(it.unit), ''), NULLIF(btrim(it.product_unit), ''), 'pc');
    conv_factor := COALESCE(
      public.resolve_unit_conversion_factor(
        r.business_id,
        it.product_id,
        it.variant_id,
        ret_unit,
        COALESCE(NULLIF(btrim(it.product_unit), ''), ret_unit)
      ),
      1
    );
    base_qty := ROUND(it.quantity * conv_factor, 4);

    -- Prefer converting line unit_cost back to base stock unit cost; fallback to product average/cost_price
    cost := COALESCE(
      CASE WHEN COALESCE(it.unit_cost, 0) > 0 AND conv_factor > 0
           THEN ROUND(it.unit_cost / conv_factor, 4)
           ELSE NULL END,
      (SELECT COALESCE(average_cost, cost_price, 0) FROM public.products WHERE id = it.product_id)
    );
    base_unit_cost := COALESCE(cost, 0);

    INSERT INTO public.inventory_movements
      (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity,
       entered_quantity, entered_unit, unit,
       unit_cost, total_cost, reference, reference_type, reference_id, movement_date, reason, created_by)
    VALUES (r.business_id, it.product_id, it.variant_id, r.location_id, 'return_in',
            base_qty, base_qty, it.quantity, ret_unit, COALESCE(it.product_unit, ret_unit),
            base_unit_cost, ROUND(base_unit_cost * base_qty, 2), r.sale_number, 'sales_return', r.id, r.sale_date,
            COALESCE(it.condition, 'resellable'), COALESCE(r.created_by, auth.uid()));
    total_cogs := total_cogs + ROUND(base_unit_cost * base_qty, 2);

    IF COALESCE(it.condition, 'resellable') <> 'resellable' THEN
      INSERT INTO public.inventory_movements
        (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity,
         entered_quantity, entered_unit, unit,
         unit_cost, total_cost, reference, reference_type, reference_id, movement_date, reason, created_by)
      VALUES (r.business_id, it.product_id, it.variant_id, r.location_id, 'damage',
              base_qty, base_qty, it.quantity, ret_unit, COALESCE(it.product_unit, ret_unit),
              base_unit_cost, ROUND(base_unit_cost * base_qty, 2), r.sale_number, 'sales_return', r.id, r.sale_date,
              it.condition, COALESCE(r.created_by, auth.uid()));
    END IF;
  END LOOP;

  UPDATE public.sales SET inventory_posted = true, posted_at = now(), status = 'completed',
         cost_total = -total_cogs, updated_at = now() WHERE id = r.id;

  IF r.original_sale_id IS NOT NULL AND r.total > 0 THEN
    UPDATE public.accounts_receivable ar
       SET amount = GREATEST(ar.amount - r.total, 0), updated_at = now()
     WHERE ar.sale_id = r.original_sale_id AND ar.status <> 'paid';
  END IF;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (r.business_id, auth.uid(), 'sales_return', 'sales', r.sale_number,
          jsonb_build_object('total', r.total, 'cogs_reversed', total_cogs));
END;
$$;

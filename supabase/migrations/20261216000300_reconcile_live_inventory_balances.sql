-- Repair NULL warehouse movement writes, harden stock triggers, and idempotently
-- reconcile inventory_balances, products.stock, product_variants.stock, and warehouses.

-- 1. Auto-assign active default warehouse when warehouse_id is omitted on inventory_movements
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

  NEW.caused_negative_stock := true;
  SELECT COALESCE(NULLIF(v.cost_price, 0), NULLIF(pr.cost_price, 0), pr.average_cost, 0)
    INTO current_unit_cost
    FROM public.products pr
    LEFT JOIN public.product_variants v
      ON v.id = NEW.variant_id AND v.business_id = NEW.business_id
   WHERE pr.id = NEW.product_id AND pr.business_id = NEW.business_id;
  NEW.unit_cost := current_unit_cost;
  NEW.total_cost := current_unit_cost * requested_qty;

  UPDATE public.sale_items
     SET unit_cost = current_unit_cost
   WHERE sale_id = NEW.reference_id
     AND product_id = NEW.product_id
     AND variant_id IS NOT DISTINCT FROM NEW.variant_id;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_negative_stock() FROM PUBLIC, anon, authenticated;

-- 2. Harden apply_inventory_movement() scoping, aggregation, NULL safety, and variant transfers
CREATE OR REPLACE FUNCTION public.apply_inventory_movement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s integer := public.movement_sign(NEW.type);
  qty numeric := COALESCE(NEW.base_quantity, NEW.quantity);
  delta numeric;
  prev_qty numeric;
  prev_cost numeric;
  new_cost numeric;
BEGIN
  IF NEW.type = 'stock_count' THEN
    delta := qty - COALESCE((
      SELECT SUM(b.quantity)
        FROM public.inventory_balances b
       WHERE b.business_id = NEW.business_id
         AND b.product_id = NEW.product_id
         AND b.warehouse_id IS NOT DISTINCT FROM NEW.warehouse_id
         AND b.variant_id IS NOT DISTINCT FROM NEW.variant_id
    ), 0);
  ELSE
    delta := s * qty;
  END IF;

  UPDATE public.products
     SET stock = COALESCE(stock, 0) + delta,
         updated_at = now()
   WHERE id = NEW.product_id
     AND business_id = NEW.business_id;

  IF NEW.variant_id IS NOT NULL THEN
    UPDATE public.product_variants
       SET stock = COALESCE(stock, 0) + delta,
           updated_at = now()
     WHERE id = NEW.variant_id
       AND business_id = NEW.business_id;
  END IF;

  SELECT COALESCE(SUM(b.quantity), 0), COALESCE(MAX(b.average_cost), 0)
    INTO prev_qty, prev_cost
    FROM public.inventory_balances b
   WHERE b.business_id = NEW.business_id
     AND b.product_id = NEW.product_id
     AND b.warehouse_id IS NOT DISTINCT FROM NEW.warehouse_id
     AND b.variant_id IS NOT DISTINCT FROM NEW.variant_id;

  prev_qty := COALESCE(prev_qty, 0);
  prev_cost := COALESCE(prev_cost, 0);
  IF delta > 0 AND COALESCE(NEW.unit_cost, 0) > 0 AND (prev_qty + delta) > 0 THEN
    new_cost := ((prev_qty * prev_cost) + (delta * NEW.unit_cost)) / (prev_qty + delta);
  ELSE
    new_cost := prev_cost;
  END IF;

  INSERT INTO public.inventory_balances (
    business_id, product_id, variant_id, warehouse_id, batch_id, quantity, average_cost
  )
  VALUES (
    NEW.business_id,
    NEW.product_id,
    NEW.variant_id,
    NEW.warehouse_id,
    NEW.batch_id,
    delta,
    COALESCE(NULLIF(new_cost, 0), NEW.unit_cost, 0)
  )
  ON CONFLICT (
    business_id,
    product_id,
    COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  DO UPDATE SET
    quantity = public.inventory_balances.quantity + delta,
    average_cost = COALESCE(NULLIF(new_cost, 0), public.inventory_balances.average_cost),
    updated_at = now();

  IF NEW.type = 'transfer_out' AND NEW.to_warehouse_id IS NOT NULL THEN
    INSERT INTO public.inventory_balances (
      business_id, product_id, variant_id, warehouse_id, quantity, average_cost
    )
    VALUES (
      NEW.business_id, NEW.product_id, NEW.variant_id, NEW.to_warehouse_id, qty, COALESCE(NEW.unit_cost, 0)
    )
    ON CONFLICT (
      business_id,
      product_id,
      COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
      COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid)
    )
    DO UPDATE SET
      quantity = public.inventory_balances.quantity + qty,
      updated_at = now();

    UPDATE public.products
       SET stock = COALESCE(stock, 0) + qty,
           updated_at = now()
     WHERE id = NEW.product_id
       AND business_id = NEW.business_id;

    IF NEW.variant_id IS NOT NULL THEN
      UPDATE public.product_variants
         SET stock = COALESCE(stock, 0) + qty,
             updated_at = now()
       WHERE id = NEW.variant_id
         AND business_id = NEW.business_id;
    END IF;
  END IF;

  IF NEW.batch_id IS NOT NULL THEN
    UPDATE public.batches
       SET remaining_quantity = remaining_quantity + delta,
           updated_at = now()
     WHERE id = NEW.batch_id
       AND business_id = NEW.business_id;
  END IF;

  IF delta > 0 AND COALESCE(NEW.unit_cost, 0) > 0 THEN
    INSERT INTO public.cost_history (
      business_id, product_id, variant_id, old_cost, new_cost, method, reason, created_by
    )
    SELECT NEW.business_id, NEW.product_id, NEW.variant_id, p.average_cost, new_cost, 'weighted_average', NEW.type, NEW.created_by
      FROM public.products p
     WHERE p.id = NEW.product_id
       AND p.business_id = NEW.business_id
       AND p.average_cost IS DISTINCT FROM new_cost;

    UPDATE public.products
       SET average_cost = new_cost
     WHERE id = NEW.product_id
       AND business_id = NEW.business_id;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_inventory_movement() FROM PUBLIC, authenticated, anon;

-- 3. Idempotent backfill & reconciliation for existing businesses
DO $$
DECLARE
  b record;
  default_wh_id uuid;
  reactivated_wh_id uuid;
BEGIN
  -- 3a. Guarantee every business has an active primary default warehouse
  FOR b IN SELECT id FROM public.businesses LOOP
    SELECT w.id INTO default_wh_id
      FROM public.warehouses w
     WHERE w.business_id = b.id
       AND COALESCE(w.is_active, true) = true
     ORDER BY COALESCE(w.is_default, false) DESC, w.created_at ASC
     LIMIT 1;

    IF default_wh_id IS NULL THEN
      SELECT w.id INTO reactivated_wh_id
        FROM public.warehouses w
       WHERE w.business_id = b.id
       ORDER BY COALESCE(w.is_default, false) DESC, w.created_at ASC
       LIMIT 1;

      IF reactivated_wh_id IS NOT NULL THEN
        UPDATE public.warehouses
           SET is_active = true,
               is_default = true,
               updated_at = now()
         WHERE id = reactivated_wh_id;
        default_wh_id := reactivated_wh_id;
      ELSE
        INSERT INTO public.warehouses (business_id, name, code, type, is_default, is_active)
        VALUES (b.id, 'Main Location', 'MAIN', 'warehouse', true, true)
        RETURNING id INTO default_wh_id;
      END IF;
    ELSIF NOT EXISTS (
      SELECT 1 FROM public.warehouses w
       WHERE w.business_id = b.id
         AND COALESCE(w.is_active, true) = true
         AND COALESCE(w.is_default, false) = true
    ) THEN
      UPDATE public.warehouses
         SET is_default = true,
             updated_at = now()
       WHERE id = default_wh_id;
    END IF;
  END LOOP;

  -- 3b. Merge NULL-warehouse inventory_balances rows into each business's primary default warehouse
  WITH primary_wh AS (
    SELECT DISTINCT ON (w.business_id) w.business_id, w.id AS default_wh_id
      FROM public.warehouses w
     WHERE COALESCE(w.is_active, true) = true
     ORDER BY w.business_id, COALESCE(w.is_default, false) DESC, w.created_at ASC
  )
  INSERT INTO public.inventory_balances (
    business_id, product_id, variant_id, warehouse_id, batch_id, quantity, average_cost
  )
  SELECT ib.business_id, ib.product_id, ib.variant_id, pw.default_wh_id, ib.batch_id, ib.quantity, ib.average_cost
    FROM public.inventory_balances ib
    JOIN primary_wh pw ON pw.business_id = ib.business_id
   WHERE ib.warehouse_id IS NULL
  ON CONFLICT (
    business_id,
    product_id,
    COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  DO UPDATE SET
    quantity = public.inventory_balances.quantity + EXCLUDED.quantity,
    average_cost = COALESCE(NULLIF(public.inventory_balances.average_cost, 0), EXCLUDED.average_cost),
    updated_at = now();

  DELETE FROM public.inventory_balances WHERE warehouse_id IS NULL;

  -- 3c. Reconcile movement-derived balances when balance rows are missing or wrongly 0
  WITH primary_wh AS (
    SELECT DISTINCT ON (w.business_id) w.business_id, w.id AS default_wh_id
      FROM public.warehouses w
     WHERE COALESCE(w.is_active, true) = true
     ORDER BY w.business_id, COALESCE(w.is_default, false) DESC, w.created_at ASC
  ),
  raw_entries AS (
    SELECT
      m.business_id,
      m.product_id,
      m.variant_id,
      COALESCE(m.warehouse_id, pw.default_wh_id) AS warehouse_id,
      m.type,
      COALESCE(m.base_quantity, m.quantity, 0) AS qty,
      COALESCE(m.unit_cost, 0) AS unit_cost,
      m.created_at,
      m.id
    FROM public.inventory_movements m
    JOIN primary_wh pw ON pw.business_id = m.business_id
    UNION ALL
    SELECT
      m.business_id,
      m.product_id,
      m.variant_id,
      m.to_warehouse_id AS warehouse_id,
      'transfer_in' AS type,
      COALESCE(m.base_quantity, m.quantity, 0) AS qty,
      COALESCE(m.unit_cost, 0) AS unit_cost,
      m.created_at,
      m.id
    FROM public.inventory_movements m
    WHERE m.type = 'transfer_out' AND m.to_warehouse_id IS NOT NULL
  ),
  latest_count AS (
    SELECT DISTINCT ON (business_id, product_id, variant_id, warehouse_id)
      business_id,
      product_id,
      variant_id,
      warehouse_id,
      qty AS count_qty,
      created_at AS count_created_at,
      id AS count_id
    FROM raw_entries
    WHERE type = 'stock_count'
    ORDER BY business_id, product_id, variant_id, warehouse_id, created_at DESC, id DESC
  ),
  net_by_key AS (
    SELECT
      r.business_id,
      r.product_id,
      r.variant_id,
      r.warehouse_id,
      COALESCE(MAX(lc.count_qty), 0)
        + COALESCE(SUM(
            CASE
              WHEN lc.count_created_at IS NOT NULL
                   AND (r.created_at < lc.count_created_at OR (r.created_at = lc.count_created_at AND r.id <= lc.count_id))
                THEN 0
              WHEN r.type = 'stock_count' THEN 0
              ELSE public.movement_sign(r.type) * r.qty
            END
          ), 0) AS computed_qty,
      MAX(NULLIF(r.unit_cost, 0)) AS last_cost
    FROM raw_entries r
    LEFT JOIN latest_count lc
      ON lc.business_id = r.business_id
     AND lc.product_id = r.product_id
     AND lc.variant_id IS NOT DISTINCT FROM r.variant_id
     AND lc.warehouse_id IS NOT DISTINCT FROM r.warehouse_id
    GROUP BY r.business_id, r.product_id, r.variant_id, r.warehouse_id
  )
  INSERT INTO public.inventory_balances (
    business_id, product_id, variant_id, warehouse_id, quantity, average_cost
  )
  SELECT
    n.business_id,
    n.product_id,
    n.variant_id,
    n.warehouse_id,
    n.computed_qty,
    COALESCE(n.last_cost, 0)
  FROM net_by_key n
  WHERE n.computed_qty > 0
  ON CONFLICT (
    business_id,
    product_id,
    COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  DO UPDATE SET
    quantity = CASE
      WHEN public.inventory_balances.quantity = 0 THEN EXCLUDED.quantity
      ELSE public.inventory_balances.quantity
    END,
    average_cost = COALESCE(NULLIF(public.inventory_balances.average_cost, 0), EXCLUDED.average_cost),
    updated_at = now();

  -- 3d. Backfill unpopulated positive legacy products.stock where total balances = 0 and no reducing/count movement exists
  WITH primary_wh AS (
    SELECT DISTINCT ON (w.business_id) w.business_id, w.id AS default_wh_id
      FROM public.warehouses w
     WHERE COALESCE(w.is_active, true) = true
     ORDER BY w.business_id, COALESCE(w.is_default, false) DESC, w.created_at ASC
  )
  INSERT INTO public.inventory_balances (
    business_id, product_id, variant_id, warehouse_id, quantity, average_cost
  )
  SELECT
    p.business_id,
    p.id,
    NULL::uuid,
    COALESCE(p.default_location_id, pw.default_wh_id),
    p.stock,
    COALESCE(NULLIF(p.average_cost, 0), p.cost_price, 0)
  FROM public.products p
  JOIN primary_wh pw ON pw.business_id = p.business_id
  WHERE COALESCE(p.stock, 0) > 0
    AND NOT COALESCE(p.has_variants, false)
    AND COALESCE((
      SELECT SUM(ib.quantity) FROM public.inventory_balances ib
       WHERE ib.business_id = p.business_id AND ib.product_id = p.id
    ), 0) = 0
    AND NOT EXISTS (
      SELECT 1 FROM public.inventory_movements m
       WHERE m.business_id = p.business_id
         AND m.product_id = p.id
         AND (public.movement_sign(m.type) < 0 OR m.type = 'stock_count' OR m.reference_type = 'stock_count')
    )
  ON CONFLICT (
    business_id,
    product_id,
    COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  DO UPDATE SET
    quantity = CASE
      WHEN public.inventory_balances.quantity = 0 THEN EXCLUDED.quantity
      ELSE public.inventory_balances.quantity
    END,
    average_cost = COALESCE(NULLIF(public.inventory_balances.average_cost, 0), EXCLUDED.average_cost),
    updated_at = now();

  -- 3e. Backfill unpopulated positive legacy product_variants.stock where variant balances = 0 and no reducing/count movement exists
  WITH primary_wh AS (
    SELECT DISTINCT ON (w.business_id) w.business_id, w.id AS default_wh_id
      FROM public.warehouses w
     WHERE COALESCE(w.is_active, true) = true
     ORDER BY w.business_id, COALESCE(w.is_default, false) DESC, w.created_at ASC
  )
  INSERT INTO public.inventory_balances (
    business_id, product_id, variant_id, warehouse_id, quantity, average_cost
  )
  SELECT
    v.business_id,
    v.product_id,
    v.id,
    COALESCE(p.default_location_id, pw.default_wh_id),
    v.stock,
    COALESCE(NULLIF(v.cost_price, 0), p.average_cost, p.cost_price, 0)
  FROM public.product_variants v
  JOIN public.products p ON p.id = v.product_id AND p.business_id = v.business_id
  JOIN primary_wh pw ON pw.business_id = v.business_id
  WHERE COALESCE(v.stock, 0) > 0
    AND COALESCE((
      SELECT SUM(ib.quantity) FROM public.inventory_balances ib
       WHERE ib.business_id = v.business_id AND ib.variant_id = v.id
    ), 0) = 0
    AND NOT EXISTS (
      SELECT 1 FROM public.inventory_movements m
       WHERE m.business_id = v.business_id
         AND m.variant_id = v.id
         AND (public.movement_sign(m.type) < 0 OR m.type = 'stock_count' OR m.reference_type = 'stock_count')
    )
  ON CONFLICT (
    business_id,
    product_id,
    COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  DO UPDATE SET
    quantity = CASE
      WHEN public.inventory_balances.quantity = 0 THEN EXCLUDED.quantity
      ELSE public.inventory_balances.quantity
    END,
    average_cost = COALESCE(NULLIF(public.inventory_balances.average_cost, 0), EXCLUDED.average_cost),
    updated_at = now();

  -- 3f. Re-sync cached products.stock and product_variants.stock from summed inventory_balances
  UPDATE public.product_variants v
     SET stock = b.total_qty,
         updated_at = now()
    FROM (
      SELECT business_id, variant_id, SUM(quantity) AS total_qty
        FROM public.inventory_balances
       WHERE variant_id IS NOT NULL
       GROUP BY business_id, variant_id
    ) b
   WHERE v.id = b.variant_id
     AND v.business_id = b.business_id
     AND COALESCE(v.stock, 0) IS DISTINCT FROM b.total_qty;

  UPDATE public.products p
     SET stock = b.total_qty,
         updated_at = now()
    FROM (
      SELECT business_id, product_id, SUM(quantity) AS total_qty
        FROM public.inventory_balances
       GROUP BY business_id, product_id
    ) b
   WHERE p.id = b.product_id
     AND p.business_id = b.business_id
     AND COALESCE(p.stock, 0) IS DISTINCT FROM b.total_qty;
END $$;

NOTIFY pgrst, 'reload schema';

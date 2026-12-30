-- =====================================================================
-- Single-Location Consolidation & Cross-Business Stock Movement
-- Idempotent migration:
--   1. Ensures every business has exactly one active primary warehouse
--      (is_default = true, is_active = true).
--   2. Merges inventory_balances across secondary/NULL warehouses into
--      each business's single primary warehouse without double-counting,
--      and re-syncs products.stock & product_variants.stock.
--   3. Reassigns active warehouse pointers (products.default_location_id,
--      in-stock serials, batches, registers, held orders, active
--      reservations, and commerce allocations if present) while
--      preserving historical movement/audit warehouse IDs.
--   4. Soft-retires secondary warehouses (is_active = false, is_default = false)
--      and clears legacy multi-location flags in business_settings.
--   5. Updates capability_enabled(), transfer/movement/location guards,
--      create_stock_transfer(), and receive_stock_transfer() so
--      business-to-business transfers always work cleanly without
--      track_locations or enable_stock_transfers gating.
-- =====================================================================

-- 1. Consolidate warehouses, balances, active pointers, and settings per business
DO $$
DECLARE
  b RECORD;
  primary_wh_id uuid;
  has_commerce_alloc boolean := to_regclass('public.commerce_allocations') IS NOT NULL;
  has_stock_count_items boolean := to_regclass('public.stock_count_items') IS NOT NULL;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS _slc_merged_balances (
    product_id uuid NOT NULL,
    variant_id uuid,
    qty numeric NOT NULL DEFAULT 0,
    avg_cost numeric NOT NULL DEFAULT 0,
    batch_id uuid
  ) ON COMMIT DROP;

  FOR b IN SELECT id FROM public.businesses LOOP
    primary_wh_id := NULL;

    SELECT w.id
      INTO primary_wh_id
      FROM public.warehouses w
     WHERE w.business_id = b.id
     ORDER BY COALESCE(w.is_active, true) DESC,
              COALESCE(w.is_default, false) DESC,
              w.created_at ASC,
              w.id ASC
     LIMIT 1;

    IF primary_wh_id IS NULL THEN
      INSERT INTO public.warehouses (business_id, name, type, is_default, is_active)
      VALUES (b.id, 'Main', 'store', true, true)
      RETURNING id INTO primary_wh_id;
    ELSE
      UPDATE public.warehouses
         SET is_default = true,
             is_active = true,
             updated_at = now()
       WHERE id = primary_wh_id
         AND (COALESCE(is_default, false) = false OR COALESCE(is_active, true) = false);
    END IF;

    -- Aggregate balances across all existing warehouses (and NULL warehouse_id)
    TRUNCATE TABLE _slc_merged_balances;
    INSERT INTO _slc_merged_balances (product_id, variant_id, qty, avg_cost, batch_id)
    SELECT
      ib.product_id,
      ib.variant_id,
      COALESCE(SUM(ib.quantity), 0) AS qty,
      COALESCE(
        SUM(
          CASE
            WHEN ib.quantity > 0 AND COALESCE(ib.average_cost, 0) > 0
              THEN ib.quantity * ib.average_cost
            ELSE 0
          END
        )
          / NULLIF(
            SUM(
              CASE
                WHEN ib.quantity > 0 AND COALESCE(ib.average_cost, 0) > 0
                  THEN ib.quantity
                ELSE 0
              END
            ),
            0
          ),
        MAX(NULLIF(ib.average_cost, 0)),
        0
      ) AS avg_cost,
      (
        ARRAY_AGG(
          ib.batch_id
          ORDER BY (ib.warehouse_id = primary_wh_id) DESC,
                   ib.updated_at DESC NULLS LAST,
                   ib.created_at DESC NULLS LAST
        ) FILTER (WHERE ib.batch_id IS NOT NULL)
      )[1] AS batch_id
    FROM public.inventory_balances ib
    WHERE ib.business_id = b.id
    GROUP BY ib.product_id, ib.variant_id;

    INSERT INTO public.inventory_balances (
      business_id, product_id, variant_id, warehouse_id, batch_id, quantity, average_cost
    )
    SELECT
      b.id, mb.product_id, mb.variant_id, primary_wh_id, mb.batch_id, mb.qty, mb.avg_cost
    FROM _slc_merged_balances mb
    ON CONFLICT (
      business_id,
      product_id,
      COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
      COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid)
    )
    DO UPDATE SET
      quantity = EXCLUDED.quantity,
      average_cost = COALESCE(NULLIF(EXCLUDED.average_cost, 0), public.inventory_balances.average_cost),
      batch_id = COALESCE(EXCLUDED.batch_id, public.inventory_balances.batch_id),
      updated_at = now();

    DELETE FROM public.inventory_balances
     WHERE business_id = b.id
       AND warehouse_id IS DISTINCT FROM primary_wh_id;

    -- Keep cached product & variant stock totals aligned with consolidated balances
    UPDATE public.products p
       SET stock = agg.total_qty,
           updated_at = now()
      FROM (
        SELECT product_id, COALESCE(SUM(quantity), 0) AS total_qty
          FROM public.inventory_balances
         WHERE business_id = b.id
           AND variant_id IS NULL
         GROUP BY product_id
      ) agg
     WHERE p.id = agg.product_id
       AND p.business_id = b.id
       AND p.stock IS DISTINCT FROM agg.total_qty;

    UPDATE public.product_variants pv
       SET stock = agg.total_qty,
           updated_at = now()
      FROM (
        SELECT variant_id, COALESCE(SUM(quantity), 0) AS total_qty
          FROM public.inventory_balances
         WHERE business_id = b.id
           AND variant_id IS NOT NULL
         GROUP BY variant_id
      ) agg
     WHERE pv.id = agg.variant_id
       AND pv.business_id = b.id
       AND pv.stock IS DISTINCT FROM agg.total_qty;

    -- Re-point active location foreign keys while preserving historical movement/audit rows
    UPDATE public.products
       SET default_location_id = primary_wh_id,
           updated_at = now()
     WHERE business_id = b.id
       AND default_location_id IS DISTINCT FROM primary_wh_id;

    UPDATE public.serial_numbers
       SET warehouse_id = primary_wh_id,
           updated_at = now()
     WHERE business_id = b.id
       AND status IN ('in_stock', 'reserved', 'returned')
       AND warehouse_id IS DISTINCT FROM primary_wh_id;

    UPDATE public.batches
       SET warehouse_id = primary_wh_id,
           updated_at = now()
     WHERE business_id = b.id
       AND warehouse_id IS DISTINCT FROM primary_wh_id;

    UPDATE public.cash_registers
       SET location_id = primary_wh_id,
           updated_at = now()
     WHERE business_id = b.id
       AND location_id IS DISTINCT FROM primary_wh_id;

    UPDATE public.held_orders
       SET location_id = primary_wh_id,
           updated_at = now()
     WHERE business_id = b.id
       AND location_id IS DISTINCT FROM primary_wh_id;

    UPDATE public.inventory_reservations
       SET warehouse_id = primary_wh_id,
           updated_at = now()
     WHERE business_id = b.id
       AND status = 'active'
       AND warehouse_id IS DISTINCT FROM primary_wh_id;

    IF has_commerce_alloc THEN
      EXECUTE $sql$
        DELETE FROM public.commerce_allocations ca
         WHERE ca.business_id = $1
           AND ca.warehouse_id IS DISTINCT FROM $2
           AND EXISTS (
             SELECT 1
               FROM public.commerce_allocations existing_primary
              WHERE existing_primary.business_id = $1
                AND existing_primary.listing_id = ca.listing_id
                AND existing_primary.warehouse_id = $2
           )
      $sql$ USING b.id, primary_wh_id;

      EXECUTE $sql$
        UPDATE public.commerce_allocations
           SET warehouse_id = $2,
               updated_at = now()
         WHERE business_id = $1
           AND warehouse_id IS DISTINCT FROM $2
      $sql$ USING b.id, primary_wh_id;
    END IF;

    IF has_stock_count_items THEN
      EXECUTE $sql$
        UPDATE public.stock_counts
           SET warehouse_id = $2
         WHERE business_id = $1
           AND status = 'draft'
           AND warehouse_id IS DISTINCT FROM $2
      $sql$ USING b.id, primary_wh_id;
    END IF;

    -- Soft-retire secondary warehouses safely (do not hard-delete historical references)
    UPDATE public.warehouses
       SET is_active = false,
           is_default = false,
           updated_at = now()
     WHERE business_id = b.id
       AND id <> primary_wh_id
       AND (COALESCE(is_active, true) = true OR COALESCE(is_default, false) = true);
  END LOOP;

  -- Disable legacy multi-location settings flags across businesses
  UPDATE public.business_settings
     SET track_locations = false,
         enable_stock_transfers = false,
         updated_at = now()
   WHERE COALESCE(track_locations, false) = true
      OR COALESCE(enable_stock_transfers, false) = true;
END $$;

-- 2. Decouple capability_enabled() from legacy track_locations / enable_stock_transfers blocking
CREATE OR REPLACE FUNCTION public.capability_enabled(_business_id uuid, _key text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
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
    WHEN 'track_locations' THEN false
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
    WHEN 'enable_stock_transfers' THEN true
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
    WHEN 'enable_stock_transfers' THEN ARRAY['track_quantity']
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
$$;

REVOKE ALL ON FUNCTION public.capability_enabled(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.capability_enabled(uuid, text) TO authenticated, service_role;

-- 3. Update transfer, movement, and warehouse guards for single-location + cross-business moves
CREATE OR REPLACE FUNCTION public.guard_transfer_capability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF COALESCE(NEW.is_cross_business, false)
     OR NEW.source_business_id IS DISTINCT FROM NEW.dest_business_id THEN
    PERFORM public.require_capability(NEW.source_business_id, 'track_quantity', 'Inventory quantity tracking');
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Each business operates as a single location. Select another business to move stock.'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_movement_capability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.type IN ('waste','damage','spoilage','expired') THEN
    PERFORM public.require_capability(NEW.business_id, 'enable_waste', 'Waste tracking');
  END IF;
  IF NEW.type = 'transfer_out' THEN
    PERFORM public.require_capability(NEW.business_id, 'track_quantity', 'Inventory quantity tracking');
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_location_capability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  active_existing integer;
BEGIN
  IF COALESCE(NEW.is_active, true) = false THEN
    RETURN NEW;
  END IF;

  SELECT count(*)
    INTO active_existing
    FROM public.warehouses w
   WHERE w.business_id = NEW.business_id
     AND COALESCE(w.is_active, true) = true;

  IF active_existing = 0 THEN
    NEW.is_default := true;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Each business operates as a single location.'
    USING ERRCODE = 'check_violation';
END;
$$;

-- 4. Update create_stock_transfer() & receive_stock_transfer() for consolidated single-location businesses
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
  _src_wh uuid := _source_warehouse_id;
  _dst_wh uuid := _dest_warehouse_id;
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
  _bal_cost numeric;
  _unit text;
  _avail numeric;
  _has_bal boolean;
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
  IF NOT _cross THEN
    RAISE EXCEPTION 'Select a different destination business to move stock.';
  END IF;

  -- Resolve active primary location automatically when NULL or soft-retired
  IF _src_wh IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.warehouses w
     WHERE w.id = _src_wh
       AND w.business_id = _source_business_id
       AND COALESCE(w.is_active, true) = true
  ) THEN
    SELECT w.id INTO _src_wh
      FROM public.warehouses w
     WHERE w.business_id = _source_business_id
       AND COALESCE(w.is_active, true) = true
     ORDER BY COALESCE(w.is_default, false) DESC, w.created_at ASC
     LIMIT 1;
  END IF;
  IF _src_wh IS NULL THEN
    RAISE EXCEPTION 'source location does not exist for the source business';
  END IF;

  IF _dst_wh IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.warehouses w
     WHERE w.id = _dst_wh
       AND w.business_id = _dest_business_id
       AND COALESCE(w.is_active, true) = true
  ) THEN
    SELECT w.id INTO _dst_wh
      FROM public.warehouses w
     WHERE w.business_id = _dest_business_id
       AND COALESCE(w.is_active, true) = true
     ORDER BY COALESCE(w.is_default, false) DESC, w.created_at ASC
     LIMIT 1;
  END IF;
  IF _dst_wh IS NULL THEN
    RAISE EXCEPTION 'destination location does not exist for the destination business';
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
    _ref, _source_business_id, _src_wh,
    _dest_business_id, _dst_wh, true,
    'pending_receipt', _notes, auth.uid()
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

    SELECT p.unit, COALESCE(NULLIF(p.average_cost, 0), p.cost_price, 0), COALESCE(p.stock, 0)
      INTO _unit, _cost, _avail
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

    SELECT EXISTS (
             SELECT 1
               FROM public.inventory_balances b
              WHERE b.business_id = _source_business_id
                AND b.product_id = _pid
                AND b.variant_id IS NULL
           ),
           COALESCE(SUM(b.quantity), 0),
           MAX(NULLIF(b.average_cost, 0))
      INTO _has_bal, _avail, _bal_cost
      FROM public.inventory_balances b
     WHERE b.business_id = _source_business_id
       AND b.product_id = _pid
       AND b.variant_id IS NULL;

    IF NOT COALESCE(_has_bal, false) THEN
      SELECT COALESCE(p.stock, 0) INTO _avail
        FROM public.products p
       WHERE p.id = _pid;
    ELSE
      _cost := COALESCE(_bal_cost, _cost);
    END IF;

    _avail := COALESCE(_avail, 0);
    IF _avail < _qty THEN
      RAISE EXCEPTION 'Not enough stock available: % available, % requested', _avail, _qty;
    END IF;

    INSERT INTO public.stock_transfer_items (
      transfer_id, product_id, dest_product_id, quantity, unit, unit_cost,
      batch_id, received_quantity, entered_quantity, entered_unit
    )
    VALUES (
      _tid, _pid, NULLIF(_item->>'dest_product_id', '')::uuid,
      _qty, _unit, COALESCE(_cost, 0), _batch_id,
      NULL, _entered_qty, _entered_unit
    );

    _total := _total + (_qty * COALESCE(_cost, 0));

    INSERT INTO public.inventory_movements (
      business_id, product_id, warehouse_id, to_warehouse_id, type,
      quantity, base_quantity, unit, entered_quantity, entered_unit,
      unit_cost, total_cost, reference, reference_type, reference_id,
      notes, created_by, batch_id
    )
    VALUES (
      _source_business_id, _pid, _src_wh, NULL, 'transfer_out',
      _qty, _qty, _unit, _entered_qty, _entered_unit,
      COALESCE(_cost, 0), _qty * COALESCE(_cost, 0), _ref, 'stock_transfer', _tid,
      _notes, auth.uid(), _batch_id
    );
  END LOOP;

  UPDATE public.stock_transfers SET total_value = _total WHERE id = _tid;
  PERFORM public.log_audit_event(
    _source_business_id, 'transfer_created', 'inventory', _tid::text, NULL,
    jsonb_build_object(
      'reference', _ref,
      'cross_business', true,
      'dest_business_id', _dest_business_id,
      'total_value', _total
    )
  );

  SELECT string_agg(p.name || ' x ' || (i.quantity::text), ', ')
    INTO _lines
    FROM public.stock_transfer_items i
    JOIN public.products p ON p.id = i.product_id
   WHERE i.transfer_id = _tid;

  INSERT INTO public.notifications (business_id, type, title, message, link, is_read)
  SELECT _dest_business_id,
    'transfer',
    'Incoming stock transfer ' || _ref,
    'From ' || COALESCE((SELECT name FROM public.businesses WHERE id = _source_business_id), 'Source business')
      || ' to ' || COALESCE((SELECT name FROM public.businesses WHERE id = _dest_business_id), 'your business')
      || '. ' || COALESCE(_lines, '') || '. Estimated value ' || round(_total, 2) || '.',
    '/transfers?incoming=' || _tid::text,
    false;

  RETURN _tid;
END;
$function$;

CREATE OR REPLACE FUNCTION public.receive_stock_transfer(
  _transfer_id uuid,
  _lines jsonb DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  t public.stock_transfers%ROWTYPE;
  it public.stock_transfer_items%ROWTYPE;
  _line jsonb;
  _recv numeric;
  _dest_pid uuid;
  _dest_wh uuid;
  _src_wh uuid;
  _reason text;
  _short numeric;
  _receipt text;
  _partial boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;

  SELECT * INTO t FROM public.stock_transfers WHERE id = _transfer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'transfer not found'; END IF;
  IF NOT public.can_write_business(t.dest_business_id) THEN
    RAISE EXCEPTION 'not authorized to receive for the destination business';
  END IF;
  IF t.status <> 'pending_receipt' THEN
    RETURN COALESCE(t.receipt_reference, t.status);
  END IF;

  _dest_wh := COALESCE(
    (
      SELECT w.id FROM public.warehouses w
       WHERE w.id = t.dest_warehouse_id
         AND w.business_id = t.dest_business_id
         AND COALESCE(w.is_active, true) = true
       LIMIT 1
    ),
    (
      SELECT w.id FROM public.warehouses w
       WHERE w.business_id = t.dest_business_id
         AND COALESCE(w.is_active, true) = true
       ORDER BY COALESCE(w.is_default, false) DESC, w.created_at ASC
       LIMIT 1
    )
  );
  _src_wh := COALESCE(
    (
      SELECT w.id FROM public.warehouses w
       WHERE w.id = t.source_warehouse_id
         AND w.business_id = t.source_business_id
         AND COALESCE(w.is_active, true) = true
       LIMIT 1
    ),
    (
      SELECT w.id FROM public.warehouses w
       WHERE w.business_id = t.source_business_id
         AND COALESCE(w.is_active, true) = true
       ORDER BY COALESCE(w.is_default, false) DESC, w.created_at ASC
       LIMIT 1
    )
  );

  _receipt := public.next_doc_number(t.dest_business_id, 'TRR');

  FOR it IN SELECT * FROM public.stock_transfer_items WHERE transfer_id = t.id LOOP
    _recv := it.quantity;
    _dest_pid := it.dest_product_id;
    _reason := NULL;

    IF _lines IS NOT NULL THEN
      SELECT l INTO _line FROM jsonb_array_elements(_lines) l WHERE (l->>'item_id')::uuid = it.id;
      IF _line IS NOT NULL THEN
        _recv := COALESCE(NULLIF(_line->>'received_quantity','')::numeric, it.quantity);
        _dest_pid := COALESCE(NULLIF(_line->>'dest_product_id','')::uuid, _dest_pid);
        _reason := NULLIF(_line->>'discrepancy_reason','');
      END IF;
    END IF;

    IF _recv < 0 OR _recv > it.quantity THEN
      RAISE EXCEPTION 'received quantity must be between 0 and %', it.quantity;
    END IF;
    IF _dest_pid IS NULL THEN
      RAISE EXCEPTION 'choose the matching product in your catalog for every line';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.products p
       WHERE p.id = _dest_pid AND p.business_id = t.dest_business_id
    ) THEN
      RAISE EXCEPTION 'destination product does not belong to the receiving business';
    END IF;
    IF _recv < it.quantity THEN _partial := true; END IF;

    UPDATE public.stock_transfer_items
       SET received_quantity = _recv,
           dest_product_id = _dest_pid,
           discrepancy_reason = _reason
     WHERE id = it.id;

    IF _recv > 0 THEN
      INSERT INTO public.inventory_movements (
        business_id, product_id, warehouse_id, type, quantity, base_quantity,
        unit, unit_cost, total_cost, reference, reference_type, reference_id, notes, created_by
      )
      VALUES (
        t.dest_business_id, _dest_pid, _dest_wh, 'transfer_in', _recv, _recv,
        it.unit, it.unit_cost, _recv * it.unit_cost, _receipt, 'stock_transfer', t.id,
        'Received from transfer ' || t.reference, auth.uid()
      );
    END IF;

    _short := it.quantity - _recv;
    IF _short > 0 THEN
      INSERT INTO public.inventory_movements (
        business_id, product_id, warehouse_id, type, quantity, base_quantity,
        unit, unit_cost, total_cost, reference, reference_type, reference_id, reason, notes, created_by
      )
      VALUES (
        t.source_business_id, it.product_id, _src_wh, 'transfer_in', _short, _short,
        it.unit, it.unit_cost, _short * it.unit_cost, t.reference, 'stock_transfer', t.id,
        COALESCE(_reason, 'Transfer discrepancy'),
        'Not received on transfer ' || t.reference, auth.uid()
      );
    END IF;
  END LOOP;

  UPDATE public.stock_transfers
     SET status = CASE WHEN _partial THEN 'partially_received' ELSE 'received' END,
         received_by = auth.uid(),
         received_at = now(),
         receipt_reference = _receipt,
         total_value = COALESCE((
           SELECT sum(COALESCE(i.received_quantity, 0) * i.unit_cost)
             FROM public.stock_transfer_items i
            WHERE i.transfer_id = t.id
         ), 0)
   WHERE id = t.id;

  PERFORM public.log_audit_event(
    t.dest_business_id,
    CASE WHEN _partial THEN 'transfer_received_partial' ELSE 'transfer_received' END,
    'inventory',
    t.id::text,
    NULL,
    jsonb_build_object('reference', t.reference, 'receipt', _receipt)
  );

  INSERT INTO public.notifications (business_id, type, title, message, link, is_read)
  VALUES (
    t.source_business_id,
    'transfer',
    CASE
      WHEN _partial THEN 'Transfer ' || t.reference || ' partially received'
      ELSE 'Transfer ' || t.reference || ' received'
    END,
    (SELECT name FROM public.businesses WHERE id = t.dest_business_id) || ' confirmed receipt ' || _receipt || '.',
    '/transfers?transfer=' || t.id::text,
    false
  );

  RETURN _receipt;
END;
$$;

REVOKE ALL ON FUNCTION public.create_stock_transfer(uuid, uuid, uuid, uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_stock_transfer(uuid, uuid, uuid, uuid, jsonb, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.receive_stock_transfer(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_stock_transfer(uuid, jsonb) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

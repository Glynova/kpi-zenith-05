-- ============================================================================
-- Daraven ERP — Drizzle Core Migrations Bundle (0000–0050)
-- Excludes temporary QA test harness migrations (0028, 0030, 0037).
-- Review or run section-by-section against partially migrated databases.
-- ============================================================================

-- >>> BEGIN drizzle/migrations/0000_stock_transfer_workflow.sql
-- ============ Stock transfer workflow (intra + inter business) ============

CREATE TABLE IF NOT EXISTS public.stock_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL,
  source_business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  source_warehouse_id uuid REFERENCES public.warehouses(id) ON DELETE SET NULL,
  dest_business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  dest_warehouse_id uuid REFERENCES public.warehouses(id) ON DELETE SET NULL,
  is_cross_business boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'pending_receipt',
  notes text,
  total_value numeric NOT NULL DEFAULT 0,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  received_by uuid,
  received_at timestamptz,
  receipt_reference text,
  rejected_by uuid,
  rejected_at timestamptz,
  rejection_reason text
);

CREATE TABLE IF NOT EXISTS public.stock_transfer_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id uuid NOT NULL REFERENCES public.stock_transfers(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  dest_product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  batch_id uuid REFERENCES public.batches(id) ON DELETE SET NULL,
  unit text,
  quantity numeric NOT NULL,
  received_quantity numeric,
  unit_cost numeric NOT NULL DEFAULT 0,
  discrepancy_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS stock_transfers_source_idx ON public.stock_transfers(source_business_id, status);
CREATE INDEX IF NOT EXISTS stock_transfers_dest_idx ON public.stock_transfers(dest_business_id, status);
CREATE INDEX IF NOT EXISTS stock_transfer_items_transfer_idx ON public.stock_transfer_items(transfer_id);

GRANT SELECT ON public.stock_transfers TO authenticated;
GRANT SELECT ON public.stock_transfer_items TO authenticated;
GRANT ALL ON public.stock_transfers TO service_role;
GRANT ALL ON public.stock_transfer_items TO service_role;

ALTER TABLE public.stock_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transfer_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members read transfers on either side"
ON public.stock_transfers FOR SELECT TO authenticated
USING (public.is_business_member(source_business_id) OR public.is_business_member(dest_business_id));

CREATE POLICY "Members read transfer items on either side"
ON public.stock_transfer_items FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.stock_transfers t
  WHERE t.id = stock_transfer_items.transfer_id
    AND (public.is_business_member(t.source_business_id) OR public.is_business_member(t.dest_business_id))
));

CREATE TRIGGER stock_transfers_updated_at BEFORE UPDATE ON public.stock_transfers
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------- create ----------------
CREATE OR REPLACE FUNCTION public.create_stock_transfer(
  _source_business_id uuid,
  _source_warehouse_id uuid,
  _dest_business_id uuid,
  _dest_warehouse_id uuid,
  _items jsonb,
  _notes text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  _cross boolean := _source_business_id IS DISTINCT FROM _dest_business_id;
  _ref text;
  _tid uuid;
  _item jsonb;
  _pid uuid;
  _qty numeric;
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
  IF NOT EXISTS (SELECT 1 FROM public.warehouses w WHERE w.id = _source_warehouse_id AND w.business_id = _source_business_id) THEN
    RAISE EXCEPTION 'source location does not belong to the source business';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.warehouses w WHERE w.id = _dest_warehouse_id AND w.business_id = _dest_business_id) THEN
    RAISE EXCEPTION 'destination location does not belong to the destination business';
  END IF;
  IF _items IS NULL OR jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) = 0 THEN
    RAISE EXCEPTION 'add at least one product';
  END IF;

  _ref := public.next_doc_number(_source_business_id, 'TRF');

  INSERT INTO public.stock_transfers (reference, source_business_id, source_warehouse_id,
    dest_business_id, dest_warehouse_id, is_cross_business, status, notes, created_by)
  VALUES (_ref, _source_business_id, _source_warehouse_id, _dest_business_id, _dest_warehouse_id,
    _cross, CASE WHEN _cross THEN 'pending_receipt' ELSE 'received' END, _notes, auth.uid())
  RETURNING id INTO _tid;

  FOR _item IN SELECT * FROM jsonb_array_elements(_items) LOOP
    _pid := (_item->>'product_id')::uuid;
    _qty := (_item->>'quantity')::numeric;
    IF _pid IS NULL OR _qty IS NULL OR _qty <= 0 THEN
      RAISE EXCEPTION 'each line needs a product and a quantity greater than zero';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id = _pid AND p.business_id = _source_business_id) THEN
      RAISE EXCEPTION 'product does not belong to the source business';
    END IF;

    SELECT p.unit, COALESCE(NULLIF(p.average_cost,0), p.cost_price, 0) INTO _unit, _cost
      FROM public.products p WHERE p.id = _pid;
    SELECT COALESCE(b.quantity,0), COALESCE(NULLIF(b.average_cost,0), _cost)
      INTO _avail, _cost
      FROM public.inventory_balances b
      WHERE b.business_id = _source_business_id AND b.product_id = _pid
        AND b.warehouse_id IS NOT DISTINCT FROM _source_warehouse_id
        AND b.variant_id IS NULL;
    _avail := COALESCE(_avail, 0);
    IF _avail < _qty THEN
      RAISE EXCEPTION 'Not enough stock at the source location: % available, % requested', _avail, _qty;
    END IF;

    INSERT INTO public.stock_transfer_items (transfer_id, product_id, dest_product_id, quantity, unit, unit_cost,
      batch_id, received_quantity)
    VALUES (_tid, _pid, CASE WHEN _cross THEN NULLIF(_item->>'dest_product_id','')::uuid ELSE _pid END,
      _qty, _unit, COALESCE(_cost,0), NULLIF(_item->>'batch_id','')::uuid,
      CASE WHEN _cross THEN NULL ELSE _qty END);

    _total := _total + (_qty * COALESCE(_cost,0));

    -- source movement: deduct now so the same units cannot be transferred twice
    INSERT INTO public.inventory_movements (business_id, product_id, warehouse_id, to_warehouse_id, type,
      quantity, base_quantity, unit, unit_cost, total_cost, reference, reference_type, reference_id, notes, created_by, batch_id)
    VALUES (_source_business_id, _pid, _source_warehouse_id,
      CASE WHEN _cross THEN NULL ELSE _dest_warehouse_id END, 'transfer_out',
      _qty, _qty, _unit, COALESCE(_cost,0), _qty * COALESCE(_cost,0), _ref, 'stock_transfer', _tid, _notes, auth.uid(),
      NULLIF(_item->>'batch_id','')::uuid);
  END LOOP;

  UPDATE public.stock_transfers SET total_value = _total WHERE id = _tid;

  PERFORM public.log_audit_event(_source_business_id, 'transfer_created', 'inventory', _tid::text, NULL,
    jsonb_build_object('reference', _ref, 'cross_business', _cross, 'dest_business_id', _dest_business_id, 'total_value', _total));

  IF _cross THEN
    SELECT string_agg(p.name || ' x ' || (i.quantity::text), ', ')
      INTO _lines
      FROM public.stock_transfer_items i JOIN public.products p ON p.id = i.product_id
      WHERE i.transfer_id = _tid;

    INSERT INTO public.notifications (business_id, type, title, message, link, is_read)
    SELECT _dest_business_id, 'transfer',
      'Incoming stock transfer ' || _ref,
      'From ' || (SELECT name FROM public.businesses WHERE id = _source_business_id)
        || ' (' || COALESCE((SELECT name FROM public.warehouses WHERE id = _source_warehouse_id), 'source') || ')'
        || ' to ' || COALESCE((SELECT name FROM public.warehouses WHERE id = _dest_warehouse_id), 'your location')
        || '. ' || COALESCE(_lines, '') || '. Estimated value ' || round(_total, 2) || '. Review and confirm receipt.',
      '/transfers?incoming=' || _tid::text, false;
  END IF;

  RETURN _tid;
END; $$;

-- ---------------- receive ----------------
CREATE OR REPLACE FUNCTION public.receive_stock_transfer(
  _transfer_id uuid,
  _lines jsonb DEFAULT NULL
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  t public.stock_transfers%ROWTYPE;
  it public.stock_transfer_items%ROWTYPE;
  _line jsonb;
  _recv numeric;
  _dest_pid uuid;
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
  -- idempotent: a second confirmation returns the existing receipt without moving stock again
  IF t.status <> 'pending_receipt' THEN
    RETURN COALESCE(t.receipt_reference, t.status);
  END IF;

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
    IF NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id = _dest_pid AND p.business_id = t.dest_business_id) THEN
      RAISE EXCEPTION 'destination product does not belong to the receiving business';
    END IF;
    IF _recv < it.quantity THEN _partial := true; END IF;

    UPDATE public.stock_transfer_items
      SET received_quantity = _recv, dest_product_id = _dest_pid, discrepancy_reason = _reason
      WHERE id = it.id;

    IF _recv > 0 THEN
      INSERT INTO public.inventory_movements (business_id, product_id, warehouse_id, type, quantity, base_quantity,
        unit, unit_cost, total_cost, reference, reference_type, reference_id, notes, created_by)
      VALUES (t.dest_business_id, _dest_pid, t.dest_warehouse_id, 'transfer_in', _recv, _recv, it.unit,
        it.unit_cost, _recv * it.unit_cost, _receipt, 'stock_transfer', t.id,
        'Received from transfer ' || t.reference, auth.uid());
    END IF;

    _short := it.quantity - _recv;
    IF _short > 0 THEN
      -- shortfall goes back to the source location so both sides reconcile
      INSERT INTO public.inventory_movements (business_id, product_id, warehouse_id, type, quantity, base_quantity,
        unit, unit_cost, total_cost, reference, reference_type, reference_id, reason, notes, created_by)
      VALUES (t.source_business_id, it.product_id, t.source_warehouse_id, 'transfer_in', _short, _short, it.unit,
        it.unit_cost, _short * it.unit_cost, t.reference, 'stock_transfer', t.id,
        COALESCE(_reason, 'Transfer discrepancy'),
        'Not received on transfer ' || t.reference, auth.uid());
    END IF;
  END LOOP;

  UPDATE public.stock_transfers
    SET status = CASE WHEN _partial THEN 'partially_received' ELSE 'received' END,
        received_by = auth.uid(), received_at = now(), receipt_reference = _receipt,
        total_value = COALESCE((SELECT sum(COALESCE(i.received_quantity,0) * i.unit_cost)
                                FROM public.stock_transfer_items i WHERE i.transfer_id = t.id), 0)
    WHERE id = t.id;

  PERFORM public.log_audit_event(t.dest_business_id, CASE WHEN _partial THEN 'transfer_received_partial' ELSE 'transfer_received' END,
    'inventory', t.id::text, NULL, jsonb_build_object('reference', t.reference, 'receipt', _receipt));

  INSERT INTO public.notifications (business_id, type, title, message, link, is_read)
  VALUES (t.source_business_id, 'transfer',
    CASE WHEN _partial THEN 'Transfer ' || t.reference || ' partially received' ELSE 'Transfer ' || t.reference || ' received' END,
    (SELECT name FROM public.businesses WHERE id = t.dest_business_id) || ' confirmed receipt ' || _receipt || '.',
    '/transfers?transfer=' || t.id::text, false);

  RETURN _receipt;
END; $$;

-- ---------------- reject ----------------
CREATE OR REPLACE FUNCTION public.reject_stock_transfer(
  _transfer_id uuid,
  _reason text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  t public.stock_transfers%ROWTYPE;
  it public.stock_transfer_items%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  IF _reason IS NULL OR length(trim(_reason)) = 0 THEN RAISE EXCEPTION 'a rejection reason is required'; END IF;

  SELECT * INTO t FROM public.stock_transfers WHERE id = _transfer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'transfer not found'; END IF;
  IF NOT public.can_write_business(t.dest_business_id) THEN
    RAISE EXCEPTION 'not authorized to reject for the destination business';
  END IF;
  IF t.status <> 'pending_receipt' THEN RETURN; END IF;

  FOR it IN SELECT * FROM public.stock_transfer_items WHERE transfer_id = t.id LOOP
    INSERT INTO public.inventory_movements (business_id, product_id, warehouse_id, type, quantity, base_quantity,
      unit, unit_cost, total_cost, reference, reference_type, reference_id, reason, notes, created_by)
    VALUES (t.source_business_id, it.product_id, t.source_warehouse_id, 'transfer_in', it.quantity, it.quantity,
      it.unit, it.unit_cost, it.quantity * it.unit_cost, t.reference, 'stock_transfer', t.id,
      'Transfer rejected', trim(_reason), auth.uid());
    UPDATE public.stock_transfer_items SET received_quantity = 0 WHERE id = it.id;
  END LOOP;

  UPDATE public.stock_transfers
    SET status = 'rejected', rejected_by = auth.uid(), rejected_at = now(), rejection_reason = trim(_reason)
    WHERE id = t.id;

  PERFORM public.log_audit_event(t.dest_business_id, 'transfer_rejected', 'inventory', t.id::text, NULL,
    jsonb_build_object('reference', t.reference, 'reason', trim(_reason)));

  INSERT INTO public.notifications (business_id, type, title, message, link, is_read)
  VALUES (t.source_business_id, 'transfer', 'Transfer ' || t.reference || ' rejected',
    (SELECT name FROM public.businesses WHERE id = t.dest_business_id) || ' rejected the transfer: ' || trim(_reason)
      || '. Stock has been returned to the source location.',
    '/transfers?transfer=' || t.id::text, false);
END; $$;

REVOKE ALL ON FUNCTION public.create_stock_transfer(uuid,uuid,uuid,uuid,jsonb,text) FROM public, anon;
REVOKE ALL ON FUNCTION public.receive_stock_transfer(uuid,jsonb) FROM public, anon;
REVOKE ALL ON FUNCTION public.reject_stock_transfer(uuid,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_stock_transfer(uuid,uuid,uuid,uuid,jsonb,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.receive_stock_transfer(uuid,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_stock_transfer(uuid,text) TO authenticated;
-- <<< END drizzle/migrations/0000_stock_transfer_workflow.sql

-- >>> BEGIN drizzle/migrations/0001_stock_transfer_denormalized_labels.sql
ALTER TABLE public.stock_transfers
  ADD COLUMN IF NOT EXISTS source_business_name text,
  ADD COLUMN IF NOT EXISTS dest_business_name text,
  ADD COLUMN IF NOT EXISTS source_warehouse_name text,
  ADD COLUMN IF NOT EXISTS dest_warehouse_name text;

ALTER TABLE public.stock_transfer_items
  ADD COLUMN IF NOT EXISTS product_name text,
  ADD COLUMN IF NOT EXISTS product_sku text,
  ADD COLUMN IF NOT EXISTS product_barcode text;

CREATE OR REPLACE FUNCTION public.stamp_stock_transfer_labels()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  NEW.source_business_name := (SELECT name FROM public.businesses WHERE id = NEW.source_business_id);
  NEW.dest_business_name := (SELECT name FROM public.businesses WHERE id = NEW.dest_business_id);
  NEW.source_warehouse_name := (SELECT name FROM public.warehouses WHERE id = NEW.source_warehouse_id);
  NEW.dest_warehouse_name := (SELECT name FROM public.warehouses WHERE id = NEW.dest_warehouse_id);
  RETURN NEW;
END; $$;

CREATE TRIGGER stock_transfers_stamp_labels BEFORE INSERT ON public.stock_transfers
FOR EACH ROW EXECUTE FUNCTION public.stamp_stock_transfer_labels();

CREATE OR REPLACE FUNCTION public.stamp_stock_transfer_item_labels()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  SELECT p.name, p.sku, p.barcode INTO NEW.product_name, NEW.product_sku, NEW.product_barcode
  FROM public.products p WHERE p.id = NEW.product_id;
  RETURN NEW;
END; $$;

CREATE TRIGGER stock_transfer_items_stamp_labels BEFORE INSERT ON public.stock_transfer_items
FOR EACH ROW EXECUTE FUNCTION public.stamp_stock_transfer_item_labels();
-- <<< END drizzle/migrations/0001_stock_transfer_denormalized_labels.sql

-- >>> BEGIN drizzle/migrations/0002_product_variant_integrity.sql
-- Variant dimension definitions live on the parent product (single catalog).
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS variant_options jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Unique SKU / barcode per business; unique attribute combination per product.
CREATE UNIQUE INDEX IF NOT EXISTS product_variants_business_sku_key
  ON public.product_variants (business_id, lower(sku))
  WHERE sku IS NOT NULL AND btrim(sku) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS product_variants_business_barcode_key
  ON public.product_variants (business_id, lower(barcode))
  WHERE barcode IS NOT NULL AND btrim(barcode) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS product_variants_combination_key
  ON public.product_variants (product_id, attributes)
  WHERE attributes <> '{}'::jsonb;

CREATE INDEX IF NOT EXISTS product_variants_product_idx
  ON public.product_variants (product_id);

-- Never hard-delete a variant that carries stock or transaction history.
CREATE OR REPLACE FUNCTION public.guard_variant_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(OLD.stock, 0) <> 0
     OR EXISTS (SELECT 1 FROM public.sale_items WHERE variant_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.purchase_order_items WHERE variant_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.goods_receipt_items WHERE variant_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.inventory_movements WHERE variant_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.inventory_balances WHERE variant_id = OLD.id AND quantity <> 0)
     OR EXISTS (SELECT 1 FROM public.serial_numbers WHERE variant_id = OLD.id)
     OR EXISTS (SELECT 1 FROM public.batches WHERE variant_id = OLD.id)
  THEN
    RAISE EXCEPTION 'This variant has stock or transaction history. Archive it instead of deleting it.';
  END IF;
  RETURN OLD;
END;
$function$;

DROP TRIGGER IF EXISTS guard_variant_delete ON public.product_variants;
CREATE TRIGGER guard_variant_delete
  BEFORE DELETE ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.guard_variant_delete();
-- <<< END drizzle/migrations/0002_product_variant_integrity.sql

-- >>> BEGIN drizzle/migrations/0003_settings_driven_alerts_and_po_approval.sql
-- Business "today" in the configured timezone: every date-based rule uses this.
CREATE OR REPLACE FUNCTION public.business_today(_business_id uuid)
RETURNS date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT (now() AT TIME ZONE COALESCE(NULLIF(b.timezone, ''), 'UTC'))::date
    FROM public.businesses b WHERE b.id = _business_id;
$function$;

-- Low stock comparison honouring the configured rule.
--   reorder_level : on hand <= reorder level
--   min_stock     : on hand <= minimum stock
--   zero          : never (out of stock only)
CREATE OR REPLACE FUNCTION public.low_stock_threshold(_rule text, _reorder numeric, _min numeric)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT CASE
    WHEN _rule = 'zero' THEN 0
    WHEN _rule = 'min_stock' THEN COALESCE(_min, 0)
    ELSE COALESCE(_reorder, 0)
  END;
$function$;

CREATE OR REPLACE FUNCTION public.alert_low_stock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE p record; on_hand numeric; threshold numeric; rule text; enabled boolean; qty boolean;
BEGIN
  SELECT enable_low_stock_alerts, low_stock_rule, track_quantity
    INTO enabled, rule, qty
    FROM public.business_settings WHERE business_id = NEW.business_id;
  -- Capability gate: quantity tracking is a hard prerequisite for stock alerts.
  IF NOT COALESCE(enabled, true) OR NOT COALESCE(qty, true) THEN RETURN NEW; END IF;

  SELECT id, name, reorder_level, min_stock, status INTO p
    FROM public.products WHERE id = NEW.product_id;
  IF p.id IS NULL OR COALESCE(p.status, 'active') <> 'active' THEN RETURN NEW; END IF;

  SELECT COALESCE(SUM(quantity), 0) INTO on_hand
    FROM public.inventory_balances WHERE product_id = NEW.product_id;

  threshold := public.low_stock_threshold(rule, p.reorder_level, p.min_stock);

  IF on_hand <= 0 THEN
    PERFORM public.notify_business(NEW.business_id, 'out_of_stock',
      p.name || ' is out of stock',
      'Reorder this product to avoid lost sales.', '/products');
  ELSIF threshold > 0 AND on_hand <= threshold THEN
    PERFORM public.notify_business(NEW.business_id, 'low_stock',
      p.name || ' is running low',
      'Stock is ' || on_hand || ', alert level is ' || threshold || '.', '/products');
  END IF;
  RETURN NEW;
END; $function$;

CREATE OR REPLACE FUNCTION public.scan_business_alerts(_business_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  before_count integer;
  r record;
  s record;
  today date;
BEGIN
  IF NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'Not a member of this business';
  END IF;

  SELECT COUNT(*) INTO before_count FROM public.notifications WHERE business_id = _business_id;

  SELECT COALESCE(enable_alerts, true) AS enable_alerts,
         COALESCE(enable_low_stock_alerts, true) AS low_stock,
         COALESCE(track_quantity, true) AS qty,
         COALESCE(track_expiry, false) AS expiry,
         COALESCE(enable_purchasing, true) AS purchasing,
         COALESCE(enable_sales, true) AS sales,
         COALESCE(low_stock_rule, 'reorder_level') AS rule,
         COALESCE(expiry_alert_days, 30) AS expiry_days
    INTO s
    FROM public.business_settings WHERE business_id = _business_id;

  IF s IS NULL THEN
    s := ROW(true, true, true, false, true, true, 'reorder_level', 30);
  END IF;
  IF NOT s.enable_alerts THEN RETURN 0; END IF;

  today := COALESCE(public.business_today(_business_id), CURRENT_DATE);

  -- Stock alerts (needs quantity tracking + the low-stock capability).
  IF s.qty AND s.low_stock THEN
    FOR r IN
      SELECT p.name,
             COALESCE((SELECT SUM(ib.quantity) FROM public.inventory_balances ib WHERE ib.product_id = p.id),
                      COALESCE(p.stock, 0)) AS on_hand,
             public.low_stock_threshold(s.rule, p.reorder_level, p.min_stock) AS threshold
        FROM public.products p
       WHERE p.business_id = _business_id AND COALESCE(p.status, 'active') = 'active'
    LOOP
      IF r.on_hand <= 0 THEN
        PERFORM public.notify_business(_business_id, 'out_of_stock', r.name || ' is out of stock',
          'Reorder this product to avoid lost sales.', '/products');
      ELSIF r.threshold > 0 AND r.on_hand <= r.threshold THEN
        PERFORM public.notify_business(_business_id, 'low_stock', r.name || ' is running low',
          'Stock is ' || r.on_hand || ', alert level is ' || r.threshold || '.', '/products');
      END IF;
    END LOOP;
  END IF;

  -- Expiry alerts (needs the expiry capability; uses the configured window).
  IF s.expiry THEN
    FOR r IN
      SELECT b.batch_number, b.expiry_date, p.name AS product_name,
             (b.expiry_date - today) AS days_left
        FROM public.batches b
        JOIN public.products p ON p.id = b.product_id
       WHERE b.business_id = _business_id
         AND b.expiry_date IS NOT NULL
         AND COALESCE(b.remaining_quantity, b.quantity, 0) > 0
         AND COALESCE(b.status, 'active') <> 'consumed'
         AND b.expiry_date <= today + s.expiry_days
    LOOP
      IF r.days_left < 0 THEN
        PERFORM public.notify_business(_business_id, 'expired',
          r.product_name || ' batch ' || COALESCE(r.batch_number, '—') || ' has expired',
          'Expired on ' || r.expiry_date || '. Remove it from sellable stock.', '/batches');
      ELSE
        PERFORM public.notify_business(_business_id, 'expiring',
          r.product_name || ' batch ' || COALESCE(r.batch_number, '—') || ' expires soon',
          r.days_left || ' day(s) remaining (expires ' || r.expiry_date || ').', '/batches');
      END IF;
    END LOOP;
  END IF;

  -- Receivables / invoices (sales capability).
  IF s.sales THEN
    FOR r IN
      SELECT invoice_number, due_date, (COALESCE(total,0) - COALESCE(paid,0)) AS outstanding
        FROM public.invoices
       WHERE business_id = _business_id AND due_date < today
         AND COALESCE(status,'') NOT IN ('cancelled','paid','draft')
         AND COALESCE(paid,0) + 0.009 < COALESCE(total,0)
    LOOP
      PERFORM public.notify_business(_business_id, 'invoice_due',
        'Invoice ' || r.invoice_number || ' is overdue',
        'Outstanding ' || ROUND(r.outstanding, 2) || ' since ' || r.due_date || '.', '/invoices');
    END LOOP;

    FOR r IN
      SELECT COALESCE(c.name, 'A customer') AS who, ar.due_date,
             (COALESCE(ar.amount,0) - COALESCE(ar.paid,0)) AS outstanding
        FROM public.accounts_receivable ar
        LEFT JOIN public.customers c ON c.id = ar.customer_id
       WHERE ar.business_id = _business_id AND ar.due_date < today
         AND COALESCE(ar.paid,0) + 0.009 < COALESCE(ar.amount,0)
    LOOP
      PERFORM public.notify_business(_business_id, 'debt_due',
        r.who || ' has an overdue balance',
        'Outstanding ' || ROUND(r.outstanding, 2) || ' since ' || r.due_date || '.', '/receivables');
    END LOOP;
  END IF;

  -- Payables and approvals (purchasing capability).
  IF s.purchasing THEN
    FOR r IN
      SELECT COALESCE(sp.name, 'A supplier') AS who, ap.due_date,
             (COALESCE(ap.amount,0) - COALESCE(ap.paid,0)) AS outstanding
        FROM public.accounts_payable ap
        LEFT JOIN public.suppliers sp ON sp.id = ap.supplier_id
       WHERE ap.business_id = _business_id AND ap.due_date < today
         AND COALESCE(ap.paid,0) + 0.009 < COALESCE(ap.amount,0)
    LOOP
      PERFORM public.notify_business(_business_id, 'payable_due',
        'Supplier bill to ' || r.who || ' is overdue',
        'Outstanding ' || ROUND(r.outstanding, 2) || ' since ' || r.due_date || '.', '/payables');
    END LOOP;

    FOR r IN
      SELECT po_number, total FROM public.purchase_orders
       WHERE business_id = _business_id AND status = 'pending_approval'
    LOOP
      PERFORM public.notify_business(_business_id, 'approval_pending',
        'Purchase order ' || r.po_number || ' needs approval',
        'Total ' || COALESCE(r.total, 0) || '. Review and approve to send it to the supplier.',
        '/purchase-orders');
    END LOOP;
  END IF;

  RETURN (SELECT COUNT(*) FROM public.notifications WHERE business_id = _business_id) - before_count;
END; $function$;

-- Purchase order approval threshold, with documented behaviour:
--   threshold = 0  -> approval step disabled; an owner may approve/order directly.
--   threshold > 0  -> orders whose total reaches the threshold MUST pass through
--                     'pending_approval' before they can be approved or received.
CREATE OR REPLACE FUNCTION public.enforce_po_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  approval_statuses text[] := ARRAY['approved','ordered','partially_received','received','completed'];
  threshold numeric;
BEGIN
  SELECT COALESCE(po_approval_threshold, 0) INTO threshold
    FROM public.business_settings WHERE business_id = NEW.business_id;

  IF NEW.status = ANY(approval_statuses)
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    IF public.business_role(NEW.business_id) <> 'owner' THEN
      RAISE EXCEPTION 'Only the business owner can approve purchase orders';
    END IF;

    IF COALESCE(threshold, 0) > 0
       AND COALESCE(NEW.total, 0) >= threshold
       AND (TG_OP = 'INSERT' OR COALESCE(OLD.status, '') NOT IN ('pending_approval','approved','ordered','partially_received','received','completed'))
    THEN
      RAISE EXCEPTION 'Orders of % or more must be submitted for approval first', threshold;
    END IF;

    IF NEW.status = 'approved' THEN
      NEW.approved_by := auth.uid();
      NEW.approved_at := now();
    END IF;
  END IF;
  RETURN NEW;
END; $function$;

REVOKE ALL ON FUNCTION public.business_today(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.low_stock_threshold(text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.business_today(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.low_stock_threshold(text, numeric, numeric) TO authenticated;
-- <<< END drizzle/migrations/0003_settings_driven_alerts_and_po_approval.sql

-- >>> BEGIN drizzle/migrations/0004_capability_enforcement_and_totals_integrity.sql
-- =====================================================================
-- Central capability engine in the database.
-- Mirrors src/lib/capabilities.ts: a capability is usable only when its
-- own switch AND every hard prerequisite are on. Route guards in React are
-- convenience; these checks are the real boundary.
-- =====================================================================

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
  SELECT * INTO bs FROM public.business_settings WHERE business_id = _business_id;
  IF bs.business_id IS NULL THEN
    -- No saved configuration yet: fall back to the permissive defaults so
    -- existing businesses never lose access mid-setup.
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
END; $$;

REVOKE ALL ON FUNCTION public.capability_enabled(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.capability_enabled(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.require_capability(_business_id uuid, _key text, _label text)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NOT public.capability_enabled(_business_id, _key) THEN
    RAISE EXCEPTION '% is switched off for this business. Enable it in Settings first.', _label
      USING ERRCODE = 'check_violation';
  END IF;
END; $$;

REVOKE ALL ON FUNCTION public.require_capability(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.require_capability(uuid, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- Sales: capability gate + tax-exactly-once integrity
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_sale_capability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  bs public.business_settings%ROWTYPE;
  order_discount numeric;
  taxable numeric;
  max_tax numeric;
  expected_total numeric;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.require_capability(NEW.business_id, 'enable_sales', 'Sales');
    IF NEW.document_type = 'pos_sale' OR NEW.channel = 'pos' THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_pos', 'Point of sale');
    END IF;
    IF NEW.document_type = 'quote' THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_quotes', 'Quotations');
    END IF;
    IF NEW.document_type = 'sales_order' THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_sales_orders', 'Sales orders');
    END IF;
    IF NEW.document_type IN ('return','sales_return','credit_note') THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_returns', 'Returns');
    END IF;
    IF COALESCE(NEW.shipping, 0) <> 0 OR NEW.shipping_method IS NOT NULL OR NEW.tracking_number IS NOT NULL THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_shipping', 'Shipping and delivery');
    END IF;
    IF NEW.register_id IS NOT NULL THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_cash_register', 'Cash registers');
    END IF;
  END IF;

  SELECT * INTO bs FROM public.business_settings WHERE business_id = NEW.business_id;

  -- Tax is applied exactly once, to the discounted amount.
  -- subtotal is stored net of line discounts; discount_value/discount_type
  -- carry the order-level discount on top of it.
  order_discount := CASE
    WHEN COALESCE(NEW.discount_type, 'amount') = 'percent'
      THEN ROUND(COALESCE(NEW.subtotal, 0) * LEAST(GREATEST(COALESCE(NEW.discount_value, 0), 0), 100) / 100, 2)
    ELSE LEAST(GREATEST(COALESCE(NEW.discount_value, 0), 0), COALESCE(NEW.subtotal, 0))
  END;
  taxable := GREATEST(COALESCE(NEW.subtotal, 0) - order_discount, 0);

  IF NOT COALESCE(NEW.tax_inclusive, false) THEN
    max_tax := ROUND(taxable * GREATEST(COALESCE(bs.tax_rate, 0), 0) / 100, 2);
    -- Per-line rates may be lower than the business default, never higher:
    -- a larger figure means tax was applied twice or to a pre-discount base.
    IF COALESCE(NEW.tax, 0) > max_tax + 0.05 THEN
      RAISE EXCEPTION 'Tax % exceeds % on a taxable amount of % (tax is charged once, after discount)',
        ROUND(COALESCE(NEW.tax,0),2), max_tax, taxable USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  expected_total := ROUND(taxable + COALESCE(NEW.tax, 0) + COALESCE(NEW.shipping, 0) + COALESCE(NEW.other_charges, 0), 2);
  IF ABS(COALESCE(NEW.total, 0) - expected_total) > 0.05 THEN
    RAISE EXCEPTION 'Sale total % does not match % (taxable % + tax % + shipping % + charges %)',
      ROUND(COALESCE(NEW.total,0),2), expected_total, taxable,
      ROUND(COALESCE(NEW.tax,0),2), COALESCE(NEW.shipping,0), COALESCE(NEW.other_charges,0)
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS guard_sale_capability_trg ON public.sales;
CREATE TRIGGER guard_sale_capability_trg
  BEFORE INSERT OR UPDATE ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.guard_sale_capability();

-- ---------------------------------------------------------------------
-- Purchasing, transfers, production, counts, batches, serials
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_purchasing_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.require_capability(NEW.business_id, 'enable_purchasing', 'Purchasing');
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS guard_purchasing_capability_trg ON public.purchase_orders;
CREATE TRIGGER guard_purchasing_capability_trg
  BEFORE INSERT ON public.purchase_orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_purchasing_capability();

CREATE OR REPLACE FUNCTION public.guard_returns_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.require_capability(NEW.business_id, 'enable_returns', 'Returns');
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS guard_returns_capability_trg ON public.purchase_returns;
CREATE TRIGGER guard_returns_capability_trg
  BEFORE INSERT ON public.purchase_returns
  FOR EACH ROW EXECUTE FUNCTION public.guard_returns_capability();

CREATE OR REPLACE FUNCTION public.guard_transfer_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.require_capability(NEW.source_business_id, 'enable_stock_transfers', 'Stock transfers');
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS guard_transfer_capability_trg ON public.stock_transfers;
CREATE TRIGGER guard_transfer_capability_trg
  BEFORE INSERT ON public.stock_transfers
  FOR EACH ROW EXECUTE FUNCTION public.guard_transfer_capability();

CREATE OR REPLACE FUNCTION public.guard_production_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.require_capability(NEW.business_id, 'enable_production', 'Production');
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS guard_production_capability_trg ON public.production_orders;
CREATE TRIGGER guard_production_capability_trg
  BEFORE INSERT ON public.production_orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_production_capability();

CREATE OR REPLACE FUNCTION public.guard_stock_count_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.require_capability(NEW.business_id, 'enable_stock_counts', 'Stock counts');
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS guard_stock_count_capability_trg ON public.stock_counts;
CREATE TRIGGER guard_stock_count_capability_trg
  BEFORE INSERT ON public.stock_counts
  FOR EACH ROW EXECUTE FUNCTION public.guard_stock_count_capability();

CREATE OR REPLACE FUNCTION public.guard_batch_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.require_capability(NEW.business_id, 'track_batch', 'Batch tracking');
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS guard_batch_capability_trg ON public.batches;
CREATE TRIGGER guard_batch_capability_trg
  BEFORE INSERT ON public.batches
  FOR EACH ROW EXECUTE FUNCTION public.guard_batch_capability();

CREATE OR REPLACE FUNCTION public.guard_serial_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.require_capability(NEW.business_id, 'track_serial', 'Serial number tracking');
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS guard_serial_capability_trg ON public.serial_numbers;
CREATE TRIGGER guard_serial_capability_trg
  BEFORE INSERT ON public.serial_numbers
  FOR EACH ROW EXECUTE FUNCTION public.guard_serial_capability();

CREATE OR REPLACE FUNCTION public.guard_unit_conversion_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.require_capability(NEW.business_id, 'enable_unit_conversion', 'Unit conversion');
  IF COALESCE(NEW.factor, 0) <= 0 THEN
    RAISE EXCEPTION 'Conversion factor must be greater than zero' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS guard_unit_conversion_capability_trg ON public.unit_conversions;
CREATE TRIGGER guard_unit_conversion_capability_trg
  BEFORE INSERT OR UPDATE ON public.unit_conversions
  FOR EACH ROW EXECUTE FUNCTION public.guard_unit_conversion_capability();

-- Waste / spoilage movements only exist when waste tracking is on.
CREATE OR REPLACE FUNCTION public.guard_movement_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.type IN ('waste','damage','spoilage','expired') THEN
    PERFORM public.require_capability(NEW.business_id, 'enable_waste', 'Waste tracking');
  END IF;
  IF NEW.type IN ('transfer_in','transfer_out') THEN
    PERFORM public.require_capability(NEW.business_id, 'enable_stock_transfers', 'Stock transfers');
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS guard_movement_capability_trg ON public.inventory_movements;
CREATE TRIGGER guard_movement_capability_trg
  BEFORE INSERT ON public.inventory_movements
  FOR EACH ROW EXECUTE FUNCTION public.guard_movement_capability();
-- <<< END drizzle/migrations/0004_capability_enforcement_and_totals_integrity.sql

-- >>> BEGIN drizzle/migrations/0005_relax_capability_guards_for_receipts_and_updates.sql
-- Receiving a cross-business transfer must never fail because the *receiving*
-- business has transfers switched off — the source already gave up the stock.
-- Only outbound movements are gated.
CREATE OR REPLACE FUNCTION public.guard_movement_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.type IN ('waste','damage','spoilage','expired') THEN
    PERFORM public.require_capability(NEW.business_id, 'enable_waste', 'Waste tracking');
  END IF;
  IF NEW.type = 'transfer_out' THEN
    PERFORM public.require_capability(NEW.business_id, 'enable_stock_transfers', 'Stock transfers');
  END IF;
  RETURN NEW;
END; $$;

-- Totals integrity is validated when a document is created or when its money
-- columns change; posting/status updates on historical documents (which were
-- priced under an older tax rate) stay untouched.
CREATE OR REPLACE FUNCTION public.guard_sale_capability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  bs public.business_settings%ROWTYPE;
  order_discount numeric;
  taxable numeric;
  max_tax numeric;
  expected_total numeric;
  check_money boolean := (TG_OP = 'INSERT');
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.require_capability(NEW.business_id, 'enable_sales', 'Sales');
    IF NEW.document_type = 'pos_sale' OR NEW.channel = 'pos' THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_pos', 'Point of sale');
    END IF;
    IF NEW.document_type = 'quote' THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_quotes', 'Quotations');
    END IF;
    IF NEW.document_type = 'sales_order' THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_sales_orders', 'Sales orders');
    END IF;
    IF NEW.document_type IN ('return','sales_return','credit_note') THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_returns', 'Returns');
    END IF;
    IF COALESCE(NEW.shipping, 0) <> 0 OR NEW.shipping_method IS NOT NULL OR NEW.tracking_number IS NOT NULL THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_shipping', 'Shipping and delivery');
    END IF;
    IF NEW.register_id IS NOT NULL THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_cash_register', 'Cash registers');
    END IF;
  ELSE
    check_money := (
      COALESCE(NEW.subtotal,0) IS DISTINCT FROM COALESCE(OLD.subtotal,0)
      OR COALESCE(NEW.discount,0) IS DISTINCT FROM COALESCE(OLD.discount,0)
      OR COALESCE(NEW.discount_value,0) IS DISTINCT FROM COALESCE(OLD.discount_value,0)
      OR COALESCE(NEW.tax,0) IS DISTINCT FROM COALESCE(OLD.tax,0)
      OR COALESCE(NEW.total,0) IS DISTINCT FROM COALESCE(OLD.total,0)
      OR COALESCE(NEW.shipping,0) IS DISTINCT FROM COALESCE(OLD.shipping,0)
      OR COALESCE(NEW.other_charges,0) IS DISTINCT FROM COALESCE(OLD.other_charges,0)
    );
  END IF;

  IF NOT check_money THEN RETURN NEW; END IF;

  SELECT * INTO bs FROM public.business_settings WHERE business_id = NEW.business_id;

  order_discount := CASE
    WHEN COALESCE(NEW.discount_type, 'amount') = 'percent'
      THEN ROUND(COALESCE(NEW.subtotal, 0) * LEAST(GREATEST(COALESCE(NEW.discount_value, 0), 0), 100) / 100, 2)
    ELSE LEAST(GREATEST(COALESCE(NEW.discount_value, 0), 0), COALESCE(NEW.subtotal, 0))
  END;
  taxable := GREATEST(COALESCE(NEW.subtotal, 0) - order_discount, 0);

  IF NOT COALESCE(NEW.tax_inclusive, false) THEN
    max_tax := ROUND(taxable * GREATEST(COALESCE(bs.tax_rate, 0), 0) / 100, 2);
    IF COALESCE(NEW.tax, 0) > max_tax + 0.05 THEN
      RAISE EXCEPTION 'Tax % exceeds % on a taxable amount of % (tax is charged once, after discount)',
        ROUND(COALESCE(NEW.tax,0),2), max_tax, taxable USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  expected_total := ROUND(taxable + COALESCE(NEW.tax, 0) + COALESCE(NEW.shipping, 0) + COALESCE(NEW.other_charges, 0), 2);
  IF ABS(COALESCE(NEW.total, 0) - expected_total) > 0.05 THEN
    RAISE EXCEPTION 'Sale total % does not match % (taxable % + tax % + shipping % + charges %)',
      ROUND(COALESCE(NEW.total,0),2), expected_total, taxable,
      ROUND(COALESCE(NEW.tax,0),2), COALESCE(NEW.shipping,0), COALESCE(NEW.other_charges,0)
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END; $$;
-- <<< END drizzle/migrations/0005_relax_capability_guards_for_receipts_and_updates.sql

-- >>> BEGIN drizzle/migrations/0006_settings_enforcement_completion.sql
-- Settings enforcement completion: every remaining Business Settings toggle
-- gets a server-side consequence through the single capability engine.
-- All guards are INSERT/UPDATE-time only; historical rows are untouched.

CREATE OR REPLACE FUNCTION public.guard_batch_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.require_capability(NEW.business_id, 'track_batch', 'Batch tracking');
  IF NULLIF(BTRIM(COALESCE(NEW.lot_number, '')), '') IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.lot_number IS DISTINCT FROM OLD.lot_number) THEN
    PERFORM public.require_capability(NEW.business_id, 'track_lot', 'Lot tracking');
  END IF;
  IF NEW.expiry_date IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.expiry_date IS DISTINCT FROM OLD.expiry_date) THEN
    PERFORM public.require_capability(NEW.business_id, 'track_expiry', 'Expiry tracking');
  END IF;
  RETURN NEW;
END; $function$;

DROP TRIGGER IF EXISTS guard_batch_capability_trg ON public.batches;
CREATE TRIGGER guard_batch_capability_trg BEFORE INSERT OR UPDATE ON public.batches
  FOR EACH ROW EXECUTE FUNCTION public.guard_batch_capability();

CREATE OR REPLACE FUNCTION public.guard_variant_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.require_capability(NEW.business_id, 'track_variants', 'Product variants');
  RETURN NEW;
END; $function$;

DROP TRIGGER IF EXISTS guard_variant_capability_trg ON public.product_variants;
CREATE TRIGGER guard_variant_capability_trg BEFORE INSERT ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.guard_variant_capability();

CREATE OR REPLACE FUNCTION public.guard_product_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(NEW.product_type, 'goods') = 'service'
     AND (TG_OP = 'INSERT' OR COALESCE(OLD.product_type, 'goods') <> 'service') THEN
    PERFORM public.require_capability(NEW.business_id, 'enable_services', 'Services');
  END IF;
  IF COALESCE(NEW.has_bom, false)
     AND (TG_OP = 'INSERT' OR NOT COALESCE(OLD.has_bom, false)) THEN
    PERFORM public.require_capability(NEW.business_id, 'enable_bom', 'Recipes / BOM');
  END IF;
  IF COALESCE(NEW.has_variants, false)
     AND (TG_OP = 'INSERT' OR NOT COALESCE(OLD.has_variants, false)) THEN
    PERFORM public.require_capability(NEW.business_id, 'track_variants', 'Product variants');
  END IF;
  RETURN NEW;
END; $function$;

DROP TRIGGER IF EXISTS guard_product_capability_trg ON public.products;
CREATE TRIGGER guard_product_capability_trg BEFORE INSERT OR UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.guard_product_capability();

CREATE OR REPLACE FUNCTION public.guard_bom_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.require_capability(NEW.business_id, 'enable_bom', 'Recipes / BOM');
  RETURN NEW;
END; $function$;

DROP TRIGGER IF EXISTS guard_bom_capability_trg ON public.bill_of_materials;
CREATE TRIGGER guard_bom_capability_trg BEFORE INSERT ON public.bill_of_materials
  FOR EACH ROW EXECUTE FUNCTION public.guard_bom_capability();

CREATE OR REPLACE FUNCTION public.guard_location_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE existing integer;
BEGIN
  IF COALESCE(NEW.is_default, false) THEN RETURN NEW; END IF;
  SELECT count(*) INTO existing FROM public.warehouses WHERE business_id = NEW.business_id;
  IF existing = 0 THEN RETURN NEW; END IF;
  PERFORM public.require_capability(NEW.business_id, 'track_locations', 'Multiple locations');
  RETURN NEW;
END; $function$;

DROP TRIGGER IF EXISTS guard_location_capability_trg ON public.warehouses;
CREATE TRIGGER guard_location_capability_trg BEFORE INSERT ON public.warehouses
  FOR EACH ROW EXECUTE FUNCTION public.guard_location_capability();

CREATE OR REPLACE FUNCTION public.guard_register_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.require_capability(NEW.business_id, 'enable_cash_register', 'Cash registers');
  RETURN NEW;
END; $function$;

DROP TRIGGER IF EXISTS guard_register_capability_trg ON public.cash_registers;
CREATE TRIGGER guard_register_capability_trg BEFORE INSERT ON public.cash_registers
  FOR EACH ROW EXECUTE FUNCTION public.guard_register_capability();

CREATE OR REPLACE FUNCTION public.guard_customer_credit_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(NEW.credit_limit, 0) > 0
     AND (TG_OP = 'INSERT' OR COALESCE(OLD.credit_limit, 0) IS DISTINCT FROM COALESCE(NEW.credit_limit, 0)) THEN
    PERFORM public.require_capability(NEW.business_id, 'enable_customer_credit', 'Customer credit');
  END IF;
  RETURN NEW;
END; $function$;

DROP TRIGGER IF EXISTS guard_customer_credit_capability_trg ON public.customers;
CREATE TRIGGER guard_customer_credit_capability_trg BEFORE INSERT OR UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.guard_customer_credit_capability();

CREATE OR REPLACE FUNCTION public.guard_payment_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE allowed jsonb;
BEGIN
  IF NEW.method = 'credit' THEN
    PERFORM public.require_capability(NEW.business_id, 'enable_customer_credit', 'Customer credit');
  END IF;
  IF NEW.register_id IS NOT NULL THEN
    PERFORM public.require_capability(NEW.business_id, 'enable_cash_register', 'Cash registers');
  END IF;
  SELECT payment_methods INTO allowed FROM public.business_settings WHERE business_id = NEW.business_id;
  IF allowed IS NOT NULL AND jsonb_typeof(allowed) = 'array' AND jsonb_array_length(allowed) > 0
     AND NOT (allowed ? NEW.method) THEN
    RAISE EXCEPTION 'Payment method "%" is not enabled for this business', NEW.method
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END; $function$;

DROP TRIGGER IF EXISTS guard_payment_capability_trg ON public.sale_payments;
CREATE TRIGGER guard_payment_capability_trg BEFORE INSERT ON public.sale_payments
  FOR EACH ROW EXECUTE FUNCTION public.guard_payment_capability();

CREATE OR REPLACE FUNCTION public.guard_receipt_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public.require_capability(NEW.business_id, 'enable_purchasing', 'Purchasing');
  RETURN NEW;
END; $function$;

DROP TRIGGER IF EXISTS guard_receipt_capability_trg ON public.goods_receipts;
CREATE TRIGGER guard_receipt_capability_trg BEFORE INSERT ON public.goods_receipts
  FOR EACH ROW EXECUTE FUNCTION public.guard_receipt_capability();

REVOKE ALL ON FUNCTION public.guard_variant_capability() FROM anon;
REVOKE ALL ON FUNCTION public.guard_product_capability() FROM anon;
REVOKE ALL ON FUNCTION public.guard_bom_capability() FROM anon;
REVOKE ALL ON FUNCTION public.guard_location_capability() FROM anon;
REVOKE ALL ON FUNCTION public.guard_register_capability() FROM anon;
REVOKE ALL ON FUNCTION public.guard_customer_credit_capability() FROM anon;
REVOKE ALL ON FUNCTION public.guard_payment_capability() FROM anon;
REVOKE ALL ON FUNCTION public.guard_receipt_capability() FROM anon;
-- <<< END drizzle/migrations/0006_settings_enforcement_completion.sql

-- >>> BEGIN drizzle/migrations/0007_purchase_return_capability_and_grant.sql
CREATE OR REPLACE FUNCTION public.post_purchase_return(_return_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE pr public.purchase_returns%ROWTYPE; it record; amount numeric := 0;
BEGIN
  SELECT * INTO pr FROM public.purchase_returns WHERE id = _return_id FOR UPDATE;
  IF pr.id IS NULL THEN RAISE EXCEPTION 'Return not found'; END IF;
  IF NOT public.can_write_business(pr.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF pr.status <> 'draft' THEN RAISE EXCEPTION 'This return was already posted'; END IF;

  PERFORM public.require_capability(pr.business_id, 'enable_returns', 'Supplier returns');
  PERFORM public.require_capability(pr.business_id, 'enable_purchasing', 'Purchasing');

  FOR it IN SELECT * FROM public.purchase_return_items WHERE return_id = _return_id LOOP
    IF it.quantity > 0 THEN
      INSERT INTO public.inventory_movements
        (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity,
         unit_cost, total_cost, reference, reference_type, reference_id, movement_date, reason, created_by)
      VALUES (pr.business_id, it.product_id, it.variant_id, pr.warehouse_id, 'return_out',
        it.quantity, it.quantity, it.unit_cost, it.quantity * it.unit_cost,
        pr.return_number, 'purchase_return', pr.id, pr.return_date, pr.reason, pr.created_by);
      amount := amount + (it.quantity * it.unit_cost);
    END IF;
  END LOOP;

  UPDATE public.purchase_returns SET status = 'posted', total = amount WHERE id = _return_id;

  IF amount > 0 THEN
    INSERT INTO public.supplier_credits (business_id, supplier_id, purchase_return_id, amount, status, notes)
    VALUES (pr.business_id, pr.supplier_id, pr.id, amount, 'open', 'Credit from return ' || pr.return_number);
  END IF;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (pr.business_id, auth.uid(), 'purchase_return', 'purchasing', pr.return_number,
          jsonb_build_object('amount', amount));
END; $function$;

REVOKE ALL ON FUNCTION public.post_purchase_return(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_purchase_return(uuid) TO authenticated, service_role;
-- <<< END drizzle/migrations/0007_purchase_return_capability_and_grant.sql

-- >>> BEGIN drizzle/migrations/0008_returns_batch_serial_identity.sql
-- Exact batch / serial identity on returns.
alter table public.sale_items add column if not exists batch_id uuid references public.batches(id);
alter table public.sale_items add column if not exists serial_ids uuid[];
alter table public.purchase_return_items add column if not exists batch_id uuid references public.batches(id);
alter table public.purchase_return_items add column if not exists serial_ids uuid[];

create index if not exists sale_items_batch_idx on public.sale_items(batch_id);
create index if not exists purchase_return_items_batch_idx on public.purchase_return_items(batch_id);

-- Goods receipt now records real batch balances so batch identity is usable.
create or replace function public.confirm_goods_receipt(_receipt_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
DECLARE
  gr public.goods_receipts%ROWTYPE;
  po public.purchase_orders%ROWTYPE;
  it record;
  bid uuid;
  batch uuid;
  terms text;
  due date;
  payable numeric := 0;
  remaining numeric;
  s text;
BEGIN
  SELECT * INTO gr FROM public.goods_receipts WHERE id = _receipt_id;
  IF gr.id IS NULL THEN RAISE EXCEPTION 'Goods receipt not found'; END IF;
  IF NOT public.can_write_business(gr.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF gr.status <> 'draft' THEN RAISE EXCEPTION 'Only draft receipts can be confirmed'; END IF;
  bid := gr.business_id;

  FOR it IN SELECT * FROM public.goods_receipt_items WHERE receipt_id = _receipt_id LOOP
    IF it.accepted_quantity > 0 THEN
      batch := NULL;
      IF it.batch_number IS NOT NULL AND it.batch_number <> '' THEN
        SELECT id INTO batch FROM public.batches
         WHERE business_id = bid AND product_id = it.product_id
           AND variant_id IS NOT DISTINCT FROM it.variant_id
           AND warehouse_id IS NOT DISTINCT FROM gr.warehouse_id
           AND batch_number = it.batch_number
         LIMIT 1;
        IF batch IS NULL THEN
          INSERT INTO public.batches (business_id, product_id, variant_id, warehouse_id, supplier_id,
            batch_number, manufactured_date, expiry_date, quantity, remaining_quantity, unit_cost, status)
          VALUES (bid, it.product_id, it.variant_id, gr.warehouse_id, gr.supplier_id,
            it.batch_number, it.manufactured_date, it.expiry_date,
            it.accepted_quantity, it.accepted_quantity, it.unit_cost, 'active')
          RETURNING id INTO batch;
        ELSE
          UPDATE public.batches
             SET quantity = COALESCE(quantity,0) + it.accepted_quantity,
                 remaining_quantity = COALESCE(remaining_quantity,0) + it.accepted_quantity,
                 unit_cost = it.unit_cost,
                 expiry_date = COALESCE(it.expiry_date, expiry_date),
                 updated_at = now()
           WHERE id = batch;
        END IF;
      END IF;

      INSERT INTO public.inventory_movements
        (business_id, product_id, variant_id, warehouse_id, batch_id, batch_number, type, quantity, base_quantity,
         unit, unit_cost, total_cost, reference, reference_type, reference_id, movement_date, notes, created_by)
      VALUES (bid, it.product_id, it.variant_id, gr.warehouse_id, batch, it.batch_number, 'purchase',
         it.accepted_quantity, it.accepted_quantity, it.unit, it.unit_cost,
         it.accepted_quantity * it.unit_cost, gr.receipt_number, 'goods_receipt', gr.id,
         gr.receipt_date, 'Goods receipt ' || gr.receipt_number, gr.received_by);

      payable := payable + (it.accepted_quantity * it.unit_cost);

      INSERT INTO public.supplier_price_history
        (business_id, supplier_id, product_id, variant_id, price, currency, source, reference, effective_date, created_by)
      VALUES (bid, gr.supplier_id, it.product_id, it.variant_id, it.unit_cost, NULL,
        'goods_receipt', gr.receipt_number, gr.receipt_date, gr.received_by);

      UPDATE public.supplier_products
        SET last_purchase_price = it.unit_cost, last_purchase_date = gr.receipt_date, updated_at = now()
        WHERE business_id = bid AND supplier_id = gr.supplier_id AND product_id = it.product_id;
    END IF;

    IF it.purchase_order_item_id IS NOT NULL THEN
      UPDATE public.purchase_order_items
        SET received_quantity = COALESCE(received_quantity,0) + it.accepted_quantity,
            damaged_quantity = COALESCE(damaged_quantity,0) + it.damaged_quantity,
            rejected_quantity = COALESCE(rejected_quantity,0) + it.rejected_quantity
        WHERE id = it.purchase_order_item_id;
    END IF;
  END LOOP;

  UPDATE public.goods_receipts SET status = 'confirmed', confirmed_at = now() WHERE id = _receipt_id;

  IF gr.purchase_order_id IS NOT NULL THEN
    SELECT * INTO po FROM public.purchase_orders WHERE id = gr.purchase_order_id;
    SELECT COALESCE(SUM(GREATEST(quantity - COALESCE(received_quantity,0) - COALESCE(damaged_quantity,0) - COALESCE(rejected_quantity,0), 0)), 0)
      INTO remaining FROM public.purchase_order_items WHERE purchase_order_id = po.id;
    s := CASE WHEN remaining <= 0 THEN 'received' ELSE 'partially_received' END;
    UPDATE public.purchase_orders SET status = s WHERE id = po.id;
    terms := COALESCE(po.payment_terms, (SELECT payment_terms FROM public.suppliers WHERE id = gr.supplier_id), 'due_on_receipt');
  ELSE
    terms := COALESCE((SELECT payment_terms FROM public.suppliers WHERE id = gr.supplier_id), 'due_on_receipt');
  END IF;

  IF payable > 0 THEN
    due := gr.receipt_date + public.payment_terms_days(terms);
    INSERT INTO public.accounts_payable (business_id, supplier_id, purchase_order_id, amount, paid, due_date, status, notes)
    VALUES (bid, gr.supplier_id, gr.purchase_order_id, payable, 0, due, 'open',
            'Goods receipt ' || gr.receipt_number);
  END IF;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (bid, auth.uid(), 'goods_received', 'purchasing', gr.receipt_number,
          jsonb_build_object('receipt', gr.receipt_number, 'amount', payable));
END; $function$;

-- Shared validation for batch / serial identity on a return line.
create or replace function public.validate_return_identity(
  _business_id uuid, _product_id uuid, _variant_id uuid, _warehouse_id uuid,
  _batch_id uuid, _serial_ids uuid[], _quantity numeric, _label text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $$
DECLARE
  p public.products%ROWTYPE;
  b public.batches%ROWTYPE;
  n integer;
BEGIN
  SELECT * INTO p FROM public.products WHERE id = _product_id;

  IF _batch_id IS NOT NULL THEN
    SELECT * INTO b FROM public.batches WHERE id = _batch_id FOR UPDATE;
    IF b.id IS NULL OR b.business_id <> _business_id THEN
      RAISE EXCEPTION '%: that batch does not belong to this business', _label;
    END IF;
    IF b.product_id <> _product_id OR b.variant_id IS DISTINCT FROM _variant_id THEN
      RAISE EXCEPTION '%: the batch belongs to a different item or variant', _label;
    END IF;
  ELSIF COALESCE(p.track_batch, false) AND public.capability_enabled(_business_id, 'track_batch') THEN
    RAISE EXCEPTION '%: this item is batch tracked — choose the batch', _label;
  END IF;

  IF _serial_ids IS NOT NULL AND array_length(_serial_ids, 1) IS NOT NULL THEN
    SELECT count(*) INTO n FROM public.serial_numbers
     WHERE id = ANY(_serial_ids) AND business_id = _business_id
       AND product_id = _product_id AND variant_id IS NOT DISTINCT FROM _variant_id;
    IF n <> array_length(_serial_ids, 1) THEN
      RAISE EXCEPTION '%: one or more serial numbers do not match this item or variant', _label;
    END IF;
    IF n <> _quantity THEN
      RAISE EXCEPTION '%: pick exactly % serial number(s)', _label, _quantity;
    END IF;
  ELSIF COALESCE(p.track_serial, false) AND public.capability_enabled(_business_id, 'track_serial') THEN
    RAISE EXCEPTION '%: this item is serial tracked — choose the serial numbers', _label;
  END IF;
END; $$;

revoke all on function public.validate_return_identity(uuid,uuid,uuid,uuid,uuid,uuid[],numeric,text) from public, anon;
grant execute on function public.validate_return_identity(uuid,uuid,uuid,uuid,uuid,uuid[],numeric,text) to authenticated, service_role;

-- Supplier return: exact identity + batch balance + serial lifecycle.
create or replace function public.post_purchase_return(_return_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
DECLARE pr public.purchase_returns%ROWTYPE; it record; amount numeric := 0; bnum text;
BEGIN
  SELECT * INTO pr FROM public.purchase_returns WHERE id = _return_id FOR UPDATE;
  IF pr.id IS NULL THEN RAISE EXCEPTION 'Return not found'; END IF;
  IF NOT public.can_write_business(pr.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF pr.status <> 'draft' THEN RAISE EXCEPTION 'This return was already posted'; END IF;

  PERFORM public.require_capability(pr.business_id, 'enable_returns', 'Supplier returns');
  PERFORM public.require_capability(pr.business_id, 'enable_purchasing', 'Purchasing');

  FOR it IN SELECT * FROM public.purchase_return_items WHERE return_id = _return_id LOOP
    IF it.quantity > 0 THEN
      PERFORM public.validate_return_identity(pr.business_id, it.product_id, it.variant_id,
        pr.warehouse_id, it.batch_id, it.serial_ids, it.quantity, 'Return line');

      bnum := NULL;
      IF it.batch_id IS NOT NULL THEN
        SELECT batch_number INTO bnum FROM public.batches WHERE id = it.batch_id;
        UPDATE public.batches
           SET remaining_quantity = COALESCE(remaining_quantity,0) - it.quantity, updated_at = now()
         WHERE id = it.batch_id;
        IF (SELECT remaining_quantity FROM public.batches WHERE id = it.batch_id) < -0.0001 THEN
          RAISE EXCEPTION 'Batch % does not have % left to return', bnum, it.quantity;
        END IF;
      END IF;

      IF it.serial_ids IS NOT NULL THEN
        UPDATE public.serial_numbers
           SET status = 'returned', warehouse_id = NULL, updated_at = now()
         WHERE id = ANY(it.serial_ids) AND business_id = pr.business_id;
      END IF;

      INSERT INTO public.inventory_movements
        (business_id, product_id, variant_id, warehouse_id, batch_id, batch_number, type, quantity, base_quantity,
         unit_cost, total_cost, reference, reference_type, reference_id, movement_date, reason, created_by)
      VALUES (pr.business_id, it.product_id, it.variant_id, pr.warehouse_id, it.batch_id, bnum, 'return_out',
        it.quantity, it.quantity, it.unit_cost, it.quantity * it.unit_cost,
        pr.return_number, 'purchase_return', pr.id, pr.return_date, pr.reason, pr.created_by);
      amount := amount + (it.quantity * it.unit_cost);
    END IF;
  END LOOP;

  UPDATE public.purchase_returns SET status = 'posted', total = amount WHERE id = _return_id;

  IF amount > 0 THEN
    INSERT INTO public.supplier_credits (business_id, supplier_id, purchase_return_id, amount, status, notes)
    VALUES (pr.business_id, pr.supplier_id, pr.id, amount, 'open', 'Credit from return ' || pr.return_number);
  END IF;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (pr.business_id, auth.uid(), 'purchase_return', 'purchasing', pr.return_number,
          jsonb_build_object('amount', amount));
END; $function$;

revoke all on function public.post_purchase_return(uuid) from public, anon;
grant execute on function public.post_purchase_return(uuid) to authenticated, service_role;
-- <<< END drizzle/migrations/0008_returns_batch_serial_identity.sql

-- >>> BEGIN drizzle/migrations/0009_sales_return_batch_serial_identity.sql
create or replace function public.post_sales_return(_return_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
DECLARE
  r public.sales%ROWTYPE; it record; cost numeric; total_cogs numeric := 0; sold numeric; already numeric;
  bnum text; resellable boolean;
BEGIN
  SELECT * INTO r FROM public.sales WHERE id = _return_id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Return not found'; END IF;
  IF NOT public.can_write_business(r.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF r.inventory_posted THEN RAISE EXCEPTION 'This return was already posted'; END IF;

  PERFORM public.require_capability(r.business_id, 'enable_returns', 'Sales returns');

  FOR it IN SELECT si.*, p.inventory_model FROM public.sale_items si
              JOIN public.products p ON p.id = si.product_id WHERE si.sale_id = _return_id LOOP
    IF it.quantity <= 0 THEN RAISE EXCEPTION 'Return quantity must be positive'; END IF;

    IF r.original_sale_id IS NOT NULL THEN
      SELECT COALESCE(SUM(quantity),0), COALESCE(SUM(returned_quantity),0) INTO sold, already
        FROM public.sale_items WHERE sale_id = r.original_sale_id AND product_id = it.product_id
          AND variant_id IS NOT DISTINCT FROM it.variant_id;
      IF it.quantity + already > sold THEN
        RAISE EXCEPTION 'Cannot return more than was sold (sold %, already returned %)', sold, already;
      END IF;
      UPDATE public.sale_items SET returned_quantity = COALESCE(returned_quantity,0) + it.quantity
       WHERE sale_id = r.original_sale_id AND product_id = it.product_id
         AND variant_id IS NOT DISTINCT FROM it.variant_id;
    END IF;

    CONTINUE WHEN it.inventory_model IN ('service','non_stock','digital');

    PERFORM public.validate_return_identity(r.business_id, it.product_id, it.variant_id,
      r.location_id, it.batch_id, it.serial_ids, it.quantity, 'Return line');

    cost := COALESCE(NULLIF(it.unit_cost, 0),
      (SELECT COALESCE(average_cost, cost_price, 0) FROM public.products WHERE id = it.product_id));

    resellable := COALESCE(it.condition, 'resellable') = 'resellable';
    bnum := NULL;
    IF it.batch_id IS NOT NULL THEN
      SELECT batch_number INTO bnum FROM public.batches WHERE id = it.batch_id;
      IF resellable THEN
        UPDATE public.batches
           SET remaining_quantity = COALESCE(remaining_quantity,0) + it.quantity, updated_at = now()
         WHERE id = it.batch_id;
      END IF;
    END IF;

    IF it.serial_ids IS NOT NULL THEN
      UPDATE public.serial_numbers
         SET status = CASE WHEN resellable THEN 'returned' ELSE 'written_off' END,
             warehouse_id = CASE WHEN resellable THEN r.location_id ELSE NULL END,
             updated_at = now()
       WHERE id = ANY(it.serial_ids) AND business_id = r.business_id;
    END IF;

    INSERT INTO public.inventory_movements
      (business_id, product_id, variant_id, warehouse_id, batch_id, batch_number, type, quantity, base_quantity,
       unit_cost, total_cost, reference, reference_type, reference_id, movement_date, reason, created_by)
    VALUES (r.business_id, it.product_id, it.variant_id, r.location_id, it.batch_id, bnum, 'return_in', it.quantity, it.quantity,
            cost, cost * it.quantity, r.sale_number, 'sales_return', r.id, r.sale_date,
            COALESCE(it.condition, 'resellable'), COALESCE(r.created_by, auth.uid()));
    total_cogs := total_cogs + (cost * it.quantity);

    IF NOT resellable THEN
      INSERT INTO public.inventory_movements
        (business_id, product_id, variant_id, warehouse_id, batch_id, batch_number, type, quantity, base_quantity,
         unit_cost, total_cost, reference, reference_type, reference_id, movement_date, reason, created_by)
      VALUES (r.business_id, it.product_id, it.variant_id, r.location_id, it.batch_id, bnum, 'damage', it.quantity, it.quantity,
              cost, cost * it.quantity, r.sale_number, 'sales_return', r.id, r.sale_date,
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
END; $function$;

revoke all on function public.post_sales_return(uuid) from public, anon;
grant execute on function public.post_sales_return(uuid) to authenticated, service_role;
-- <<< END drizzle/migrations/0009_sales_return_batch_serial_identity.sql

-- >>> BEGIN drizzle/migrations/0010_unit_conversion_guard_allow_default_seed.sql
CREATE OR REPLACE FUNCTION public.guard_unit_conversion_capability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  -- Standard reference conversions seeded during business creation are not a
  -- user "use" of unit conversion; only user-driven writes require the capability.
  IF COALESCE(current_setting('app.seeding_business_defaults', true), '') <> 'on' THEN
    PERFORM public.require_capability(NEW.business_id, 'enable_unit_conversion', 'Unit conversion');
  END IF;
  IF COALESCE(NEW.factor, 0) <= 0 THEN
    RAISE EXCEPTION 'Conversion factor must be greater than zero' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION public.seed_business_defaults(_business_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM set_config('app.seeding_business_defaults', 'on', true);

  INSERT INTO public.business_settings (business_id) VALUES (_business_id)
  ON CONFLICT (business_id) DO NOTHING;

  INSERT INTO public.units_of_measure (business_id, code, name, category, is_base)
  VALUES
    (_business_id,'pcs','Piece','count',true),
    (_business_id,'g','Gram','weight',true),
    (_business_id,'kg','Kilogram','weight',false),
    (_business_id,'ml','Milliliter','volume',true),
    (_business_id,'l','Liter','volume',false),
    (_business_id,'box','Box','count',false),
    (_business_id,'pack','Pack','count',false),
    (_business_id,'case','Case','count',false),
    (_business_id,'bottle','Bottle','count',false),
    (_business_id,'bag','Bag','count',false),
    (_business_id,'dozen','Dozen','count',false)
  ON CONFLICT (business_id, code) DO NOTHING;

  INSERT INTO public.unit_conversions (business_id, from_unit, to_unit, factor)
  SELECT _business_id, v.f, v.t, v.x FROM (VALUES
    ('kg','g',1000::numeric), ('l','ml',1000::numeric),
    ('dozen','pcs',12::numeric), ('case','pcs',24::numeric)) AS v(f,t,x)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.unit_conversions c
    WHERE c.business_id = _business_id AND c.product_id IS NULL AND c.from_unit = v.f AND c.to_unit = v.t);

  INSERT INTO public.warehouses (business_id, name, code, type, is_default)
  SELECT _business_id, 'Main Location', 'MAIN', 'warehouse', true
  WHERE NOT EXISTS (SELECT 1 FROM public.warehouses w WHERE w.business_id = _business_id);

  PERFORM set_config('app.seeding_business_defaults', 'off', true);
END; $function$;

REVOKE EXECUTE ON FUNCTION public.seed_business_defaults(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_unit_conversion_capability() FROM PUBLIC, anon, authenticated;
-- <<< END drizzle/migrations/0010_unit_conversion_guard_allow_default_seed.sql

-- >>> BEGIN drizzle/migrations/0011_variant_cost_isolation.sql
CREATE OR REPLACE FUNCTION public.apply_inventory_movement()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  s integer := public.movement_sign(NEW.type);
  qty numeric := COALESCE(NEW.base_quantity, NEW.quantity);
  delta numeric; prev_qty numeric; prev_cost numeric; new_cost numeric;
BEGIN
  IF NEW.type = 'stock_count' THEN
    delta := qty - COALESCE((SELECT quantity FROM public.inventory_balances b
      WHERE b.product_id = NEW.product_id
        AND b.warehouse_id IS NOT DISTINCT FROM NEW.warehouse_id
        AND b.variant_id IS NOT DISTINCT FROM NEW.variant_id), 0);
  ELSE
    delta := s * qty;
  END IF;

  UPDATE public.products SET stock = stock + delta, updated_at = now() WHERE id = NEW.product_id;
  IF NEW.variant_id IS NOT NULL THEN
    UPDATE public.product_variants SET stock = stock + delta, updated_at = now() WHERE id = NEW.variant_id;
  END IF;

  SELECT quantity, average_cost INTO prev_qty, prev_cost FROM public.inventory_balances b
    WHERE b.product_id = NEW.product_id
      AND b.warehouse_id IS NOT DISTINCT FROM NEW.warehouse_id
      AND b.variant_id IS NOT DISTINCT FROM NEW.variant_id;
  prev_qty := COALESCE(prev_qty, 0);
  prev_cost := COALESCE(prev_cost, 0);
  IF delta > 0 AND COALESCE(NEW.unit_cost, 0) > 0 AND (prev_qty + delta) > 0 THEN
    new_cost := ((GREATEST(prev_qty,0) * prev_cost) + (delta * NEW.unit_cost)) / (GREATEST(prev_qty,0) + delta);
  ELSE
    new_cost := prev_cost;
  END IF;

  INSERT INTO public.inventory_balances (business_id, product_id, variant_id, warehouse_id, batch_id, quantity, average_cost)
  VALUES (NEW.business_id, NEW.product_id, NEW.variant_id, NEW.warehouse_id, NEW.batch_id, delta, COALESCE(NULLIF(new_cost,0), NEW.unit_cost, 0))
  ON CONFLICT (business_id, product_id,
               COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
               COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid))
  DO UPDATE SET quantity = public.inventory_balances.quantity + delta,
                average_cost = COALESCE(NULLIF(new_cost,0), public.inventory_balances.average_cost),
                updated_at = now();

  IF NEW.type = 'transfer_out' AND NEW.to_warehouse_id IS NOT NULL THEN
    INSERT INTO public.inventory_balances (business_id, product_id, variant_id, warehouse_id, quantity, average_cost)
    VALUES (NEW.business_id, NEW.product_id, NEW.variant_id, NEW.to_warehouse_id, qty, COALESCE(NEW.unit_cost, 0))
    ON CONFLICT (business_id, product_id,
                 COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
                 COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid))
    DO UPDATE SET quantity = public.inventory_balances.quantity + qty, updated_at = now();
    UPDATE public.products SET stock = stock + qty WHERE id = NEW.product_id;
  END IF;

  IF NEW.batch_id IS NOT NULL THEN
    UPDATE public.batches SET remaining_quantity = remaining_quantity + delta, updated_at = now() WHERE id = NEW.batch_id;
  END IF;

  -- Cost history per exact identity. The parent average_cost is only updated
  -- for non-variant stock so variant costs never bleed into the parent.
  IF delta > 0 AND COALESCE(NEW.unit_cost,0) > 0 THEN
    IF NEW.variant_id IS NULL THEN
      INSERT INTO public.cost_history (business_id, product_id, variant_id, old_cost, new_cost, method, reason, created_by)
      SELECT NEW.business_id, NEW.product_id, NULL, p.average_cost, new_cost, 'weighted_average', NEW.type, NEW.created_by
      FROM public.products p WHERE p.id = NEW.product_id AND p.average_cost IS DISTINCT FROM new_cost;
      UPDATE public.products SET average_cost = new_cost WHERE id = NEW.product_id;
    ELSIF prev_cost IS DISTINCT FROM new_cost THEN
      INSERT INTO public.cost_history (business_id, product_id, variant_id, old_cost, new_cost, method, reason, created_by)
      VALUES (NEW.business_id, NEW.product_id, NEW.variant_id, prev_cost, new_cost, 'weighted_average', NEW.type, NEW.created_by);
    END IF;
  END IF;
  RETURN NEW;
END; $function$;

CREATE OR REPLACE FUNCTION public.complete_sale(_sale_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  s public.sales%ROWTYPE;
  bs public.business_settings%ROWTYPE;
  it record; comp record;
  cost numeric; total_cogs numeric := 0; outstanding numeric;
  cust public.customers%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Sale not found'; END IF;
  IF NOT public.can_write_business(s.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF s.inventory_posted THEN RAISE EXCEPTION 'This sale was already completed'; END IF;
  IF s.status = 'voided' OR s.status = 'cancelled' THEN RAISE EXCEPTION 'Cannot complete a % sale', s.status; END IF;
  IF s.total < 0 THEN RAISE EXCEPTION 'Sale total cannot be negative'; END IF;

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

  FOR it IN SELECT si.*, p.has_bom, p.inventory_model, p.average_cost, p.standard_cost, p.cost_price,
                   v.cost_price AS variant_cost
              FROM public.sale_items si JOIN public.products p ON p.id = si.product_id
              LEFT JOIN public.product_variants v ON v.id = si.variant_id
             WHERE si.sale_id = _sale_id LOOP

    CONTINUE WHEN it.inventory_model IN ('service','non_stock','digital');
    IF NOT COALESCE(bs.track_quantity, true) THEN CONTINUE; END IF;

    IF it.has_bom AND COALESCE(bs.sales_bom_mode, 'finished_good') = 'consume_components' THEN
      FOR comp IN SELECT bi.component_id, bi.quantity
                    FROM public.bill_of_materials b JOIN public.bom_items bi ON bi.bom_id = b.id
                   WHERE b.product_id = it.product_id AND b.business_id = s.business_id LIMIT 200 LOOP
        SELECT COALESCE(average_cost, cost_price, 0) INTO cost FROM public.products WHERE id = comp.component_id;
        INSERT INTO public.inventory_movements
          (business_id, product_id, warehouse_id, type, quantity, base_quantity, unit_cost, total_cost,
           reference, reference_type, reference_id, movement_date, notes, created_by)
        VALUES (s.business_id, comp.component_id, s.location_id, 'consumption',
                comp.quantity * it.quantity, comp.quantity * it.quantity, cost,
                cost * comp.quantity * it.quantity, s.sale_number, 'sale', s.id, s.sale_date,
                'Recipe consumption for ' || s.sale_number, COALESCE(s.created_by, auth.uid()));
        total_cogs := total_cogs + (cost * comp.quantity * it.quantity);
      END LOOP;
      CONTINUE;
    END IF;

    IF COALESCE(bs.costing_method, 'weighted_average') = 'standard' THEN
      cost := CASE WHEN it.variant_id IS NOT NULL
                   THEN COALESCE(it.variant_cost, it.standard_cost, 0)
                   ELSE COALESCE(it.standard_cost, it.average_cost, it.cost_price, 0) END;
    ELSE
      SELECT COALESCE(b.average_cost, 0) INTO cost FROM public.inventory_balances b
       WHERE b.business_id = s.business_id AND b.product_id = it.product_id
         AND b.variant_id IS NOT DISTINCT FROM it.variant_id
         AND b.warehouse_id IS NOT DISTINCT FROM s.location_id;
      -- Fallback stays on the exact sellable identity: variant cost for variants.
      cost := CASE WHEN it.variant_id IS NOT NULL
                   THEN COALESCE(NULLIF(cost, 0), it.variant_cost, 0)
                   ELSE COALESCE(NULLIF(cost, 0), it.average_cost, it.cost_price, 0) END;
    END IF;

    INSERT INTO public.inventory_movements
      (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit,
       unit_cost, total_cost, reference, reference_type, reference_id, movement_date, notes, created_by)
    VALUES (s.business_id, it.product_id, it.variant_id, s.location_id, 'sale',
            it.quantity, it.quantity, it.unit, cost, cost * it.quantity,
            s.sale_number, 'sale', s.id, s.sale_date, 'Sale ' || s.sale_number,
            COALESCE(s.created_by, auth.uid()));
  END LOOP;

  SELECT COALESCE(SUM(COALESCE(total_cost, unit_cost * quantity)), 0) INTO cost
    FROM public.inventory_movements WHERE reference_id = s.id AND reference_type = 'sale';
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
    FROM public.sale_payments WHERE sale_id = s.id AND method = 'cash' AND NOT is_refund
   HAVING SUM(amount) > 0;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (s.business_id, auth.uid(), 'sale_completed', 'sales', s.sale_number,
          jsonb_build_object('total', s.total, 'cogs', total_cogs, 'location', s.location_id));
END; $function$;

REVOKE EXECUTE ON FUNCTION public.apply_inventory_movement() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.complete_sale(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_sale(uuid) TO authenticated, service_role;
-- <<< END drizzle/migrations/0011_variant_cost_isolation.sql

-- >>> BEGIN drizzle/migrations/0012_item_core_fields_and_variant_levels.sql
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS internal_ref text,
  ADD COLUMN IF NOT EXISTS subcategory_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS weight numeric,
  ADD COLUMN IF NOT EXISTS dimensions jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS wholesale_price numeric,
  ADD COLUMN IF NOT EXISTS reorder_quantity numeric,
  ADD COLUMN IF NOT EXISTS supplier_item_code text,
  ADD COLUMN IF NOT EXISTS bin_location text,
  ADD COLUMN IF NOT EXISTS price_includes_tax boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_sellable boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_purchasable boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS category_attributes jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS weight numeric,
  ADD COLUMN IF NOT EXISTS wholesale_price numeric,
  ADD COLUMN IF NOT EXISTS supplier_item_code text,
  ADD COLUMN IF NOT EXISTS min_stock numeric,
  ADD COLUMN IF NOT EXISTS max_stock numeric,
  ADD COLUMN IF NOT EXISTS reorder_quantity numeric,
  ADD COLUMN IF NOT EXISTS bin_location text;

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS attribute_schema jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.guard_parent_stock()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.variant_id IS NULL AND EXISTS (
    SELECT 1 FROM public.products p WHERE p.id = NEW.product_id AND p.has_variants
  ) THEN
    RAISE EXCEPTION 'This product has variants — stock must be recorded against a specific variant.';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_parent_stock() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_parent_stock ON public.inventory_movements;
CREATE TRIGGER trg_guard_parent_stock BEFORE INSERT ON public.inventory_movements
  FOR EACH ROW EXECUTE FUNCTION public.guard_parent_stock();
-- <<< END drizzle/migrations/0012_item_core_fields_and_variant_levels.sql

-- >>> BEGIN drizzle/migrations/0013_variant_bom_and_sku_uniqueness.sql
ALTER TABLE public.bill_of_materials ADD COLUMN IF NOT EXISTS variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS bom_product_variant_uniq ON public.bill_of_materials (product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));

CREATE OR REPLACE FUNCTION public.guard_cross_sku()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.sku IS NULL OR btrim(NEW.sku) = '' THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'products' THEN
    IF EXISTS (SELECT 1 FROM public.product_variants v WHERE v.business_id = NEW.business_id AND lower(v.sku) = lower(NEW.sku)) THEN
      RAISE EXCEPTION 'SKU "%" is already used by a variant in this business', NEW.sku;
    END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM public.products p WHERE p.business_id = NEW.business_id AND lower(p.sku) = lower(NEW.sku)) THEN
      RAISE EXCEPTION 'SKU "%" is already used by a product in this business', NEW.sku;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_cross_sku() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_cross_sku_trg ON public.products;
CREATE TRIGGER guard_cross_sku_trg BEFORE INSERT OR UPDATE OF sku ON public.products FOR EACH ROW EXECUTE FUNCTION public.guard_cross_sku();
DROP TRIGGER IF EXISTS guard_cross_sku_trg ON public.product_variants;
CREATE TRIGGER guard_cross_sku_trg BEFORE INSERT OR UPDATE OF sku ON public.product_variants FOR EACH ROW EXECUTE FUNCTION public.guard_cross_sku();

CREATE OR REPLACE FUNCTION public.produce_from_bom(_bom_id uuid, _batches numeric DEFAULT 1)
 RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  b public.bill_of_materials%ROWTYPE; it record; need numeric; avail numeric; out_qty numeric;
  cost_total numeric := 0; n integer := 0; wh uuid;
BEGIN
  IF COALESCE(_batches, 0) <= 0 THEN RAISE EXCEPTION 'Batches must be greater than zero'; END IF;
  SELECT * INTO b FROM public.bill_of_materials WHERE id = _bom_id;
  IF b.id IS NULL THEN RAISE EXCEPTION 'Recipe not found'; END IF;
  IF NOT public.can_write_business(b.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF b.variant_id IS NULL AND EXISTS (SELECT 1 FROM public.products WHERE id = b.product_id AND has_variants) THEN
    RAISE EXCEPTION 'This product has variants — produce from a variant recipe';
  END IF;
  SELECT COALESCE(p.default_location_id, (SELECT w.id FROM public.warehouses w WHERE w.business_id = b.business_id AND COALESCE(w.is_active, true) ORDER BY w.is_default DESC, w.created_at LIMIT 1))
    INTO wh FROM public.products p WHERE p.id = b.product_id;
  out_qty := COALESCE(b.output_quantity, 1) * _batches;
  IF out_qty <= 0 THEN RAISE EXCEPTION 'Output quantity must be greater than zero'; END IF;
  FOR it IN
    SELECT bi.component_product_id AS pid, bi.quantity AS qty, p.name,
           COALESCE((SELECT SUM(ib.quantity) FROM public.inventory_balances ib WHERE ib.product_id = bi.component_product_id), COALESCE(p.stock, 0)) AS on_hand
      FROM public.bom_items bi JOIN public.products p ON p.id = bi.component_product_id WHERE bi.bom_id = b.id
  LOOP
    n := n + 1; need := it.qty * _batches; avail := COALESCE(it.on_hand, 0);
    IF avail < need THEN RAISE EXCEPTION 'Not enough stock of %: % available, % needed', it.name, avail, need; END IF;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'This recipe has no components'; END IF;
  FOR it IN
    SELECT bi.component_product_id AS pid, bi.quantity AS qty, COALESCE(NULLIF(p.average_cost, 0), p.cost_price, 0) AS cost
      FROM public.bom_items bi JOIN public.products p ON p.id = bi.component_product_id WHERE bi.bom_id = b.id
  LOOP
    need := it.qty * _batches;
    INSERT INTO public.inventory_movements (business_id, product_id, warehouse_id, type, quantity, base_quantity, unit_cost, total_cost, reference, reference_type, reference_id, movement_date, reason, notes, created_by)
    VALUES (b.business_id, it.pid, wh, 'consumption', need, need, it.cost, it.cost * need, b.name, 'production', b.id, CURRENT_DATE, 'Production - consumed', 'Consumed by production run', auth.uid());
    cost_total := cost_total + (it.cost * need);
  END LOOP;
  INSERT INTO public.inventory_movements (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit_cost, total_cost, reference, reference_type, reference_id, movement_date, reason, notes, created_by)
  VALUES (b.business_id, b.product_id, b.variant_id, wh, 'production', out_qty, out_qty, ROUND(cost_total / out_qty, 4), cost_total, b.name, 'production', b.id, CURRENT_DATE, 'Production', 'Produced from bill of materials', auth.uid());
  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (b.business_id, auth.uid(), 'production_run', 'inventory', b.name, jsonb_build_object('batches', _batches, 'output', out_qty, 'cost', cost_total, 'variant_id', b.variant_id));
  RETURN out_qty;
END; $function$;

CREATE OR REPLACE FUNCTION public.recalc_product_cost_from_bom(_product_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b record; total numeric; out_qty numeric; bid uuid;
BEGIN
  SELECT business_id INTO bid FROM public.products WHERE id = _product_id;
  IF bid IS NULL THEN RETURN; END IF;
  IF auth.uid() IS NOT NULL AND NOT public.is_business_member(bid) THEN RAISE EXCEPTION 'Not a member of this business'; END IF;
  FOR b IN SELECT * FROM public.bill_of_materials WHERE product_id = _product_id ORDER BY created_at LOOP
    out_qty := GREATEST(COALESCE(b.output_quantity, 1), 0.000001);
    SELECT COALESCE(SUM(bi.quantity * COALESCE(NULLIF(p.average_cost, 0), p.cost_price, 0)), 0) INTO total
      FROM public.bom_items bi JOIN public.products p ON p.id = bi.component_product_id WHERE bi.bom_id = b.id;
    IF b.variant_id IS NULL THEN
      UPDATE public.products SET cost_price = ROUND(total / out_qty, 4), has_bom = true, updated_at = now()
       WHERE id = _product_id AND cost_price IS DISTINCT FROM ROUND(total / out_qty, 4);
    ELSE
      UPDATE public.product_variants SET cost_price = ROUND(total / out_qty, 4)
       WHERE id = b.variant_id AND cost_price IS DISTINCT FROM ROUND(total / out_qty, 4);
      UPDATE public.products SET has_bom = true WHERE id = _product_id AND NOT COALESCE(has_bom, false);
    END IF;
  END LOOP;
END; $function$;
-- <<< END drizzle/migrations/0013_variant_bom_and_sku_uniqueness.sql

-- >>> BEGIN drizzle/migrations/0014_recipe_cost_uses_cost_price.sql
CREATE OR REPLACE FUNCTION public.recalc_product_cost_from_bom(_product_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b record; total numeric; out_qty numeric; bid uuid;
BEGIN
  SELECT business_id INTO bid FROM public.products WHERE id = _product_id;
  IF bid IS NULL THEN RETURN; END IF;
  IF auth.uid() IS NOT NULL AND NOT public.is_business_member(bid) THEN RAISE EXCEPTION 'Not a member of this business'; END IF;
  FOR b IN SELECT * FROM public.bill_of_materials WHERE product_id = _product_id ORDER BY created_at LOOP
    out_qty := GREATEST(COALESCE(b.output_quantity, 1), 0.000001);
    SELECT COALESCE(SUM(bi.quantity * COALESCE(NULLIF(p.cost_price, 0), p.average_cost, 0)), 0) INTO total
      FROM public.bom_items bi JOIN public.products p ON p.id = bi.component_product_id WHERE bi.bom_id = b.id;
    IF b.variant_id IS NULL THEN
      UPDATE public.products SET cost_price = ROUND(total / out_qty, 4), has_bom = true, updated_at = now()
       WHERE id = _product_id AND cost_price IS DISTINCT FROM ROUND(total / out_qty, 4);
    ELSE
      UPDATE public.product_variants SET cost_price = ROUND(total / out_qty, 4)
       WHERE id = b.variant_id AND cost_price IS DISTINCT FROM ROUND(total / out_qty, 4);
      UPDATE public.products SET has_bom = true WHERE id = _product_id AND NOT COALESCE(has_bom, false);
    END IF;
  END LOOP;
END; $function$;
REVOKE EXECUTE ON FUNCTION public.recalc_product_cost_from_bom(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalc_product_cost_from_bom(uuid) TO authenticated, service_role;
-- <<< END drizzle/migrations/0014_recipe_cost_uses_cost_price.sql

-- >>> BEGIN drizzle/migrations/0015_item_form_single_page_fields.sql
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS item_type text NOT NULL DEFAULT 'product',
  ADD COLUMN IF NOT EXISTS item_subtype text,
  ADD COLUMN IF NOT EXISTS costing_method text,
  ADD COLUMN IF NOT EXISTS track_stock boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS image_urls text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS service_duration_minutes integer,
  ADD COLUMN IF NOT EXISTS commission_rate numeric,
  ADD COLUMN IF NOT EXISTS assigned_employee_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS income_account text,
  ADD COLUMN IF NOT EXISTS requires_booking boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS billing_unit text,
  ADD COLUMN IF NOT EXISTS bundle_fixed_price boolean NOT NULL DEFAULT false;

UPDATE public.products SET
  item_type = CASE
    WHEN product_type = 'service' OR inventory_model = 'service' THEN 'service'
    WHEN product_type = 'bundle' THEN 'bundle'
    WHEN inventory_model = 'non_stocked_item' OR product_type = 'non_stocked' THEN 'non_stock'
    ELSE 'product' END,
  track_stock = NOT (product_type = 'service' OR inventory_model IN ('service','non_stocked_item') OR product_type = 'non_stocked'),
  image_urls = CASE WHEN image_url IS NOT NULL AND image_url <> '' THEN ARRAY[image_url] ELSE '{}' END;

UPDATE public.products SET item_subtype = CASE item_type
  WHEN 'service' THEN 'standard_service' WHEN 'bundle' THEN 'fixed_bundle'
  WHEN 'non_stock' THEN 'non_stock_item' ELSE 'standard_product' END
WHERE item_subtype IS NULL;

ALTER TABLE public.products ADD CONSTRAINT products_item_type_chk
  CHECK (item_type IN ('product','service','bundle','non_stock'));
ALTER TABLE public.products ADD CONSTRAINT products_costing_method_chk
  CHECK (costing_method IS NULL OR costing_method IN ('weighted_average','fifo','lifo','standard'));

CREATE TABLE IF NOT EXISTS public.bundle_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  bundle_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  component_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  quantity numeric NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_cost numeric NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (bundle_product_id <> component_product_id)
);
CREATE INDEX bundle_components_bundle_idx ON public.bundle_components(bundle_product_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bundle_components TO authenticated;
GRANT ALL ON public.bundle_components TO service_role;
ALTER TABLE public.bundle_components ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read bundle components" ON public.bundle_components FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));
CREATE POLICY "Writers insert bundle components" ON public.bundle_components FOR INSERT TO authenticated
  WITH CHECK (public.can_write_business(business_id));
CREATE POLICY "Writers update bundle components" ON public.bundle_components FOR UPDATE TO authenticated
  USING (public.can_write_business(business_id)) WITH CHECK (public.can_write_business(business_id));
CREATE POLICY "Writers delete bundle components" ON public.bundle_components FOR DELETE TO authenticated
  USING (public.can_write_business(business_id));
-- <<< END drizzle/migrations/0015_item_form_single_page_fields.sql

-- >>> BEGIN drizzle/migrations/0016_bundle_components_sale_deduction.sql
CREATE OR REPLACE FUNCTION public.guard_bundle_component_identity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = NEW.bundle_product_id AND business_id = NEW.business_id AND item_type = 'bundle') THEN RAISE EXCEPTION 'Bundle must belong to the current business'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = NEW.component_product_id AND business_id = NEW.business_id AND NOT has_variants AND item_type <> 'bundle') THEN RAISE EXCEPTION 'Component must be a non-variant item in the same business'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_bundle_component_identity_trg BEFORE INSERT OR UPDATE ON public.bundle_components FOR EACH ROW EXECUTE FUNCTION public.guard_bundle_component_identity();
REVOKE EXECUTE ON FUNCTION public.guard_bundle_component_identity() FROM PUBLIC, anon, authenticated;
DO $migration$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('public.complete_sale(uuid)'::regprocedure) INTO definition;
 IF position('p.item_type AS item_type' in definition) > 0 THEN RETURN; END IF;
 definition := replace(definition, 'v.cost_price AS variant_cost', 'v.cost_price AS variant_cost, p.item_type AS item_type');
 definition := replace(definition, '    CONTINUE WHEN it.inventory_model IN (''service'',''non_stock'',''digital'');', $block$
    -- Bundles are non-stock containers. Deduct each component in this same
    -- locked/idempotent sale transaction, never the bundle parent itself.
    IF it.item_type = 'bundle' THEN
      IF NOT EXISTS (SELECT 1 FROM public.bundle_components bc WHERE bc.bundle_product_id = it.product_id AND bc.business_id = s.business_id) THEN
        RAISE EXCEPTION 'Bundle has no components';
      END IF;
      IF COALESCE(bs.track_quantity, true) THEN
        FOR comp IN SELECT bc.component_product_id, bc.quantity, p.unit,
                           COALESCE(NULLIF(b.average_cost, 0), p.average_cost, p.cost_price, 0) AS component_cost
                      FROM public.bundle_components bc
                      JOIN public.products p ON p.id = bc.component_product_id AND p.business_id = s.business_id
                      LEFT JOIN public.inventory_balances b ON b.business_id = s.business_id
                        AND b.product_id = p.id AND b.variant_id IS NULL
                        AND b.warehouse_id IS NOT DISTINCT FROM s.location_id
                     WHERE bc.bundle_product_id = it.product_id AND bc.business_id = s.business_id LOOP
          INSERT INTO public.inventory_movements
            (business_id, product_id, warehouse_id, type, quantity, base_quantity, unit, unit_cost, total_cost,
             reference, reference_type, reference_id, movement_date, notes, created_by)
          VALUES (s.business_id, comp.component_product_id, s.location_id, 'consumption',
                  comp.quantity * it.quantity, comp.quantity * it.quantity, comp.unit,
                  comp.component_cost, comp.component_cost * comp.quantity * it.quantity,
                  s.sale_number, 'sale', s.id, s.sale_date,
                  'Bundle component for ' || s.sale_number, COALESCE(s.created_by, auth.uid()));
          total_cogs := total_cogs + comp.component_cost * comp.quantity * it.quantity;
        END LOOP;
      END IF;
      CONTINUE;
    END IF;
    CONTINUE WHEN it.inventory_model IN ('service','non_stock','digital');$block$);
 IF position('Bundle component for ' in definition) = 0 THEN RAISE EXCEPTION 'Sale function structure changed; bundle integration not installed'; END IF;
 EXECUTE definition;
END $migration$;
REVOKE EXECUTE ON FUNCTION public.complete_sale(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_sale(uuid) TO authenticated, service_role;
-- <<< END drizzle/migrations/0016_bundle_components_sale_deduction.sql

-- >>> BEGIN drizzle/migrations/0017_purchase_line_variant_required.sql
ALTER TABLE public.goods_receipt_items ADD COLUMN IF NOT EXISTS condition text;

CREATE OR REPLACE FUNCTION public.guard_purchase_line_variant()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE po_variant uuid;
BEGIN
  IF NEW.variant_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.product_variants v
               WHERE v.product_id = NEW.product_id AND COALESCE(v.status,'active') <> 'archived') THEN
      RAISE EXCEPTION 'Choose a variant';
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.product_variants v
                   WHERE v.id = NEW.variant_id AND v.product_id = NEW.product_id
                     AND v.business_id = NEW.business_id) THEN
      RAISE EXCEPTION 'Variant does not belong to this item';
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'goods_receipt_items' AND NEW.purchase_order_item_id IS NOT NULL THEN
    SELECT variant_id INTO po_variant FROM public.purchase_order_items WHERE id = NEW.purchase_order_item_id;
    IF po_variant IS DISTINCT FROM NEW.variant_id THEN
      RAISE EXCEPTION 'Received variant does not match the order line';
    END IF;
  END IF;
  RETURN NEW;
END; $$;
REVOKE EXECUTE ON FUNCTION public.guard_purchase_line_variant() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_po_item_variant ON public.purchase_order_items;
CREATE TRIGGER trg_guard_po_item_variant BEFORE INSERT OR UPDATE OF product_id, variant_id
  ON public.purchase_order_items FOR EACH ROW EXECUTE FUNCTION public.guard_purchase_line_variant();
DROP TRIGGER IF EXISTS trg_guard_gr_item_variant ON public.goods_receipt_items;
CREATE TRIGGER trg_guard_gr_item_variant BEFORE INSERT OR UPDATE OF product_id, variant_id, purchase_order_item_id
  ON public.goods_receipt_items FOR EACH ROW EXECUTE FUNCTION public.guard_purchase_line_variant();
-- <<< END drizzle/migrations/0017_purchase_line_variant_required.sql

-- >>> BEGIN drizzle/migrations/0018_fix_purchase_line_variant_guard.sql
CREATE OR REPLACE FUNCTION public.guard_purchase_line_variant()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE po_variant uuid; po_item uuid;
BEGIN
  IF NEW.variant_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.product_variants v
               WHERE v.product_id = NEW.product_id AND COALESCE(v.status,'active') <> 'archived') THEN
      RAISE EXCEPTION 'Choose a variant';
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.product_variants v
                   WHERE v.id = NEW.variant_id AND v.product_id = NEW.product_id
                     AND v.business_id = NEW.business_id) THEN
      RAISE EXCEPTION 'Variant does not belong to this item';
    END IF;
  END IF;
  IF TG_TABLE_NAME = 'goods_receipt_items' THEN
    po_item := NULLIF(to_jsonb(NEW)->>'purchase_order_item_id','')::uuid;
    IF po_item IS NOT NULL THEN
      SELECT variant_id INTO po_variant FROM public.purchase_order_items WHERE id = po_item;
      IF po_variant IS DISTINCT FROM NEW.variant_id THEN
        RAISE EXCEPTION 'Received variant does not match the order line';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END; $function$;
REVOKE EXECUTE ON FUNCTION public.guard_purchase_line_variant() FROM PUBLIC, anon;
-- <<< END drizzle/migrations/0018_fix_purchase_line_variant_guard.sql

-- >>> BEGIN drizzle/migrations/0019_made_from_engine.sql
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS consumption_mode text NOT NULL DEFAULT 'on_sale',
  ADD COLUMN IF NOT EXISTS output_quantity numeric NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS labor_hours numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS labor_rate numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS overhead_per_unit numeric NOT NULL DEFAULT 0;
ALTER TABLE public.products ADD CONSTRAINT products_consumption_mode_chk CHECK (consumption_mode IN ('on_sale','on_production'));
ALTER TABLE public.products ADD CONSTRAINT products_made_from_nonneg_chk CHECK (output_quantity > 0 AND labor_hours >= 0 AND labor_rate >= 0 AND overhead_per_unit >= 0);

ALTER TABLE public.bundle_components
  ADD COLUMN IF NOT EXISTS variant_id uuid REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS entered_quantity numeric,
  ADD COLUMN IF NOT EXISTS entered_unit text,
  ADD COLUMN IF NOT EXISTS waste_percent numeric NOT NULL DEFAULT 0;
ALTER TABLE public.bundle_components ADD CONSTRAINT bundle_components_waste_chk CHECK (waste_percent >= 0 AND waste_percent <= 100);
ALTER TABLE public.bundle_components ADD CONSTRAINT bundle_components_qty_chk CHECK (quantity > 0) NOT VALID;
COMMENT ON TABLE public.bundle_components IS 'Made-from components for any item (menu items, combos, finished products, service supplies). quantity is in the component stock unit per output_quantity of the parent.';

CREATE OR REPLACE FUNCTION public.guard_bundle_component_identity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE comp public.products%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = NEW.bundle_product_id AND business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'Item must belong to the current business';
  END IF;
  SELECT * INTO comp FROM public.products WHERE id = NEW.component_product_id AND business_id = NEW.business_id;
  IF comp.id IS NULL THEN RAISE EXCEPTION 'Component must belong to the same business'; END IF;
  IF comp.item_type = 'service' THEN RAISE EXCEPTION 'A service cannot be used as a component'; END IF;
  IF NEW.component_product_id = NEW.bundle_product_id THEN RAISE EXCEPTION 'An item cannot be made from itself'; END IF;
  IF EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = comp.id AND COALESCE(v.status,'active') <> 'archived') THEN
    IF NEW.variant_id IS NULL THEN RAISE EXCEPTION 'Choose a variant for %', comp.name; END IF;
  END IF;
  IF NEW.variant_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.product_variants v WHERE v.id = NEW.variant_id AND v.product_id = comp.id AND v.business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'Variant does not belong to %', comp.name;
  END IF;
  IF EXISTS (
    WITH RECURSIVE chain(pid) AS (
      SELECT NEW.component_product_id
      UNION
      SELECT bc.component_product_id FROM public.bundle_components bc JOIN chain c ON bc.bundle_product_id = c.pid
    ) SELECT 1 FROM chain WHERE pid = NEW.bundle_product_id) THEN
    RAISE EXCEPTION 'This would make a circular recipe (% already uses this item)', comp.name;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.recalc_made_from_cost(_product_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.products%ROWTYPE; material numeric; unit_cost numeric;
BEGIN
  SELECT * INTO p FROM public.products WHERE id = _product_id;
  IF p.id IS NULL OR NOT EXISTS (SELECT 1 FROM public.bundle_components WHERE bundle_product_id = _product_id) THEN RETURN; END IF;
  SELECT COALESCE(SUM(bc.quantity * (1 + bc.waste_percent / 100) *
           COALESCE(NULLIF(v.cost_price, 0), NULLIF(c.cost_price, 0), c.average_cost, 0)), 0)
    INTO material
    FROM public.bundle_components bc
    JOIN public.products c ON c.id = bc.component_product_id
    LEFT JOIN public.product_variants v ON v.id = bc.variant_id
   WHERE bc.bundle_product_id = _product_id;
  unit_cost := ROUND((material + p.labor_hours * p.labor_rate) / NULLIF(p.output_quantity, 0) + p.overhead_per_unit, 4);
  UPDATE public.products SET cost_price = unit_cost
   WHERE id = _product_id AND cost_price IS DISTINCT FROM unit_cost;
END $$;

CREATE OR REPLACE FUNCTION public.made_from_component_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN PERFORM public.recalc_made_from_cost(OLD.bundle_product_id); END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN PERFORM public.recalc_made_from_cost(NEW.bundle_product_id); END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS made_from_component_changed_trg ON public.bundle_components;
CREATE TRIGGER made_from_component_changed_trg AFTER INSERT OR UPDATE OR DELETE ON public.bundle_components
  FOR EACH ROW EXECUTE FUNCTION public.made_from_component_changed();

CREATE OR REPLACE FUNCTION public.made_from_product_cost_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE parent uuid;
BEGIN
  IF NEW.labor_hours IS DISTINCT FROM OLD.labor_hours OR NEW.labor_rate IS DISTINCT FROM OLD.labor_rate
     OR NEW.overhead_per_unit IS DISTINCT FROM OLD.overhead_per_unit OR NEW.output_quantity IS DISTINCT FROM OLD.output_quantity THEN
    PERFORM public.recalc_made_from_cost(NEW.id);
  END IF;
  IF NEW.cost_price IS DISTINCT FROM OLD.cost_price OR NEW.average_cost IS DISTINCT FROM OLD.average_cost THEN
    FOR parent IN SELECT DISTINCT bundle_product_id FROM public.bundle_components
                   WHERE component_product_id = NEW.id AND variant_id IS NULL AND bundle_product_id <> NEW.id LOOP
      PERFORM public.recalc_made_from_cost(parent);
    END LOOP;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS made_from_product_cost_trg ON public.products;
CREATE TRIGGER made_from_product_cost_trg AFTER UPDATE OF cost_price, average_cost, labor_hours, labor_rate, overhead_per_unit, output_quantity
  ON public.products FOR EACH ROW EXECUTE FUNCTION public.made_from_product_cost_changed();

CREATE OR REPLACE FUNCTION public.made_from_variant_cost_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE parent uuid;
BEGIN
  IF NEW.cost_price IS DISTINCT FROM OLD.cost_price THEN
    FOR parent IN SELECT DISTINCT bundle_product_id FROM public.bundle_components WHERE variant_id = NEW.id LOOP
      PERFORM public.recalc_made_from_cost(parent);
    END LOOP;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS made_from_variant_cost_trg ON public.product_variants;
CREATE TRIGGER made_from_variant_cost_trg AFTER UPDATE OF cost_price ON public.product_variants
  FOR EACH ROW EXECUTE FUNCTION public.made_from_variant_cost_changed();

CREATE OR REPLACE FUNCTION public.complete_sale(_sale_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  s public.sales%ROWTYPE;
  bs public.business_settings%ROWTYPE;
  it record; comp record;
  cost numeric; total_cogs numeric := 0; outstanding numeric; need numeric;
  cust public.customers%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Sale not found'; END IF;
  IF NOT public.can_write_business(s.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF s.inventory_posted THEN RAISE EXCEPTION 'This sale was already completed'; END IF;
  IF s.status = 'voided' OR s.status = 'cancelled' THEN RAISE EXCEPTION 'Cannot complete a % sale', s.status; END IF;
  IF s.total < 0 THEN RAISE EXCEPTION 'Sale total cannot be negative'; END IF;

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

  FOR it IN SELECT si.*, p.has_bom, p.inventory_model, p.average_cost, p.standard_cost, p.cost_price,
                   v.cost_price AS variant_cost, p.item_type AS item_type,
                   p.consumption_mode, p.output_quantity,
                   EXISTS (SELECT 1 FROM public.bundle_components bc WHERE bc.bundle_product_id = p.id AND bc.business_id = s.business_id) AS has_components
              FROM public.sale_items si JOIN public.products p ON p.id = si.product_id
              LEFT JOIN public.product_variants v ON v.id = si.variant_id
             WHERE si.sale_id = _sale_id LOOP

    IF it.item_type = 'bundle' AND NOT it.has_components THEN
      RAISE EXCEPTION 'Bundle has no components';
    END IF;

    -- Made-from items sold in on_sale mode hold no stock: deduct each component
    -- (exact variant, waste included) in this same locked/idempotent transaction.
    IF it.has_components AND it.consumption_mode = 'on_sale' THEN
      IF COALESCE(bs.track_quantity, true) THEN
        FOR comp IN SELECT bc.component_product_id, bc.variant_id, bc.quantity, bc.waste_percent, p.unit,
                           COALESCE(NULLIF(b.average_cost, 0), NULLIF(v.cost_price, 0),
                                    CASE WHEN bc.variant_id IS NULL THEN COALESCE(NULLIF(p.average_cost, 0), p.cost_price) END, 0) AS component_cost
                      FROM public.bundle_components bc
                      JOIN public.products p ON p.id = bc.component_product_id AND p.business_id = s.business_id
                      LEFT JOIN public.product_variants v ON v.id = bc.variant_id
                      LEFT JOIN public.inventory_balances b ON b.business_id = s.business_id
                        AND b.product_id = p.id AND b.variant_id IS NOT DISTINCT FROM bc.variant_id
                        AND b.warehouse_id IS NOT DISTINCT FROM s.location_id
                     WHERE bc.bundle_product_id = it.product_id AND bc.business_id = s.business_id LOOP
          need := ROUND(comp.quantity * (1 + comp.waste_percent / 100) / NULLIF(it.output_quantity, 0) * it.quantity, 4);
          INSERT INTO public.inventory_movements
            (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit, unit_cost, total_cost,
             reference, reference_type, reference_id, movement_date, notes, created_by)
          VALUES (s.business_id, comp.component_product_id, comp.variant_id, s.location_id, 'consumption',
                  need, need, comp.unit, comp.component_cost, comp.component_cost * need,
                  s.sale_number, 'sale', s.id, s.sale_date,
                  'Component for ' || s.sale_number, COALESCE(s.created_by, auth.uid()));
          total_cogs := total_cogs + comp.component_cost * need;
        END LOOP;
      END IF;
      CONTINUE;
    END IF;
    CONTINUE WHEN it.inventory_model IN ('service','non_stock','digital');
    IF NOT COALESCE(bs.track_quantity, true) THEN CONTINUE; END IF;

    IF it.has_bom AND COALESCE(bs.sales_bom_mode, 'finished_good') = 'consume_components' THEN
      FOR comp IN SELECT bi.component_id, bi.quantity
                    FROM public.bill_of_materials b JOIN public.bom_items bi ON bi.bom_id = b.id
                   WHERE b.product_id = it.product_id AND b.business_id = s.business_id LIMIT 200 LOOP
        SELECT COALESCE(average_cost, cost_price, 0) INTO cost FROM public.products WHERE id = comp.component_id;
        INSERT INTO public.inventory_movements
          (business_id, product_id, warehouse_id, type, quantity, base_quantity, unit_cost, total_cost,
           reference, reference_type, reference_id, movement_date, notes, created_by)
        VALUES (s.business_id, comp.component_id, s.location_id, 'consumption',
                comp.quantity * it.quantity, comp.quantity * it.quantity, cost,
                cost * comp.quantity * it.quantity, s.sale_number, 'sale', s.id, s.sale_date,
                'Recipe consumption for ' || s.sale_number, COALESCE(s.created_by, auth.uid()));
        total_cogs := total_cogs + (cost * comp.quantity * it.quantity);
      END LOOP;
      CONTINUE;
    END IF;

    IF COALESCE(bs.costing_method, 'weighted_average') = 'standard' THEN
      cost := CASE WHEN it.variant_id IS NOT NULL
                   THEN COALESCE(it.variant_cost, it.standard_cost, 0)
                   ELSE COALESCE(it.standard_cost, it.average_cost, it.cost_price, 0) END;
    ELSE
      SELECT COALESCE(b.average_cost, 0) INTO cost FROM public.inventory_balances b
       WHERE b.business_id = s.business_id AND b.product_id = it.product_id
         AND b.variant_id IS NOT DISTINCT FROM it.variant_id
         AND b.warehouse_id IS NOT DISTINCT FROM s.location_id;
      cost := CASE WHEN it.variant_id IS NOT NULL
                   THEN COALESCE(NULLIF(cost, 0), it.variant_cost, 0)
                   ELSE COALESCE(NULLIF(cost, 0), it.average_cost, it.cost_price, 0) END;
    END IF;

    INSERT INTO public.inventory_movements
      (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit,
       unit_cost, total_cost, reference, reference_type, reference_id, movement_date, notes, created_by)
    VALUES (s.business_id, it.product_id, it.variant_id, s.location_id, 'sale',
            it.quantity, it.quantity, it.unit, cost, cost * it.quantity,
            s.sale_number, 'sale', s.id, s.sale_date, 'Sale ' || s.sale_number,
            COALESCE(s.created_by, auth.uid()));
  END LOOP;

  SELECT COALESCE(SUM(COALESCE(total_cost, unit_cost * quantity)), 0) INTO cost
    FROM public.inventory_movements WHERE reference_id = s.id AND reference_type = 'sale';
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
    FROM public.sale_payments WHERE sale_id = s.id AND method = 'cash' AND NOT is_refund
   HAVING SUM(amount) > 0;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (s.business_id, auth.uid(), 'sale_completed', 'sales', s.sale_number,
          jsonb_build_object('total', s.total, 'cogs', total_cogs, 'location', s.location_id));
END; $function$;

REVOKE EXECUTE ON FUNCTION public.recalc_made_from_cost(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.made_from_component_changed() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.made_from_product_cost_changed() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.made_from_variant_cost_changed() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_bundle_component_identity() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.complete_sale(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_sale(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.recalc_made_from_cost(uuid) TO authenticated, service_role;
-- <<< END drizzle/migrations/0019_made_from_engine.sql

-- >>> BEGIN drizzle/migrations/0020_produce_made_from.sql
CREATE OR REPLACE FUNCTION public.produce_made_from(_product_id uuid, _quantity numeric)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.products%ROWTYPE; it record; need numeric; cost_total numeric := 0; n integer := 0; wh uuid;
BEGIN
  IF COALESCE(_quantity, 0) <= 0 THEN RAISE EXCEPTION 'Quantity must be greater than zero'; END IF;
  SELECT * INTO p FROM public.products WHERE id = _product_id FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'Item not found'; END IF;
  IF NOT public.can_write_business(p.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p.consumption_mode <> 'on_production' THEN RAISE EXCEPTION 'This item is made when sold, not in batches'; END IF;
  wh := COALESCE(p.default_location_id, (SELECT w.id FROM public.warehouses w WHERE w.business_id = p.business_id AND COALESCE(w.is_active, true) ORDER BY w.is_default DESC, w.created_at LIMIT 1));
  FOR it IN
    SELECT bc.component_product_id AS pid, bc.variant_id AS vid, c.name, c.unit,
           bc.quantity * (1 + bc.waste_percent / 100) / p.output_quantity AS per_unit,
           COALESCE((SELECT SUM(ib.quantity) FROM public.inventory_balances ib
                      WHERE ib.product_id = bc.component_product_id AND ib.variant_id IS NOT DISTINCT FROM bc.variant_id
                        AND ib.warehouse_id IS NOT DISTINCT FROM wh), 0) AS on_hand
      FROM public.bundle_components bc JOIN public.products c ON c.id = bc.component_product_id
     WHERE bc.bundle_product_id = p.id
  LOOP
    n := n + 1; need := ROUND(it.per_unit * _quantity, 4);
    IF it.on_hand < need THEN RAISE EXCEPTION 'Not enough %: short by % %', it.name, ROUND(need - it.on_hand, 4), COALESCE(it.unit, ''); END IF;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'This item has no components'; END IF;
  FOR it IN
    SELECT bc.component_product_id AS pid, bc.variant_id AS vid, c.unit,
           bc.quantity * (1 + bc.waste_percent / 100) / p.output_quantity AS per_unit,
           COALESCE(NULLIF(b.average_cost, 0), NULLIF(v.cost_price, 0), CASE WHEN bc.variant_id IS NULL THEN COALESCE(NULLIF(c.average_cost, 0), c.cost_price) END, 0) AS cost
      FROM public.bundle_components bc JOIN public.products c ON c.id = bc.component_product_id
      LEFT JOIN public.product_variants v ON v.id = bc.variant_id
      LEFT JOIN public.inventory_balances b ON b.product_id = c.id AND b.variant_id IS NOT DISTINCT FROM bc.variant_id AND b.warehouse_id IS NOT DISTINCT FROM wh
     WHERE bc.bundle_product_id = p.id
  LOOP
    need := ROUND(it.per_unit * _quantity, 4);
    INSERT INTO public.inventory_movements (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit, unit_cost, total_cost, reference, reference_type, reference_id, movement_date, reason, notes, created_by)
    VALUES (p.business_id, it.pid, it.vid, wh, 'consumption', need, need, it.unit, it.cost, it.cost * need, p.name, 'production', p.id, CURRENT_DATE, 'Production - consumed', 'Used to make ' || p.name, auth.uid());
    cost_total := cost_total + it.cost * need;
  END LOOP;
  cost_total := cost_total + (p.labor_hours * p.labor_rate / p.output_quantity + p.overhead_per_unit) * _quantity;
  INSERT INTO public.inventory_movements (business_id, product_id, warehouse_id, type, quantity, base_quantity, unit, unit_cost, total_cost, reference, reference_type, reference_id, movement_date, reason, notes, created_by)
  VALUES (p.business_id, p.id, wh, 'production', _quantity, _quantity, p.unit, ROUND(cost_total / _quantity, 4), cost_total, p.name, 'production', p.id, CURRENT_DATE, 'Production', 'Batch made', auth.uid());
  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (p.business_id, auth.uid(), 'production_run', 'inventory', p.name, jsonb_build_object('quantity', _quantity, 'cost', cost_total));
  RETURN _quantity;
END $$;
REVOKE EXECUTE ON FUNCTION public.produce_made_from(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.produce_made_from(uuid, numeric) TO authenticated, service_role;
-- <<< END drizzle/migrations/0020_produce_made_from.sql

-- >>> BEGIN drizzle/migrations/0021_addon_groups.sql
CREATE TABLE IF NOT EXISTS public.addon_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  rule text NOT NULL DEFAULT 'pick1_optional' CHECK (rule IN ('pick1_required','pick1_optional','pick_any')),
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.addon_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES public.addon_groups(id) ON DELETE CASCADE,
  name text NOT NULL,
  extra_price numeric NOT NULL DEFAULT 0 CHECK (extra_price >= 0),
  kitchen_note text,
  sort integer NOT NULL DEFAULT 0,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.addon_option_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  option_id uuid NOT NULL REFERENCES public.addon_options(id) ON DELETE CASCADE,
  component_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  quantity numeric NOT NULL CHECK (quantity > 0),
  entered_quantity numeric,
  entered_unit text
);
CREATE TABLE IF NOT EXISTS public.product_addon_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES public.addon_groups(id) ON DELETE CASCADE,
  sort integer NOT NULL DEFAULT 0,
  UNIQUE (product_id, group_id)
);
CREATE TABLE IF NOT EXISTS public.sale_item_addons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  sale_item_id uuid NOT NULL REFERENCES public.sale_items(id) ON DELETE CASCADE,
  option_id uuid REFERENCES public.addon_options(id) ON DELETE SET NULL,
  group_name text NOT NULL,
  option_name text NOT NULL,
  extra_price numeric NOT NULL DEFAULT 0,
  extra_cost numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.addon_groups, public.addon_options, public.addon_option_components, public.product_addon_groups, public.sale_item_addons TO authenticated;
GRANT ALL ON public.addon_groups, public.addon_options, public.addon_option_components, public.product_addon_groups, public.sale_item_addons TO service_role;

ALTER TABLE public.addon_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addon_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addon_option_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_addon_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_item_addons ENABLE ROW LEVEL SECURITY;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['addon_groups','addon_options','addon_option_components','product_addon_groups','sale_item_addons'] LOOP
    EXECUTE format('CREATE POLICY "%1$s members read" ON public.%1$I FOR SELECT TO authenticated USING (public.is_business_member(business_id))', t);
    EXECUTE format('CREATE POLICY "%1$s writers insert" ON public.%1$I FOR INSERT TO authenticated WITH CHECK (public.can_write_business(business_id))', t);
    EXECUTE format('CREATE POLICY "%1$s writers update" ON public.%1$I FOR UPDATE TO authenticated USING (public.can_write_business(business_id)) WITH CHECK (public.can_write_business(business_id))', t);
  END LOOP;
END $$;
-- Groups/options are archived, never deleted once used; components and links can be replaced.
CREATE POLICY "addon_option_components writers delete" ON public.addon_option_components FOR DELETE TO authenticated USING (public.can_write_business(business_id));
CREATE POLICY "product_addon_groups writers delete" ON public.product_addon_groups FOR DELETE TO authenticated USING (public.can_write_business(business_id));
CREATE POLICY "addon_options writers delete unused" ON public.addon_options FOR DELETE TO authenticated
  USING (public.can_write_business(business_id) AND NOT EXISTS (SELECT 1 FROM public.sale_item_addons s WHERE s.option_id = addon_options.id));

CREATE OR REPLACE FUNCTION public.guard_addon_identity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_TABLE_NAME = 'addon_options' THEN
    IF NOT EXISTS (SELECT 1 FROM public.addon_groups g WHERE g.id = NEW.group_id AND g.business_id = NEW.business_id) THEN RAISE EXCEPTION 'Group must belong to this business'; END IF;
  ELSIF TG_TABLE_NAME = 'addon_option_components' THEN
    IF NOT EXISTS (SELECT 1 FROM public.addon_options o WHERE o.id = NEW.option_id AND o.business_id = NEW.business_id) THEN RAISE EXCEPTION 'Option must belong to this business'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id = NEW.component_product_id AND p.business_id = NEW.business_id AND p.item_type <> 'service') THEN RAISE EXCEPTION 'Ingredient must be an item in this business'; END IF;
    IF NEW.variant_id IS NULL AND EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = NEW.component_product_id AND COALESCE(v.status,'active') <> 'archived') THEN RAISE EXCEPTION 'Choose a variant'; END IF;
    IF NEW.variant_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.product_variants v WHERE v.id = NEW.variant_id AND v.product_id = NEW.component_product_id) THEN RAISE EXCEPTION 'Variant does not belong to that item'; END IF;
  ELSIF TG_TABLE_NAME = 'product_addon_groups' THEN
    IF NOT EXISTS (SELECT 1 FROM public.addon_groups g WHERE g.id = NEW.group_id AND g.business_id = NEW.business_id)
       OR NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id = NEW.product_id AND p.business_id = NEW.business_id) THEN RAISE EXCEPTION 'Item and group must belong to this business'; END IF;
  ELSIF TG_TABLE_NAME = 'sale_item_addons' THEN
    IF NOT EXISTS (SELECT 1 FROM public.sale_items si JOIN public.sales s ON s.id = si.sale_id
                    WHERE si.id = NEW.sale_item_id AND si.business_id = NEW.business_id AND NOT s.inventory_posted) THEN
      RAISE EXCEPTION 'Add-ons can only be added to an open sale line';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_addon_options_trg BEFORE INSERT OR UPDATE ON public.addon_options FOR EACH ROW EXECUTE FUNCTION public.guard_addon_identity();
CREATE TRIGGER guard_addon_components_trg BEFORE INSERT OR UPDATE ON public.addon_option_components FOR EACH ROW EXECUTE FUNCTION public.guard_addon_identity();
CREATE TRIGGER guard_product_addon_groups_trg BEFORE INSERT OR UPDATE ON public.product_addon_groups FOR EACH ROW EXECUTE FUNCTION public.guard_addon_identity();
CREATE TRIGGER guard_sale_item_addons_trg BEFORE INSERT OR UPDATE ON public.sale_item_addons FOR EACH ROW EXECUTE FUNCTION public.guard_addon_identity();
REVOKE EXECUTE ON FUNCTION public.guard_addon_identity() FROM PUBLIC, anon, authenticated;
-- <<< END drizzle/migrations/0021_addon_groups.sql

-- >>> BEGIN drizzle/migrations/0022_post_sale_addons.sql
CREATE OR REPLACE FUNCTION public.post_sale_addons()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE comp record; extra numeric := 0;
BEGIN
  IF NOT COALESCE((SELECT track_quantity FROM public.business_settings WHERE business_id = NEW.business_id), true) THEN RETURN NULL; END IF;
  -- Add-on ingredients deduct at the same moment as the base recipe (same transaction as complete_sale).
  FOR comp IN SELECT ac.component_product_id, ac.variant_id, ROUND(ac.quantity * si.quantity, 4) AS need, p.unit,
                     COALESCE(NULLIF(b.average_cost, 0), NULLIF(v.cost_price, 0),
                              CASE WHEN ac.variant_id IS NULL THEN COALESCE(NULLIF(p.average_cost, 0), p.cost_price) END, 0) AS component_cost
                FROM public.sale_item_addons sa
                JOIN public.sale_items si ON si.id = sa.sale_item_id AND si.sale_id = NEW.id
                JOIN public.addon_option_components ac ON ac.option_id = sa.option_id
                JOIN public.products p ON p.id = ac.component_product_id AND p.business_id = NEW.business_id
                LEFT JOIN public.product_variants v ON v.id = ac.variant_id
                LEFT JOIN public.inventory_balances b ON b.business_id = NEW.business_id AND b.product_id = p.id
                  AND b.variant_id IS NOT DISTINCT FROM ac.variant_id AND b.warehouse_id IS NOT DISTINCT FROM NEW.location_id LOOP
    INSERT INTO public.inventory_movements
      (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit, unit_cost, total_cost,
       reference, reference_type, reference_id, movement_date, notes, created_by)
    VALUES (NEW.business_id, comp.component_product_id, comp.variant_id, NEW.location_id, 'consumption',
            comp.need, comp.need, comp.unit, comp.component_cost, comp.component_cost * comp.need,
            NEW.sale_number, 'sale', NEW.id, NEW.sale_date, 'Add-on for ' || NEW.sale_number, COALESCE(NEW.created_by, auth.uid()));
    extra := extra + comp.component_cost * comp.need;
  END LOOP;
  IF extra > 0 THEN
    UPDATE public.sales SET cost_total = COALESCE(cost_total, 0) + extra WHERE id = NEW.id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER post_sale_addons_trg AFTER UPDATE OF inventory_posted ON public.sales
  FOR EACH ROW WHEN (NEW.inventory_posted AND NOT COALESCE(OLD.inventory_posted, false))
  EXECUTE FUNCTION public.post_sale_addons();
REVOKE EXECUTE ON FUNCTION public.post_sale_addons() FROM PUBLIC, anon, authenticated;
-- <<< END drizzle/migrations/0022_post_sale_addons.sql

-- >>> BEGIN drizzle/migrations/0023_cost_fields_wastage.sql
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS registered_cost numeric,
  ADD COLUMN IF NOT EXISTS last_purchase_cost numeric,
  ADD COLUMN IF NOT EXISTS last_purchase_date timestamptz;
ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS registered_cost numeric,
  ADD COLUMN IF NOT EXISTS last_purchase_cost numeric,
  ADD COLUMN IF NOT EXISTS last_purchase_date timestamptz;
UPDATE public.products SET registered_cost = cost_price WHERE registered_cost IS NULL;
UPDATE public.product_variants SET registered_cost = cost_price WHERE registered_cost IS NULL;

CREATE OR REPLACE FUNCTION public.set_registered_cost()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.registered_cost IS NULL THEN NEW.registered_cost := COALESCE(NEW.cost_price, 0); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS set_registered_cost_trg ON public.products;
CREATE TRIGGER set_registered_cost_trg BEFORE INSERT ON public.products FOR EACH ROW EXECUTE FUNCTION public.set_registered_cost();
DROP TRIGGER IF EXISTS set_registered_cost_trg ON public.product_variants;
CREATE TRIGGER set_registered_cost_trg BEFORE INSERT ON public.product_variants FOR EACH ROW EXECUTE FUNCTION public.set_registered_cost();

CREATE OR REPLACE FUNCTION public.track_last_purchase()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.type = 'purchase' AND COALESCE(NEW.unit_cost, 0) > 0 THEN
    IF NEW.variant_id IS NOT NULL THEN
      UPDATE public.product_variants SET last_purchase_cost = NEW.unit_cost, last_purchase_date = NEW.created_at WHERE id = NEW.variant_id;
    ELSE
      UPDATE public.products SET last_purchase_cost = NEW.unit_cost, last_purchase_date = NEW.created_at WHERE id = NEW.product_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS track_last_purchase_trg ON public.inventory_movements;
CREATE TRIGGER track_last_purchase_trg AFTER INSERT ON public.inventory_movements FOR EACH ROW EXECUTE FUNCTION public.track_last_purchase();

UPDATE public.products p SET last_purchase_cost = m.unit_cost, last_purchase_date = m.created_at
FROM (SELECT DISTINCT ON (product_id) product_id, unit_cost, created_at FROM public.inventory_movements
      WHERE type='purchase' AND variant_id IS NULL AND unit_cost > 0 ORDER BY product_id, created_at DESC) m
WHERE p.id = m.product_id;
UPDATE public.product_variants v SET last_purchase_cost = m.unit_cost, last_purchase_date = m.created_at
FROM (SELECT DISTINCT ON (variant_id) variant_id, unit_cost, created_at FROM public.inventory_movements
      WHERE type='purchase' AND variant_id IS NOT NULL AND unit_cost > 0 ORDER BY variant_id, created_at DESC) m
WHERE v.id = m.variant_id;

CREATE TABLE IF NOT EXISTS public.wastage_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id),
  variant_id uuid REFERENCES public.product_variants(id),
  warehouse_id uuid REFERENCES public.warehouses(id),
  quantity numeric NOT NULL CHECK (quantity > 0),
  unit_cost numeric NOT NULL DEFAULT 0,
  total_cost numeric NOT NULL DEFAULT 0,
  reason text NOT NULL,
  note text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.wastage_entries TO authenticated;
GRANT ALL ON public.wastage_entries TO service_role;
ALTER TABLE public.wastage_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read wastage" ON public.wastage_entries FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE OR REPLACE FUNCTION public.record_wastage(
  _product_id uuid, _variant_id uuid, _quantity numeric, _reason text, _note text DEFAULT NULL, _warehouse_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  p record; biz uuid; unit_c numeric := 0; c record; entry uuid; comp_cost numeric; q numeric;
BEGIN
  IF COALESCE(_quantity,0) <= 0 THEN RAISE EXCEPTION 'Enter a quantity above zero'; END IF;
  IF COALESCE(trim(_reason),'') = '' THEN RAISE EXCEPTION 'Choose a reason'; END IF;
  SELECT * INTO p FROM public.products WHERE id = _product_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Item not found'; END IF;
  biz := p.business_id;
  IF NOT public.is_business_member(biz) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF _variant_id IS NULL AND EXISTS (SELECT 1 FROM public.product_variants WHERE product_id = _product_id) THEN
    RAISE EXCEPTION 'Choose a variant';
  END IF;

  IF p.consumption_mode = 'on_sale' AND EXISTS (SELECT 1 FROM public.bundle_components WHERE bundle_product_id = _product_id) THEN
    FOR c IN SELECT * FROM public.bundle_components WHERE bundle_product_id = _product_id LOOP
      SELECT COALESCE(NULLIF(b.average_cost,0), NULLIF(v.cost_price,0), NULLIF(cp.cost_price,0), cp.average_cost, 0) INTO comp_cost
        FROM public.products cp
        LEFT JOIN public.product_variants v ON v.id = c.variant_id
        LEFT JOIN public.inventory_balances b ON b.product_id = cp.id AND b.variant_id IS NOT DISTINCT FROM c.variant_id
          AND b.warehouse_id IS NOT DISTINCT FROM _warehouse_id
        WHERE cp.id = c.component_product_id LIMIT 1;
      q := round(c.quantity * (1 + COALESCE(c.waste_percent,0)/100) * _quantity, 4);
      INSERT INTO public.inventory_movements (business_id, product_id, variant_id, warehouse_id, type, quantity, unit_cost, total_cost, reason, reference_type, notes, created_by)
      VALUES (biz, c.component_product_id, c.variant_id, _warehouse_id, 'waste', q, comp_cost, round(q * comp_cost, 2), _reason, 'wastage', 'Wasted: ' || p.name, auth.uid());
      unit_c := unit_c + c.quantity * (1 + COALESCE(c.waste_percent,0)/100) * comp_cost;
    END LOOP;
  ELSE
    SELECT COALESCE(NULLIF(b.average_cost,0), NULLIF(v.cost_price,0), NULLIF(p.cost_price,0), p.average_cost, 0) INTO unit_c
      FROM (SELECT 1) x
      LEFT JOIN public.product_variants v ON v.id = _variant_id
      LEFT JOIN public.inventory_balances b ON b.product_id = _product_id AND b.variant_id IS NOT DISTINCT FROM _variant_id
        AND b.warehouse_id IS NOT DISTINCT FROM _warehouse_id;
    INSERT INTO public.inventory_movements (business_id, product_id, variant_id, warehouse_id, type, quantity, unit_cost, total_cost, reason, reference_type, notes, created_by)
    VALUES (biz, _product_id, _variant_id, _warehouse_id, 'waste', _quantity, unit_c, round(_quantity*unit_c,2), _reason, 'wastage', _note, auth.uid());
  END IF;

  INSERT INTO public.wastage_entries (business_id, product_id, variant_id, warehouse_id, quantity, unit_cost, total_cost, reason, note)
  VALUES (biz, _product_id, _variant_id, _warehouse_id, _quantity, round(unit_c,4), round(unit_c*_quantity,2), _reason, _note)
  RETURNING id INTO entry;

  IF round(unit_c*_quantity,2) > 0 THEN
    INSERT INTO public.expenses (business_id, category, description, amount, status)
    VALUES (biz, 'wastage', 'Wastage: ' || p.name || ' (' || _reason || ')', round(unit_c*_quantity,2), 'approved');
  END IF;
  RETURN entry;
END $$;
REVOKE ALL ON FUNCTION public.record_wastage(uuid,uuid,numeric,text,text,uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.record_wastage(uuid,uuid,numeric,text,text,uuid) TO authenticated;
-- <<< END drizzle/migrations/0023_cost_fields_wastage.sql

-- >>> BEGIN drizzle/migrations/0024_last_purchase_costing.sql
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_costing_method_chk;
ALTER TABLE public.products ADD CONSTRAINT products_costing_method_chk CHECK (costing_method IS NULL OR costing_method IN ('weighted_average','fifo','lifo','standard','last_purchase'));
CREATE OR REPLACE FUNCTION public.complete_sale(_sale_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  s public.sales%ROWTYPE;
  bs public.business_settings%ROWTYPE;
  it record; comp record;
  cost numeric; total_cogs numeric := 0; outstanding numeric; need numeric;
  cust public.customers%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Sale not found'; END IF;
  IF NOT public.can_write_business(s.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF s.inventory_posted THEN RAISE EXCEPTION 'This sale was already completed'; END IF;
  IF s.status = 'voided' OR s.status = 'cancelled' THEN RAISE EXCEPTION 'Cannot complete a % sale', s.status; END IF;
  IF s.total < 0 THEN RAISE EXCEPTION 'Sale total cannot be negative'; END IF;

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

  FOR it IN SELECT si.*, p.has_bom, p.inventory_model, p.average_cost, p.standard_cost, p.cost_price,
                   v.cost_price AS variant_cost, p.item_type AS item_type,
                   p.costing_method AS item_costing, p.last_purchase_cost AS p_lpc, v.last_purchase_cost AS v_lpc,
                   p.consumption_mode, p.output_quantity,
                   EXISTS (SELECT 1 FROM public.bundle_components bc WHERE bc.bundle_product_id = p.id AND bc.business_id = s.business_id) AS has_components
              FROM public.sale_items si JOIN public.products p ON p.id = si.product_id
              LEFT JOIN public.product_variants v ON v.id = si.variant_id
             WHERE si.sale_id = _sale_id LOOP

    IF it.item_type = 'bundle' AND NOT it.has_components THEN
      RAISE EXCEPTION 'Bundle has no components';
    END IF;

    IF it.has_components AND it.consumption_mode = 'on_sale' THEN
      IF COALESCE(bs.track_quantity, true) THEN
        FOR comp IN SELECT bc.component_product_id, bc.variant_id, bc.quantity, bc.waste_percent, p.unit,
                           COALESCE(NULLIF(b.average_cost, 0), NULLIF(v.cost_price, 0),
                                    CASE WHEN bc.variant_id IS NULL THEN COALESCE(NULLIF(p.average_cost, 0), p.cost_price) END, 0) AS component_cost
                      FROM public.bundle_components bc
                      JOIN public.products p ON p.id = bc.component_product_id AND p.business_id = s.business_id
                      LEFT JOIN public.product_variants v ON v.id = bc.variant_id
                      LEFT JOIN public.inventory_balances b ON b.business_id = s.business_id
                        AND b.product_id = p.id AND b.variant_id IS NOT DISTINCT FROM bc.variant_id
                        AND b.warehouse_id IS NOT DISTINCT FROM s.location_id
                     WHERE bc.bundle_product_id = it.product_id AND bc.business_id = s.business_id LOOP
          need := ROUND(comp.quantity * (1 + comp.waste_percent / 100) / NULLIF(it.output_quantity, 0) * it.quantity, 4);
          INSERT INTO public.inventory_movements
            (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit, unit_cost, total_cost,
             reference, reference_type, reference_id, movement_date, notes, created_by)
          VALUES (s.business_id, comp.component_product_id, comp.variant_id, s.location_id, 'consumption',
                  need, need, comp.unit, comp.component_cost, comp.component_cost * need,
                  s.sale_number, 'sale', s.id, s.sale_date,
                  'Component for ' || s.sale_number, COALESCE(s.created_by, auth.uid()));
          total_cogs := total_cogs + comp.component_cost * need;
        END LOOP;
      END IF;
      CONTINUE;
    END IF;
    CONTINUE WHEN it.inventory_model IN ('service','non_stock','digital');
    IF NOT COALESCE(bs.track_quantity, true) THEN CONTINUE; END IF;

    IF it.has_bom AND COALESCE(bs.sales_bom_mode, 'finished_good') = 'consume_components' THEN
      FOR comp IN SELECT bi.component_id, bi.quantity
                    FROM public.bill_of_materials b JOIN public.bom_items bi ON bi.bom_id = b.id
                   WHERE b.product_id = it.product_id AND b.business_id = s.business_id LIMIT 200 LOOP
        SELECT COALESCE(average_cost, cost_price, 0) INTO cost FROM public.products WHERE id = comp.component_id;
        INSERT INTO public.inventory_movements
          (business_id, product_id, warehouse_id, type, quantity, base_quantity, unit_cost, total_cost,
           reference, reference_type, reference_id, movement_date, notes, created_by)
        VALUES (s.business_id, comp.component_id, s.location_id, 'consumption',
                comp.quantity * it.quantity, comp.quantity * it.quantity, cost,
                cost * comp.quantity * it.quantity, s.sale_number, 'sale', s.id, s.sale_date,
                'Recipe consumption for ' || s.sale_number, COALESCE(s.created_by, auth.uid()));
        total_cogs := total_cogs + (cost * comp.quantity * it.quantity);
      END LOOP;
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
      SELECT COALESCE(b.average_cost, 0) INTO cost FROM public.inventory_balances b
       WHERE b.business_id = s.business_id AND b.product_id = it.product_id
         AND b.variant_id IS NOT DISTINCT FROM it.variant_id
         AND b.warehouse_id IS NOT DISTINCT FROM s.location_id;
      cost := CASE WHEN it.variant_id IS NOT NULL
                   THEN COALESCE(NULLIF(cost, 0), it.variant_cost, 0)
                   ELSE COALESCE(NULLIF(cost, 0), it.average_cost, it.cost_price, 0) END;
    END IF;

    INSERT INTO public.inventory_movements
      (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit,
       unit_cost, total_cost, reference, reference_type, reference_id, movement_date, notes, created_by)
    VALUES (s.business_id, it.product_id, it.variant_id, s.location_id, 'sale',
            it.quantity, it.quantity, it.unit, cost, cost * it.quantity,
            s.sale_number, 'sale', s.id, s.sale_date, 'Sale ' || s.sale_number,
            COALESCE(s.created_by, auth.uid()));
  END LOOP;

  SELECT COALESCE(SUM(COALESCE(total_cost, unit_cost * quantity)), 0) INTO cost
    FROM public.inventory_movements WHERE reference_id = s.id AND reference_type = 'sale';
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
    FROM public.sale_payments WHERE sale_id = s.id AND method = 'cash' AND NOT is_refund
   HAVING SUM(amount) > 0;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (s.business_id, auth.uid(), 'sale_completed', 'sales', s.sale_number,
          jsonb_build_object('total', s.total, 'cogs', total_cogs, 'location', s.location_id));
END; $function$;
-- <<< END drizzle/migrations/0024_last_purchase_costing.sql

-- >>> BEGIN drizzle/migrations/0025_compliance_financial_foundation.sql
-- 1. Business compliance (1:1 with businesses)
CREATE TABLE IF NOT EXISTS public.business_compliance (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  jurisdiction text NOT NULL DEFAULT 'PH',
  legal_name text, trade_name text, tin text, rdo_code text, business_address text,
  pos_accreditation_no text, pos_ptu_no text, machine_id_no text,
  is_vat_registered boolean NOT NULL DEFAULT false,
  vat_registration_type text NOT NULL DEFAULT 'non_vat' CHECK (vat_registration_type IN ('non_vat','vat','vat_exempt')),
  base_currency text NOT NULL DEFAULT 'PHP',
  timezone text NOT NULL DEFAULT 'Asia/Manila',
  last_grand_total numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.business_compliance TO authenticated;
GRANT ALL ON public.business_compliance TO service_role;
ALTER TABLE public.business_compliance ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read compliance" ON public.business_compliance FOR SELECT TO authenticated USING (public.is_business_member(business_id));
CREATE POLICY "admins insert compliance" ON public.business_compliance FOR INSERT TO authenticated WITH CHECK (public.is_business_admin(business_id));
CREATE POLICY "admins update compliance" ON public.business_compliance FOR UPDATE TO authenticated USING (public.is_business_admin(business_id)) WITH CHECK (public.is_business_admin(business_id));
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.business_compliance FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.business_compliance (business_id, legal_name, trade_name, business_address, base_currency, timezone, jurisdiction)
SELECT b.id, b.name, b.name, b.address, COALESCE(NULLIF(b.currency,''),'PHP'), COALESCE(NULLIF(b.timezone,''),'Asia/Manila'),
       CASE WHEN b.country IS NULL OR b.country ILIKE 'ph%' THEN 'PH' ELSE upper(left(b.country,2)) END
FROM public.businesses b ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.ensure_business_compliance() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  INSERT INTO public.business_compliance (business_id, legal_name, trade_name, business_address, base_currency, timezone)
  VALUES (NEW.id, NEW.name, NEW.name, NEW.address, COALESCE(NULLIF(NEW.currency,''),'PHP'), COALESCE(NULLIF(NEW.timezone,''),'Asia/Manila'))
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER ensure_business_compliance_trg AFTER INSERT ON public.businesses FOR EACH ROW EXECUTE FUNCTION public.ensure_business_compliance();

-- 2. Internal audit helper (not callable by clients)
CREATE OR REPLACE FUNCTION public._audit(_business_id uuid, _action text, _module text, _record_id text, _old jsonb, _new jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  INSERT INTO public.audit_logs (business_id, action, module, record_id, old_value, new_value)
  VALUES (_business_id, _action, _module, _record_id, _old, _new);
END $$;
REVOKE ALL ON FUNCTION public._audit(uuid,text,text,text,jsonb,jsonb) FROM PUBLIC, anon, authenticated;

-- 3. Snapshot / compliance columns
ALTER TABLE public.sale_items ADD COLUMN IF NOT EXISTS variant_label text, ADD COLUMN IF NOT EXISTS tax_type text CHECK (tax_type IN ('VAT','VAT_EXEMPT','ZERO_RATED'));
ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS customer_name_snapshot text, ADD COLUMN IF NOT EXISTS customer_tin_snapshot text,
  ADD COLUMN IF NOT EXISTS vatable_amount numeric NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS vat_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS vat_exempt_amount numeric NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS zero_rated_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS non_vat_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS grand_total_before numeric, ADD COLUMN IF NOT EXISTS grand_total_after numeric,
  ADD COLUMN IF NOT EXISTS void_reason text, ADD COLUMN IF NOT EXISTS voided_by uuid;
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS document_status text NOT NULL DEFAULT 'issued' CHECK (document_status IN ('issued','void')),
  ADD COLUMN IF NOT EXISTS parent_invoice_id uuid REFERENCES public.invoices(id),
  ADD COLUMN IF NOT EXISTS customer_name_snapshot text, ADD COLUMN IF NOT EXISTS customer_tin_snapshot text,
  ADD COLUMN IF NOT EXISTS gross_amount numeric, ADD COLUMN IF NOT EXISTS taxable_amount numeric,
  ADD COLUMN IF NOT EXISTS vat_amount numeric NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS vat_exempt_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS zero_rated_amount numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS voided_at timestamptz, ADD COLUMN IF NOT EXISTS void_reason text;
ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS balance numeric GENERATED ALWAYS AS (GREATEST(COALESCE(total,0) - COALESCE(paid,0), 0)) STORED;

-- 4. Server-side numbering
CREATE UNIQUE INDEX IF NOT EXISTS invoices_number_unique ON public.invoices (business_id, invoice_number);
CREATE OR REPLACE FUNCTION public._next_doc(_business_id uuid, _prefix text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE y int := EXTRACT(YEAR FROM now())::int; n int;
BEGIN
  INSERT INTO public.doc_sequences (business_id, prefix, year, last_number) VALUES (_business_id, _prefix, y, 1)
  ON CONFLICT (business_id, prefix, year) DO UPDATE SET last_number = public.doc_sequences.last_number + 1
  RETURNING last_number INTO n;
  RETURN _prefix || '-' || y || '-' || LPAD(n::text, 6, '0');
END $$;
REVOKE ALL ON FUNCTION public._next_doc(uuid,text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.assign_sale_number() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.sale_number IS NULL OR btrim(NEW.sale_number) = '' OR NEW.sale_number ~ '^SO-\d{1,6}$' THEN
    NEW.sale_number := public._next_doc(NEW.business_id, 'SO');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER assign_sale_number_trg BEFORE INSERT ON public.sales FOR EACH ROW EXECUTE FUNCTION public.assign_sale_number();

CREATE OR REPLACE FUNCTION public.assign_invoice_number() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c record;
BEGIN
  NEW.invoice_number := public._next_doc(NEW.business_id, 'INV');
  IF NEW.customer_id IS NOT NULL THEN
    SELECT name, tax_id INTO c FROM public.customers WHERE id = NEW.customer_id AND business_id = NEW.business_id;
    NEW.customer_name_snapshot := COALESCE(NEW.customer_name_snapshot, c.name);
    NEW.customer_tin_snapshot := COALESCE(NEW.customer_tin_snapshot, c.tax_id);
  END IF;
  NEW.gross_amount := COALESCE(NEW.gross_amount, NEW.subtotal);
  NEW.taxable_amount := COALESCE(NEW.taxable_amount, COALESCE(NEW.subtotal,0) - COALESCE(NEW.discount,0));
  IF NEW.sale_id IS NOT NULL THEN
    SELECT vat_amount, vat_exempt_amount, zero_rated_amount INTO c FROM public.sales WHERE id = NEW.sale_id;
    NEW.vat_amount := COALESCE(c.vat_amount, 0); NEW.vat_exempt_amount := COALESCE(c.vat_exempt_amount,0); NEW.zero_rated_amount := COALESCE(c.zero_rated_amount,0);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER assign_invoice_number_trg BEFORE INSERT ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.assign_invoice_number();

-- 5. Posting snapshot (before) + tax/audit (after)
CREATE OR REPLACE FUNCTION public.snapshot_sale_on_post() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE comp public.business_compliance%ROWTYPE; c record; base numeric; ex numeric; zr numeric;
BEGIN
  IF NEW.inventory_posted AND NOT COALESCE(OLD.inventory_posted,false) THEN
    INSERT INTO public.business_compliance (business_id) VALUES (NEW.business_id) ON CONFLICT DO NOTHING;
    SELECT * INTO comp FROM public.business_compliance WHERE business_id = NEW.business_id FOR UPDATE;
    IF NEW.customer_id IS NOT NULL THEN
      SELECT name, tax_id INTO c FROM public.customers WHERE id = NEW.customer_id;
      NEW.customer_name_snapshot := c.name; NEW.customer_tin_snapshot := c.tax_id;
    END IF;
    base := GREATEST(COALESCE(NEW.subtotal,0) - COALESCE(NEW.discount,0), 0);
    IF comp.is_vat_registered THEN
      SELECT COALESCE(SUM(CASE WHEN tax_type='VAT_EXEMPT' OR (tax_type IS NULL AND COALESCE(tax_rate,0)=0) THEN quantity*unit_price - COALESCE(discount,0) END),0),
             COALESCE(SUM(CASE WHEN tax_type='ZERO_RATED' THEN quantity*unit_price - COALESCE(discount,0) END),0)
        INTO ex, zr FROM public.sale_items WHERE sale_id = NEW.id;
      NEW.vat_exempt_amount := LEAST(ex, base); NEW.zero_rated_amount := LEAST(zr, base - NEW.vat_exempt_amount);
      NEW.vatable_amount := GREATEST(base - NEW.vat_exempt_amount - NEW.zero_rated_amount, 0);
      NEW.vat_amount := COALESCE(NEW.tax,0); NEW.non_vat_amount := 0;
    ELSE
      NEW.vatable_amount := 0; NEW.vat_amount := 0; NEW.vat_exempt_amount := 0; NEW.zero_rated_amount := 0;
      NEW.non_vat_amount := base;
    END IF;
    NEW.grand_total_before := comp.last_grand_total;
    NEW.grand_total_after := comp.last_grand_total + COALESCE(NEW.total,0);
    UPDATE public.business_compliance SET last_grand_total = NEW.grand_total_after WHERE business_id = NEW.business_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER a_snapshot_sale_on_post BEFORE UPDATE OF inventory_posted ON public.sales FOR EACH ROW EXECUTE FUNCTION public.snapshot_sale_on_post();

-- 6. Tax transactions + withholding
CREATE TABLE IF NOT EXISTS public.tax_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  source_type text NOT NULL, source_id uuid, reference text,
  tax_type text NOT NULL CHECK (tax_type IN ('VAT','VAT_EXEMPT','ZERO_RATED','WITHHOLDING')),
  direction text NOT NULL DEFAULT 'output' CHECK (direction IN ('output','input','withheld_by_customer','withheld_from_supplier')),
  taxable_amount numeric NOT NULL DEFAULT 0, rate numeric NOT NULL DEFAULT 0, tax_amount numeric NOT NULL DEFAULT 0,
  counterparty_name text, counterparty_tin text, txn_date date NOT NULL DEFAULT CURRENT_DATE,
  created_by uuid DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tax_transactions_biz_date ON public.tax_transactions (business_id, txn_date);
GRANT SELECT ON public.tax_transactions TO authenticated;
GRANT ALL ON public.tax_transactions TO service_role;
ALTER TABLE public.tax_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read tax txns" ON public.tax_transactions FOR SELECT TO authenticated USING (public.is_business_member(business_id));

CREATE TABLE IF NOT EXISTS public.withholding_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  direction text NOT NULL DEFAULT 'received' CHECK (direction IN ('received','issued')),
  payer_name text NOT NULL, payer_tin text, payer_address text,
  payee_name text NOT NULL, payee_tin text, payee_address text,
  atc text NOT NULL, income_description text,
  taxable_amount numeric NOT NULL CHECK (taxable_amount >= 0),
  rate numeric NOT NULL CHECK (rate >= 0 AND rate <= 100),
  withholding_amount numeric NOT NULL CHECK (withholding_amount >= 0),
  period_from date NOT NULL, period_to date NOT NULL,
  certificate_number text, reference_type text, reference_id uuid, reference text,
  form_code text NOT NULL DEFAULT 'PH-2307',
  status text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded','void')),
  created_by uuid DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS withholding_certs_biz ON public.withholding_certificates (business_id, period_to);
GRANT SELECT, INSERT, UPDATE ON public.withholding_certificates TO authenticated;
GRANT ALL ON public.withholding_certificates TO service_role;
ALTER TABLE public.withholding_certificates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read wht" ON public.withholding_certificates FOR SELECT TO authenticated USING (public.is_business_member(business_id));
CREATE POLICY "writers add wht" ON public.withholding_certificates FOR INSERT TO authenticated WITH CHECK (public.can_write_business(business_id));
CREATE POLICY "admins void wht" ON public.withholding_certificates FOR UPDATE TO authenticated USING (public.is_business_admin(business_id)) WITH CHECK (public.is_business_admin(business_id));

CREATE OR REPLACE FUNCTION public.withholding_to_tax_txn() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'void' THEN RAISE EXCEPTION 'A voided certificate cannot be changed'; END IF;
    IF NEW.status <> 'void' AND (NEW.taxable_amount, NEW.rate, NEW.withholding_amount, NEW.atc, NEW.payer_tin, NEW.payee_tin)
       IS DISTINCT FROM (OLD.taxable_amount, OLD.rate, OLD.withholding_amount, OLD.atc, OLD.payer_tin, OLD.payee_tin) THEN
      RAISE EXCEPTION 'Recorded certificates cannot be edited. Void it and record a new one.';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' OR (NEW.status = 'void' AND OLD.status <> 'void') THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, direction, taxable_amount, rate, tax_amount, counterparty_name, counterparty_tin, txn_date)
    VALUES (NEW.business_id, 'withholding_certificate', NEW.id, COALESCE(NEW.certificate_number, NEW.reference), 'WITHHOLDING',
            CASE WHEN NEW.direction='received' THEN 'withheld_by_customer' ELSE 'withheld_from_supplier' END,
            CASE WHEN TG_OP='INSERT' THEN NEW.taxable_amount ELSE -NEW.taxable_amount END, NEW.rate,
            CASE WHEN TG_OP='INSERT' THEN NEW.withholding_amount ELSE -NEW.withholding_amount END,
            CASE WHEN NEW.direction='received' THEN NEW.payer_name ELSE NEW.payee_name END,
            CASE WHEN NEW.direction='received' THEN NEW.payer_tin ELSE NEW.payee_tin END, NEW.period_to);
    PERFORM public._audit(NEW.business_id, CASE WHEN TG_OP='INSERT' THEN 'CREATE' ELSE 'VOID' END, 'withholding', NEW.id::text, NULL, to_jsonb(NEW));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER withholding_to_tax_txn_trg AFTER INSERT OR UPDATE ON public.withholding_certificates FOR EACH ROW EXECUTE FUNCTION public.withholding_to_tax_txn();
CREATE OR REPLACE FUNCTION public.block_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% records cannot be deleted. Use void instead.', TG_TABLE_NAME; END $$;
CREATE TRIGGER withholding_no_delete BEFORE DELETE ON public.withholding_certificates FOR EACH ROW EXECUTE FUNCTION public.block_delete();
CREATE TRIGGER tax_txn_no_change BEFORE UPDATE OR DELETE ON public.tax_transactions FOR EACH ROW EXECUTE FUNCTION public.block_delete();

CREATE OR REPLACE FUNCTION public.after_sale_posted() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE rate numeric;
BEGIN
  PERFORM set_config('app.fin_bypass','on',true);
  -- record actual movement COGS on each line (FIFO/AVCO resolved by the movement engine)
  UPDATE public.sale_items si SET unit_cost = ROUND(m.cost / NULLIF(si.quantity,0), 4)
    FROM (SELECT product_id, variant_id, SUM(COALESCE(total_cost, unit_cost*quantity)) cost
            FROM public.inventory_movements WHERE reference_type='sale' AND reference_id=NEW.id AND type='sale'
           GROUP BY 1,2) m
   WHERE si.sale_id = NEW.id AND si.product_id = m.product_id AND si.variant_id IS NOT DISTINCT FROM m.variant_id
     AND (SELECT count(*) FROM public.sale_items x WHERE x.sale_id=NEW.id AND x.product_id=si.product_id AND x.variant_id IS NOT DISTINCT FROM si.variant_id) = 1;
  -- variant label snapshot
  UPDATE public.sale_items si SET variant_label = COALESCE(si.variant_label, v.name)
    FROM public.product_variants v WHERE si.sale_id = NEW.id AND v.id = si.variant_id;
  PERFORM set_config('app.fin_bypass','off',true);
  rate := CASE WHEN NEW.vatable_amount > 0 THEN ROUND(NEW.vat_amount / NEW.vatable_amount * 100, 2) ELSE 0 END;
  IF NEW.vatable_amount > 0 OR NEW.vat_amount > 0 THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, taxable_amount, rate, tax_amount, counterparty_name, counterparty_tin, txn_date)
    VALUES (NEW.business_id, 'sale', NEW.id, NEW.sale_number, 'VAT', NEW.vatable_amount, rate, NEW.vat_amount, NEW.customer_name_snapshot, NEW.customer_tin_snapshot, NEW.sale_date);
  END IF;
  IF NEW.vat_exempt_amount > 0 THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, taxable_amount, counterparty_name, counterparty_tin, txn_date)
    VALUES (NEW.business_id, 'sale', NEW.id, NEW.sale_number, 'VAT_EXEMPT', NEW.vat_exempt_amount, NEW.customer_name_snapshot, NEW.customer_tin_snapshot, NEW.sale_date);
  END IF;
  IF NEW.zero_rated_amount > 0 THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, taxable_amount, counterparty_name, counterparty_tin, txn_date)
    VALUES (NEW.business_id, 'sale', NEW.id, NEW.sale_number, 'ZERO_RATED', NEW.zero_rated_amount, NEW.customer_name_snapshot, NEW.customer_tin_snapshot, NEW.sale_date);
  END IF;
  PERFORM public._audit(NEW.business_id, 'POST', 'sales', NEW.id::text, NULL,
    jsonb_build_object('sale_number', NEW.sale_number, 'total', NEW.total, 'cost_total', NEW.cost_total, 'grand_total_after', NEW.grand_total_after));
  RETURN NEW;
END $$;
CREATE TRIGGER z_after_sale_posted AFTER UPDATE OF inventory_posted ON public.sales FOR EACH ROW
  WHEN (NEW.inventory_posted AND NOT COALESCE(OLD.inventory_posted,false)) EXECUTE FUNCTION public.after_sale_posted();

-- 7. Immutability of posted financial records
CREATE OR REPLACE FUNCTION public.guard_posted_sale() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF current_setting('app.fin_bypass', true) = 'on' THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.inventory_posted OR OLD.status IN ('completed','fulfilled','voided') THEN
      RAISE EXCEPTION 'Posted sale % cannot be deleted. Void it instead.', OLD.sale_number;
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.inventory_posted AND (
     (NEW.subtotal, NEW.discount, NEW.tax, NEW.total, NEW.cost_total, NEW.sale_number, NEW.customer_id, NEW.sale_date, NEW.shipping, NEW.other_charges,
      NEW.vatable_amount, NEW.vat_amount, NEW.vat_exempt_amount, NEW.zero_rated_amount, NEW.grand_total_before, NEW.grand_total_after, NEW.business_id)
     IS DISTINCT FROM
     (OLD.subtotal, OLD.discount, OLD.tax, OLD.total, OLD.cost_total, OLD.sale_number, OLD.customer_id, OLD.sale_date, OLD.shipping, OLD.other_charges,
      OLD.vatable_amount, OLD.vat_amount, OLD.vat_exempt_amount, OLD.zero_rated_amount, OLD.grand_total_before, OLD.grand_total_after, OLD.business_id)) THEN
    RAISE EXCEPTION 'Posted sale % is locked. Use void or refund instead.', OLD.sale_number;
  END IF;
  IF OLD.status = 'voided' AND NEW.status IS DISTINCT FROM 'voided' THEN
    RAISE EXCEPTION 'A voided sale cannot be reopened';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_posted_sale_trg BEFORE UPDATE OR DELETE ON public.sales FOR EACH ROW EXECUTE FUNCTION public.guard_posted_sale();

CREATE OR REPLACE FUNCTION public.guard_posted_sale_item() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE posted boolean;
BEGIN
  IF current_setting('app.fin_bypass', true) = 'on' THEN RETURN COALESCE(NEW, OLD); END IF;
  SELECT inventory_posted INTO posted FROM public.sales WHERE id = COALESCE(OLD.sale_id, NEW.sale_id);
  IF NOT COALESCE(posted,false) THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Lines of a posted sale cannot be deleted'; END IF;
  IF TG_OP = 'INSERT' THEN RAISE EXCEPTION 'Lines cannot be added to a posted sale'; END IF;
  IF (NEW.product_id, NEW.variant_id, NEW.quantity, NEW.unit_price, NEW.unit_cost, NEW.discount, NEW.tax, NEW.total, NEW.tax_rate, NEW.product_name, NEW.sku)
     IS DISTINCT FROM (OLD.product_id, OLD.variant_id, OLD.quantity, OLD.unit_price, OLD.unit_cost, OLD.discount, OLD.tax, OLD.total, OLD.tax_rate, OLD.product_name, OLD.sku) THEN
    RAISE EXCEPTION 'Lines of a posted sale are locked';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_posted_sale_item_trg BEFORE INSERT OR UPDATE OR DELETE ON public.sale_items FOR EACH ROW EXECUTE FUNCTION public.guard_posted_sale_item();

CREATE OR REPLACE FUNCTION public.guard_invoice() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF current_setting('app.fin_bypass', true) = 'on' THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Invoice % cannot be deleted. Void it instead.', OLD.invoice_number; END IF;
  IF OLD.document_status = 'void' THEN RAISE EXCEPTION 'Invoice % is void and cannot be changed', OLD.invoice_number; END IF;
  IF (NEW.invoice_number, NEW.subtotal, NEW.discount, NEW.tax, NEW.total, NEW.customer_id, NEW.issue_date, NEW.sale_id, NEW.business_id,
      NEW.vat_amount, NEW.vat_exempt_amount, NEW.zero_rated_amount, NEW.customer_name_snapshot, NEW.customer_tin_snapshot)
     IS DISTINCT FROM (OLD.invoice_number, OLD.subtotal, OLD.discount, OLD.tax, OLD.total, OLD.customer_id, OLD.issue_date, OLD.sale_id, OLD.business_id,
      OLD.vat_amount, OLD.vat_exempt_amount, OLD.zero_rated_amount, OLD.customer_name_snapshot, OLD.customer_tin_snapshot) THEN
    RAISE EXCEPTION 'Issued invoice % is locked. Void it and issue a new one.', OLD.invoice_number;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_invoice_trg BEFORE UPDATE OR DELETE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.guard_invoice();

-- 8. Void (compensating reversal)
CREATE OR REPLACE FUNCTION public.void_sale(_sale_id uuid, _reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.sales%ROWTYPE; m record; paid_net numeric;
BEGIN
  SELECT * INTO s FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Sale not found'; END IF;
  IF NOT public.can_manage_sensitive(s.business_id) THEN RAISE EXCEPTION 'Only an owner, admin or manager can void a sale'; END IF;
  IF s.status = 'voided' THEN RAISE EXCEPTION 'Sale % is already void', s.sale_number; END IF;
  IF _reason IS NULL OR length(btrim(_reason)) < 3 THEN RAISE EXCEPTION 'A void reason is required'; END IF;
  IF EXISTS (SELECT 1 FROM public.sales r WHERE r.original_sale_id = s.id AND r.status <> 'voided') THEN
    RAISE EXCEPTION 'This sale has returns. Void or reverse those first.';
  END IF;
  SELECT COALESCE(SUM(CASE WHEN is_refund THEN -amount ELSE amount END),0) INTO paid_net FROM public.sale_payments WHERE sale_id = s.id;

  IF s.inventory_posted THEN
    FOR m IN SELECT * FROM public.inventory_movements WHERE reference_type = 'sale' AND reference_id = s.id AND public.movement_sign(type) = -1 LOOP
      INSERT INTO public.inventory_movements (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit, unit_cost, total_cost,
        reference, reference_type, reference_id, movement_date, notes, created_by, batch_id)
      VALUES (m.business_id, m.product_id, m.variant_id, m.warehouse_id, 'return_in', m.quantity, COALESCE(m.base_quantity, m.quantity), m.unit,
        m.unit_cost, COALESCE(m.total_cost, m.unit_cost * m.quantity), s.sale_number, 'sale_void', s.id, CURRENT_DATE,
        'Void of ' || s.sale_number || ': ' || _reason, auth.uid(), m.batch_id);
    END LOOP;
  END IF;

  PERFORM set_config('app.fin_bypass','on',true);
  UPDATE public.sales SET status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = _reason,
         payment_status = 'voided', updated_at = now() WHERE id = s.id;
  UPDATE public.accounts_receivable SET status = 'written_off', notes = COALESCE(notes,'') || ' [void: ' || _reason || ']' WHERE sale_id = s.id;
  UPDATE public.invoices SET document_status = 'void', voided_at = now(), void_reason = _reason WHERE sale_id = s.id;
  PERFORM set_config('app.fin_bypass','off',true);

  IF s.vatable_amount > 0 OR s.vat_amount > 0 THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, taxable_amount, tax_amount, txn_date)
    VALUES (s.business_id, 'sale_void', s.id, s.sale_number, 'VAT', -s.vatable_amount, -s.vat_amount, CURRENT_DATE);
  END IF;
  IF s.vat_exempt_amount > 0 THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, taxable_amount, txn_date)
    VALUES (s.business_id, 'sale_void', s.id, s.sale_number, 'VAT_EXEMPT', -s.vat_exempt_amount, CURRENT_DATE);
  END IF;
  IF s.zero_rated_amount > 0 THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, taxable_amount, txn_date)
    VALUES (s.business_id, 'sale_void', s.id, s.sale_number, 'ZERO_RATED', -s.zero_rated_amount, CURRENT_DATE);
  END IF;
  PERFORM public._audit(s.business_id, 'VOID', 'sales', s.id::text,
    jsonb_build_object('status', s.status, 'total', s.total, 'paid', paid_net),
    jsonb_build_object('status','voided','reason',_reason,'refund_due',paid_net));
END $$;
GRANT EXECUTE ON FUNCTION public.void_sale(uuid,text) TO authenticated;

-- 9. AR: no overpayment, payment audit
CREATE OR REPLACE FUNCTION public.guard_overpayment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.sales%ROWTYPE; net numeric;
BEGIN
  SELECT * INTO s FROM public.sales WHERE id = NEW.sale_id FOR UPDATE;
  IF s.id IS NULL THEN RETURN NEW; END IF;
  IF s.business_id <> NEW.business_id THEN RAISE EXCEPTION 'Payment business does not match sale'; END IF;
  IF s.status = 'voided' AND NOT NEW.is_refund THEN RAISE EXCEPTION 'Cannot take payment on a void sale'; END IF;
  IF NEW.amount <= 0 THEN RAISE EXCEPTION 'Payment amount must be greater than zero'; END IF;
  SELECT COALESCE(SUM(CASE WHEN is_refund THEN -amount ELSE amount END),0) INTO net FROM public.sale_payments WHERE sale_id = s.id;
  IF NOT NEW.is_refund AND net + NEW.amount > s.total + 0.009 THEN
    RAISE EXCEPTION 'Payment of % exceeds the balance of %. Record the excess as customer credit or change.', NEW.amount, GREATEST(s.total - net, 0);
  END IF;
  IF NEW.is_refund AND NEW.amount > net + 0.009 THEN
    RAISE EXCEPTION 'Refund of % exceeds the amount paid (%)', NEW.amount, net;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER a_guard_overpayment_trg BEFORE INSERT ON public.sale_payments FOR EACH ROW EXECUTE FUNCTION public.guard_overpayment();

CREATE OR REPLACE FUNCTION public.audit_payment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  PERFORM public._audit(NEW.business_id, CASE WHEN NEW.is_refund THEN 'REFUND' ELSE 'PAYMENT' END, 'payments', NEW.sale_id::text, NULL,
    jsonb_build_object('payment_id', NEW.id, 'method', NEW.method, 'amount', NEW.amount));
  RETURN NEW;
END $$;
CREATE TRIGGER audit_payment_trg AFTER INSERT ON public.sale_payments FOR EACH ROW EXECUTE FUNCTION public.audit_payment();

CREATE OR REPLACE FUNCTION public.ar_aging(_business_id uuid, _as_of date)
RETURNS TABLE(customer_id uuid, customer_name text, current_amt numeric, d1_30 numeric, d31_60 numeric, d61_90 numeric, d91_120 numeric, d121_plus numeric, total numeric, open_items int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  WITH open_ar AS (
    SELECT ar.customer_id, GREATEST(ar.amount - COALESCE(ar.paid,0), 0) AS bal,
           (_as_of - COALESCE(ar.due_date, ar.created_at::date)) AS days
      FROM public.accounts_receivable ar
     WHERE ar.business_id = _business_id AND public.is_business_member(_business_id)
       AND ar.status NOT IN ('settled','written_off') AND ar.created_at::date <= _as_of
       AND ar.amount - COALESCE(ar.paid,0) > 0.009
  )
  SELECT o.customer_id, COALESCE(c.name, 'No customer'),
    SUM(CASE WHEN days <= 0 THEN bal ELSE 0 END), SUM(CASE WHEN days BETWEEN 1 AND 30 THEN bal ELSE 0 END),
    SUM(CASE WHEN days BETWEEN 31 AND 60 THEN bal ELSE 0 END), SUM(CASE WHEN days BETWEEN 61 AND 90 THEN bal ELSE 0 END),
    SUM(CASE WHEN days BETWEEN 91 AND 120 THEN bal ELSE 0 END), SUM(CASE WHEN days > 120 THEN bal ELSE 0 END),
    SUM(bal), count(*)::int
  FROM open_ar o LEFT JOIN public.customers c ON c.id = o.customer_id
  GROUP BY o.customer_id, c.name ORDER BY SUM(bal) DESC;
$$;
GRANT EXECUTE ON FUNCTION public.ar_aging(uuid,date) TO authenticated;

-- 10. Z readings
CREATE TABLE IF NOT EXISTS public.z_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  location_id uuid REFERENCES public.warehouses(id), register_id uuid REFERENCES public.cash_registers(id),
  z_number integer NOT NULL, reading_date date NOT NULL,
  beginning_invoice text, ending_invoice text, transaction_count int NOT NULL DEFAULT 0,
  beginning_grand_total numeric NOT NULL DEFAULT 0, ending_grand_total numeric NOT NULL DEFAULT 0,
  gross_sales numeric NOT NULL DEFAULT 0, vatable_sales numeric NOT NULL DEFAULT 0, vat_amount numeric NOT NULL DEFAULT 0,
  vat_exempt_sales numeric NOT NULL DEFAULT 0, zero_rated_sales numeric NOT NULL DEFAULT 0, non_vat_sales numeric NOT NULL DEFAULT 0,
  discounts numeric NOT NULL DEFAULT 0, voids numeric NOT NULL DEFAULT 0, void_count int NOT NULL DEFAULT 0,
  refunds numeric NOT NULL DEFAULT 0, net_sales numeric NOT NULL DEFAULT 0,
  payment_totals jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS z_readings_number ON public.z_readings (business_id, COALESCE(register_id,'00000000-0000-0000-0000-000000000000'::uuid), z_number);
CREATE UNIQUE INDEX IF NOT EXISTS z_readings_day ON public.z_readings (business_id, COALESCE(register_id,'00000000-0000-0000-0000-000000000000'::uuid), reading_date);
GRANT SELECT ON public.z_readings TO authenticated;
GRANT ALL ON public.z_readings TO service_role;
ALTER TABLE public.z_readings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read z" ON public.z_readings FOR SELECT TO authenticated USING (public.is_business_member(business_id));
CREATE TRIGGER z_readings_immutable BEFORE UPDATE OR DELETE ON public.z_readings FOR EACH ROW EXECUTE FUNCTION public.block_delete();

CREATE OR REPLACE FUNCTION public.z_reading_preview(_business_id uuid, _date date, _register_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE r jsonb; pays jsonb;
BEGIN
  IF NOT public.is_business_member(_business_id) THEN RAISE EXCEPTION 'Not a member of this business'; END IF;
  SELECT COALESCE(jsonb_object_agg(method, amt), '{}'::jsonb) INTO pays FROM (
    SELECT p.method, SUM(CASE WHEN p.is_refund THEN -p.amount ELSE p.amount END) amt
      FROM public.sale_payments p JOIN public.sales s ON s.id = p.sale_id
     WHERE s.business_id = _business_id AND s.inventory_posted AND s.status <> 'voided' AND s.sale_date = _date
       AND (_register_id IS NULL OR s.register_id = _register_id) GROUP BY p.method) x;
  SELECT jsonb_build_object(
    'reading_date', _date,
    'transaction_count', count(*) FILTER (WHERE status <> 'voided' AND document_type IN ('sale','pos_sale')),
    'beginning_invoice', min(sale_number) FILTER (WHERE document_type IN ('sale','pos_sale')),
    'ending_invoice', max(sale_number) FILTER (WHERE document_type IN ('sale','pos_sale')),
    'beginning_grand_total', COALESCE(min(grand_total_before), 0),
    'ending_grand_total', COALESCE(max(grand_total_after), 0),
    'gross_sales', COALESCE(sum(subtotal) FILTER (WHERE status <> 'voided' AND document_type IN ('sale','pos_sale')),0),
    'vatable_sales', COALESCE(sum(vatable_amount) FILTER (WHERE status <> 'voided' AND document_type IN ('sale','pos_sale')),0),
    'vat_amount', COALESCE(sum(vat_amount) FILTER (WHERE status <> 'voided' AND document_type IN ('sale','pos_sale')),0),
    'vat_exempt_sales', COALESCE(sum(vat_exempt_amount) FILTER (WHERE status <> 'voided' AND document_type IN ('sale','pos_sale')),0),
    'zero_rated_sales', COALESCE(sum(zero_rated_amount) FILTER (WHERE status <> 'voided' AND document_type IN ('sale','pos_sale')),0),
    'non_vat_sales', COALESCE(sum(non_vat_amount) FILTER (WHERE status <> 'voided' AND document_type IN ('sale','pos_sale')),0),
    'discounts', COALESCE(sum(discount) FILTER (WHERE status <> 'voided' AND document_type IN ('sale','pos_sale')),0),
    'voids', COALESCE(sum(total) FILTER (WHERE status = 'voided'),0),
    'void_count', count(*) FILTER (WHERE status = 'voided'),
    'refunds', COALESCE(sum(total) FILTER (WHERE status <> 'voided' AND document_type NOT IN ('sale','pos_sale','quote','sales_order')),0),
    'net_sales', COALESCE(sum(total) FILTER (WHERE status <> 'voided' AND document_type IN ('sale','pos_sale')),0)
               - COALESCE(sum(total) FILTER (WHERE status <> 'voided' AND document_type NOT IN ('sale','pos_sale','quote','sales_order')),0),
    'payment_totals', pays)
  INTO r FROM public.sales
  WHERE business_id = _business_id AND inventory_posted AND sale_date = _date
    AND (_register_id IS NULL OR register_id = _register_id);
  RETURN r;
END $$;
GRANT EXECUTE ON FUNCTION public.z_reading_preview(uuid,date,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.close_day_z(_business_id uuid, _date date, _register_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p jsonb; n int; zid uuid; loc uuid;
BEGIN
  IF NOT public.can_manage_sensitive(_business_id) THEN RAISE EXCEPTION 'Only an owner, admin or manager can close the day'; END IF;
  IF _date > public.business_today(_business_id) THEN RAISE EXCEPTION 'Cannot close a future day'; END IF;
  INSERT INTO public.business_compliance (business_id) VALUES (_business_id) ON CONFLICT DO NOTHING;
  PERFORM 1 FROM public.business_compliance WHERE business_id = _business_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.z_readings WHERE business_id=_business_id AND register_id IS NOT DISTINCT FROM _register_id AND reading_date=_date) THEN
    RAISE EXCEPTION 'This day is already closed';
  END IF;
  p := public.z_reading_preview(_business_id, _date, _register_id);
  SELECT COALESCE(max(z_number),0)+1 INTO n FROM public.z_readings WHERE business_id=_business_id AND register_id IS NOT DISTINCT FROM _register_id;
  IF _register_id IS NOT NULL THEN SELECT location_id INTO loc FROM public.cash_registers WHERE id=_register_id AND business_id=_business_id; END IF;
  INSERT INTO public.z_readings (business_id, location_id, register_id, z_number, reading_date, beginning_invoice, ending_invoice, transaction_count,
    beginning_grand_total, ending_grand_total, gross_sales, vatable_sales, vat_amount, vat_exempt_sales, zero_rated_sales, non_vat_sales,
    discounts, voids, void_count, refunds, net_sales, payment_totals)
  VALUES (_business_id, loc, _register_id, n, _date, p->>'beginning_invoice', p->>'ending_invoice', (p->>'transaction_count')::int,
    (p->>'beginning_grand_total')::numeric, (p->>'ending_grand_total')::numeric, (p->>'gross_sales')::numeric, (p->>'vatable_sales')::numeric,
    (p->>'vat_amount')::numeric, (p->>'vat_exempt_sales')::numeric, (p->>'zero_rated_sales')::numeric, (p->>'non_vat_sales')::numeric,
    (p->>'discounts')::numeric, (p->>'voids')::numeric, (p->>'void_count')::int, (p->>'refunds')::numeric, (p->>'net_sales')::numeric, p->'payment_totals')
  RETURNING id INTO zid;
  PERFORM public._audit(_business_id, 'Z_CLOSE', 'daily_close', zid::text, NULL, p || jsonb_build_object('z_number', n));
  RETURN zid;
END $$;
GRANT EXECUTE ON FUNCTION public.close_day_z(uuid,date,uuid) TO authenticated;

-- 11. Audit triggers for key actions
CREATE OR REPLACE FUNCTION public.audit_price_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF (NEW.selling_price, NEW.cost_price) IS DISTINCT FROM (OLD.selling_price, OLD.cost_price) THEN
    PERFORM public._audit(NEW.business_id, 'PRICE_CHANGE', TG_TABLE_NAME, NEW.id::text,
      jsonb_build_object('selling_price', OLD.selling_price, 'cost_price', OLD.cost_price),
      jsonb_build_object('selling_price', NEW.selling_price, 'cost_price', NEW.cost_price));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER audit_price_change_trg AFTER UPDATE OF selling_price, cost_price ON public.products FOR EACH ROW EXECUTE FUNCTION public.audit_price_change();
CREATE TRIGGER audit_price_change_trg AFTER UPDATE OF selling_price, cost_price ON public.product_variants FOR EACH ROW EXECUTE FUNCTION public.audit_price_change();

CREATE OR REPLACE FUNCTION public.audit_row_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE act text := TG_ARGV[0];
BEGIN
  PERFORM public._audit(COALESCE(NEW.business_id, OLD.business_id), act, TG_TABLE_NAME, COALESCE(NEW.id, OLD.id)::text,
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END, CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER audit_settings_trg AFTER UPDATE ON public.business_settings FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('SETTINGS_CHANGE');
CREATE TRIGGER audit_compliance_trg AFTER UPDATE ON public.business_compliance FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('SETTINGS_CHANGE');
CREATE TRIGGER audit_membership_trg AFTER INSERT OR UPDATE OF role OR DELETE ON public.user_businesses FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('PERMISSION_CHANGE');
CREATE TRIGGER audit_transfer_trg AFTER INSERT OR UPDATE OF status ON public.stock_transfers FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('TRANSFER');

CREATE OR REPLACE FUNCTION public.audit_adjustment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.type IN ('adjustment_in','adjustment_out','damage','waste','stock_in','stock_out') THEN
    PERFORM public._audit(NEW.business_id, 'INVENTORY_ADJUSTMENT', 'inventory', NEW.id::text, NULL,
      jsonb_build_object('product_id', NEW.product_id, 'variant_id', NEW.variant_id, 'type', NEW.type, 'quantity', NEW.quantity, 'unit_cost', NEW.unit_cost, 'reference', NEW.reference));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER audit_adjustment_trg AFTER INSERT ON public.inventory_movements FOR EACH ROW EXECUTE FUNCTION public.audit_adjustment();

CREATE OR REPLACE FUNCTION public.log_auth_event(_action text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF auth.uid() IS NULL OR _action NOT IN ('LOGIN','LOGOUT') THEN RETURN; END IF;
  INSERT INTO public.audit_logs (business_id, action, module, record_id)
  SELECT ub.business_id, _action, 'auth', auth.uid()::text FROM public.user_businesses ub WHERE ub.user_id = auth.uid();
END $$;
GRANT EXECUTE ON FUNCTION public.log_auth_event(text) TO authenticated;

-- audit log rows are append-only
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.block_delete();
CREATE INDEX IF NOT EXISTS audit_logs_biz_created ON public.audit_logs (business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ar_biz_customer ON public.accounts_receivable (business_id, customer_id);
-- <<< END drizzle/migrations/0025_compliance_financial_foundation.sql

-- >>> BEGIN drizzle/migrations/0026_foundation_fixes_transfer_audit_cascade.sql
CREATE OR REPLACE FUNCTION public.block_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- allow cascades from deleting the whole business
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  RAISE EXCEPTION '% records cannot be changed or deleted. Use a reversal instead.', TG_TABLE_NAME;
END $$;

DROP TRIGGER IF EXISTS audit_transfer_trg ON public.stock_transfers;
CREATE OR REPLACE FUNCTION public.audit_transfer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE payload jsonb := jsonb_build_object('transfer_id', NEW.id, 'status', NEW.status, 'old_status', CASE WHEN TG_OP='UPDATE' THEN OLD.status END,
  'source_business_id', NEW.source_business_id, 'dest_business_id', NEW.dest_business_id);
BEGIN
  PERFORM public._audit(NEW.source_business_id, 'TRANSFER', 'stock_transfers', NEW.id::text, NULL, payload);
  IF NEW.dest_business_id IS DISTINCT FROM NEW.source_business_id THEN
    PERFORM public._audit(NEW.dest_business_id, 'TRANSFER', 'stock_transfers', NEW.id::text, NULL, payload);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER audit_transfer_trg AFTER INSERT OR UPDATE OF status ON public.stock_transfers FOR EACH ROW EXECUTE FUNCTION public.audit_transfer();

CREATE OR REPLACE FUNCTION public.guard_posted_sale() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF current_setting('app.fin_bypass', true) = 'on' THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
    IF OLD.inventory_posted OR OLD.status IN ('completed','fulfilled','voided') THEN
      RAISE EXCEPTION 'Posted sale % cannot be deleted. Void it instead.', OLD.sale_number;
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.inventory_posted AND (
     (NEW.subtotal, NEW.discount, NEW.tax, NEW.total, NEW.cost_total, NEW.sale_number, NEW.customer_id, NEW.sale_date, NEW.shipping, NEW.other_charges,
      NEW.vatable_amount, NEW.vat_amount, NEW.vat_exempt_amount, NEW.zero_rated_amount, NEW.grand_total_before, NEW.grand_total_after, NEW.business_id)
     IS DISTINCT FROM
     (OLD.subtotal, OLD.discount, OLD.tax, OLD.total, OLD.cost_total, OLD.sale_number, OLD.customer_id, OLD.sale_date, OLD.shipping, OLD.other_charges,
      OLD.vatable_amount, OLD.vat_amount, OLD.vat_exempt_amount, OLD.zero_rated_amount, OLD.grand_total_before, OLD.grand_total_after, OLD.business_id)) THEN
    RAISE EXCEPTION 'Posted sale % is locked. Use void or refund instead.', OLD.sale_number;
  END IF;
  IF OLD.status = 'voided' AND NEW.status IS DISTINCT FROM 'voided' THEN
    RAISE EXCEPTION 'A voided sale cannot be reopened';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.guard_posted_sale_item() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE posted boolean;
BEGIN
  IF current_setting('app.fin_bypass', true) = 'on' THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  SELECT inventory_posted INTO posted FROM public.sales WHERE id = COALESCE(OLD.sale_id, NEW.sale_id);
  IF NOT COALESCE(posted,false) THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Lines of a posted sale cannot be deleted'; END IF;
  IF TG_OP = 'INSERT' THEN RAISE EXCEPTION 'Lines cannot be added to a posted sale'; END IF;
  IF (NEW.product_id, NEW.variant_id, NEW.quantity, NEW.unit_price, NEW.unit_cost, NEW.discount, NEW.tax, NEW.total, NEW.tax_rate, NEW.product_name, NEW.sku)
     IS DISTINCT FROM (OLD.product_id, OLD.variant_id, OLD.quantity, OLD.unit_price, OLD.unit_cost, OLD.discount, OLD.tax, OLD.total, OLD.tax_rate, OLD.product_name, OLD.sku) THEN
    RAISE EXCEPTION 'Lines of a posted sale are locked';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.guard_invoice() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF current_setting('app.fin_bypass', true) = 'on' THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Invoice % cannot be deleted. Void it instead.', OLD.invoice_number;
  END IF;
  IF OLD.document_status = 'void' THEN RAISE EXCEPTION 'Invoice % is void and cannot be changed', OLD.invoice_number; END IF;
  IF (NEW.invoice_number, NEW.subtotal, NEW.discount, NEW.tax, NEW.total, NEW.customer_id, NEW.issue_date, NEW.sale_id, NEW.business_id,
      NEW.vat_amount, NEW.vat_exempt_amount, NEW.zero_rated_amount, NEW.customer_name_snapshot, NEW.customer_tin_snapshot)
     IS DISTINCT FROM (OLD.invoice_number, OLD.subtotal, OLD.discount, OLD.tax, OLD.total, OLD.customer_id, OLD.issue_date, OLD.sale_id, OLD.business_id,
      OLD.vat_amount, OLD.vat_exempt_amount, OLD.zero_rated_amount, OLD.customer_name_snapshot, OLD.customer_tin_snapshot) THEN
    RAISE EXCEPTION 'Issued invoice % is locked. Void it and issue a new one.', OLD.invoice_number;
  END IF;
  RETURN NEW;
END $$;
-- <<< END drizzle/migrations/0026_foundation_fixes_transfer_audit_cascade.sql

-- >>> BEGIN drizzle/migrations/0027_return_documents_tax_sign.sql
CREATE OR REPLACE FUNCTION public.snapshot_sale_on_post() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE comp public.business_compliance%ROWTYPE; c record; base numeric; ex numeric; zr numeric; is_sale boolean;
BEGIN
  IF NEW.inventory_posted AND NOT COALESCE(OLD.inventory_posted,false) THEN
    is_sale := NEW.document_type IN ('sale','pos_sale');
    INSERT INTO public.business_compliance (business_id) VALUES (NEW.business_id) ON CONFLICT DO NOTHING;
    SELECT * INTO comp FROM public.business_compliance WHERE business_id = NEW.business_id FOR UPDATE;
    IF NEW.customer_id IS NOT NULL THEN
      SELECT name, tax_id INTO c FROM public.customers WHERE id = NEW.customer_id;
      NEW.customer_name_snapshot := c.name; NEW.customer_tin_snapshot := c.tax_id;
    END IF;
    base := GREATEST(COALESCE(NEW.subtotal,0) - COALESCE(NEW.discount,0), 0);
    IF comp.is_vat_registered THEN
      SELECT COALESCE(SUM(CASE WHEN tax_type='VAT_EXEMPT' OR (tax_type IS NULL AND COALESCE(tax_rate,0)=0) THEN quantity*unit_price - COALESCE(discount,0) END),0),
             COALESCE(SUM(CASE WHEN tax_type='ZERO_RATED' THEN quantity*unit_price - COALESCE(discount,0) END),0)
        INTO ex, zr FROM public.sale_items WHERE sale_id = NEW.id;
      NEW.vat_exempt_amount := LEAST(ex, base); NEW.zero_rated_amount := LEAST(zr, base - NEW.vat_exempt_amount);
      NEW.vatable_amount := GREATEST(base - NEW.vat_exempt_amount - NEW.zero_rated_amount, 0);
      NEW.vat_amount := COALESCE(NEW.tax,0); NEW.non_vat_amount := 0;
    ELSE
      NEW.vatable_amount := 0; NEW.vat_amount := 0; NEW.vat_exempt_amount := 0; NEW.zero_rated_amount := 0;
      NEW.non_vat_amount := base;
    END IF;
    IF is_sale THEN
      NEW.grand_total_before := comp.last_grand_total;
      NEW.grand_total_after := comp.last_grand_total + COALESCE(NEW.total,0);
      UPDATE public.business_compliance SET last_grand_total = NEW.grand_total_after WHERE business_id = NEW.business_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.after_sale_posted() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE rate numeric; sg int; src text;
BEGIN
  sg := CASE WHEN NEW.document_type IN ('sale','pos_sale') THEN 1 ELSE -1 END;
  src := CASE WHEN sg = 1 THEN 'sale' ELSE 'sales_return' END;
  PERFORM set_config('app.fin_bypass','on',true);
  UPDATE public.sale_items si SET unit_cost = ROUND(m.cost / NULLIF(si.quantity,0), 4)
    FROM (SELECT product_id, variant_id, SUM(COALESCE(total_cost, unit_cost*quantity)) cost
            FROM public.inventory_movements WHERE reference_type='sale' AND reference_id=NEW.id AND type='sale'
           GROUP BY 1,2) m
   WHERE si.sale_id = NEW.id AND si.product_id = m.product_id AND si.variant_id IS NOT DISTINCT FROM m.variant_id
     AND (SELECT count(*) FROM public.sale_items x WHERE x.sale_id=NEW.id AND x.product_id=si.product_id AND x.variant_id IS NOT DISTINCT FROM si.variant_id) = 1;
  UPDATE public.sale_items si SET variant_label = COALESCE(si.variant_label, v.name)
    FROM public.product_variants v WHERE si.sale_id = NEW.id AND v.id = si.variant_id;
  PERFORM set_config('app.fin_bypass','off',true);
  rate := CASE WHEN NEW.vatable_amount > 0 THEN ROUND(NEW.vat_amount / NEW.vatable_amount * 100, 2) ELSE 0 END;
  IF NEW.vatable_amount > 0 OR NEW.vat_amount > 0 THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, taxable_amount, rate, tax_amount, counterparty_name, counterparty_tin, txn_date)
    VALUES (NEW.business_id, src, NEW.id, NEW.sale_number, 'VAT', sg*NEW.vatable_amount, rate, sg*NEW.vat_amount, NEW.customer_name_snapshot, NEW.customer_tin_snapshot, NEW.sale_date);
  END IF;
  IF NEW.vat_exempt_amount > 0 THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, taxable_amount, counterparty_name, counterparty_tin, txn_date)
    VALUES (NEW.business_id, src, NEW.id, NEW.sale_number, 'VAT_EXEMPT', sg*NEW.vat_exempt_amount, NEW.customer_name_snapshot, NEW.customer_tin_snapshot, NEW.sale_date);
  END IF;
  IF NEW.zero_rated_amount > 0 THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, taxable_amount, counterparty_name, counterparty_tin, txn_date)
    VALUES (NEW.business_id, src, NEW.id, NEW.sale_number, 'ZERO_RATED', sg*NEW.zero_rated_amount, NEW.customer_name_snapshot, NEW.customer_tin_snapshot, NEW.sale_date);
  END IF;
  PERFORM public._audit(NEW.business_id, CASE WHEN sg = 1 THEN 'POST' ELSE 'REFUND' END, 'sales', NEW.id::text, NULL,
    jsonb_build_object('sale_number', NEW.sale_number, 'total', NEW.total, 'cost_total', NEW.cost_total, 'original_sale_id', NEW.original_sale_id, 'grand_total_after', NEW.grand_total_after));
  RETURN NEW;
END $$;
-- <<< END drizzle/migrations/0027_return_documents_tax_sign.sql

-- >>> BEGIN drizzle/migrations/0029_fix_audit_row_change_generic.sql
CREATE OR REPLACE FUNCTION public.audit_row_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE act text := TG_ARGV[0]; o jsonb; n jsonb;
BEGIN
  o := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  n := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  IF TG_OP = 'UPDATE' AND (o - 'updated_at' - 'last_grand_total') = (n - 'updated_at' - 'last_grand_total') THEN
    RETURN NEW;
  END IF;
  PERFORM public._audit(COALESCE(n->>'business_id', o->>'business_id')::uuid, act, TG_TABLE_NAME,
    COALESCE(n->>'id', o->>'id', n->>'business_id', o->>'business_id'), o, n);
  RETURN COALESCE(NEW, OLD);
END $$;
-- <<< END drizzle/migrations/0029_fix_audit_row_change_generic.sql

-- >>> BEGIN drizzle/migrations/0031_line_cogs_aging_transfer_cost_basis.sql
ALTER TABLE public.sale_items ADD COLUMN IF NOT EXISTS line_cogs numeric;

CREATE OR REPLACE FUNCTION public.after_sale_posted() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE rate numeric; sg int; src text;
BEGIN
  sg := CASE WHEN NEW.document_type IN ('sale','pos_sale') THEN 1 ELSE -1 END;
  src := CASE WHEN sg = 1 THEN 'sale' ELSE 'sales_return' END;
  PERFORM set_config('app.fin_bypass','on',true);
  UPDATE public.sale_items si SET unit_cost = ROUND(m.cost / NULLIF(si.quantity,0), 4), line_cogs = m.cost
    FROM (SELECT product_id, variant_id, SUM(COALESCE(total_cost, unit_cost*quantity)) cost
            FROM public.inventory_movements WHERE reference_type='sale' AND reference_id=NEW.id AND type='sale'
           GROUP BY 1,2) m
   WHERE si.sale_id = NEW.id AND si.product_id = m.product_id AND si.variant_id IS NOT DISTINCT FROM m.variant_id
     AND (SELECT count(*) FROM public.sale_items x WHERE x.sale_id=NEW.id AND x.product_id=si.product_id AND x.variant_id IS NOT DISTINCT FROM si.variant_id) = 1;
  UPDATE public.sale_items si SET variant_label = COALESCE(si.variant_label, v.name)
    FROM public.product_variants v WHERE si.sale_id = NEW.id AND v.id = si.variant_id;
  PERFORM set_config('app.fin_bypass','off',true);
  rate := CASE WHEN NEW.vatable_amount > 0 THEN ROUND(NEW.vat_amount / NEW.vatable_amount * 100, 2) ELSE 0 END;
  IF NEW.vatable_amount > 0 OR NEW.vat_amount > 0 THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, taxable_amount, rate, tax_amount, counterparty_name, counterparty_tin, txn_date)
    VALUES (NEW.business_id, src, NEW.id, NEW.sale_number, 'VAT', sg*NEW.vatable_amount, rate, sg*NEW.vat_amount, NEW.customer_name_snapshot, NEW.customer_tin_snapshot, NEW.sale_date);
  END IF;
  IF NEW.vat_exempt_amount > 0 THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, taxable_amount, counterparty_name, counterparty_tin, txn_date)
    VALUES (NEW.business_id, src, NEW.id, NEW.sale_number, 'VAT_EXEMPT', sg*NEW.vat_exempt_amount, NEW.customer_name_snapshot, NEW.customer_tin_snapshot, NEW.sale_date);
  END IF;
  IF NEW.zero_rated_amount > 0 THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, taxable_amount, counterparty_name, counterparty_tin, txn_date)
    VALUES (NEW.business_id, src, NEW.id, NEW.sale_number, 'ZERO_RATED', sg*NEW.zero_rated_amount, NEW.customer_name_snapshot, NEW.customer_tin_snapshot, NEW.sale_date);
  END IF;
  PERFORM public._audit(NEW.business_id, CASE WHEN sg = 1 THEN 'POST' ELSE 'REFUND' END, 'sales', NEW.id::text, NULL,
    jsonb_build_object('sale_number', NEW.sale_number, 'total', NEW.total, 'cost_total', NEW.cost_total, 'original_sale_id', NEW.original_sale_id, 'grand_total_after', NEW.grand_total_after));
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.ar_aging(_business_id uuid, _as_of date)
RETURNS TABLE(customer_id uuid, customer_name text, current_amt numeric, d1_30 numeric, d31_60 numeric, d61_90 numeric, d91_120 numeric, d121_plus numeric, total numeric, open_items int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  WITH open_ar AS (
    SELECT ar.customer_id, GREATEST(ar.amount - COALESCE(ar.paid,0), 0) AS bal,
           (_as_of - COALESCE(ar.due_date, s.due_date, s.sale_date, ar.created_at::date)) AS days
      FROM public.accounts_receivable ar LEFT JOIN public.sales s ON s.id = ar.sale_id
     WHERE ar.business_id = _business_id AND public.is_business_member(_business_id)
       AND ar.status NOT IN ('settled','written_off') AND COALESCE(s.status,'') <> 'voided'
       AND COALESCE(s.sale_date, ar.created_at::date) <= _as_of
       AND ar.amount - COALESCE(ar.paid,0) > 0.009
  )
  SELECT o.customer_id, COALESCE(c.name, 'No customer'),
    SUM(CASE WHEN days <= 0 THEN bal ELSE 0 END), SUM(CASE WHEN days BETWEEN 1 AND 30 THEN bal ELSE 0 END),
    SUM(CASE WHEN days BETWEEN 31 AND 60 THEN bal ELSE 0 END), SUM(CASE WHEN days BETWEEN 61 AND 90 THEN bal ELSE 0 END),
    SUM(CASE WHEN days BETWEEN 91 AND 120 THEN bal ELSE 0 END), SUM(CASE WHEN days > 120 THEN bal ELSE 0 END),
    SUM(bal), count(*)::int
  FROM open_ar o LEFT JOIN public.customers c ON c.id = o.customer_id
  GROUP BY o.customer_id, c.name ORDER BY SUM(bal) DESC;
$$;

-- transfers carry the actual cost the source engine (FIFO layers or average) took out
CREATE OR REPLACE FUNCTION public.sync_transfer_cost_basis() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE m record;
BEGIN
  SELECT unit_cost, total_cost, quantity INTO m FROM public.inventory_movements WHERE id = NEW.id;
  UPDATE public.stock_transfer_items SET unit_cost = ROUND(m.total_cost / NULLIF(m.quantity,0), 4)
   WHERE transfer_id = NEW.reference_id AND product_id = NEW.product_id AND variant_id IS NOT DISTINCT FROM NEW.variant_id
     AND received_quantity IS NULL;
  UPDATE public.stock_transfers t SET total_value = (SELECT COALESCE(SUM(quantity*unit_cost),0) FROM public.stock_transfer_items WHERE transfer_id = t.id)
   WHERE t.id = NEW.reference_id AND t.status = 'pending_receipt';
  RETURN NEW;
END $$;
CREATE TRIGGER zz_sync_transfer_cost_basis AFTER INSERT ON public.inventory_movements FOR EACH ROW
  WHEN (NEW.type = 'transfer_out' AND NEW.reference_type = 'stock_transfer') EXECUTE FUNCTION public.sync_transfer_cost_basis();
-- <<< END drizzle/migrations/0031_line_cogs_aging_transfer_cost_basis.sql

-- >>> BEGIN drizzle/migrations/0032_business_id_indexes_drop_qa_runner.sql
CREATE INDEX IF NOT EXISTS stock_counts_business_idx ON public.stock_counts (business_id);
CREATE INDEX IF NOT EXISTS stock_count_items_business_idx ON public.stock_count_items (business_id);
CREATE INDEX IF NOT EXISTS cash_registers_business_idx ON public.cash_registers (business_id);
CREATE INDEX IF NOT EXISTS register_movements_business_idx ON public.register_movements (business_id);
CREATE INDEX IF NOT EXISTS sale_payments_business_idx ON public.sale_payments (business_id, sale_id);
CREATE INDEX IF NOT EXISTS held_orders_business_idx ON public.held_orders (business_id);
CREATE INDEX IF NOT EXISTS bundle_components_business_idx ON public.bundle_components (business_id);
CREATE INDEX IF NOT EXISTS price_history_business_idx ON public.price_history (business_id);
CREATE INDEX IF NOT EXISTS addon_groups_business_idx ON public.addon_groups (business_id);
CREATE INDEX IF NOT EXISTS addon_options_business_idx ON public.addon_options (business_id);
CREATE INDEX IF NOT EXISTS addon_option_components_business_idx ON public.addon_option_components (business_id);
CREATE INDEX IF NOT EXISTS product_addon_groups_business_idx ON public.product_addon_groups (business_id);
CREATE INDEX IF NOT EXISTS sale_item_addons_business_idx ON public.sale_item_addons (business_id);
CREATE INDEX IF NOT EXISTS wastage_entries_business_idx ON public.wastage_entries (business_id);
CREATE INDEX IF NOT EXISTS production_orders_business_idx ON public.production_orders (business_id);
CREATE INDEX IF NOT EXISTS cost_history_business_idx ON public.cost_history (business_id);
CREATE INDEX IF NOT EXISTS batches_business_idx ON public.batches (business_id);
CREATE INDEX IF NOT EXISTS unit_conversions_business_idx ON public.unit_conversions (business_id);
CREATE INDEX IF NOT EXISTS billing_invoices_business_idx ON public.billing_invoices (business_id);
CREATE INDEX IF NOT EXISTS subscription_events_business_idx ON public.subscription_events (business_id);
CREATE INDEX IF NOT EXISTS affiliate_commissions_business_idx ON public.affiliate_commissions (business_id);
CREATE INDEX IF NOT EXISTS subscription_payments_business_idx ON public.subscription_payments (business_id);
CREATE INDEX IF NOT EXISTS z_readings_business_idx ON public.z_readings (business_id, reading_date DESC);
-- <<< END drizzle/migrations/0032_business_id_indexes_drop_qa_runner.sql

-- >>> BEGIN drizzle/migrations/0033_vat_exempt_business_classification.sql
CREATE OR REPLACE FUNCTION public.snapshot_sale_on_post()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE comp public.business_compliance%ROWTYPE; c record; base numeric; ex numeric; zr numeric; is_sale boolean;
BEGIN
  IF NEW.inventory_posted AND NOT COALESCE(OLD.inventory_posted,false) THEN
    is_sale := NEW.document_type IN ('sale','pos_sale');
    INSERT INTO public.business_compliance (business_id) VALUES (NEW.business_id) ON CONFLICT DO NOTHING;
    SELECT * INTO comp FROM public.business_compliance WHERE business_id = NEW.business_id FOR UPDATE;
    IF NEW.customer_id IS NOT NULL THEN
      SELECT name, tax_id INTO c FROM public.customers WHERE id = NEW.customer_id;
      NEW.customer_name_snapshot := c.name; NEW.customer_tin_snapshot := c.tax_id;
    END IF;
    base := GREATEST(COALESCE(NEW.subtotal,0) - COALESCE(NEW.discount,0), 0);
    IF comp.is_vat_registered THEN
      SELECT COALESCE(SUM(CASE WHEN tax_type='VAT_EXEMPT' OR (tax_type IS NULL AND COALESCE(tax_rate,0)=0) THEN quantity*unit_price - COALESCE(discount,0) END),0),
             COALESCE(SUM(CASE WHEN tax_type='ZERO_RATED' THEN quantity*unit_price - COALESCE(discount,0) END),0)
        INTO ex, zr FROM public.sale_items WHERE sale_id = NEW.id;
      NEW.vat_exempt_amount := LEAST(ex, base); NEW.zero_rated_amount := LEAST(zr, base - NEW.vat_exempt_amount);
      NEW.vatable_amount := GREATEST(base - NEW.vat_exempt_amount - NEW.zero_rated_amount, 0);
      NEW.vat_amount := COALESCE(NEW.tax,0); NEW.non_vat_amount := 0;
    ELSIF comp.vat_registration_type = 'vat_exempt' THEN
      -- VAT-exempt business: no output VAT, and sales are reported as VAT-exempt, not as ordinary non-VAT sales.
      NEW.vatable_amount := 0; NEW.vat_amount := 0; NEW.zero_rated_amount := 0;
      NEW.vat_exempt_amount := base; NEW.non_vat_amount := 0;
    ELSE
      NEW.vatable_amount := 0; NEW.vat_amount := 0; NEW.vat_exempt_amount := 0; NEW.zero_rated_amount := 0;
      NEW.non_vat_amount := base;
    END IF;
    IF is_sale THEN
      NEW.grand_total_before := comp.last_grand_total;
      NEW.grand_total_after := comp.last_grand_total + COALESCE(NEW.total,0);
      UPDATE public.business_compliance SET last_grand_total = NEW.grand_total_after WHERE business_id = NEW.business_id;
    END IF;
  END IF;
  RETURN NEW;
END $function$;

-- is_vat_registered must mean "charges output VAT"; only 'vat' qualifies.
UPDATE public.business_compliance SET is_vat_registered = (vat_registration_type = 'vat')
 WHERE is_vat_registered IS DISTINCT FROM (vat_registration_type = 'vat');
-- <<< END drizzle/migrations/0033_vat_exempt_business_classification.sql

-- >>> BEGIN drizzle/migrations/0034_drop_qa_test_helpers.sql
DROP FUNCTION IF EXISTS public._qa_run(text);
DROP FUNCTION IF EXISTS public._qa_as_user(uuid);
-- <<< END drizzle/migrations/0034_drop_qa_test_helpers.sql

-- >>> BEGIN drizzle/migrations/0035_lock_costing_method_with_stock.sql
-- Costing method may only change while the affected items hold no stock or open cost layers,
-- so historical FIFO layers and running averages are never reinterpreted under another method.
CREATE OR REPLACE FUNCTION public.business_has_costed_stock(_business_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.inventory_balances b JOIN public.products p ON p.id = b.product_id
     WHERE b.business_id = _business_id AND b.quantity <> 0 AND p.costing_method IS NULL
  ) OR EXISTS (
    SELECT 1 FROM public.inventory_cost_layers l JOIN public.products p ON p.id = l.product_id
     WHERE l.business_id = _business_id AND l.remaining_quantity > 0 AND p.costing_method IS NULL
  )
$$;
REVOKE ALL ON FUNCTION public.business_has_costed_stock(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.business_has_costed_stock(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_costing_method_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.costing_method IS NOT DISTINCT FROM OLD.costing_method THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'business_settings' THEN
    IF public.business_has_costed_stock(NEW.business_id) THEN
      RAISE EXCEPTION 'Costing method can''t change while items using it have stock on hand. Sell, transfer or adjust that stock to zero first, or set a costing method on new items only.'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM public.inventory_balances WHERE product_id = NEW.id AND quantity <> 0)
       OR EXISTS (SELECT 1 FROM public.inventory_cost_layers WHERE product_id = NEW.id AND remaining_quantity > 0) THEN
      RAISE EXCEPTION 'Costing method for % can''t change while it has stock on hand. Bring its stock to zero first.', NEW.name
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  PERFORM public.log_audit_event(NEW.business_id, 'SETTINGS_CHANGE', TG_TABLE_NAME, NEW.business_id::text,
    jsonb_build_object('costing_method', OLD.costing_method), jsonb_build_object('costing_method', NEW.costing_method));
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS guard_costing_method_change ON public.business_settings;
CREATE TRIGGER guard_costing_method_change BEFORE UPDATE OF costing_method ON public.business_settings
  FOR EACH ROW EXECUTE FUNCTION public.guard_costing_method_change();
DROP TRIGGER IF EXISTS guard_costing_method_change ON public.products;
CREATE TRIGGER guard_costing_method_change BEFORE UPDATE OF costing_method ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.guard_costing_method_change();
-- <<< END drizzle/migrations/0035_lock_costing_method_with_stock.sql

-- >>> BEGIN drizzle/migrations/0036_costing_guard_no_auth_dependency.sql
-- Settings/product changes are already audited by the generic row-change triggers; the guard only blocks.
CREATE OR REPLACE FUNCTION public.guard_costing_method_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.costing_method IS NOT DISTINCT FROM OLD.costing_method THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'business_settings' THEN
    IF public.business_has_costed_stock(NEW.business_id) THEN
      RAISE EXCEPTION 'Costing method can''t change while items using it have stock on hand. Sell, transfer or adjust that stock to zero first.'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM public.inventory_balances WHERE product_id = NEW.id AND quantity <> 0)
       OR EXISTS (SELECT 1 FROM public.inventory_cost_layers WHERE product_id = NEW.id AND remaining_quantity > 0) THEN
      RAISE EXCEPTION 'Costing method for % can''t change while it has stock on hand. Bring its stock to zero first.', NEW.name
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
-- <<< END drizzle/migrations/0036_costing_guard_no_auth_dependency.sql

-- >>> BEGIN drizzle/migrations/0038_cost_layers_honor_item_costing_method.sql
CREATE OR REPLACE FUNCTION public.apply_cost_layers()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  s integer := public.movement_sign(NEW.type);
  qty numeric := COALESCE(NEW.base_quantity, NEW.quantity);
  method text;
  need numeric;
  take numeric;
  cost_sum numeric := 0;
  layer record;
BEGIN
  -- Item-level costing method overrides the business default (set intentionally in the item form).
  SELECT COALESCE(p.costing_method, bs.costing_method) INTO method
    FROM public.business_settings bs LEFT JOIN public.products p ON p.id = NEW.product_id
   WHERE bs.business_id = NEW.business_id;

  IF s > 0 THEN
    INSERT INTO public.inventory_cost_layers
      (business_id, product_id, variant_id, warehouse_id, movement_id, quantity, remaining_quantity, unit_cost)
    VALUES (NEW.business_id, NEW.product_id, NEW.variant_id, NEW.warehouse_id, NEW.id, qty, qty, COALESCE(NEW.unit_cost, 0));
    RETURN NEW;
  END IF;

  IF s < 0 THEN
    need := qty;
    FOR layer IN
      SELECT * FROM public.inventory_cost_layers l
      WHERE l.business_id = NEW.business_id AND l.product_id = NEW.product_id
        AND l.variant_id IS NOT DISTINCT FROM NEW.variant_id
        AND l.warehouse_id IS NOT DISTINCT FROM NEW.warehouse_id
        AND l.remaining_quantity > 0
      ORDER BY l.created_at
    LOOP
      EXIT WHEN need <= 0;
      take := LEAST(need, layer.remaining_quantity);
      UPDATE public.inventory_cost_layers SET remaining_quantity = remaining_quantity - take WHERE id = layer.id;
      cost_sum := cost_sum + (take * layer.unit_cost);
      need := need - take;
    END LOOP;

    IF method = 'fifo' AND qty > 0 AND (qty - need) > 0 THEN
      UPDATE public.inventory_movements
        SET unit_cost = ROUND(cost_sum / NULLIF(qty - need, 0), 2), total_cost = cost_sum
        WHERE id = NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END; $function$;
-- <<< END drizzle/migrations/0038_cost_layers_honor_item_costing_method.sql

-- >>> BEGIN drizzle/migrations/0039_withholding_void_cannot_change_amounts_drop_qa.sql
CREATE OR REPLACE FUNCTION public.withholding_to_tax_txn()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'void' THEN RAISE EXCEPTION 'A voided certificate cannot be changed'; END IF;
    -- Amounts and parties are fixed once recorded, including in the same update that voids it.
    IF (NEW.taxable_amount, NEW.rate, NEW.withholding_amount, NEW.atc, NEW.payer_tin, NEW.payee_tin, NEW.payer_name, NEW.payee_name, NEW.period_from, NEW.period_to, NEW.direction, NEW.business_id)
       IS DISTINCT FROM (OLD.taxable_amount, OLD.rate, OLD.withholding_amount, OLD.atc, OLD.payer_tin, OLD.payee_tin, OLD.payer_name, OLD.payee_name, OLD.period_from, OLD.period_to, OLD.direction, OLD.business_id) THEN
      RAISE EXCEPTION 'Recorded certificates cannot be edited. Void it and record a new one.';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' OR (NEW.status = 'void' AND OLD.status <> 'void') THEN
    INSERT INTO public.tax_transactions (business_id, source_type, source_id, reference, tax_type, direction, taxable_amount, rate, tax_amount, counterparty_name, counterparty_tin, txn_date)
    VALUES (NEW.business_id, 'withholding_certificate', NEW.id, COALESCE(NEW.certificate_number, NEW.reference), 'WITHHOLDING',
            CASE WHEN NEW.direction='received' THEN 'withheld_by_customer' ELSE 'withheld_from_supplier' END,
            CASE WHEN TG_OP='INSERT' THEN NEW.taxable_amount ELSE -NEW.taxable_amount END, NEW.rate,
            CASE WHEN TG_OP='INSERT' THEN NEW.withholding_amount ELSE -NEW.withholding_amount END,
            CASE WHEN NEW.direction='received' THEN NEW.payer_name ELSE NEW.payee_name END,
            CASE WHEN NEW.direction='received' THEN NEW.payer_tin ELSE NEW.payee_tin END, NEW.period_to);
    PERFORM public._audit(NEW.business_id, CASE WHEN TG_OP='INSERT' THEN 'CREATE' ELSE 'VOID' END, 'withholding', NEW.id::text, NULL, to_jsonb(NEW));
  END IF;
  RETURN NEW;
END $function$;

-- The trigger runs AFTER; move the edit check to BEFORE so a rejected change never touches the row.
DROP TRIGGER IF EXISTS withholding_to_tax_txn_trg ON public.withholding_certificates;
CREATE TRIGGER withholding_to_tax_txn_trg AFTER INSERT OR UPDATE ON public.withholding_certificates
  FOR EACH ROW EXECUTE FUNCTION public.withholding_to_tax_txn();

DROP FUNCTION IF EXISTS public._qa_run(text);
DROP FUNCTION IF EXISTS public._qa_as_user(uuid);
-- <<< END drizzle/migrations/0039_withholding_void_cannot_change_amounts_drop_qa.sql

-- >>> BEGIN drizzle/migrations/0040_security_po_entitlement_price_guard_plan_ents.sql
CREATE OR REPLACE FUNCTION public.business_has_feature(_business_id uuid, _key text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s record; _plan uuid;
BEGIN
  SELECT plan_id, status, trial_ends_at INTO s FROM public.subscriptions WHERE business_id = _business_id LIMIT 1;
  IF FOUND AND s.status IN ('trialing','active','past_due')
     AND NOT (s.status = 'trialing' AND s.trial_ends_at IS NOT NULL AND s.trial_ends_at <= now()) THEN
    _plan := s.plan_id;
  ELSE
    SELECT id INTO _plan FROM public.subscription_plans WHERE slug = 'free' LIMIT 1;
  END IF;
  RETURN COALESCE((SELECT enabled FROM public.plan_entitlements WHERE plan_id = _plan AND feature_key = _key LIMIT 1), false);
END; $$;

DROP POLICY IF EXISTS "members read" ON public.purchase_orders;
DROP POLICY IF EXISTS "members insert" ON public.purchase_orders;
DROP POLICY IF EXISTS "members update" ON public.purchase_orders;
DROP POLICY IF EXISTS "members delete" ON public.purchase_orders;
CREATE POLICY "members read" ON public.purchase_orders FOR SELECT TO authenticated USING (is_business_member(business_id) AND business_has_feature(business_id,'purchase_orders'));
CREATE POLICY "members insert" ON public.purchase_orders FOR INSERT TO authenticated WITH CHECK (can_write_business(business_id) AND business_has_feature(business_id,'purchase_orders'));
CREATE POLICY "members update" ON public.purchase_orders FOR UPDATE TO authenticated USING (can_write_business(business_id) AND business_has_feature(business_id,'purchase_orders')) WITH CHECK (can_write_business(business_id) AND business_has_feature(business_id,'purchase_orders'));
CREATE POLICY "members delete" ON public.purchase_orders FOR DELETE TO authenticated USING (can_write_business(business_id) AND business_has_feature(business_id,'purchase_orders'));

DROP POLICY IF EXISTS "members read" ON public.purchase_order_items;
DROP POLICY IF EXISTS "members insert" ON public.purchase_order_items;
DROP POLICY IF EXISTS "members update" ON public.purchase_order_items;
DROP POLICY IF EXISTS "members delete" ON public.purchase_order_items;
CREATE POLICY "members read" ON public.purchase_order_items FOR SELECT TO authenticated USING (is_business_member(business_id) AND business_has_feature(business_id,'purchase_orders'));
CREATE POLICY "members insert" ON public.purchase_order_items FOR INSERT TO authenticated WITH CHECK (can_write_business(business_id) AND business_has_feature(business_id,'purchase_orders'));
CREATE POLICY "members update" ON public.purchase_order_items FOR UPDATE TO authenticated USING (can_write_business(business_id) AND business_has_feature(business_id,'purchase_orders')) WITH CHECK (can_write_business(business_id) AND business_has_feature(business_id,'purchase_orders'));
CREATE POLICY "members delete" ON public.purchase_order_items FOR DELETE TO authenticated USING (can_write_business(business_id) AND business_has_feature(business_id,'purchase_orders'));

CREATE OR REPLACE FUNCTION public.guard_sale_item_price()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE floor_price numeric; sp numeric; wp numeric; r app_role;
BEGIN
  IF auth.uid() IS NULL OR NEW.product_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.unit_price IS NOT DISTINCT FROM OLD.unit_price THEN RETURN NEW; END IF;
  IF NEW.variant_id IS NOT NULL THEN
    SELECT selling_price, wholesale_price INTO sp, wp FROM public.product_variants WHERE id = NEW.variant_id;
  END IF;
  IF sp IS NULL OR sp <= 0 THEN
    SELECT selling_price, wholesale_price INTO sp, wp FROM public.products WHERE id = NEW.product_id;
  END IF;
  IF COALESCE(sp,0) <= 0 THEN RETURN NEW; END IF;
  floor_price := CASE WHEN COALESCE(wp,0) > 0 THEN LEAST(sp, wp) ELSE sp END;
  IF COALESCE(NEW.unit_price,0) + 0.0001 >= floor_price THEN RETURN NEW; END IF;
  r := public.business_role(NEW.business_id);
  IF r IS NULL OR r NOT IN ('owner','admin','manager') THEN
    RAISE EXCEPTION 'Selling below the item price (%) needs manager approval', ROUND(floor_price,2);
  END IF;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS guard_sale_item_price_trg ON public.sale_items;
CREATE TRIGGER guard_sale_item_price_trg BEFORE INSERT OR UPDATE OF unit_price ON public.sale_items
FOR EACH ROW EXECUTE FUNCTION public.guard_sale_item_price();

DROP POLICY IF EXISTS "Anyone can read entitlements" ON public.plan_entitlements;
CREATE POLICY "Signed-in users read entitlements" ON public.plan_entitlements FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
-- <<< END drizzle/migrations/0040_security_po_entitlement_price_guard_plan_ents.sql

-- >>> BEGIN drizzle/migrations/0041_restrict_plan_entitlements_to_admins.sql
DROP POLICY "Signed-in users read entitlements" ON public.plan_entitlements;

CREATE POLICY "Platform admins read entitlements"
ON public.plan_entitlements
FOR SELECT
TO authenticated
USING (public.is_platform_admin());

-- Plan feature lists are shared catalog data, not user data. Signed-in users
-- read them through this fixed-shape function instead of the table directly.
CREATE OR REPLACE FUNCTION public.get_plan_entitlements()
RETURNS TABLE(plan_id uuid, feature_key text, enabled boolean, limit_value numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT pe.plan_id, pe.feature_key, pe.enabled, pe.limit_value
  FROM public.plan_entitlements pe
$$;

GRANT EXECUTE ON FUNCTION public.get_plan_entitlements() TO authenticated;
-- <<< END drizzle/migrations/0041_restrict_plan_entitlements_to_admins.sql

-- >>> BEGIN drizzle/migrations/0042_qrph_payments.sql
CREATE TABLE IF NOT EXISTS public.qrph_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  payment_intent_id text NOT NULL UNIQUE,
  paymongo_payment_id text UNIQUE,
  mode text NOT NULL DEFAULT 'test' CHECK (mode IN ('test','live')),
  amount_centavos integer NOT NULL CHECK (amount_centavos > 0),
  qr_image text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','expired')),
  expires_at timestamptz NOT NULL,
  paid_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX qrph_payments_invoice_idx ON public.qrph_payments(invoice_id);
CREATE INDEX qrph_payments_pending_idx ON public.qrph_payments(status, created_at) WHERE status = 'pending';

GRANT SELECT ON public.qrph_payments TO authenticated;
GRANT ALL ON public.qrph_payments TO service_role;
ALTER TABLE public.qrph_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read QR Ph payments" ON public.qrph_payments
  FOR SELECT TO authenticated USING (public.is_business_member(business_id));

ALTER TABLE public.qrph_payments REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE public.qrph_payments;

-- Idempotently settle a QR Ph payment: marks it paid (only if amount matches)
-- and posts the money to the linked sale (sale_payments) or the invoice.
CREATE OR REPLACE FUNCTION public.apply_qrph_payment(_intent_id text, _amount_centavos integer, _payment_id text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.qrph_payments%ROWTYPE; inv public.invoices%ROWTYPE; amt numeric;
BEGIN
  SELECT * INTO r FROM public.qrph_payments WHERE payment_intent_id = _intent_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'unknown'; END IF;
  IF r.status = 'paid' THEN RETURN 'duplicate'; END IF;
  IF _amount_centavos IS DISTINCT FROM r.amount_centavos THEN RETURN 'amount_mismatch'; END IF;
  amt := r.amount_centavos / 100.0;
  UPDATE public.qrph_payments SET status='paid', paid_at=now(), paymongo_payment_id=_payment_id, updated_at=now() WHERE id=r.id;
  SELECT * INTO inv FROM public.invoices WHERE id = r.invoice_id;
  IF inv.sale_id IS NOT NULL THEN
    INSERT INTO public.sale_payments(business_id, sale_id, method, amount, tendered, change_given, reference, notes, paid_at)
    VALUES (r.business_id, inv.sale_id, 'qrph', amt, amt, 0, _payment_id, 'QR Ph via PayMongo', now());
    UPDATE public.invoices SET paid = LEAST(COALESCE(paid,0) + amt, total) WHERE id = inv.id;
  ELSE
    UPDATE public.invoices SET paid = LEAST(COALESCE(paid,0) + amt, total) WHERE id = inv.id;
  END IF;
  RETURN 'paid';
END $$;
REVOKE ALL ON FUNCTION public.apply_qrph_payment(text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_qrph_payment(text, integer, text) TO service_role;
-- <<< END drizzle/migrations/0042_qrph_payments.sql

-- >>> BEGIN drizzle/migrations/0043_plan_sync_price_tracking.sql
ALTER TABLE public.subscription_plans ADD COLUMN IF NOT EXISTS paymongo_synced_price numeric, ADD COLUMN IF NOT EXISTS paymongo_test_synced_price numeric;
-- <<< END drizzle/migrations/0043_plan_sync_price_tracking.sql

-- >>> BEGIN drizzle/migrations/0044_platform_admin_allowlist_autoprovision.sql
CREATE OR REPLACE FUNCTION public.provision_allowlisted_platform_admin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.email IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.platform_admin_allowlist a WHERE lower(a.email) = lower(NEW.email)
  ) THEN
    INSERT INTO public.platform_admins (user_id, role, status)
    VALUES (NEW.id, 'superadmin', 'active')
    ON CONFLICT (user_id) DO UPDATE SET status = 'active', role = 'superadmin';
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS on_auth_user_provision_platform_admin ON auth.users;
CREATE TRIGGER on_auth_user_provision_platform_admin
  AFTER INSERT OR UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.provision_allowlisted_platform_admin();

-- Backfill: remove admin rows for deleted accounts, provision current allowlisted accounts
DELETE FROM public.platform_admins pa
WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = pa.user_id);

INSERT INTO public.platform_admins (user_id, role, status)
SELECT u.id, 'superadmin', 'active'
FROM auth.users u
JOIN public.platform_admin_allowlist a ON lower(a.email) = lower(u.email)
ON CONFLICT (user_id) DO UPDATE SET status = 'active', role = 'superadmin';
-- <<< END drizzle/migrations/0044_platform_admin_allowlist_autoprovision.sql

-- >>> BEGIN drizzle/migrations/0045_billing_checkouts_qrph.sql
ALTER TABLE public.billing_checkouts DROP CONSTRAINT IF EXISTS billing_checkouts_payment_method_type_check;
ALTER TABLE public.billing_checkouts ADD CONSTRAINT billing_checkouts_payment_method_type_check
  CHECK (payment_method_type IS NULL OR payment_method_type = ANY (ARRAY['card','paymaya','checkout_session','qrph']));
ALTER TABLE public.billing_checkouts
  ADD COLUMN IF NOT EXISTS amount_centavos integer,
  ADD COLUMN IF NOT EXISTS qr_image text,
  ADD COLUMN IF NOT EXISTS paymongo_payment_id text;
CREATE UNIQUE INDEX IF NOT EXISTS billing_checkouts_payment_id_uniq ON public.billing_checkouts(paymongo_payment_id) WHERE paymongo_payment_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS billing_checkouts_qrph_intent_uniq ON public.billing_checkouts(paymongo_payment_intent_id) WHERE payment_method_type = 'qrph' AND paymongo_payment_intent_id IS NOT NULL;
-- <<< END drizzle/migrations/0045_billing_checkouts_qrph.sql

-- >>> BEGIN drizzle/migrations/0046_security_entitlements_admin_verified.sql
DROP POLICY IF EXISTS "members insert" ON public.invoices;
DROP POLICY IF EXISTS "members update" ON public.invoices;
CREATE POLICY "members insert" ON public.invoices FOR INSERT TO authenticated
  WITH CHECK (public.can_write_business(business_id) AND public.business_has_feature(business_id,'invoices'));
CREATE POLICY "members update" ON public.invoices FOR UPDATE TO authenticated
  USING (public.can_write_business(business_id) AND public.business_has_feature(business_id,'invoices'))
  WITH CHECK (public.can_write_business(business_id) AND public.business_has_feature(business_id,'invoices'));

DROP POLICY IF EXISTS "members read logs" ON public.audit_logs;
CREATE POLICY "members read logs" ON public.audit_logs FOR SELECT TO authenticated
  USING (public.is_business_member(business_id) AND public.business_has_feature(business_id,'audit_logs'));

CREATE OR REPLACE FUNCTION public.provision_allowlisted_platform_admin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.email IS NOT NULL AND NEW.email_confirmed_at IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.platform_admin_allowlist a WHERE lower(a.email) = lower(NEW.email)
  ) THEN
    INSERT INTO public.platform_admins (user_id, role, status)
    VALUES (NEW.id, 'superadmin', 'active')
    ON CONFLICT (user_id) DO UPDATE SET status = 'active', role = 'superadmin';
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS on_auth_user_provision_platform_admin ON auth.users;
CREATE TRIGGER on_auth_user_provision_platform_admin
  AFTER INSERT OR UPDATE OF email, email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.provision_allowlisted_platform_admin();

UPDATE public.platform_admins pa SET status = 'suspended'
FROM auth.users u
WHERE u.id = pa.user_id AND u.email_confirmed_at IS NULL AND pa.status = 'active';
-- <<< END drizzle/migrations/0046_security_entitlements_admin_verified.sql

-- >>> BEGIN drizzle/migrations/0047_sale_bom_finished_goods_and_delete_guard.sql
CREATE OR REPLACE FUNCTION public.complete_sale(_sale_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  s public.sales%ROWTYPE;
  bs public.business_settings%ROWTYPE;
  it record; comp record;
  cost numeric; total_cogs numeric := 0; outstanding numeric; need numeric;
  fg_qty numeric; fg_cost numeric; from_stock numeric; remaining numeric;
  cust public.customers%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Sale not found'; END IF;
  IF NOT public.can_write_business(s.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF s.inventory_posted THEN RAISE EXCEPTION 'This sale was already completed'; END IF;
  IF s.status = 'voided' OR s.status = 'cancelled' THEN RAISE EXCEPTION 'Cannot complete a % sale', s.status; END IF;
  IF s.total < 0 THEN RAISE EXCEPTION 'Sale total cannot be negative'; END IF;
  -- Idempotency: never post stock twice for the same sale.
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

  FOR it IN SELECT si.*, p.has_bom, p.inventory_model, p.average_cost, p.standard_cost, p.cost_price,
                   v.cost_price AS variant_cost, p.item_type AS item_type,
                   p.costing_method AS item_costing, p.last_purchase_cost AS p_lpc, v.last_purchase_cost AS v_lpc,
                   p.consumption_mode, p.output_quantity,
                   EXISTS (SELECT 1 FROM public.bundle_components bc WHERE bc.bundle_product_id = p.id AND bc.business_id = s.business_id) AS has_components
              FROM public.sale_items si JOIN public.products p ON p.id = si.product_id AND p.business_id = s.business_id
              LEFT JOIN public.product_variants v ON v.id = si.variant_id
             WHERE si.sale_id = _sale_id LOOP

    IF it.item_type = 'bundle' AND NOT it.has_components THEN
      RAISE EXCEPTION 'Bundle has no components';
    END IF;

    -- Made-to-order: deduct components. Finished stock already produced for this
    -- item (e.g. made in batches before its type changed) is sold first so the
    -- ingredients are never deducted twice.
    IF it.has_components AND COALESCE(it.consumption_mode, 'on_sale') = 'on_sale' THEN
      IF COALESCE(bs.track_quantity, true) THEN
        SELECT COALESCE(SUM(b.quantity), 0),
               COALESCE(SUM(b.quantity * b.average_cost) / NULLIF(SUM(b.quantity), 0), 0)
          INTO fg_qty, fg_cost
          FROM public.inventory_balances b
         WHERE b.business_id = s.business_id AND b.product_id = it.product_id
           AND b.variant_id IS NOT DISTINCT FROM it.variant_id
           AND b.warehouse_id IS NOT DISTINCT FROM s.location_id AND b.quantity > 0;
        from_stock := LEAST(GREATEST(fg_qty, 0), it.quantity);
        remaining := it.quantity - from_stock;

        IF from_stock > 0 THEN
          fg_cost := COALESCE(NULLIF(fg_cost, 0), it.variant_cost, it.average_cost, it.cost_price, 0);
          INSERT INTO public.inventory_movements
            (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit,
             unit_cost, total_cost, reference, reference_type, reference_id, movement_date, notes, created_by)
          VALUES (s.business_id, it.product_id, it.variant_id, s.location_id, 'sale',
                  from_stock, from_stock, it.unit, fg_cost, fg_cost * from_stock,
                  s.sale_number, 'sale', s.id, s.sale_date, 'Sale ' || s.sale_number || ' (from produced stock)',
                  COALESCE(s.created_by, auth.uid()));
        END IF;

        IF remaining > 0 THEN
          FOR comp IN SELECT bc.component_product_id, bc.variant_id, bc.quantity, bc.waste_percent, p.unit,
                             COALESCE(NULLIF(b.average_cost, 0), NULLIF(v.cost_price, 0),
                                      CASE WHEN bc.variant_id IS NULL THEN COALESCE(NULLIF(p.average_cost, 0), p.cost_price) END, 0) AS component_cost
                        FROM public.bundle_components bc
                        JOIN public.products p ON p.id = bc.component_product_id AND p.business_id = s.business_id
                        LEFT JOIN public.product_variants v ON v.id = bc.variant_id
                        LEFT JOIN public.inventory_balances b ON b.business_id = s.business_id
                          AND b.product_id = p.id AND b.variant_id IS NOT DISTINCT FROM bc.variant_id
                          AND b.warehouse_id IS NOT DISTINCT FROM s.location_id AND b.batch_id IS NULL
                       WHERE bc.bundle_product_id = it.product_id AND bc.business_id = s.business_id LOOP
            need := ROUND(comp.quantity * (1 + COALESCE(comp.waste_percent,0) / 100) / NULLIF(COALESCE(it.output_quantity,1), 0) * remaining, 4);
            INSERT INTO public.inventory_movements
              (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit, unit_cost, total_cost,
               reference, reference_type, reference_id, movement_date, notes, created_by)
            VALUES (s.business_id, comp.component_product_id, comp.variant_id, s.location_id, 'consumption',
                    need, need, comp.unit, comp.component_cost, comp.component_cost * need,
                    s.sale_number, 'sale', s.id, s.sale_date,
                    'Component for ' || s.sale_number, COALESCE(s.created_by, auth.uid()));
            total_cogs := total_cogs + comp.component_cost * need;
          END LOOP;
        END IF;
      END IF;
      CONTINUE;
    END IF;
    CONTINUE WHEN it.inventory_model IN ('service','non_stock','digital');
    IF NOT COALESCE(bs.track_quantity, true) THEN CONTINUE; END IF;

    -- Legacy recipes: only consume ingredients for made-to-order items. Items
    -- produced ahead (on_production) always sell their finished stock.
    IF it.has_bom AND COALESCE(it.consumption_mode, 'on_sale') <> 'on_production'
       AND COALESCE(bs.sales_bom_mode, 'finished_good') = 'consume_components' THEN
      FOR comp IN SELECT bi.component_product_id, bi.quantity, b.output_quantity
                    FROM public.bill_of_materials b JOIN public.bom_items bi ON bi.bom_id = b.id
                   WHERE b.product_id = it.product_id AND b.business_id = s.business_id LIMIT 200 LOOP
        SELECT COALESCE(NULLIF(average_cost,0), cost_price, 0) INTO cost FROM public.products
         WHERE id = comp.component_product_id AND business_id = s.business_id;
        need := ROUND(comp.quantity / NULLIF(COALESCE(comp.output_quantity,1),0) * it.quantity, 4);
        INSERT INTO public.inventory_movements
          (business_id, product_id, warehouse_id, type, quantity, base_quantity, unit_cost, total_cost,
           reference, reference_type, reference_id, movement_date, notes, created_by)
        VALUES (s.business_id, comp.component_product_id, s.location_id, 'consumption',
                need, need, cost, cost * need, s.sale_number, 'sale', s.id, s.sale_date,
                'Recipe consumption for ' || s.sale_number, COALESCE(s.created_by, auth.uid()));
        total_cogs := total_cogs + (cost * need);
      END LOOP;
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
      SELECT COALESCE(b.average_cost, 0) INTO cost FROM public.inventory_balances b
       WHERE b.business_id = s.business_id AND b.product_id = it.product_id
         AND b.variant_id IS NOT DISTINCT FROM it.variant_id
         AND b.warehouse_id IS NOT DISTINCT FROM s.location_id
       ORDER BY (b.batch_id IS NULL) DESC LIMIT 1;
      cost := CASE WHEN it.variant_id IS NOT NULL
                   THEN COALESCE(NULLIF(cost, 0), it.variant_cost, 0)
                   ELSE COALESCE(NULLIF(cost, 0), it.average_cost, it.cost_price, 0) END;
    END IF;

    INSERT INTO public.inventory_movements
      (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit,
       unit_cost, total_cost, reference, reference_type, reference_id, movement_date, notes, created_by)
    VALUES (s.business_id, it.product_id, it.variant_id, s.location_id, 'sale',
            it.quantity, it.quantity, it.unit, cost, cost * it.quantity,
            s.sale_number, 'sale', s.id, s.sale_date, 'Sale ' || s.sale_number,
            COALESCE(s.created_by, auth.uid()));
  END LOOP;

  SELECT COALESCE(SUM(COALESCE(total_cost, unit_cost * quantity)), 0) INTO cost
    FROM public.inventory_movements WHERE reference_id = s.id AND reference_type = 'sale';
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
    FROM public.sale_payments WHERE sale_id = s.id AND method = 'cash' AND NOT is_refund
   HAVING SUM(amount) > 0;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (s.business_id, auth.uid(), 'sale_completed', 'sales', s.sale_number,
          jsonb_build_object('total', s.total, 'cogs', total_cogs, 'location', s.location_id));
END; $function$;

-- Confirmed (non-draft) sales can never be deleted; void/refund instead.
CREATE OR REPLACE FUNCTION public.guard_posted_sale()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF current_setting('app.fin_bypass', true) = 'on' THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.inventory_posted OR COALESCE(OLD.status, 'draft') NOT IN ('draft', 'quote', 'quotation', 'held') THEN
      RAISE EXCEPTION 'Confirmed sale % cannot be deleted. Void or refund it instead.', OLD.sale_number;
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.inventory_posted AND (
     (NEW.subtotal, NEW.discount, NEW.tax, NEW.total, NEW.cost_total, NEW.sale_number, NEW.customer_id, NEW.sale_date, NEW.shipping, NEW.other_charges,
      NEW.vatable_amount, NEW.vat_amount, NEW.vat_exempt_amount, NEW.zero_rated_amount, NEW.grand_total_before, NEW.grand_total_after, NEW.business_id)
     IS DISTINCT FROM
     (OLD.subtotal, OLD.discount, OLD.tax, OLD.total, OLD.cost_total, OLD.sale_number, OLD.customer_id, OLD.sale_date, OLD.shipping, OLD.other_charges,
      OLD.vatable_amount, OLD.vat_amount, OLD.vat_exempt_amount, OLD.zero_rated_amount, OLD.grand_total_before, OLD.grand_total_after, OLD.business_id)) THEN
    RAISE EXCEPTION 'Posted sale % is locked. Use void or refund instead.', OLD.sale_number;
  END IF;
  IF OLD.status = 'voided' AND NEW.status IS DISTINCT FROM 'voided' THEN
    RAISE EXCEPTION 'A voided sale cannot be reopened';
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.guard_posted_sale_payment_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF current_setting('app.fin_bypass', true) = 'on' THEN RETURN OLD; END IF;
  IF EXISTS (SELECT 1 FROM public.sales WHERE id = OLD.sale_id
               AND (inventory_posted OR COALESCE(status,'draft') NOT IN ('draft','quote','quotation','held'))) THEN
    RAISE EXCEPTION 'Payments of a confirmed sale cannot be deleted. Record a refund instead.';
  END IF;
  RETURN OLD;
END $function$;

DROP TRIGGER IF EXISTS guard_posted_sale_payment_delete_trg ON public.sale_payments;
CREATE TRIGGER guard_posted_sale_payment_delete_trg BEFORE DELETE ON public.sale_payments
  FOR EACH ROW EXECUTE FUNCTION public.guard_posted_sale_payment_delete();
-- <<< END drizzle/migrations/0047_sale_bom_finished_goods_and_delete_guard.sql

-- >>> BEGIN drizzle/migrations/0048_team_invitations.sql
CREATE TABLE IF NOT EXISTS public.team_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  email text NOT NULL,
  role public.app_role NOT NULL DEFAULT 'employee',
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','revoked')),
  invited_by uuid,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  accepted_by uuid,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (role <> 'owner')
);
CREATE UNIQUE INDEX team_invitations_one_pending ON public.team_invitations (business_id, lower(email)) WHERE status = 'pending';
CREATE INDEX team_invitations_business ON public.team_invitations (business_id);

GRANT SELECT ON public.team_invitations TO authenticated;
GRANT ALL ON public.team_invitations TO service_role;
ALTER TABLE public.team_invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins read invitations" ON public.team_invitations FOR SELECT TO authenticated
  USING (public.is_business_admin(business_id));

-- Public lookup by raw token: returns only what the accept page needs.
CREATE OR REPLACE FUNCTION public.get_team_invitation(_token text)
RETURNS TABLE(business_name text, email text, role public.app_role, status text, expired boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.name, i.email, i.role, i.status, (i.expires_at < now())
  FROM public.team_invitations i JOIN public.businesses b ON b.id = i.business_id
  WHERE i.token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex')
$$;
REVOKE ALL ON FUNCTION public.get_team_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_team_invitation(text) TO anon, authenticated;

-- Accept: signed-in user whose verified email matches joins the inviting business.
CREATE OR REPLACE FUNCTION public.accept_team_invitation(_token text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _inv public.team_invitations;
  _uid uuid := auth.uid();
  _email text;
  _confirmed timestamptz;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Please sign in to accept this invitation'; END IF;
  SELECT lower(u.email), u.email_confirmed_at INTO _email, _confirmed FROM auth.users u WHERE u.id = _uid;
  SELECT * INTO _inv FROM public.team_invitations
    WHERE token_hash = encode(sha256(convert_to(_token, 'UTF8')), 'hex') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This invitation link is not valid'; END IF;
  IF _inv.status = 'revoked' THEN RAISE EXCEPTION 'This invitation was cancelled'; END IF;
  IF _inv.status = 'accepted' THEN
    IF _inv.accepted_by = _uid THEN RETURN _inv.business_id; END IF;
    RAISE EXCEPTION 'This invitation was already used';
  END IF;
  IF _inv.expires_at < now() THEN RAISE EXCEPTION 'This invitation has expired. Ask for a new one'; END IF;
  IF _confirmed IS NULL THEN RAISE EXCEPTION 'Please confirm your email first'; END IF;
  IF lower(_inv.email) <> _email THEN
    RAISE EXCEPTION 'This invitation was sent to a different email address';
  END IF;

  INSERT INTO public.user_businesses (user_id, business_id, role, status)
  VALUES (_uid, _inv.business_id, _inv.role, 'active')
  ON CONFLICT (user_id, business_id) DO UPDATE
    SET role = CASE WHEN public.user_businesses.role = 'owner' THEN 'owner'::public.app_role ELSE EXCLUDED.role END,
        status = 'active';

  UPDATE public.team_invitations SET status = 'accepted', accepted_by = _uid, accepted_at = now(), updated_at = now()
    WHERE id = _inv.id;
  RETURN _inv.business_id;
END $$;
REVOKE ALL ON FUNCTION public.accept_team_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_team_invitation(text) TO authenticated;
-- <<< END drizzle/migrations/0048_team_invitations.sql

-- >>> BEGIN drizzle/migrations/0049_sale_header_totals_and_credit_guard.sql
-- Security hardening:
-- 1. Sale header money fields must be derived from sale_items, not caller-supplied.
--    Any workspace writer could previously insert a sales header with a lowered
--    subtotal/total while keeping items at their listed prices.
-- 2. Customer credit limits may only be set by owners/admins/managers
--    (can_manage_sensitive), not by any workspace member with write access.

-- ============ 1. Sale header vs sale_items totals guard ============
CREATE OR REPLACE FUNCTION public.enforce_sale_header_totals(_sale_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  s public.sales%ROWTYPE;
  item_net numeric;
  item_disc numeric;
  item_tax numeric;
  order_disc numeric;
  scale numeric;
  exp_subtotal numeric;
  exp_discount numeric;
  exp_tax numeric;
  exp_total numeric;
  tol constant numeric := 0.02;
BEGIN
  SELECT * INTO s FROM public.sales WHERE id = _sale_id;
  IF s.id IS NULL THEN RETURN; END IF;
  -- Only revenue documents are locked; returns/quotes/orders keep their own maths.
  IF s.document_type NOT IN ('sale','pos_sale') THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.sale_items WHERE sale_id = _sale_id) THEN RETURN; END IF;

  -- Per line, net = total - tax holds for both tax-exclusive and tax-inclusive maths.
  SELECT COALESCE(SUM(COALESCE(total,0) - COALESCE(tax,0)), 0),
         COALESCE(SUM(COALESCE(discount,0)), 0),
         COALESCE(SUM(COALESCE(tax,0)), 0)
    INTO item_net, item_disc, item_tax
    FROM public.sale_items WHERE sale_id = _sale_id;

  exp_subtotal := ROUND(item_net, 2);
  IF s.discount_type = 'percent' THEN
    order_disc := ROUND(exp_subtotal * LEAST(GREATEST(COALESCE(s.discount_value,0),0), 100) / 100, 2);
  ELSE
    order_disc := ROUND(LEAST(GREATEST(COALESCE(s.discount_value,0),0), exp_subtotal), 2);
  END IF;
  exp_discount := ROUND(item_disc + order_disc, 2);
  scale := CASE WHEN exp_subtotal > 0 THEN (exp_subtotal - order_disc) / exp_subtotal ELSE 1 END;
  exp_tax := ROUND(item_tax * scale, 2);
  exp_total := GREATEST(ROUND(exp_subtotal - order_disc + exp_tax
                              + COALESCE(s.shipping,0) + COALESCE(s.other_charges,0), 2), 0);

  IF abs(exp_subtotal - COALESCE(s.subtotal,0)) > tol
     OR abs(exp_discount - COALESCE(s.discount,0)) > tol
     OR abs(exp_tax - COALESCE(s.tax,0)) > tol
     OR abs(exp_total - COALESCE(s.total,0)) > tol THEN
    RAISE EXCEPTION 'Sale % header totals must match its items (expected subtotal %, discount %, tax %, total %)',
      s.sale_number, exp_subtotal, exp_discount, exp_tax, exp_total;
  END IF;
END; $$;

-- Immediate check whenever a sale row is written and it already carries items.
CREATE OR REPLACE FUNCTION public.trg_enforce_sale_header_totals()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.enforce_sale_header_totals(NEW.id);
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS sale_header_totals_trg ON public.sales;
CREATE TRIGGER sale_header_totals_trg BEFORE INSERT OR UPDATE ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_sale_header_totals();

-- Deferred check so a sale and its batch of items (written in separate requests
-- by the app) are validated against each other once both are visible.
CREATE OR REPLACE FUNCTION public.trg_enforce_sale_header_totals_item()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.enforce_sale_header_totals(COALESCE(NEW.sale_id, OLD.sale_id));
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS sale_items_header_totals_ins_trg ON public.sale_items;
CREATE CONSTRAINT TRIGGER sale_items_header_totals_ins_trg AFTER INSERT ON public.sale_items
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_sale_header_totals_item();

DROP TRIGGER IF EXISTS sale_items_header_totals_upd_trg ON public.sale_items;
CREATE CONSTRAINT TRIGGER sale_items_header_totals_upd_trg AFTER UPDATE ON public.sale_items
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_sale_header_totals_item();

DROP TRIGGER IF EXISTS sale_items_header_totals_del_trg ON public.sale_items;
CREATE CONSTRAINT TRIGGER sale_items_header_totals_del_trg AFTER DELETE ON public.sale_items
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.trg_enforce_sale_header_totals_item();

REVOKE ALL ON FUNCTION public.enforce_sale_header_totals(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_enforce_sale_header_totals() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_enforce_sale_header_totals_item() FROM PUBLIC, anon, authenticated;

-- ============ 2. Customer credit limit role gate ============
CREATE OR REPLACE FUNCTION public.guard_customer_credit_role()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF COALESCE(NEW.credit_limit, 0) > 0
     OR (TG_OP = 'UPDATE' AND COALESCE(OLD.credit_limit,0) IS DISTINCT FROM COALESCE(NEW.credit_limit,0)) THEN
    IF NOT public.can_manage_sensitive(NEW.business_id) THEN
      RAISE EXCEPTION 'Only owners, admins and managers can set a customer credit limit';
    END IF;
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS guard_customer_credit_role_trg ON public.customers;
CREATE TRIGGER guard_customer_credit_role_trg BEFORE INSERT OR UPDATE OF credit_limit ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.guard_customer_credit_role();

REVOKE ALL ON FUNCTION public.guard_customer_credit_role() FROM PUBLIC, anon, authenticated;
-- <<< END drizzle/migrations/0049_sale_header_totals_and_credit_guard.sql

-- >>> BEGIN drizzle/migrations/0050_credit_role_guard_scope_fix.sql
CREATE OR REPLACE FUNCTION public.guard_customer_credit_role()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  -- Inserts need a manager only when a limit is actually granted; updates only
  -- when the limit changes, so editing other fields stays open to everyone.
  IF (TG_OP = 'INSERT' AND COALESCE(NEW.credit_limit, 0) > 0)
     OR (TG_OP = 'UPDATE' AND NEW.credit_limit IS DISTINCT FROM OLD.credit_limit) THEN
    IF NOT public.can_manage_sensitive(NEW.business_id) THEN
      RAISE EXCEPTION 'Only owners, admins and managers can set a customer credit limit';
    END IF;
  END IF;
  RETURN NEW;
END; $$;
-- <<< END drizzle/migrations/0050_credit_role_guard_scope_fix.sql

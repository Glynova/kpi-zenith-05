-- Payment-gated, tenant-safe external order lifecycle.
-- Review-only: do not apply until its prerequisites are present in the selected migration stream.
-- The Drizzle history currently does not define create_sale or inventory_reservations;
-- the preflight below deliberately fails closed until those dependencies are reconciled.

DO $$
BEGIN
  IF to_regclass('public.inventory_reservations') IS NULL
     OR to_regprocedure('public.create_sale(jsonb,jsonb,jsonb)') IS NULL
     OR to_regprocedure('public.complete_sale(uuid)') IS NULL
     OR to_regprocedure('public.next_doc_number(uuid,text)') IS NULL
     OR to_regprocedure('public.sale_line_totals(numeric,numeric,numeric,text,numeric,boolean)') IS NULL THEN
    RAISE EXCEPTION
      'Commerce Phase B requires inventory_reservations, create_sale, complete_sale, next_doc_number, and sale_line_totals';
  END IF;
END;
$$;

ALTER TABLE public.inventory_reservations
  ADD COLUMN external_order_id uuid,
  ADD COLUMN external_order_line_id uuid;

ALTER TABLE public.inventory_reservations
  ADD CONSTRAINT inventory_reservations_commerce_order_fk
    FOREIGN KEY (external_order_id, business_id)
    REFERENCES public.external_orders(id, business_id) ON DELETE CASCADE NOT VALID,
  ADD CONSTRAINT inventory_reservations_commerce_line_fk
    FOREIGN KEY (external_order_line_id, business_id, external_order_id)
    REFERENCES public.external_order_lines(id, business_id, external_order_id) ON DELETE CASCADE NOT VALID,
  ADD CONSTRAINT inventory_reservations_commerce_product_fk
    FOREIGN KEY (product_id, business_id)
    REFERENCES public.products(id, business_id) NOT VALID,
  ADD CONSTRAINT inventory_reservations_commerce_variant_fk
    FOREIGN KEY (variant_id, business_id, product_id)
    REFERENCES public.product_variants(id, business_id, product_id) NOT VALID,
  ADD CONSTRAINT inventory_reservations_commerce_warehouse_fk
    FOREIGN KEY (warehouse_id, business_id)
    REFERENCES public.warehouses(id, business_id) NOT VALID,
  ADD CONSTRAINT inventory_reservations_commerce_required_keys_ck
    CHECK (
      external_order_id IS NULL
      OR (external_order_line_id IS NOT NULL AND warehouse_id IS NOT NULL)
    ) NOT VALID;

CREATE UNIQUE INDEX inventory_reservations_external_line_uq
  ON public.inventory_reservations (external_order_line_id)
  WHERE external_order_line_id IS NOT NULL;
CREATE INDEX inventory_reservations_commerce_stock_idx
  ON public.inventory_reservations (business_id, product_id, variant_id, warehouse_id, status);
CREATE INDEX inventory_reservations_commerce_order_idx
  ON public.inventory_reservations (external_order_id, status)
  WHERE external_order_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.guard_active_inventory_reservation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  p public.products%ROWTYPE;
  on_hand numeric;
  other_reserved numeric;
  excluded_reservation_id uuid;
BEGIN
  IF NEW.status <> 'active' THEN RETURN NEW; END IF;
  IF NEW.external_order_id IS NOT NULL AND auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'External reservations are created only by the commerce service';
  END IF;
  IF COALESCE(NEW.quantity, 0) <= 0 THEN
    RAISE EXCEPTION 'Reservation quantity must be positive';
  END IF;
  IF NEW.external_order_id IS NOT NULL
     AND (NEW.external_order_line_id IS NULL OR NEW.warehouse_id IS NULL) THEN
    RAISE EXCEPTION 'Commerce reservations require an order line and warehouse';
  END IF;

  SELECT * INTO p FROM public.products
   WHERE id = NEW.product_id AND business_id = NEW.business_id;
  IF p.id IS NULL THEN RAISE EXCEPTION 'Reservation product does not belong to this business'; END IF;
  IF p.inventory_model IN ('service','non_stock','digital','non_stocked_item')
     OR p.item_type IN ('service','non_stock') OR NOT COALESCE(p.track_stock, true) THEN
    RETURN NEW;
  END IF;
  IF NEW.variant_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.product_variants v
     WHERE v.id = NEW.variant_id AND v.product_id = NEW.product_id
       AND v.business_id = NEW.business_id
  ) THEN
    RAISE EXCEPTION 'Reservation variant does not belong to this product and business';
  END IF;
  IF NEW.warehouse_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.warehouses w
     WHERE w.id = NEW.warehouse_id AND w.business_id = NEW.business_id
  ) THEN
    RAISE EXCEPTION 'Reservation warehouse does not belong to this business';
  END IF;
  IF TG_OP = 'UPDATE' THEN excluded_reservation_id := OLD.id; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    NEW.business_id::text || ':' || NEW.product_id::text || ':' ||
    COALESCE(NEW.variant_id::text, '-'), 1));
  PERFORM 1 FROM public.inventory_balances b
   WHERE b.business_id = NEW.business_id
     AND b.product_id = NEW.product_id
     AND b.variant_id IS NOT DISTINCT FROM NEW.variant_id
     AND (
       NEW.warehouse_id IS NULL
       OR b.warehouse_id IS NOT DISTINCT FROM NEW.warehouse_id
     )
   ORDER BY b.batch_id
   FOR UPDATE;
  SELECT COALESCE(sum(b.quantity), 0) INTO on_hand
    FROM public.inventory_balances b
   WHERE b.business_id = NEW.business_id
     AND b.product_id = NEW.product_id
     AND b.variant_id IS NOT DISTINCT FROM NEW.variant_id
     AND (
       NEW.warehouse_id IS NULL
       OR b.warehouse_id IS NOT DISTINCT FROM NEW.warehouse_id
     );
  SELECT COALESCE(sum(r.quantity), 0) INTO other_reserved
    FROM public.inventory_reservations r
   WHERE r.business_id = NEW.business_id
     AND r.product_id = NEW.product_id
     AND r.variant_id IS NOT DISTINCT FROM NEW.variant_id
     AND (
       (NEW.warehouse_id IS NULL)
       OR r.warehouse_id IS NULL
       OR r.warehouse_id IS NOT DISTINCT FROM NEW.warehouse_id
     )
     AND r.status = 'active'
     AND r.id IS DISTINCT FROM excluded_reservation_id;
  IF on_hand - other_reserved < NEW.quantity THEN
    RAISE EXCEPTION 'Insufficient unreserved stock: % available, % requested',
      GREATEST(on_hand - other_reserved, 0), NEW.quantity;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_active_inventory_reservation_trg
  BEFORE INSERT OR UPDATE OF business_id, product_id, variant_id, warehouse_id, quantity, status
  ON public.inventory_reservations
  FOR EACH ROW EXECUTE FUNCTION public.guard_active_inventory_reservation();
REVOKE ALL ON FUNCTION public.guard_active_inventory_reservation() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_active_reservations_on_movement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  p public.products%ROWTYPE;
  on_hand numeric;
  requested numeric := COALESCE(NEW.base_quantity, NEW.quantity);
  reserved_other numeric;
BEGIN
  IF public.movement_sign(NEW.type) >= 0 OR NEW.type = 'stock_count' THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    NEW.business_id::text || ':' || NEW.product_id::text || ':' ||
    COALESCE(NEW.variant_id::text, '-'), 1));

  SELECT * INTO p FROM public.products
   WHERE id = NEW.product_id AND business_id = NEW.business_id;
  IF p.id IS NULL THEN RAISE EXCEPTION 'Movement product does not belong to this business'; END IF;
  IF p.inventory_model IN ('service','non_stock','digital','non_stocked_item')
     OR p.item_type IN ('service','non_stock') OR NOT COALESCE(p.track_stock, true) THEN
    RETURN NEW;
  END IF;

  PERFORM 1 FROM public.inventory_balances b
   WHERE b.business_id = NEW.business_id
     AND b.product_id = NEW.product_id
     AND b.variant_id IS NOT DISTINCT FROM NEW.variant_id
     AND (
       NEW.warehouse_id IS NULL
       OR b.warehouse_id IS NOT DISTINCT FROM NEW.warehouse_id
     )
   ORDER BY b.batch_id
   FOR UPDATE;
  SELECT COALESCE(sum(b.quantity), 0) INTO on_hand
    FROM public.inventory_balances b
   WHERE b.business_id = NEW.business_id
     AND b.product_id = NEW.product_id
     AND b.variant_id IS NOT DISTINCT FROM NEW.variant_id
     AND (
       NEW.warehouse_id IS NULL
       OR b.warehouse_id IS NOT DISTINCT FROM NEW.warehouse_id
     );
  SELECT COALESCE(sum(r.quantity), 0) INTO reserved_other
    FROM public.inventory_reservations r
   WHERE r.business_id = NEW.business_id
     AND r.product_id = NEW.product_id
     AND r.variant_id IS NOT DISTINCT FROM NEW.variant_id
     AND (
       NEW.warehouse_id IS NULL
       OR r.warehouse_id = NEW.warehouse_id
       OR r.warehouse_id IS NULL
     )
     AND r.status = 'active'
     AND (
       NEW.reference_type IS DISTINCT FROM 'sale'
       OR NEW.reference_id IS NULL
       OR r.sale_id IS DISTINCT FROM NEW.reference_id
     );
  IF on_hand - requested < reserved_other THEN
    RAISE EXCEPTION 'Movement would consume stock reserved for another order';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_active_reservations_trg
  BEFORE INSERT ON public.inventory_movements
  FOR EACH ROW EXECUTE FUNCTION public.guard_active_reservations_on_movement();
REVOKE ALL ON FUNCTION public.guard_active_reservations_on_movement() FROM PUBLIC, anon, authenticated;

CREATE TABLE public.commerce_order_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  external_order_id uuid NOT NULL,
  inbox_event_id uuid,
  event_type text NOT NULL,
  from_status text,
  to_status text,
  reason text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (external_order_id, business_id)
    REFERENCES public.external_orders(id, business_id) ON DELETE CASCADE,
  FOREIGN KEY (inbox_event_id, business_id)
    REFERENCES public.commerce_webhook_inbox(id, business_id)
);
CREATE INDEX commerce_order_events_order_idx
  ON public.commerce_order_events (business_id, external_order_id, created_at);
REVOKE ALL ON public.commerce_order_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.commerce_order_events TO authenticated;
GRANT SELECT, INSERT ON public.commerce_order_events TO service_role;
ALTER TABLE public.commerce_order_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "commerce_order_events read" ON public.commerce_order_events
  FOR SELECT TO authenticated USING (public.is_business_member(business_id));

CREATE TABLE public.external_order_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  external_order_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  provider_refund_id text NOT NULL,
  sale_id uuid NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  currency text NOT NULL,
  reason text,
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted','reconciled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, provider_refund_id),
  FOREIGN KEY (external_order_id, business_id)
    REFERENCES public.external_orders(id, business_id),
  FOREIGN KEY (connection_id, business_id)
    REFERENCES public.commerce_connections(id, business_id),
  FOREIGN KEY (sale_id, business_id)
    REFERENCES public.sales(id, business_id)
);
CREATE INDEX external_order_refunds_order_idx
  ON public.external_order_refunds (business_id, external_order_id, created_at);
REVOKE ALL ON public.external_order_refunds FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.external_order_refunds TO authenticated;
GRANT SELECT, INSERT ON public.external_order_refunds TO service_role;
ALTER TABLE public.external_order_refunds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "external_order_refunds read" ON public.external_order_refunds
  FOR SELECT TO authenticated USING (public.is_business_member(business_id));

CREATE OR REPLACE FUNCTION public.guard_external_order_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  valid_status boolean := true;
  valid_payment boolean := true;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'External order state changes are server-only';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    valid_status := CASE OLD.status
      WHEN 'received' THEN NEW.status IN ('awaiting_mapping','pending_payment','cancelled','payment_failed','expired','failed_reconciliation')
      WHEN 'awaiting_mapping' THEN NEW.status IN ('pending_payment','cancelled','payment_failed','expired','failed_reconciliation')
      WHEN 'pending_payment' THEN NEW.status IN ('payment_confirmed','cancelled','payment_failed','expired','failed_reconciliation')
      WHEN 'payment_confirmed' THEN NEW.status IN ('processing','failed_reconciliation')
      WHEN 'processing' THEN NEW.status IN ('completed','fulfilled','refund_pending','failed_reconciliation')
      WHEN 'completed' THEN NEW.status IN ('fulfilled','refund_pending','partially_refunded','refunded')
      WHEN 'fulfilled' THEN NEW.status IN ('refund_pending','partially_refunded','refunded')
      WHEN 'refund_pending' THEN NEW.status IN ('completed','fulfilled','partially_refunded','refunded','failed_reconciliation')
      WHEN 'partially_refunded' THEN NEW.status IN ('refund_pending','partially_refunded','refunded')
      WHEN 'failed_reconciliation' THEN NEW.status IN ('awaiting_mapping','pending_payment','payment_confirmed','cancelled','payment_failed','expired')
      ELSE false
    END;
    IF NOT valid_status THEN
      RAISE EXCEPTION 'Invalid external order transition: % -> %', OLD.status, NEW.status;
    END IF;
  END IF;

  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
    valid_payment := CASE OLD.payment_status
      WHEN 'pending' THEN NEW.payment_status IN ('cod_pending','confirmed','failed','expired','cancelled')
      WHEN 'cod_pending' THEN NEW.payment_status IN ('confirmed','failed','expired','cancelled')
      WHEN 'confirmed' THEN NEW.payment_status IN ('partially_refunded','refunded')
      WHEN 'partially_refunded' THEN NEW.payment_status IN ('partially_refunded','refunded')
      ELSE false
    END;
    IF NOT valid_payment THEN
      RAISE EXCEPTION 'Invalid external payment transition: % -> %', OLD.payment_status, NEW.payment_status;
    END IF;
  END IF;

  IF OLD.sale_id IS NOT NULL AND NEW.sale_id IS DISTINCT FROM OLD.sale_id THEN
    RAISE EXCEPTION 'A posted sale link cannot be replaced';
  END IF;
  IF OLD.sale_id IS NOT NULL AND NEW.status IN ('cancelled','payment_failed','expired') THEN
    RAISE EXCEPTION 'A posted sale must be refunded or reversed, not cancelled';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER external_order_transition_guard
  BEFORE UPDATE OF status, payment_status, sale_id
  ON public.external_orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_external_order_transition();
REVOKE ALL ON FUNCTION public.guard_external_order_transition() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_commerce_webhook(
  _connection_id uuid,
  _provider_event_id text,
  _topic text,
  _raw_payload jsonb,
  _signature_verified boolean
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  c public.commerce_connections%ROWTYPE;
  event_row public.commerce_webhook_inbox%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Commerce webhook ingestion is server-only';
  END IF;
  IF NOT COALESCE(_signature_verified, false) THEN
    RAISE EXCEPTION 'Webhook signature must be verified before persistence';
  END IF;
  IF NULLIF(btrim(_provider_event_id), '') IS NULL
     OR NULLIF(btrim(_topic), '') IS NULL
     OR jsonb_typeof(_raw_payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid commerce webhook envelope';
  END IF;

  SELECT * INTO c
    FROM public.commerce_connections
   WHERE id = _connection_id AND status = 'active'
   FOR SHARE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Active commerce connection not found'; END IF;

  INSERT INTO public.commerce_webhook_inbox (
    business_id, connection_id, provider, provider_event_id, topic, signature_verified
  ) VALUES (
    c.business_id, c.id, c.provider, btrim(_provider_event_id), btrim(_topic), true
  )
  ON CONFLICT (provider, provider_event_id) DO NOTHING
  RETURNING * INTO event_row;

  IF event_row.id IS NULL THEN
    SELECT * INTO event_row FROM public.commerce_webhook_inbox
     WHERE provider = c.provider AND provider_event_id = btrim(_provider_event_id);
    IF event_row.connection_id <> c.id OR event_row.business_id <> c.business_id THEN
      RAISE EXCEPTION 'Provider event id is already associated with another connection';
    END IF;
    RETURN event_row.id;
  END IF;

  INSERT INTO public.commerce_webhook_payloads (event_id, business_id, payload)
  VALUES (event_row.id, c.business_id, _raw_payload);
  RETURN event_row.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.reserve_external_order(_order_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  o public.external_orders%ROWTYPE;
  l public.external_order_lines%ROWTYPE;
  listing_row public.commerce_listings%ROWTYPE;
  allocation_row public.commerce_allocations%ROWTYPE;
  product_row public.products%ROWTYPE;
  stock_row record;
  allocation_id uuid;
  allocation_count integer;
  selected_warehouse uuid;
  common_warehouse uuid;
  tracked_stock boolean;
  unmapped boolean := false;
  available numeric;
  on_hand numeric;
  reserved numeric;
  needed numeric;
  active_for_listing numeric;
  requested_for_listing numeric;
  from_status text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Commerce reservations are server-only';
  END IF;
  SELECT * INTO o FROM public.external_orders WHERE id = _order_id FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'External order not found'; END IF;
  IF o.status = 'pending_payment' THEN RETURN true; END IF;
  IF o.status NOT IN ('received','awaiting_mapping','failed_reconciliation') THEN
    RAISE EXCEPTION 'Order status % cannot be reserved', o.status;
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.external_order_lines l
      JOIN public.products p ON p.id = l.product_id AND p.business_id = l.business_id
     WHERE l.external_order_id = o.id
       AND COALESCE(p.track_stock, true)
       AND COALESCE(p.inventory_model, 'stocked') NOT IN ('service','non_stock','digital','non_stocked_item')
       AND COALESCE(p.item_type, 'product') NOT IN ('service','non_stock')
  ) AND NOT EXISTS (
    SELECT 1
      FROM public.external_order_lines l
      JOIN public.products p ON p.id = l.product_id AND p.business_id = l.business_id
     WHERE l.external_order_id = o.id
       AND COALESCE(p.track_stock, true)
       AND COALESCE(p.inventory_model, 'stocked') NOT IN ('service','non_stock','digital','non_stocked_item')
       AND COALESCE(p.item_type, 'product') NOT IN ('service','non_stock')
       AND NOT EXISTS (
         SELECT 1 FROM public.inventory_reservations r
          WHERE r.external_order_line_id = l.id AND r.status = 'active'
            AND r.quantity = l.quantity
       )
  ) THEN
    RETURN true;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.external_order_lines l
     JOIN public.products p ON p.id = l.product_id AND p.business_id = l.business_id
     WHERE l.external_order_id = o.id
       AND COALESCE(p.track_stock, true)
       AND COALESCE(p.inventory_model, 'stocked') NOT IN ('service','non_stock','digital','non_stocked_item')
       AND COALESCE(p.item_type, 'product') NOT IN ('service','non_stock')
       AND NOT EXISTS (
         SELECT 1 FROM public.inventory_reservations r
          WHERE r.external_order_line_id = l.id AND r.status = 'active'
       )
  ) AND EXISTS (
    SELECT 1 FROM public.inventory_reservations r
     WHERE r.external_order_id = o.id AND r.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Order has a partial active reservation set; reconciliation is required';
  END IF;

  FOR l IN
    SELECT * FROM public.external_order_lines
     WHERE external_order_id = o.id
     ORDER BY external_line_id
     FOR UPDATE
  LOOP
    SELECT * INTO listing_row
      FROM public.commerce_listings cl
     WHERE cl.connection_id = o.connection_id
       AND cl.external_variant_id = l.external_variant_id
       AND cl.business_id = o.business_id
       AND cl.status = 'mapped'
     FOR SHARE;
    IF listing_row.id IS NULL THEN
      unmapped := true;
      CONTINUE;
    END IF;
    SELECT * INTO product_row
      FROM public.products
     WHERE id = listing_row.product_id AND business_id = o.business_id;
    IF product_row.id IS NULL THEN
      RAISE EXCEPTION 'Mapped commerce product does not belong to the order business';
    END IF;
    tracked_stock := COALESCE(product_row.track_stock, true)
      AND COALESCE(product_row.inventory_model, 'stocked') NOT IN ('service','non_stock','digital','non_stocked_item')
      AND COALESCE(product_row.item_type, 'product') NOT IN ('service','non_stock');
    IF NOT tracked_stock THEN
      UPDATE public.external_order_lines
         SET listing_id = listing_row.id,
             product_id = listing_row.product_id,
             variant_id = listing_row.variant_id,
             warehouse_id = NULL
       WHERE id = l.id;
      CONTINUE;
    END IF;

    SELECT count(*)::integer INTO allocation_count
      FROM public.commerce_allocations ca
     WHERE ca.listing_id = listing_row.id AND ca.business_id = o.business_id;
    IF allocation_count <> 1 THEN
      from_status := o.status;
      UPDATE public.external_orders
         SET status = 'failed_reconciliation',
             hold_reason = CASE WHEN allocation_count = 0
               THEN 'No warehouse allocation exists for a mapped listing'
               ELSE 'A single fulfillment warehouse is required for one sale'
             END,
             last_error = CASE WHEN allocation_count = 0
               THEN 'Missing warehouse allocation'
               ELSE 'Multiple allocation warehouses are not supported for one external order'
             END,
             updated_at = now()
       WHERE id = o.id;
      INSERT INTO public.commerce_order_events (
        business_id, external_order_id, event_type, from_status, to_status, reason
      ) VALUES (o.business_id, o.id, 'reservation_rejected', from_status,
        'failed_reconciliation', 'Missing or ambiguous warehouse allocation');
      RETURN false;
    END IF;

    SELECT ca.* INTO allocation_row
      FROM public.commerce_allocations ca
     WHERE ca.listing_id = listing_row.id AND ca.business_id = o.business_id;
    selected_warehouse := allocation_row.warehouse_id;
    IF common_warehouse IS NULL THEN common_warehouse := selected_warehouse; END IF;
    IF common_warehouse IS DISTINCT FROM selected_warehouse THEN
      from_status := o.status;
      UPDATE public.external_orders
         SET status = 'failed_reconciliation',
             hold_reason = 'One external order cannot span warehouses in the current sales schema',
             last_error = 'Multiple fulfillment warehouses are not supported for one Daraven sale',
             updated_at = now()
       WHERE id = o.id;
      INSERT INTO public.commerce_order_events (
        business_id, external_order_id, event_type, from_status, to_status, reason
      ) VALUES (o.business_id, o.id, 'reservation_rejected', from_status,
        'failed_reconciliation', 'External order requires more than one warehouse');
      RETURN false;
    END IF;

    UPDATE public.external_order_lines
       SET listing_id = listing_row.id,
           product_id = listing_row.product_id,
           variant_id = listing_row.variant_id,
           warehouse_id = selected_warehouse
     WHERE id = l.id;
  END LOOP;

  IF unmapped THEN
    from_status := o.status;
    UPDATE public.external_orders
       SET status = 'awaiting_mapping',
           hold_reason = 'One or more external order lines have no active product mapping',
           last_error = NULL,
           updated_at = now()
     WHERE id = o.id;
    INSERT INTO public.commerce_order_events (
      business_id, external_order_id, event_type, from_status, to_status, reason
    ) VALUES (o.business_id, o.id, 'order_held', from_status,
      'awaiting_mapping', 'Unmapped or paused listing');
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.external_order_lines l
     JOIN public.products p ON p.id = l.product_id AND p.business_id = l.business_id
     WHERE l.external_order_id = o.id
       AND (
         l.product_id IS NULL
         OR (
           COALESCE(p.track_stock, true)
           AND COALESCE(p.inventory_model, 'stocked') NOT IN ('service','non_stock','digital','non_stocked_item')
           AND COALESCE(p.item_type, 'product') NOT IN ('service','non_stock')
           AND l.warehouse_id IS NULL
         )
       )
  ) THEN
    from_status := o.status;
    UPDATE public.external_orders
       SET status = 'failed_reconciliation',
           hold_reason = 'Every mapped line requires a valid warehouse allocation',
           last_error = 'Product or warehouse mapping is incomplete',
           updated_at = now()
     WHERE id = o.id;
    INSERT INTO public.commerce_order_events (
      business_id, external_order_id, event_type, from_status, to_status, reason
    ) VALUES (o.business_id, o.id, 'reservation_rejected', from_status,
      'failed_reconciliation', 'Incomplete product or warehouse mapping');
    RETURN false;
  END IF;

  FOR allocation_id IN
    SELECT DISTINCT cl.allocation_id
      FROM (
        SELECT ca.id AS allocation_id
          FROM public.external_order_lines l
          JOIN public.commerce_allocations ca ON ca.listing_id = l.listing_id
         WHERE l.external_order_id = o.id
      ) cl
     ORDER BY cl.allocation_id
  LOOP
    SELECT * INTO allocation_row
      FROM public.commerce_allocations
     WHERE id = allocation_id
     FOR UPDATE;
  END LOOP;

  FOR stock_row IN
    SELECT l.product_id, l.variant_id, l.warehouse_id,
           SUM(l.quantity) AS requested,
           MAX(ca.buffer_qty) AS buffer_qty
      FROM public.external_order_lines l
      JOIN public.commerce_allocations ca ON ca.listing_id = l.listing_id
     WHERE l.external_order_id = o.id AND l.warehouse_id IS NOT NULL
     GROUP BY l.product_id, l.variant_id, l.warehouse_id
     ORDER BY l.product_id, l.variant_id NULLS FIRST, l.warehouse_id
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(
      o.business_id::text || ':' || stock_row.product_id::text || ':' ||
      COALESCE(stock_row.variant_id::text, '-'), 1));
    SELECT b.quantity INTO on_hand
      FROM public.inventory_balances b
     WHERE b.business_id = o.business_id
       AND b.product_id = stock_row.product_id
       AND b.variant_id IS NOT DISTINCT FROM stock_row.variant_id
       AND b.warehouse_id = stock_row.warehouse_id
     FOR UPDATE;
    IF NOT FOUND THEN
      from_status := o.status;
      UPDATE public.external_orders
         SET status = 'failed_reconciliation',
             hold_reason = 'No inventory balance exists for the allocated warehouse',
             last_error = 'Missing inventory balance',
             updated_at = now()
       WHERE id = o.id;
      INSERT INTO public.commerce_order_events (
        business_id, external_order_id, event_type, from_status, to_status, reason
      ) VALUES (o.business_id, o.id, 'reservation_rejected', from_status,
        'failed_reconciliation', 'Missing inventory balance');
      RETURN false;
    END IF;

    SELECT COALESCE(sum(r.quantity), 0) INTO reserved
      FROM public.inventory_reservations r
     WHERE r.business_id = o.business_id
       AND r.product_id = stock_row.product_id
       AND r.variant_id IS NOT DISTINCT FROM stock_row.variant_id
       AND (r.warehouse_id = stock_row.warehouse_id OR r.warehouse_id IS NULL)
       AND r.status = 'active';
    available := GREATEST(on_hand - reserved - COALESCE(stock_row.buffer_qty, 0), 0);
    IF stock_row.requested > available THEN
      from_status := o.status;
      UPDATE public.external_orders
         SET status = 'failed_reconciliation',
             hold_reason = 'Insufficient available stock after active reservations and channel buffer',
             last_error = format('Requested %s; available %s', stock_row.requested, available),
             updated_at = now()
       WHERE id = o.id;
      INSERT INTO public.commerce_order_events (
        business_id, external_order_id, event_type, from_status, to_status, reason, details
      ) VALUES (o.business_id, o.id, 'reservation_rejected', from_status,
        'failed_reconciliation', 'Insufficient available stock',
        jsonb_build_object('requested', stock_row.requested, 'available', available));
      RETURN false;
    END IF;
  END LOOP;

  FOR allocation_row IN
    SELECT DISTINCT ca.*
      FROM public.commerce_allocations ca
      JOIN public.external_order_lines l ON l.listing_id = ca.listing_id
     WHERE l.external_order_id = o.id AND l.warehouse_id IS NOT NULL
     ORDER BY ca.id
  LOOP
    SELECT COALESCE(sum(r.quantity), 0) INTO active_for_listing
      FROM public.inventory_reservations r
      JOIN public.external_order_lines l ON l.id = r.external_order_line_id
     WHERE l.listing_id = allocation_row.listing_id
       AND r.warehouse_id = allocation_row.warehouse_id
       AND r.status = 'active';
    SELECT COALESCE(sum(l.quantity), 0) INTO requested_for_listing
      FROM public.external_order_lines l
     WHERE l.external_order_id = o.id AND l.listing_id = allocation_row.listing_id;
    IF allocation_row.max_publish_qty IS NOT NULL
       AND active_for_listing + requested_for_listing > allocation_row.max_publish_qty THEN
      from_status := o.status;
      UPDATE public.external_orders
         SET status = 'failed_reconciliation',
             hold_reason = 'Channel allocation limit exceeded',
             last_error = 'Requested quantity exceeds max_publish_qty',
             updated_at = now()
       WHERE id = o.id;
      INSERT INTO public.commerce_order_events (
        business_id, external_order_id, event_type, from_status, to_status, reason
      ) VALUES (o.business_id, o.id, 'reservation_rejected', from_status,
        'failed_reconciliation', 'Channel allocation limit exceeded');
      RETURN false;
    END IF;
  END LOOP;

  INSERT INTO public.inventory_reservations (
    business_id, product_id, variant_id, warehouse_id, external_order_id,
    external_order_line_id, quantity, status, created_by
  )
  SELECT o.business_id, l.product_id, l.variant_id, l.warehouse_id, o.id,
         l.id, l.quantity, 'active', c.connected_by
    FROM public.external_order_lines l
    JOIN public.commerce_connections c ON c.id = o.connection_id
   WHERE l.external_order_id = o.id AND l.warehouse_id IS NOT NULL;

  from_status := o.status;
  UPDATE public.external_orders
     SET status = 'pending_payment',
         warehouse_id = common_warehouse,
         hold_reason = NULL,
         last_error = NULL,
         updated_at = now()
   WHERE id = o.id;
  INSERT INTO public.commerce_order_events (
    business_id, external_order_id, event_type, from_status, to_status, reason
  ) VALUES (o.business_id, o.id, 'inventory_reserved', from_status,
    'pending_payment', 'All mapped lines reserved atomically');
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.ingest_external_order(
  _connection_id uuid,
  _event_id uuid,
  _external_order_id text,
  _lines jsonb,
  _currency text,
  _exchange_rate numeric,
  _subtotal numeric,
  _discount numeric,
  _discount_type text,
  _tax numeric,
  _shipping numeric,
  _total numeric,
  _payment_method text,
  _payment_status text,
  _reservation_expires_at timestamptz,
  _tax_inclusive boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  c public.commerce_connections%ROWTYPE;
  e public.commerce_webhook_inbox%ROWTYPE;
  o public.external_orders%ROWTYPE;
  raw_payload jsonb;
  line jsonb;
  reserved_ok boolean;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Commerce order ingestion is server-only';
  END IF;
  IF NULLIF(btrim(_external_order_id), '') IS NULL
     OR jsonb_typeof(_lines) IS DISTINCT FROM 'array'
     OR jsonb_array_length(_lines) = 0
     OR NULLIF(btrim(_currency), '') IS NULL
     OR COALESCE(_exchange_rate, 0) <= 0
     OR COALESCE(_subtotal, -1) < 0 OR COALESCE(_discount, -1) < 0
     OR COALESCE(_tax, -1) < 0 OR COALESCE(_shipping, -1) < 0
     OR COALESCE(_total, -1) < 0
     OR _reservation_expires_at IS NULL OR _reservation_expires_at <= now()
     OR _discount_type NOT IN ('amount','percent')
     OR _payment_status NOT IN ('pending','cod_pending') THEN
    RAISE EXCEPTION 'Invalid external order payload';
  END IF;

  SELECT * INTO c FROM public.commerce_connections
   WHERE id = _connection_id AND status = 'active' FOR SHARE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Active commerce connection not found'; END IF;

  SELECT * INTO e FROM public.commerce_webhook_inbox
   WHERE id = _event_id AND connection_id = c.id AND business_id = c.business_id
     AND signature_verified FOR UPDATE;
  IF e.id IS NULL THEN RAISE EXCEPTION 'Verified webhook event not found for this connection'; END IF;
  SELECT payload INTO raw_payload FROM public.commerce_webhook_payloads
   WHERE event_id = e.id AND business_id = c.business_id;
  IF raw_payload IS NULL THEN RAISE EXCEPTION 'Verified webhook payload is missing'; END IF;

  INSERT INTO public.external_orders (
    business_id, connection_id, external_order_id, status, payment_status,
    payment_method, currency, exchange_rate, external_subtotal, external_discount,
    discount_type, external_tax, shipping_amount, external_total, tax_inclusive,
    reservation_expires_at
  ) VALUES (
    c.business_id, c.id, btrim(_external_order_id), 'received', _payment_status,
    NULLIF(_payment_method, ''), upper(btrim(_currency)), _exchange_rate,
    _subtotal, _discount, _discount_type, _tax, _shipping, _total,
    COALESCE(_tax_inclusive, false), _reservation_expires_at
  )
  ON CONFLICT (connection_id, external_order_id) DO NOTHING
  RETURNING * INTO o;
  IF o.id IS NULL THEN
    SELECT * INTO o FROM public.external_orders
     WHERE connection_id = c.id AND external_order_id = btrim(_external_order_id)
     FOR UPDATE;
    UPDATE public.commerce_webhook_inbox
       SET status = CASE WHEN o.status = 'awaiting_mapping' THEN 'held' ELSE 'processed' END,
           processed_at = now()
     WHERE id = e.id;
    RETURN o.id;
  END IF;

  INSERT INTO public.commerce_order_payloads (external_order_id, business_id, raw_snapshot)
  VALUES (o.id, c.business_id, raw_payload);

  FOR line IN SELECT value FROM jsonb_array_elements(_lines) AS lines(value)
  LOOP
    IF NULLIF(btrim(line->>'external_line_id'), '') IS NULL
       OR NULLIF(btrim(line->>'external_variant_id'), '') IS NULL
       OR COALESCE(NULLIF(line->>'quantity', '')::numeric, 0) <= 0
       OR COALESCE(NULLIF(line->>'unit_price', '')::numeric, -1) < 0
       OR COALESCE(NULLIF(line->>'line_discount', '')::numeric, 0) < 0
       OR COALESCE(NULLIF(line->>'discount_type', ''), 'amount') NOT IN ('amount','percent') THEN
      RAISE EXCEPTION 'Invalid external order line';
    END IF;
    INSERT INTO public.external_order_lines (
      business_id, external_order_id, external_line_id, external_variant_id,
      quantity, unit_price, line_discount, discount_type
    ) VALUES (
      c.business_id, o.id, btrim(line->>'external_line_id'),
      btrim(line->>'external_variant_id'),
      (line->>'quantity')::numeric, (line->>'unit_price')::numeric,
      COALESCE(NULLIF(line->>'line_discount', '')::numeric, 0),
      COALESCE(NULLIF(line->>'discount_type', ''), 'amount')
    );
  END LOOP;

  INSERT INTO public.commerce_order_events (
    business_id, external_order_id, inbox_event_id, event_type, from_status, to_status
  ) VALUES (c.business_id, o.id, e.id, 'order_received', NULL, 'received');

  reserved_ok := public.reserve_external_order(o.id);
  UPDATE public.commerce_webhook_inbox
     SET status = CASE WHEN reserved_ok THEN 'processed'
                       WHEN (SELECT status FROM public.external_orders WHERE id = o.id) = 'awaiting_mapping'
                         THEN 'held'
                       ELSE 'failed' END,
         processed_at = now(),
         attempts = attempts + 1
   WHERE id = e.id;
  RETURN o.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.retry_external_order_reservation(_order_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Commerce reservation reconciliation is server-only';
  END IF;
  RETURN public.reserve_external_order(_order_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.transition_external_order(
  _order_id uuid,
  _target_status text,
  _reason text,
  _event_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  o public.external_orders%ROWTYPE;
  from_status text;
  next_payment text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'External order transitions are server-only';
  END IF;
  IF _target_status NOT IN ('cancelled','payment_failed','expired','failed_reconciliation') THEN
    RAISE EXCEPTION 'Unsupported external order transition';
  END IF;
  SELECT * INTO o FROM public.external_orders WHERE id = _order_id FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'External order not found'; END IF;
  IF o.status = _target_status THEN
    IF _event_id IS NOT NULL THEN
      UPDATE public.commerce_webhook_inbox
         SET status = 'processed', processed_at = now()
       WHERE id = _event_id AND business_id = o.business_id;
    END IF;
    RETURN;
  END IF;
  IF o.sale_id IS NOT NULL AND _target_status IN ('cancelled','payment_failed','expired') THEN
    RAISE EXCEPTION 'A posted sale must use the refund or reversal workflow';
  END IF;
  IF _target_status IN ('cancelled','payment_failed','expired') THEN
    UPDATE public.inventory_reservations
       SET status = 'released', updated_at = now()
     WHERE external_order_id = o.id AND status = 'active';
  END IF;
  from_status := o.status;
  next_payment := CASE _target_status
    WHEN 'payment_failed' THEN 'failed'
    WHEN 'expired' THEN 'expired'
    WHEN 'cancelled' THEN 'cancelled'
    ELSE o.payment_status
  END;
  UPDATE public.external_orders
     SET status = _target_status,
         payment_status = next_payment,
         hold_reason = NULLIF(_reason, ''),
         last_error = CASE WHEN _target_status = 'failed_reconciliation' THEN _reason ELSE NULL END,
         updated_at = now()
   WHERE id = o.id;
  INSERT INTO public.commerce_order_events (
    business_id, external_order_id, inbox_event_id, event_type, from_status, to_status, reason
  ) VALUES (o.business_id, o.id, _event_id, _target_status, from_status, _target_status, _reason);
  IF _event_id IS NOT NULL THEN
    UPDATE public.commerce_webhook_inbox
       SET status = 'processed', processed_at = now(), attempts = attempts + 1
     WHERE id = _event_id AND business_id = o.business_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_external_order_payment(
  _order_id uuid,
  _event_id uuid,
  _payment_ref text,
  _payment_amount numeric,
  _currency text,
  _confirmation_kind text,
  _payment_method text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  o public.external_orders%ROWTYPE;
  c public.commerce_connections%ROWTYPE;
  e public.commerce_webhook_inbox%ROWTYPE;
  actor_id uuid;
  item_payload jsonb;
  payment_payload jsonb;
  header_payload jsonb;
  v_sale_id uuid;
  actual_total numeric;
  from_status text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'External payment confirmation is server-only';
  END IF;
  SELECT * INTO o FROM public.external_orders WHERE id = _order_id FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'External order not found'; END IF;
  SELECT * INTO c FROM public.commerce_connections
   WHERE id = o.connection_id AND business_id = o.business_id AND status = 'active';
  IF c.id IS NULL OR c.connected_by IS NULL THEN
    RAISE EXCEPTION 'An active connection with an authorized initiating user is required';
  END IF;
  SELECT * INTO e FROM public.commerce_webhook_inbox
   WHERE id = _event_id AND connection_id = c.id AND business_id = c.business_id
     AND signature_verified FOR UPDATE;
  IF e.id IS NULL THEN RAISE EXCEPTION 'Verified payment event not found for this connection'; END IF;

  IF o.sale_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.sales s WHERE s.id = o.sale_id AND s.business_id = o.business_id
        AND s.inventory_posted
    ) THEN
      RAISE EXCEPTION 'Linked sale is not fully posted; reconciliation is required';
    END IF;
    UPDATE public.commerce_webhook_inbox
       SET status = 'processed', processed_at = now(), attempts = attempts + 1
     WHERE id = e.id;
    RETURN o.sale_id;
  END IF;
  IF o.status <> 'pending_payment'
     OR o.payment_status NOT IN ('pending','cod_pending') THEN
    RAISE EXCEPTION 'Order is not awaiting payment confirmation';
  END IF;
  IF _confirmation_kind NOT IN ('provider','cod_collection')
     OR (_confirmation_kind = 'cod_collection' AND o.payment_status <> 'cod_pending')
     OR (_confirmation_kind = 'provider' AND o.payment_status = 'cod_pending') THEN
    RAISE EXCEPTION 'Payment confirmation type does not match the order payment state';
  END IF;
  IF COALESCE(_payment_amount, -1) < 0
     OR upper(COALESCE(_currency, '')) <> o.currency
     OR abs(_payment_amount - o.external_total) > 0.01 THEN
    RAISE EXCEPTION 'Confirmed payment amount or currency does not match the external order';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.external_order_lines l
     JOIN public.products p ON p.id = l.product_id AND p.business_id = l.business_id
     WHERE l.external_order_id = o.id
       AND COALESCE(p.track_stock, true)
       AND COALESCE(p.inventory_model, 'stocked') NOT IN ('service','non_stock','digital','non_stocked_item')
       AND COALESCE(p.item_type, 'product') NOT IN ('service','non_stock')
       AND NOT EXISTS (
         SELECT 1 FROM public.inventory_reservations r
          WHERE r.external_order_id = o.id
            AND r.external_order_line_id = l.id
            AND r.status = 'active'
            AND r.quantity = l.quantity
            AND r.business_id = o.business_id
            AND r.product_id = l.product_id
            AND r.variant_id IS NOT DISTINCT FROM l.variant_id
            AND r.warehouse_id = l.warehouse_id
       )
  ) OR EXISTS (
    SELECT 1 FROM public.inventory_reservations r
     WHERE r.external_order_id = o.id AND r.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM public.external_order_lines l
                        WHERE l.id = r.external_order_line_id AND l.external_order_id = o.id)
  ) THEN
    RAISE EXCEPTION 'Active reservations do not match every external order line';
  END IF;

  actor_id := c.connected_by;
  PERFORM set_config('request.jwt.claim.sub', actor_id::text, true);
  from_status := o.status;
  UPDATE public.external_orders
     SET status = 'payment_confirmed', payment_status = 'confirmed',
         reservation_expires_at = NULL,
         updated_at = now()
   WHERE id = o.id;
  INSERT INTO public.commerce_order_events (
    business_id, external_order_id, inbox_event_id, event_type, from_status, to_status, reason
  ) VALUES (o.business_id, o.id, e.id, 'payment_confirmed', from_status,
    'payment_confirmed', _confirmation_kind);

  SELECT jsonb_agg(jsonb_build_object(
      'product_id', l.product_id,
      'variant_id', l.variant_id,
      'product_name', p.name,
      'sku', p.sku,
      'unit', COALESCE(to_jsonb(p)->>'unit', 'unit'),
      'quantity', l.quantity,
      'unit_price', l.unit_price,
      'discount', l.line_discount,
      'discount_type', l.discount_type,
      'tax_rate', COALESCE(p.tax_rate, bs.tax_rate, 0),
      'unit_cost', 0
    ) ORDER BY l.external_line_id)
    INTO item_payload
    FROM public.external_order_lines l
    JOIN public.products p ON p.id = l.product_id AND p.business_id = o.business_id
    LEFT JOIN public.business_settings bs ON bs.business_id = o.business_id
   WHERE l.external_order_id = o.id;
  IF item_payload IS NULL OR jsonb_array_length(item_payload) = 0 THEN
    RAISE EXCEPTION 'External order has no valid mapped sale lines';
  END IF;

  header_payload := jsonb_build_object(
    'business_id', o.business_id,
    'document_type', 'sale',
    'sale_type', 'sale',
    'sale_number', public.next_doc_number(o.business_id, 'SALE'),
    'channel', c.provider,
    'source', 'commerce',
    'location_id', o.warehouse_id,
    'currency', o.currency,
    'exchange_rate', o.exchange_rate,
    'tax_inclusive', o.tax_inclusive,
    'discount_type', o.discount_type,
    'discount_value', o.external_discount,
    'shipping', o.shipping_amount,
    'payment_method', COALESCE(NULLIF(_payment_method, ''), 'marketplace'),
    'sale_date', CURRENT_DATE,
    'notes', 'External order ' || o.external_order_id
  );
  payment_payload := CASE WHEN _payment_amount > 0
    THEN jsonb_build_array(jsonb_build_object(
      'method', COALESCE(NULLIF(_payment_method, ''), 'marketplace'),
      'amount', _payment_amount,
      'reference', NULLIF(_payment_ref, ''),
      'notes', 'Payment confirmation for external order ' || o.external_order_id
    ))
    ELSE '[]'::jsonb
  END;
  v_sale_id := public.create_sale(header_payload, item_payload, payment_payload);

  SELECT total INTO actual_total FROM public.sales
   WHERE id = v_sale_id AND business_id = o.business_id;
  IF actual_total IS NULL OR abs(actual_total - o.external_total) > 0.01 THEN
    RAISE EXCEPTION 'ERP sale total % does not match external order total %',
      actual_total, o.external_total;
  END IF;

  UPDATE public.inventory_reservations
     SET sale_id = v_sale_id, updated_at = now()
   WHERE external_order_id = o.id AND status = 'active';
  UPDATE public.external_orders
     SET sale_id = v_sale_id,
         status = 'processing',
         updated_at = now()
   WHERE id = o.id;
  PERFORM public.complete_sale(v_sale_id);
  UPDATE public.sales
     SET paid = actual_total, payment_status = 'paid', updated_at = now()
   WHERE id = v_sale_id AND business_id = o.business_id;

  INSERT INTO public.commerce_order_events (
    business_id, external_order_id, inbox_event_id, event_type, from_status, to_status,
    reason, details
  ) VALUES (o.business_id, o.id, e.id, 'sale_posted', 'payment_confirmed',
    'processing', 'Existing create_sale + complete_sale workflow',
    jsonb_build_object('sale_id', v_sale_id, 'payment_ref', _payment_ref));
  UPDATE public.commerce_webhook_inbox
     SET status = 'processed', processed_at = now(), attempts = attempts + 1
   WHERE id = e.id;
  RETURN v_sale_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_external_order_fulfillment(
  _order_id uuid,
  _target_status text,
  _event_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  o public.external_orders%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'External fulfillment updates are server-only';
  END IF;
  IF _target_status NOT IN ('completed','fulfilled') THEN
    RAISE EXCEPTION 'Invalid fulfillment state';
  END IF;
  SELECT * INTO o FROM public.external_orders WHERE id = _order_id FOR UPDATE;
  IF o.id IS NULL OR o.sale_id IS NULL THEN
    RAISE EXCEPTION 'A posted sale is required before fulfillment';
  END IF;
  IF o.status = _target_status THEN
    IF _event_id IS NOT NULL THEN
      UPDATE public.commerce_webhook_inbox
         SET status = 'processed', processed_at = now()
       WHERE id = _event_id AND business_id = o.business_id;
    END IF;
    RETURN;
  END IF;
  UPDATE public.external_orders SET status = _target_status, updated_at = now()
   WHERE id = o.id;
  INSERT INTO public.commerce_order_events (
    business_id, external_order_id, inbox_event_id, event_type,
    from_status, to_status, reason
  ) VALUES (o.business_id, o.id, _event_id, 'fulfillment_updated',
    o.status, _target_status, 'Provider fulfillment confirmation');
  IF _event_id IS NOT NULL THEN
    UPDATE public.commerce_webhook_inbox
       SET status = 'processed', processed_at = now(), attempts = attempts + 1
     WHERE id = _event_id AND business_id = o.business_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_external_order_refund(
  _order_id uuid,
  _event_id uuid,
  _provider_refund_id text,
  _amount numeric,
  _currency text,
  _payment_method text,
  _reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  o public.external_orders%ROWTYPE;
  c public.commerce_connections%ROWTYPE;
  e public.commerce_webhook_inbox%ROWTYPE;
  existing_refund public.external_order_refunds%ROWTYPE;
  refund_id uuid;
  actor_id uuid;
  paid_total numeric;
  refunded_total numeric;
  from_status text;
  final_status text;
  final_payment_status text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'External refunds are server-only';
  END IF;
  IF NULLIF(btrim(_provider_refund_id), '') IS NULL OR COALESCE(_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'A provider refund id and positive amount are required';
  END IF;
  SELECT * INTO o FROM public.external_orders WHERE id = _order_id FOR UPDATE;
  IF o.id IS NULL OR o.sale_id IS NULL THEN
    RAISE EXCEPTION 'Only a posted external sale can be refunded';
  END IF;
  SELECT * INTO c FROM public.commerce_connections
   WHERE id = o.connection_id AND business_id = o.business_id;
  SELECT * INTO e FROM public.commerce_webhook_inbox
   WHERE id = _event_id AND connection_id = o.connection_id
     AND business_id = o.business_id AND signature_verified FOR UPDATE;
  IF e.id IS NULL THEN RAISE EXCEPTION 'Verified refund event not found'; END IF;
  SELECT * INTO existing_refund FROM public.external_order_refunds
   WHERE connection_id = o.connection_id AND provider_refund_id = btrim(_provider_refund_id);
  IF existing_refund.id IS NOT NULL THEN
    UPDATE public.commerce_webhook_inbox
       SET status = 'processed', processed_at = now()
     WHERE id = e.id;
    RETURN existing_refund.id;
  END IF;
  IF upper(COALESCE(_currency, '')) <> o.currency THEN
    RAISE EXCEPTION 'Refund currency does not match the external order';
  END IF;
  SELECT COALESCE(sum(amount) FILTER (WHERE NOT is_refund), 0),
         COALESCE(sum(amount) FILTER (WHERE is_refund), 0)
    INTO paid_total, refunded_total
    FROM public.sale_payments
   WHERE sale_id = o.sale_id;
  IF _amount > paid_total - refunded_total + 0.009 THEN
    RAISE EXCEPTION 'Refund exceeds the remaining amount paid for this sale';
  END IF;

  actor_id := c.connected_by;
  IF actor_id IS NULL THEN RAISE EXCEPTION 'Authorized connection actor is missing'; END IF;
  PERFORM set_config('request.jwt.claim.sub', actor_id::text, true);

  INSERT INTO public.external_order_refunds (
    business_id, external_order_id, connection_id, provider_refund_id,
    sale_id, amount, currency, reason
  ) VALUES (
    o.business_id, o.id, o.connection_id, btrim(_provider_refund_id),
    o.sale_id, _amount, o.currency, NULLIF(_reason, '')
  ) RETURNING id INTO refund_id;

  INSERT INTO public.sale_payments (
    business_id, sale_id, method, amount, tendered, change_given,
    is_refund, reference, notes, created_by
  ) VALUES (
    o.business_id, o.sale_id, COALESCE(NULLIF(_payment_method, ''), 'marketplace'),
    _amount, 0, 0, true, btrim(_provider_refund_id),
    COALESCE(NULLIF(_reason, ''), 'External provider refund'), actor_id
  );

  from_status := o.status;
  refunded_total := refunded_total + _amount;
  final_status := CASE WHEN refunded_total + 0.009 >= paid_total
    THEN 'refunded' ELSE 'partially_refunded' END;
  final_payment_status := final_status;
  IF o.status NOT IN ('refund_pending','partially_refunded') THEN
    UPDATE public.external_orders SET status = 'refund_pending', updated_at = now()
     WHERE id = o.id;
  END IF;
  UPDATE public.external_orders
     SET status = final_status,
         payment_status = final_payment_status,
         updated_at = now()
   WHERE id = o.id;
  INSERT INTO public.commerce_order_events (
    business_id, external_order_id, inbox_event_id, event_type,
    from_status, to_status, reason, details
  ) VALUES (o.business_id, o.id, e.id, 'refund_posted', from_status,
    final_status, _reason, jsonb_build_object(
      'refund_id', refund_id, 'provider_refund_id', _provider_refund_id, 'amount', _amount
    ));
  UPDATE public.commerce_webhook_inbox
     SET status = 'processed', processed_at = now(), attempts = attempts + 1
   WHERE id = e.id;
  RETURN refund_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_external_order_reservations(
  _order_id uuid,
  _reason text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  o public.external_orders%ROWTYPE;
  released_count integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'External reservation release is server-only';
  END IF;
  SELECT * INTO o FROM public.external_orders WHERE id = _order_id FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'External order not found'; END IF;
  IF o.sale_id IS NOT NULL THEN
    RAISE EXCEPTION 'Reservations for a posted sale are managed by complete_sale';
  END IF;
  UPDATE public.inventory_reservations
     SET status = 'released', updated_at = now()
   WHERE external_order_id = o.id AND status = 'active';
  GET DIAGNOSTICS released_count = ROW_COUNT;
  IF released_count > 0 THEN
    INSERT INTO public.commerce_order_events (
      business_id, external_order_id, event_type, from_status, to_status, reason,
      details
    ) VALUES (
      o.business_id, o.id, 'reservations_released', o.status, o.status,
      NULLIF(_reason, ''), jsonb_build_object('count', released_count)
    );
  END IF;
  RETURN released_count;
END;
$$;

REVOKE ALL ON FUNCTION public.record_commerce_webhook(uuid,text,text,jsonb,boolean)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reserve_external_order(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ingest_external_order(uuid,uuid,text,jsonb,text,numeric,numeric,numeric,text,numeric,numeric,numeric,text,text,timestamptz,boolean)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.retry_external_order_reservation(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.transition_external_order(uuid,text,text,uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_external_order_payment(uuid,uuid,text,numeric,text,text,text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_external_order_fulfillment(uuid,text,uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_external_order_refund(uuid,uuid,text,numeric,text,text,text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_external_order_reservations(uuid,text)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.record_commerce_webhook(uuid,text,text,jsonb,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.ingest_external_order(uuid,uuid,text,jsonb,text,numeric,numeric,numeric,text,numeric,numeric,numeric,text,text,timestamptz,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.retry_external_order_reservation(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.transition_external_order(uuid,text,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_external_order_payment(uuid,uuid,text,numeric,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_external_order_fulfillment(uuid,text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_external_order_refund(uuid,uuid,text,numeric,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_external_order_reservations(uuid,text) TO service_role;

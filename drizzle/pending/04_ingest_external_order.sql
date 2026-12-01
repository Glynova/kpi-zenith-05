-- Phase 1 commerce: provider-neutral, idempotent external-order ingest.
-- Rollback (only while no orders or reservations exist): DROP FUNCTION public.ingest_external_order(uuid,text,jsonb,jsonb);
-- This migration is review-only and has not been applied.
-- Existing sales/order completion remains in its own reviewed ERP RPC path.

CREATE OR REPLACE FUNCTION public.ingest_external_order(
  _connection_id uuid,
  _external_order_id text,
  _raw_snapshot jsonb,
  _lines jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_connection public.commerce_connections%ROWTYPE;
  v_order public.external_orders%ROWTYPE;
  v_line jsonb;
  v_external_variant_id text;
  v_quantity numeric;
  v_listing public.commerce_listings%ROWTYPE;
  v_warehouse_id uuid;
  v_unmapped text[] := '{}';
BEGIN
  IF auth.uid() IS NULL AND session_user NOT IN ('service_role', 'postgres') THEN
    RAISE EXCEPTION 'Commerce ingest is server-only';
  END IF;
  IF NULLIF(_external_order_id, '') IS NULL
     OR jsonb_typeof(COALESCE(_lines, '[]'::jsonb)) IS DISTINCT FROM 'array'
     OR jsonb_typeof(COALESCE(_raw_snapshot, '{}'::jsonb)) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid external-order payload';
  END IF;

  SELECT * INTO v_connection
  FROM public.commerce_connections
  WHERE id = _connection_id
    AND status = 'active';
  IF v_connection.id IS NULL THEN
    RAISE EXCEPTION 'Active commerce connection not found';
  END IF;

  SELECT * INTO v_order
  FROM public.external_orders
  WHERE connection_id = _connection_id
    AND external_order_id = _external_order_id;

  IF v_order.id IS NOT NULL THEN
    RETURN v_order.id;
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(COALESCE(_lines, '[]'::jsonb))
  LOOP
    v_external_variant_id := NULLIF(v_line->>'external_variant_id', '');
    v_quantity := NULLIF(v_line->>'quantity', '')::numeric;
    IF v_external_variant_id IS NULL OR v_quantity IS NULL OR v_quantity <= 0 THEN
      RAISE EXCEPTION 'Invalid external-order line';
    END IF;

    SELECT * INTO v_listing
    FROM public.commerce_listings
    WHERE connection_id = _connection_id
      AND external_variant_id = v_external_variant_id
      AND status = 'mapped'
      AND product_id IS NOT NULL;

    IF v_listing.id IS NULL THEN
      v_unmapped := array_append(v_unmapped, v_external_variant_id);
    END IF;
  END LOOP;

  INSERT INTO public.external_orders (
    business_id,
    connection_id,
    external_order_id,
    status,
    hold_reason,
    raw_snapshot
  )
  VALUES (
    v_connection.business_id,
    v_connection.id,
    _external_order_id,
    CASE WHEN cardinality(v_unmapped) > 0 THEN 'held_unmapped' ELSE 'reserved' END,
    CASE WHEN cardinality(v_unmapped) > 0
      THEN 'Unmapped external variants: ' || array_to_string(v_unmapped, ', ')
      ELSE NULL
    END,
    _raw_snapshot
  )
  ON CONFLICT (connection_id, external_order_id) DO NOTHING
  RETURNING * INTO v_order;

  IF v_order.id IS NULL THEN
    SELECT * INTO v_order
    FROM public.external_orders
    WHERE connection_id = _connection_id
      AND external_order_id = _external_order_id;
    RETURN v_order.id;
  END IF;

  IF v_order.status = 'reserved' THEN
    FOR v_line IN SELECT * FROM jsonb_array_elements(COALESCE(_lines, '[]'::jsonb))
    LOOP
      v_external_variant_id := v_line->>'external_variant_id';
      v_quantity := (v_line->>'quantity')::numeric;

      SELECT cl.* INTO v_listing
      FROM public.commerce_listings cl
      WHERE cl.connection_id = _connection_id
        AND cl.external_variant_id = v_external_variant_id
        AND cl.status = 'mapped';

      SELECT ca.warehouse_id INTO v_warehouse_id
      FROM public.commerce_allocations ca
      WHERE ca.listing_id = v_listing.id
      ORDER BY ca.created_at
      LIMIT 1;

      INSERT INTO public.inventory_reservations (
        business_id,
        product_id,
        variant_id,
        warehouse_id,
        quantity,
        status,
        created_by
      )
      VALUES (
        v_connection.business_id,
        v_listing.product_id,
        v_listing.variant_id,
        v_warehouse_id,
        v_quantity,
        'active',
        auth.uid()
      );
    END LOOP;
  END IF;

  RETURN v_order.id;
END;
$$;

REVOKE ALL ON FUNCTION public.ingest_external_order(uuid, text, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_external_order(uuid, text, jsonb, jsonb)
  TO service_role;

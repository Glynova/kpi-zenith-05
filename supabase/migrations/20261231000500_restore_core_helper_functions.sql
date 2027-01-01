-- Restore core PostgreSQL helper functions required by sales, inventory, transfers,
-- document numbering, audit logging, notifications, and capability enforcement.
-- Idempotent: safe to run repeatedly on live Supabase and fresh database installs.

-- 1. public.capability_enabled(_business_id, _key)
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
    -- Permissive defaults when no business_settings row exists yet.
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
    WHEN 'enable_stock_transfers' THEN ARRAY['track_locations', 'track_quantity']
    WHEN 'enable_stock_counts' THEN ARRAY['track_quantity']
    WHEN 'enable_low_stock_alerts' THEN ARRAY['track_quantity']
    WHEN 'track_batch' THEN ARRAY['track_quantity']
    WHEN 'track_lot' THEN ARRAY['track_quantity', 'track_batch']
    WHEN 'track_expiry' THEN ARRAY['track_quantity']
    WHEN 'track_serial' THEN ARRAY['track_quantity']
    WHEN 'enable_production' THEN ARRAY['enable_bom', 'track_quantity']
    WHEN 'enable_food_costing' THEN ARRAY['enable_bom', 'track_cost']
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

-- 2. public.require_capability(_business_id, _key, _label)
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
END;
$$;

REVOKE ALL ON FUNCTION public.require_capability(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.require_capability(uuid, text, text) TO authenticated, service_role;

-- 3. public.movement_sign(_type)
CREATE OR REPLACE FUNCTION public.movement_sign(_type text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT CASE lower(COALESCE(_type, ''))
    WHEN 'purchase' THEN 1
    WHEN 'receive' THEN 1
    WHEN 'goods_receipt' THEN 1
    WHEN 'transfer_in' THEN 1
    WHEN 'return_in' THEN 1
    WHEN 'sales_return' THEN 1
    WHEN 'customer_return' THEN 1
    WHEN 'production_in' THEN 1
    WHEN 'production_output' THEN 1
    WHEN 'adjustment_in' THEN 1
    WHEN 'opening' THEN 1
    WHEN 'initial' THEN 1
    WHEN 'restock' THEN 1
    WHEN 'sale' THEN -1
    WHEN 'pos_sale' THEN -1
    WHEN 'transfer_out' THEN -1
    WHEN 'return_out' THEN -1
    WHEN 'supplier_return' THEN -1
    WHEN 'purchase_return' THEN -1
    WHEN 'consumption' THEN -1
    WHEN 'production_out' THEN -1
    WHEN 'waste' THEN -1
    WHEN 'wastage' THEN -1
    WHEN 'damage' THEN -1
    WHEN 'damaged' THEN -1
    WHEN 'adjustment_out' THEN -1
    WHEN 'write_off' THEN -1
    ELSE 0
  END;
$$;

REVOKE ALL ON FUNCTION public.movement_sign(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.movement_sign(text) TO authenticated, service_role;

-- 4. public.payment_terms_days(_terms)
CREATE OR REPLACE FUNCTION public.payment_terms_days(_terms text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN lower(btrim(COALESCE(_terms, ''))) IN ('', 'due_on_receipt', 'cod', 'cash', 'immediate') THEN 0
    WHEN lower(btrim(_terms)) IN ('net_7', 'net7', '7_days') THEN 7
    WHEN lower(btrim(_terms)) IN ('net_15', 'net15', '15_days') THEN 15
    WHEN lower(btrim(_terms)) IN ('net_30', 'net30', '30_days') THEN 30
    WHEN lower(btrim(_terms)) IN ('net_45', 'net45', '45_days') THEN 45
    WHEN lower(btrim(_terms)) IN ('net_60', 'net60', '60_days') THEN 60
    WHEN lower(btrim(_terms)) IN ('net_90', 'net90', '90_days') THEN 90
    WHEN btrim(_terms) ~ '^[0-9]+$' THEN btrim(_terms)::integer
    ELSE 0
  END;
$$;

REVOKE ALL ON FUNCTION public.payment_terms_days(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.payment_terms_days(text) TO authenticated, service_role;

-- 5. public.next_doc_number(_business_id, _prefix) and scoped 4-arg overload
CREATE OR REPLACE FUNCTION public.next_doc_number(_business_id uuid, _prefix text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_year integer := EXTRACT(YEAR FROM now())::integer;
  v_next integer;
  v_prefix text := upper(btrim(COALESCE(NULLIF(_prefix, ''), 'DOC')));
BEGIN
  INSERT INTO public.doc_sequences (business_id, prefix, year, last_number)
  VALUES (_business_id, v_prefix, v_year, 1)
  ON CONFLICT (business_id, prefix, year)
  DO UPDATE SET last_number = public.doc_sequences.last_number + 1
  RETURNING last_number INTO v_next;

  RETURN v_prefix || '-' || v_year || '-' || LPAD(v_next::text, 6, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.next_doc_number(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_doc_number(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.next_doc_number(
  _business_id uuid,
  _prefix text,
  _scope_type text,
  _scope_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_year integer := EXTRACT(YEAR FROM now())::integer;
  v_prefix text := upper(btrim(COALESCE(NULLIF(_prefix, ''), 'DOC')));
  v_scope_type text := lower(btrim(COALESCE(_scope_type, 'business')));
  v_scope_key text := v_scope_type || ':' || COALESCE(_scope_id::text, 'global');
  v_next integer;
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      _business_id::text || ':' || v_prefix || ':' || v_year::text || ':' || v_scope_key,
      0
    )
  );

  SELECT d.last_number + 1
    INTO v_next
    FROM public.doc_sequences d
   WHERE d.business_id = _business_id
     AND d.prefix = v_prefix
     AND d.year = v_year
     AND COALESCE(d.scope_key, '') = v_scope_key
   ORDER BY d.last_number DESC
   LIMIT 1
   FOR UPDATE;

  IF v_next IS NULL THEN
    INSERT INTO public.doc_sequences (business_id, prefix, year, last_number, scope_type, scope_id, scope_key)
    VALUES (_business_id, v_prefix, v_year, 1, v_scope_type, _scope_id, v_scope_key)
    RETURNING last_number INTO v_next;
  ELSE
    UPDATE public.doc_sequences
       SET last_number = v_next
     WHERE business_id = _business_id
       AND prefix = v_prefix
       AND year = v_year
       AND COALESCE(scope_key, '') = v_scope_key;
  END IF;

  RETURN v_prefix || '-' || v_year || '-' || LPAD(v_next::text, 6, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.next_doc_number(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.next_doc_number(uuid, text, text, uuid) TO authenticated, service_role;

-- 6. public.can_manage_sensitive(_business_id)
CREATE OR REPLACE FUNCTION public.can_manage_sensitive(_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE(public.business_role(_business_id)::text, '') IN ('owner', 'admin', 'manager');
$$;

REVOKE ALL ON FUNCTION public.can_manage_sensitive(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_sensitive(uuid) TO authenticated, service_role;

-- 7. public.log_audit_event(...)
CREATE OR REPLACE FUNCTION public.log_audit_event(
  _business_id uuid,
  _action text,
  _module text,
  _record_id text DEFAULT NULL,
  _old_value jsonb DEFAULT NULL,
  _new_value jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_id uuid;
  v_email text;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    SELECT email INTO v_email FROM auth.users WHERE id = auth.uid();
  END IF;

  INSERT INTO public.audit_logs (
    business_id,
    user_id,
    user_email,
    action,
    module,
    record_id,
    old_value,
    new_value
  )
  VALUES (
    _business_id,
    auth.uid(),
    v_email,
    _action,
    _module,
    _record_id,
    _old_value,
    _new_value
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.log_audit_event(uuid, text, text, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_audit_event(uuid, text, text, text, jsonb, jsonb) TO authenticated, service_role;

-- 8. public.notify_business(...)
CREATE OR REPLACE FUNCTION public.notify_business(
  _business_id uuid,
  _type text,
  _title text,
  _message text,
  _link text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  INSERT INTO public.notifications (business_id, type, title, message, link, is_read)
  VALUES (_business_id, COALESCE(_type, 'info'), _title, _message, _link, false);
END;
$$;

REVOKE ALL ON FUNCTION public.notify_business(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notify_business(uuid, text, text, text, text) TO authenticated, service_role;

-- 9. public.sale_line_totals(...)
CREATE OR REPLACE FUNCTION public.sale_line_totals(
  _quantity numeric,
  _unit_price numeric,
  _discount numeric DEFAULT 0,
  _discount_type text DEFAULT 'fixed',
  _tax_rate numeric DEFAULT 0,
  _tax_inclusive boolean DEFAULT false
)
RETURNS TABLE (
  gross numeric,
  discount numeric,
  net numeric,
  tax numeric,
  total numeric
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $$
DECLARE
  v_gross numeric;
  v_disc numeric;
  v_after numeric;
  v_rate numeric := GREATEST(COALESCE(_tax_rate, 0), 0);
  v_net numeric;
  v_tax numeric;
  v_total numeric;
BEGIN
  v_gross := ROUND(GREATEST(COALESCE(_quantity, 0), 0) * GREATEST(COALESCE(_unit_price, 0), 0), 2);
  IF lower(COALESCE(_discount_type, 'fixed')) IN ('percent', 'percentage', '%') THEN
    v_disc := ROUND(v_gross * LEAST(GREATEST(COALESCE(_discount, 0), 0), 100) / 100.0, 2);
  ELSE
    v_disc := ROUND(LEAST(GREATEST(COALESCE(_discount, 0), 0), v_gross), 2);
  END IF;

  v_after := GREATEST(v_gross - v_disc, 0);

  IF COALESCE(_tax_inclusive, false) AND v_rate > 0 THEN
    v_net := ROUND(v_after / (1 + v_rate / 100.0), 2);
    v_tax := ROUND(v_after - v_net, 2);
    v_total := ROUND(v_after, 2);
  ELSE
    v_net := ROUND(v_after, 2);
    v_tax := ROUND(v_net * v_rate / 100.0, 2);
    v_total := ROUND(v_net + v_tax, 2);
  END IF;

  RETURN QUERY SELECT v_gross, v_disc, v_net, v_tax, v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.sale_line_totals(numeric, numeric, numeric, text, numeric, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sale_line_totals(numeric, numeric, numeric, text, numeric, boolean) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

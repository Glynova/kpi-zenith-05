-- =====================================================================
-- POS Sale Completion Repair Migration
-- Idempotent repair synchronizing Supabase migrations with Drizzle guards:
--   1. Restores missing capability_enabled() and require_capability().
--   2. Ensures bundle_components, add-on tables, and product costing/tax columns exist.
--   3. Allows open business-owned cash registers in guard_sale_capability()
--      and supports product/pack tax rates in exclusive tax validation.
--   4. Allows Non-VAT/exempt and confirmed SC/PWD lines without false
--      manager-override errors in guard_sale_item_tax_type().
--   5. Provides safe seeded statutory defaults when custom rules are empty.
--   6. Updates complete_sale() and create_complete_pos_sale() cleanly.
-- =====================================================================

-- 1. Capability Engine Helpers (mirrors Drizzle 0004)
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
$$;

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
END;
$$;

REVOKE ALL ON FUNCTION public.require_capability(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.require_capability(uuid, text, text) TO authenticated, service_role;

-- 2. Schema Parity for Products, Bundle Components & Add-ons
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS item_type text NOT NULL DEFAULT 'product',
  ADD COLUMN IF NOT EXISTS item_subtype text,
  ADD COLUMN IF NOT EXISTS costing_method text,
  ADD COLUMN IF NOT EXISTS track_stock boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS consumption_mode text DEFAULT 'on_sale',
  ADD COLUMN IF NOT EXISTS output_quantity numeric DEFAULT 1,
  ADD COLUMN IF NOT EXISTS last_purchase_cost numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS default_tax_type text NOT NULL DEFAULT 'VAT';

ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS last_purchase_cost numeric NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.bundle_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  bundle_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  component_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  quantity numeric NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_cost numeric NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  waste_percent numeric NOT NULL DEFAULT 0,
  entered_quantity numeric,
  entered_unit text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (bundle_product_id <> component_product_id)
);
CREATE INDEX IF NOT EXISTS bundle_components_bundle_idx ON public.bundle_components(bundle_product_id);
ALTER TABLE public.bundle_components ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bundle_components TO authenticated;
GRANT ALL ON public.bundle_components TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bundle_components' AND policyname = 'Members read bundle components') THEN
    CREATE POLICY "Members read bundle components" ON public.bundle_components FOR SELECT TO authenticated USING (public.is_business_member(business_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bundle_components' AND policyname = 'Writers insert bundle components') THEN
    CREATE POLICY "Writers insert bundle components" ON public.bundle_components FOR INSERT TO authenticated WITH CHECK (public.can_write_business(business_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bundle_components' AND policyname = 'Writers update bundle components') THEN
    CREATE POLICY "Writers update bundle components" ON public.bundle_components FOR UPDATE TO authenticated USING (public.can_write_business(business_id)) WITH CHECK (public.can_write_business(business_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bundle_components' AND policyname = 'Writers delete bundle components') THEN
    CREATE POLICY "Writers delete bundle components" ON public.bundle_components FOR DELETE TO authenticated USING (public.can_write_business(business_id));
  END IF;
END
$$;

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

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['addon_groups','addon_options','addon_option_components','product_addon_groups','sale_item_addons'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = t AND policyname = t || ' members read') THEN
      EXECUTE format('CREATE POLICY "%1$s members read" ON public.%1$I FOR SELECT TO authenticated USING (public.is_business_member(business_id))', t);
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sale_item_addons' AND policyname = 'sale_item_addons writers insert') THEN
    CREATE POLICY "sale_item_addons writers insert" ON public.sale_item_addons FOR INSERT TO authenticated WITH CHECK (public.can_write_business(business_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'sale_item_addons' AND policyname = 'sale_item_addons writers update') THEN
    CREATE POLICY "sale_item_addons writers update" ON public.sale_item_addons FOR UPDATE TO authenticated USING (public.can_write_business(business_id)) WITH CHECK (public.can_write_business(business_id));
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.post_sale_addons()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  comp record;
  extra numeric := 0;
BEGIN
  IF NOT COALESCE((SELECT track_quantity FROM public.business_settings WHERE business_id = NEW.business_id), true) THEN
    RETURN NULL;
  END IF;
  FOR comp IN
    SELECT ac.component_product_id, ac.variant_id, ROUND(ac.quantity * si.quantity, 4) AS need, p.unit,
           COALESCE(NULLIF(b.average_cost, 0), NULLIF(v.cost_price, 0),
                    CASE WHEN ac.variant_id IS NULL THEN COALESCE(NULLIF(p.average_cost, 0), p.cost_price) END, 0) AS component_cost
      FROM public.sale_item_addons sa
      JOIN public.sale_items si ON si.id = sa.sale_item_id AND si.sale_id = NEW.id
      JOIN public.addon_option_components ac ON ac.option_id = sa.option_id
      JOIN public.products p ON p.id = ac.component_product_id AND p.business_id = NEW.business_id
      LEFT JOIN public.product_variants v ON v.id = ac.variant_id
      LEFT JOIN public.inventory_balances b ON b.business_id = NEW.business_id AND b.product_id = p.id
        AND b.variant_id IS NOT DISTINCT FROM ac.variant_id AND b.warehouse_id IS NOT DISTINCT FROM NEW.location_id
  LOOP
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
END;
$$;
DROP TRIGGER IF EXISTS post_sale_addons_trg ON public.sales;
CREATE TRIGGER post_sale_addons_trg AFTER UPDATE OF inventory_posted ON public.sales
  FOR EACH ROW WHEN (NEW.inventory_posted AND NOT COALESCE(OLD.inventory_posted, false))
  EXECUTE FUNCTION public.post_sale_addons();
REVOKE EXECUTE ON FUNCTION public.post_sale_addons() FROM PUBLIC, anon, authenticated;

-- 3. Repair Exclusive Tax Validation & Capability Gate
CREATE OR REPLACE FUNCTION public.validate_sale_tax_for_items(
  _sale_id uuid,
  _business_id uuid,
  _subtotal numeric,
  _discount_type text,
  _discount_value numeric,
  _submitted_tax numeric,
  _tax_inclusive boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  bs public.business_settings%ROWTYPE;
  item_discount numeric;
  after_line_discount numeric;
  order_discount numeric;
  taxable numeric;
  discount_scale numeric;
  line_tax numeric;
  expected_tax numeric;
  has_tax_profile boolean := false;
  tax_tolerance constant numeric := 0.05;
BEGIN
  IF COALESCE(_tax_inclusive, false)
     OR NOT EXISTS (SELECT 1 FROM public.sale_items WHERE sale_id = _sale_id) THEN
    RETURN;
  END IF;

  SELECT * INTO bs
  FROM public.business_settings
  WHERE business_id = _business_id;

  SELECT EXISTS (
    SELECT 1 FROM public.business_tax_profiles btp
     WHERE btp.business_id = _business_id
       AND btp.tax_status IN ('vat_registered', 'gst_registered', 'sales_tax_registered')
  ) INTO has_tax_profile;

  SELECT ROUND(COALESCE(SUM(ROUND(COALESCE(discount, 0), 2)), 0), 2)
  INTO item_discount
  FROM public.sale_items
  WHERE sale_id = _sale_id;

  after_line_discount := GREATEST(
    ROUND(COALESCE(_subtotal, 0) - item_discount, 2),
    0
  );
  IF COALESCE(_discount_type, 'amount') = 'percent' THEN
    order_discount := ROUND(
      after_line_discount * LEAST(GREATEST(COALESCE(_discount_value, 0), 0), 100) / 100,
      2
    );
  ELSE
    order_discount := ROUND(
      LEAST(GREATEST(COALESCE(_discount_value, 0), 0), after_line_discount),
      2
    );
  END IF;
  taxable := GREATEST(after_line_discount - order_discount, 0);
  discount_scale := CASE
    WHEN after_line_discount > 0 THEN taxable / after_line_discount
    ELSE 1
  END;

  SELECT COALESCE(SUM(
    ROUND(
      GREATEST(
        ROUND(COALESCE(si.quantity, 0) * COALESCE(si.unit_price, 0), 2)
          - ROUND(COALESCE(si.discount, 0), 2),
        0
      )
      * CASE
          WHEN COALESCE(si.tax_type, 'VAT') <> 'VAT'
            OR EXISTS (
              SELECT 1 FROM public.business_compliance bc
               WHERE bc.business_id = _business_id
                 AND bc.jurisdiction = 'PH'
                 AND bc.vat_registration_type <> 'vat'
            ) THEN 0
          WHEN p.tax_rate IS NOT NULL AND p.tax_rate > 0 THEN p.tax_rate
          WHEN bs.tax_rate IS NOT NULL AND bs.tax_rate > 0 THEN bs.tax_rate
          WHEN has_tax_profile AND COALESCE(si.tax_rate, 0) BETWEEN 0 AND 30 THEN COALESCE(si.tax_rate, 0)
          ELSE 0
        END / 100,
      2
    )
  ), 0)
  INTO line_tax
  FROM public.sale_items si
  LEFT JOIN public.products p
    ON p.id = si.product_id
   AND p.business_id = _business_id
  WHERE si.sale_id = _sale_id;

  expected_tax := ROUND(line_tax * discount_scale, 2);
  IF ABS(COALESCE(_submitted_tax, 0) - expected_tax) > tax_tolerance THEN
    RAISE EXCEPTION
      'Tax % does not match expected product-rate tax % on a taxable amount of %',
      ROUND(COALESCE(_submitted_tax, 0), 2),
      expected_tax,
      taxable
      USING ERRCODE = 'check_violation';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_sale_capability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  bs public.business_settings%ROWTYPE;
  total_discount numeric;
  taxable numeric;
  max_rate numeric;
  max_tax numeric;
  expected_total numeric;
  check_money boolean := (TG_OP = 'INSERT');
  has_open_register boolean := false;
  has_tax_profile boolean := false;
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
    IF NEW.document_type IN ('return', 'sales_return', 'credit_note') THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_returns', 'Returns');
    END IF;
    IF COALESCE(NEW.shipping, 0) <> 0 OR NEW.shipping_method IS NOT NULL OR NEW.tracking_number IS NOT NULL THEN
      PERFORM public.require_capability(NEW.business_id, 'enable_shipping', 'Shipping and delivery');
    END IF;
    IF NEW.register_id IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM public.cash_registers r
         WHERE r.id = NEW.register_id
           AND r.business_id = NEW.business_id
           AND r.status = 'open'
      ) INTO has_open_register;
      IF NOT has_open_register THEN
        PERFORM public.require_capability(NEW.business_id, 'enable_cash_register', 'Cash registers');
      END IF;
    END IF;
  ELSE
    check_money := (
      COALESCE(NEW.subtotal, 0) IS DISTINCT FROM COALESCE(OLD.subtotal, 0)
      OR COALESCE(NEW.discount, 0) IS DISTINCT FROM COALESCE(OLD.discount, 0)
      OR COALESCE(NEW.discount_type, 'amount') IS DISTINCT FROM COALESCE(OLD.discount_type, 'amount')
      OR COALESCE(NEW.discount_value, 0) IS DISTINCT FROM COALESCE(OLD.discount_value, 0)
      OR COALESCE(NEW.tax, 0) IS DISTINCT FROM COALESCE(OLD.tax, 0)
      OR COALESCE(NEW.tax_inclusive, false) IS DISTINCT FROM COALESCE(OLD.tax_inclusive, false)
      OR COALESCE(NEW.total, 0) IS DISTINCT FROM COALESCE(OLD.total, 0)
      OR COALESCE(NEW.shipping, 0) IS DISTINCT FROM COALESCE(OLD.shipping, 0)
      OR COALESCE(NEW.other_charges, 0) IS DISTINCT FROM COALESCE(OLD.other_charges, 0)
    );
  END IF;

  IF NOT check_money THEN
    RETURN NEW;
  END IF;

  SELECT * INTO bs
  FROM public.business_settings
  WHERE business_id = NEW.business_id;

  total_discount := LEAST(
    GREATEST(COALESCE(NEW.discount, 0), 0),
    GREATEST(COALESCE(NEW.subtotal, 0), 0)
  );
  taxable := GREATEST(COALESCE(NEW.subtotal, 0) - total_discount, 0);

  IF NOT COALESCE(NEW.tax_inclusive, false) THEN
    SELECT EXISTS (
      SELECT 1 FROM public.business_tax_profiles btp
       WHERE btp.business_id = NEW.business_id
         AND btp.tax_status IN ('vat_registered', 'gst_registered', 'sales_tax_registered')
    ) INTO has_tax_profile;

    max_rate := GREATEST(
      COALESCE(bs.tax_rate, 0),
      COALESCE((SELECT MAX(COALESCE(p.tax_rate, 0)) FROM public.products p WHERE p.business_id = NEW.business_id), 0),
      CASE WHEN has_tax_profile THEN 30 ELSE 0 END
    );
    max_tax := ROUND(taxable * GREATEST(max_rate, 0) / 100, 2);
    IF COALESCE(NEW.tax, 0) > max_tax + 0.05 THEN
      RAISE EXCEPTION
        'Tax % exceeds % on a taxable amount of % (tax is charged once, after discount)',
        ROUND(COALESCE(NEW.tax, 0), 2),
        max_tax,
        taxable
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  PERFORM public.validate_sale_tax_for_items(
    NEW.id,
    NEW.business_id,
    NEW.subtotal,
    NEW.discount_type,
    NEW.discount_value,
    NEW.tax,
    NEW.tax_inclusive
  );

  expected_total := ROUND(
    taxable + COALESCE(NEW.tax, 0) + COALESCE(NEW.shipping, 0) + COALESCE(NEW.other_charges, 0),
    2
  );
  IF ABS(COALESCE(NEW.total, 0) - expected_total) > 0.05 THEN
    RAISE EXCEPTION
      'Sale total % does not match % (taxable % + tax % + shipping % + charges %)',
      ROUND(COALESCE(NEW.total, 0), 2),
      expected_total,
      taxable,
      ROUND(COALESCE(NEW.tax, 0), 2),
      COALESCE(NEW.shipping, 0),
      COALESCE(NEW.other_charges, 0)
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

-- 4. Repair Sale Item Tax Type Trigger (Non-VAT & Confirmed Statutory Exemptions)
CREATE OR REPLACE FUNCTION public.guard_sale_item_tax_type()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  product_type text;
  is_non_vat_business boolean := false;
  is_statutory_sale boolean := false;
BEGIN
  SELECT COALESCE(p.default_tax_type, 'VAT')
    INTO product_type
    FROM public.products p
   WHERE p.id = NEW.product_id
     AND p.business_id = NEW.business_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale item product does not belong to this business';
  END IF;

  NEW.tax_type := COALESCE(NEW.tax_type, product_type);

  IF NEW.tax_type IS DISTINCT FROM product_type
     AND NOT public.can_manage_sensitive(NEW.business_id) THEN
    SELECT (
      EXISTS (
        SELECT 1 FROM public.business_compliance bc
         WHERE bc.business_id = NEW.business_id
           AND bc.jurisdiction = 'PH'
           AND bc.vat_registration_type <> 'vat'
      )
      OR EXISTS (
        SELECT 1 FROM public.business_tax_profiles btp
         WHERE btp.business_id = NEW.business_id
           AND btp.tax_status IN ('non_vat', 'exempt', 'not_collecting', 'not_registered', 'non_gst')
      )
    ) INTO is_non_vat_business;

    SELECT EXISTS (
      SELECT 1 FROM public.sales s
       WHERE s.id = NEW.sale_id
         AND s.business_id = NEW.business_id
         AND s.statutory_discount_type IS NOT NULL
         AND COALESCE(s.statutory_eligibility_confirmed, false)
    ) INTO is_statutory_sale;

    IF NOT (
      (NEW.tax_type = 'VAT_EXEMPT' AND (is_non_vat_business OR is_statutory_sale))
    ) THEN
      RAISE EXCEPTION 'Only an authorized manager may override a product tax type';
    END IF;
  END IF;

  IF NEW.tax_type IN ('VAT_EXEMPT', 'ZERO_RATED') THEN
    NEW.tax_rate := 0;
  END IF;
  RETURN NEW;
END;
$$;

-- 5. Repair Statutory Discount Snapshot Trigger (Preserve Guard + Seeded Fallback)
CREATE OR REPLACE FUNCTION public.guard_statutory_discount_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  rule jsonb;
  jurisdiction text;
  effective_rate numeric;
BEGIN
  IF NEW.statutory_discount_type IS NULL THEN
    IF COALESCE(NEW.statutory_discount_amount, 0) > 0 THEN
      RAISE EXCEPTION 'A statutory discount type is required';
    END IF;
    RETURN NEW;
  END IF;

  SELECT bc.jurisdiction, bc.statutory_discount_rules->NEW.statutory_discount_type
    INTO jurisdiction, rule
    FROM public.business_compliance bc
   WHERE bc.business_id = NEW.business_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business compliance settings are required for a statutory discount';
  END IF;
  IF jurisdiction <> 'PH' THEN
    RETURN NEW;
  END IF;

  -- Fall back to standard seeded PH 20% rule when statutory_discount_rules has not yet been customized.
  IF rule IS NULL AND NEW.statutory_discount_type IN ('senior_citizen', 'pwd', 'athlete', 'solo_parent') THEN
    rule := '{"rate": 20, "vat_treatment": "eligible_items_exempt", "require_tin": false}'::jsonb;
  END IF;

  IF length(btrim(COALESCE(NEW.statutory_buyer_name, ''))) < 2
     OR length(btrim(COALESCE(NEW.statutory_buyer_id, ''))) < 2
     OR COALESCE(NEW.statutory_discount_amount, 0) <= 0
     OR NOT NEW.statutory_eligibility_confirmed THEN
    RAISE EXCEPTION 'Statutory discount requires buyer name, ID, eligibility confirmation and a positive discount';
  END IF;
  IF rule IS NULL
     OR COALESCE((rule->>'rate')::numeric, 0) <= 0
     OR COALESCE(rule->>'vat_treatment', 'manual_review') = 'manual_review' THEN
    RAISE EXCEPTION 'Configure the statutory discount rate and VAT treatment before issuing';
  END IF;
  IF COALESCE((rule->>'require_tin')::boolean, false)
     AND length(btrim(COALESCE(NEW.statutory_buyer_tin, ''))) < 2 THEN
    RAISE EXCEPTION 'This statutory discount requires the buyer TIN';
  END IF;

  effective_rate := (rule->>'rate')::numeric;
  IF NEW.discount_type <> 'percent'
     OR ABS(COALESCE(NEW.discount_value, 0) - effective_rate) > 0.0001
     OR ABS(COALESCE(NEW.statutory_discount_amount, 0) -
       ROUND(COALESCE(NEW.subtotal, 0) * effective_rate / 100, 2)) > 0.02 THEN
    RAISE EXCEPTION 'Statutory discount amount does not match the configured rate';
  END IF;

  RETURN NEW;
END;
$$;

-- 6. Update complete_sale() to Drizzle 0047 Parity (BOM, Variants, Add-ons, Valid Column Names)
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
    SELECT si.*, p.has_bom, p.inventory_model, p.average_cost, p.standard_cost, p.cost_price,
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
                    need, need, comp.unit, comp.component_cost, comp.component_cost * need,
                    s.sale_number, 'sale', s.id, s.sale_date,
                    'Component for ' || s.sale_number, COALESCE(s.created_by, auth.uid()));
            total_cogs := total_cogs + comp.component_cost * need;
          END LOOP;
        END IF;
      END IF;
      CONTINUE;
    END IF;

    CONTINUE WHEN it.inventory_model IN ('service','non_stock','digital','non_stocked_item')
               OR it.item_type IN ('service', 'non_stock')
               OR NOT COALESCE(it.track_stock, true);
    IF NOT COALESCE(bs.track_quantity, true) THEN CONTINUE; END IF;

    IF it.has_bom AND COALESCE(it.consumption_mode, 'on_sale') <> 'on_production'
       AND COALESCE(bs.sales_bom_mode, 'finished_good') = 'consume_components' THEN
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

    INSERT INTO public.inventory_movements
      (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit,
       unit_cost, total_cost, reference, reference_type, reference_id, movement_date, notes, created_by)
    VALUES (s.business_id, it.product_id, it.variant_id, s.location_id, 'sale',
            it.quantity, it.quantity, it.unit, cost, cost * it.quantity,
            s.sale_number, 'sale', s.id, s.sale_date, 'Sale ' || s.sale_number,
            COALESCE(s.created_by, auth.uid()));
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

-- 7. Deterministic create_complete_pos_sale() with Tax Type + Statutory Snapshots
CREATE OR REPLACE FUNCTION public.create_complete_pos_sale(
  _sale jsonb,
  _items jsonb,
  _payments jsonb,
  _pin text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_business_id uuid;
  v_sale_id uuid;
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
  line_result record;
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
  IF v_business_id IS NULL OR v_sale_id IS NULL
     OR NOT public.can_write_business(v_business_id) THEN
    RAISE EXCEPTION 'Not allowed to complete a sale for this business';
  END IF;
  IF NULLIF(_sale->>'customer_id', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.customers c
     WHERE c.id = (_sale->>'customer_id')::uuid AND c.business_id = v_business_id
  ) THEN
    RAISE EXCEPTION 'Customer does not belong to this business';
  END IF;
  IF NULLIF(_sale->>'location_id', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.warehouses w
     WHERE w.id = (_sale->>'location_id')::uuid AND w.business_id = v_business_id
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
    NULLIF(_sale->>'location_id', '')::uuid,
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
    IF NOT EXISTS (
      SELECT 1 FROM public.products p
       WHERE p.id = NULLIF(item->>'product_id', '')::uuid AND p.business_id = v_business_id
    ) THEN
      RAISE EXCEPTION 'A POS item does not belong to this business';
    END IF;
    IF NULLIF(item->>'variant_id', '') IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.product_variants v
       WHERE v.id = (item->>'variant_id')::uuid AND v.product_id = (item->>'product_id')::uuid
    ) THEN
      RAISE EXCEPTION 'A POS variant does not belong to its product';
    END IF;

    v_line_tax_type := COALESCE(
      NULLIF(item->>'tax_type', ''),
      (SELECT p.default_tax_type FROM public.products p WHERE p.id = NULLIF(item->>'product_id', '')::uuid AND p.business_id = v_business_id),
      'VAT'
    );
    v_line_tax_rate := CASE
      WHEN v_line_tax_type IN ('VAT_EXEMPT', 'ZERO_RATED') OR v_is_ph_non_vat THEN 0
      ELSE COALESCE(NULLIF(item->>'tax_rate', '')::numeric, 0)
    END;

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
      unit, quantity, unit_price, unit_cost, discount, discount_type,
      tax_rate, tax_type, tax, total, condition, notes
    ) VALUES (
      sale_item_id, v_business_id, v_sale_id,
      NULLIF(item->>'product_id', '')::uuid,
      NULLIF(item->>'variant_id', '')::uuid,
      NULLIF(item->>'product_name', ''), NULLIF(item->>'sku', ''),
      NULLIF(item->>'unit', ''), (item->>'quantity')::numeric,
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

  IF NULLIF(_pin, '') IS NOT NULL THEN
    approval_result := public.approve_negative_stock_sale(v_sale_id, _pin);
    IF NOT COALESCE((approval_result->>'approved')::boolean, false) THEN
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

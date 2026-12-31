-- ============================================================================
-- Daraven ERP — Full Canonical Schema Parity for `public.products`
-- Target project: pjbnnblwmwnijfhgqyeq (https://pjbnnblwmwnijfhgqyeq.supabase.co)
--
-- Safe & idempotent: re-runnable anytime in Supabase SQL Editor.
-- Supersedes 20261231000200_fix_products_made_from_columns.sql and fixes:
--   • "Could not find the 'is_purchasable' column of 'products' in the schema cache"
--   • "Could not find the 'consumption_mode' column of 'products' in the schema cache"
--   • Any other missing canonical `public.products` column
--
-- Preserves all existing rows, IDs, column types, RLS policies, and indexes.
-- ============================================================================

-- 1. Add every missing canonical column on public.products (matches src/integrations/supabase/types.ts)
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS assigned_employee_id uuid,
  ADD COLUMN IF NOT EXISTS average_cost numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS barcode text,
  ADD COLUMN IF NOT EXISTS batch_number text,
  ADD COLUMN IF NOT EXISTS billing_unit text,
  ADD COLUMN IF NOT EXISTS bin_location text,
  ADD COLUMN IF NOT EXISTS brand text,
  ADD COLUMN IF NOT EXISTS bundle_fixed_price boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS category_attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS category_id uuid,
  ADD COLUMN IF NOT EXISTS commission_rate numeric,
  ADD COLUMN IF NOT EXISTS consumption_mode text NOT NULL DEFAULT 'on_sale',
  ADD COLUMN IF NOT EXISTS cost_price numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS costing_method text,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS default_location_id uuid,
  ADD COLUMN IF NOT EXISTS default_tax_type text NOT NULL DEFAULT 'VAT',
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS dimensions jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS expiration_date date,
  ADD COLUMN IF NOT EXISTS has_bom boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS has_variants boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS image_urls text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS income_account text,
  ADD COLUMN IF NOT EXISTS internal_ref text,
  ADD COLUMN IF NOT EXISTS inventory_model text NOT NULL DEFAULT 'stocked_item',
  ADD COLUMN IF NOT EXISTS is_finished_good boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_purchasable boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_sellable boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS item_subtype text,
  ADD COLUMN IF NOT EXISTS item_type text NOT NULL DEFAULT 'product',
  ADD COLUMN IF NOT EXISTS labor_hours numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS labor_rate numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_purchase_cost numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_purchase_date date,
  ADD COLUMN IF NOT EXISTS max_stock numeric,
  ADD COLUMN IF NOT EXISTS min_stock numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS negative_stock_mode text NOT NULL DEFAULT 'inherit',
  ADD COLUMN IF NOT EXISTS output_quantity numeric NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS overhead_per_unit numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS price_includes_tax boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS product_type text NOT NULL DEFAULT 'standard',
  ADD COLUMN IF NOT EXISTS purchase_conversion numeric NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS purchase_unit text,
  ADD COLUMN IF NOT EXISTS registered_cost numeric,
  ADD COLUMN IF NOT EXISTS reorder_level numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reorder_quantity numeric,
  ADD COLUMN IF NOT EXISTS requires_booking boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reserved_stock numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS selling_price numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS serial_number text,
  ADD COLUMN IF NOT EXISTS service_duration_minutes numeric,
  ADD COLUMN IF NOT EXISTS sku text,
  ADD COLUMN IF NOT EXISTS standard_cost numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS stock numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS subcategory_id uuid,
  ADD COLUMN IF NOT EXISTS supplier_id uuid,
  ADD COLUMN IF NOT EXISTS supplier_item_code text,
  ADD COLUMN IF NOT EXISTS tax_rate numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS track_batch boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS track_expiry boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS track_serial boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS track_stock boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS track_warranty boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'pc',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS variant_options jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS warranty_months numeric,
  ADD COLUMN IF NOT EXISTS weight numeric,
  ADD COLUMN IF NOT EXISTS wholesale_price numeric;

-- 2. Ensure safe defaults for columns that older base schemas left empty ('') or false
ALTER TABLE public.products
  ALTER COLUMN consumption_mode SET DEFAULT 'on_sale',
  ALTER COLUMN output_quantity SET DEFAULT 1,
  ALTER COLUMN labor_hours SET DEFAULT 0,
  ALTER COLUMN labor_rate SET DEFAULT 0,
  ALTER COLUMN overhead_per_unit SET DEFAULT 0,
  ALTER COLUMN negative_stock_mode SET DEFAULT 'inherit',
  ALTER COLUMN default_tax_type SET DEFAULT 'VAT',
  ALTER COLUMN inventory_model SET DEFAULT 'stocked_item',
  ALTER COLUMN item_type SET DEFAULT 'product',
  ALTER COLUMN product_type SET DEFAULT 'standard',
  ALTER COLUMN is_purchasable SET DEFAULT true,
  ALTER COLUMN is_sellable SET DEFAULT true,
  ALTER COLUMN track_stock SET DEFAULT true,
  ALTER COLUMN status SET DEFAULT 'active',
  ALTER COLUMN unit SET DEFAULT 'pc';

-- 3. Add product_variants.last_purchase_cost if table exists
DO $$
BEGIN
  IF to_regclass('public.product_variants') IS NOT NULL THEN
    ALTER TABLE public.product_variants
      ADD COLUMN IF NOT EXISTS last_purchase_cost numeric NOT NULL DEFAULT 0;
  END IF;
END
$$;

-- 4. Normalize legacy NULL/empty/invalid values before applying CHECK constraints
UPDATE public.products
SET consumption_mode = 'on_sale'
WHERE consumption_mode IS NULL
   OR consumption_mode NOT IN ('on_sale', 'on_production');

UPDATE public.products
SET output_quantity = 1
WHERE output_quantity IS NULL
   OR output_quantity <= 0;

UPDATE public.products
SET labor_hours = 0
WHERE labor_hours IS NULL
   OR labor_hours < 0;

UPDATE public.products
SET labor_rate = 0
WHERE labor_rate IS NULL
   OR labor_rate < 0;

UPDATE public.products
SET overhead_per_unit = 0
WHERE overhead_per_unit IS NULL
   OR overhead_per_unit < 0;

UPDATE public.products
SET negative_stock_mode = 'inherit'
WHERE negative_stock_mode IS NULL
   OR btrim(negative_stock_mode) = '';

UPDATE public.products
SET inventory_model = 'stocked_item'
WHERE inventory_model IS NULL
   OR btrim(inventory_model) = '';

UPDATE public.products
SET item_type = 'product'
WHERE item_type IS NULL
   OR btrim(item_type) = '';

UPDATE public.products
SET product_type = 'standard'
WHERE product_type IS NULL
   OR btrim(product_type) = '';

UPDATE public.products
SET default_tax_type = 'VAT'
WHERE default_tax_type IS NULL
   OR btrim(default_tax_type) = '';

UPDATE public.products
SET status = 'active'
WHERE status IS NULL
   OR btrim(status) = '';

UPDATE public.products
SET unit = 'pc'
WHERE unit IS NULL
   OR btrim(unit) = '';

-- 5. Guarded CHECK constraints matching drizzle 0019_made_from_engine.sql
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'products_consumption_mode_chk'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_consumption_mode_chk
      CHECK (consumption_mode IN ('on_sale', 'on_production'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'products_made_from_nonneg_chk'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_made_from_nonneg_chk
      CHECK (
        output_quantity > 0
        AND labor_hours >= 0
        AND labor_rate >= 0
        AND overhead_per_unit >= 0
      );
  END IF;
END
$$;

-- 6. Refresh PostgREST schema cache so API reads/writes see all columns immediately
NOTIFY pgrst, 'reload schema';

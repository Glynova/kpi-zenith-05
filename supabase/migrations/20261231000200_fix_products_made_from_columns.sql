-- ============================================================================
-- Daraven ERP — Repair Missing `public.products` Made-From & Item Columns
-- Target project: pjbnnblwmwnijfhgqyeq (https://pjbnnblwmwnijfhgqyeq.supabase.co)
--
-- Safe & idempotent: re-runnable anytime in Supabase SQL Editor.
-- Fixes: "Could not find the 'consumption_mode' column of 'products' in the schema cache"
-- Also ensures all made-from and item metadata columns exist with valid defaults,
-- normalizes legacy rows before applying check constraints, and reloads PostgREST.
-- ============================================================================

-- 1. Add missing made-from and item metadata columns on public.products
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS consumption_mode text NOT NULL DEFAULT 'on_sale',
  ADD COLUMN IF NOT EXISTS output_quantity numeric NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS labor_hours numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS labor_rate numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS overhead_per_unit numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS item_type text NOT NULL DEFAULT 'product',
  ADD COLUMN IF NOT EXISTS item_subtype text,
  ADD COLUMN IF NOT EXISTS costing_method text,
  ADD COLUMN IF NOT EXISTS track_stock boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS last_purchase_cost numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS default_tax_type text NOT NULL DEFAULT 'VAT',
  ADD COLUMN IF NOT EXISTS bundle_fixed_price boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS has_bom boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS has_variants boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS image_urls text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS negative_stock_mode text NOT NULL DEFAULT 'inherit';

-- Ensure consumption_mode defaults to 'on_sale' (base schema historically used '')
ALTER TABLE public.products
  ALTER COLUMN consumption_mode SET DEFAULT 'on_sale',
  ALTER COLUMN output_quantity SET DEFAULT 1,
  ALTER COLUMN labor_hours SET DEFAULT 0,
  ALTER COLUMN labor_rate SET DEFAULT 0,
  ALTER COLUMN overhead_per_unit SET DEFAULT 0,
  ALTER COLUMN negative_stock_mode SET DEFAULT 'inherit';

-- 2. Add product_variants.last_purchase_cost if table exists
DO $$
BEGIN
  IF to_regclass('public.product_variants') IS NOT NULL THEN
    ALTER TABLE public.product_variants
      ADD COLUMN IF NOT EXISTS last_purchase_cost numeric NOT NULL DEFAULT 0;
  END IF;
END
$$;

-- 3. Normalize any legacy/NULL/invalid values before applying CHECK constraints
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

-- 4. Guarded CHECK constraints matching drizzle 0019_made_from_engine.sql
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

-- 5. Refresh PostgREST schema cache so API reads/writes see new columns immediately
NOTIFY pgrst, 'reload schema';

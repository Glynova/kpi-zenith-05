-- ============================================================================
-- Storage Buckets, Baseline Tenant Helper RLS & Locked All-Access Plan Seed
-- Preserves exact active subscription plan pricing from src/lib/billing.ts:
--   All-Access $20/mo base across 7 terms + 14-day free trial (UNCHANGED).
-- ============================================================================

-- 1. Core Storage Buckets
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'product-images',
    'product-images',
    false,
    10485760,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
  ),
  (
    'backups',
    'backups',
    false,
    52428800,
    ARRAY['application/json', 'text/csv', 'application/gzip']
  )
ON CONFLICT (id) DO NOTHING;

-- 2. Scoped Storage Policies for product-images (path prefix: <business_id>/...)
DROP POLICY IF EXISTS "members_read_product_images" ON storage.objects;
CREATE POLICY "members_read_product_images"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND EXISTS (
      SELECT 1
      FROM public.user_businesses ub
      WHERE ub.user_id = auth.uid()
        AND ub.status = 'active'
        AND ub.business_id::text = split_part(name, '/', 1)
    )
  );

DROP POLICY IF EXISTS "members_write_product_images" ON storage.objects;
CREATE POLICY "members_write_product_images"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND EXISTS (
      SELECT 1
      FROM public.user_businesses ub
      WHERE ub.user_id = auth.uid()
        AND ub.status = 'active'
        AND ub.business_id::text = split_part(name, '/', 1)
    )
  );

DROP POLICY IF EXISTS "members_update_product_images" ON storage.objects;
CREATE POLICY "members_update_product_images"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND EXISTS (
      SELECT 1
      FROM public.user_businesses ub
      WHERE ub.user_id = auth.uid()
        AND ub.status = 'active'
        AND ub.business_id::text = split_part(name, '/', 1)
    )
  );

DROP POLICY IF EXISTS "members_delete_product_images" ON storage.objects;
CREATE POLICY "members_delete_product_images"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND EXISTS (
      SELECT 1
      FROM public.user_businesses ub
      WHERE ub.user_id = auth.uid()
        AND ub.status = 'active'
        AND ub.role IN ('owner', 'admin', 'manager')
        AND ub.business_id::text = split_part(name, '/', 1)
    )
  );

-- 3. Platform-admin/service-role only access for backups bucket
DROP POLICY IF EXISTS "service_role_backups" ON storage.objects;
CREATE POLICY "service_role_backups"
  ON storage.objects
  FOR ALL
  TO service_role
  USING (bucket_id = 'backups')
  WITH CHECK (bucket_id = 'backups');

-- 4. Seed exact All-Access subscription plans (prices UNCHANGED from src/lib/billing.ts)
INSERT INTO public.subscription_plans (slug, name, description, price, currency, billing_interval, trial_days, sort_order, is_active)
VALUES
  ('all_access_1m', 'All-Access · 1 Month', '1 business per subscription — POS, inventory, Commerce, payroll, and tax tools month-to-month.', 20, 'USD', '1_month', 14, 1, true),
  ('all_access_3m', 'All-Access · 3 Months', 'Quarterly All-Access pass for 1 business with every operational, Commerce, and tax module unlocked.', 60, 'USD', '3_months', 0, 2, true),
  ('all_access_6m', 'All-Access · 6 Months', 'Semi-annual All-Access pass covering 1 business with full POS, inventory, payroll, and tax compliance.', 120, 'USD', '6_months', 0, 3, true),
  ('all_access_1y', 'All-Access · 1 Year', 'Annual All-Access commitment for 1 business saving 10% ($24/yr) compared to monthly billing.', 216, 'USD', '1_year', 0, 4, true),
  ('all_access_2y', 'All-Access · 2 Years', 'Two-year All-Access rate lock for 1 business saving $48 with every active module unlocked.', 432, 'USD', '2_years', 0, 5, true),
  ('all_access_3y', 'All-Access · 3 Years', 'Three-year All-Access commitment for 1 business saving 15% ($108) with long-term rate lock.', 612, 'USD', '3_years', 0, 6, true),
  ('all_access_5y', 'All-Access · 5 Years', 'Five-year All-Access best value for 1 business — 20% off ($16/mo effective) for long-term price protection.', 960, 'USD', '5_years', 0, 7, true)
ON CONFLICT (slug) DO NOTHING;

-- 5. Lock sensitive secret/gateway tables to service_role only
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'commerce_credentials',
    'commerce_webhook_payloads',
    'commerce_order_payloads',
    'commerce_sync_job_payloads',
    'platform_admin_allowlist',
    'platform_settings',
    'pos_qrph_payments'
  ]
  LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', t);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', t);
      EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
    END IF;
  END LOOP;
END $$;

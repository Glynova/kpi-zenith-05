-- ============================================================================
-- Daraven ERP — Storage Buckets, Strict RLS Lockdown, Realtime & Plan Catalog
-- Target project: pjbnnblwmwnijfhgqyeq (https://pjbnnblwmwnijfhgqyeq.supabase.co)
--
-- Idempotent: safe to re-run without overwriting existing tenant data.
-- Excludes all old user accounts, sessions, and OAuth tokens.
-- ============================================================================

-- 1. Storage buckets (private by default)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  false,
  10485760,
  ARRAY['image/png', 'image/jpeg', 'image/jpg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'backups',
  'backups',
  false,
  52428800,
  ARRAY['application/json', 'text/csv', 'application/octet-stream']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Storage RLS: product-images scoped to active workspace <business_id>/... prefix
--    backups bucket has NO client policies (strictly service_role only).
DROP POLICY IF EXISTS "members read product images" ON storage.objects;
CREATE POLICY "members read product images" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_business_member(((storage.foldername(name))[1])::uuid)
  );

DROP POLICY IF EXISTS "members upload product images" ON storage.objects;
CREATE POLICY "members upload product images" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.can_write_business(((storage.foldername(name))[1])::uuid)
  );

DROP POLICY IF EXISTS "members update product images" ON storage.objects;
CREATE POLICY "members update product images" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.can_write_business(((storage.foldername(name))[1])::uuid)
  )
  WITH CHECK (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.can_write_business(((storage.foldername(name))[1])::uuid)
  );

DROP POLICY IF EXISTS "admins delete product images" ON storage.objects;
CREATE POLICY "admins delete product images" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_business_admin(((storage.foldername(name))[1])::uuid)
  );

-- 3. Sensitive table lockdown (service_role only for tokens, payloads, secrets, allowlist)
DO $$
DECLARE
  tbl text;
  strict_tables text[] := ARRAY[
    'user_gmail_connections',
    'commerce_credentials',
    'commerce_webhook_payloads',
    'commerce_order_payloads',
    'commerce_sync_job_payloads',
    'platform_admin_allowlist',
    'platform_admin_invites',
    'platform_settings',
    'negative_stock_pin_credentials',
    'staff_pin_credentials',
    'staff_email_login_attempts'
  ];
BEGIN
  FOREACH tbl IN ARRAY strict_tables LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', tbl);
      EXECUTE format('GRANT ALL ON public.%I TO service_role', tbl);
    END IF;
  END LOOP;

  -- Restrict pos_qrph_payments writes strictly to service_role (preserves read policy if defined)
  IF to_regclass('public.pos_qrph_payments') IS NOT NULL THEN
    ALTER TABLE public.pos_qrph_payments ENABLE ROW LEVEL SECURITY;
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.pos_qrph_payments FROM PUBLIC, anon, authenticated;
    GRANT ALL ON public.pos_qrph_payments TO service_role;
  END IF;
END $$;

-- 4. Public read access to subscription catalog (read-only)
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_entitlements ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.subscription_plans TO anon, authenticated;
GRANT SELECT ON public.plan_entitlements TO anon, authenticated;
GRANT ALL ON public.subscription_plans TO service_role;
GRANT ALL ON public.plan_entitlements TO service_role;

DROP POLICY IF EXISTS "anyone reads active subscription plans" ON public.subscription_plans;
CREATE POLICY "anyone reads active subscription plans" ON public.subscription_plans
  FOR SELECT TO anon, authenticated
  USING (status = 'active');

DROP POLICY IF EXISTS "anyone reads plan entitlements" ON public.plan_entitlements;
CREATE POLICY "anyone reads plan entitlements" ON public.plan_entitlements
  FOR SELECT TO anon, authenticated
  USING (true);

-- 5. Realtime publication for live POS QR settlement (idempotent)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND to_regclass('public.qrph_payments') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'qrph_payments'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.qrph_payments;
  END IF;
END $$;

-- 6. Locked All-Access $20/mo subscription plan catalog (7 billing terms)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'subscription_plans'
      AND indexdef ILIKE '%UNIQUE%'
      AND indexdef ILIKE '%(slug)%'
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS subscription_plans_slug_key
      ON public.subscription_plans (slug);
  END IF;
END $$;

INSERT INTO public.subscription_plans (
  slug, name, description, price, currency, billing_interval, trial_days, sort_order, status
)
VALUES
  (
    'all_access_1m',
    'All-Access · 1 Month',
    '1 business per subscription — POS, inventory, Commerce, payroll, and tax tools month-to-month.',
    20, 'USD', '1_month', 14, 1, 'active'
  ),
  (
    'all_access_3m',
    'All-Access · 3 Months',
    'Quarterly All-Access pass for 1 business with every operational, Commerce, and tax module unlocked.',
    60, 'USD', '3_months', 0, 2, 'active'
  ),
  (
    'all_access_6m',
    'All-Access · 6 Months',
    'Semi-annual All-Access pass covering 1 business with full POS, inventory, payroll, and tax compliance.',
    120, 'USD', '6_months', 0, 3, 'active'
  ),
  (
    'all_access_1y',
    'All-Access · 1 Year',
    'Annual All-Access commitment for 1 business saving 10% ($24/yr) compared to monthly billing.',
    216, 'USD', '1_year', 0, 4, 'active'
  ),
  (
    'all_access_2y',
    'All-Access · 2 Years',
    'Two-year All-Access rate lock for 1 business saving $48 with every active module unlocked.',
    432, 'USD', '2_years', 0, 5, 'active'
  ),
  (
    'all_access_3y',
    'All-Access · 3 Years',
    'Three-year All-Access commitment for 1 business saving 15% ($108) with long-term rate lock.',
    612, 'USD', '3_years', 0, 6, 'active'
  ),
  (
    'all_access_5y',
    'All-Access · 5 Years',
    'Five-year All-Access best value for 1 business — 20% off ($16/mo effective) for long-term price protection.',
    960, 'USD', '5_years', 0, 7, 'active'
  )
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price = EXCLUDED.price,
  currency = EXCLUDED.currency,
  billing_interval = EXCLUDED.billing_interval,
  trial_days = EXCLUDED.trial_days,
  sort_order = EXCLUDED.sort_order,
  status = EXCLUDED.status,
  updated_at = now();

-- 7. Seed All-Access plan entitlements (matches src/lib/billing.ts)
WITH all_access_plans AS (
  SELECT id FROM public.subscription_plans
  WHERE slug IN (
    'all_access_1m', 'all_access_3m', 'all_access_6m',
    'all_access_1y', 'all_access_2y', 'all_access_3y', 'all_access_5y'
  )
),
entitlement_matrix(feature_key, enabled, limit_value) AS (
  VALUES
    ('dashboard', true, NULL::numeric),
    ('products', true, NULL::numeric),
    ('inventory', true, NULL::numeric),
    ('customers', true, NULL::numeric),
    ('suppliers', true, NULL::numeric),
    ('sales', true, NULL::numeric),
    ('expenses', true, NULL::numeric),
    ('basic_reports', true, NULL::numeric),
    ('purchase_orders', true, NULL::numeric),
    ('bom', true, NULL::numeric),
    ('invoices', true, NULL::numeric),
    ('cash_flow', true, NULL::numeric),
    ('ar_ap', true, NULL::numeric),
    ('advanced_reports', true, NULL::numeric),
    ('payroll', true, NULL::numeric),
    ('analytics', true, NULL::numeric),
    ('audit_logs', true, NULL::numeric),
    ('advanced_inventory', true, NULL::numeric),
    ('multi_warehouse', false, NULL::numeric),
    ('multi_branch', true, NULL::numeric),
    ('advanced_permissions', true, NULL::numeric),
    ('consolidated_reports', true, NULL::numeric),
    ('api_access', true, NULL::numeric),
    ('priority_support', true, NULL::numeric),
    ('commerce', true, NULL::numeric),
    ('time_clock', true, NULL::numeric),
    ('daily_close', true, NULL::numeric),
    ('tax_compliance', true, NULL::numeric),
    ('gmail_drafts', true, NULL::numeric),
    ('max_businesses', true, 1::numeric),
    ('max_warehouses', true, 1::numeric),
    ('max_users', true, NULL::numeric),
    ('max_products', true, NULL::numeric)
)
INSERT INTO public.plan_entitlements (plan_id, feature_key, enabled, limit_value)
SELECT p.id, m.feature_key, m.enabled, m.limit_value
FROM all_access_plans p
CROSS JOIN entitlement_matrix m
WHERE NOT EXISTS (
  SELECT 1 FROM public.plan_entitlements pe
  WHERE pe.plan_id = p.id AND pe.feature_key = m.feature_key
);

NOTIFY pgrst, 'reload schema';

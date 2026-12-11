-- Idempotent Storage bucket provisioning and backend reconciliation helpers
-- Ensures product-images and backups buckets exist with strict tenant/admin RLS,
-- fixes handle_new_business for service-role inserts, and adds service-role-only
-- relational backfill across auth.users, profiles, businesses, warehouses, and partners.

-- 1. Provision Storage buckets idempotently
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  false,
  10485760,
  ARRAY['image/png', 'image/jpeg', 'image/jpg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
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
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Restrict backups bucket strictly to platform admins (service_role bypasses RLS)
DROP POLICY IF EXISTS "backups readable by platform admins" ON storage.objects;
CREATE POLICY "backups readable by platform admins"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'backups' AND public.is_platform_admin());

DROP POLICY IF EXISTS "backups writable by platform admins" ON storage.objects;
CREATE POLICY "backups writable by platform admins"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'backups' AND public.is_platform_admin());

DROP POLICY IF EXISTS "backups updatable by platform admins" ON storage.objects;
CREATE POLICY "backups updatable by platform admins"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'backups' AND public.is_platform_admin())
WITH CHECK (bucket_id = 'backups' AND public.is_platform_admin());

DROP POLICY IF EXISTS "backups deletable by platform admins" ON storage.objects;
CREATE POLICY "backups deletable by platform admins"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'backups' AND public.is_platform_admin());

-- 2. Make handle_new_business safe for both user-authenticated and service-role restores
CREATE OR REPLACE FUNCTION public.handle_new_business()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _owner UUID;
BEGIN
  _owner := COALESCE(auth.uid(), NEW.created_by);
  IF _owner IS NOT NULL THEN
    INSERT INTO public.user_businesses (user_id, business_id, role, status)
    VALUES (_owner, NEW.id, 'owner', 'active')
    ON CONFLICT (user_id, business_id) DO NOTHING;
  END IF;

  IF to_regprocedure('public.seed_business_defaults(uuid)') IS NOT NULL THEN
    PERFORM public.seed_business_defaults(NEW.id);
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_business() FROM PUBLIC, anon, authenticated;

-- 3. Service-role-only relational reconciliation across Auth, businesses, and affiliates
CREATE OR REPLACE FUNCTION public.reconcile_backend_records()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _profiles_added int := 0;
  _memberships_added int := 0;
  _settings_added int := 0;
  _compliance_added int := 0;
  _onboarding_added int := 0;
  _warehouses_added int := 0;
  _subscriptions_added int := 0;
  _partners_added int := 0;
  _pro_plan_id uuid;
  _trial_days int := 14;
BEGIN
  -- Backfill missing profiles for auth.users
  INSERT INTO public.profiles (id, email, full_name, avatar_url)
  SELECT
    u.id,
    u.email,
    u.raw_user_meta_data->>'full_name',
    u.raw_user_meta_data->>'avatar_url'
  FROM auth.users u
  WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS _profiles_added = ROW_COUNT;

  -- Ensure business creators exist as active owners when matching auth user exists
  INSERT INTO public.user_businesses (user_id, business_id, role, status)
  SELECT b.created_by, b.id, 'owner'::public.app_role, 'active'
  FROM public.businesses b
  WHERE EXISTS (SELECT 1 FROM auth.users u WHERE u.id = b.created_by)
    AND NOT EXISTS (
      SELECT 1 FROM public.user_businesses ub
      WHERE ub.business_id = b.id AND ub.user_id = b.created_by
    )
  ON CONFLICT (user_id, business_id) DO NOTHING;
  GET DIAGNOSTICS _memberships_added = ROW_COUNT;

  -- Ensure companion business_settings exist
  INSERT INTO public.business_settings (business_id)
  SELECT b.id
  FROM public.businesses b
  WHERE NOT EXISTS (SELECT 1 FROM public.business_settings bs WHERE bs.business_id = b.id)
  ON CONFLICT (business_id) DO NOTHING;
  GET DIAGNOSTICS _settings_added = ROW_COUNT;

  -- Ensure companion business_compliance exist
  INSERT INTO public.business_compliance (business_id, jurisdiction, legal_name, base_currency, timezone)
  SELECT
    b.id,
    COALESCE(NULLIF(b.country, ''), 'PH'),
    b.name,
    COALESCE(NULLIF(b.currency, ''), 'PHP'),
    COALESCE(NULLIF(b.timezone, ''), 'Asia/Manila')
  FROM public.businesses b
  WHERE NOT EXISTS (SELECT 1 FROM public.business_compliance bc WHERE bc.business_id = b.id)
  ON CONFLICT (business_id) DO NOTHING;
  GET DIAGNOSTICS _compliance_added = ROW_COUNT;

  -- Ensure business_onboarding rows exist
  INSERT INTO public.business_onboarding (business_id, completed, completed_at, current_step)
  SELECT b.id, true, now(), 2
  FROM public.businesses b
  WHERE NOT EXISTS (SELECT 1 FROM public.business_onboarding bo WHERE bo.business_id = b.id)
  ON CONFLICT (business_id) DO NOTHING;
  GET DIAGNOSTICS _onboarding_added = ROW_COUNT;

  -- Ensure each business has at least one active default warehouse
  INSERT INTO public.warehouses (business_id, name, location, type, is_default, is_active)
  SELECT b.id, b.name, b.address, 'store', true, true
  FROM public.businesses b
  WHERE NOT EXISTS (SELECT 1 FROM public.warehouses w WHERE w.business_id = b.id);
  GET DIAGNOSTICS _warehouses_added = ROW_COUNT;

  -- Ensure businesses have a subscription if plans exist
  SELECT id, COALESCE(trial_days, 14) INTO _pro_plan_id, _trial_days
  FROM public.subscription_plans
  WHERE slug IN ('pro', 'free')
  ORDER BY CASE WHEN slug = 'pro' THEN 0 ELSE 1 END
  LIMIT 1;

  IF _pro_plan_id IS NOT NULL THEN
    INSERT INTO public.subscriptions (
      business_id, plan_id, status, trial_ends_at, current_period_start, current_period_end
    )
    SELECT
      b.id,
      _pro_plan_id,
      'trialing',
      now() + make_interval(days => _trial_days),
      now(),
      now() + make_interval(days => _trial_days)
    FROM public.businesses b
    WHERE NOT EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.business_id = b.id)
    ON CONFLICT (business_id) DO NOTHING;
    GET DIAGNOSTICS _subscriptions_added = ROW_COUNT;
  END IF;

  -- Ensure approved affiliate applications have a partner record
  INSERT INTO public.affiliate_partners (
    user_id, application_id, display_name, email, company, website, referral_code, status
  )
  SELECT
    a.user_id,
    a.id,
    a.full_name,
    a.email,
    a.company,
    a.website,
    LEFT(
      UPPER(COALESCE(NULLIF(regexp_replace(a.full_name, '[^a-zA-Z]', '', 'g'), ''), 'PARTNER')),
      6
    ) || UPPER(SUBSTR(REPLACE(a.id::text, '-', ''), 1, 6)),
    'active'
  FROM public.affiliate_applications a
  WHERE a.status = 'approved'
    AND NOT EXISTS (SELECT 1 FROM public.affiliate_partners p WHERE p.user_id = a.user_id)
  ON CONFLICT (user_id) DO NOTHING;
  GET DIAGNOSTICS _partners_added = ROW_COUNT;

  RETURN jsonb_build_object(
    'profilesAdded', _profiles_added,
    'membershipsAdded', _memberships_added,
    'settingsAdded', _settings_added,
    'complianceAdded', _compliance_added,
    'onboardingAdded', _onboarding_added,
    'warehousesAdded', _warehouses_added,
    'subscriptionsAdded', _subscriptions_added,
    'partnersAdded', _partners_added
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_backend_records() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_backend_records() TO service_role;

-- All-Access Per-Business Subscription & 7-Term USD Pricing
-- Replaces legacy Free / Pro / Business tiers with a single $20/mo All-Access plan
-- across 7 billing terms (1, 3, 6, 12, 24, 36, 60 months) + 14-day All-Access free trial.

-- 1. Retire legacy plans without breaking existing historical subscription FKs.
UPDATE public.subscription_plans
   SET status = 'inactive',
       sort_order = sort_order + 100
 WHERE slug IN ('free', 'pro', 'business');

-- 2. Seed / upsert the 7 active All-Access term plans (prices in USD).
INSERT INTO public.subscription_plans (
  name, slug, description, price, currency, billing_interval, trial_days, sort_order, status
)
VALUES
  (
    'All-Access · 1 Month',
    'all_access_1m',
    'Every Daraven POS, inventory, payroll, and BIR tax tool with month-to-month flexibility.',
    20,
    'USD',
    '1_month',
    14,
    1,
    'active'
  ),
  (
    'All-Access · 3 Months',
    'all_access_3m',
    'Quarterly All-Access pass with every operational, inventory, and compliance module unlocked.',
    60,
    'USD',
    '3_months',
    0,
    2,
    'active'
  ),
  (
    'All-Access · 6 Months',
    'all_access_6m',
    'Semi-annual All-Access pass covering full operations, multi-warehouse, payroll, and reporting.',
    120,
    'USD',
    '6_months',
    0,
    3,
    'active'
  ),
  (
    'All-Access · 1 Year',
    'all_access_1y',
    'Annual All-Access commitment saving 10% ($24/yr) compared to monthly billing.',
    216,
    'USD',
    '1_year',
    0,
    4,
    'active'
  ),
  (
    'All-Access · 2 Years',
    'all_access_2y',
    'Two-year All-Access rate lock saving $48 with every capability unlocked.',
    432,
    'USD',
    '2_years',
    0,
    5,
    'active'
  ),
  (
    'All-Access · 3 Years',
    'all_access_3y',
    'Three-year All-Access commitment saving 15% ($108) for growing multi-branch operations.',
    612,
    'USD',
    '3_years',
    0,
    6,
    'active'
  ),
  (
    'All-Access · 5 Years',
    'all_access_5y',
    'Five-year All-Access best value — 20% off ($16/mo effective) for long-term price protection.',
    960,
    'USD',
    '5_years',
    0,
    7,
    'active'
  )
ON CONFLICT (slug) DO UPDATE
  SET name = EXCLUDED.name,
      description = EXCLUDED.description,
      price = EXCLUDED.price,
      currency = EXCLUDED.currency,
      billing_interval = EXCLUDED.billing_interval,
      trial_days = EXCLUDED.trial_days,
      sort_order = EXCLUDED.sort_order,
      status = EXCLUDED.status;

-- 3. Grant full 24/24 capabilities + unlimited quotas for all 7 All-Access plans.
WITH all_access_plans AS (
  SELECT id
    FROM public.subscription_plans
   WHERE slug IN (
     'all_access_1m',
     'all_access_3m',
     'all_access_6m',
     'all_access_1y',
     'all_access_2y',
     'all_access_3y',
     'all_access_5y'
   )
),
entitlement_defs(feature_key, enabled, limit_value) AS (
  VALUES
    ('dashboard', true, null::int),
    ('products', true, null::int),
    ('inventory', true, null::int),
    ('customers', true, null::int),
    ('suppliers', true, null::int),
    ('sales', true, null::int),
    ('expenses', true, null::int),
    ('basic_reports', true, null::int),
    ('purchase_orders', true, null::int),
    ('bom', true, null::int),
    ('invoices', true, null::int),
    ('cash_flow', true, null::int),
    ('ar_ap', true, null::int),
    ('advanced_reports', true, null::int),
    ('payroll', true, null::int),
    ('analytics', true, null::int),
    ('audit_logs', true, null::int),
    ('advanced_inventory', true, null::int),
    ('multi_warehouse', true, null::int),
    ('multi_branch', true, null::int),
    ('advanced_permissions', true, null::int),
    ('consolidated_reports', true, null::int),
    ('api_access', true, null::int),
    ('priority_support', true, null::int),
    ('max_users', true, null::int),
    ('max_businesses', true, null::int),
    ('max_products', true, null::int),
    ('max_warehouses', true, null::int)
)
INSERT INTO public.plan_entitlements (plan_id, feature_key, enabled, limit_value)
SELECT p.id, e.feature_key, e.enabled, e.limit_value
  FROM all_access_plans p
  CROSS JOIN entitlement_defs e
ON CONFLICT (plan_id, feature_key) DO UPDATE
  SET enabled = EXCLUDED.enabled,
      limit_value = EXCLUDED.limit_value;

-- 4. Start new businesses on a 14-day All-Access trial (`all_access_1m`).
CREATE OR REPLACE FUNCTION public.start_trial_for_business()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _plan_id uuid;
  _days int;
BEGIN
  SELECT id, COALESCE(NULLIF(trial_days, 0), 14)
    INTO _plan_id, _days
    FROM public.subscription_plans
   WHERE status = 'active'
     AND slug LIKE 'all_access_%'
   ORDER BY CASE WHEN slug = 'all_access_1m' THEN 0 ELSE sort_order END
   LIMIT 1;

  IF _plan_id IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.subscriptions (
    business_id,
    plan_id,
    status,
    trial_ends_at,
    current_period_start,
    current_period_end
  )
  VALUES (
    NEW.id,
    _plan_id,
    'trialing',
    now() + make_interval(days => COALESCE(_days, 14)),
    now(),
    now() + make_interval(days => COALESCE(_days, 14))
  )
  ON CONFLICT (business_id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- 5. Update business_has_feature so expired/unsubscribed businesses do not fall back to retired 'free'.
CREATE OR REPLACE FUNCTION public.business_has_feature(_business_id uuid, _key text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  s record;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_business_member(_business_id) THEN
    RETURN false;
  END IF;

  SELECT plan_id, status, trial_ends_at
    INTO s
    FROM public.subscriptions
   WHERE business_id = _business_id
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF s.status NOT IN ('trialing', 'active', 'past_due') THEN
    RETURN false;
  END IF;

  IF s.status = 'trialing' AND s.trial_ends_at IS NOT NULL AND s.trial_ends_at <= now() THEN
    RETURN false;
  END IF;

  RETURN COALESCE((
    SELECT enabled
      FROM public.plan_entitlements
     WHERE plan_id = s.plan_id
       AND feature_key = _key
     LIMIT 1
  ), false);
END;
$function$;

REVOKE ALL ON FUNCTION public.business_has_feature(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.business_has_feature(uuid, text) TO authenticated, service_role;

-- 6. Update expire_subscriptions so ended trials transition cleanly to 'incomplete' without a Free plan fallback.
CREATE OR REPLACE FUNCTION public.expire_subscriptions()
RETURNS TABLE(trials_expired integer, subscriptions_ended integer, checkouts_expired integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _trials integer := 0;
  _ended integer := 0;
  _checkouts integer := 0;
BEGIN
  WITH moved AS (
    UPDATE public.subscriptions s
       SET status = 'incomplete',
           cancel_at_period_end = false,
           pending_plan_id = null,
           ended_at = COALESCE(s.ended_at, now())
     WHERE s.status = 'trialing'
       AND s.trial_ends_at IS NOT NULL
       AND s.trial_ends_at <= now()
       AND s.paymongo_subscription_id IS NULL
    RETURNING s.id, s.business_id
  )
  INSERT INTO public.subscription_events (
    subscription_id, business_id, event_type, source, payload, processed_at
  )
  SELECT id, business_id, 'trial.expired', 'system', jsonb_build_object('status', 'incomplete'), now()
    FROM moved;
  GET DIAGNOSTICS _trials = ROW_COUNT;

  WITH ended AS (
    UPDATE public.subscriptions s
       SET status = 'cancelled',
           cancelled_at = COALESCE(s.cancelled_at, now()),
           ended_at = now(),
           cancel_at_period_end = false
     WHERE s.cancel_at_period_end = true
       AND s.status IN ('active', 'past_due', 'trialing')
       AND s.current_period_end IS NOT NULL
       AND s.current_period_end <= now()
    RETURNING s.id, s.business_id
  )
  INSERT INTO public.subscription_events (
    subscription_id, business_id, event_type, source, payload, processed_at
  )
  SELECT id, business_id, 'subscription.ended', 'system', jsonb_build_object('reason', 'cancel_at_period_end'), now()
    FROM ended;
  GET DIAGNOSTICS _ended = ROW_COUNT;

  UPDATE public.billing_checkouts
     SET status = 'expired'
   WHERE status IN ('pending', 'awaiting_action')
     AND expires_at <= now();
  GET DIAGNOSTICS _checkouts = ROW_COUNT;

  RETURN QUERY SELECT _trials, _ended, _checkouts;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_subscriptions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_subscriptions() TO service_role;

-- 7. Update reconcile_backend_records to select All-Access 14-day trial plan for missing subscriptions.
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
  _trial_plan_id uuid;
  _trial_days int := 14;
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url)
  SELECT
    u.id,
    u.email,
    COALESCE(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
    u.raw_user_meta_data ->> 'avatar_url'
  FROM auth.users u
  WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS _profiles_added = ROW_COUNT;

  INSERT INTO public.user_businesses (user_id, business_id, role, status)
  SELECT b.created_by, b.id, 'owner', 'active'
  FROM public.businesses b
  WHERE b.created_by IS NOT NULL
    AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = b.created_by)
    AND NOT EXISTS (
      SELECT 1 FROM public.user_businesses ub
      WHERE ub.business_id = b.id AND ub.user_id = b.created_by
    )
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS _memberships_added = ROW_COUNT;

  INSERT INTO public.business_settings (business_id)
  SELECT b.id
  FROM public.businesses b
  WHERE NOT EXISTS (SELECT 1 FROM public.business_settings bs WHERE bs.business_id = b.id)
  ON CONFLICT (business_id) DO NOTHING;
  GET DIAGNOSTICS _settings_added = ROW_COUNT;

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

  INSERT INTO public.business_onboarding (business_id, completed, completed_at, current_step)
  SELECT b.id, true, now(), 2
  FROM public.businesses b
  WHERE NOT EXISTS (SELECT 1 FROM public.business_onboarding bo WHERE bo.business_id = b.id)
  ON CONFLICT (business_id) DO NOTHING;
  GET DIAGNOSTICS _onboarding_added = ROW_COUNT;

  INSERT INTO public.warehouses (business_id, name, location, type, is_default, is_active)
  SELECT b.id, b.name, b.address, 'store', true, true
  FROM public.businesses b
  WHERE NOT EXISTS (SELECT 1 FROM public.warehouses w WHERE w.business_id = b.id);
  GET DIAGNOSTICS _warehouses_added = ROW_COUNT;

  SELECT id, COALESCE(NULLIF(trial_days, 0), 14)
    INTO _trial_plan_id, _trial_days
    FROM public.subscription_plans
   WHERE status = 'active'
     AND slug LIKE 'all_access_%'
   ORDER BY CASE WHEN slug = 'all_access_1m' THEN 0 ELSE sort_order END
   LIMIT 1;

  IF _trial_plan_id IS NOT NULL THEN
    INSERT INTO public.subscriptions (
      business_id, plan_id, status, trial_ends_at, current_period_start, current_period_end
    )
    SELECT
      b.id,
      _trial_plan_id,
      'trialing',
      now() + make_interval(days => _trial_days),
      now(),
      now() + make_interval(days => _trial_days)
    FROM public.businesses b
    WHERE NOT EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.business_id = b.id)
    ON CONFLICT (business_id) DO NOTHING;
    GET DIAGNOSTICS _subscriptions_added = ROW_COUNT;
  END IF;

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

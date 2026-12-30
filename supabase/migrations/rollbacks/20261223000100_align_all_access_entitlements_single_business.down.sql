-- Rollback for 20261223000100_align_all_access_entitlements_single_business.sql
-- Restores previous All-Access entitlement flags/limits and removes newly added module keys.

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
prev_defs(feature_key, enabled, limit_value) AS (
  VALUES
    ('multi_warehouse', true, null::int),
    ('max_businesses', true, null::int),
    ('max_warehouses', true, null::int),
    ('max_users', true, null::int),
    ('max_products', true, null::int)
)
INSERT INTO public.plan_entitlements (plan_id, feature_key, enabled, limit_value)
SELECT p.id, e.feature_key, e.enabled, e.limit_value
  FROM all_access_plans p
  CROSS JOIN prev_defs e
ON CONFLICT (plan_id, feature_key) DO UPDATE
  SET enabled = EXCLUDED.enabled,
      limit_value = EXCLUDED.limit_value;

DELETE FROM public.plan_entitlements
 WHERE plan_id IN (
   SELECT id FROM public.subscription_plans
    WHERE slug IN (
      'all_access_1m',
      'all_access_3m',
      'all_access_6m',
      'all_access_1y',
      'all_access_2y',
      'all_access_3y',
      'all_access_5y'
    )
 )
   AND feature_key IN ('commerce', 'time_clock', 'daily_close', 'tax_compliance', 'gmail_drafts');

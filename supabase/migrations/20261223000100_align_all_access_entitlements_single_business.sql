-- Align active All-Access plan entitlements with the current Daraven setup:
--   - 1 business per subscription (max_businesses = 1)
--   - 1 primary location per business (max_warehouses = 1)
--   - Unlimited team members (max_users = NULL) and products (max_products = NULL)
--   - Add current module keys (commerce, time_clock, daily_close, tax_compliance, gmail_drafts)
--   - Retire legacy multi_warehouse entitlement (enabled = false) without deleting historical rows
-- Idempotent and safe to re-run.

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
    ('commerce', true, null::int),
    ('time_clock', true, null::int),
    ('daily_close', true, null::int),
    ('tax_compliance', true, null::int),
    ('gmail_drafts', true, null::int),
    ('multi_warehouse', false, null::int),
    ('max_businesses', true, 1::int),
    ('max_warehouses', true, 1::int),
    ('max_users', true, null::int),
    ('max_products', true, null::int)
)
INSERT INTO public.plan_entitlements (plan_id, feature_key, enabled, limit_value)
SELECT p.id, e.feature_key, e.enabled, e.limit_value
  FROM all_access_plans p
  CROSS JOIN entitlement_defs e
ON CONFLICT (plan_id, feature_key) DO UPDATE
  SET enabled = EXCLUDED.enabled,
      limit_value = EXCLUDED.limit_value;

-- Refresh canonical All-Access descriptions to reflect 1 business per subscription.
UPDATE public.subscription_plans
   SET description = CASE slug
     WHEN 'all_access_1m' THEN '1 business per subscription — POS, inventory, Commerce, payroll, and tax tools month-to-month.'
     WHEN 'all_access_3m' THEN 'Quarterly All-Access pass for 1 business with every operational, Commerce, and tax module unlocked.'
     WHEN 'all_access_6m' THEN 'Semi-annual All-Access pass covering 1 business with full POS, inventory, payroll, and tax compliance.'
     WHEN 'all_access_1y' THEN 'Annual All-Access commitment for 1 business saving 10% ($24/yr) compared to monthly billing.'
     WHEN 'all_access_2y' THEN 'Two-year All-Access rate lock for 1 business saving $48 with every active module unlocked.'
     WHEN 'all_access_3y' THEN 'Three-year All-Access commitment for 1 business saving 15% ($108) with long-term rate lock.'
     WHEN 'all_access_5y' THEN 'Five-year All-Access best value for 1 business — 20% off ($16/mo effective) for long-term price protection.'
     ELSE description
   END
 WHERE slug IN (
   'all_access_1m',
   'all_access_3m',
   'all_access_6m',
   'all_access_1y',
   'all_access_2y',
   'all_access_3y',
   'all_access_5y'
 );

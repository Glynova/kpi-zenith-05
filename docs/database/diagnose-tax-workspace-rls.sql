-- =============================================================================
-- READ-ONLY DIAGNOSTIC SCRIPT — Run manually in Supabase SQL Editor
-- Purpose: Inspect table presence, RLS status, authenticated grants, and active
--          SELECT policies for all tables read by Store & Tax Setup
--          (`loadBusinessTaxWorkspace`).
--
-- IMPORTANT:
--   `public.platform_settings` MUST remain revoked from `anon`/`authenticated`
--   (service_role only). The app now reads the single non-secret
--   `rmc_110_2026_hosted_eis` flag via an authenticated server function instead
--   of querying `platform_settings` directly from the browser.
-- =============================================================================

WITH tax_workspace_tables(table_name) AS (
  VALUES
    ('businesses'),
    ('business_compliance'),
    ('business_tax_profiles'),
    ('country_pack_configs'),
    ('tax_regimes'),
    ('tax_rules'),
    ('withholding_tax_categories'),
    ('business_withholding_atcs'),
    ('withholding_cwt_collections'),
    ('business_tax_codes'),
    ('tax_overrides'),
    ('document_tax_snapshots'),
    ('settings_audit_logs'),
    ('accounting_periods'),
    ('journal_entries'),
    ('journal_lines'),
    ('document_void_logs'),
    ('eis_transmissions'),
    ('platform_settings')
)
SELECT
  t.table_name,
  (c.oid IS NOT NULL) AS exists_in_public,
  COALESCE(c.relrowsecurity, false) AS rls_enabled,
  CASE
    WHEN c.oid IS NOT NULL THEN has_table_privilege('authenticated', c.oid, 'SELECT')
    ELSE NULL
  END AS authenticated_can_select,
  (
    SELECT count(*)
    FROM pg_policies p
    WHERE p.schemaname = 'public'
      AND p.tablename = t.table_name
      AND p.cmd IN ('SELECT', 'ALL')
  ) AS select_policy_count
FROM tax_workspace_tables t
LEFT JOIN pg_class c
  ON c.relname = t.table_name
  AND c.relnamespace = 'public'::regnamespace
ORDER BY t.table_name;

-- Show exact SELECT/ALL RLS policies for tax workspace tables (read-only)
SELECT
  tablename,
  policyname,
  roles,
  cmd,
  qual
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'businesses',
    'business_compliance',
    'business_tax_profiles',
    'country_pack_configs',
    'tax_regimes',
    'tax_rules',
    'withholding_tax_categories',
    'business_withholding_atcs',
    'withholding_cwt_collections',
    'business_tax_codes',
    'tax_overrides',
    'document_tax_snapshots',
    'settings_audit_logs',
    'accounting_periods',
    'journal_entries',
    'journal_lines',
    'document_void_logs',
    'eis_transmissions'
  )
ORDER BY tablename, policyname;

-- Enforce read-only mode in PostgreSQL when a business's subscription has expired,
-- was cancelled, is unpaid, or is suspended.
--
-- Keeps all existing records readable, keeps exports/printing (audit_logs PRINT/REPRINT/EXPORT)
-- operational, keeps billing/checkout/renewals and new business onboarding unblocked, and
-- blocks INSERT/UPDATE/DELETE and operational RPC mutations from expired workspaces.

-- 1. Ensure automatic trial creation fires BEFORE handle_new_business_trg (`a_` < `h_`)
--    so seed_business_defaults runs after the trial subscription row is inserted.
DO $$
BEGIN
  IF to_regprocedure('public.start_trial_for_business()') IS NOT NULL
     AND to_regclass('public.businesses') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS start_trial_for_business_trg ON public.businesses;
    DROP TRIGGER IF EXISTS a_start_trial_for_business_trg ON public.businesses;
    CREATE TRIGGER a_start_trial_for_business_trg
      AFTER INSERT ON public.businesses
      FOR EACH ROW EXECUTE FUNCTION public.start_trial_for_business();
  END IF;
END
$$;

-- 2. Canonical active-subscription check matching frontend `hasEntitledSubscriptionRow`
CREATE OR REPLACE FUNCTION public.business_has_active_subscription(_business_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s record;
BEGIN
  IF _business_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT
    status,
    trial_ends_at,
    current_period_end,
    cancel_at_period_end,
    paymongo_subscription_id
  INTO s
  FROM public.subscriptions
  WHERE business_id = _business_id
  LIMIT 1;

  IF NOT FOUND OR s.status IS NULL THEN
    RETURN false;
  END IF;

  IF s.status NOT IN ('trialing', 'active', 'past_due') THEN
    RETURN false;
  END IF;

  IF s.status = 'trialing'
     AND s.trial_ends_at IS NOT NULL
     AND s.trial_ends_at <= now() THEN
    RETURN false;
  END IF;

  IF s.status <> 'trialing'
     AND s.current_period_end IS NOT NULL
     AND (COALESCE(s.cancel_at_period_end, false) OR s.paymongo_subscription_id IS NULL)
     AND s.current_period_end <= now() THEN
    RETURN false;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.business_has_active_subscription(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.business_has_active_subscription(uuid) TO authenticated, service_role;

-- 3. Trigger guard blocking authenticated workspace writes on expired subscriptions
CREATE OR REPLACE FUNCTION public.enforce_active_subscription_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _biz_id uuid;
  _row jsonb;
BEGIN
  -- Service-role server workers, migrations, and unauthenticated cron jobs bypass this trigger;
  -- user-triggered service-role actions enforce subscription checks in server handlers.
  IF auth.role() = 'service_role' OR auth.uid() IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Platform administrators retain maintenance access.
  IF to_regprocedure('public.is_platform_admin()') IS NOT NULL AND public.is_platform_admin() THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Keep document print, reprint, and export audit logging working in view-only mode.
  IF TG_TABLE_NAME = 'audit_logs'
     AND TG_OP = 'INSERT'
     AND NEW.action IN ('PRINT', 'REPRINT', 'EXPORT') THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'stock_transfer_items' THEN
    SELECT st.business_id
      INTO _biz_id
      FROM public.stock_transfers st
     WHERE st.id = COALESCE(NEW.transfer_id, OLD.transfer_id);
  ELSE
    _row := to_jsonb(COALESCE(NEW, OLD));
    IF NULLIF(_row ->> 'business_id', '') IS NOT NULL THEN
      _biz_id := (_row ->> 'business_id')::uuid;
    END IF;
  END IF;

  IF _biz_id IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF public.business_has_active_subscription(_biz_id) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Allow initial onboarding provisioning for newly created businesses before trial row exists.
  IF TG_TABLE_NAME IN (
       'business_settings',
       'business_compliance',
       'business_tax_profiles',
       'warehouses',
       'units_of_measure',
       'unit_conversions',
       'categories',
       'cash_registers',
       'doc_sequences',
       'chart_of_accounts'
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.subscriptions s WHERE s.business_id = _biz_id
     )
     AND EXISTS (
       SELECT 1
         FROM public.businesses b
        WHERE b.id = _biz_id
          AND b.created_at > now() - interval '10 minutes'
     )
     AND NOT EXISTS (
       SELECT 1
         FROM public.business_onboarding bo
        WHERE bo.business_id = _biz_id
          AND bo.completed = true
     ) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  RAISE EXCEPTION 'SUBSCRIPTION_READ_ONLY: Subscription expired. Renew in Billing to add, edit, delete, or process transactions.'
    USING ERRCODE = 'P0001';
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_active_subscription_write() FROM PUBLIC, anon, authenticated;

-- 4. Attach BEFORE INSERT OR UPDATE OR DELETE triggers across all operational workspace tables.
--    Billing, subscription, manual payment, onboarding, businesses, user_businesses, profiles,
--    affiliate, and platform tables are intentionally excluded so users can view/switch/renew.
DO $$
DECLARE
  _tbl text;
  _tables text[] := ARRAY[
    'accounts_payable',
    'accounts_receivable',
    'accounting_periods',
    'addon_option_components',
    'addon_options',
    'addon_groups',
    'attendance',
    'audit_logs',
    'batches',
    'bill_of_materials',
    'bom_items',
    'bundle_components',
    'business_compliance',
    'business_settings',
    'business_tax_codes',
    'business_tax_profiles',
    'business_withholding_atcs',
    'cash_registers',
    'cash_transactions',
    'categories',
    'chart_of_accounts',
    'commerce_allocations',
    'commerce_connections',
    'commerce_credentials',
    'commerce_listings',
    'commerce_order_payloads',
    'commerce_sync_job_payloads',
    'commerce_sync_jobs',
    'commerce_webhook_inbox',
    'commerce_webhook_payloads',
    'cost_history',
    'customers',
    'dining_tables',
    'doc_sequences',
    'document_tax_snapshots',
    'document_void_logs',
    'eis_transmissions',
    'employees',
    'expenses',
    'external_order_lines',
    'external_orders',
    'general_ledger_lines',
    'gift_card_redemptions',
    'gift_cards',
    'goods_receipt_items',
    'goods_receipts',
    'held_orders',
    'inventory_balances',
    'inventory_cost_layers',
    'inventory_movements',
    'inventory_reservations',
    'invoices',
    'journal_entries',
    'journal_lines',
    'kpis',
    'loyalty_ledger',
    'loyalty_programs',
    'negative_stock_approvals',
    'negative_stock_pin_attempts',
    'negative_stock_pin_credentials',
    'notifications',
    'payroll',
    'pos_qrph_payments',
    'price_history',
    'price_lists',
    'product_addon_groups',
    'product_variants',
    'production_orders',
    'products',
    'purchase_order_items',
    'purchase_orders',
    'purchase_request_items',
    'purchase_requests',
    'purchase_return_items',
    'purchase_returns',
    'qrph_payments',
    'register_movements',
    'sale_item_addons',
    'sale_items',
    'sale_payments',
    'sales',
    'serial_numbers',
    'settings_audit_logs',
    'shop_promotions',
    'stock_count_items',
    'stock_counts',
    'stock_transfer_items',
    'stock_transfers',
    'supplier_credits',
    'supplier_invoices',
    'supplier_price_history',
    'supplier_products',
    'suppliers',
    'tax_overrides',
    'tax_transactions',
    'team_invitations',
    'unit_conversions',
    'units_of_measure',
    'warehouses',
    'wastage_entries',
    'withholding_certificates',
    'withholding_cwt_collections',
    'x_readings',
    'z_readings'
  ];
BEGIN
  FOREACH _tbl IN ARRAY _tables LOOP
    IF to_regclass('public.' || _tbl) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS enforce_active_subscription_write_trg ON public.%I', _tbl);
      EXECUTE format(
        'CREATE TRIGGER enforce_active_subscription_write_trg
           BEFORE INSERT OR UPDATE OR DELETE ON public.%I
           FOR EACH ROW EXECUTE FUNCTION public.enforce_active_subscription_write()',
        _tbl
      );
    END IF;
  END LOOP;
END
$$;

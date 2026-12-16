-- Include business_tax_codes and settings_audit_logs in the initial onboarding
-- pre-trial write allowlist so client/server tax-profile setup never triggers
-- SUBSCRIPTION_READ_ONLY when a new shop is created before its trial row exists.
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
  IF auth.role() = 'service_role' OR auth.uid() IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF to_regprocedure('public.is_platform_admin()') IS NOT NULL AND public.is_platform_admin() THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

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
       'business_tax_codes',
       'settings_audit_logs',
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

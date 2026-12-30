-- Fix shop setup failures across RLS, tax status check constraints, and deferred TIN entry.
-- 1) Allow INSERT ... RETURNING on public.businesses before AFTER INSERT triggers populate user_businesses,
--    while keeping removed/inactive creators blocked once membership rows exist.
CREATE OR REPLACE FUNCTION public.is_pending_business_creator(_business_id uuid, _created_by uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND _created_by = auth.uid()
    AND NOT EXISTS (
      SELECT 1
      FROM public.user_businesses ub
      WHERE ub.business_id = _business_id
    );
$$;

REVOKE ALL ON FUNCTION public.is_pending_business_creator(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_pending_business_creator(uuid, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "members or creator read business" ON public.businesses;
DROP POLICY IF EXISTS "members read business" ON public.businesses;
CREATE POLICY "members read business" ON public.businesses
  FOR SELECT TO authenticated
  USING (
    public.is_business_member(id)
    OR public.is_pending_business_creator(id, created_by)
  );

DROP POLICY IF EXISTS "any user creates business" ON public.businesses;
CREATE POLICY "any user creates business" ON public.businesses
  FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid());

-- 2) Ensure handle_new_business populates active owner membership safely for client and service-role inserts.
CREATE OR REPLACE FUNCTION public.handle_new_business()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _owner uuid;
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

DROP TRIGGER IF EXISTS on_business_created ON public.businesses;
DROP TRIGGER IF EXISTS handle_new_business_trg ON public.businesses;
CREATE TRIGGER handle_new_business_trg
  AFTER INSERT ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_business();

-- 3) Expand business_tax_profiles.tax_status CHECK constraint for SG/US/Other non-registered statuses
--    and allow saving vat_registered during initial onboarding without a TIN (added later in Settings).
DO $$
BEGIN
  IF to_regclass('public.business_tax_profiles') IS NOT NULL THEN
    ALTER TABLE public.business_tax_profiles
      DROP CONSTRAINT IF EXISTS business_tax_profiles_tax_status_check;
    ALTER TABLE public.business_tax_profiles
      ADD CONSTRAINT business_tax_profiles_tax_status_check
      CHECK (
        tax_status IN (
          'vat_registered',
          'non_vat',
          'exempt',
          'gst_registered',
          'sales_tax_registered',
          'non_gst',
          'not_collecting',
          'not_registered',
          'other'
        )
      );
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.guard_business_tax_profile()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Tax profiles cannot be deleted.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 4) Ensure base country packs & tax regimes exist so FK constraints on business_tax_profiles succeed.
DO $$
BEGIN
  IF to_regclass('public.country_pack_configs') IS NOT NULL THEN
    INSERT INTO public.country_pack_configs (
      country_code, country_name, currency_code, timezone, default_rounding_mode,
      invoice_requirements, report_definitions, eis_adapter_key, eis_enabled_by_default, verification_disclaimer
    ) VALUES
      (
        'PH', 'Philippines', 'PHP', 'Asia/Manila', 'line',
        '{"requiresSequentialNumbering":true,"requiresTin":true,"requiresBranchCode":true,"requiresRegisteredAddress":true,"requiresVatBreakdown":true,"requiresBuyerDetailsThreshold":1000}'::jsonb,
        '["sales_journal","purchase_journal","cash_receipts","cash_disbursements","general_journal","general_ledger","ar_subsidiary","ap_subsidiary","relief_sls","relief_slp","bir_2550q","bir_2551q","bir_2307"]'::jsonb,
        'ph_bir_eis', false,
        'Verify against current BIR issuances (NIRC, CREATE, EOPT, RR 6-2026, RMC 98-2026, RMC 110-2026).'
      ),
      (
        'SG', 'Singapore', 'SGD', 'Asia/Singapore', 'line',
        '{"requiresSequentialNumbering":true,"requiresTin":true,"requiresBranchCode":false,"requiresRegisteredAddress":true,"requiresVatBreakdown":true}'::jsonb,
        '["sales_journal","purchase_journal","general_ledger","sg_gst_f5"]'::jsonb,
        'peppol_stub', false,
        'Verify against current IRAS GST rules.'
      ),
      (
        'US', 'United States', 'USD', 'America/New_York', 'document',
        '{"requiresSequentialNumbering":true,"requiresTin":false,"requiresBranchCode":false,"requiresRegisteredAddress":true,"requiresVatBreakdown":false}'::jsonb,
        '["sales_journal","purchase_journal","general_ledger","us_sales_tax_summary"]'::jsonb,
        'none', false,
        'Verify state, county, and municipal sales tax rates and nexus obligations.'
      ),
      (
        'XX', 'Generic VAT / GST Jurisdiction', 'USD', 'UTC', 'line',
        '{"requiresSequentialNumbering":true,"requiresTin":true,"requiresBranchCode":false,"requiresRegisteredAddress":true,"requiresVatBreakdown":true}'::jsonb,
        '["sales_journal","purchase_journal","general_ledger","generic_vat_return"]'::jsonb,
        'peppol_stub', false,
        'Template country pack. Verify against local tax authority regulations.'
      )
    ON CONFLICT (country_code) DO NOTHING;
  END IF;

  IF to_regclass('public.tax_regimes') IS NOT NULL THEN
    INSERT INTO public.tax_regimes (id, country_code, code, name, regime_type, version) VALUES
      ('10000000-0000-4000-8000-000000000101', 'PH', 'PH_VAT', 'Philippines VAT Registered', 'vat', 1),
      ('10000000-0000-4000-8000-000000000102', 'PH', 'PH_NON_VAT', 'Philippines Non-VAT (Percentage Tax)', 'percentage_tax', 1),
      ('10000000-0000-4000-8000-000000000201', 'SG', 'SG_GST', 'Singapore GST Registered', 'gst', 1),
      ('10000000-0000-4000-8000-000000000301', 'US', 'US_SALES_TAX', 'United States State/Local Sales Tax', 'sales_tax', 1),
      ('10000000-0000-4000-8000-000000000401', 'XX', 'XX_VAT', 'Generic Standard VAT/GST', 'vat', 1)
    ON CONFLICT (country_code, code, version) DO NOTHING;
  END IF;
END
$$;

-- 5) Allow international and PH service invoice titles in business_compliance while keeping non-blank titles.
DO $$
DECLARE
  _cname text;
BEGIN
  IF to_regclass('public.business_compliance') IS NOT NULL THEN
    FOR _cname IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.business_compliance'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%invoice_title%'
    LOOP
      EXECUTE format('ALTER TABLE public.business_compliance DROP CONSTRAINT IF EXISTS %I', _cname);
    END LOOP;

    ALTER TABLE public.business_compliance
      ADD CONSTRAINT business_compliance_invoice_title_check
      CHECK (length(trim(invoice_title)) > 0);
  END IF;
END
$$;

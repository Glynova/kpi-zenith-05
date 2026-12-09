-- Multi-Country Data-Driven Tax Engine & Philippines BIR CAS Readiness
-- Aligned to existing `business_id` multi-tenant RLS and Phase 1A controls.
-- NOTE: Statutory rates & BIR issuances must be verified with a tax professional / BIR.

-- 1) RBAC Helper: owner, admin, or accountant (tax-admin) may manage tax settings
CREATE OR REPLACE FUNCTION public.can_manage_tax_settings(_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.user_businesses ub
      WHERE ub.business_id = _business_id
        AND ub.user_id = auth.uid()
        AND ub.status = 'active'
        AND ub.role IN ('owner', 'admin', 'accountant')
    );
$$;
REVOKE ALL ON FUNCTION public.can_manage_tax_settings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_tax_settings(uuid) TO authenticated;

-- Philippine time helper (Asia/Manila) for tamper-resistant CAS timestamps
CREATE OR REPLACE FUNCTION public.manila_now()
RETURNS timestamp without time zone
LANGUAGE sql
STABLE
AS $$
  SELECT timezone('Asia/Manila', now());
$$;

-- 2) Layer 1: Country Packs (Platform-managed, locked for tenants, versioned)
CREATE TABLE IF NOT EXISTS public.country_pack_configs (
  country_code text PRIMARY KEY,
  country_name text NOT NULL,
  currency_code text NOT NULL DEFAULT 'PHP',
  timezone text NOT NULL DEFAULT 'Asia/Manila',
  default_rounding_mode text NOT NULL DEFAULT 'line'
    CHECK (default_rounding_mode IN ('line', 'document')),
  invoice_requirements jsonb NOT NULL DEFAULT '{}'::jsonb,
  report_definitions jsonb NOT NULL DEFAULT '[]'::jsonb,
  eis_adapter_key text NOT NULL DEFAULT 'none',
  eis_enabled_by_default boolean NOT NULL DEFAULT false,
  verification_disclaimer text NOT NULL DEFAULT 'Verify against current tax authority issuances.',
  version integer NOT NULL DEFAULT 1,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tax_regimes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code text NOT NULL REFERENCES public.country_pack_configs(country_code) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  regime_type text NOT NULL CHECK (regime_type IN ('vat', 'percentage_tax', 'gst', 'sales_tax', 'exempt', 'other')),
  is_active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (country_code, code, version)
);

CREATE TABLE IF NOT EXISTS public.tax_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  regime_id uuid NOT NULL REFERENCES public.tax_regimes(id) ON DELETE RESTRICT,
  rule_group_key text NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  rate numeric(8,4) NOT NULL DEFAULT 0 CHECK (rate >= 0 AND rate <= 100),
  tax_category text NOT NULL CHECK (tax_category IN ('output_tax', 'input_tax', 'withholding', 'statutory_discount', 'exempt', 'zero_rated')),
  scope text NOT NULL DEFAULT 'both' CHECK (scope IN ('sales', 'purchases', 'both')),
  applies_to text NOT NULL DEFAULT 'all' CHECK (applies_to IN ('goods', 'services', 'all')),
  valid_from date NOT NULL DEFAULT DATE '2024-01-01',
  valid_to date,
  version integer NOT NULL DEFAULT 1,
  is_locked boolean NOT NULL DEFAULT true,
  is_archived boolean NOT NULL DEFAULT false,
  issuance_note text NOT NULL DEFAULT 'Verify against current BIR issuances',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_to IS NULL OR valid_to >= valid_from),
  UNIQUE (regime_id, code, version)
);

CREATE TABLE IF NOT EXISTS public.withholding_tax_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code text NOT NULL REFERENCES public.country_pack_configs(country_code) ON DELETE RESTRICT,
  atc_code text NOT NULL,
  name text NOT NULL,
  rate numeric(8,4) NOT NULL DEFAULT 0 CHECK (rate >= 0 AND rate <= 100),
  applies_to text NOT NULL DEFAULT 'services' CHECK (applies_to IN ('goods', 'services', 'rent', 'professional', 'all')),
  form_code text NOT NULL DEFAULT '2307',
  valid_from date NOT NULL DEFAULT DATE '2024-01-01',
  valid_to date,
  version integer NOT NULL DEFAULT 1,
  is_locked boolean NOT NULL DEFAULT true,
  is_archived boolean NOT NULL DEFAULT false,
  issuance_note text NOT NULL DEFAULT 'Verify against current BIR issuances',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (country_code, atc_code, version)
);

-- Versioned immutability triggers for Layer 1 presets (never edit in place or hard delete)
CREATE OR REPLACE FUNCTION public.guard_layer1_rule_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Hard deletion is prohibited on country tax rules; archive or publish a new version.';
  END IF;
  IF OLD.is_locked AND (
    NEW.rate IS DISTINCT FROM OLD.rate OR
    NEW.code IS DISTINCT FROM OLD.code OR
    NEW.valid_from IS DISTINCT FROM OLD.valid_from OR
    NEW.tax_category IS DISTINCT FROM OLD.tax_category OR
    NEW.version IS DISTINCT FROM OLD.version
  ) THEN
    RAISE EXCEPTION 'Locked country rules cannot be edited in place; publish a new version instead.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_tax_rules_immutability ON public.tax_rules;
CREATE TRIGGER trg_guard_tax_rules_immutability
  BEFORE UPDATE OR DELETE ON public.tax_rules
  FOR EACH ROW EXECUTE FUNCTION public.guard_layer1_rule_immutability();

DROP TRIGGER IF EXISTS trg_guard_withholding_immutability ON public.withholding_tax_categories;
CREATE TRIGGER trg_guard_withholding_immutability
  BEFORE UPDATE OR DELETE ON public.withholding_tax_categories
  FOR EACH ROW EXECUTE FUNCTION public.guard_layer1_rule_immutability();

-- Layer 1 RLS: readable by all authenticated users, writable ONLY by platform_admins
ALTER TABLE public.country_pack_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_regimes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.withholding_tax_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "read country pack configs" ON public.country_pack_configs;
CREATE POLICY "read country pack configs" ON public.country_pack_configs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "admin write country pack configs" ON public.country_pack_configs;
CREATE POLICY "admin write country pack configs" ON public.country_pack_configs FOR ALL TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "read tax regimes" ON public.tax_regimes;
CREATE POLICY "read tax regimes" ON public.tax_regimes FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "admin write tax regimes" ON public.tax_regimes;
CREATE POLICY "admin write tax regimes" ON public.tax_regimes FOR ALL TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "read tax rules" ON public.tax_rules;
CREATE POLICY "read tax rules" ON public.tax_rules FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "admin write tax rules" ON public.tax_rules;
CREATE POLICY "admin write tax rules" ON public.tax_rules FOR ALL TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

DROP POLICY IF EXISTS "read withholding categories" ON public.withholding_tax_categories;
CREATE POLICY "read withholding categories" ON public.withholding_tax_categories FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "admin write withholding categories" ON public.withholding_tax_categories;
CREATE POLICY "admin write withholding categories" ON public.withholding_tax_categories FOR ALL TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

-- 3) Layer 2: Business Tax Profiles & Business Tax Codes (business_id scoped)
CREATE TABLE IF NOT EXISTS public.business_tax_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL UNIQUE REFERENCES public.businesses(id) ON DELETE RESTRICT,
  country_code text NOT NULL DEFAULT 'PH' REFERENCES public.country_pack_configs(country_code),
  legal_entity_name text NOT NULL DEFAULT '',
  tin text,
  tin_branch_code text,
  rdo_code text,
  registered_address text,
  regime_id uuid REFERENCES public.tax_regimes(id),
  tax_status text NOT NULL DEFAULT 'non_vat'
    CHECK (tax_status IN ('vat_registered', 'non_vat', 'exempt', 'gst_registered', 'sales_tax_registered', 'other')),
  status_effective_from date NOT NULL DEFAULT CURRENT_DATE,
  price_includes_tax boolean NOT NULL DEFAULT true,
  rounding_mode text NOT NULL DEFAULT 'line' CHECK (rounding_mode IN ('line', 'document')),
  default_sales_tax_code_id uuid,
  default_purchase_tax_code_id uuid,
  is_withholding_agent boolean NOT NULL DEFAULT false,
  enabled_withholding_category_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  statutory_discount_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  number_series_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  invoice_template_config jsonb NOT NULL DEFAULT '{"title":"SALES INVOICE","showVatBreakdown":true}'::jsonb,
  eis_config jsonb NOT NULL DEFAULT '{"enabled":false,"has_pti_permit":false,"pti_number":"","cas_permit_number":"","eis_certification_status":"not_applied","rmc_98_2026_deadline":"2026-12-31"}'::jsonb,
  updated_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.business_tax_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  preset_rule_id uuid REFERENCES public.tax_rules(id),
  code text NOT NULL,
  name text NOT NULL,
  custom_rate numeric(8,4) CHECK (custom_rate IS NULL OR (custom_rate >= 0 AND custom_rate <= 100)),
  tax_category text NOT NULL DEFAULT 'output_tax'
    CHECK (tax_category IN ('output_tax', 'input_tax', 'withholding', 'statutory_discount', 'exempt', 'zero_rated')),
  scope text NOT NULL DEFAULT 'both' CHECK (scope IN ('sales', 'purchases', 'both')),
  valid_from date NOT NULL DEFAULT DATE '2024-01-01',
  valid_to date,
  is_active boolean NOT NULL DEFAULT true,
  is_default_sales boolean NOT NULL DEFAULT false,
  is_default_purchase boolean NOT NULL DEFAULT false,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, code, valid_from)
);

-- Guardrails for Layer 2
CREATE OR REPLACE FUNCTION public.guard_business_tax_code()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Hard deletion of tax codes is prohibited; archive instead.';
  END IF;
  IF NEW.preset_rule_id IS NOT NULL AND NEW.custom_rate IS NOT NULL THEN
    RAISE EXCEPTION 'Preset country tax codes are locked; create a custom tax code to override the rate.';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.preset_rule_id IS NOT NULL AND (
    NEW.code IS DISTINCT FROM OLD.code OR
    NEW.tax_category IS DISTINCT FROM OLD.tax_category
  ) THEN
    RAISE EXCEPTION 'Locked preset tax code identifiers cannot be modified.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_business_tax_code ON public.business_tax_codes;
CREATE TRIGGER trg_guard_business_tax_code
  BEFORE UPDATE OR DELETE OR INSERT ON public.business_tax_codes
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_tax_code();

CREATE OR REPLACE FUNCTION public.guard_business_tax_profile()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Tax profiles cannot be deleted.';
  END IF;
  IF NEW.tax_status = 'vat_registered' AND length(btrim(COALESCE(NEW.tin, ''))) < 3 THEN
    RAISE EXCEPTION 'A valid TIN is required for VAT-registered tax status.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_business_tax_profile ON public.business_tax_profiles;
CREATE TRIGGER trg_guard_business_tax_profile
  BEFORE INSERT OR UPDATE OR DELETE ON public.business_tax_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_tax_profile();

-- 4) Layer 3: Granular Tax Overrides (business_id scoped)
CREATE TABLE IF NOT EXISTS public.tax_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  target_type text NOT NULL CHECK (target_type IN ('item', 'category', 'customer', 'transaction')),
  target_id text NOT NULL,
  tax_code_id uuid NOT NULL REFERENCES public.business_tax_codes(id) ON DELETE RESTRICT,
  exemption_certificate_number text,
  exemption_certificate_expiry date,
  reason text NOT NULL CHECK (length(btrim(reason)) >= 3),
  valid_from date NOT NULL DEFAULT CURRENT_DATE,
  valid_to date,
  is_archived boolean NOT NULL DEFAULT false,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX IF NOT EXISTS tax_overrides_lookup_idx
  ON public.tax_overrides (business_id, target_type, target_id, valid_from);

CREATE OR REPLACE FUNCTION public.prevent_hard_delete_tax_override()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Hard deletion of tax overrides is prohibited; set is_archived = true instead.';
END;
$$;
DROP TRIGGER IF EXISTS trg_no_delete_tax_overrides ON public.tax_overrides;
CREATE TRIGGER trg_no_delete_tax_overrides
  BEFORE DELETE ON public.tax_overrides
  FOR EACH ROW EXECUTE FUNCTION public.prevent_hard_delete_tax_override();

-- 5) Immutable Document Tax Snapshots, Settings Audit Log, Accounting Periods, Journals, Void Logs & EIS Queue
CREATE TABLE IF NOT EXISTS public.document_tax_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  document_type text NOT NULL CHECK (document_type IN ('sale', 'pos_sale', 'return', 'purchase_order', 'goods_receipt', 'disbursement')),
  document_id uuid NOT NULL,
  document_number text,
  document_date date NOT NULL DEFAULT CURRENT_DATE,
  line_id text,
  rule_id uuid REFERENCES public.tax_rules(id),
  rule_version integer NOT NULL DEFAULT 1,
  business_tax_code_id uuid REFERENCES public.business_tax_codes(id),
  resolution_layer text NOT NULL CHECK (resolution_layer IN (
    'transaction_override', 'customer_override', 'item_category_override', 'business_default', 'country_preset'
  )),
  tax_code text NOT NULL,
  rate numeric(8,4) NOT NULL DEFAULT 0,
  base_amount numeric(14,2) NOT NULL DEFAULT 0,
  tax_amount numeric(14,2) NOT NULL DEFAULT 0,
  withholding_amount numeric(14,2) NOT NULL DEFAULT 0,
  statutory_discount_amount numeric(14,2) NOT NULL DEFAULT 0,
  inputs_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  computed_at timestamptz NOT NULL DEFAULT now(),
  manila_computed_at timestamp without time zone NOT NULL DEFAULT public.manila_now(),
  is_voided boolean NOT NULL DEFAULT false,
  created_by uuid DEFAULT auth.uid()
);
CREATE INDEX IF NOT EXISTS document_tax_snapshots_doc_idx
  ON public.document_tax_snapshots (business_id, document_type, document_id);

CREATE OR REPLACE FUNCTION public.guard_snapshot_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Document tax snapshots are immutable and cannot be deleted.';
  END IF;
  IF (
    NEW.rate IS DISTINCT FROM OLD.rate OR
    NEW.base_amount IS DISTINCT FROM OLD.base_amount OR
    NEW.tax_amount IS DISTINCT FROM OLD.tax_amount OR
    NEW.withholding_amount IS DISTINCT FROM OLD.withholding_amount OR
    NEW.statutory_discount_amount IS DISTINCT FROM OLD.statutory_discount_amount OR
    NEW.rule_id IS DISTINCT FROM OLD.rule_id OR
    NEW.rule_version IS DISTINCT FROM OLD.rule_version
  ) THEN
    RAISE EXCEPTION 'Posted document tax snapshots cannot be recalculated or modified; void and reissue instead.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_snapshot_immutability ON public.document_tax_snapshots;
CREATE TRIGGER trg_guard_snapshot_immutability
  BEFORE UPDATE OR DELETE ON public.document_tax_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.guard_snapshot_immutability();

CREATE TABLE IF NOT EXISTS public.settings_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid REFERENCES public.businesses(id) ON DELETE RESTRICT,
  actor_user_id uuid DEFAULT auth.uid(),
  actor_email text,
  entity_name text NOT NULL,
  entity_id text NOT NULL,
  field_name text NOT NULL,
  old_value jsonb,
  new_value jsonb,
  effective_date date,
  reason text,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now(),
  manila_created_at timestamp without time zone NOT NULL DEFAULT public.manila_now()
);
CREATE INDEX IF NOT EXISTS settings_audit_logs_biz_idx
  ON public.settings_audit_logs (business_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.guard_settings_audit_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Settings audit log records are append-only and cannot be modified or deleted.';
END;
$$;
DROP TRIGGER IF EXISTS trg_settings_audit_append_only ON public.settings_audit_logs;
CREATE TRIGGER trg_settings_audit_append_only
  BEFORE UPDATE OR DELETE ON public.settings_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.guard_settings_audit_append_only();

CREATE TABLE IF NOT EXISTS public.accounting_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  period_start date NOT NULL,
  period_end date NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_by uuid,
  closed_at timestamptz,
  manila_closed_at timestamp without time zone,
  notes text,
  CHECK (period_end >= period_start),
  UNIQUE (business_id, period_start, period_end)
);

CREATE TABLE IF NOT EXISTS public.journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  entry_number text NOT NULL,
  journal_type text NOT NULL CHECK (journal_type IN ('sales', 'purchases', 'cash_receipts', 'cash_disbursements', 'general')),
  entry_date date NOT NULL DEFAULT CURRENT_DATE,
  source_document_type text,
  source_document_id uuid,
  reference text,
  memo text,
  is_voided boolean NOT NULL DEFAULT false,
  reversal_of_id uuid REFERENCES public.journal_entries(id),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  manila_created_at timestamp without time zone NOT NULL DEFAULT public.manila_now(),
  UNIQUE (business_id, entry_number)
);

CREATE TABLE IF NOT EXISTS public.journal_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  journal_entry_id uuid NOT NULL REFERENCES public.journal_entries(id) ON DELETE RESTRICT,
  account_code text NOT NULL,
  account_name text NOT NULL,
  counterparty_type text CHECK (counterparty_type IN ('customer', 'supplier', 'tax_authority', 'other')),
  counterparty_id text,
  counterparty_name text,
  debit numeric(14,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit numeric(14,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  CHECK (NOT (debit > 0 AND credit > 0))
);

CREATE OR REPLACE FUNCTION public.guard_journal_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Posted journal records cannot be deleted; post a reversing entry instead.';
  END IF;
  IF OLD.entry_number IS DISTINCT FROM NEW.entry_number OR OLD.entry_date IS DISTINCT FROM NEW.entry_date THEN
    RAISE EXCEPTION 'Journal numbers and dates are immutable.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_guard_journal_entries ON public.journal_entries;
CREATE TRIGGER trg_guard_journal_entries
  BEFORE UPDATE OR DELETE ON public.journal_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_journal_immutability();

CREATE TABLE IF NOT EXISTS public.document_void_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  document_type text NOT NULL,
  document_number text NOT NULL,
  document_id uuid NOT NULL,
  void_reason text NOT NULL,
  reversal_document_id uuid,
  voided_by uuid DEFAULT auth.uid(),
  voided_at timestamptz NOT NULL DEFAULT now(),
  manila_voided_at timestamp without time zone NOT NULL DEFAULT public.manila_now()
);

CREATE TABLE IF NOT EXISTS public.eis_transmissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  document_type text NOT NULL,
  document_id uuid NOT NULL,
  document_number text NOT NULL,
  adapter_key text NOT NULL DEFAULT 'ph_bir_eis',
  payload_json jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'transmitting', 'accepted', 'rejected', 'failed', 'disabled')),
  attempt_count integer NOT NULL DEFAULT 0,
  last_error text,
  external_reference_id text,
  next_retry_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, document_type, document_id, adapter_key)
);

-- Extend tax_transactions CHECK to support multi-country codes cleanly
ALTER TABLE public.tax_transactions DROP CONSTRAINT IF EXISTS tax_transactions_tax_type_check;
ALTER TABLE public.tax_transactions
  ADD CONSTRAINT tax_transactions_tax_type_check
  CHECK (tax_type IN ('VAT', 'VAT_EXEMPT', 'ZERO_RATED', 'WITHHOLDING', 'PERCENTAGE_TAX', 'GST', 'SALES_TAX', 'CUSTOM'));

-- RLS across all business-scoped tax & CAS tables
ALTER TABLE public.business_tax_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_tax_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_tax_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_void_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eis_transmissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "members read tax profile" ON public.business_tax_profiles;
CREATE POLICY "members read tax profile" ON public.business_tax_profiles FOR SELECT TO authenticated USING (public.is_business_member(business_id));
DROP POLICY IF EXISTS "tax admins write tax profile" ON public.business_tax_profiles;
CREATE POLICY "tax admins write tax profile" ON public.business_tax_profiles FOR ALL TO authenticated USING (public.can_manage_tax_settings(business_id)) WITH CHECK (public.can_manage_tax_settings(business_id));

DROP POLICY IF EXISTS "members read tax codes" ON public.business_tax_codes;
CREATE POLICY "members read tax codes" ON public.business_tax_codes FOR SELECT TO authenticated USING (public.is_business_member(business_id));
DROP POLICY IF EXISTS "tax admins write tax codes" ON public.business_tax_codes;
CREATE POLICY "tax admins write tax codes" ON public.business_tax_codes FOR ALL TO authenticated USING (public.can_manage_tax_settings(business_id)) WITH CHECK (public.can_manage_tax_settings(business_id));

DROP POLICY IF EXISTS "members read tax overrides" ON public.tax_overrides;
CREATE POLICY "members read tax overrides" ON public.tax_overrides FOR SELECT TO authenticated USING (public.is_business_member(business_id));
DROP POLICY IF EXISTS "tax admins write tax overrides" ON public.tax_overrides;
CREATE POLICY "tax admins write tax overrides" ON public.tax_overrides FOR ALL TO authenticated USING (public.can_manage_tax_settings(business_id)) WITH CHECK (public.can_manage_tax_settings(business_id));

DROP POLICY IF EXISTS "members read snapshots" ON public.document_tax_snapshots;
CREATE POLICY "members read snapshots" ON public.document_tax_snapshots FOR SELECT TO authenticated USING (public.is_business_member(business_id));
DROP POLICY IF EXISTS "writers insert snapshots" ON public.document_tax_snapshots;
CREATE POLICY "writers insert snapshots" ON public.document_tax_snapshots FOR INSERT TO authenticated WITH CHECK (public.can_write_business(business_id));

DROP POLICY IF EXISTS "members read settings audit" ON public.settings_audit_logs;
CREATE POLICY "members read settings audit" ON public.settings_audit_logs FOR SELECT TO authenticated USING (business_id IS NULL AND public.is_platform_admin() OR public.is_business_member(business_id));
DROP POLICY IF EXISTS "writers insert settings audit" ON public.settings_audit_logs;
CREATE POLICY "writers insert settings audit" ON public.settings_audit_logs FOR INSERT TO authenticated WITH CHECK (business_id IS NULL AND public.is_platform_admin() OR public.can_manage_tax_settings(business_id));

DROP POLICY IF EXISTS "members read periods" ON public.accounting_periods;
CREATE POLICY "members read periods" ON public.accounting_periods FOR SELECT TO authenticated USING (public.is_business_member(business_id));
DROP POLICY IF EXISTS "tax admins write periods" ON public.accounting_periods;
CREATE POLICY "tax admins write periods" ON public.accounting_periods FOR ALL TO authenticated USING (public.can_manage_tax_settings(business_id)) WITH CHECK (public.can_manage_tax_settings(business_id));

DROP POLICY IF EXISTS "members read journals" ON public.journal_entries;
CREATE POLICY "members read journals" ON public.journal_entries FOR SELECT TO authenticated USING (public.is_business_member(business_id));
DROP POLICY IF EXISTS "writers insert journals" ON public.journal_entries;
CREATE POLICY "writers insert journals" ON public.journal_entries FOR INSERT TO authenticated WITH CHECK (public.can_write_business(business_id));

DROP POLICY IF EXISTS "members read journal lines" ON public.journal_lines;
CREATE POLICY "members read journal lines" ON public.journal_lines FOR SELECT TO authenticated USING (public.is_business_member(business_id));
DROP POLICY IF EXISTS "writers insert journal lines" ON public.journal_lines;
CREATE POLICY "writers insert journal lines" ON public.journal_lines FOR INSERT TO authenticated WITH CHECK (public.can_write_business(business_id));

DROP POLICY IF EXISTS "members read void logs" ON public.document_void_logs;
CREATE POLICY "members read void logs" ON public.document_void_logs FOR SELECT TO authenticated USING (public.is_business_member(business_id));
DROP POLICY IF EXISTS "writers insert void logs" ON public.document_void_logs;
CREATE POLICY "writers insert void logs" ON public.document_void_logs FOR INSERT TO authenticated WITH CHECK (public.can_write_business(business_id));

DROP POLICY IF EXISTS "members read eis" ON public.eis_transmissions;
CREATE POLICY "members read eis" ON public.eis_transmissions FOR SELECT TO authenticated USING (public.is_business_member(business_id));
DROP POLICY IF EXISTS "writers manage eis" ON public.eis_transmissions;
CREATE POLICY "writers manage eis" ON public.eis_transmissions FOR ALL TO authenticated USING (public.can_write_business(business_id)) WITH CHECK (public.can_write_business(business_id));

-- 6) Platform Settings: RMC 110-2026 Hosted E-Invoicing Provider Flag
INSERT INTO public.platform_settings (key, value)
VALUES (
  'rmc_110_2026_hosted_eis',
  '{"hosted_eis_provider_mode":false,"accreditation_status":"not_accredited","compliance_note":"Verify against BIR RMC 110-2026 accreditation requirements before offering hosted e-invoicing to third-party tenants."}'::jsonb
)
ON CONFLICT (key) DO NOTHING;

-- 7) Seed Country Packs: PH (Philippines), SG (Singapore), US (United States), XX (Generic VAT/GST)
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

-- Seed Regimes with deterministic UUIDs so rules & profiles link cleanly
INSERT INTO public.tax_regimes (id, country_code, code, name, regime_type, version) VALUES
  ('10000000-0000-4000-8000-000000000101', 'PH', 'PH_VAT', 'Philippines VAT Registered', 'vat', 1),
  ('10000000-0000-4000-8000-000000000102', 'PH', 'PH_NON_VAT', 'Philippines Non-VAT (Percentage Tax)', 'percentage_tax', 1),
  ('10000000-0000-4000-8000-000000000201', 'SG', 'SG_GST', 'Singapore GST Registered', 'gst', 1),
  ('10000000-0000-4000-8000-000000000301', 'US', 'US_SALES_TAX', 'United States State/Local Sales Tax', 'sales_tax', 1),
  ('10000000-0000-4000-8000-000000000401', 'XX', 'XX_VAT', 'Generic Standard VAT/GST', 'vat', 1)
ON CONFLICT (country_code, code, version) DO NOTHING;

INSERT INTO public.tax_rules (
  id, regime_id, rule_group_key, code, name, rate, tax_category, scope, applies_to, valid_from, version, is_locked, issuance_note
) VALUES
  ('20000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000101', 'ph_vat_12', 'VAT12', 'Standard VAT (12%)', 12.0000, 'output_tax', 'both', 'all', DATE '2024-01-01', 1, true, 'Verify against current BIR issuances'),
  ('20000000-0000-4000-8000-000000000102', '10000000-0000-4000-8000-000000000101', 'ph_vat_0', 'VAT0', 'VAT Zero-Rated (0%)', 0.0000, 'zero_rated', 'both', 'all', DATE '2024-01-01', 1, true, 'Verify against current BIR issuances'),
  ('20000000-0000-4000-8000-000000000103', '10000000-0000-4000-8000-000000000101', 'ph_vat_ex', 'VATEX', 'VAT-Exempt', 0.0000, 'exempt', 'both', 'all', DATE '2024-01-01', 1, true, 'Verify against current BIR issuances'),
  ('20000000-0000-4000-8000-000000000104', '10000000-0000-4000-8000-000000000101', 'ph_input_vat_12', 'INPUT12', 'Input VAT (12%)', 12.0000, 'input_tax', 'purchases', 'all', DATE '2024-01-01', 1, true, 'Verify against current BIR issuances'),
  ('20000000-0000-4000-8000-000000000105', '10000000-0000-4000-8000-000000000101', 'ph_sc_pwd_20', 'SCPWD20', 'Senior Citizen / PWD Statutory Discount (20% + VAT Exempt)', 20.0000, 'statutory_discount', 'sales', 'all', DATE '2024-01-01', 1, true, 'RA 9994 / RA 10754 — Verify against current BIR issuances'),
  ('20000000-0000-4000-8000-000000000106', '10000000-0000-4000-8000-000000000102', 'ph_pt_3', 'PT3', 'Percentage Tax Non-VAT (3%)', 3.0000, 'output_tax', 'sales', 'all', DATE '2024-01-01', 1, true, 'Verify against current BIR issuances (Sec. 116 NIRC)'),
  ('20000000-0000-4000-8000-000000000107', '10000000-0000-4000-8000-000000000102', 'ph_nonvat_ex', 'NVEX', 'Non-VAT Exempt', 0.0000, 'exempt', 'both', 'all', DATE '2024-01-01', 1, true, 'Verify against current BIR issuances'),
  ('20000000-0000-4000-8000-000000000201', '10000000-0000-4000-8000-000000000201', 'sg_gst_9', 'SG_GST9', 'Singapore Standard GST (9%)', 9.0000, 'output_tax', 'both', 'all', DATE '2024-01-01', 1, true, 'Verify against current IRAS GST rate'),
  ('20000000-0000-4000-8000-000000000202', '10000000-0000-4000-8000-000000000201', 'sg_gst_zr', 'SG_ZR0', 'Singapore Zero-Rated Supply (0%)', 0.0000, 'zero_rated', 'both', 'all', DATE '2024-01-01', 1, true, 'Verify against current IRAS guidelines'),
  ('20000000-0000-4000-8000-000000000203', '10000000-0000-4000-8000-000000000201', 'sg_gst_ex', 'SG_EX', 'Singapore Exempt Supply', 0.0000, 'exempt', 'both', 'all', DATE '2024-01-01', 1, true, 'Verify against current IRAS guidelines'),
  ('20000000-0000-4000-8000-000000000301', '10000000-0000-4000-8000-000000000301', 'us_std_825', 'US_STD', 'US State + Local Sales Tax (8.25% Baseline)', 8.2500, 'output_tax', 'sales', 'goods', DATE '2024-01-01', 1, true, 'Configure jurisdiction override per nexus/state'),
  ('20000000-0000-4000-8000-000000000302', '10000000-0000-4000-8000-000000000301', 'us_resale_ex', 'US_RESALE', 'US Resale / Tax-Exempt Certificate', 0.0000, 'exempt', 'sales', 'all', DATE '2024-01-01', 1, true, 'Valid resale certificate required on customer override'),
  ('20000000-0000-4000-8000-000000000401', '10000000-0000-4000-8000-000000000401', 'xx_vat_10', 'XX_VAT10', 'Standard VAT/GST (10%)', 10.0000, 'output_tax', 'both', 'all', DATE '2024-01-01', 1, true, 'Generic baseline VAT/GST rule'),
  ('20000000-0000-4000-8000-000000000402', '10000000-0000-4000-8000-000000000401', 'xx_zero', 'XX_ZR0', 'Zero-Rated (0%)', 0.0000, 'zero_rated', 'both', 'all', DATE '2024-01-01', 1, true, 'Generic zero-rated rule'),
  ('20000000-0000-4000-8000-000000000403', '10000000-0000-4000-8000-000000000401', 'xx_exempt', 'XX_EX', 'Tax-Exempt', 0.0000, 'exempt', 'both', 'all', DATE '2024-01-01', 1, true, 'Generic exempt rule')
ON CONFLICT (regime_id, code, version) DO NOTHING;

INSERT INTO public.withholding_tax_categories (
  id, country_code, atc_code, name, rate, applies_to, form_code, valid_from, version, is_locked, issuance_note
) VALUES
  ('30000000-0000-4000-8000-000000000101', 'PH', 'WC158', 'Corporate Supplier — Goods (1%)', 1.0000, 'goods', '2307', DATE '2024-01-01', 1, true, 'Verify against current BIR issuances (RR 11-2018 / RR 6-2026)'),
  ('30000000-0000-4000-8000-000000000102', 'PH', 'WI158', 'Individual Supplier — Goods (1%)', 1.0000, 'goods', '2307', DATE '2024-01-01', 1, true, 'Verify against current BIR issuances'),
  ('30000000-0000-4000-8000-000000000103', 'PH', 'WC160', 'Corporate Supplier — Services (2%)', 2.0000, 'services', '2307', DATE '2024-01-01', 1, true, 'Verify against current BIR issuances'),
  ('30000000-0000-4000-8000-000000000104', 'PH', 'WI160', 'Individual Supplier — Services (2%)', 2.0000, 'services', '2307', DATE '2024-01-01', 1, true, 'Verify against current BIR issuances'),
  ('30000000-0000-4000-8000-000000000105', 'PH', 'WC100', 'Real Property Rental (5%)', 5.0000, 'rent', '2307', DATE '2024-01-01', 1, true, 'Verify against current BIR issuances'),
  ('30000000-0000-4000-8000-000000000106', 'PH', 'WI010', 'Professional / Management Fees (5%/10%)', 5.0000, 'professional', '2307', DATE '2024-01-01', 1, true, 'Verify threshold & sworn declaration rules against current BIR issuances')
ON CONFLICT (country_code, atc_code, version) DO NOTHING;

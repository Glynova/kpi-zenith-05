-- Multi-country payroll statutory architecture (Phase 1 schema)
-- Source of truth: supabase/migrations/ (never modify the same tables in drizzle/).
-- DO NOT apply directly to hosted production before staging review.
-- Backfill is defined in 20261220000200_multi_country_payroll_backfill.sql as
-- public.payroll_backfill_run(dry boolean) and is NOT executed at migration time.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- 1. Legal Entities (country, currency, locale, fiscal year live here)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.legal_entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code text NOT NULL DEFAULT 'DEFAULT',
  legal_name text NOT NULL,
  country_code text CHECK (country_code IS NULL OR country_code ~ '^[A-Z]{2}$'),
  currency_code text CHECK (currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$'),
  locale text,
  tax_id_encrypted text,
  tax_id_key_id text,
  tax_id_last4 text,
  fiscal_year_start_month smallint NOT NULL DEFAULT 1 CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
  fiscal_year_start_day smallint NOT NULL DEFAULT 1 CHECK (fiscal_year_start_day BETWEEN 1 AND 31),
  is_default boolean NOT NULL DEFAULT false,
  created_by_backfill boolean NOT NULL DEFAULT false,
  backfill_batch_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT legal_entities_business_code_uniq UNIQUE (business_id, code),
  CONSTRAINT legal_entities_tax_id_key_pair_chk CHECK (
    (tax_id_encrypted IS NULL AND tax_id_key_id IS NULL)
    OR (tax_id_encrypted IS NOT NULL AND tax_id_key_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS legal_entities_one_default_per_business_idx
  ON public.legal_entities (business_id)
  WHERE is_default = true;

CREATE INDEX IF NOT EXISTS legal_entities_business_idx
  ON public.legal_entities (business_id);

CREATE INDEX IF NOT EXISTS legal_entities_backfill_idx
  ON public.legal_entities (backfill_batch_id)
  WHERE created_by_backfill = true;

COMMENT ON TABLE public.legal_entities IS
  'Employing legal entities per business. country_code may be NULL when legacy business data lacks a country; never silently default to PH.';

-- ---------------------------------------------------------------------------
-- 2. Employments (links employee to legal entity + work/tax residency)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  legal_entity_id uuid NOT NULL REFERENCES public.legal_entities(id) ON DELETE RESTRICT,
  work_country text CHECK (work_country IS NULL OR work_country ~ '^[A-Z]{2}$'),
  tax_residency text CHECK (tax_residency IS NULL OR tax_residency ~ '^[A-Z]{2}$'),
  pay_frequency text NOT NULL DEFAULT 'semi_monthly'
    CHECK (pay_frequency IN ('monthly', 'semi_monthly', 'bi_weekly', 'weekly')),
  hire_date date,
  termination_date date,
  is_primary boolean NOT NULL DEFAULT true,
  created_by_backfill boolean NOT NULL DEFAULT false,
  backfill_batch_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employments_dates_chk CHECK (
    termination_date IS NULL OR hire_date IS NULL OR termination_date >= hire_date
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS employments_one_primary_per_employee_idx
  ON public.employments (employee_id)
  WHERE is_primary = true;

CREATE INDEX IF NOT EXISTS employments_business_idx
  ON public.employments (business_id);

CREATE INDEX IF NOT EXISTS employments_entity_idx
  ON public.employments (legal_entity_id);

CREATE INDEX IF NOT EXISTS employments_backfill_idx
  ON public.employments (backfill_batch_id)
  WHERE created_by_backfill = true;

-- ---------------------------------------------------------------------------
-- 3. Payroll Profiles (replaces PH-specific statutory toggle JSON)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payroll_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  employment_id uuid NOT NULL UNIQUE REFERENCES public.employments(id) ON DELETE CASCADE,
  statutory_mode text NOT NULL DEFAULT 'OFF'
    CHECK (statutory_mode IN ('OFF', 'AUTO', 'MANUAL')),
  country_pack_version text,
  tax_status text NOT NULL DEFAULT 'Regular',
  component_flags jsonb NOT NULL DEFAULT '{"includeSss":true,"includePhilHealth":true,"includePagIbig":true,"includeWithholdingTax":true}'::jsonb,
  manual_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  labels jsonb NOT NULL DEFAULT '{}'::jsonb,
  legacy_source text,
  created_by_backfill boolean NOT NULL DEFAULT false,
  backfill_batch_id uuid,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payroll_profiles_business_idx
  ON public.payroll_profiles (business_id);

CREATE INDEX IF NOT EXISTS payroll_profiles_backfill_idx
  ON public.payroll_profiles (backfill_batch_id)
  WHERE created_by_backfill = true;

-- ---------------------------------------------------------------------------
-- 4. Encrypted Employee Government IDs (AES-256-GCM ciphertext + masked last4)
--    AAD = business_id || '|' || employee_id || '|' || id_type
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_government_ids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  country_code text NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  id_type text NOT NULL CHECK (char_length(btrim(id_type)) BETWEEN 1 AND 48),
  ciphertext text NOT NULL,
  key_id text NOT NULL CHECK (char_length(btrim(key_id)) BETWEEN 1 AND 32),
  masked_last4 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT employee_government_ids_unique_idx UNIQUE (employee_id, country_code, id_type)
);

CREATE INDEX IF NOT EXISTS employee_government_ids_business_idx
  ON public.employee_government_ids (business_id);

-- ---------------------------------------------------------------------------
-- 5. Statutory Rulesets (data-driven tables & Generic fallback rules)
--    Rulesets are selected by pay period_end:
--      effective_from <= period_end AND (effective_to IS NULL OR period_end <= effective_to)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.statutory_rulesets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid REFERENCES public.businesses(id) ON DELETE CASCADE,
  legal_entity_id uuid REFERENCES public.legal_entities(id) ON DELETE CASCADE,
  country_code text NOT NULL CHECK (country_code ~ '^[A-Z]{2}$'),
  code text NOT NULL CHECK (char_length(btrim(code)) BETWEEN 1 AND 64),
  version text NOT NULL CHECK (char_length(btrim(version)) BETWEEN 1 AND 32),
  effective_from date NOT NULL,
  effective_to date,
  data_json jsonb NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT statutory_rulesets_dates_chk CHECK (
    effective_to IS NULL OR effective_to >= effective_from
  ),
  CONSTRAINT statutory_rulesets_global_scope_chk CHECK (
    NOT (business_id IS NULL AND legal_entity_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS statutory_rulesets_global_version_uniq
  ON public.statutory_rulesets (country_code, code, version)
  WHERE business_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS statutory_rulesets_tenant_version_uniq
  ON public.statutory_rulesets (
    business_id,
    COALESCE(legal_entity_id, '00000000-0000-0000-0000-000000000000'::uuid),
    country_code,
    code,
    version
  )
  WHERE business_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'statutory_rulesets_no_overlap_excl'
  ) THEN
    ALTER TABLE public.statutory_rulesets
      ADD CONSTRAINT statutory_rulesets_no_overlap_excl
      EXCLUDE USING gist (
        COALESCE(business_id, '00000000-0000-0000-0000-000000000000'::uuid) WITH =,
        COALESCE(legal_entity_id, '00000000-0000-0000-0000-000000000000'::uuid) WITH =,
        country_code WITH =,
        code WITH =,
        daterange(effective_from, effective_to, '[]') WITH &&
      )
      WHERE (is_active = true);
  END IF;
END $$;

COMMENT ON TABLE public.statutory_rulesets IS
  'Versioned statutory contribution/tax tables (global when business_id IS NULL) and tenant/entity Generic fallback rules. Selection rule: match active row using the pay period''s period_end date (effective_from <= period_end AND (effective_to IS NULL OR period_end <= effective_to)).';

-- Seed global PH 2025/2026 statutory ruleset (verified unchanged for 2025 and 2026).
-- Sources:
--   SSS: RA 11199 / SSS Circular No. 2024-006 (15% total: 5% EE / 10% ER; MSC ₱5,000–₱35,000; EC ₱10/₱30 noted in metadata)
--   PhilHealth: RA 11223 (5.0% total: 2.5% EE / 2.5% ER; floor ₱10,000, ceiling ₱100,000)
--   Pag-IBIG: HDMF Circular No. 460 effective Feb 2024 (1% EE <= ₱1,500 else 2% EE; 2% ER; MFS cap ₱10,000)
--   BIR TRAIN: RA 10963 / RR No. 11-2018 semi-monthly withholding table (base taxes 0, 937.50, 4270.70, 16770.70, 91770.70)
INSERT INTO public.statutory_rulesets (
  business_id,
  legal_entity_id,
  country_code,
  code,
  version,
  effective_from,
  effective_to,
  data_json,
  is_active
)
VALUES (
  NULL,
  NULL,
  'PH',
  'PH_STATUTORY',
  '2025.1',
  DATE '2025-01-01',
  NULL,
  '{
    "currency": "PHP",
    "currencyMinorUnit": 2,
    "effectiveYears": [2025, 2026],
    "selectionRule": "period_end",
    "sss": {
      "employeeRate": 0.05,
      "employerRate": 0.10,
      "mscFloor": 5000,
      "mscCeiling": 35000,
      "mscStep": 500,
      "notes": "Official SSS Circular 2024-006 also defines employer-only EC (₱10 for MSC < ₱15,000; ₱30 for MSC >= ₱15,000) and WISP/MPF above ₱20,000 MSC; deferred for parity with current calculation output."
    },
    "philHealth": {
      "employeeRate": 0.025,
      "employerRate": 0.025,
      "salaryFloor": 10000,
      "salaryCeiling": 100000
    },
    "pagIbig": {
      "lowIncomeThreshold": 1500,
      "employeeRateLow": 0.01,
      "employeeRateStandard": 0.02,
      "employerRate": 0.02,
      "mfsCeiling": 10000
    },
    "birWithholdingSemiMonthly": {
      "exemptTaxStatuses": ["MWE"],
      "exemptThreshold": 10417,
      "brackets": [
        { "minExclusive": 10417, "maxInclusive": 16666, "baseTax": 0, "excessOver": 10417, "rate": 0.15 },
        { "minExclusive": 16666, "maxInclusive": 33332, "baseTax": 937.5, "excessOver": 16667, "rate": 0.20 },
        { "minExclusive": 33332, "maxInclusive": 83332, "baseTax": 4270.7, "excessOver": 33333, "rate": 0.25 },
        { "minExclusive": 83332, "maxInclusive": 333332, "baseTax": 16770.7, "excessOver": 83333, "rate": 0.30 },
        { "minExclusive": 333332, "maxInclusive": null, "baseTax": 91770.7, "excessOver": 333333, "rate": 0.35 }
      ],
      "knownQuirks": [
        "Taxable semi-monthly income 16,666.01-16,666.99 subtracts 16,667 inside Bracket 2 (matching legacy code exactly; e.g. 16,666.50 yields 937.40). Scheduled for deliberate accountant-approved fix separately."
      ]
    },
    "sources": [
      "RA 11199 / SSS Circular No. 2024-006 (2025-2026 unchanged)",
      "RA 11223 PhilHealth 5.0% premium schedule (2025-2026 unchanged)",
      "HDMF Circular No. 460 effective Feb 2024 (2025-2026 unchanged)",
      "RA 10963 / BIR RR No. 11-2018 semi-monthly withholding table (2025-2026 unchanged)"
    ]
  }'::jsonb,
  true
)
ON CONFLICT (country_code, code, version) WHERE business_id IS NULL DO NOTHING;

-- ---------------------------------------------------------------------------
-- 6. Extend public.payroll with legacy marker & entity references
--    Add is_legacy DEFAULT true then SET DEFAULT false to avoid table rewrite.
-- ---------------------------------------------------------------------------
ALTER TABLE public.payroll
  ADD COLUMN IF NOT EXISTS is_legacy boolean NOT NULL DEFAULT true;

ALTER TABLE public.payroll
  ALTER COLUMN is_legacy SET DEFAULT false;

ALTER TABLE public.payroll
  ADD COLUMN IF NOT EXISTS legal_entity_id uuid REFERENCES public.legal_entities(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS employment_id uuid REFERENCES public.employments(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS currency_code text CHECK (currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$'),
  ADD COLUMN IF NOT EXISTS cross_border_warning text,
  ADD COLUMN IF NOT EXISTS finalized_at timestamptz;

COMMENT ON COLUMN public.payroll.is_legacy IS
  'TRUE for pre-refactor flat-total payroll rows (no payslip_lines generated). FALSE for new multi-country payroll runs.';

-- ---------------------------------------------------------------------------
-- 7. Payslip Lines (immutable snapshot per finalized payslip)
--    ON DELETE RESTRICT prevents silent cascade deletion of finalized snapshots.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payslip_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  payroll_id uuid NOT NULL REFERENCES public.payroll(id) ON DELETE RESTRICT,
  employment_id uuid REFERENCES public.employments(id) ON DELETE RESTRICT,
  ruleset_id uuid REFERENCES public.statutory_rulesets(id) ON DELETE RESTRICT,
  component_code text NOT NULL CHECK (char_length(btrim(component_code)) BETWEEN 1 AND 64),
  label text NOT NULL,
  side text NOT NULL CHECK (side IN ('earning', 'employee_deduction', 'employer_contribution', 'tax')),
  amount_minor bigint NOT NULL,
  currency_code text NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  currency_minor_unit smallint NOT NULL DEFAULT 2 CHECK (currency_minor_unit BETWEEN 0 AND 4),
  is_manual_override boolean NOT NULL DEFAULT false,
  is_finalized boolean NOT NULL DEFAULT false,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payslip_lines_payroll_idx
  ON public.payslip_lines (payroll_id);

CREATE INDEX IF NOT EXISTS payslip_lines_business_idx
  ON public.payslip_lines (business_id);

CREATE INDEX IF NOT EXISTS payslip_lines_ruleset_idx
  ON public.payslip_lines (ruleset_id)
  WHERE ruleset_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.guard_finalized_payslip_lines()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.is_finalized = true THEN
    IF current_setting('app.allow_finalized_payslip_maintenance', true) = 'on'
       AND current_user IN ('service_role', 'postgres') THEN
      RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;
    RAISE EXCEPTION 'Finalized payslip lines are immutable (operation: %, id: %)', TG_OP, OLD.id
      USING ERRCODE = '23514';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_finalized_payslip_lines ON public.payslip_lines;
CREATE TRIGGER trg_guard_finalized_payslip_lines
  BEFORE UPDATE OR DELETE ON public.payslip_lines
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_finalized_payslip_lines();

-- ---------------------------------------------------------------------------
-- 8. Explicit-column Audit Triggers (NEVER to_jsonb(NEW/OLD) on secret tables)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_legal_entities_safe()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old jsonb := NULL;
  v_new jsonb := NULL;
  v_biz uuid;
  v_rec text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old := jsonb_build_object(
      'code', OLD.code,
      'legal_name', OLD.legal_name,
      'country_code', OLD.country_code,
      'currency_code', OLD.currency_code,
      'locale', OLD.locale,
      'tax_id_key_id', OLD.tax_id_key_id,
      'tax_id_last4', OLD.tax_id_last4,
      'has_tax_id', (OLD.tax_id_encrypted IS NOT NULL),
      'fiscal_year_start_month', OLD.fiscal_year_start_month,
      'fiscal_year_start_day', OLD.fiscal_year_start_day,
      'is_default', OLD.is_default
    );
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new := jsonb_build_object(
      'code', NEW.code,
      'legal_name', NEW.legal_name,
      'country_code', NEW.country_code,
      'currency_code', NEW.currency_code,
      'locale', NEW.locale,
      'tax_id_key_id', NEW.tax_id_key_id,
      'tax_id_last4', NEW.tax_id_last4,
      'has_tax_id', (NEW.tax_id_encrypted IS NOT NULL),
      'fiscal_year_start_month', NEW.fiscal_year_start_month,
      'fiscal_year_start_day', NEW.fiscal_year_start_day,
      'is_default', NEW.is_default
    );
  END IF;
  v_biz := COALESCE(NEW.business_id, OLD.business_id);
  v_rec := COALESCE(NEW.id, OLD.id)::text;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, old_value, new_value)
  VALUES (v_biz, auth.uid(), 'legal_entity_' || lower(TG_OP), 'payroll', v_rec, v_old, v_new);

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_legal_entities ON public.legal_entities;
CREATE TRIGGER trg_audit_legal_entities
  AFTER INSERT OR UPDATE OR DELETE ON public.legal_entities
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_legal_entities_safe();

CREATE OR REPLACE FUNCTION public.audit_employee_government_ids_safe()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old jsonb := NULL;
  v_new jsonb := NULL;
  v_biz uuid;
  v_rec text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old := jsonb_build_object(
      'employee_id', OLD.employee_id,
      'country_code', OLD.country_code,
      'id_type', OLD.id_type,
      'key_id', OLD.key_id,
      'masked_last4', OLD.masked_last4
    );
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new := jsonb_build_object(
      'employee_id', NEW.employee_id,
      'country_code', NEW.country_code,
      'id_type', NEW.id_type,
      'key_id', NEW.key_id,
      'masked_last4', NEW.masked_last4
    );
  END IF;
  v_biz := COALESCE(NEW.business_id, OLD.business_id);
  v_rec := COALESCE(NEW.id, OLD.id)::text;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, old_value, new_value)
  VALUES (v_biz, auth.uid(), 'employee_gov_id_' || lower(TG_OP), 'payroll', v_rec, v_old, v_new);

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_employee_government_ids ON public.employee_government_ids;
CREATE TRIGGER trg_audit_employee_government_ids
  AFTER INSERT OR UPDATE OR DELETE ON public.employee_government_ids
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_employee_government_ids_safe();

CREATE OR REPLACE FUNCTION public.audit_payroll_profiles_safe()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old jsonb := NULL;
  v_new jsonb := NULL;
  v_biz uuid;
  v_rec text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old := jsonb_build_object(
      'employment_id', OLD.employment_id,
      'statutory_mode', OLD.statutory_mode,
      'country_pack_version', OLD.country_pack_version,
      'tax_status', OLD.tax_status,
      'component_flags', OLD.component_flags,
      'manual_overrides', OLD.manual_overrides
    );
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new := jsonb_build_object(
      'employment_id', NEW.employment_id,
      'statutory_mode', NEW.statutory_mode,
      'country_pack_version', NEW.country_pack_version,
      'tax_status', NEW.tax_status,
      'component_flags', NEW.component_flags,
      'manual_overrides', NEW.manual_overrides
    );
  END IF;
  v_biz := COALESCE(NEW.business_id, OLD.business_id);
  v_rec := COALESCE(NEW.id, OLD.id)::text;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, old_value, new_value)
  VALUES (v_biz, auth.uid(), 'payroll_profile_' || lower(TG_OP), 'payroll', v_rec, v_old, v_new);

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_payroll_profiles ON public.payroll_profiles;
CREATE TRIGGER trg_audit_payroll_profiles
  AFTER INSERT OR UPDATE OR DELETE ON public.payroll_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_payroll_profiles_safe();

-- Audit helper for explicit government ID reveal events (Phase 4 UI)
CREATE OR REPLACE FUNCTION public.log_gov_id_reveal(
  _business_id uuid,
  _employee_id uuid,
  _id_type text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF NOT public.can_manage_sensitive(_business_id)
     AND public.business_role(_business_id)::text NOT IN ('owner', 'admin', 'manager', 'hr') THEN
    RAISE EXCEPTION 'Insufficient role to reveal government ID';
  END IF;
  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (
    _business_id,
    auth.uid(),
    'employee_gov_id_reveal',
    'payroll',
    _employee_id::text,
    jsonb_build_object('employee_id', _employee_id, 'id_type', left(btrim(_id_type), 48))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.log_gov_id_reveal(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_gov_id_reveal(uuid, uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 9. Row-Level Security (strict tenant isolation by business_id)
-- ---------------------------------------------------------------------------
ALTER TABLE public.legal_entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_government_ids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.statutory_rulesets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payslip_lines ENABLE ROW LEVEL SECURITY;

-- legal_entities
DROP POLICY IF EXISTS legal_entities_select ON public.legal_entities;
CREATE POLICY legal_entities_select ON public.legal_entities
  FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

DROP POLICY IF EXISTS legal_entities_write ON public.legal_entities;
CREATE POLICY legal_entities_write ON public.legal_entities
  FOR ALL TO authenticated
  USING (
    public.is_business_member(business_id)
    AND (public.can_manage_sensitive(business_id) OR public.business_role(business_id)::text IN ('owner', 'admin'))
  )
  WITH CHECK (
    public.is_business_member(business_id)
    AND (public.can_manage_sensitive(business_id) OR public.business_role(business_id)::text IN ('owner', 'admin'))
  );

-- employments
DROP POLICY IF EXISTS employments_select ON public.employments;
CREATE POLICY employments_select ON public.employments
  FOR SELECT TO authenticated
  USING (
    public.is_business_member(business_id)
    AND (
      public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'hr', 'accountant')
      OR EXISTS (
        SELECT 1 FROM public.employees e
        WHERE e.id = employments.employee_id
          AND e.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS employments_write ON public.employments;
CREATE POLICY employments_write ON public.employments
  FOR ALL TO authenticated
  USING (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'hr')
  )
  WITH CHECK (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'hr')
  );

-- payroll_profiles
DROP POLICY IF EXISTS payroll_profiles_select ON public.payroll_profiles;
CREATE POLICY payroll_profiles_select ON public.payroll_profiles
  FOR SELECT TO authenticated
  USING (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'hr', 'accountant')
  );

DROP POLICY IF EXISTS payroll_profiles_write ON public.payroll_profiles;
CREATE POLICY payroll_profiles_write ON public.payroll_profiles
  FOR ALL TO authenticated
  USING (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'hr', 'accountant')
  )
  WITH CHECK (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'hr', 'accountant')
  );

-- employee_government_ids (ciphertext readable only via authorized server role or payroll admins; UI reads masked_last4)
DROP POLICY IF EXISTS employee_government_ids_select ON public.employee_government_ids;
CREATE POLICY employee_government_ids_select ON public.employee_government_ids
  FOR SELECT TO authenticated
  USING (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'hr')
  );

DROP POLICY IF EXISTS employee_government_ids_write ON public.employee_government_ids;
CREATE POLICY employee_government_ids_write ON public.employee_government_ids
  FOR ALL TO authenticated
  USING (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'hr')
  )
  WITH CHECK (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'hr')
  );

-- statutory_rulesets (global rows read-only; tenant rows scoped & writable by admins/accountants)
DROP POLICY IF EXISTS statutory_rulesets_select ON public.statutory_rulesets;
CREATE POLICY statutory_rulesets_select ON public.statutory_rulesets
  FOR SELECT TO authenticated
  USING (business_id IS NULL OR public.is_business_member(business_id));

DROP POLICY IF EXISTS statutory_rulesets_write ON public.statutory_rulesets;
CREATE POLICY statutory_rulesets_write ON public.statutory_rulesets
  FOR ALL TO authenticated
  USING (
    business_id IS NOT NULL
    AND public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'accountant')
  )
  WITH CHECK (
    business_id IS NOT NULL
    AND public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'accountant')
  );

-- payslip_lines
DROP POLICY IF EXISTS payslip_lines_select ON public.payslip_lines;
CREATE POLICY payslip_lines_select ON public.payslip_lines
  FOR SELECT TO authenticated
  USING (
    public.is_business_member(business_id)
    AND (
      public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'hr', 'accountant')
      OR EXISTS (
        SELECT 1
        FROM public.payroll p
        JOIN public.employees e ON e.id = p.employee_id
        WHERE p.id = payslip_lines.payroll_id
          AND e.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS payslip_lines_insert ON public.payslip_lines;
CREATE POLICY payslip_lines_insert ON public.payslip_lines
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'hr', 'accountant')
  );

DROP POLICY IF EXISTS payslip_lines_update ON public.payslip_lines;
CREATE POLICY payslip_lines_update ON public.payslip_lines
  FOR UPDATE TO authenticated
  USING (
    is_finalized = false
    AND public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'hr', 'accountant')
  )
  WITH CHECK (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'hr', 'accountant')
  );

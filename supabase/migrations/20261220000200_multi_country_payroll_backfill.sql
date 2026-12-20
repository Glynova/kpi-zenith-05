-- Multi-country payroll backfill function (Phase 1).
-- IMPORTANT: This migration ONLY DEFINES public.payroll_backfill_run(dry boolean).
-- It does NOT execute the backfill at migration time.
-- Run manually on staging with service_role:
--   SELECT public.payroll_backfill_run(true);  -- dry run report
--   SELECT public.payroll_backfill_run(false); -- execute idempotent backfill
--
-- Security: REVOKED from PUBLIC, anon, authenticated; GRANTED to service_role only.
-- Default statutory mode for employees with no saved staff_statutory_configs entry
-- mirrors DEFAULT_STAFF_STATUTORY_CONFIG in src/lib/payroll-statutory.ts ('OFF').

CREATE OR REPLACE FUNCTION public.payroll_backfill_run(p_dry boolean DEFAULT true)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch_id uuid := gen_random_uuid();
  v_businesses_total integer := 0;
  v_legal_entities_created integer := 0;
  v_employees_total integer := 0;
  v_employments_created integer := 0;
  v_profiles_created integer := 0;
  v_profiles_auto integer := 0;
  v_profiles_manual integer := 0;
  v_profiles_off integer := 0;
  v_legacy_payroll_count integer := 0;
  v_missing_country_flags jsonb := '[]'::jsonb;
  v_high_priority_count integer := 0;
  v_rec record;
  v_country text;
  v_currency text;
  v_locale text;
  v_suggested text;
  v_auto_count integer;
  v_has_missing boolean;
  v_entity_id uuid;
  v_emp record;
  v_employment_id uuid;
  v_raw_configs jsonb;
  v_cfg jsonb;
  v_mode text;
  v_tax_status text;
  v_flags jsonb;
  v_manual jsonb;
  v_labels jsonb;
BEGIN
  SELECT count(*)::integer INTO v_businesses_total FROM public.businesses;
  SELECT count(*)::integer INTO v_employees_total FROM public.employees;
  SELECT count(*)::integer INTO v_legacy_payroll_count FROM public.payroll WHERE is_legacy = true;

  FOR v_rec IN
    SELECT
      b.id AS business_id,
      b.name AS business_name,
      b.country AS b_country,
      b.currency AS b_currency,
      bc.jurisdiction AS bc_jurisdiction,
      bc.base_currency AS bc_base_currency,
      bc.legal_name AS bc_legal_name,
      bc.tin AS bc_tin,
      bs.extra AS bs_extra
    FROM public.businesses b
    LEFT JOIN public.business_compliance bc ON bc.business_id = b.id
    LEFT JOIN public.business_settings bs ON bs.business_id = b.id
    ORDER BY b.id
  LOOP
    -- Resolve country strictly from business_compliance.jurisdiction then businesses.country.
    -- NEVER silently default to PH.
    v_country := upper(NULLIF(btrim(COALESCE(NULLIF(btrim(v_rec.bc_jurisdiction), ''), v_rec.b_country)), ''));
    IF v_country IS NOT NULL AND v_country !~ '^[A-Z]{2}$' THEN
      -- Handle full country names safely for known values; leave anything ambiguous NULL for manual review.
      v_country := CASE v_country
        WHEN 'PHILIPPINES' THEN 'PH'
        WHEN 'SINGAPORE' THEN 'SG'
        WHEN 'UNITED STATES' THEN 'US'
        WHEN 'UNITED STATES OF AMERICA' THEN 'US'
        WHEN 'USA' THEN 'US'
        ELSE NULL
      END;
    END IF;

    v_currency := upper(NULLIF(btrim(COALESCE(NULLIF(btrim(v_rec.bc_base_currency), ''), v_rec.b_currency)), ''));
    IF v_currency IS NOT NULL AND v_currency !~ '^[A-Z]{3}$' THEN
      v_currency := NULL;
    END IF;

    v_locale := CASE v_country
      WHEN 'PH' THEN 'en-PH'
      WHEN 'SG' THEN 'en-SG'
      WHEN 'US' THEN 'en-US'
      ELSE NULL
    END;

    v_raw_configs := CASE
      WHEN v_rec.bs_extra IS NOT NULL
           AND jsonb_typeof(v_rec.bs_extra->'staff_statutory_configs') = 'object'
        THEN v_rec.bs_extra->'staff_statutory_configs'
      ELSE '{}'::jsonb
    END;

    SELECT count(*)::integer
      INTO v_auto_count
      FROM jsonb_each(v_raw_configs) kv
     WHERE jsonb_typeof(kv.value) = 'object'
       AND lower(COALESCE(kv.value->>'mode', 'off')) = 'auto';

    v_has_missing := (v_country IS NULL);
    IF v_has_missing THEN
      -- Suggest (DO NOT APPLY) a country based on currency or PH TIN pattern.
      v_suggested := CASE
        WHEN v_currency = 'PHP' THEN 'PH'
        WHEN v_currency = 'SGD' THEN 'SG'
        WHEN v_currency = 'USD' THEN 'US'
        WHEN COALESCE(btrim(v_rec.bc_tin), '') ~ '^[0-9]{3}-[0-9]{3}-[0-9]{3}(-[0-9]{3,5})?$' THEN 'PH'
        ELSE NULL
      END;

      IF v_auto_count > 0 THEN
        v_high_priority_count := v_high_priority_count + 1;
      END IF;

      v_missing_country_flags := v_missing_country_flags || jsonb_build_array(
        jsonb_build_object(
          'business_id', v_rec.business_id,
          'priority', CASE WHEN v_auto_count > 0 THEN 'HIGH_PRIORITY' ELSE 'REVIEW' END,
          'reason', CASE
            WHEN v_auto_count > 0 THEN 'Missing country with existing AUTO statutory configs'
            ELSE 'Missing country'
          END,
          'existing_auto_count', v_auto_count,
          'currency_code', v_currency,
          'suggested_country', v_suggested,
          'applied_country', NULL
        )
      );
    END IF;

    SELECT id INTO v_entity_id
      FROM public.legal_entities
     WHERE business_id = v_rec.business_id
       AND is_default = true
     LIMIT 1;

    IF v_entity_id IS NULL THEN
      v_legal_entities_created := v_legal_entities_created + 1;
      IF NOT p_dry THEN
        INSERT INTO public.legal_entities (
          business_id,
          code,
          legal_name,
          country_code,
          currency_code,
          locale,
          is_default,
          created_by_backfill,
          backfill_batch_id
        )
        VALUES (
          v_rec.business_id,
          'DEFAULT',
          COALESCE(NULLIF(btrim(v_rec.bc_legal_name), ''), NULLIF(btrim(v_rec.business_name), ''), 'Default Legal Entity'),
          v_country,
          v_currency,
          v_locale,
          true,
          true,
          v_batch_id
        )
        RETURNING id INTO v_entity_id;
      END IF;
    END IF;

    FOR v_emp IN
      SELECT e.id, e.hire_date
        FROM public.employees e
       WHERE e.business_id = v_rec.business_id
       ORDER BY e.id
    LOOP
      SELECT id INTO v_employment_id
        FROM public.employments
       WHERE employee_id = v_emp.id
         AND is_primary = true
       LIMIT 1;

      IF v_employment_id IS NULL THEN
        v_employments_created := v_employments_created + 1;
        IF NOT p_dry THEN
          INSERT INTO public.employments (
            business_id,
            employee_id,
            legal_entity_id,
            work_country,
            tax_residency,
            pay_frequency,
            hire_date,
            is_primary,
            created_by_backfill,
            backfill_batch_id
          )
          VALUES (
            v_rec.business_id,
            v_emp.id,
            v_entity_id,
            v_country,
            v_country,
            'semi_monthly',
            v_emp.hire_date,
            true,
            true,
            v_batch_id
          )
          RETURNING id INTO v_employment_id;
        END IF;
      END IF;

      -- Check whether payroll_profile already exists (or would be created in dry run)
      IF v_employment_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM public.payroll_profiles WHERE employment_id = v_employment_id
      ) THEN
        v_cfg := CASE
          WHEN jsonb_typeof(v_raw_configs->(v_emp.id::text)) = 'object'
            THEN v_raw_configs->(v_emp.id::text)
          ELSE '{}'::jsonb
        END;

        -- Exact mirror of DEFAULT_STAFF_STATUTORY_CONFIG ('OFF' when absent).
        v_mode := CASE lower(COALESCE(v_cfg->>'mode', 'off'))
          WHEN 'auto' THEN 'AUTO'
          WHEN 'manual' THEN 'MANUAL'
          ELSE 'OFF'
        END;

        v_tax_status := COALESCE(NULLIF(btrim(v_cfg->>'taxStatus'), ''), 'Regular');

        v_flags := jsonb_build_object(
          'includeSss', COALESCE((v_cfg->>'includeSss')::boolean, true),
          'includePhilHealth', COALESCE((v_cfg->>'includePhilHealth')::boolean, true),
          'includePagIbig', COALESCE((v_cfg->>'includePagIbig')::boolean, true),
          'includeWithholdingTax', COALESCE((v_cfg->>'includeWithholdingTax')::boolean, true)
        );

        v_manual := jsonb_build_object(
          'manualSss', CASE WHEN v_cfg ? 'manualSss' THEN v_cfg->'manualSss' ELSE 'null'::jsonb END,
          'manualPhilHealth', CASE WHEN v_cfg ? 'manualPhilHealth' THEN v_cfg->'manualPhilHealth' ELSE 'null'::jsonb END,
          'manualPagIbig', CASE WHEN v_cfg ? 'manualPagIbig' THEN v_cfg->'manualPagIbig' ELSE 'null'::jsonb END,
          'manualWithholdingTax', CASE WHEN v_cfg ? 'manualWithholdingTax' THEN v_cfg->'manualWithholdingTax' ELSE 'null'::jsonb END
        );

        v_labels := jsonb_build_object(
          'allowanceLabel', CASE WHEN v_cfg ? 'allowanceLabel' THEN v_cfg->'allowanceLabel' ELSE 'null'::jsonb END,
          'otherDeductionLabel', CASE WHEN v_cfg ? 'otherDeductionLabel' THEN v_cfg->'otherDeductionLabel' ELSE 'null'::jsonb END
        );

        v_profiles_created := v_profiles_created + 1;
        IF v_mode = 'AUTO' THEN
          v_profiles_auto := v_profiles_auto + 1;
        ELSIF v_mode = 'MANUAL' THEN
          v_profiles_manual := v_profiles_manual + 1;
        ELSE
          v_profiles_off := v_profiles_off + 1;
        END IF;

        IF NOT p_dry THEN
          INSERT INTO public.payroll_profiles (
            business_id,
            employment_id,
            statutory_mode,
            country_pack_version,
            tax_status,
            component_flags,
            manual_overrides,
            labels,
            legacy_source,
            created_by_backfill,
            backfill_batch_id
          )
          VALUES (
            v_rec.business_id,
            v_employment_id,
            v_mode,
            CASE WHEN v_country = 'PH' AND v_mode = 'AUTO' THEN '2025.1' ELSE NULL END,
            v_tax_status,
            v_flags,
            v_manual,
            v_labels,
            'staff_statutory_configs',
            true,
            v_batch_id
          );
        END IF;
      END IF;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'dry_run', p_dry,
    'backfill_batch_id', CASE WHEN p_dry THEN NULL ELSE v_batch_id END,
    'counts', jsonb_build_object(
      'businesses_total', v_businesses_total,
      'legal_entities_to_create', v_legal_entities_created,
      'employees_total', v_employees_total,
      'employments_to_create', v_employments_created,
      'payroll_profiles_to_create', v_profiles_created,
      'profiles_auto', v_profiles_auto,
      'profiles_manual', v_profiles_manual,
      'profiles_off', v_profiles_off,
      'legacy_payroll_rows_marked', v_legacy_payroll_count,
      'missing_country_businesses', jsonb_array_length(v_missing_country_flags),
      'high_priority_manual_review', v_high_priority_count
    ),
    'manual_review_flags', v_missing_country_flags
  );
END;
$$;

-- Strictly restrict execution to service_role only (no tenant access).
REVOKE ALL ON FUNCTION public.payroll_backfill_run(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.payroll_backfill_run(boolean) TO service_role;

COMMENT ON FUNCTION public.payroll_backfill_run(boolean) IS
  'Service-role-only idempotent backfill for multi-country payroll tables. Never executes at migration time. Pass true for dry-run report (no writes, flags missing-country businesses including HIGH_PRIORITY when AUTO configs exist).';

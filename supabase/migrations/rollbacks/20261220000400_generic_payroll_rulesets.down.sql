-- ============================================================================
-- Rollback for 20261220000400_generic_payroll_rulesets.sql
-- Restores 20261220000100 statutory_rulesets schema, constraint, and RLS.
-- IMPORTANT: Restore policies BEFORE dropping the status column (Postgres
-- refuses to drop a column referenced by an active RLS policy).
-- ============================================================================

-- 1. Restore 000100 RLS policies FIRST (removes dependency on status column)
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

-- 2. Drop Phase 5 triggers, functions, and index
DROP TRIGGER IF EXISTS trg_audit_statutory_rulesets ON public.statutory_rulesets;
DROP FUNCTION IF EXISTS public.audit_statutory_rulesets_safe();

DROP TRIGGER IF EXISTS trg_guard_statutory_ruleset_lifecycle ON public.statutory_rulesets;
DROP FUNCTION IF EXISTS public.guard_statutory_ruleset_lifecycle();

DROP FUNCTION IF EXISTS public.has_finalized_payslips_in_range(uuid, uuid, uuid, text, date, date);

DROP INDEX IF EXISTS public.statutory_rulesets_scope_status_idx;

-- 3. Drop exclusion constraint & convert generated is_active back to regular boolean
ALTER TABLE public.statutory_rulesets
  DROP CONSTRAINT IF EXISTS statutory_rulesets_no_overlap_excl;

ALTER TABLE public.statutory_rulesets
  DROP CONSTRAINT IF EXISTS statutory_rulesets_generic_entity_scope_chk;

ALTER TABLE public.statutory_rulesets
  DROP CONSTRAINT IF EXISTS statutory_rulesets_payload_size_chk;

-- Preserve active state into a temporary column, then restore writable boolean is_active
ALTER TABLE public.statutory_rulesets
  ADD COLUMN IF NOT EXISTS is_active_restore boolean;

UPDATE public.statutory_rulesets
SET is_active_restore = (status = 'active');

ALTER TABLE public.statutory_rulesets
  DROP COLUMN IF EXISTS is_active;

ALTER TABLE public.statutory_rulesets
  RENAME COLUMN is_active_restore TO is_active;

ALTER TABLE public.statutory_rulesets
  ALTER COLUMN is_active SET NOT NULL;

ALTER TABLE public.statutory_rulesets
  ALTER COLUMN is_active SET DEFAULT true;

-- 4. Drop lifecycle metadata columns and status column
ALTER TABLE public.statutory_rulesets
  DROP CONSTRAINT IF EXISTS statutory_rulesets_status_chk;

ALTER TABLE public.statutory_rulesets
  DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS activated_at,
  DROP COLUMN IF EXISTS activated_by,
  DROP COLUMN IF EXISTS retired_at,
  DROP COLUMN IF EXISTS retired_by;

-- 5. Rebuild 000100 btree_gist exclusion constraint WHERE (is_active = true)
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

COMMENT ON TABLE public.statutory_rulesets IS
  'Versioned statutory contribution/tax tables (global when business_id IS NULL) and tenant/entity Generic fallback rules. Selection rule: match active row using the pay period''s period_end date (effective_from <= period_end AND (effective_to IS NULL OR period_end <= effective_to)).';

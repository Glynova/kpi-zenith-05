-- ============================================================================
-- Multi-Country Payroll Refactor — Phase 5: Generic Fallback Payroll Rulesets
-- Forward migration (DO NOT edit 20261220000100 / 20261220000200 / 20261220000300)
--
-- Changes:
--   1. Add statutory_rulesets.status ('draft' | 'active' | 'retired'),
--      backfill from is_active (true -> 'active', false -> 'retired'; PH_STATUTORY stays 'active').
--   2. Convert is_active into a stored generated column derived from status.
--   3. Rebuild btree_gist exclusion constraint strictly WHERE (status = 'active')
--      so drafts may overlap while active ranges remain mutually exclusive (global PH protected).
--   4. Add activated_at/activated_by, retired_at/retired_by, and 64 KB payload CHECK.
--   5. Enforce lifecycle state machine, immutability, GENERIC legal_entity_id scope,
--      authenticated draft-only INSERT, and finalized-payslip guards via trigger.
--   6. Add explicit-column PII-free audit trigger (NEVER logs data_json).
--   7. Tighten RLS: drafts hidden from non-admins; writes owner/admin only (drop accountant).
-- ============================================================================

-- 1. Add status column & backfill from existing is_active
ALTER TABLE public.statutory_rulesets
  ADD COLUMN IF NOT EXISTS status text;

UPDATE public.statutory_rulesets
SET status = CASE WHEN is_active THEN 'active' ELSE 'retired' END
WHERE status IS NULL;

ALTER TABLE public.statutory_rulesets
  ALTER COLUMN status SET NOT NULL;

ALTER TABLE public.statutory_rulesets
  ALTER COLUMN status SET DEFAULT 'draft';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'statutory_rulesets_status_chk'
  ) THEN
    ALTER TABLE public.statutory_rulesets
      ADD CONSTRAINT statutory_rulesets_status_chk
      CHECK (status IN ('draft', 'active', 'retired'));
  END IF;
END $$;

-- 2. Drop old overlap exclusion constraint before replacing is_active
ALTER TABLE public.statutory_rulesets
  DROP CONSTRAINT IF EXISTS statutory_rulesets_no_overlap_excl;

-- Replace is_active with stored generated column derived from status
ALTER TABLE public.statutory_rulesets
  DROP COLUMN IF EXISTS is_active;

ALTER TABLE public.statutory_rulesets
  ADD COLUMN is_active boolean
  GENERATED ALWAYS AS (status = 'active') STORED;

-- 3. Rebuild btree_gist exclusion constraint strictly WHERE (status = 'active')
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
      WHERE (status = 'active');
  END IF;
END $$;

-- 4. Lifecycle metadata columns & payload size / scope constraints
ALTER TABLE public.statutory_rulesets
  ADD COLUMN IF NOT EXISTS activated_at timestamptz,
  ADD COLUMN IF NOT EXISTS activated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS retired_at timestamptz,
  ADD COLUMN IF NOT EXISTS retired_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'statutory_rulesets_payload_size_chk'
  ) THEN
    ALTER TABLE public.statutory_rulesets
      ADD CONSTRAINT statutory_rulesets_payload_size_chk
      CHECK (octet_length(data_json::text) <= 65536);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'statutory_rulesets_generic_entity_scope_chk'
  ) THEN
    ALTER TABLE public.statutory_rulesets
      ADD CONSTRAINT statutory_rulesets_generic_entity_scope_chk
      CHECK (
        code <> 'GENERIC'
        OR (business_id IS NOT NULL AND legal_entity_id IS NOT NULL)
      );
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS statutory_rulesets_scope_status_idx
  ON public.statutory_rulesets (business_id, legal_entity_id, country_code, code, status, effective_from DESC);

-- Ensure payslip_lines.ruleset_id FK remains ON DELETE RESTRICT (confdeltype = 'r')
DO $$
DECLARE
  v_confdeltype "char";
BEGIN
  SELECT c.confdeltype
    INTO v_confdeltype
  FROM pg_constraint c
  WHERE c.conrelid = 'public.payslip_lines'::regclass
    AND c.confrelid = 'public.statutory_rulesets'::regclass
    AND c.contype = 'f'
  LIMIT 1;

  IF v_confdeltype IS NOT NULL AND v_confdeltype <> 'r' THEN
    RAISE EXCEPTION 'Expected payslip_lines.ruleset_id FK to be ON DELETE RESTRICT (got %)', v_confdeltype;
  END IF;
END $$;

-- 5. Helper checking whether finalized payslip_lines overlap a ruleset effective range
CREATE OR REPLACE FUNCTION public.has_finalized_payslips_in_range(
  _ruleset_id uuid,
  _business_id uuid,
  _legal_entity_id uuid,
  _country_code text,
  _effective_from date,
  _effective_to date
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.payslip_lines pl
    JOIN public.payroll p ON p.id = pl.payroll_id
    LEFT JOIN public.statutory_rulesets sr ON sr.id = pl.ruleset_id
    LEFT JOIN public.employments e ON e.id = COALESCE(pl.employment_id, p.employment_id)
    WHERE pl.is_finalized = true
      AND (
        -- Any finalized line directly referencing this ruleset row
        pl.ruleset_id = _ruleset_id
        OR (
          -- Any finalized line in the same scope whose pay period_end falls inside the range
          (_business_id IS NULL OR pl.business_id = _business_id)
          AND (
            _legal_entity_id IS NULL
            OR COALESCE(p.legal_entity_id, e.legal_entity_id) = _legal_entity_id
            OR EXISTS (
              SELECT 1
              FROM public.employments emp
              WHERE emp.business_id = pl.business_id
                AND emp.employee_id = p.employee_id
                AND emp.legal_entity_id = _legal_entity_id
            )
          )
          AND (sr.country_code = _country_code OR sr.id IS NULL)
          AND p.period_end >= _effective_from
          AND (_effective_to IS NULL OR p.period_end <= _effective_to)
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.has_finalized_payslips_in_range(uuid, uuid, uuid, text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_finalized_payslips_in_range(uuid, uuid, uuid, text, date, date) TO authenticated, service_role;

-- 6. Lifecycle, immutability & finalized-payslip guard trigger
CREATE OR REPLACE FUNCTION public.guard_statutory_ruleset_lifecycle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_effective_role text := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), current_user);
  v_has_finalized_after boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_effective_role = 'authenticated' AND NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'Authenticated inserts into statutory_rulesets must start with status = ''draft''';
    END IF;
    IF NEW.code = 'GENERIC' AND (NEW.business_id IS NULL OR NEW.legal_entity_id IS NULL) THEN
      RAISE EXCEPTION 'GENERIC statutory rulesets require both business_id and legal_entity_id';
    END IF;
    IF NEW.status = 'active' THEN
      NEW.activated_at := COALESCE(NEW.activated_at, now());
      NEW.activated_by := COALESCE(NEW.activated_by, auth.uid());
    ELSIF NEW.status = 'retired' THEN
      NEW.retired_at := COALESCE(NEW.retired_at, now());
      NEW.retired_by := COALESCE(NEW.retired_by, auth.uid());
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft statutory rulesets may be deleted (current status: %)', OLD.status;
    END IF;
    IF EXISTS (SELECT 1 FROM public.payslip_lines pl WHERE pl.ruleset_id = OLD.id) THEN
      RAISE EXCEPTION 'Cannot delete statutory ruleset referenced by payslip_lines';
    END IF;
    RETURN OLD;
  END IF;

  -- TG_OP = 'UPDATE'
  IF OLD.status = 'retired' THEN
    RAISE EXCEPTION 'Retired statutory rulesets are terminal and cannot be modified';
  END IF;

  IF OLD.status = 'draft' THEN
    IF NEW.status NOT IN ('draft', 'active') THEN
      RAISE EXCEPTION 'Illegal statutory ruleset transition: % -> %', OLD.status, NEW.status;
    END IF;
    IF NEW.code = 'GENERIC' AND (NEW.business_id IS NULL OR NEW.legal_entity_id IS NULL) THEN
      RAISE EXCEPTION 'GENERIC statutory rulesets require both business_id and legal_entity_id';
    END IF;
    IF NEW.status = 'active' THEN
      IF public.has_finalized_payslips_in_range(
        NEW.id,
        NEW.business_id,
        NEW.legal_entity_id,
        NEW.country_code,
        NEW.effective_from,
        NEW.effective_to
      ) THEN
        RAISE EXCEPTION 'Cannot activate ruleset covering a period with finalized payslip_lines';
      END IF;
      NEW.activated_at := COALESCE(NEW.activated_at, now());
      NEW.activated_by := COALESCE(NEW.activated_by, auth.uid());
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- OLD.status = 'active'
  IF NEW.status NOT IN ('active', 'retired') THEN
    RAISE EXCEPTION 'Illegal statutory ruleset transition: % -> %', OLD.status, NEW.status;
  END IF;

  IF NEW.data_json IS DISTINCT FROM OLD.data_json
     OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
     OR NEW.country_code IS DISTINCT FROM OLD.country_code
     OR NEW.code IS DISTINCT FROM OLD.code
     OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.legal_entity_id IS DISTINCT FROM OLD.legal_entity_id THEN
    RAISE EXCEPTION 'Active statutory ruleset definition and scope columns are immutable';
  END IF;

  IF NEW.status = 'active' THEN
    -- Only permitted edit on an active row is closing an open effective_to
    IF OLD.effective_to IS NOT NULL AND NEW.effective_to IS DISTINCT FROM OLD.effective_to THEN
      RAISE EXCEPTION 'Closed effective_to on an active statutory ruleset cannot be changed';
    END IF;
    IF OLD.effective_to IS NULL AND NEW.effective_to IS NOT NULL THEN
      IF NEW.effective_to < OLD.effective_from THEN
        RAISE EXCEPTION 'effective_to (%) cannot be earlier than effective_from (%)', NEW.effective_to, OLD.effective_from;
      END IF;
      SELECT EXISTS (
        SELECT 1
        FROM public.payslip_lines pl
        JOIN public.payroll p ON p.id = pl.payroll_id
        WHERE pl.is_finalized = true
          AND pl.ruleset_id = OLD.id
          AND p.period_end > NEW.effective_to
      ) INTO v_has_finalized_after;

      IF v_has_finalized_after THEN
        RAISE EXCEPTION 'Cannot close effective_to before a finalized payslip period_end referencing this ruleset';
      END IF;
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  -- Transition active -> retired
  IF NEW.effective_to IS DISTINCT FROM OLD.effective_to THEN
    IF OLD.effective_to IS NOT NULL THEN
      RAISE EXCEPTION 'Closed effective_to on an active statutory ruleset cannot be changed when retiring';
    END IF;
    IF NEW.effective_to IS NOT NULL AND NEW.effective_to < OLD.effective_from THEN
      RAISE EXCEPTION 'effective_to (%) cannot be earlier than effective_from (%)', NEW.effective_to, OLD.effective_from;
    END IF;
  END IF;

  IF public.has_finalized_payslips_in_range(
    OLD.id,
    OLD.business_id,
    OLD.legal_entity_id,
    OLD.country_code,
    OLD.effective_from,
    OLD.effective_to
  ) THEN
    RAISE EXCEPTION 'Cannot retire ruleset covering a period with finalized payslip_lines';
  END IF;

  NEW.retired_at := COALESCE(NEW.retired_at, now());
  NEW.retired_by := COALESCE(NEW.retired_by, auth.uid());
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_statutory_ruleset_lifecycle ON public.statutory_rulesets;
CREATE TRIGGER trg_guard_statutory_ruleset_lifecycle
  BEFORE INSERT OR UPDATE OR DELETE ON public.statutory_rulesets
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_statutory_ruleset_lifecycle();

-- 7. Explicit-column PII-free audit trigger (NEVER logs data_json)
CREATE OR REPLACE FUNCTION public.audit_statutory_rulesets_safe()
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
      'business_id', OLD.business_id,
      'legal_entity_id', OLD.legal_entity_id,
      'country_code', OLD.country_code,
      'code', OLD.code,
      'version', OLD.version,
      'status', OLD.status,
      'effective_from', OLD.effective_from,
      'effective_to', OLD.effective_to,
      'activated_at', OLD.activated_at,
      'activated_by', OLD.activated_by,
      'retired_at', OLD.retired_at,
      'retired_by', OLD.retired_by,
      'payload_bytes', octet_length(OLD.data_json::text)
    );
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new := jsonb_build_object(
      'business_id', NEW.business_id,
      'legal_entity_id', NEW.legal_entity_id,
      'country_code', NEW.country_code,
      'code', NEW.code,
      'version', NEW.version,
      'status', NEW.status,
      'effective_from', NEW.effective_from,
      'effective_to', NEW.effective_to,
      'activated_at', NEW.activated_at,
      'activated_by', NEW.activated_by,
      'retired_at', NEW.retired_at,
      'retired_by', NEW.retired_by,
      'payload_bytes', octet_length(NEW.data_json::text)
    );
  END IF;

  v_biz := COALESCE(NEW.business_id, OLD.business_id);
  v_rec := COALESCE(NEW.id, OLD.id)::text;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, old_value, new_value)
  VALUES (v_biz, auth.uid(), 'statutory_ruleset_' || lower(TG_OP), 'payroll', v_rec, v_old, v_new);

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_statutory_rulesets ON public.statutory_rulesets;
CREATE TRIGGER trg_audit_statutory_rulesets
  AFTER INSERT OR UPDATE OR DELETE ON public.statutory_rulesets
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_statutory_rulesets_safe();

-- 8. Tightened Row-Level Security (drafts visible only to owner/admin; writes owner/admin only)
DROP POLICY IF EXISTS statutory_rulesets_select ON public.statutory_rulesets;
CREATE POLICY statutory_rulesets_select ON public.statutory_rulesets
  FOR SELECT TO authenticated
  USING (
    business_id IS NULL
    OR (
      public.is_business_member(business_id)
      AND (
        status IN ('active', 'retired')
        OR public.business_role(business_id)::text IN ('owner', 'admin')
      )
    )
  );

DROP POLICY IF EXISTS statutory_rulesets_write ON public.statutory_rulesets;
CREATE POLICY statutory_rulesets_write ON public.statutory_rulesets
  FOR ALL TO authenticated
  USING (
    business_id IS NOT NULL
    AND public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin')
  )
  WITH CHECK (
    business_id IS NOT NULL
    AND public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin')
  );

COMMENT ON TABLE public.statutory_rulesets IS
  'Versioned statutory contribution/tax tables (global when business_id IS NULL) and entity-scoped GENERIC fallback rules. Lifecycle status: draft -> active -> retired (only draft may be deleted). Active rulesets are selected by period_end (effective_from <= period_end AND (effective_to IS NULL OR period_end <= effective_to)).';

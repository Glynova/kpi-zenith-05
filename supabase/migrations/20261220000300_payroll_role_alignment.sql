-- Forward migration: Phase 4 role alignment
-- Do NOT edit 20261220000100 or 20261220000200.
--
-- Aligns:
-- 1. public.log_gov_id_reveal: restrict to owner, admin, hr only (matching
--    public.employee_government_ids RLS, server functions, and UI). Drops
--    'manager' and can_manage_sensitive(_business_id).
-- 2. public.legal_entities write policy: restrict to owner and admin only
--    (matching settings.tsx and confirmLegalEntityCountry server function).
--    Drops can_manage_sensitive(business_id).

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
  IF public.business_role(_business_id)::text NOT IN ('owner', 'admin', 'hr') THEN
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

DROP POLICY IF EXISTS legal_entities_write ON public.legal_entities;
CREATE POLICY legal_entities_write ON public.legal_entities
  FOR ALL TO authenticated
  USING (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin')
  )
  WITH CHECK (
    public.is_business_member(business_id)
    AND public.business_role(business_id)::text IN ('owner', 'admin')
  );

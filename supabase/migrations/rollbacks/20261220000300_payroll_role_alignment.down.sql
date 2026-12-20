-- Rollback for 20261220000300_payroll_role_alignment.sql
-- Restores public.log_gov_id_reveal and legal_entities_write policy to their
-- 20261220000100_multi_country_payroll_schema.sql definitions.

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

-- Dedicated staff email + PIN authentication support:
-- 1) Persistent per-email rate limiting table (service_role only)
-- 2) Server-side bcrypt verification across active employees and active businesses

ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';

CREATE TABLE IF NOT EXISTS public.staff_email_login_attempts (
  email_hash text PRIMARY KEY,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.staff_email_login_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.staff_email_login_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.staff_email_login_attempts TO service_role;

CREATE OR REPLACE FUNCTION public.verify_staff_email_pin_login(
  _email text,
  _pin text
)
RETURNS TABLE (
  employee_id uuid,
  business_id uuid,
  business_name text,
  business_type text,
  full_name text,
  "position" text,
  user_id uuid,
  member_role text,
  member_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_clean_email text := NULLIF(lower(btrim(COALESCE(_email, ''))), '');
  v_clean_pin text := NULLIF(btrim(COALESCE(_pin, '')), '');
BEGIN
  IF v_clean_email IS NULL OR v_clean_pin IS NULL OR v_clean_pin !~ '^[0-9]{4,6}$' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT DISTINCT ON (b.id)
    e.id AS employee_id,
    b.id AS business_id,
    b.name::text AS business_name,
    b.type::text AS business_type,
    e.full_name::text AS full_name,
    COALESCE(e.position, 'Cashier')::text AS "position",
    e.user_id,
    ub.role::text AS member_role,
    ub.status::text AS member_status
  FROM public.employees e
  JOIN public.businesses b
    ON b.id = e.business_id
  JOIN public.staff_pin_credentials c
    ON c.employee_id = e.id
   AND c.business_id = e.business_id
  LEFT JOIN public.business_settings bs
    ON bs.business_id = b.id
  LEFT JOIN public.user_businesses ub
    ON ub.business_id = e.business_id
   AND ub.user_id = e.user_id
  WHERE lower(btrim(COALESCE(e.email, ''))) = v_clean_email
    AND e.status = 'active'
    AND COALESCE(b.status, 'active') <> 'deactivated'
    AND bs.extra->'deactivation_snapshot' IS NULL
    AND c.pin_hash = extensions.crypt(v_clean_pin, c.pin_hash)
  ORDER BY b.id, e.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_staff_email_pin_login(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_staff_email_pin_login(text, text) TO service_role;

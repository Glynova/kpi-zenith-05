-- Admin Portal Team Oversight: tiered admin roles (superadmin, operations, readonly)
-- and single-use hashed email invitations.

ALTER TABLE public.platform_admins
  ALTER COLUMN role SET DEFAULT 'operations';

ALTER TABLE public.platform_admins
  DROP CONSTRAINT IF EXISTS platform_admins_role_check;

ALTER TABLE public.platform_admins
  ADD CONSTRAINT platform_admins_role_check
  CHECK (role IN ('superadmin', 'operations', 'readonly', 'admin'));

-- Ensure existing environments without an explicit superadmin promote active legacy admins
-- so the initial platform owner is never locked out of Admin Team management.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.platform_admins
    WHERE role = 'superadmin' AND status = 'active'
  ) THEN
    UPDATE public.platform_admins
    SET role = 'superadmin', updated_at = now()
    WHERE role = 'admin' AND status = 'active';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.platform_admin_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN pa.role = 'superadmin' THEN 'superadmin'
    WHEN pa.role IN ('operations', 'admin') THEN 'operations'
    ELSE 'readonly'
  END
  FROM public.platform_admins pa
  WHERE pa.user_id = auth.uid()
    AND pa.status = 'active'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.platform_admin_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_admin_role() TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.platform_admin_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  full_name text,
  role text NOT NULL CHECK (role IN ('superadmin', 'operations', 'readonly')),
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz NOT NULL,
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platform_admin_invites_email_status_idx
  ON public.platform_admin_invites (lower(email), status);

CREATE INDEX IF NOT EXISTS platform_admin_invites_expires_idx
  ON public.platform_admin_invites (expires_at);

DROP TRIGGER IF EXISTS set_platform_admin_invites_updated_at ON public.platform_admin_invites;
CREATE TRIGGER set_platform_admin_invites_updated_at
  BEFORE UPDATE ON public.platform_admin_invites
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

GRANT SELECT ON public.platform_admin_invites TO authenticated;
GRANT ALL ON public.platform_admin_invites TO service_role;

ALTER TABLE public.platform_admin_invites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Platform admins read admin invites" ON public.platform_admin_invites;
CREATE POLICY "Platform admins read admin invites"
  ON public.platform_admin_invites FOR SELECT TO authenticated
  USING (public.is_platform_admin());

-- ============================================================================
-- Daraven Admin Portal Foundation — Idempotent Setup & Repair Bundle
-- ============================================================================
-- Run this script in Supabase SQL Editor for project `pjbnnblwmwnijfhgqyeq`
-- to install or repair:
--   1. public.platform_admins (active platform admin roles & status)
--   2. public.platform_admin_allowlist (seeded with joseabad514@gmail.com)
--   3. public.platform_admin_audit (admin sign-in & action audit trail)
--   4. public.platform_admin_invites (staff invitation workflow with hashed tokens)
--   5. public.platform_settings (platform-level configuration & safe fallbacks)
--   6. public.demo_requests (marketing demo intake)
--   7. public.manual_payment_requests (manual GCash payment verification)
--   8. public.is_platform_admin(uuid) helper RPC
--   9. Auto-provisioning trigger on auth.users for allowlisted superadmins
--  10. Row-level security policies & grants (fail-closed)
--  11. PostgREST schema cache reload (`NOTIFY pgrst, 'reload schema'`)
--
-- Safe to run multiple times on fresh or partially migrated databases.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Shared updated_at trigger helper (does not overwrite existing set_updated_at)
CREATE OR REPLACE FUNCTION public.admin_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 1. Platform admins (one row per admin user)
CREATE TABLE IF NOT EXISTS public.platform_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'operations'
    CHECK (role IN ('superadmin', 'operations', 'readonly', 'admin', 'support', 'billing')),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_admins
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'operations',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_platform_admins_status
  ON public.platform_admins (status);

DROP TRIGGER IF EXISTS platform_admins_touch_updated_at ON public.platform_admins;
CREATE TRIGGER platform_admins_touch_updated_at
  BEFORE UPDATE ON public.platform_admins
  FOR EACH ROW EXECUTE FUNCTION public.admin_touch_updated_at();

-- Helper RPC used by RLS policies and server checks
CREATE OR REPLACE FUNCTION public.is_platform_admin(_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE pa.user_id = COALESCE(_user_id, auth.uid())
      AND pa.status = 'active'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_platform_admin(uuid) TO authenticated, service_role;

-- 2. Platform admin email allowlist (service-role only)
CREATE TABLE IF NOT EXISTS public.platform_admin_allowlist (
  email text PRIMARY KEY,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_admin_allowlist
  ADD COLUMN IF NOT EXISTS note text,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

-- Seed owner superadmin allowlist entry (idempotent)
INSERT INTO public.platform_admin_allowlist (email, note)
VALUES ('joseabad514@gmail.com', 'Primary Daraven platform superadmin')
ON CONFLICT (email) DO NOTHING;

-- 3. Platform admin audit trail
CREATE TABLE IF NOT EXISTS public.platform_admin_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  email text,
  action text NOT NULL,
  success boolean NOT NULL DEFAULT false,
  detail jsonb,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_admin_audit
  ADD COLUMN IF NOT EXISTS user_id uuid,
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS action text,
  ADD COLUMN IF NOT EXISTS success boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS detail jsonb,
  ADD COLUMN IF NOT EXISTS ip_address text,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_platform_admin_audit_created_at
  ON public.platform_admin_audit (created_at DESC);

-- 4. Platform admin invites (hashed tokens only)
CREATE TABLE IF NOT EXISTS public.platform_admin_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  full_name text,
  role text NOT NULL DEFAULT 'operations'
    CHECK (role IN ('superadmin', 'operations', 'readonly')),
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz NOT NULL,
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_admin_invites
  ADD COLUMN IF NOT EXISTS full_name text,
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'operations',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  ADD COLUMN IF NOT EXISTS invited_by uuid,
  ADD COLUMN IF NOT EXISTS accepted_by uuid,
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_platform_admin_invites_email_status
  ON public.platform_admin_invites (lower(email), status);

DROP TRIGGER IF EXISTS platform_admin_invites_touch_updated_at ON public.platform_admin_invites;
CREATE TRIGGER platform_admin_invites_touch_updated_at
  BEFORE UPDATE ON public.platform_admin_invites
  FOR EACH ROW EXECUTE FUNCTION public.admin_touch_updated_at();

-- 5. Platform settings (server-side configuration key-value store)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS value jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_by uuid,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DROP TRIGGER IF EXISTS platform_settings_touch_updated_at ON public.platform_settings;
CREATE TRIGGER platform_settings_touch_updated_at
  BEFORE UPDATE ON public.platform_settings
  FOR EACH ROW EXECUTE FUNCTION public.admin_touch_updated_at();

-- 6. Demo requests
CREATE TABLE IF NOT EXISTS public.demo_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  source_page text NOT NULL DEFAULT 'unknown',
  selected_plan_slug text,
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'contacted', 'scheduled', 'closed', 'archived')),
  notes text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_demo_requests_created_at
  ON public.demo_requests (created_at DESC);

DROP TRIGGER IF EXISTS demo_requests_touch_updated_at ON public.demo_requests;
CREATE TRIGGER demo_requests_touch_updated_at
  BEFORE UPDATE ON public.demo_requests
  FOR EACH ROW EXECUTE FUNCTION public.admin_touch_updated_at();

-- 7. Manual payment requests (GCash verification queue)
CREATE TABLE IF NOT EXISTS public.manual_payment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  submitted_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  plan_slug text NOT NULL DEFAULT 'all_access_promo_php',
  amount_php numeric NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'PHP',
  term_months integer NOT NULL DEFAULT 1,
  reference_number text NOT NULL,
  receipt_path text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  rejection_reason text,
  reviewed_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  activated_period_start timestamptz,
  activated_period_end timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF to_regclass('public.businesses') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM pg_constraint
       WHERE conname = 'manual_payment_requests_business_id_fkey'
     ) THEN
    ALTER TABLE public.manual_payment_requests
      ADD CONSTRAINT manual_payment_requests_business_id_fkey
      FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_manual_payment_requests_status_created
  ON public.manual_payment_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_manual_payment_requests_business_id
  ON public.manual_payment_requests (business_id);

DROP TRIGGER IF EXISTS manual_payment_requests_touch_updated_at ON public.manual_payment_requests;
CREATE TRIGGER manual_payment_requests_touch_updated_at
  BEFORE UPDATE ON public.manual_payment_requests
  FOR EACH ROW EXECUTE FUNCTION public.admin_touch_updated_at();

-- 8. Row-Level Security & Grants (strict fail-closed)
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admin_allowlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admin_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admin_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demo_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_payment_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.platform_admin_allowlist FROM anon, authenticated;
REVOKE ALL ON public.platform_admin_invites FROM anon, authenticated;
REVOKE ALL ON public.platform_settings FROM anon, authenticated;
REVOKE ALL ON public.platform_admins FROM anon;
REVOKE ALL ON public.platform_admin_audit FROM anon;
REVOKE ALL ON public.demo_requests FROM anon;
REVOKE ALL ON public.manual_payment_requests FROM anon;

GRANT SELECT ON public.platform_admins TO authenticated;
GRANT SELECT ON public.platform_admin_audit TO authenticated;
GRANT SELECT, UPDATE ON public.demo_requests TO authenticated;
GRANT SELECT, UPDATE ON public.manual_payment_requests TO authenticated;

GRANT ALL ON public.platform_admins TO service_role;
GRANT ALL ON public.platform_admin_allowlist TO service_role;
GRANT ALL ON public.platform_admin_audit TO service_role;
GRANT ALL ON public.platform_admin_invites TO service_role;
GRANT ALL ON public.platform_settings TO service_role;
GRANT ALL ON public.demo_requests TO service_role;
GRANT ALL ON public.manual_payment_requests TO service_role;

DROP POLICY IF EXISTS "users read own platform admin row" ON public.platform_admins;
CREATE POLICY "users read own platform admin row" ON public.platform_admins
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS "platform admins read audit" ON public.platform_admin_audit;
CREATE POLICY "platform admins read audit" ON public.platform_admin_audit
  FOR SELECT TO authenticated
  USING (public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS "platform admins read demo requests" ON public.demo_requests;
CREATE POLICY "platform admins read demo requests" ON public.demo_requests
  FOR SELECT TO authenticated
  USING (public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS "platform admins update demo requests" ON public.demo_requests;
CREATE POLICY "platform admins update demo requests" ON public.demo_requests
  FOR UPDATE TO authenticated
  USING (public.is_platform_admin(auth.uid()))
  WITH CHECK (public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS "platform admins read manual payments" ON public.manual_payment_requests;
CREATE POLICY "platform admins read manual payments" ON public.manual_payment_requests
  FOR SELECT TO authenticated
  USING (public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS "platform admins update manual payments" ON public.manual_payment_requests;
CREATE POLICY "platform admins update manual payments" ON public.manual_payment_requests
  FOR UPDATE TO authenticated
  USING (public.is_platform_admin(auth.uid()))
  WITH CHECK (public.is_platform_admin(auth.uid()));

-- 9. Auto-provision allowlisted platform superadmins (matches migration 0044)
CREATE OR REPLACE FUNCTION public.provision_allowlisted_platform_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.platform_admin_allowlist a WHERE lower(a.email) = lower(NEW.email)
  ) THEN
    INSERT INTO public.platform_admins (user_id, role, status)
    VALUES (NEW.id, 'superadmin', 'active')
    ON CONFLICT (user_id) DO UPDATE SET status = 'active', role = 'superadmin';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_provision_platform_admin ON auth.users;
CREATE TRIGGER on_auth_user_provision_platform_admin
  AFTER INSERT OR UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.provision_allowlisted_platform_admin();

-- Backfill: clean orphaned admin rows and immediately provision joseabad514@gmail.com
-- (and any other allowlisted email already present in auth.users)
DELETE FROM public.platform_admins pa
WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = pa.user_id);

INSERT INTO public.platform_admins (user_id, role, status)
SELECT u.id, 'superadmin', 'active'
FROM auth.users u
JOIN public.platform_admin_allowlist a ON lower(a.email) = lower(u.email)
ON CONFLICT (user_id) DO UPDATE SET status = 'active', role = 'superadmin';

-- 10. Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- Daraven Admin Portal Foundation — Idempotent Setup & Repair Bundle
-- ============================================================================
-- Run this script in Supabase SQL Editor for project `pjbnnblwmwnijfhgqyeq`
-- to install or repair:
--   1. public.platform_admins (active platform admin roles & status)
--   2. public.platform_admin_allowlist (empty by default — old superadmin excluded)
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
-- NOTE: Old superadmin seed intentionally excluded during migration.
-- Uncomment and set your NEW superadmin email after account creation:
-- INSERT INTO public.platform_admin_allowlist (email, note)
-- VALUES ('you@yourdomain.com', 'Primary Daraven platform superadmin')
-- ON CONFLICT (email) DO NOTHING;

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

-- Backfill: clean orphaned admin rows and auto-provision any allowlisted accounts already in auth.users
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


-- ============================================================================
-- Daraven Compliance Financial Foundation — Idempotent Repair Bundle
-- ============================================================================
-- Run this script in Supabase SQL Editor for project `pjbnnblwmwnijfhgqyeq`
-- to install or repair:
--   1. public.business_compliance (including all current receipt/BIR columns)
--   2. public.tax_transactions
--   3. public.withholding_certificates
--   4. public.z_readings
--   5. Compliance numbering, snapshot, void, AR aging, and audit functions
--   6. Latest fixes from migrations 0026, 0027, 0029, and 0033
--   7. PostgREST schema cache reload (`NOTIFY pgrst, 'reload schema'`)
--
-- Safe to run multiple times on fresh or partially migrated databases.
-- ============================================================================

-- 1. Business compliance (1:1 with public.businesses)
CREATE TABLE IF NOT EXISTS public.business_compliance (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  jurisdiction text NOT NULL DEFAULT 'PH',
  legal_name text,
  trade_name text,
  tin text,
  tin_branch_code text,
  rdo_code text,
  business_address text,
  invoice_title text NOT NULL DEFAULT 'SALES INVOICE',
  pos_accreditation_no text,
  pos_ptu_no text,
  machine_id_no text,
  pos_serial_no text,
  acknowledgement_certificate_no text,
  acknowledgement_certificate_date text,
  statutory_discount_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_vat_registered boolean NOT NULL DEFAULT false,
  vat_registration_type text NOT NULL DEFAULT 'non_vat'
    CHECK (vat_registration_type IN ('non_vat', 'vat', 'vat_exempt')),
  base_currency text NOT NULL DEFAULT 'PHP',
  timezone text NOT NULL DEFAULT 'Asia/Manila',
  last_grand_total numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Ensure columns added after migration 0025 exist on older installs
ALTER TABLE public.business_compliance
  ADD COLUMN IF NOT EXISTS jurisdiction text NOT NULL DEFAULT 'PH',
  ADD COLUMN IF NOT EXISTS legal_name text,
  ADD COLUMN IF NOT EXISTS trade_name text,
  ADD COLUMN IF NOT EXISTS tin text,
  ADD COLUMN IF NOT EXISTS tin_branch_code text,
  ADD COLUMN IF NOT EXISTS rdo_code text,
  ADD COLUMN IF NOT EXISTS business_address text,
  ADD COLUMN IF NOT EXISTS invoice_title text NOT NULL DEFAULT 'SALES INVOICE',
  ADD COLUMN IF NOT EXISTS pos_accreditation_no text,
  ADD COLUMN IF NOT EXISTS pos_ptu_no text,
  ADD COLUMN IF NOT EXISTS machine_id_no text,
  ADD COLUMN IF NOT EXISTS pos_serial_no text,
  ADD COLUMN IF NOT EXISTS acknowledgement_certificate_no text,
  ADD COLUMN IF NOT EXISTS acknowledgement_certificate_date text,
  ADD COLUMN IF NOT EXISTS statutory_discount_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS is_vat_registered boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS vat_registration_type text NOT NULL DEFAULT 'non_vat',
  ADD COLUMN IF NOT EXISTS base_currency text NOT NULL DEFAULT 'PHP',
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'Asia/Manila',
  ADD COLUMN IF NOT EXISTS last_grand_total numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

GRANT SELECT, INSERT, UPDATE ON public.business_compliance TO authenticated;
GRANT ALL ON public.business_compliance TO service_role;
ALTER TABLE public.business_compliance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "members read compliance" ON public.business_compliance;
CREATE POLICY "members read compliance" ON public.business_compliance
  FOR SELECT TO authenticated USING (public.is_business_member(business_id));

DROP POLICY IF EXISTS "admins insert compliance" ON public.business_compliance;
CREATE POLICY "admins insert compliance" ON public.business_compliance
  FOR INSERT TO authenticated WITH CHECK (public.is_business_admin(business_id));

DROP POLICY IF EXISTS "admins update compliance" ON public.business_compliance;
CREATE POLICY "admins update compliance" ON public.business_compliance
  FOR UPDATE TO authenticated
  USING (public.is_business_admin(business_id))
  WITH CHECK (public.is_business_admin(business_id));

DO $$
BEGIN
  IF to_regprocedure('public.set_updated_at()') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS set_updated_at ON public.business_compliance;
    CREATE TRIGGER set_updated_at
      BEFORE UPDATE ON public.business_compliance
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END $$;

-- Backfill existing businesses (never overwrites existing rows)
INSERT INTO public.business_compliance (
  business_id, legal_name, trade_name, business_address, base_currency, timezone, jurisdiction
)
SELECT
  b.id,
  b.name,
  b.name,
  b.address,
  COALESCE(NULLIF(b.currency, ''), 'PHP'),
  COALESCE(NULLIF(b.timezone, ''), 'Asia/Manila'),
  CASE
    WHEN b.country IS NULL OR b.country ILIKE 'ph%' THEN 'PH'
    ELSE upper(left(b.country, 2))
  END
FROM public.businesses b
ON CONFLICT (business_id) DO NOTHING;

-- Keep is_vat_registered aligned with vat_registration_type (migration 0033)
UPDATE public.business_compliance
SET is_vat_registered = (vat_registration_type = 'vat')
WHERE is_vat_registered IS DISTINCT FROM (vat_registration_type = 'vat');

CREATE OR REPLACE FUNCTION public.ensure_business_compliance()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.business_compliance (
    business_id, legal_name, trade_name, business_address, base_currency, timezone
  )
  VALUES (
    NEW.id,
    NEW.name,
    NEW.name,
    NEW.address,
    COALESCE(NULLIF(NEW.currency, ''), 'PHP'),
    COALESCE(NULLIF(NEW.timezone, ''), 'Asia/Manila')
  )
  ON CONFLICT (business_id) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS ensure_business_compliance_trg ON public.businesses;
CREATE TRIGGER ensure_business_compliance_trg
  AFTER INSERT ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.ensure_business_compliance();

-- 2. Internal audit helper (not callable by clients)
CREATE OR REPLACE FUNCTION public._audit(
  _business_id uuid, _action text, _module text, _record_id text, _old jsonb, _new jsonb
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.audit_logs (business_id, action, module, record_id, old_value, new_value)
  VALUES (_business_id, _action, _module, _record_id, _old, _new);
END $$;
REVOKE ALL ON FUNCTION public._audit(uuid, text, text, text, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;

-- 3. Snapshot / compliance columns on transactional tables (guarded if present)
DO $$
BEGIN
  IF to_regclass('public.sale_items') IS NOT NULL THEN
    ALTER TABLE public.sale_items
      ADD COLUMN IF NOT EXISTS variant_label text,
      ADD COLUMN IF NOT EXISTS tax_type text CHECK (tax_type IN ('VAT', 'VAT_EXEMPT', 'ZERO_RATED'));
  END IF;

  IF to_regclass('public.sales') IS NOT NULL THEN
    ALTER TABLE public.sales
      ADD COLUMN IF NOT EXISTS customer_name_snapshot text,
      ADD COLUMN IF NOT EXISTS customer_tin_snapshot text,
      ADD COLUMN IF NOT EXISTS vatable_amount numeric NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS vat_amount numeric NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS vat_exempt_amount numeric NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS zero_rated_amount numeric NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS non_vat_amount numeric NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS grand_total_before numeric,
      ADD COLUMN IF NOT EXISTS grand_total_after numeric,
      ADD COLUMN IF NOT EXISTS void_reason text,
      ADD COLUMN IF NOT EXISTS voided_by uuid;
  END IF;

  IF to_regclass('public.invoices') IS NOT NULL THEN
    ALTER TABLE public.invoices
      ADD COLUMN IF NOT EXISTS document_status text NOT NULL DEFAULT 'issued'
        CHECK (document_status IN ('issued', 'void')),
      ADD COLUMN IF NOT EXISTS parent_invoice_id uuid REFERENCES public.invoices(id),
      ADD COLUMN IF NOT EXISTS customer_name_snapshot text,
      ADD COLUMN IF NOT EXISTS customer_tin_snapshot text,
      ADD COLUMN IF NOT EXISTS gross_amount numeric,
      ADD COLUMN IF NOT EXISTS taxable_amount numeric,
      ADD COLUMN IF NOT EXISTS vat_amount numeric NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS vat_exempt_amount numeric NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS zero_rated_amount numeric NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS voided_at timestamptz,
      ADD COLUMN IF NOT EXISTS void_reason text;
    ALTER TABLE public.invoices
      ADD COLUMN IF NOT EXISTS balance numeric
        GENERATED ALWAYS AS (GREATEST(COALESCE(total, 0) - COALESCE(paid, 0), 0)) STORED;
  END IF;
END $$;

-- 4. Server-side numbering
CREATE OR REPLACE FUNCTION public._next_doc(_business_id uuid, _prefix text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE y int := EXTRACT(YEAR FROM now())::int; n int;
BEGIN
  INSERT INTO public.doc_sequences (business_id, prefix, year, last_number)
  VALUES (_business_id, _prefix, y, 1)
  ON CONFLICT (business_id, prefix, year)
  DO UPDATE SET last_number = public.doc_sequences.last_number + 1
  RETURNING last_number INTO n;
  RETURN _prefix || '-' || y || '-' || LPAD(n::text, 6, '0');
END $$;
REVOKE ALL ON FUNCTION public._next_doc(uuid, text) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('public.invoices') IS NOT NULL THEN
    CREATE UNIQUE INDEX IF NOT EXISTS invoices_number_unique
      ON public.invoices (business_id, invoice_number);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.assign_sale_number()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.sale_number IS NULL OR btrim(NEW.sale_number) = '' OR NEW.sale_number ~ '^SO-\d{1,6}$' THEN
    NEW.sale_number := public._next_doc(NEW.business_id, 'SO');
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.assign_invoice_number()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c record;
BEGIN
  NEW.invoice_number := public._next_doc(NEW.business_id, 'INV');
  IF NEW.customer_id IS NOT NULL THEN
    SELECT name, tax_id INTO c FROM public.customers
    WHERE id = NEW.customer_id AND business_id = NEW.business_id;
    NEW.customer_name_snapshot := COALESCE(NEW.customer_name_snapshot, c.name);
    NEW.customer_tin_snapshot := COALESCE(NEW.customer_tin_snapshot, c.tax_id);
  END IF;
  NEW.gross_amount := COALESCE(NEW.gross_amount, NEW.subtotal);
  NEW.taxable_amount := COALESCE(
    NEW.taxable_amount, COALESCE(NEW.subtotal, 0) - COALESCE(NEW.discount, 0)
  );
  IF NEW.sale_id IS NOT NULL THEN
    SELECT vat_amount, vat_exempt_amount, zero_rated_amount INTO c
    FROM public.sales WHERE id = NEW.sale_id;
    NEW.vat_amount := COALESCE(c.vat_amount, 0);
    NEW.vat_exempt_amount := COALESCE(c.vat_exempt_amount, 0);
    NEW.zero_rated_amount := COALESCE(c.zero_rated_amount, 0);
  END IF;
  RETURN NEW;
END $$;

DO $$
BEGIN
  IF to_regclass('public.sales') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS assign_sale_number_trg ON public.sales;
    CREATE TRIGGER assign_sale_number_trg
      BEFORE INSERT ON public.sales
      FOR EACH ROW EXECUTE FUNCTION public.assign_sale_number();
  END IF;
  IF to_regclass('public.invoices') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS assign_invoice_number_trg ON public.invoices;
    CREATE TRIGGER assign_invoice_number_trg
      BEFORE INSERT ON public.invoices
      FOR EACH ROW EXECUTE FUNCTION public.assign_invoice_number();
  END IF;
END $$;

-- 5. Posting snapshot (includes migrations 0027 & 0033 VAT-exempt handling)
CREATE OR REPLACE FUNCTION public.snapshot_sale_on_post()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  comp public.business_compliance%ROWTYPE;
  c record;
  base numeric;
  ex numeric;
  zr numeric;
  is_sale boolean;
BEGIN
  IF NEW.inventory_posted AND NOT COALESCE(OLD.inventory_posted, false) THEN
    is_sale := NEW.document_type IN ('sale', 'pos_sale');
    INSERT INTO public.business_compliance (business_id)
    VALUES (NEW.business_id) ON CONFLICT DO NOTHING;
    SELECT * INTO comp FROM public.business_compliance
    WHERE business_id = NEW.business_id FOR UPDATE;
    IF NEW.customer_id IS NOT NULL THEN
      SELECT name, tax_id INTO c FROM public.customers WHERE id = NEW.customer_id;
      NEW.customer_name_snapshot := c.name;
      NEW.customer_tin_snapshot := c.tax_id;
    END IF;
    base := GREATEST(COALESCE(NEW.subtotal, 0) - COALESCE(NEW.discount, 0), 0);
    IF comp.is_vat_registered THEN
      SELECT
        COALESCE(SUM(CASE
          WHEN tax_type = 'VAT_EXEMPT' OR (tax_type IS NULL AND COALESCE(tax_rate, 0) = 0)
          THEN quantity * unit_price - COALESCE(discount, 0)
        END), 0),
        COALESCE(SUM(CASE
          WHEN tax_type = 'ZERO_RATED'
          THEN quantity * unit_price - COALESCE(discount, 0)
        END), 0)
      INTO ex, zr
      FROM public.sale_items WHERE sale_id = NEW.id;
      NEW.vat_exempt_amount := LEAST(ex, base);
      NEW.zero_rated_amount := LEAST(zr, base - NEW.vat_exempt_amount);
      NEW.vatable_amount := GREATEST(base - NEW.vat_exempt_amount - NEW.zero_rated_amount, 0);
      NEW.vat_amount := COALESCE(NEW.tax, 0);
      NEW.non_vat_amount := 0;
    ELSIF comp.vat_registration_type = 'vat_exempt' THEN
      NEW.vatable_amount := 0;
      NEW.vat_amount := 0;
      NEW.zero_rated_amount := 0;
      NEW.vat_exempt_amount := base;
      NEW.non_vat_amount := 0;
    ELSE
      NEW.vatable_amount := 0;
      NEW.vat_amount := 0;
      NEW.vat_exempt_amount := 0;
      NEW.zero_rated_amount := 0;
      NEW.non_vat_amount := base;
    END IF;
    IF is_sale THEN
      NEW.grand_total_before := comp.last_grand_total;
      NEW.grand_total_after := comp.last_grand_total + COALESCE(NEW.total, 0);
      UPDATE public.business_compliance
      SET last_grand_total = NEW.grand_total_after
      WHERE business_id = NEW.business_id;
    END IF;
  END IF;
  RETURN NEW;
END $function$;

DO $$
BEGIN
  IF to_regclass('public.sales') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS a_snapshot_sale_on_post ON public.sales;
    CREATE TRIGGER a_snapshot_sale_on_post
      BEFORE UPDATE OF inventory_posted ON public.sales
      FOR EACH ROW EXECUTE FUNCTION public.snapshot_sale_on_post();
  END IF;
END $$;

-- 6. Tax transactions + withholding certificates
CREATE TABLE IF NOT EXISTS public.tax_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  source_type text NOT NULL,
  source_id uuid,
  reference text,
  tax_type text NOT NULL CHECK (tax_type IN ('VAT', 'VAT_EXEMPT', 'ZERO_RATED', 'WITHHOLDING')),
  direction text NOT NULL DEFAULT 'output'
    CHECK (direction IN ('output', 'input', 'withheld_by_customer', 'withheld_from_supplier')),
  taxable_amount numeric NOT NULL DEFAULT 0,
  rate numeric NOT NULL DEFAULT 0,
  tax_amount numeric NOT NULL DEFAULT 0,
  counterparty_name text,
  counterparty_tin text,
  txn_date date NOT NULL DEFAULT CURRENT_DATE,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tax_transactions_biz_date
  ON public.tax_transactions (business_id, txn_date);
GRANT SELECT ON public.tax_transactions TO authenticated;
GRANT ALL ON public.tax_transactions TO service_role;
ALTER TABLE public.tax_transactions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "members read tax txns" ON public.tax_transactions;
CREATE POLICY "members read tax txns" ON public.tax_transactions
  FOR SELECT TO authenticated USING (public.is_business_member(business_id));

CREATE TABLE IF NOT EXISTS public.withholding_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  direction text NOT NULL DEFAULT 'received' CHECK (direction IN ('received', 'issued')),
  payer_name text NOT NULL,
  payer_tin text,
  payer_address text,
  payee_name text NOT NULL,
  payee_tin text,
  payee_address text,
  atc text NOT NULL,
  income_description text,
  taxable_amount numeric NOT NULL CHECK (taxable_amount >= 0),
  rate numeric NOT NULL CHECK (rate >= 0 AND rate <= 100),
  withholding_amount numeric NOT NULL CHECK (withholding_amount >= 0),
  period_from date NOT NULL,
  period_to date NOT NULL,
  certificate_number text,
  reference_type text,
  reference_id uuid,
  reference text,
  form_code text NOT NULL DEFAULT 'PH-2307',
  status text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded', 'void')),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS withholding_certs_biz
  ON public.withholding_certificates (business_id, period_to);
GRANT SELECT, INSERT, UPDATE ON public.withholding_certificates TO authenticated;
GRANT ALL ON public.withholding_certificates TO service_role;
ALTER TABLE public.withholding_certificates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "members read wht" ON public.withholding_certificates;
CREATE POLICY "members read wht" ON public.withholding_certificates
  FOR SELECT TO authenticated USING (public.is_business_member(business_id));
DROP POLICY IF EXISTS "writers add wht" ON public.withholding_certificates;
CREATE POLICY "writers add wht" ON public.withholding_certificates
  FOR INSERT TO authenticated WITH CHECK (public.can_write_business(business_id));
DROP POLICY IF EXISTS "admins void wht" ON public.withholding_certificates;
CREATE POLICY "admins void wht" ON public.withholding_certificates
  FOR UPDATE TO authenticated
  USING (public.is_business_admin(business_id))
  WITH CHECK (public.is_business_admin(business_id));

-- Cascade-safe immutability guard (migration 0026)
CREATE OR REPLACE FUNCTION public.block_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  RAISE EXCEPTION '% records cannot be changed or deleted. Use a reversal instead.', TG_TABLE_NAME;
END $$;

CREATE OR REPLACE FUNCTION public.withholding_to_tax_txn()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'void' THEN RAISE EXCEPTION 'A voided certificate cannot be changed'; END IF;
    IF NEW.status <> 'void' AND (
      NEW.taxable_amount, NEW.rate, NEW.withholding_amount, NEW.atc, NEW.payer_tin, NEW.payee_tin
    ) IS DISTINCT FROM (
      OLD.taxable_amount, OLD.rate, OLD.withholding_amount, OLD.atc, OLD.payer_tin, OLD.payee_tin
    ) THEN
      RAISE EXCEPTION 'Recorded certificates cannot be edited. Void it and record a new one.';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' OR (NEW.status = 'void' AND OLD.status <> 'void') THEN
    INSERT INTO public.tax_transactions (
      business_id, source_type, source_id, reference, tax_type, direction,
      taxable_amount, rate, tax_amount, counterparty_name, counterparty_tin, txn_date
    )
    VALUES (
      NEW.business_id, 'withholding_certificate', NEW.id,
      COALESCE(NEW.certificate_number, NEW.reference), 'WITHHOLDING',
      CASE WHEN NEW.direction = 'received' THEN 'withheld_by_customer' ELSE 'withheld_from_supplier' END,
      CASE WHEN TG_OP = 'INSERT' THEN NEW.taxable_amount ELSE -NEW.taxable_amount END,
      NEW.rate,
      CASE WHEN TG_OP = 'INSERT' THEN NEW.withholding_amount ELSE -NEW.withholding_amount END,
      CASE WHEN NEW.direction = 'received' THEN NEW.payer_name ELSE NEW.payee_name END,
      CASE WHEN NEW.direction = 'received' THEN NEW.payer_tin ELSE NEW.payee_tin END,
      NEW.period_to
    );
    PERFORM public._audit(
      NEW.business_id, CASE WHEN TG_OP = 'INSERT' THEN 'CREATE' ELSE 'VOID' END,
      'withholding', NEW.id::text, NULL, to_jsonb(NEW)
    );
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS withholding_to_tax_txn_trg ON public.withholding_certificates;
CREATE TRIGGER withholding_to_tax_txn_trg
  AFTER INSERT OR UPDATE ON public.withholding_certificates
  FOR EACH ROW EXECUTE FUNCTION public.withholding_to_tax_txn();

DROP TRIGGER IF EXISTS withholding_no_delete ON public.withholding_certificates;
CREATE TRIGGER withholding_no_delete
  BEFORE DELETE ON public.withholding_certificates
  FOR EACH ROW EXECUTE FUNCTION public.block_delete();

DROP TRIGGER IF EXISTS tax_txn_no_change ON public.tax_transactions;
CREATE TRIGGER tax_txn_no_change
  BEFORE UPDATE OR DELETE ON public.tax_transactions
  FOR EACH ROW EXECUTE FUNCTION public.block_delete();

-- Post-sale tax & audit hook (includes migration 0027 return tax sign)
CREATE OR REPLACE FUNCTION public.after_sale_posted()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rate numeric; sg int; src text;
BEGIN
  sg := CASE WHEN NEW.document_type IN ('sale', 'pos_sale') THEN 1 ELSE -1 END;
  src := CASE WHEN sg = 1 THEN 'sale' ELSE 'sales_return' END;
  PERFORM set_config('app.fin_bypass', 'on', true);
  UPDATE public.sale_items si SET unit_cost = ROUND(m.cost / NULLIF(si.quantity, 0), 4)
    FROM (
      SELECT product_id, variant_id, SUM(COALESCE(total_cost, unit_cost * quantity)) cost
      FROM public.inventory_movements
      WHERE reference_type = 'sale' AND reference_id = NEW.id AND type = 'sale'
      GROUP BY 1, 2
    ) m
   WHERE si.sale_id = NEW.id
     AND si.product_id = m.product_id
     AND si.variant_id IS NOT DISTINCT FROM m.variant_id
     AND (
       SELECT count(*) FROM public.sale_items x
       WHERE x.sale_id = NEW.id
         AND x.product_id = si.product_id
         AND x.variant_id IS NOT DISTINCT FROM si.variant_id
     ) = 1;
  UPDATE public.sale_items si SET variant_label = COALESCE(si.variant_label, v.name)
    FROM public.product_variants v WHERE si.sale_id = NEW.id AND v.id = si.variant_id;
  PERFORM set_config('app.fin_bypass', 'off', true);

  rate := CASE WHEN NEW.vatable_amount > 0 THEN ROUND(NEW.vat_amount / NEW.vatable_amount * 100, 2) ELSE 0 END;
  IF NEW.vatable_amount > 0 OR NEW.vat_amount > 0 THEN
    INSERT INTO public.tax_transactions (
      business_id, source_type, source_id, reference, tax_type,
      taxable_amount, rate, tax_amount, counterparty_name, counterparty_tin, txn_date
    )
    VALUES (
      NEW.business_id, src, NEW.id, NEW.sale_number, 'VAT',
      sg * NEW.vatable_amount, rate, sg * NEW.vat_amount,
      NEW.customer_name_snapshot, NEW.customer_tin_snapshot, NEW.sale_date
    );
  END IF;
  IF NEW.vat_exempt_amount > 0 THEN
    INSERT INTO public.tax_transactions (
      business_id, source_type, source_id, reference, tax_type,
      taxable_amount, counterparty_name, counterparty_tin, txn_date
    )
    VALUES (
      NEW.business_id, src, NEW.id, NEW.sale_number, 'VAT_EXEMPT',
      sg * NEW.vat_exempt_amount,
      NEW.customer_name_snapshot, NEW.customer_tin_snapshot, NEW.sale_date
    );
  END IF;
  IF NEW.zero_rated_amount > 0 THEN
    INSERT INTO public.tax_transactions (
      business_id, source_type, source_id, reference, tax_type,
      taxable_amount, counterparty_name, counterparty_tin, txn_date
    )
    VALUES (
      NEW.business_id, src, NEW.id, NEW.sale_number, 'ZERO_RATED',
      sg * NEW.zero_rated_amount,
      NEW.customer_name_snapshot, NEW.customer_tin_snapshot, NEW.sale_date
    );
  END IF;
  PERFORM public._audit(
    NEW.business_id, CASE WHEN sg = 1 THEN 'POST' ELSE 'REFUND' END,
    'sales', NEW.id::text, NULL,
    jsonb_build_object(
      'sale_number', NEW.sale_number, 'total', NEW.total, 'cost_total', NEW.cost_total,
      'original_sale_id', NEW.original_sale_id, 'grand_total_after', NEW.grand_total_after
    )
  );
  RETURN NEW;
END $$;

DO $$
BEGIN
  IF to_regclass('public.sales') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS z_after_sale_posted ON public.sales;
    CREATE TRIGGER z_after_sale_posted
      AFTER UPDATE OF inventory_posted ON public.sales
      FOR EACH ROW WHEN (NEW.inventory_posted AND NOT COALESCE(OLD.inventory_posted, false))
      EXECUTE FUNCTION public.after_sale_posted();
  END IF;
END $$;

-- 7. Immutability guards (cascade-safe, migration 0026)
CREATE OR REPLACE FUNCTION public.guard_posted_sale()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_setting('app.fin_bypass', true) = 'on' THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
    IF OLD.inventory_posted OR OLD.status IN ('completed', 'fulfilled', 'voided') THEN
      RAISE EXCEPTION 'Posted sale % cannot be deleted. Void it instead.', OLD.sale_number;
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.inventory_posted AND (
    NEW.subtotal, NEW.discount, NEW.tax, NEW.total, NEW.cost_total, NEW.sale_number,
    NEW.customer_id, NEW.sale_date, NEW.shipping, NEW.other_charges,
    NEW.vatable_amount, NEW.vat_amount, NEW.vat_exempt_amount, NEW.zero_rated_amount,
    NEW.grand_total_before, NEW.grand_total_after, NEW.business_id
  ) IS DISTINCT FROM (
    OLD.subtotal, OLD.discount, OLD.tax, OLD.total, OLD.cost_total, OLD.sale_number,
    OLD.customer_id, OLD.sale_date, OLD.shipping, OLD.other_charges,
    OLD.vatable_amount, OLD.vat_amount, OLD.vat_exempt_amount, OLD.zero_rated_amount,
    OLD.grand_total_before, OLD.grand_total_after, OLD.business_id
  ) THEN
    RAISE EXCEPTION 'Posted sale % is locked. Use void or refund instead.', OLD.sale_number;
  END IF;
  IF OLD.status = 'voided' AND NEW.status IS DISTINCT FROM 'voided' THEN
    RAISE EXCEPTION 'A voided sale cannot be reopened';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.guard_posted_sale_item()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE posted boolean;
BEGIN
  IF current_setting('app.fin_bypass', true) = 'on' THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
  SELECT inventory_posted INTO posted FROM public.sales WHERE id = COALESCE(OLD.sale_id, NEW.sale_id);
  IF NOT COALESCE(posted, false) THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Lines of a posted sale cannot be deleted'; END IF;
  IF TG_OP = 'INSERT' THEN RAISE EXCEPTION 'Lines cannot be added to a posted sale'; END IF;
  IF (
    NEW.product_id, NEW.variant_id, NEW.quantity, NEW.unit_price, NEW.unit_cost,
    NEW.discount, NEW.tax, NEW.total, NEW.tax_rate, NEW.product_name, NEW.sku
  ) IS DISTINCT FROM (
    OLD.product_id, OLD.variant_id, OLD.quantity, OLD.unit_price, OLD.unit_cost,
    OLD.discount, OLD.tax, OLD.total, OLD.tax_rate, OLD.product_name, OLD.sku
  ) THEN
    RAISE EXCEPTION 'Lines of a posted sale are locked';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.guard_invoice()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF current_setting('app.fin_bypass', true) = 'on' THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Invoice % cannot be deleted. Void it instead.', OLD.invoice_number;
  END IF;
  IF OLD.document_status = 'void' THEN
    RAISE EXCEPTION 'Invoice % is void and cannot be changed', OLD.invoice_number;
  END IF;
  IF (
    NEW.invoice_number, NEW.subtotal, NEW.discount, NEW.tax, NEW.total, NEW.customer_id,
    NEW.issue_date, NEW.sale_id, NEW.business_id, NEW.vat_amount, NEW.vat_exempt_amount,
    NEW.zero_rated_amount, NEW.customer_name_snapshot, NEW.customer_tin_snapshot
  ) IS DISTINCT FROM (
    OLD.invoice_number, OLD.subtotal, OLD.discount, OLD.tax, OLD.total, OLD.customer_id,
    OLD.issue_date, OLD.sale_id, OLD.business_id, OLD.vat_amount, OLD.vat_exempt_amount,
    OLD.zero_rated_amount, OLD.customer_name_snapshot, OLD.customer_tin_snapshot
  ) THEN
    RAISE EXCEPTION 'Issued invoice % is locked. Void it and issue a new one.', OLD.invoice_number;
  END IF;
  RETURN NEW;
END $$;

DO $$
BEGIN
  IF to_regclass('public.sales') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS guard_posted_sale_trg ON public.sales;
    CREATE TRIGGER guard_posted_sale_trg
      BEFORE UPDATE OR DELETE ON public.sales
      FOR EACH ROW EXECUTE FUNCTION public.guard_posted_sale();
  END IF;
  IF to_regclass('public.sale_items') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS guard_posted_sale_item_trg ON public.sale_items;
    CREATE TRIGGER guard_posted_sale_item_trg
      BEFORE INSERT OR UPDATE OR DELETE ON public.sale_items
      FOR EACH ROW EXECUTE FUNCTION public.guard_posted_sale_item();
  END IF;
  IF to_regclass('public.invoices') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS guard_invoice_trg ON public.invoices;
    CREATE TRIGGER guard_invoice_trg
      BEFORE UPDATE OR DELETE ON public.invoices
      FOR EACH ROW EXECUTE FUNCTION public.guard_invoice();
  END IF;
END $$;

-- 8. Z readings table + RPCs
CREATE TABLE IF NOT EXISTS public.z_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  location_id uuid REFERENCES public.warehouses(id),
  register_id uuid REFERENCES public.cash_registers(id),
  z_number integer NOT NULL,
  reading_date date NOT NULL,
  beginning_invoice text,
  ending_invoice text,
  transaction_count int NOT NULL DEFAULT 0,
  beginning_grand_total numeric NOT NULL DEFAULT 0,
  ending_grand_total numeric NOT NULL DEFAULT 0,
  gross_sales numeric NOT NULL DEFAULT 0,
  vatable_sales numeric NOT NULL DEFAULT 0,
  vat_amount numeric NOT NULL DEFAULT 0,
  vat_exempt_sales numeric NOT NULL DEFAULT 0,
  zero_rated_sales numeric NOT NULL DEFAULT 0,
  non_vat_sales numeric NOT NULL DEFAULT 0,
  discounts numeric NOT NULL DEFAULT 0,
  voids numeric NOT NULL DEFAULT 0,
  void_count int NOT NULL DEFAULT 0,
  refunds numeric NOT NULL DEFAULT 0,
  net_sales numeric NOT NULL DEFAULT 0,
  payment_totals jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS z_readings_number
  ON public.z_readings (business_id, COALESCE(register_id, '00000000-0000-0000-0000-000000000000'::uuid), z_number);
CREATE UNIQUE INDEX IF NOT EXISTS z_readings_day
  ON public.z_readings (business_id, COALESCE(register_id, '00000000-0000-0000-0000-000000000000'::uuid), reading_date);
GRANT SELECT ON public.z_readings TO authenticated;
GRANT ALL ON public.z_readings TO service_role;
ALTER TABLE public.z_readings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "members read z" ON public.z_readings;
CREATE POLICY "members read z" ON public.z_readings
  FOR SELECT TO authenticated USING (public.is_business_member(business_id));
DROP TRIGGER IF EXISTS z_readings_immutable ON public.z_readings;
CREATE TRIGGER z_readings_immutable
  BEFORE UPDATE OR DELETE ON public.z_readings
  FOR EACH ROW EXECUTE FUNCTION public.block_delete();

-- 9. Generic audit row-change trigger (migration 0029) & transfer audit (migration 0026)
CREATE OR REPLACE FUNCTION public.audit_row_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE act text := TG_ARGV[0]; o jsonb; n jsonb;
BEGIN
  o := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  n := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  IF TG_OP = 'UPDATE' AND (o - 'updated_at' - 'last_grand_total') = (n - 'updated_at' - 'last_grand_total') THEN
    RETURN NEW;
  END IF;
  PERFORM public._audit(
    COALESCE(n->>'business_id', o->>'business_id')::uuid,
    act,
    TG_TABLE_NAME,
    COALESCE(n->>'id', o->>'id', n->>'business_id', o->>'business_id'),
    o,
    n
  );
  RETURN COALESCE(NEW, OLD);
END $$;

DROP TRIGGER IF EXISTS audit_compliance_trg ON public.business_compliance;
CREATE TRIGGER audit_compliance_trg
  AFTER UPDATE ON public.business_compliance
  FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('SETTINGS_CHANGE');

DO $$
BEGIN
  IF to_regclass('public.business_settings') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS audit_settings_trg ON public.business_settings;
    CREATE TRIGGER audit_settings_trg
      AFTER UPDATE ON public.business_settings
      FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('SETTINGS_CHANGE');
  END IF;

  IF to_regclass('public.user_businesses') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS audit_membership_trg ON public.user_businesses;
    CREATE TRIGGER audit_membership_trg
      AFTER INSERT OR UPDATE OF role OR DELETE ON public.user_businesses
      FOR EACH ROW EXECUTE FUNCTION public.audit_row_change('PERMISSION_CHANGE');
  END IF;

  IF to_regclass('public.stock_transfers') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS audit_transfer_trg ON public.stock_transfers;
    CREATE OR REPLACE FUNCTION public.audit_transfer()
    RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
    DECLARE payload jsonb := jsonb_build_object(
      'transfer_id', NEW.id,
      'status', NEW.status,
      'old_status', CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END,
      'source_business_id', NEW.source_business_id,
      'dest_business_id', NEW.dest_business_id
    );
    BEGIN
      PERFORM public._audit(NEW.source_business_id, 'TRANSFER', 'stock_transfers', NEW.id::text, NULL, payload);
      IF NEW.dest_business_id IS DISTINCT FROM NEW.source_business_id THEN
        PERFORM public._audit(NEW.dest_business_id, 'TRANSFER', 'stock_transfers', NEW.id::text, NULL, payload);
      END IF;
      RETURN NEW;
    END $fn$;
    CREATE TRIGGER audit_transfer_trg
      AFTER INSERT OR UPDATE OF status ON public.stock_transfers
      FOR EACH ROW EXECUTE FUNCTION public.audit_transfer();
  END IF;

  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS audit_logs_immutable ON public.audit_logs;
    CREATE TRIGGER audit_logs_immutable
      BEFORE UPDATE OR DELETE ON public.audit_logs
      FOR EACH ROW EXECUTE FUNCTION public.block_delete();
    CREATE INDEX IF NOT EXISTS audit_logs_biz_created
      ON public.audit_logs (business_id, created_at DESC);
  END IF;

  IF to_regclass('public.accounts_receivable') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS ar_biz_customer
      ON public.accounts_receivable (business_id, customer_id);
  END IF;
END $$;

-- 10. Force PostgREST to reload the API schema cache immediately
NOTIFY pgrst, 'reload schema';


-- Admin portal user deletion & business soft-deactivation lifecycle support.
-- 1) Track active vs deactivated business lifecycle without deleting historical sales/tax records.
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS deactivated_at timestamptz,
  ADD COLUMN IF NOT EXISTS deactivated_by uuid;

ALTER TABLE public.businesses
  DROP CONSTRAINT IF EXISTS businesses_status_check;

ALTER TABLE public.businesses
  ADD CONSTRAINT businesses_status_check CHECK (status IN ('active', 'deactivated'));

CREATE INDEX IF NOT EXISTS idx_businesses_status ON public.businesses (status);

-- 2) Exclude deactivated businesses from active tenant membership helper checks.
CREATE OR REPLACE FUNCTION public.is_business_member(_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_businesses ub
    JOIN public.businesses b ON b.id = ub.business_id
    WHERE ub.business_id = _business_id
      AND ub.user_id = auth.uid()
      AND ub.status = 'active'
      AND COALESCE(b.status, 'active') = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.business_role(_business_id uuid)
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ub.role
  FROM public.user_businesses ub
  JOIN public.businesses b ON b.id = ub.business_id
  WHERE ub.business_id = _business_id
    AND ub.user_id = auth.uid()
    AND ub.status = 'active'
    AND COALESCE(b.status, 'active') = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.can_write_business(_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_businesses ub
    JOIN public.businesses b ON b.id = ub.business_id
    WHERE ub.business_id = _business_id
      AND ub.user_id = auth.uid()
      AND ub.status = 'active'
      AND COALESCE(b.status, 'active') = 'active'
      AND ub.role <> 'auditor'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_business_admin(_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_businesses ub
    JOIN public.businesses b ON b.id = ub.business_id
    WHERE ub.business_id = _business_id
      AND ub.user_id = auth.uid()
      AND ub.status = 'active'
      AND COALESCE(b.status, 'active') = 'active'
      AND ub.role IN ('owner', 'admin')
  );
$$;

-- 3) Ensure negative_stock_approvals does not block auth.users deletion when approved_by user is deleted.
DO $$
DECLARE
  c record;
BEGIN
  IF to_regclass('public.negative_stock_approvals') IS NOT NULL THEN
    ALTER TABLE public.negative_stock_approvals
      ALTER COLUMN approved_by DROP NOT NULL;

    FOR c IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.negative_stock_approvals'::regclass
        AND contype = 'f'
        AND pg_get_constraintdef(oid) ILIKE '%approved_by%'
    LOOP
      EXECUTE format('ALTER TABLE public.negative_stock_approvals DROP CONSTRAINT IF EXISTS %I', c.conname);
    END LOOP;

    ALTER TABLE public.negative_stock_approvals
      ADD CONSTRAINT negative_stock_approvals_approved_by_fkey
      FOREIGN KEY (approved_by) REFERENCES auth.users(id) ON DELETE SET NULL;
  END IF;
END
$$;

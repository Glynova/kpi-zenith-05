-- Philippines Early Adopter Promo: Manual GCash Subscription Payments (PHP 1,000 / 1 Year Full Access)

CREATE TABLE IF NOT EXISTS public.manual_payment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  submitted_by_user_id uuid,
  submitter_name text,
  submitter_email text,
  plan_slug text NOT NULL DEFAULT 'all_access_1y',
  amount_php numeric(12,2) NOT NULL DEFAULT 1000.00 CHECK (amount_php = 1000.00),
  currency text NOT NULL DEFAULT 'PHP' CHECK (currency = 'PHP'),
  term_months integer NOT NULL DEFAULT 12 CHECK (term_months = 12),
  reference_number text NOT NULL,
  receipt_path text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  rejection_reason text,
  reviewed_by_user_id uuid,
  reviewed_at timestamptz,
  activated_period_start timestamptz,
  activated_period_end timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS manual_payment_requests_business_idx
  ON public.manual_payment_requests (business_id, created_at DESC);

CREATE INDEX IF NOT EXISTS manual_payment_requests_status_idx
  ON public.manual_payment_requests (status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS manual_payment_requests_active_ref_uidx
  ON public.manual_payment_requests (upper(reference_number))
  WHERE status IN ('pending', 'approved');

DROP TRIGGER IF EXISTS set_updated_at_manual_payment_requests ON public.manual_payment_requests;
CREATE TRIGGER set_updated_at_manual_payment_requests
  BEFORE UPDATE ON public.manual_payment_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

GRANT SELECT ON public.manual_payment_requests TO authenticated;
GRANT ALL ON public.manual_payment_requests TO service_role;

ALTER TABLE public.manual_payment_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members and platform admins read manual payment requests"
  ON public.manual_payment_requests;
CREATE POLICY "Members and platform admins read manual payment requests"
  ON public.manual_payment_requests
  FOR SELECT
  TO authenticated
  USING (public.is_business_member(business_id) OR public.is_platform_admin());

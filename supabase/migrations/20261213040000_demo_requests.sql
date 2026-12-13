-- Persistent storage for landing page Book a Demo submissions

CREATE TABLE IF NOT EXISTS public.demo_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  source_page text NOT NULL DEFAULT '/',
  selected_plan_slug text,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'scheduled', 'completed')),
  notes text NOT NULL DEFAULT '',
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS demo_requests_created_at_idx
  ON public.demo_requests (created_at DESC);

CREATE INDEX IF NOT EXISTS demo_requests_status_created_at_idx
  ON public.demo_requests (status, created_at DESC);

ALTER TABLE public.demo_requests ENABLE ROW LEVEL SECURITY;

-- Only active platform admins may query directly when authenticated; public inserts and
-- admin updates execute through validated server functions using the service role.
DROP POLICY IF EXISTS "Platform admins can view demo requests" ON public.demo_requests;
CREATE POLICY "Platform admins can view demo requests"
  ON public.demo_requests
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.platform_admins pa
      WHERE pa.user_id = auth.uid()
        AND pa.status = 'active'
    )
  );

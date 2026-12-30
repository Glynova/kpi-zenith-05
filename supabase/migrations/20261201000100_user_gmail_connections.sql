-- ============================================================================
-- Direct Google OAuth Gmail Connection Storage (Per-User PO Draft Tokens)
-- Replaces legacy Lovable Connector Gateway storage.
-- Service-role only writes; users may read/delete only their own metadata.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_gmail_connections (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  google_email text,
  provider_access_token text,
  provider_refresh_token text,
  token_expires_at timestamptz,
  scope text,
  broker_source text NOT NULL DEFAULT 'google_oauth',
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_gmail_connections ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_gmail_connections FROM anon;
REVOKE ALL ON TABLE public.user_gmail_connections FROM authenticated;
GRANT ALL ON TABLE public.user_gmail_connections TO service_role;

DROP POLICY IF EXISTS "service_role_manage_gmail_connections" ON public.user_gmail_connections;
CREATE POLICY "service_role_manage_gmail_connections"
  ON public.user_gmail_connections
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

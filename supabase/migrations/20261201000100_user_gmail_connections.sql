-- ============================================================================
-- Direct Google OAuth Gmail connection storage (service-role only)
-- ============================================================================
-- Stores per-user OAuth tokens for optional PO "Draft in Gmail" actions.
-- No old user tokens are migrated. Strictly locked to service_role.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_gmail_connections (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  google_email text,
  provider_access_token text,
  provider_refresh_token text,
  token_expires_at timestamptz,
  scope text,
  broker_source text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_gmail_connections ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.user_gmail_connections FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.user_gmail_connections TO service_role;

DO $$
BEGIN
  IF to_regprocedure('public.set_updated_at()') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS user_gmail_connections_updated_at ON public.user_gmail_connections;
    CREATE TRIGGER user_gmail_connections_updated_at
      BEFORE UPDATE ON public.user_gmail_connections
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

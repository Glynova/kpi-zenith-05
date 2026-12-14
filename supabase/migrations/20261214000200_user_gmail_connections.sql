-- Idempotent migration for per-user Lovable-brokered Gmail connections.
-- Tokens are stored strictly server-side; client roles have zero direct read/write access.

CREATE TABLE IF NOT EXISTS public.user_gmail_connections (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  google_email text,
  provider_access_token text,
  provider_refresh_token text,
  token_expires_at timestamptz,
  scope text,
  broker_source text NOT NULL DEFAULT 'lovable_broker',
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_gmail_connections ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_gmail_connections FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.user_gmail_connections TO service_role;

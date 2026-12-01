-- Phase 1 commerce: provider connections + server-only credential references.
-- Rollback (only while empty): DROP TABLE public.commerce_credentials; DROP TABLE public.commerce_connections;
-- Preflight: requires public.is_business_member(uuid), public.can_write_business(uuid), public.businesses.

CREATE TABLE public.commerce_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  provider text NOT NULL CHECK (provider IN ('shopify','tiktok_shop','shopee','lazada','cj','storefront')),
  external_store_id text NOT NULL,
  display_name text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','revoked','error')),
  scopes text[] NOT NULL DEFAULT '{}',
  connected_by uuid,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, external_store_id)
);
CREATE INDEX commerce_connections_business_idx ON public.commerce_connections (business_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.commerce_connections TO authenticated;
GRANT ALL ON public.commerce_connections TO service_role;
ALTER TABLE public.commerce_connections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "commerce_connections read" ON public.commerce_connections FOR SELECT TO authenticated USING (public.is_business_member(business_id));
CREATE POLICY "commerce_connections insert" ON public.commerce_connections FOR INSERT TO authenticated WITH CHECK (public.can_write_business(business_id));
CREATE POLICY "commerce_connections update" ON public.commerce_connections FOR UPDATE TO authenticated USING (public.can_write_business(business_id)) WITH CHECK (public.can_write_business(business_id));
CREATE POLICY "commerce_connections delete" ON public.commerce_connections FOR DELETE TO authenticated USING (public.can_write_business(business_id));

-- Credential references only: the token itself lives in a server secret manager.
-- No grants to anon/authenticated, RLS on with no policies => service role only.
CREATE TABLE public.commerce_credentials (
  connection_id uuid PRIMARY KEY REFERENCES public.commerce_connections(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  secret_ref text NOT NULL,
  key_version integer NOT NULL DEFAULT 1,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.commerce_credentials FROM anon, authenticated;
GRANT ALL ON public.commerce_credentials TO service_role;
ALTER TABLE public.commerce_credentials ENABLE ROW LEVEL SECURITY;

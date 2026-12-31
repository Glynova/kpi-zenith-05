-- Ordered copy of drizzle/pending/01_commerce_connections.sql

-- Phase 1 commerce: provider connections + server-only credential references.
-- Rollback (only while empty): DROP TABLE public.commerce_credentials; DROP TABLE public.commerce_connections;
-- Preflight: requires public.is_business_member(uuid), public.can_write_business(uuid), public.businesses.

CREATE TABLE IF NOT EXISTS public.commerce_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  provider text NOT NULL CHECK (provider IN ('shopify','tiktok_shop','shopee','lazada','cj','storefront')),
  external_store_id text NOT NULL,
  display_name text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','revoked','error')),
  scopes text[] NOT NULL DEFAULT '{}',
  connected_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, business_id),
  UNIQUE (provider, external_store_id)
);
CREATE INDEX commerce_connections_business_idx ON public.commerce_connections (business_id);
REVOKE ALL ON public.commerce_connections FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, business_id, provider, external_store_id, display_name, status, scopes,
  connected_by, created_at, updated_at
) ON public.commerce_connections TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.commerce_connections TO authenticated;
GRANT ALL ON public.commerce_connections TO service_role;
ALTER TABLE public.commerce_connections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "commerce_connections read" ON public.commerce_connections FOR SELECT TO authenticated USING (public.is_business_member(business_id));
CREATE POLICY "commerce_connections insert" ON public.commerce_connections FOR INSERT TO authenticated
  WITH CHECK (
    public.is_business_admin(business_id)
    AND connected_by IS NOT DISTINCT FROM auth.uid()
  );
CREATE POLICY "commerce_connections update" ON public.commerce_connections FOR UPDATE TO authenticated USING (public.is_business_admin(business_id)) WITH CHECK (public.is_business_admin(business_id));
CREATE POLICY "commerce_connections delete" ON public.commerce_connections FOR DELETE TO authenticated USING (public.is_business_admin(business_id));

CREATE OR REPLACE FUNCTION public.guard_commerce_connection_actor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'INSERT' AND auth.role() = 'authenticated'
     AND NEW.connected_by IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'A commerce connection must be attributed to its authenticated administrator';
  END IF;
  IF TG_OP = 'INSERT' AND auth.role() = 'service_role'
     AND NEW.connected_by IS NULL THEN
    RAISE EXCEPTION 'Server-created commerce connections require a verified initiating user';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.connected_by IS DISTINCT FROM OLD.connected_by THEN
    RAISE EXCEPTION 'The initiating user for a commerce connection cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER commerce_connection_actor_guard
  BEFORE INSERT OR UPDATE OF connected_by ON public.commerce_connections
  FOR EACH ROW EXECUTE FUNCTION public.guard_commerce_connection_actor();
REVOKE ALL ON FUNCTION public.guard_commerce_connection_actor() FROM PUBLIC, anon, authenticated;

-- Credential references only: the token itself lives in a server secret manager.
-- No grants to anon/authenticated, RLS on with no policies => service role only.
CREATE TABLE IF NOT EXISTS public.commerce_credentials (
  connection_id uuid PRIMARY KEY REFERENCES public.commerce_connections(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  secret_ref text NOT NULL,
  key_version integer NOT NULL DEFAULT 1,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT commerce_credentials_connection_business_fk
    FOREIGN KEY (connection_id, business_id)
    REFERENCES public.commerce_connections(id, business_id) ON DELETE CASCADE
);
REVOKE ALL ON public.commerce_credentials FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.commerce_credentials TO service_role;
ALTER TABLE public.commerce_credentials ENABLE ROW LEVEL SECURITY;

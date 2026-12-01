-- Phase 1 commerce: webhook inbox, sync jobs, external order mapping to existing sales.
-- Rollback (only while empty): DROP TABLE public.external_orders; DROP TABLE public.commerce_sync_jobs; DROP TABLE public.commerce_webhook_inbox;
-- Inbox and jobs are written by the server (service role) only; members may read status.

CREATE TABLE public.commerce_webhook_inbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  connection_id uuid NOT NULL REFERENCES public.commerce_connections(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_event_id text NOT NULL,
  topic text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','processed','held','failed','ignored')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE (provider, provider_event_id)
);
CREATE INDEX commerce_webhook_inbox_business_idx ON public.commerce_webhook_inbox (business_id, received_at DESC);
CREATE INDEX commerce_webhook_inbox_connection_idx ON public.commerce_webhook_inbox (connection_id);
GRANT SELECT ON public.commerce_webhook_inbox TO authenticated;
GRANT ALL ON public.commerce_webhook_inbox TO service_role;
ALTER TABLE public.commerce_webhook_inbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY "commerce_webhook_inbox read" ON public.commerce_webhook_inbox FOR SELECT TO authenticated USING (public.is_business_member(business_id));

CREATE TABLE public.commerce_sync_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  connection_id uuid NOT NULL REFERENCES public.commerce_connections(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('ingest_order','push_inventory','push_fulfillment','pull_listings')),
  idempotency_key text NOT NULL UNIQUE,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','succeeded','failed','dead')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 8 CHECK (max_attempts > 0),
  next_run_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX commerce_sync_jobs_due_idx ON public.commerce_sync_jobs (status, next_run_at);
CREATE INDEX commerce_sync_jobs_business_idx ON public.commerce_sync_jobs (business_id);
CREATE INDEX commerce_sync_jobs_connection_idx ON public.commerce_sync_jobs (connection_id);
GRANT SELECT ON public.commerce_sync_jobs TO authenticated;
GRANT ALL ON public.commerce_sync_jobs TO service_role;
ALTER TABLE public.commerce_sync_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "commerce_sync_jobs read" ON public.commerce_sync_jobs FOR SELECT TO authenticated USING (public.is_business_member(business_id));

CREATE TABLE public.external_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  connection_id uuid NOT NULL REFERENCES public.commerce_connections(id),
  external_order_id text NOT NULL,
  sale_id uuid REFERENCES public.sales(id),
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','held_unmapped','reserved','posted','cancelled','failed')),
  hold_reason text,
  raw_snapshot jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, external_order_id),
  CHECK (status <> 'held_unmapped' OR sale_id IS NULL)
);
CREATE INDEX external_orders_business_idx ON public.external_orders (business_id, created_at DESC);
CREATE INDEX external_orders_sale_idx ON public.external_orders (sale_id);
GRANT SELECT ON public.external_orders TO authenticated;
GRANT ALL ON public.external_orders TO service_role;
ALTER TABLE public.external_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "external_orders read" ON public.external_orders FOR SELECT TO authenticated USING (public.is_business_member(business_id));

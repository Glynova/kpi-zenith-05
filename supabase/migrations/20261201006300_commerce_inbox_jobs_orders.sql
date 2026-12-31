-- Ordered copy of drizzle/pending/03_commerce_inbox_jobs_orders.sql

-- Commerce webhook inbox, server jobs, and normalized external orders.
-- Raw provider payloads are separated from member-readable operational metadata.

CREATE UNIQUE INDEX IF NOT EXISTS sales_id_business_uq
  ON public.sales (id, business_id);
CREATE UNIQUE INDEX IF NOT EXISTS customers_id_business_uq
  ON public.customers (id, business_id);

CREATE TABLE IF NOT EXISTS public.commerce_webhook_inbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  connection_id uuid NOT NULL,
  provider text NOT NULL,
  provider_event_id text NOT NULL,
  topic text NOT NULL,
  signature_verified boolean NOT NULL DEFAULT false,
  verification_algorithm text,
  provider_account_id text,
  raw_body_sha256 text,
  verified_at timestamptz,
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','processed','held','failed','ignored')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  UNIQUE (provider, provider_event_id),
  UNIQUE (id, business_id),
  FOREIGN KEY (connection_id, business_id)
    REFERENCES public.commerce_connections(id, business_id) ON DELETE CASCADE
);
CREATE INDEX commerce_webhook_inbox_business_idx
  ON public.commerce_webhook_inbox (business_id, received_at DESC);
CREATE INDEX commerce_webhook_inbox_connection_idx
  ON public.commerce_webhook_inbox (connection_id);
REVOKE ALL ON public.commerce_webhook_inbox FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, business_id, connection_id, provider, provider_event_id, topic, status,
  attempts, received_at, processed_at
) ON public.commerce_webhook_inbox TO authenticated;
GRANT ALL ON public.commerce_webhook_inbox TO service_role;
ALTER TABLE public.commerce_webhook_inbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY "commerce_webhook_inbox read" ON public.commerce_webhook_inbox
  FOR SELECT TO authenticated USING (public.is_business_member(business_id));

CREATE TABLE IF NOT EXISTS public.commerce_webhook_payloads (
  event_id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (event_id, business_id)
    REFERENCES public.commerce_webhook_inbox(id, business_id) ON DELETE CASCADE
);
REVOKE ALL ON public.commerce_webhook_payloads FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.commerce_webhook_payloads TO service_role;
ALTER TABLE public.commerce_webhook_payloads ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.commerce_sync_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  connection_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('ingest_order','push_inventory','push_fulfillment','pull_listings')),
  idempotency_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','running','succeeded','failed','dead')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 8 CHECK (max_attempts > 0),
  next_run_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, business_id),
  FOREIGN KEY (connection_id, business_id)
    REFERENCES public.commerce_connections(id, business_id) ON DELETE CASCADE
);
CREATE INDEX commerce_sync_jobs_due_idx ON public.commerce_sync_jobs (status, next_run_at);
CREATE INDEX commerce_sync_jobs_business_idx ON public.commerce_sync_jobs (business_id);
REVOKE ALL ON public.commerce_sync_jobs FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, business_id, connection_id, kind, idempotency_key, status, attempts,
  max_attempts, next_run_at, created_at, updated_at
) ON public.commerce_sync_jobs TO authenticated;
GRANT ALL ON public.commerce_sync_jobs TO service_role;
ALTER TABLE public.commerce_sync_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "commerce_sync_jobs read" ON public.commerce_sync_jobs
  FOR SELECT TO authenticated USING (public.is_business_member(business_id));

CREATE TABLE IF NOT EXISTS public.commerce_sync_job_payloads (
  job_id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  FOREIGN KEY (job_id, business_id)
    REFERENCES public.commerce_sync_jobs(id, business_id) ON DELETE CASCADE
);
REVOKE ALL ON public.commerce_sync_job_payloads FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.commerce_sync_job_payloads TO service_role;
ALTER TABLE public.commerce_sync_job_payloads ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.external_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  connection_id uuid NOT NULL,
  external_order_id text NOT NULL,
  sale_id uuid,
  customer_id uuid,
  status text NOT NULL DEFAULT 'received'
    CHECK (status IN (
      'received','awaiting_mapping','pending_payment','payment_confirmed','processing',
      'completed','fulfilled','cancelled','payment_failed','expired','refund_pending',
      'partially_refunded','refunded','failed_reconciliation'
    )),
  payment_status text NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending','cod_pending','confirmed','failed','expired','cancelled','partially_refunded','refunded')),
  payment_method text,
  currency text NOT NULL,
  exchange_rate numeric NOT NULL CHECK (exchange_rate > 0),
  exchange_rate_source text NOT NULL DEFAULT 'provider',
  exchange_rate_at timestamptz,
  accounting_currency text NOT NULL DEFAULT 'PHP',
  accounting_subtotal numeric NOT NULL DEFAULT 0 CHECK (accounting_subtotal >= 0),
  accounting_discount numeric NOT NULL DEFAULT 0 CHECK (accounting_discount >= 0),
  accounting_shipping numeric NOT NULL DEFAULT 0 CHECK (accounting_shipping >= 0),
  accounting_tax numeric NOT NULL DEFAULT 0 CHECK (accounting_tax >= 0),
  accounting_total numeric NOT NULL DEFAULT 0 CHECK (accounting_total >= 0),
  tax_jurisdiction jsonb NOT NULL DEFAULT '{}'::jsonb,
  tax_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  external_subtotal numeric NOT NULL CHECK (external_subtotal >= 0),
  external_discount numeric NOT NULL DEFAULT 0 CHECK (external_discount >= 0),
  discount_type text NOT NULL DEFAULT 'amount' CHECK (discount_type IN ('amount','percent')),
  external_tax numeric NOT NULL DEFAULT 0 CHECK (external_tax >= 0),
  shipping_amount numeric NOT NULL DEFAULT 0 CHECK (shipping_amount >= 0),
  external_total numeric NOT NULL CHECK (external_total >= 0),
  tax_inclusive boolean NOT NULL DEFAULT false,
  warehouse_id uuid,
  hold_reason text,
  reservation_expires_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, business_id),
  UNIQUE (connection_id, external_order_id),
  UNIQUE (sale_id),
  FOREIGN KEY (connection_id, business_id)
    REFERENCES public.commerce_connections(id, business_id) ON DELETE CASCADE,
  FOREIGN KEY (sale_id, business_id)
    REFERENCES public.sales(id, business_id),
  FOREIGN KEY (customer_id, business_id)
    REFERENCES public.customers(id, business_id),
  FOREIGN KEY (warehouse_id, business_id)
    REFERENCES public.warehouses(id, business_id)
);
CREATE INDEX external_orders_business_idx ON public.external_orders (business_id, created_at DESC);
CREATE INDEX external_orders_sale_idx ON public.external_orders (sale_id);
CREATE INDEX external_orders_payment_idx ON public.external_orders (business_id, payment_status, status);
REVOKE ALL ON public.external_orders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.external_orders TO authenticated;
GRANT ALL ON public.external_orders TO service_role;
ALTER TABLE public.external_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "external_orders read" ON public.external_orders
  FOR SELECT TO authenticated USING (public.is_business_member(business_id));

CREATE TABLE IF NOT EXISTS public.commerce_order_payloads (
  external_order_id uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  raw_snapshot jsonb NOT NULL,
  customer_snapshot jsonb,
  shipping_snapshot jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (external_order_id, business_id)
    REFERENCES public.external_orders(id, business_id) ON DELETE CASCADE
);
REVOKE ALL ON public.commerce_order_payloads FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.commerce_order_payloads TO service_role;
ALTER TABLE public.commerce_order_payloads ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.external_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  external_order_id uuid NOT NULL,
  external_line_id text NOT NULL,
  external_variant_id text NOT NULL,
  listing_id uuid,
  product_id uuid,
  variant_id uuid,
  warehouse_id uuid,
  quantity numeric NOT NULL CHECK (quantity > 0),
  unit_price numeric NOT NULL CHECK (unit_price >= 0),
  line_discount numeric NOT NULL DEFAULT 0 CHECK (line_discount >= 0),
  discount_type text NOT NULL DEFAULT 'amount' CHECK (discount_type IN ('amount','percent')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, business_id),
  UNIQUE (id, business_id, external_order_id),
  UNIQUE (external_order_id, external_line_id),
  FOREIGN KEY (external_order_id, business_id)
    REFERENCES public.external_orders(id, business_id) ON DELETE CASCADE,
  FOREIGN KEY (listing_id, business_id)
    REFERENCES public.commerce_listings(id, business_id),
  FOREIGN KEY (product_id, business_id)
    REFERENCES public.products(id, business_id),
  FOREIGN KEY (variant_id, business_id, product_id)
    REFERENCES public.product_variants(id, business_id, product_id),
  FOREIGN KEY (warehouse_id, business_id)
    REFERENCES public.warehouses(id, business_id),
  CHECK (variant_id IS NULL OR product_id IS NOT NULL)
);
CREATE INDEX external_order_lines_order_idx
  ON public.external_order_lines (business_id, external_order_id);
CREATE INDEX external_order_lines_stock_idx
  ON public.external_order_lines (business_id, product_id, variant_id, warehouse_id);
REVOKE ALL ON public.external_order_lines FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.external_order_lines TO authenticated;
GRANT ALL ON public.external_order_lines TO service_role;
ALTER TABLE public.external_order_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY "external_order_lines read" ON public.external_order_lines
  FOR SELECT TO authenticated USING (public.is_business_member(business_id));

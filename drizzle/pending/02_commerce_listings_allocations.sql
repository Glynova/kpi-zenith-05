-- Phase 1 commerce: external listing ↔ Daraven SKU mapping and per-warehouse allocations.
-- Rollback (only while empty): DROP TABLE public.commerce_allocations; DROP TABLE public.commerce_listings;

CREATE TABLE public.commerce_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  connection_id uuid NOT NULL REFERENCES public.commerce_connections(id) ON DELETE CASCADE,
  external_product_id text NOT NULL,
  external_variant_id text NOT NULL,
  external_sku text,
  product_id uuid REFERENCES public.products(id),
  variant_id uuid REFERENCES public.product_variants(id),
  status text NOT NULL DEFAULT 'unmapped' CHECK (status IN ('unmapped','mapped','paused')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, external_variant_id),
  CHECK (status <> 'mapped' OR product_id IS NOT NULL)
);
CREATE INDEX commerce_listings_business_idx ON public.commerce_listings (business_id);
CREATE INDEX commerce_listings_product_idx ON public.commerce_listings (product_id, variant_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.commerce_listings TO authenticated;
GRANT ALL ON public.commerce_listings TO service_role;
ALTER TABLE public.commerce_listings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "commerce_listings read" ON public.commerce_listings FOR SELECT TO authenticated USING (public.is_business_member(business_id));
CREATE POLICY "commerce_listings insert" ON public.commerce_listings FOR INSERT TO authenticated WITH CHECK (public.can_write_business(business_id));
CREATE POLICY "commerce_listings update" ON public.commerce_listings FOR UPDATE TO authenticated USING (public.can_write_business(business_id)) WITH CHECK (public.can_write_business(business_id));
CREATE POLICY "commerce_listings delete" ON public.commerce_listings FOR DELETE TO authenticated USING (public.can_write_business(business_id));

CREATE TABLE public.commerce_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  listing_id uuid NOT NULL REFERENCES public.commerce_listings(id) ON DELETE CASCADE,
  warehouse_id uuid NOT NULL REFERENCES public.warehouses(id),
  buffer_qty numeric NOT NULL DEFAULT 0 CHECK (buffer_qty >= 0),
  max_publish_qty numeric CHECK (max_publish_qty IS NULL OR max_publish_qty >= 0),
  mode text NOT NULL DEFAULT 'share' CHECK (mode IN ('share','fixed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (listing_id, warehouse_id)
);
CREATE INDEX commerce_allocations_business_idx ON public.commerce_allocations (business_id);
CREATE INDEX commerce_allocations_warehouse_idx ON public.commerce_allocations (warehouse_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.commerce_allocations TO authenticated;
GRANT ALL ON public.commerce_allocations TO service_role;
ALTER TABLE public.commerce_allocations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "commerce_allocations read" ON public.commerce_allocations FOR SELECT TO authenticated USING (public.is_business_member(business_id));
CREATE POLICY "commerce_allocations insert" ON public.commerce_allocations FOR INSERT TO authenticated WITH CHECK (public.can_write_business(business_id));
CREATE POLICY "commerce_allocations update" ON public.commerce_allocations FOR UPDATE TO authenticated USING (public.can_write_business(business_id)) WITH CHECK (public.can_write_business(business_id));
CREATE POLICY "commerce_allocations delete" ON public.commerce_allocations FOR DELETE TO authenticated USING (public.can_write_business(business_id));

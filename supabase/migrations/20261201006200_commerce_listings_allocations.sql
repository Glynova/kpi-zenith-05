-- Ordered copy of drizzle/pending/02_commerce_listings_allocations.sql

-- Commerce listings and allocation rules.
-- Rollback (only while empty): DROP TABLE public.commerce_allocations; DROP TABLE public.commerce_listings;

CREATE UNIQUE INDEX IF NOT EXISTS products_id_business_uq
  ON public.products (id, business_id);
CREATE UNIQUE INDEX IF NOT EXISTS product_variants_id_business_product_uq
  ON public.product_variants (id, business_id, product_id);
CREATE UNIQUE INDEX IF NOT EXISTS warehouses_id_business_uq
  ON public.warehouses (id, business_id);

CREATE TABLE IF NOT EXISTS public.commerce_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  connection_id uuid NOT NULL,
  external_product_id text NOT NULL,
  external_variant_id text NOT NULL,
  external_sku text,
  product_id uuid,
  variant_id uuid,
  status text NOT NULL DEFAULT 'unmapped' CHECK (status IN ('unmapped','mapped','paused')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, business_id),
  UNIQUE (connection_id, external_variant_id),
  FOREIGN KEY (connection_id, business_id)
    REFERENCES public.commerce_connections(id, business_id) ON DELETE CASCADE,
  FOREIGN KEY (product_id, business_id)
    REFERENCES public.products(id, business_id),
  FOREIGN KEY (variant_id, business_id, product_id)
    REFERENCES public.product_variants(id, business_id, product_id),
  CHECK (status <> 'mapped' OR product_id IS NOT NULL)
);
CREATE INDEX commerce_listings_business_idx ON public.commerce_listings (business_id);
CREATE INDEX commerce_listings_product_idx ON public.commerce_listings (business_id, product_id, variant_id);
REVOKE ALL ON public.commerce_listings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.commerce_listings TO authenticated;
GRANT ALL ON public.commerce_listings TO service_role;
ALTER TABLE public.commerce_listings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "commerce_listings read" ON public.commerce_listings
  FOR SELECT TO authenticated USING (public.is_business_member(business_id));
CREATE POLICY "commerce_listings insert" ON public.commerce_listings
  FOR INSERT TO authenticated WITH CHECK (public.is_business_admin(business_id));
CREATE POLICY "commerce_listings update" ON public.commerce_listings
  FOR UPDATE TO authenticated USING (public.is_business_admin(business_id))
  WITH CHECK (public.is_business_admin(business_id));
CREATE POLICY "commerce_listings delete" ON public.commerce_listings
  FOR DELETE TO authenticated USING (public.is_business_admin(business_id));

CREATE OR REPLACE FUNCTION public.guard_commerce_listing_mapping()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.status = 'mapped' AND NEW.variant_id IS NULL
     AND EXISTS (SELECT 1 FROM public.product_variants v WHERE v.product_id = NEW.product_id) THEN
    RAISE EXCEPTION 'A mapped listing for a variant product must select a product variant';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER commerce_listing_mapping_guard
  BEFORE INSERT OR UPDATE OF product_id, variant_id, status
  ON public.commerce_listings
  FOR EACH ROW EXECUTE FUNCTION public.guard_commerce_listing_mapping();
REVOKE ALL ON FUNCTION public.guard_commerce_listing_mapping() FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.commerce_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  listing_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  buffer_qty numeric NOT NULL DEFAULT 0 CHECK (buffer_qty >= 0),
  max_publish_qty numeric CHECK (max_publish_qty IS NULL OR max_publish_qty >= 0),
  mode text NOT NULL DEFAULT 'share' CHECK (mode IN ('share','fixed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (listing_id, warehouse_id),
  CHECK (mode <> 'fixed' OR max_publish_qty IS NOT NULL),
  FOREIGN KEY (listing_id, business_id)
    REFERENCES public.commerce_listings(id, business_id) ON DELETE CASCADE,
  FOREIGN KEY (warehouse_id, business_id)
    REFERENCES public.warehouses(id, business_id)
);
CREATE INDEX commerce_allocations_business_idx ON public.commerce_allocations (business_id);
CREATE INDEX commerce_allocations_warehouse_idx ON public.commerce_allocations (business_id, warehouse_id);
REVOKE ALL ON public.commerce_allocations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.commerce_allocations TO authenticated;
GRANT ALL ON public.commerce_allocations TO service_role;
ALTER TABLE public.commerce_allocations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "commerce_allocations read" ON public.commerce_allocations
  FOR SELECT TO authenticated USING (public.is_business_member(business_id));
CREATE POLICY "commerce_allocations insert" ON public.commerce_allocations
  FOR INSERT TO authenticated WITH CHECK (public.is_business_admin(business_id));
CREATE POLICY "commerce_allocations update" ON public.commerce_allocations
  FOR UPDATE TO authenticated USING (public.is_business_admin(business_id))
  WITH CHECK (public.is_business_admin(business_id));
CREATE POLICY "commerce_allocations delete" ON public.commerce_allocations
  FOR DELETE TO authenticated USING (public.is_business_admin(business_id));

-- Multi-Jurisdiction United States Sales Tax Engine
-- Safe, additive, idempotent migration compatible with existing Daraven multi-tenant RLS.

CREATE TABLE IF NOT EXISTS public.product_tax_categories (
  code TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  description TEXT NOT NULL,
  default_taxable BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.product_tax_categories (code, label, description, default_taxable, sort_order)
VALUES
  ('TAXABLE_GOODS', 'Taxable Goods', 'Standard tangible retail goods taxed at the combined rate.', true, 1),
  ('EXEMPT_GROCERY', 'Exempt Grocery', 'Unprepared food items exempt or reduced in many states.', false, 2),
  ('CLOTHING_EXEMPT', 'Exempt Clothing', 'Apparel exempt in qualifying jurisdictions.', false, 3),
  ('DIGITAL_GOODS_SAAS', 'Digital Goods / SaaS', 'Software downloads or cloud subscriptions.', true, 4),
  ('NON_TAXABLE_SERVICE', 'Non-Taxable Service', 'Labor or professional services exempt in most states.', false, 5)
ON CONFLICT (code) DO UPDATE SET
  label = EXCLUDED.label,
  description = EXCLUDED.description,
  default_taxable = EXCLUDED.default_taxable,
  sort_order = EXCLUDED.sort_order;

ALTER TABLE public.product_tax_categories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "product_tax_categories read" ON public.product_tax_categories;
CREATE POLICY "product_tax_categories read"
  ON public.product_tax_categories FOR SELECT TO authenticated, anon USING (true);
GRANT SELECT ON public.product_tax_categories TO authenticated, anon;
GRANT ALL ON public.product_tax_categories TO service_role;

CREATE TABLE IF NOT EXISTS public.tax_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT 'US',
  state_code TEXT,
  city TEXT,
  county TEXT,
  postal_code TEXT,
  preset_key TEXT,
  sourcing_rule TEXT NOT NULL DEFAULT 'ORIGIN' CHECK (sourcing_rule IN ('ORIGIN', 'DESTINATION')),
  combined_rate NUMERIC(8, 5) NOT NULL DEFAULT 0 CHECK (combined_rate >= 0 AND combined_rate <= 100),
  is_active BOOLEAN NOT NULL DEFAULT true,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tax_groups_business_idx ON public.tax_groups (business_id);

CREATE TABLE IF NOT EXISTS public.tax_components (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  tax_group_id UUID NOT NULL REFERENCES public.tax_groups(id) ON DELETE CASCADE,
  component_type TEXT NOT NULL CHECK (component_type IN ('STATE', 'COUNTY', 'CITY', 'SPECIAL_DISTRICT')),
  label TEXT NOT NULL,
  rate_percent NUMERIC(8, 5) NOT NULL DEFAULT 0 CHECK (rate_percent >= 0 AND rate_percent <= 100),
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tax_components_group_idx ON public.tax_components (tax_group_id);
CREATE INDEX IF NOT EXISTS tax_components_business_idx ON public.tax_components (business_id);

CREATE OR REPLACE FUNCTION public.recompute_tax_group_combined_rate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_group_id UUID;
BEGIN
  v_group_id := COALESCE(NEW.tax_group_id, OLD.tax_group_id);
  UPDATE public.tax_groups g
  SET combined_rate = COALESCE(
        (SELECT SUM(c.rate_percent) FROM public.tax_components c WHERE c.tax_group_id = v_group_id AND c.is_active = true),
        0
      ),
      updated_at = now()
  WHERE g.id = v_group_id;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_recompute_tax_group_rate ON public.tax_components;
CREATE TRIGGER trg_recompute_tax_group_rate
  AFTER INSERT OR UPDATE OR DELETE ON public.tax_components
  FOR EACH ROW EXECUTE FUNCTION public.recompute_tax_group_combined_rate();

CREATE TABLE IF NOT EXISTS public.tenant_tax_settings (
  business_id UUID PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  country_code TEXT NOT NULL DEFAULT 'US',
  state_code TEXT,
  city TEXT,
  county TEXT,
  postal_code TEXT,
  sourcing_rule TEXT NOT NULL DEFAULT 'ORIGIN' CHECK (sourcing_rule IN ('ORIGIN', 'DESTINATION')),
  tax_inclusive_pricing BOOLEAN NOT NULL DEFAULT false,
  default_tax_group_id UUID REFERENCES public.tax_groups(id) ON DELETE SET NULL,
  preset_key TEXT,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.invoice_tax_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL DEFAULT 'pos_sale' CHECK (document_type IN ('pos_sale', 'invoice', 'credit_note')),
  document_id TEXT NOT NULL,
  document_number TEXT,
  document_date DATE NOT NULL DEFAULT CURRENT_DATE,
  tax_group_id UUID REFERENCES public.tax_groups(id) ON DELETE SET NULL,
  tax_group_name TEXT,
  component_type TEXT NOT NULL CHECK (component_type IN ('STATE', 'COUNTY', 'CITY', 'SPECIAL_DISTRICT')),
  label TEXT NOT NULL,
  rate_percent NUMERIC(8, 5) NOT NULL DEFAULT 0,
  gross_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  exempt_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  taxable_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  sourcing_rule TEXT NOT NULL DEFAULT 'ORIGIN' CHECK (sourcing_rule IN ('ORIGIN', 'DESTINATION')),
  state_code TEXT,
  tax_exempt BOOLEAN NOT NULL DEFAULT false,
  exemption_certificate_no TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoice_tax_lines_biz_date_idx ON public.invoice_tax_lines (business_id, document_date DESC);
CREATE INDEX IF NOT EXISTS invoice_tax_lines_doc_idx ON public.invoice_tax_lines (business_id, document_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'products') THEN
    ALTER TABLE public.products ADD COLUMN IF NOT EXISTS taxability_category TEXT NOT NULL DEFAULT 'TAXABLE_GOODS';
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_taxability_category_check') THEN
      ALTER TABLE public.products ADD CONSTRAINT products_taxability_category_check
        CHECK (taxability_category IN ('TAXABLE_GOODS', 'EXEMPT_GROCERY', 'CLOTHING_EXEMPT', 'DIGITAL_GOODS_SAAS', 'NON_TAXABLE_SERVICE'));
    END IF;
    UPDATE public.products SET taxability_category = 'TAXABLE_GOODS' WHERE taxability_category IS NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'customers') THEN
    ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS tax_exempt_id TEXT;
  END IF;
END;
$$;

ALTER TABLE public.tax_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_tax_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_tax_lines ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.tax_groups, public.tax_components, public.tenant_tax_settings, public.invoice_tax_lines FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tax_groups, public.tax_components, public.tenant_tax_settings, public.invoice_tax_lines TO authenticated;
GRANT ALL ON public.tax_groups, public.tax_components, public.tenant_tax_settings, public.invoice_tax_lines TO service_role;

DROP POLICY IF EXISTS "tax_groups read" ON public.tax_groups;
DROP POLICY IF EXISTS "tax_groups insert" ON public.tax_groups;
DROP POLICY IF EXISTS "tax_groups update" ON public.tax_groups;
DROP POLICY IF EXISTS "tax_groups delete" ON public.tax_groups;
CREATE POLICY "tax_groups read" ON public.tax_groups FOR SELECT TO authenticated USING (public.is_business_member(business_id));
CREATE POLICY "tax_groups insert" ON public.tax_groups FOR INSERT TO authenticated WITH CHECK (public.is_business_admin(business_id));
CREATE POLICY "tax_groups update" ON public.tax_groups FOR UPDATE TO authenticated USING (public.is_business_admin(business_id)) WITH CHECK (public.is_business_admin(business_id));
CREATE POLICY "tax_groups delete" ON public.tax_groups FOR DELETE TO authenticated USING (public.is_business_admin(business_id));

DROP POLICY IF EXISTS "tax_components read" ON public.tax_components;
DROP POLICY IF EXISTS "tax_components insert" ON public.tax_components;
DROP POLICY IF EXISTS "tax_components update" ON public.tax_components;
DROP POLICY IF EXISTS "tax_components delete" ON public.tax_components;
CREATE POLICY "tax_components read" ON public.tax_components FOR SELECT TO authenticated USING (public.is_business_member(business_id));
CREATE POLICY "tax_components insert" ON public.tax_components FOR INSERT TO authenticated WITH CHECK (public.is_business_admin(business_id));
CREATE POLICY "tax_components update" ON public.tax_components FOR UPDATE TO authenticated USING (public.is_business_admin(business_id)) WITH CHECK (public.is_business_admin(business_id));
CREATE POLICY "tax_components delete" ON public.tax_components FOR DELETE TO authenticated USING (public.is_business_admin(business_id));

DROP POLICY IF EXISTS "tenant_tax_settings read" ON public.tenant_tax_settings;
DROP POLICY IF EXISTS "tenant_tax_settings insert" ON public.tenant_tax_settings;
DROP POLICY IF EXISTS "tenant_tax_settings update" ON public.tenant_tax_settings;
DROP POLICY IF EXISTS "tenant_tax_settings delete" ON public.tenant_tax_settings;
CREATE POLICY "tenant_tax_settings read" ON public.tenant_tax_settings FOR SELECT TO authenticated USING (public.is_business_member(business_id));
CREATE POLICY "tenant_tax_settings insert" ON public.tenant_tax_settings FOR INSERT TO authenticated WITH CHECK (public.is_business_admin(business_id));
CREATE POLICY "tenant_tax_settings update" ON public.tenant_tax_settings FOR UPDATE TO authenticated USING (public.is_business_admin(business_id)) WITH CHECK (public.is_business_admin(business_id));
CREATE POLICY "tenant_tax_settings delete" ON public.tenant_tax_settings FOR DELETE TO authenticated USING (public.is_business_admin(business_id));

DROP POLICY IF EXISTS "invoice_tax_lines read" ON public.invoice_tax_lines;
DROP POLICY IF EXISTS "invoice_tax_lines insert" ON public.invoice_tax_lines;
DROP POLICY IF EXISTS "invoice_tax_lines update" ON public.invoice_tax_lines;
DROP POLICY IF EXISTS "invoice_tax_lines delete" ON public.invoice_tax_lines;
CREATE POLICY "invoice_tax_lines read" ON public.invoice_tax_lines FOR SELECT TO authenticated USING (public.is_business_member(business_id));
CREATE POLICY "invoice_tax_lines insert" ON public.invoice_tax_lines FOR INSERT TO authenticated WITH CHECK (public.is_business_member(business_id));
CREATE POLICY "invoice_tax_lines update" ON public.invoice_tax_lines FOR UPDATE TO authenticated USING (public.is_business_admin(business_id)) WITH CHECK (public.is_business_admin(business_id));
CREATE POLICY "invoice_tax_lines delete" ON public.invoice_tax_lines FOR DELETE TO authenticated USING (public.is_business_admin(business_id));

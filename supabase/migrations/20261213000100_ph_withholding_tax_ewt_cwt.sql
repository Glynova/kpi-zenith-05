-- Philippine Withholding Tax (EWT & CWT) Module
-- Additive, idempotent migration strictly preserving existing multi-tenant RLS and immutability rules.
-- Scoped cleanly via data-driven country packs (PH only when enabled/selected).

-- 1) Seed full standard BIR EWT ATC catalog into withholding_tax_categories
-- (Inserts only missing ATCs; never modifies existing locked rows)
INSERT INTO public.withholding_tax_categories (
  id, country_code, atc_code, name, rate, applies_to, form_code, valid_from, version, is_locked, issuance_note
) VALUES
  ('30000000-0000-4000-8000-000000000101', 'PH', 'WC158', 'Purchase of Goods — Corporate (Top Withholding Agent)', 1.0000, 'goods', '2307', DATE '2024-01-01', 1, true, '1% EWT on purchase of goods by Top Withholding Agents (RR 11-2018)'),
  ('30000000-0000-4000-8000-000000000102', 'PH', 'WI158', 'Purchase of Goods — Individual (Top Withholding Agent)', 1.0000, 'goods', '2307', DATE '2024-01-01', 1, true, '1% EWT on purchase of goods by Top Withholding Agents (RR 11-2018)'),
  ('30000000-0000-4000-8000-000000000103', 'PH', 'WC160', 'Purchase of Services / Contractors — Corporate (TWA)', 2.0000, 'services', '2307', DATE '2024-01-01', 1, true, '2% EWT on purchase of services by Top Withholding Agents (RR 11-2018)'),
  ('30000000-0000-4000-8000-000000000104', 'PH', 'WI160', 'Purchase of Services / Contractors — Individual (TWA)', 2.0000, 'services', '2307', DATE '2024-01-01', 1, true, '2% EWT on purchase of services by Top Withholding Agents (RR 11-2018)'),
  ('30000000-0000-4000-8000-000000000105', 'PH', 'WC100', 'Rentals (Real / Personal Property) — Corporate', 5.0000, 'rent', '2307', DATE '2024-01-01', 1, true, '5% EWT on gross rental payments to corporate lessors'),
  ('30000000-0000-4000-8000-000000000107', 'PH', 'WI100', 'Rentals (Real / Personal Property) — Individual', 5.0000, 'rent', '2307', DATE '2024-01-01', 1, true, '5% EWT on gross rental payments to individual lessors'),
  ('30000000-0000-4000-8000-000000000106', 'PH', 'WI010', 'Professional / Talent Fees — Individual (<= P3M annual gross)', 5.0000, 'professional', '2307', DATE '2024-01-01', 1, true, '5% EWT for individual professionals with sworn declaration <= P3M'),
  ('30000000-0000-4000-8000-000000000108', 'PH', 'WI011', 'Professional / Talent Fees — Individual (> P3M annual gross)', 10.0000, 'professional', '2307', DATE '2024-01-01', 1, true, '10% EWT for individual professionals exceeding P3M annual gross'),
  ('30000000-0000-4000-8000-000000000109', 'PH', 'WC010', 'Professional / Talent Fees — Corporate (<= P720k annual gross)', 10.0000, 'professional', '2307', DATE '2024-01-01', 1, true, '10% EWT for corporate professionals with <= P720k gross'),
  ('30000000-0000-4000-8000-000000000110', 'PH', 'WC011', 'Professional / Talent Fees — Corporate (> P720k annual gross)', 15.0000, 'professional', '2307', DATE '2024-01-01', 1, true, '15% EWT for corporate professionals exceeding P720k gross')
ON CONFLICT (country_code, atc_code, version) DO NOTHING;

-- 2) Tenant-editable ATC table (overrides & custom BIR ATC codes per business)
CREATE TABLE IF NOT EXISTS public.business_withholding_atcs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  preset_category_id uuid REFERENCES public.withholding_tax_categories(id),
  atc_code text NOT NULL,
  name text NOT NULL,
  rate numeric(8,4) NOT NULL DEFAULT 0 CHECK (rate >= 0 AND rate <= 100),
  applies_to text NOT NULL DEFAULT 'services' CHECK (applies_to IN ('goods', 'services', 'rent', 'professional', 'all')),
  payee_type text NOT NULL DEFAULT 'all' CHECK (payee_type IN ('individual', 'corporate', 'all')),
  form_code text NOT NULL DEFAULT '2307',
  is_twa_only boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  is_archived boolean NOT NULL DEFAULT false,
  issuance_note text NOT NULL DEFAULT 'BIR Expanded Withholding Tax ATC',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, atc_code)
);

CREATE INDEX IF NOT EXISTS business_withholding_atcs_biz_idx
  ON public.business_withholding_atcs (business_id, atc_code);

CREATE OR REPLACE FUNCTION public.guard_business_withholding_atcs()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Hard deletion of withholding ATCs is prohibited; set is_archived = true instead.';
  END IF;
  NEW.atc_code := upper(btrim(NEW.atc_code));
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_business_withholding_atcs ON public.business_withholding_atcs;
CREATE TRIGGER trg_guard_business_withholding_atcs
  BEFORE INSERT OR UPDATE OR DELETE ON public.business_withholding_atcs
  FOR EACH ROW EXECUTE FUNCTION public.guard_business_withholding_atcs();

ALTER TABLE public.business_withholding_atcs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "members read business withholding atcs" ON public.business_withholding_atcs;
CREATE POLICY "members read business withholding atcs"
  ON public.business_withholding_atcs FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

DROP POLICY IF EXISTS "tax admins write business withholding atcs" ON public.business_withholding_atcs;
CREATE POLICY "tax admins write business withholding atcs"
  ON public.business_withholding_atcs FOR ALL TO authenticated
  USING (public.can_manage_tax_settings(business_id))
  WITH CHECK (public.can_manage_tax_settings(business_id));

-- 3) Supplier & Customer tax classification fields
ALTER TABLE public.suppliers
  ADD COLUMN IF NOT EXISTS vat_registered boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS taxpayer_classification text NOT NULL DEFAULT 'corporate',
  ADD COLUMN IF NOT EXISTS default_ewt_atc text;

ALTER TABLE public.suppliers DROP CONSTRAINT IF EXISTS suppliers_taxpayer_classification_check;
ALTER TABLE public.suppliers
  ADD CONSTRAINT suppliers_taxpayer_classification_check
  CHECK (taxpayer_classification IN ('individual', 'corporate'));

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS is_withholding_agent boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS default_cwt_atc text;

-- 4) Accounts Payable (Supplier Bills) EWT & Form 2307 columns
ALTER TABLE public.accounts_payable
  ADD COLUMN IF NOT EXISTS subject_to_ewt boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS vendor_vat_registered boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ewt_atc_code text,
  ADD COLUMN IF NOT EXISTS ewt_rate numeric(8,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_base_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS input_vat_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ewt_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS net_payable_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS form_2307_number text,
  ADD COLUMN IF NOT EXISTS form_2307_issued_at timestamptz,
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS journal_entry_id uuid REFERENCES public.journal_entries(id);

-- 5) Expenses EWT & Form 2307 columns
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS supplier_id uuid REFERENCES public.suppliers(id),
  ADD COLUMN IF NOT EXISTS supplier_tin text,
  ADD COLUMN IF NOT EXISTS subject_to_ewt boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS vendor_vat_registered boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ewt_atc_code text,
  ADD COLUMN IF NOT EXISTS ewt_rate numeric(8,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_base_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS input_vat_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ewt_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS net_payable_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS form_2307_number text,
  ADD COLUMN IF NOT EXISTS form_2307_issued_at timestamptz,
  ADD COLUMN IF NOT EXISTS journal_entry_id uuid REFERENCES public.journal_entries(id);

-- 6) Invoices Estimated CWT columns
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS show_estimated_cwt boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS estimated_cwt_atc text,
  ADD COLUMN IF NOT EXISTS estimated_cwt_rate numeric(8,4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS estimated_cwt_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS vat_registered_snapshot boolean NOT NULL DEFAULT false;

-- 7) AR / Invoice Creditable Withholding Tax (CWT) Collections & Form 2307 tracking
CREATE TABLE IF NOT EXISTS public.withholding_cwt_collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  source_type text NOT NULL CHECK (source_type IN ('invoice', 'ar_balance')),
  invoice_id uuid REFERENCES public.invoices(id),
  ar_id uuid REFERENCES public.accounts_receivable(id),
  customer_id uuid REFERENCES public.customers(id),
  customer_name text NOT NULL,
  customer_tin text,
  document_number text,
  collection_date date NOT NULL DEFAULT CURRENT_DATE,
  payment_method text NOT NULL DEFAULT 'Cash',
  gross_settled numeric(14,2) NOT NULL DEFAULT 0 CHECK (gross_settled >= 0),
  cash_collected numeric(14,2) NOT NULL DEFAULT 0 CHECK (cash_collected >= 0),
  tax_base_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax_base_amount >= 0),
  cwt_atc_code text,
  cwt_rate numeric(8,4) NOT NULL DEFAULT 0 CHECK (cwt_rate >= 0 AND cwt_rate <= 100),
  cwt_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (cwt_amount >= 0),
  form_2307_ref text,
  attachment_path text,
  certificate_status text NOT NULL DEFAULT 'pending_2307' CHECK (certificate_status IN ('pending_2307', 'collected')),
  journal_entry_id uuid REFERENCES public.journal_entries(id),
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  manila_created_at timestamp without time zone NOT NULL DEFAULT public.manila_now(),
  CHECK (abs((cash_collected + cwt_amount) - gross_settled) <= 0.02)
);

CREATE INDEX IF NOT EXISTS withholding_cwt_collections_biz_date_idx
  ON public.withholding_cwt_collections (business_id, collection_date DESC);

ALTER TABLE public.withholding_cwt_collections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "members read cwt collections" ON public.withholding_cwt_collections;
CREATE POLICY "members read cwt collections"
  ON public.withholding_cwt_collections FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

DROP POLICY IF EXISTS "writers insert cwt collections" ON public.withholding_cwt_collections;
CREATE POLICY "writers insert cwt collections"
  ON public.withholding_cwt_collections FOR INSERT TO authenticated
  WITH CHECK (public.can_write_business(business_id));

DROP POLICY IF EXISTS "writers update cwt collections" ON public.withholding_cwt_collections;
CREATE POLICY "writers update cwt collections"
  ON public.withholding_cwt_collections FOR UPDATE TO authenticated
  USING (public.can_write_business(business_id))
  WITH CHECK (public.can_write_business(business_id));

-- 8) Extend document_tax_snapshots document_type check for AP/AR/Invoice/Expense
ALTER TABLE public.document_tax_snapshots
  DROP CONSTRAINT IF EXISTS document_tax_snapshots_document_type_check;
ALTER TABLE public.document_tax_snapshots
  ADD CONSTRAINT document_tax_snapshots_document_type_check
  CHECK (document_type IN (
    'sale', 'pos_sale', 'return', 'purchase_order', 'goods_receipt', 'disbursement',
    'ap_bill', 'expense', 'invoice', 'ar_collection'
  ));

-- 9) Allow PDF uploads inside tenant-isolated product-images bucket for BIR 2307 certificate scans
UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'application/pdf'
]
WHERE id = 'product-images';

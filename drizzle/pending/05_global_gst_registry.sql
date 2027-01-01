-- =============================================================================
-- DRAFT / REVIEW-ONLY MIGRATION — NOT YET APPLIED TO LIVE DATABASE
-- File: drizzle/pending/05_global_gst_registry.sql
-- Purpose: Global GST / Indirect Tax Regime Registry, Versioned Rates,
--          Admin Review Gate, Multi-Registration Profiles, and Immutable
--          Multi-Component Tax Document Snapshots.
--
-- Financial Precision Rule:
--   All monetary values and tax rates use PostgreSQL NUMERIC (never FLOAT/DOUBLE).
--   Application calculations use exact BigInt scaled decimals (src/lib/tax/gst).
--
-- Do NOT add this file to drizzle/migrations/meta/_journal.json until reviewed,
-- verified on staging, and approved by a database owner.
-- =============================================================================

-- 1. Global Tax Regime Registry (one row per supported country localization)
CREATE TABLE IF NOT EXISTS public.tax_regime_registry (
  country_code           CHAR(2) PRIMARY KEY,
  country_name           TEXT NOT NULL,
  configuration_title    TEXT NOT NULL,
  official_terminology   TEXT NOT NULL,
  is_gst_primary         BOOLEAN NOT NULL DEFAULT false,
  primary_regime         TEXT NOT NULL CHECK (
    primary_regime IN (
      'gst', 'vat', 'sales_tax', 'hst', 'pst', 'qst', 'sst',
      'excise', 'percentage_tax', 'supplementary_duty', 'turnover_tax', 'other'
    )
  ),
  currency_code          CHAR(3) NOT NULL,
  default_pricing_mode   TEXT NOT NULL CHECK (default_pricing_mode IN ('inclusive', 'exclusive')),
  default_rounding_mode  TEXT NOT NULL CHECK (default_rounding_mode IN ('HALF_UP', 'HALF_EVEN', 'DOWN', 'UP')),
  authority_name         TEXT NOT NULL,
  authority_acronym      TEXT NOT NULL,
  official_source_url    TEXT NOT NULL,
  verification_status    TEXT NOT NULL CHECK (verification_status IN ('verified_official', 'requires_review')),
  module_version         TEXT NOT NULL,
  effective_from         DATE NOT NULL,
  last_verified_at       DATE NOT NULL,
  supports_multi_reg     BOOLEAN NOT NULL DEFAULT false,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Versioned Tax Rates (forward-only effective dating; never overwrite historical rows)
CREATE TABLE IF NOT EXISTS public.tax_rate_versions (
  id                     TEXT PRIMARY KEY,
  country_code           CHAR(2) NOT NULL REFERENCES public.tax_regime_registry(country_code),
  jurisdiction_code      TEXT NOT NULL,
  business_id            UUID NULL, -- NULL = global baseline; non-NULL = tenant-approved override
  supply_type            TEXT NOT NULL CHECK (supply_type IN ('all', 'goods', 'services')),
  classification         TEXT NOT NULL CHECK (
    classification IN (
      'standard_rated', 'reduced_rated', 'zero_rated', 'gst_free', 'exempt',
      'input_taxed', 'out_of_scope', 'reverse_charge', 'composition',
      'import_tax', 'export_tax', 'special_levy'
    )
  ),
  transaction_scope      TEXT NOT NULL DEFAULT 'all' CHECK (
    transaction_scope IN ('all', 'intra_state', 'inter_state', 'import', 'export')
  ),
  rate_percent           NUMERIC(10, 6) NOT NULL CHECK (rate_percent >= 0),
  components_json        JSONB NOT NULL DEFAULT '[]'::jsonb,
  effective_from         DATE NOT NULL,
  effective_to           DATE NULL,
  version                INTEGER NOT NULL CHECK (version >= 1),
  label                  TEXT NOT NULL,
  source_url             TEXT NOT NULL,
  verification_status    TEXT NOT NULL CHECK (verification_status IN ('verified_official', 'requires_review')),
  approval_status        TEXT NOT NULL CHECK (
    approval_status IN ('draft', 'pending_review', 'approved', 'rejected', 'superseded')
  ),
  review_notes           TEXT NULL,
  reviewed_by            TEXT NULL,
  reviewed_at            TIMESTAMPTZ NULL,
  last_verified_at       DATE NOT NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_effective_range CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE INDEX IF NOT EXISTS idx_tax_rate_versions_lookup
  ON public.tax_rate_versions (country_code, jurisdiction_code, classification, approval_status, effective_from);

CREATE INDEX IF NOT EXISTS idx_tax_rate_versions_tenant
  ON public.tax_rate_versions (business_id, country_code);

-- 3. Admin Review Gate for Draft Rate Changes
CREATE TABLE IF NOT EXISTS public.tax_rate_change_reviews (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id            UUID NOT NULL,
  base_rate_version_id   TEXT NOT NULL REFERENCES public.tax_rate_versions(id),
  country_code           CHAR(2) NOT NULL REFERENCES public.tax_regime_registry(country_code),
  jurisdiction_code      TEXT NOT NULL,
  proposed_rate_percent  NUMERIC(10, 6) NOT NULL CHECK (proposed_rate_percent >= 0),
  proposed_components    JSONB NOT NULL DEFAULT '[]'::jsonb,
  effective_from         DATE NOT NULL,
  reason                 TEXT NOT NULL,
  source_url             TEXT NOT NULL,
  status                 TEXT NOT NULL DEFAULT 'pending_review' CHECK (
    status IN ('pending_review', 'approved', 'rejected')
  ),
  requested_by           TEXT NOT NULL,
  requested_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by            TEXT NULL,
  reviewed_at            TIMESTAMPTZ NULL,
  review_notes           TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_tax_rate_change_reviews_business
  ON public.tax_rate_change_reviews (business_id, status, requested_at DESC);

-- 4. Multi-Registration Tenant Tax Profiles (per country/jurisdiction/location/goods vs services)
CREATE TABLE IF NOT EXISTS public.business_tax_registrations (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id            UUID NOT NULL,
  country_code           CHAR(2) NOT NULL REFERENCES public.tax_regime_registry(country_code),
  location_code          TEXT NULL,
  jurisdiction_code      TEXT NOT NULL,
  authority_acronym      TEXT NOT NULL,
  registration_type      TEXT NOT NULL CHECK (
    registration_type IN ('primary', 'goods', 'services', 'provincial', 'ovr', 'composition')
  ),
  identifier_key         TEXT NOT NULL,
  identifier_value       TEXT NOT NULL,
  effective_from         DATE NOT NULL,
  is_active              BOOLEAN NOT NULL DEFAULT true,
  notes                  TEXT NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_business_tax_registrations_tenant
  ON public.business_tax_registrations (business_id, country_code, is_active);

-- 5. Immutable Frozen Tax Snapshot Component Breakdown (NUMERIC precision)
CREATE TABLE IF NOT EXISTS public.tax_snapshot_components (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id            UUID NOT NULL,
  document_id            TEXT NOT NULL,
  document_type          TEXT NOT NULL CHECK (
    document_type IN ('sale', 'invoice', 'receipt', 'purchase', 'credit_note', 'checkout')
  ),
  document_date          DATE NOT NULL,
  country_code           CHAR(2) NOT NULL REFERENCES public.tax_regime_registry(country_code),
  jurisdiction_code      TEXT NOT NULL,
  currency_code          CHAR(3) NOT NULL,
  direction              TEXT NOT NULL CHECK (direction IN ('sales', 'purchases')),
  component_code         TEXT NOT NULL,
  rate_percent           NUMERIC(10, 6) NOT NULL,
  taxable_base           NUMERIC(20, 4) NOT NULL,
  tax_amount             NUMERIC(20, 4) NOT NULL,
  creditable_amount      NUMERIC(20, 4) NOT NULL DEFAULT 0,
  non_creditable_amount  NUMERIC(20, 4) NOT NULL DEFAULT 0,
  is_reverse_charge      BOOLEAN NOT NULL DEFAULT false,
  is_compound            BOOLEAN NOT NULL DEFAULT false,
  rate_version_id        TEXT NULL REFERENCES public.tax_rate_versions(id),
  module_version         TEXT NOT NULL,
  frozen_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tax_snapshot_components_tenant_period
  ON public.tax_snapshot_components (business_id, country_code, document_date);

-- Immutability guard: frozen tax snapshot components cannot be updated or deleted.
CREATE OR REPLACE FUNCTION public.prevent_tax_snapshot_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'tax_snapshot_components rows are immutable once frozen.';
END;
$$;

DROP TRIGGER IF EXISTS trg_tax_snapshot_components_immutable ON public.tax_snapshot_components;
CREATE TRIGGER trg_tax_snapshot_components_immutable
  BEFORE UPDATE OR DELETE ON public.tax_snapshot_components
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_tax_snapshot_mutation();

-- 6. Row-Level Security (strict tenant isolation)
ALTER TABLE public.tax_regime_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_rate_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_rate_change_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_tax_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_snapshot_components ENABLE ROW LEVEL SECURITY;

-- Public read on global regime metadata
CREATE POLICY tax_regime_registry_read_all
  ON public.tax_regime_registry FOR SELECT
  USING (true);

-- Approved/superseded global rates readable by authenticated users; tenant overrides scoped by business_id
CREATE POLICY tax_rate_versions_read_scoped
  ON public.tax_rate_versions FOR SELECT
  USING (
    (business_id IS NULL AND approval_status IN ('approved', 'superseded'))
    OR (business_id = auth.uid())
  );

-- Tenant isolation policies (adapt auth claim helper to workspace membership helper before deploy)
CREATE POLICY tax_rate_change_reviews_tenant_isolation
  ON public.tax_rate_change_reviews
  USING (business_id::text = current_setting('app.current_business_id', true));

CREATE POLICY business_tax_registrations_tenant_isolation
  ON public.business_tax_registrations
  USING (business_id::text = current_setting('app.current_business_id', true));

CREATE POLICY tax_snapshot_components_tenant_isolation
  ON public.tax_snapshot_components
  USING (business_id::text = current_setting('app.current_business_id', true));

-- ============================================================================
-- Daraven ERP — Idempotent Base Schema (Reconstructed from canonical types.ts)
-- Target project: pjbnnblwmwnijfhgqyeq (https://pjbnnblwmwnijfhgqyeq.supabase.co)
--
-- Guarantees:
--   * Strictly excludes old auth.users, profiles, sessions, and user credentials.
--   * Uses IF NOT EXISTS / CREATE OR REPLACE / guarded constraints throughout.
--   * Safe to run on an empty or partially provisioned Supabase database.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Enum: public.app_role
DO $$
BEGIN
  CREATE TYPE public.app_role AS ENUM ('owner', 'admin', 'manager', 'accountant', 'cashier', 'inventory_staff', 'warehouse_staff', 'employee', 'auditor', 'hr');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Shared updated_at trigger helper
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;

CREATE TABLE IF NOT EXISTS public.accounts_payable (
  amount numeric NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  due_date date,
  ewt_amount numeric NOT NULL DEFAULT 0,
  ewt_atc_code text,
  ewt_rate numeric NOT NULL DEFAULT 0,
  form_2307_issued_at timestamptz,
  form_2307_number text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  input_vat_amount numeric NOT NULL DEFAULT 0,
  journal_entry_id uuid,
  net_payable_amount numeric NOT NULL DEFAULT 0,
  notes text,
  paid numeric NOT NULL DEFAULT 0,
  paid_at timestamptz,
  payment_method text,
  purchase_order_id uuid,
  "status" text NOT NULL DEFAULT '',
  subject_to_ewt boolean NOT NULL DEFAULT false,
  supplier_id uuid,
  tax_base_amount numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  vendor_vat_registered boolean NOT NULL DEFAULT false,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.accounts_receivable (
  amount numeric NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  customer_id uuid,
  due_date date,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  notes text,
  paid numeric NOT NULL DEFAULT 0,
  sale_id uuid,
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.addon_groups (
  archived boolean NOT NULL DEFAULT false,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  rule text NOT NULL DEFAULT '',
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.addon_option_components (
  business_id uuid NOT NULL,
  component_product_id uuid NOT NULL,
  entered_quantity numeric,
  entered_unit text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  option_id uuid NOT NULL,
  quantity numeric NOT NULL,
  variant_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.addon_options (
  archived boolean NOT NULL DEFAULT false,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  extra_price numeric NOT NULL DEFAULT 0,
  group_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  kitchen_note text,
  name text NOT NULL,
  sort numeric NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.affiliate_applications (
  audience text,
  company text,
  created_at timestamptz NOT NULL DEFAULT now(),
  email text NOT NULL,
  full_name text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  motivation text,
  review_notes text,
  reviewed_at timestamptz,
  reviewed_by uuid,
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL,
  website text,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.affiliate_clicks (
  click_day text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  landing_path text,
  partner_id uuid,
  referral_code text NOT NULL,
  referrer text,
  user_agent text,
  visitor_hash text,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.affiliate_commissions (
  business_id uuid,
  commission_amount numeric NOT NULL DEFAULT 0,
  commission_rate numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  currency text NOT NULL DEFAULT '',
  cycle_key text,
  discount_amount numeric NOT NULL DEFAULT 0,
  entry_type text NOT NULL DEFAULT '',
  external_reference text,
  gross_amount numeric NOT NULL DEFAULT 0,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  invoice_id uuid,
  net_amount numeric NOT NULL DEFAULT 0,
  note text,
  partner_id uuid NOT NULL,
  payment_id uuid,
  payout_id uuid,
  period_index numeric NOT NULL DEFAULT 0,
  referral_id uuid,
  reverses_id uuid,
  source_type text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT '',
  subscription_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.affiliate_partners (
  application_id uuid,
  approved_at timestamptz NOT NULL DEFAULT now(),
  commission_duration text NOT NULL DEFAULT '',
  commission_rate numeric NOT NULL DEFAULT 0,
  company text,
  created_at timestamptz NOT NULL DEFAULT now(),
  display_name text NOT NULL,
  email text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  notes text,
  payout_details text NOT NULL DEFAULT '',
  payout_method text,
  referral_code text NOT NULL,
  referral_slug text,
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL,
  website text,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.affiliate_payouts (
  amount numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  currency text NOT NULL DEFAULT '',
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  method text,
  notes text,
  paid_at timestamptz,
  partner_id uuid NOT NULL,
  period_end text,
  period_start text,
  reference text,
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.affiliate_referrals (
  attribution_source text NOT NULL DEFAULT '',
  business_id uuid,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  first_paid_at timestamptz,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL,
  promo_code_id uuid,
  referral_code text NOT NULL,
  signed_up_at timestamptz NOT NULL DEFAULT now(),
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.attendance (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  employee_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  late_minutes numeric NOT NULL DEFAULT 0,
  notes text,
  overtime_hours numeric NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT '',
  time_in text,
  time_out text,
  undertime_minutes numeric NOT NULL DEFAULT 0,
  work_date date NOT NULL DEFAULT CURRENT_DATE,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  action text NOT NULL,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  ip_address text,
  module text NOT NULL,
  new_value jsonb,
  old_value jsonb,
  record_id text,
  user_agent text,
  user_email text,
  user_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.batches (
  batch_number text NOT NULL,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expiry_date date,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  lot_number text,
  manufactured_date date,
  notes text,
  product_id uuid NOT NULL,
  quantity numeric NOT NULL DEFAULT 0,
  remaining_quantity numeric NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT '',
  supplier_id uuid,
  unit_cost numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  variant_id uuid,
  warehouse_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.bill_of_materials (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  labor_cost numeric NOT NULL DEFAULT 0,
  name text NOT NULL,
  notes text,
  output_quantity numeric NOT NULL DEFAULT 0,
  overhead_cost numeric NOT NULL DEFAULT 0,
  product_id uuid NOT NULL,
  "type" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  variant_id uuid,
  waste_percent numeric NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.billing_checkouts (
  amount numeric NOT NULL,
  amount_centavos integer,
  attempts integer NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  currency text NOT NULL DEFAULT '',
  expires_at timestamptz NOT NULL DEFAULT now(),
  failure_code text,
  failure_reason text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  next_action_url text,
  payment_method_type text,
  paymongo_customer_id uuid,
  paymongo_invoice_id uuid,
  paymongo_payment_id text,
  paymongo_payment_intent_id uuid,
  paymongo_payment_method_id uuid,
  paymongo_subscription_id text,
  plan_id uuid NOT NULL,
  promo_code text,
  promo_snapshot jsonb,
  qr_image text,
  "status" text NOT NULL DEFAULT '',
  test_mode boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.billing_invoices (
  amount numeric NOT NULL DEFAULT 0,
  attempt_count integer NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  currency text NOT NULL DEFAULT '',
  description text,
  due_date date,
  external_invoice_id uuid,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  invoice_number text,
  next_retry_at timestamptz,
  paid_at timestamptz,
  payment_intent_id text,
  "status" text NOT NULL DEFAULT '',
  subscription_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.bom_items (
  bom_id uuid NOT NULL,
  business_id uuid NOT NULL,
  component_product_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  entered_quantity numeric,
  entered_unit text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  quantity numeric NOT NULL DEFAULT 0,
  unit text,
  variant_id uuid,
  waste_percent numeric NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.bundle_components (
  bundle_product_id uuid NOT NULL,
  business_id uuid NOT NULL,
  component_product_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  entered_quantity numeric,
  entered_unit text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  quantity numeric NOT NULL DEFAULT 0,
  unit_cost numeric NOT NULL DEFAULT 0,
  variant_id uuid,
  waste_percent numeric NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.business_compliance (
  acknowledgement_certificate_date text,
  acknowledgement_certificate_no text,
  base_currency text NOT NULL DEFAULT '',
  business_address text,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  invoice_title text NOT NULL DEFAULT '',
  is_vat_registered boolean NOT NULL DEFAULT false,
  jurisdiction text NOT NULL DEFAULT '',
  last_grand_total numeric NOT NULL DEFAULT 0,
  legal_name text,
  machine_id_no text,
  pos_accreditation_no text,
  pos_ptu_no text,
  rdo_code text,
  statutory_discount_rules text NOT NULL DEFAULT '',
  timezone text NOT NULL DEFAULT '',
  tin text,
  tin_branch_code text,
  trade_name text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  vat_registration_type text NOT NULL DEFAULT '',
  PRIMARY KEY (business_id)
);

CREATE TABLE IF NOT EXISTS public.business_onboarding (
  business_id uuid NOT NULL,
  completed boolean NOT NULL DEFAULT false,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  current_step integer NOT NULL DEFAULT 0,
  draft text NOT NULL DEFAULT '',
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id)
);

CREATE TABLE IF NOT EXISTS public.business_settings (
  allow_negative_stock boolean NOT NULL DEFAULT false,
  business_id uuid NOT NULL,
  costing_method text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  discount_limit_percent numeric NOT NULL DEFAULT 0,
  enable_alerts boolean NOT NULL DEFAULT false,
  enable_assets boolean NOT NULL DEFAULT false,
  enable_barcode boolean NOT NULL DEFAULT false,
  enable_bom boolean NOT NULL DEFAULT false,
  enable_cash_register boolean NOT NULL DEFAULT false,
  enable_customer_credit boolean NOT NULL DEFAULT false,
  enable_food_costing boolean NOT NULL DEFAULT false,
  enable_low_stock_alerts boolean NOT NULL DEFAULT false,
  enable_pos boolean NOT NULL DEFAULT false,
  enable_production boolean NOT NULL DEFAULT false,
  enable_projects boolean NOT NULL DEFAULT false,
  enable_purchasing boolean NOT NULL DEFAULT false,
  enable_quotes boolean NOT NULL DEFAULT false,
  enable_returns boolean NOT NULL DEFAULT false,
  enable_sales boolean NOT NULL DEFAULT false,
  enable_sales_orders boolean NOT NULL DEFAULT false,
  enable_services boolean NOT NULL DEFAULT false,
  enable_shipping boolean NOT NULL DEFAULT false,
  enable_stock_counts boolean NOT NULL DEFAULT false,
  enable_stock_transfers boolean NOT NULL DEFAULT false,
  enable_unit_conversion boolean NOT NULL DEFAULT false,
  enable_waste boolean NOT NULL DEFAULT false,
  expiry_alert_days numeric NOT NULL DEFAULT 0,
  extra text NOT NULL DEFAULT '',
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  low_stock_rule text NOT NULL DEFAULT '',
  max_negative_qty numeric,
  negative_stock_allowed_roles text[] NOT NULL DEFAULT '{}'::text[],
  negative_stock_requires_approval boolean NOT NULL DEFAULT false,
  payment_methods text NOT NULL DEFAULT '',
  po_approval_threshold numeric NOT NULL DEFAULT 0,
  production_mode text NOT NULL DEFAULT '',
  sales_bom_mode text NOT NULL DEFAULT '',
  sales_channels text NOT NULL DEFAULT '',
  sales_inventory_timing text NOT NULL DEFAULT '',
  tax_inclusive boolean NOT NULL DEFAULT false,
  tax_name text NOT NULL DEFAULT '',
  tax_rate numeric NOT NULL DEFAULT 0,
  track_batch boolean NOT NULL DEFAULT false,
  track_cost boolean NOT NULL DEFAULT false,
  track_expiry boolean NOT NULL DEFAULT false,
  track_locations boolean NOT NULL DEFAULT false,
  track_lot boolean NOT NULL DEFAULT false,
  track_quantity boolean NOT NULL DEFAULT false,
  track_serial boolean NOT NULL DEFAULT false,
  track_variants boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id)
);

CREATE TABLE IF NOT EXISTS public.business_withholding_atcs (
  applies_to text NOT NULL DEFAULT '',
  atc_code text NOT NULL,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  form_code text NOT NULL DEFAULT '',
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_active boolean NOT NULL DEFAULT false,
  is_archived boolean NOT NULL DEFAULT false,
  is_twa_only boolean NOT NULL DEFAULT false,
  issuance_note text NOT NULL DEFAULT '',
  name text NOT NULL,
  payee_type text NOT NULL DEFAULT '',
  preset_category_id uuid,
  rate numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.businesses (
  address text,
  brand_color text,
  country text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  currency text NOT NULL DEFAULT '',
  email text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  industry text,
  invoice_terms text,
  logo_url text,
  name text NOT NULL,
  phone text,
  slug text,
  tax_rate numeric NOT NULL DEFAULT 0,
  timezone text NOT NULL DEFAULT '',
  "type" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.cash_registers (
  actual_cash numeric,
  assigned_user text,
  business_id uuid NOT NULL,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  expected_cash numeric,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  location_id uuid,
  name text NOT NULL,
  notes text,
  opened_at timestamptz NOT NULL DEFAULT now(),
  opening_cash numeric NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  variance numeric,
  variance_reason text,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.cash_transactions (
  amount numeric NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  category text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  description text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  reference text,
  transaction_date date NOT NULL DEFAULT CURRENT_DATE,
  "type" text NOT NULL DEFAULT '',
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.categories (
  attribute_schema text NOT NULL DEFAULT '',
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  description text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  parent_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.commerce_allocations (
  buffer_qty numeric NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL,
  max_publish_qty numeric,
  mode text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  warehouse_id uuid NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.commerce_connections (
  business_id uuid NOT NULL,
  connected_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  display_name text,
  external_store_id text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  last_error text,
  provider text NOT NULL,
  scopes text[] NOT NULL DEFAULT '{}'::text[],
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.commerce_credentials (
  business_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  key_version integer NOT NULL DEFAULT 0,
  revoked_at timestamptz,
  secret_ref text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (connection_id)
);

CREATE TABLE IF NOT EXISTS public.commerce_listings (
  business_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  external_product_id text NOT NULL,
  external_sku text,
  external_variant_id text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  product_id uuid,
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  variant_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.commerce_order_payloads (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  customer_snapshot jsonb,
  external_order_id uuid NOT NULL,
  raw_snapshot text NOT NULL,
  shipping_snapshot jsonb,
  PRIMARY KEY (external_order_id)
);

CREATE TABLE IF NOT EXISTS public.commerce_sync_job_payloads (
  business_id uuid NOT NULL,
  job_id uuid NOT NULL,
  payload text NOT NULL DEFAULT '',
  PRIMARY KEY (job_id)
);

CREATE TABLE IF NOT EXISTS public.commerce_sync_jobs (
  attempts integer NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL,
  kind text NOT NULL,
  last_error text,
  max_attempts integer NOT NULL DEFAULT 0,
  next_run_at timestamptz NOT NULL DEFAULT now(),
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.commerce_webhook_inbox (
  attempts integer NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  last_error text,
  processed_at timestamptz,
  provider text NOT NULL,
  provider_event_id text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  signature_verified boolean NOT NULL DEFAULT false,
  "status" text NOT NULL DEFAULT '',
  topic text NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.commerce_webhook_payloads (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  event_id uuid NOT NULL,
  payload text NOT NULL,
  PRIMARY KEY (event_id)
);

CREATE TABLE IF NOT EXISTS public.cost_history (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  method text NOT NULL DEFAULT '',
  new_cost numeric NOT NULL,
  old_cost numeric,
  product_id uuid NOT NULL,
  reason text,
  variant_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.customers (
  address text,
  balance numeric NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  city text,
  code text,
  country text,
  created_at timestamptz NOT NULL DEFAULT now(),
  credit_limit numeric NOT NULL DEFAULT 0,
  currency text,
  default_cwt_atc text,
  email text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_walk_in boolean NOT NULL DEFAULT false,
  is_withholding_agent boolean NOT NULL DEFAULT false,
  name text NOT NULL,
  notes text,
  payment_terms text,
  phone text,
  price_tier text,
  province text,
  "status" text NOT NULL DEFAULT '',
  tax_id text,
  "type" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.demo_requests (
  created_at timestamptz NOT NULL DEFAULT now(),
  email text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  notes text NOT NULL DEFAULT '',
  selected_plan_slug text,
  source_page text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.doc_sequences (
  business_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  last_number integer NOT NULL DEFAULT 0,
  prefix text NOT NULL,
  scope_id uuid,
  scope_key text,
  scope_type text NOT NULL DEFAULT '',
  year integer NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.employees (
  address text,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  department text,
  email text,
  emergency_contact text,
  emergency_phone text,
  employee_code text,
  full_name text NOT NULL,
  hire_date date,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  phone text,
  position text,
  rate_type text NOT NULL DEFAULT '',
  salary numeric NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.employee_government_ids (
  business_id uuid NOT NULL,
  ciphertext text NOT NULL,
  country_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  employee_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  id_type text NOT NULL,
  key_id uuid NOT NULL,
  masked_last4 text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.employments (
  backfill_batch_id uuid,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_backfill boolean NOT NULL DEFAULT false,
  employee_id uuid NOT NULL,
  hire_date date,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_primary boolean NOT NULL DEFAULT false,
  legal_entity_id uuid NOT NULL,
  pay_frequency text NOT NULL DEFAULT '',
  tax_residency text,
  termination_date date,
  updated_at timestamptz NOT NULL DEFAULT now(),
  work_country text,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.expenses (
  amount numeric NOT NULL DEFAULT 0,
  attachment_url text,
  business_id uuid NOT NULL,
  category text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  description text,
  ewt_amount numeric NOT NULL DEFAULT 0,
  ewt_atc_code text,
  ewt_rate numeric NOT NULL DEFAULT 0,
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  form_2307_issued_at timestamptz,
  form_2307_number text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  input_vat_amount numeric NOT NULL DEFAULT 0,
  is_recurring boolean NOT NULL DEFAULT false,
  journal_entry_id uuid,
  net_payable_amount numeric NOT NULL DEFAULT 0,
  payment_method text NOT NULL DEFAULT '',
  recurrence text,
  "status" text NOT NULL DEFAULT '',
  subject_to_ewt boolean NOT NULL DEFAULT false,
  supplier_id uuid,
  supplier_tin text,
  tax_base_amount numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  vendor text,
  vendor_vat_registered boolean NOT NULL DEFAULT false,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.external_order_lines (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  discount_type text NOT NULL DEFAULT '',
  external_line_id text NOT NULL,
  external_order_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  line_discount numeric NOT NULL DEFAULT 0,
  listing_id uuid,
  product_id uuid,
  quantity numeric NOT NULL,
  unit_price numeric NOT NULL,
  variant_id uuid,
  warehouse_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.external_orders (
  business_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  currency text NOT NULL,
  customer_id uuid,
  discount_type text NOT NULL DEFAULT '',
  exchange_rate numeric NOT NULL,
  external_discount numeric NOT NULL DEFAULT 0,
  external_order_id text NOT NULL,
  external_subtotal numeric NOT NULL,
  external_tax numeric NOT NULL DEFAULT 0,
  external_total numeric NOT NULL,
  hold_reason text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  last_error text,
  payment_method text,
  payment_status text NOT NULL DEFAULT '',
  reservation_expires_at timestamptz,
  sale_id uuid,
  shipping_amount numeric NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT '',
  tax_inclusive boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  warehouse_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.goods_receipt_items (
  accepted_quantity numeric NOT NULL DEFAULT 0,
  batch_number text,
  business_id uuid NOT NULL,
  condition text,
  created_at timestamptz NOT NULL DEFAULT now(),
  damaged_quantity numeric NOT NULL DEFAULT 0,
  entered_damaged_quantity numeric,
  entered_received_quantity numeric,
  entered_rejected_quantity numeric,
  entered_unit text,
  expiry_date date,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  manufactured_date date,
  notes text,
  ordered_quantity numeric NOT NULL DEFAULT 0,
  product_id uuid NOT NULL,
  purchase_order_item_id uuid,
  receipt_id uuid NOT NULL,
  received_quantity numeric NOT NULL DEFAULT 0,
  rejected_quantity numeric NOT NULL DEFAULT 0,
  serial_numbers text[],
  unit text,
  unit_cost numeric NOT NULL DEFAULT 0,
  variant_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.goods_receipts (
  attachment_url text,
  business_id uuid NOT NULL,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  notes text,
  purchase_order_id uuid,
  receipt_date date NOT NULL DEFAULT CURRENT_DATE,
  receipt_number text NOT NULL,
  received_by uuid,
  received_by_name text,
  reference text,
  "status" text NOT NULL DEFAULT '',
  supplier_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  warehouse_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.held_orders (
  business_id uuid NOT NULL,
  cart text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  customer_id uuid,
  held_by text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  label text,
  location_id uuid,
  meta text NOT NULL DEFAULT '',
  register_id uuid,
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.inventory_balances (
  average_cost numeric NOT NULL DEFAULT 0,
  batch_id uuid,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  quantity numeric NOT NULL DEFAULT 0,
  reserved_quantity numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  variant_id uuid,
  warehouse_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.inventory_cost_layers (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  movement_id uuid,
  product_id uuid NOT NULL,
  quantity numeric NOT NULL,
  remaining_quantity numeric NOT NULL,
  unit_cost numeric NOT NULL DEFAULT 0,
  variant_id uuid,
  warehouse_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.inventory_movements (
  approved_by uuid,
  base_quantity numeric,
  batch_id uuid,
  batch_number text,
  business_id uuid NOT NULL,
  caused_negative_stock boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  entered_quantity numeric,
  entered_unit text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  movement_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  product_id uuid NOT NULL,
  quantity numeric NOT NULL,
  reason text,
  reference text,
  reference_id text,
  reference_type text,
  serial_id uuid,
  to_warehouse_id uuid,
  total_cost numeric,
  "type" text NOT NULL,
  unit text,
  unit_cost numeric NOT NULL DEFAULT 0,
  variant_id uuid,
  warehouse_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.inventory_reservations (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  quantity numeric NOT NULL,
  sale_id uuid,
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  variant_id uuid,
  warehouse_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.invoices (
  balance numeric,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  customer_id uuid,
  customer_name_snapshot text,
  customer_tin_snapshot text,
  discount numeric NOT NULL DEFAULT 0,
  document_status text NOT NULL DEFAULT '',
  due_date date,
  estimated_cwt_amount numeric NOT NULL DEFAULT 0,
  estimated_cwt_atc text,
  estimated_cwt_rate numeric NOT NULL DEFAULT 0,
  gross_amount numeric,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  invoice_number text NOT NULL,
  issue_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  paid numeric NOT NULL DEFAULT 0,
  parent_invoice_id uuid,
  sale_id uuid,
  show_estimated_cwt boolean NOT NULL DEFAULT false,
  "status" text NOT NULL DEFAULT '',
  subtotal numeric NOT NULL DEFAULT 0,
  tax numeric NOT NULL DEFAULT 0,
  taxable_amount numeric,
  terms text,
  total numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  vat_amount numeric NOT NULL DEFAULT 0,
  vat_exempt_amount numeric NOT NULL DEFAULT 0,
  vat_registered_snapshot boolean NOT NULL DEFAULT false,
  void_reason text,
  voided_at timestamptz,
  zero_rated_amount numeric NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.kpis (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  formula text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  target numeric,
  unit text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.negative_stock_approvals (
  approved_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid NOT NULL,
  business_id uuid NOT NULL,
  sale_id uuid NOT NULL,
  PRIMARY KEY (sale_id)
);

CREATE TABLE IF NOT EXISTS public.negative_stock_pin_attempts (
  attempted_by uuid NOT NULL,
  business_id uuid NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until text,
  PRIMARY KEY (business_id, attempted_by)
);

CREATE TABLE IF NOT EXISTS public.negative_stock_pin_credentials (
  business_id uuid NOT NULL,
  pin_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL,
  PRIMARY KEY (business_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.notifications (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_read boolean NOT NULL DEFAULT false,
  link text,
  message text,
  title text NOT NULL,
  "type" text NOT NULL DEFAULT '',
  user_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.legal_entities (
  backfill_batch_id uuid,
  business_id uuid NOT NULL,
  code text NOT NULL DEFAULT '',
  country_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_backfill boolean NOT NULL DEFAULT false,
  currency_code text,
  fiscal_year_start_day numeric NOT NULL DEFAULT 0,
  fiscal_year_start_month numeric NOT NULL DEFAULT 0,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_default boolean NOT NULL DEFAULT false,
  legal_name text NOT NULL,
  locale text,
  tax_id_encrypted text,
  tax_id_key_id uuid,
  tax_id_last4 text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.payroll (
  allowances numeric NOT NULL DEFAULT 0,
  basic_pay numeric NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cross_border_warning text,
  currency_code text,
  deductions numeric NOT NULL DEFAULT 0,
  employee_id uuid NOT NULL,
  employment_id uuid,
  finalized_at timestamptz,
  holiday_pay numeric NOT NULL DEFAULT 0,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_legacy boolean NOT NULL DEFAULT false,
  legal_entity_id uuid,
  loans numeric NOT NULL DEFAULT 0,
  net_pay numeric NOT NULL DEFAULT 0,
  overtime_pay numeric NOT NULL DEFAULT 0,
  period_end text NOT NULL,
  period_start text NOT NULL,
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.payroll_profiles (
  backfill_batch_id uuid,
  business_id uuid NOT NULL,
  component_flags text NOT NULL DEFAULT '',
  country_pack_version text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by_backfill boolean NOT NULL DEFAULT false,
  employment_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  labels text NOT NULL DEFAULT '',
  legacy_source text,
  manual_overrides text NOT NULL DEFAULT '',
  statutory_mode text NOT NULL DEFAULT '',
  tax_status text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  PRIMARY KEY (employee_id)
);

CREATE TABLE IF NOT EXISTS public.payslip_lines (
  amount_minor numeric NOT NULL,
  business_id uuid NOT NULL,
  component_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  currency_code text NOT NULL,
  currency_minor_unit numeric NOT NULL DEFAULT 0,
  employment_id uuid,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_finalized boolean NOT NULL DEFAULT false,
  is_manual_override boolean NOT NULL DEFAULT false,
  label text NOT NULL,
  metadata_json text NOT NULL DEFAULT '',
  payroll_id uuid NOT NULL,
  ruleset_id text,
  side text NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.statutory_rulesets (
  activated_at timestamptz,
  activated_by text,
  business_id uuid,
  code text NOT NULL,
  country_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  data_json text NOT NULL,
  effective_from date NOT NULL,
  effective_to date,
  id text NOT NULL,
  is_active boolean NOT NULL,
  legal_entity_id uuid,
  retired_at timestamptz,
  retired_by text,
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  version text NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.plan_entitlements (
  created_at timestamptz NOT NULL DEFAULT now(),
  enabled boolean NOT NULL DEFAULT false,
  feature_key text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  limit_value numeric,
  plan_id uuid NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.platform_admin_allowlist (
  created_at timestamptz NOT NULL DEFAULT now(),
  email text NOT NULL,
  note text,
  PRIMARY KEY (email)
);

CREATE TABLE IF NOT EXISTS public.platform_admin_audit (
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  detail jsonb,
  email text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  ip_address text,
  success boolean NOT NULL DEFAULT false,
  user_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.platform_admin_invites (
  accepted_at timestamptz,
  accepted_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  email text NOT NULL,
  expires_at timestamptz NOT NULL,
  full_name text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  invited_by uuid,
  role text NOT NULL,
  "status" text NOT NULL DEFAULT '',
  token_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.platform_admins (
  created_at timestamptz NOT NULL DEFAULT now(),
  role text NOT NULL DEFAULT '',
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL,
  PRIMARY KEY (user_id)
);

CREATE TABLE IF NOT EXISTS public.platform_settings (
  "key" text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  value text NOT NULL DEFAULT '',
  PRIMARY KEY ("key")
);

CREATE TABLE IF NOT EXISTS public.pos_qrph_payments (
  amount_centavos integer NOT NULL,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  expires_at timestamptz NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  mode text NOT NULL,
  payment_intent_id text NOT NULL,
  paymongo_payment_id text,
  sale_id uuid,
  "status" text NOT NULL DEFAULT '',
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.price_history (
  business_id uuid NOT NULL,
  changed_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  new_price numeric,
  old_price numeric,
  product_id uuid NOT NULL,
  reason text,
  variant_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.price_lists (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  currency text,
  customer_id uuid,
  ends_on text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  min_quantity numeric NOT NULL DEFAULT 0,
  price numeric NOT NULL,
  product_id uuid NOT NULL,
  starts_on text,
  tier text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  variant_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.product_addon_groups (
  business_id uuid NOT NULL,
  group_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  sort numeric NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.product_variants (
  attributes text NOT NULL DEFAULT '',
  barcode text,
  bin_location text,
  business_id uuid NOT NULL,
  cost_price numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  last_purchase_cost numeric,
  last_purchase_date date,
  max_stock numeric,
  min_stock numeric,
  name text NOT NULL,
  product_id uuid NOT NULL,
  registered_cost numeric,
  reorder_level numeric NOT NULL DEFAULT 0,
  reorder_quantity numeric,
  selling_price numeric NOT NULL DEFAULT 0,
  sku text,
  "status" text NOT NULL DEFAULT '',
  stock numeric NOT NULL DEFAULT 0,
  supplier_item_code text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  weight numeric,
  wholesale_price numeric,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.production_orders (
  bom_id uuid,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  end_date date,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  labor_cost numeric NOT NULL DEFAULT 0,
  material_cost numeric NOT NULL DEFAULT 0,
  notes text,
  order_number text,
  overhead_cost numeric NOT NULL DEFAULT 0,
  produced_quantity numeric NOT NULL DEFAULT 0,
  product_id uuid NOT NULL,
  quantity numeric NOT NULL DEFAULT 0,
  start_date date,
  "status" text NOT NULL DEFAULT '',
  total_cost numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  warehouse_id uuid,
  waste_quantity numeric NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.products (
  assigned_employee_id uuid,
  average_cost numeric NOT NULL DEFAULT 0,
  barcode text,
  batch_number text,
  billing_unit text,
  bin_location text,
  brand text,
  bundle_fixed_price boolean NOT NULL DEFAULT false,
  business_id uuid NOT NULL,
  category_attributes text NOT NULL DEFAULT '',
  category_id uuid,
  commission_rate numeric,
  consumption_mode text NOT NULL DEFAULT '',
  cost_price numeric NOT NULL DEFAULT 0,
  costing_method text,
  created_at timestamptz NOT NULL DEFAULT now(),
  default_location_id uuid,
  default_tax_type text NOT NULL DEFAULT '',
  description text,
  dimensions text NOT NULL DEFAULT '',
  expiration_date date,
  has_bom boolean NOT NULL DEFAULT false,
  has_variants boolean NOT NULL DEFAULT false,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  image_url text,
  image_urls text[] NOT NULL DEFAULT '{}'::text[],
  income_account text,
  internal_ref text,
  inventory_model text NOT NULL DEFAULT '',
  is_finished_good boolean NOT NULL DEFAULT false,
  is_purchasable boolean NOT NULL DEFAULT false,
  is_sellable boolean NOT NULL DEFAULT false,
  item_subtype text,
  item_type text NOT NULL DEFAULT '',
  labor_hours numeric NOT NULL DEFAULT 0,
  labor_rate numeric NOT NULL DEFAULT 0,
  last_purchase_cost numeric,
  last_purchase_date date,
  max_stock numeric,
  min_stock numeric NOT NULL DEFAULT 0,
  name text NOT NULL,
  negative_stock_mode text NOT NULL DEFAULT '',
  output_quantity numeric NOT NULL DEFAULT 0,
  overhead_per_unit numeric NOT NULL DEFAULT 0,
  price_includes_tax boolean NOT NULL DEFAULT false,
  product_type text NOT NULL DEFAULT '',
  purchase_conversion numeric NOT NULL DEFAULT 0,
  purchase_unit text,
  registered_cost numeric,
  reorder_level numeric NOT NULL DEFAULT 0,
  reorder_quantity numeric,
  requires_booking boolean NOT NULL DEFAULT false,
  reserved_stock numeric NOT NULL DEFAULT 0,
  selling_price numeric NOT NULL DEFAULT 0,
  serial_number text,
  service_duration_minutes numeric,
  sku text,
  standard_cost numeric NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT '',
  stock numeric NOT NULL DEFAULT 0,
  subcategory_id uuid,
  supplier_id uuid,
  supplier_item_code text,
  tax_rate numeric NOT NULL DEFAULT 0,
  track_batch boolean NOT NULL DEFAULT false,
  track_expiry boolean NOT NULL DEFAULT false,
  track_serial boolean NOT NULL DEFAULT false,
  track_stock boolean NOT NULL DEFAULT false,
  track_warranty boolean NOT NULL DEFAULT false,
  unit text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  variant_options text NOT NULL DEFAULT '',
  warranty_months numeric,
  weight numeric,
  wholesale_price numeric,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.profiles (
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  email text,
  full_name text,
  id uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.promo_code_redemptions (
  business_id uuid NOT NULL,
  code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  discount_amount numeric NOT NULL,
  final_amount numeric NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  original_amount numeric NOT NULL,
  plan_id uuid,
  promo_code_id uuid NOT NULL,
  redeemed_by text,
  subscription_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.promo_codes (
  active boolean NOT NULL DEFAULT false,
  affiliate_partner_id uuid,
  applicable_plans text[] NOT NULL DEFAULT '{}'::text[],
  code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  description text,
  discount_type text NOT NULL,
  discount_value numeric NOT NULL,
  duration text NOT NULL DEFAULT '',
  ends_at timestamptz,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  max_per_business numeric NOT NULL DEFAULT 0,
  max_redemptions integer,
  min_amount numeric,
  redemption_count integer NOT NULL DEFAULT 0,
  starts_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.purchase_order_items (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  damaged_quantity numeric NOT NULL DEFAULT 0,
  discount numeric NOT NULL DEFAULT 0,
  entered_quantity numeric,
  entered_unit text,
  expected_date date,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  notes text,
  product_id uuid,
  purchase_order_id uuid NOT NULL,
  quantity numeric NOT NULL DEFAULT 0,
  received_quantity numeric NOT NULL DEFAULT 0,
  rejected_quantity numeric NOT NULL DEFAULT 0,
  supplier_sku text,
  tax numeric NOT NULL DEFAULT 0,
  total numeric NOT NULL DEFAULT 0,
  unit text,
  unit_cost numeric NOT NULL DEFAULT 0,
  variant_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.purchase_orders (
  approved_at timestamptz,
  approved_by uuid,
  business_id uuid NOT NULL,
  cancel_reason text,
  cancelled_at timestamptz,
  cancelled_by uuid,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  currency text,
  discount numeric NOT NULL DEFAULT 0,
  exchange_rate numeric NOT NULL DEFAULT 0,
  expected_date date,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  landed_cost_method text NOT NULL DEFAULT '',
  notes text,
  order_date date NOT NULL DEFAULT CURRENT_DATE,
  other_charges numeric NOT NULL DEFAULT 0,
  paid numeric NOT NULL DEFAULT 0,
  payment_terms text,
  po_number text NOT NULL,
  request_id text,
  sent_at timestamptz,
  shipping_cost numeric NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT '',
  subtotal numeric NOT NULL DEFAULT 0,
  supplier_id uuid,
  tax numeric NOT NULL DEFAULT 0,
  total numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  warehouse_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.purchase_request_items (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  estimated_cost numeric NOT NULL DEFAULT 0,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  notes text,
  product_id uuid,
  quantity numeric NOT NULL DEFAULT 0,
  request_id text NOT NULL,
  unit text,
  variant_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.purchase_requests (
  business_id uuid NOT NULL,
  converted_po_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  department text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  notes text,
  reason text,
  request_date date NOT NULL DEFAULT CURRENT_DATE,
  request_number text NOT NULL,
  requester_id uuid,
  requester_name text,
  required_date date,
  "status" text NOT NULL DEFAULT '',
  supplier_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  warehouse_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.purchase_return_items (
  batch_id uuid,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  quantity numeric NOT NULL DEFAULT 0,
  reason text,
  return_id uuid NOT NULL,
  serial_ids text[],
  total numeric NOT NULL DEFAULT 0,
  unit_cost numeric NOT NULL DEFAULT 0,
  variant_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.purchase_returns (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  goods_receipt_id uuid,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  purchase_order_id uuid,
  reason text,
  return_date date NOT NULL DEFAULT CURRENT_DATE,
  return_number text NOT NULL,
  "status" text NOT NULL DEFAULT '',
  supplier_id uuid,
  total numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  warehouse_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.qrph_payments (
  amount_centavos integer NOT NULL,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  expires_at timestamptz NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL,
  mode text NOT NULL DEFAULT '',
  paid_at timestamptz,
  payment_intent_id text NOT NULL,
  paymongo_payment_id text,
  qr_image text NOT NULL,
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.register_movements (
  amount numeric NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  notes text,
  reference text,
  register_id uuid NOT NULL,
  "type" text NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.sale_item_addons (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  extra_cost numeric NOT NULL DEFAULT 0,
  extra_price numeric NOT NULL DEFAULT 0,
  group_name text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  option_id uuid,
  option_name text NOT NULL,
  sale_item_id uuid NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.sale_items (
  batch_id uuid,
  business_id uuid NOT NULL,
  condition text,
  created_at timestamptz NOT NULL DEFAULT now(),
  discount numeric NOT NULL DEFAULT 0,
  discount_type text NOT NULL DEFAULT '',
  fulfilled_quantity numeric NOT NULL DEFAULT 0,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  line_cogs numeric,
  notes text,
  product_id uuid,
  product_name text,
  quantity numeric NOT NULL DEFAULT 0,
  returned_quantity numeric NOT NULL DEFAULT 0,
  sale_id uuid NOT NULL,
  serial_ids text[],
  sku text,
  tax numeric NOT NULL DEFAULT 0,
  tax_rate numeric NOT NULL DEFAULT 0,
  tax_type text,
  total numeric NOT NULL DEFAULT 0,
  unit text,
  unit_cost numeric NOT NULL DEFAULT 0,
  unit_price numeric NOT NULL DEFAULT 0,
  variant_id uuid,
  variant_label text,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.sale_payments (
  amount numeric NOT NULL,
  business_id uuid NOT NULL,
  change_given numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_refund boolean NOT NULL DEFAULT false,
  method text NOT NULL DEFAULT '',
  notes text,
  paid_at timestamptz NOT NULL DEFAULT now(),
  reference text,
  register_id uuid,
  sale_id uuid NOT NULL,
  tendered numeric,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.sales (
  base_total numeric,
  billing_address text,
  business_id uuid NOT NULL,
  cancel_reason text,
  cancelled_at timestamptz,
  cancelled_by uuid,
  channel text NOT NULL DEFAULT '',
  cost_total numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  currency text,
  customer_id uuid,
  customer_name_snapshot text,
  customer_status text NOT NULL DEFAULT '',
  customer_tin_snapshot text,
  delivery_status text,
  discount numeric NOT NULL DEFAULT 0,
  discount_type text NOT NULL DEFAULT '',
  discount_value numeric NOT NULL DEFAULT 0,
  document_type text NOT NULL DEFAULT '',
  due_date date,
  exchange_rate numeric NOT NULL DEFAULT 0,
  expected_date date,
  expires_on text,
  fulfillment_status text NOT NULL DEFAULT '',
  grand_total_after numeric,
  grand_total_before numeric,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  inventory_posted boolean NOT NULL DEFAULT false,
  location_id uuid,
  non_vat_amount numeric NOT NULL DEFAULT 0,
  notes text,
  original_sale_id uuid,
  other_charges numeric NOT NULL DEFAULT 0,
  paid numeric NOT NULL DEFAULT 0,
  payment_method text NOT NULL DEFAULT '',
  payment_status text NOT NULL DEFAULT '',
  payment_terms text,
  posted_at timestamptz,
  quote_id uuid,
  register_id uuid,
  return_reason text,
  sale_date date NOT NULL DEFAULT CURRENT_DATE,
  sale_number text NOT NULL,
  sale_type text NOT NULL DEFAULT '',
  sales_order_id uuid,
  salesperson_id uuid,
  shipping numeric NOT NULL DEFAULT 0,
  shipping_address text,
  shipping_method text,
  source text,
  "status" text NOT NULL DEFAULT '',
  statutory_buyer_id uuid,
  statutory_buyer_name text,
  statutory_buyer_tin text,
  statutory_discount_amount numeric NOT NULL DEFAULT 0,
  statutory_discount_type text,
  statutory_eligibility_confirmed boolean NOT NULL DEFAULT false,
  subtotal numeric NOT NULL DEFAULT 0,
  tax numeric NOT NULL DEFAULT 0,
  tax_inclusive boolean NOT NULL DEFAULT false,
  total numeric NOT NULL DEFAULT 0,
  tracking_number text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  vat_amount numeric NOT NULL DEFAULT 0,
  vat_exempt_amount numeric NOT NULL DEFAULT 0,
  vatable_amount numeric NOT NULL DEFAULT 0,
  void_reason text,
  voided_at timestamptz,
  voided_by uuid,
  zero_rated_amount numeric NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.serial_numbers (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  notes text,
  product_id uuid NOT NULL,
  purchase_date date,
  serial_number text NOT NULL,
  "status" text NOT NULL DEFAULT '',
  supplier_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  variant_id uuid,
  warehouse_id uuid,
  warranty_expiry text,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.staff_email_login_attempts (
  email_hash text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (email_hash)
);

CREATE TABLE IF NOT EXISTS public.staff_pin_credentials (
  business_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  pin_digest text NOT NULL,
  pin_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  PRIMARY KEY (user_id, business_id)
);

CREATE TABLE IF NOT EXISTS public.stock_count_items (
  business_id uuid NOT NULL,
  counted_quantity numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  entered_counted_quantity numeric,
  entered_unit text,
  expected_quantity numeric NOT NULL DEFAULT 0,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL,
  stock_count_id uuid NOT NULL,
  variant_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.stock_counts (
  business_id uuid NOT NULL,
  confirmed_at timestamptz,
  counted_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  notes text,
  reference text,
  "status" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  warehouse_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.stock_transfer_items (
  batch_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  dest_product_id uuid,
  discrepancy_reason text,
  entered_quantity numeric,
  entered_unit text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  product_barcode text,
  product_id uuid NOT NULL,
  product_name text,
  product_sku text,
  quantity numeric NOT NULL,
  received_quantity numeric,
  transfer_id uuid NOT NULL,
  unit text,
  unit_cost numeric NOT NULL DEFAULT 0,
  variant_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.stock_transfers (
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  dest_business_id uuid NOT NULL,
  dest_business_name text,
  dest_warehouse_id uuid,
  dest_warehouse_name text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_cross_business boolean NOT NULL DEFAULT false,
  notes text,
  receipt_reference text,
  received_at timestamptz,
  received_by uuid,
  reference text NOT NULL,
  rejected_at timestamptz,
  rejected_by uuid,
  rejection_reason text,
  source_business_id uuid NOT NULL,
  source_business_name text,
  source_warehouse_id uuid,
  source_warehouse_name text,
  "status" text NOT NULL DEFAULT '',
  total_value numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.subscription_discounts (
  active boolean NOT NULL DEFAULT false,
  business_id uuid NOT NULL,
  code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  discount_amount numeric NOT NULL,
  discount_type text NOT NULL,
  discount_value numeric NOT NULL,
  duration text NOT NULL DEFAULT '',
  ends_at timestamptz,
  final_amount numeric NOT NULL,
  fulfilment_status text NOT NULL DEFAULT '',
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  original_amount numeric NOT NULL,
  promo_code_id uuid,
  provider_applied boolean NOT NULL DEFAULT false,
  remaining_cycles numeric,
  starts_at timestamptz NOT NULL DEFAULT now(),
  subscription_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.subscription_events (
  business_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  error text,
  event_type text NOT NULL,
  external_event_id uuid,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  livemode boolean,
  payload jsonb,
  processed_at timestamptz,
  subscription_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.subscription_payments (
  amount numeric NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  currency text NOT NULL DEFAULT '',
  description text,
  failure_reason text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  invoice_id uuid,
  method_brand text,
  method_last4 text,
  paid_at timestamptz,
  payment_intent_id text,
  paymongo_payment_id text,
  refunded_amount numeric NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT '',
  subscription_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.subscription_plans (
  billing_interval text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  currency text NOT NULL DEFAULT '',
  description text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  paymongo_plan_id text,
  paymongo_synced_at timestamptz,
  paymongo_synced_price numeric,
  paymongo_test_plan_id text,
  paymongo_test_synced_price numeric,
  price numeric NOT NULL DEFAULT 0,
  slug text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  "status" text NOT NULL DEFAULT '',
  trial_days integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  activated_at timestamptz,
  business_id uuid NOT NULL,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  current_period_end text,
  current_period_start text,
  ended_at timestamptz,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  last_synced_at timestamptz,
  latest_invoice_id uuid,
  latest_payment_intent_id uuid,
  payment_method_brand text,
  payment_method_last4 text,
  payment_method_type text,
  paymongo_customer_id uuid,
  paymongo_plan_id text,
  paymongo_subscription_id text,
  pending_plan_effective_at timestamptz,
  pending_plan_id uuid,
  plan_id uuid NOT NULL,
  start_date date NOT NULL DEFAULT CURRENT_DATE,
  "status" text NOT NULL DEFAULT '',
  test_mode boolean NOT NULL DEFAULT false,
  trial_ends_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.supplier_credits (
  amount numeric NOT NULL DEFAULT 0,
  applied numeric NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  currency text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  notes text,
  purchase_return_id uuid,
  "status" text NOT NULL DEFAULT '',
  supplier_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.supplier_invoices (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  currency text,
  due_date date,
  exchange_rate numeric NOT NULL DEFAULT 0,
  goods_receipt_id uuid,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  invoice_date date NOT NULL DEFAULT CURRENT_DATE,
  invoice_number text NOT NULL,
  invoiced_quantity numeric NOT NULL DEFAULT 0,
  match_notes text,
  match_status text NOT NULL DEFAULT '',
  notes text,
  purchase_order_id uuid,
  "status" text NOT NULL DEFAULT '',
  subtotal numeric NOT NULL DEFAULT 0,
  supplier_id uuid,
  tax numeric NOT NULL DEFAULT 0,
  total numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.supplier_price_history (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  currency text,
  effective_date date NOT NULL DEFAULT CURRENT_DATE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  price numeric NOT NULL DEFAULT 0,
  product_id uuid,
  reference text,
  source text NOT NULL DEFAULT '',
  supplier_id uuid,
  variant_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.supplier_products (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  currency text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_active boolean NOT NULL DEFAULT false,
  is_preferred boolean NOT NULL DEFAULT false,
  last_purchase_date date,
  last_purchase_price numeric,
  lead_time_days integer NOT NULL DEFAULT 0,
  min_order_quantity numeric NOT NULL DEFAULT 0,
  notes text,
  product_id uuid NOT NULL,
  purchase_unit text,
  supplier_id uuid NOT NULL,
  supplier_product_name text,
  supplier_sku text,
  unit_cost numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.suppliers (
  address text,
  balance numeric NOT NULL DEFAULT 0,
  business_id uuid NOT NULL,
  city text,
  contact_person text,
  country text,
  created_at timestamptz NOT NULL DEFAULT now(),
  credit_limit numeric NOT NULL DEFAULT 0,
  currency text,
  default_ewt_atc text,
  email text,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  notes text,
  payment_terms text NOT NULL DEFAULT '',
  phone text,
  state text,
  "status" text NOT NULL DEFAULT '',
  supplier_type text NOT NULL DEFAULT '',
  tax_number text,
  taxpayer_classification text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  vat_registered boolean NOT NULL DEFAULT false,
  website text,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.tax_transactions (
  business_id uuid NOT NULL,
  counterparty_name text,
  counterparty_tin text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  direction text NOT NULL DEFAULT '',
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  rate numeric NOT NULL DEFAULT 0,
  reference text,
  source_id uuid,
  source_type text NOT NULL,
  tax_amount numeric NOT NULL DEFAULT 0,
  tax_type text NOT NULL,
  taxable_amount numeric NOT NULL DEFAULT 0,
  txn_date date NOT NULL DEFAULT CURRENT_DATE,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.team_invitations (
  accepted_at timestamptz,
  accepted_by uuid,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  email text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  invited_by uuid,
  role public.app_role NOT NULL,
  "status" text NOT NULL DEFAULT '',
  token_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.unit_conversions (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  factor numeric NOT NULL DEFAULT 0,
  from_unit text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  product_id uuid,
  to_unit text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  variant_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.units_of_measure (
  business_id uuid NOT NULL,
  category text NOT NULL DEFAULT '',
  code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_base boolean NOT NULL DEFAULT false,
  name text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.user_businesses (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  role public.app_role NOT NULL,
  "status" text NOT NULL DEFAULT '',
  user_id uuid NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.warehouses (
  business_id uuid NOT NULL,
  code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  is_active boolean NOT NULL DEFAULT false,
  is_default boolean NOT NULL DEFAULT false,
  location text,
  name text NOT NULL,
  parent_id uuid,
  "type" text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.wastage_entries (
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  note text,
  product_id uuid NOT NULL,
  quantity numeric NOT NULL,
  reason text NOT NULL,
  total_cost numeric NOT NULL DEFAULT 0,
  unit_cost numeric NOT NULL DEFAULT 0,
  variant_id uuid,
  warehouse_id uuid,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.withholding_certificates (
  atc text NOT NULL,
  business_id uuid NOT NULL,
  certificate_number text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  direction text NOT NULL DEFAULT '',
  form_code text NOT NULL DEFAULT '',
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  income_description text,
  payee_address text,
  payee_name text NOT NULL,
  payee_tin text,
  payer_address text,
  payer_name text NOT NULL,
  payer_tin text,
  period_from date NOT NULL,
  period_to date NOT NULL,
  rate numeric NOT NULL,
  reference text,
  reference_id uuid,
  reference_type text,
  "status" text NOT NULL DEFAULT '',
  taxable_amount numeric NOT NULL,
  withholding_amount numeric NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.withholding_cwt_collections (
  ar_id uuid,
  attachment_path text,
  business_id uuid NOT NULL,
  cash_collected numeric NOT NULL DEFAULT 0,
  certificate_status text NOT NULL DEFAULT '',
  collection_date date NOT NULL DEFAULT CURRENT_DATE,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  customer_id uuid,
  customer_name text NOT NULL,
  customer_tin text,
  cwt_amount numeric NOT NULL DEFAULT 0,
  cwt_atc_code text,
  cwt_rate numeric NOT NULL DEFAULT 0,
  document_number text,
  form_2307_ref text,
  gross_settled numeric NOT NULL DEFAULT 0,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  invoice_id uuid,
  journal_entry_id uuid,
  manila_created_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  payment_method text NOT NULL DEFAULT '',
  source_type text NOT NULL,
  tax_base_amount numeric NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS public.z_readings (
  beginning_grand_total numeric NOT NULL DEFAULT 0,
  beginning_invoice text,
  business_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  discounts numeric NOT NULL DEFAULT 0,
  ending_grand_total numeric NOT NULL DEFAULT 0,
  ending_invoice text,
  gross_sales numeric NOT NULL DEFAULT 0,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  location_id uuid,
  net_sales numeric NOT NULL DEFAULT 0,
  non_vat_sales numeric NOT NULL DEFAULT 0,
  payment_totals text NOT NULL DEFAULT '',
  reading_date date NOT NULL,
  refunds numeric NOT NULL DEFAULT 0,
  register_id uuid,
  statutory_discounts text NOT NULL DEFAULT '',
  transaction_count integer NOT NULL DEFAULT 0,
  vat_amount numeric NOT NULL DEFAULT 0,
  vat_exempt_sales numeric NOT NULL DEFAULT 0,
  vatable_sales numeric NOT NULL DEFAULT 0,
  void_count integer NOT NULL DEFAULT 0,
  voids numeric NOT NULL DEFAULT 0,
  z_number integer NOT NULL,
  zero_rated_sales numeric NOT NULL DEFAULT 0,
  PRIMARY KEY (id)
);

-- Core tenant & role helper functions (idempotent, used by RLS policies & triggers)
CREATE OR REPLACE FUNCTION public.is_business_member(_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_businesses ub
    WHERE ub.business_id = _business_id
      AND ub.user_id = auth.uid()
      AND ub.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.business_role(_business_id uuid)
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ub.role
  FROM public.user_businesses ub
  WHERE ub.business_id = _business_id
    AND ub.user_id = auth.uid()
    AND ub.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_business_admin(_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_businesses ub
    WHERE ub.business_id = _business_id
      AND ub.user_id = auth.uid()
      AND ub.status = 'active'
      AND ub.role IN ('owner', 'admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.can_write_business(_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_businesses ub
    WHERE ub.business_id = _business_id
      AND ub.user_id = auth.uid()
      AND ub.status = 'active'
      AND ub.role <> 'auditor'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_platform_admin(_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    WHERE pa.user_id = COALESCE(_user_id, auth.uid())
      AND pa.status = 'active'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_business_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.business_role(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_business_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_write_business(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_platform_admin(uuid) TO authenticated, service_role;

-- Guarded foreign keys (only added when target tables & matching column types exist)
-- Note: auth.users references stay untouched so no old user rows are required.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounts_payable_business_id_fkey' AND conrelid = 'public.accounts_payable'::regclass) THEN
    ALTER TABLE public.accounts_payable ADD CONSTRAINT accounts_payable_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounts_payable_purchase_order_id_fkey' AND conrelid = 'public.accounts_payable'::regclass) THEN
    ALTER TABLE public.accounts_payable ADD CONSTRAINT accounts_payable_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES public.purchase_orders (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounts_payable_supplier_id_fkey' AND conrelid = 'public.accounts_payable'::regclass) THEN
    ALTER TABLE public.accounts_payable ADD CONSTRAINT accounts_payable_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounts_receivable_business_id_fkey' AND conrelid = 'public.accounts_receivable'::regclass) THEN
    ALTER TABLE public.accounts_receivable ADD CONSTRAINT accounts_receivable_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounts_receivable_customer_id_fkey' AND conrelid = 'public.accounts_receivable'::regclass) THEN
    ALTER TABLE public.accounts_receivable ADD CONSTRAINT accounts_receivable_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounts_receivable_sale_id_fkey' AND conrelid = 'public.accounts_receivable'::regclass) THEN
    ALTER TABLE public.accounts_receivable ADD CONSTRAINT accounts_receivable_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES public.sales (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'addon_groups_business_id_fkey' AND conrelid = 'public.addon_groups'::regclass) THEN
    ALTER TABLE public.addon_groups ADD CONSTRAINT addon_groups_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'addon_option_components_business_id_fkey' AND conrelid = 'public.addon_option_components'::regclass) THEN
    ALTER TABLE public.addon_option_components ADD CONSTRAINT addon_option_components_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'addon_option_components_component_product_id_fkey' AND conrelid = 'public.addon_option_components'::regclass) THEN
    ALTER TABLE public.addon_option_components ADD CONSTRAINT addon_option_components_component_product_id_fkey FOREIGN KEY (component_product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'addon_option_components_option_id_fkey' AND conrelid = 'public.addon_option_components'::regclass) THEN
    ALTER TABLE public.addon_option_components ADD CONSTRAINT addon_option_components_option_id_fkey FOREIGN KEY (option_id) REFERENCES public.addon_options (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'addon_option_components_variant_id_fkey' AND conrelid = 'public.addon_option_components'::regclass) THEN
    ALTER TABLE public.addon_option_components ADD CONSTRAINT addon_option_components_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'addon_options_business_id_fkey' AND conrelid = 'public.addon_options'::regclass) THEN
    ALTER TABLE public.addon_options ADD CONSTRAINT addon_options_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'addon_options_group_id_fkey' AND conrelid = 'public.addon_options'::regclass) THEN
    ALTER TABLE public.addon_options ADD CONSTRAINT addon_options_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.addon_groups (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_clicks_partner_id_fkey' AND conrelid = 'public.affiliate_clicks'::regclass) THEN
    ALTER TABLE public.affiliate_clicks ADD CONSTRAINT affiliate_clicks_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES public.affiliate_partners (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_commissions_business_id_fkey' AND conrelid = 'public.affiliate_commissions'::regclass) THEN
    ALTER TABLE public.affiliate_commissions ADD CONSTRAINT affiliate_commissions_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_commissions_invoice_id_fkey' AND conrelid = 'public.affiliate_commissions'::regclass) THEN
    ALTER TABLE public.affiliate_commissions ADD CONSTRAINT affiliate_commissions_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.billing_invoices (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_commissions_partner_id_fkey' AND conrelid = 'public.affiliate_commissions'::regclass) THEN
    ALTER TABLE public.affiliate_commissions ADD CONSTRAINT affiliate_commissions_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES public.affiliate_partners (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_commissions_payment_id_fkey' AND conrelid = 'public.affiliate_commissions'::regclass) THEN
    ALTER TABLE public.affiliate_commissions ADD CONSTRAINT affiliate_commissions_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.subscription_payments (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_commissions_payout_id_fkey' AND conrelid = 'public.affiliate_commissions'::regclass) THEN
    ALTER TABLE public.affiliate_commissions ADD CONSTRAINT affiliate_commissions_payout_id_fkey FOREIGN KEY (payout_id) REFERENCES public.affiliate_payouts (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_commissions_referral_id_fkey' AND conrelid = 'public.affiliate_commissions'::regclass) THEN
    ALTER TABLE public.affiliate_commissions ADD CONSTRAINT affiliate_commissions_referral_id_fkey FOREIGN KEY (referral_id) REFERENCES public.affiliate_referrals (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_commissions_reverses_id_fkey' AND conrelid = 'public.affiliate_commissions'::regclass) THEN
    ALTER TABLE public.affiliate_commissions ADD CONSTRAINT affiliate_commissions_reverses_id_fkey FOREIGN KEY (reverses_id) REFERENCES public.affiliate_commissions (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_commissions_subscription_id_fkey' AND conrelid = 'public.affiliate_commissions'::regclass) THEN
    ALTER TABLE public.affiliate_commissions ADD CONSTRAINT affiliate_commissions_subscription_id_fkey FOREIGN KEY (subscription_id) REFERENCES public.subscriptions (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_partners_application_id_fkey' AND conrelid = 'public.affiliate_partners'::regclass) THEN
    ALTER TABLE public.affiliate_partners ADD CONSTRAINT affiliate_partners_application_id_fkey FOREIGN KEY (application_id) REFERENCES public.affiliate_applications (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_payouts_partner_id_fkey' AND conrelid = 'public.affiliate_payouts'::regclass) THEN
    ALTER TABLE public.affiliate_payouts ADD CONSTRAINT affiliate_payouts_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES public.affiliate_partners (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_referrals_business_id_fkey' AND conrelid = 'public.affiliate_referrals'::regclass) THEN
    ALTER TABLE public.affiliate_referrals ADD CONSTRAINT affiliate_referrals_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_referrals_partner_id_fkey' AND conrelid = 'public.affiliate_referrals'::regclass) THEN
    ALTER TABLE public.affiliate_referrals ADD CONSTRAINT affiliate_referrals_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES public.affiliate_partners (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'affiliate_referrals_promo_code_id_fkey' AND conrelid = 'public.affiliate_referrals'::regclass) THEN
    ALTER TABLE public.affiliate_referrals ADD CONSTRAINT affiliate_referrals_promo_code_id_fkey FOREIGN KEY (promo_code_id) REFERENCES public.promo_codes (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_business_id_fkey' AND conrelid = 'public.attendance'::regclass) THEN
    ALTER TABLE public.attendance ADD CONSTRAINT attendance_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_employee_id_fkey' AND conrelid = 'public.attendance'::regclass) THEN
    ALTER TABLE public.attendance ADD CONSTRAINT attendance_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_logs_business_id_fkey' AND conrelid = 'public.audit_logs'::regclass) THEN
    ALTER TABLE public.audit_logs ADD CONSTRAINT audit_logs_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'batches_business_id_fkey' AND conrelid = 'public.batches'::regclass) THEN
    ALTER TABLE public.batches ADD CONSTRAINT batches_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'batches_product_id_fkey' AND conrelid = 'public.batches'::regclass) THEN
    ALTER TABLE public.batches ADD CONSTRAINT batches_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'batches_supplier_id_fkey' AND conrelid = 'public.batches'::regclass) THEN
    ALTER TABLE public.batches ADD CONSTRAINT batches_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'batches_variant_id_fkey' AND conrelid = 'public.batches'::regclass) THEN
    ALTER TABLE public.batches ADD CONSTRAINT batches_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'batches_warehouse_id_fkey' AND conrelid = 'public.batches'::regclass) THEN
    ALTER TABLE public.batches ADD CONSTRAINT batches_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bill_of_materials_business_id_fkey' AND conrelid = 'public.bill_of_materials'::regclass) THEN
    ALTER TABLE public.bill_of_materials ADD CONSTRAINT bill_of_materials_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bill_of_materials_product_id_fkey' AND conrelid = 'public.bill_of_materials'::regclass) THEN
    ALTER TABLE public.bill_of_materials ADD CONSTRAINT bill_of_materials_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bill_of_materials_variant_id_fkey' AND conrelid = 'public.bill_of_materials'::regclass) THEN
    ALTER TABLE public.bill_of_materials ADD CONSTRAINT bill_of_materials_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'billing_checkouts_business_id_fkey' AND conrelid = 'public.billing_checkouts'::regclass) THEN
    ALTER TABLE public.billing_checkouts ADD CONSTRAINT billing_checkouts_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'billing_checkouts_plan_id_fkey' AND conrelid = 'public.billing_checkouts'::regclass) THEN
    ALTER TABLE public.billing_checkouts ADD CONSTRAINT billing_checkouts_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.subscription_plans (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'billing_invoices_business_id_fkey' AND conrelid = 'public.billing_invoices'::regclass) THEN
    ALTER TABLE public.billing_invoices ADD CONSTRAINT billing_invoices_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'billing_invoices_subscription_id_fkey' AND conrelid = 'public.billing_invoices'::regclass) THEN
    ALTER TABLE public.billing_invoices ADD CONSTRAINT billing_invoices_subscription_id_fkey FOREIGN KEY (subscription_id) REFERENCES public.subscriptions (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bom_items_bom_id_fkey' AND conrelid = 'public.bom_items'::regclass) THEN
    ALTER TABLE public.bom_items ADD CONSTRAINT bom_items_bom_id_fkey FOREIGN KEY (bom_id) REFERENCES public.bill_of_materials (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bom_items_business_id_fkey' AND conrelid = 'public.bom_items'::regclass) THEN
    ALTER TABLE public.bom_items ADD CONSTRAINT bom_items_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bom_items_component_product_id_fkey' AND conrelid = 'public.bom_items'::regclass) THEN
    ALTER TABLE public.bom_items ADD CONSTRAINT bom_items_component_product_id_fkey FOREIGN KEY (component_product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bom_items_variant_id_fkey' AND conrelid = 'public.bom_items'::regclass) THEN
    ALTER TABLE public.bom_items ADD CONSTRAINT bom_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bundle_components_bundle_product_id_fkey' AND conrelid = 'public.bundle_components'::regclass) THEN
    ALTER TABLE public.bundle_components ADD CONSTRAINT bundle_components_bundle_product_id_fkey FOREIGN KEY (bundle_product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bundle_components_business_id_fkey' AND conrelid = 'public.bundle_components'::regclass) THEN
    ALTER TABLE public.bundle_components ADD CONSTRAINT bundle_components_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bundle_components_component_product_id_fkey' AND conrelid = 'public.bundle_components'::regclass) THEN
    ALTER TABLE public.bundle_components ADD CONSTRAINT bundle_components_component_product_id_fkey FOREIGN KEY (component_product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bundle_components_variant_id_fkey' AND conrelid = 'public.bundle_components'::regclass) THEN
    ALTER TABLE public.bundle_components ADD CONSTRAINT bundle_components_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'business_compliance_business_id_fkey' AND conrelid = 'public.business_compliance'::regclass) THEN
    ALTER TABLE public.business_compliance ADD CONSTRAINT business_compliance_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'business_onboarding_business_id_fkey' AND conrelid = 'public.business_onboarding'::regclass) THEN
    ALTER TABLE public.business_onboarding ADD CONSTRAINT business_onboarding_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'business_settings_business_id_fkey' AND conrelid = 'public.business_settings'::regclass) THEN
    ALTER TABLE public.business_settings ADD CONSTRAINT business_settings_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'business_withholding_atcs_business_id_fkey' AND conrelid = 'public.business_withholding_atcs'::regclass) THEN
    ALTER TABLE public.business_withholding_atcs ADD CONSTRAINT business_withholding_atcs_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cash_registers_business_id_fkey' AND conrelid = 'public.cash_registers'::regclass) THEN
    ALTER TABLE public.cash_registers ADD CONSTRAINT cash_registers_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cash_registers_location_id_fkey' AND conrelid = 'public.cash_registers'::regclass) THEN
    ALTER TABLE public.cash_registers ADD CONSTRAINT cash_registers_location_id_fkey FOREIGN KEY (location_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cash_transactions_business_id_fkey' AND conrelid = 'public.cash_transactions'::regclass) THEN
    ALTER TABLE public.cash_transactions ADD CONSTRAINT cash_transactions_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'categories_business_id_fkey' AND conrelid = 'public.categories'::regclass) THEN
    ALTER TABLE public.categories ADD CONSTRAINT categories_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'categories_parent_id_fkey' AND conrelid = 'public.categories'::regclass) THEN
    ALTER TABLE public.categories ADD CONSTRAINT categories_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.categories (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'commerce_allocations_business_id_fkey' AND conrelid = 'public.commerce_allocations'::regclass) THEN
    ALTER TABLE public.commerce_allocations ADD CONSTRAINT commerce_allocations_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'commerce_connections_business_id_fkey' AND conrelid = 'public.commerce_connections'::regclass) THEN
    ALTER TABLE public.commerce_connections ADD CONSTRAINT commerce_connections_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'commerce_credentials_business_id_fkey' AND conrelid = 'public.commerce_credentials'::regclass) THEN
    ALTER TABLE public.commerce_credentials ADD CONSTRAINT commerce_credentials_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'commerce_credentials_connection_id_fkey' AND conrelid = 'public.commerce_credentials'::regclass) THEN
    ALTER TABLE public.commerce_credentials ADD CONSTRAINT commerce_credentials_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.commerce_connections (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'commerce_listings_business_id_fkey' AND conrelid = 'public.commerce_listings'::regclass) THEN
    ALTER TABLE public.commerce_listings ADD CONSTRAINT commerce_listings_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'commerce_order_payloads_business_id_fkey' AND conrelid = 'public.commerce_order_payloads'::regclass) THEN
    ALTER TABLE public.commerce_order_payloads ADD CONSTRAINT commerce_order_payloads_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'commerce_sync_job_payloads_business_id_fkey' AND conrelid = 'public.commerce_sync_job_payloads'::regclass) THEN
    ALTER TABLE public.commerce_sync_job_payloads ADD CONSTRAINT commerce_sync_job_payloads_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'commerce_sync_jobs_business_id_fkey' AND conrelid = 'public.commerce_sync_jobs'::regclass) THEN
    ALTER TABLE public.commerce_sync_jobs ADD CONSTRAINT commerce_sync_jobs_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'commerce_webhook_inbox_business_id_fkey' AND conrelid = 'public.commerce_webhook_inbox'::regclass) THEN
    ALTER TABLE public.commerce_webhook_inbox ADD CONSTRAINT commerce_webhook_inbox_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'commerce_webhook_payloads_business_id_fkey' AND conrelid = 'public.commerce_webhook_payloads'::regclass) THEN
    ALTER TABLE public.commerce_webhook_payloads ADD CONSTRAINT commerce_webhook_payloads_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cost_history_business_id_fkey' AND conrelid = 'public.cost_history'::regclass) THEN
    ALTER TABLE public.cost_history ADD CONSTRAINT cost_history_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cost_history_product_id_fkey' AND conrelid = 'public.cost_history'::regclass) THEN
    ALTER TABLE public.cost_history ADD CONSTRAINT cost_history_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cost_history_variant_id_fkey' AND conrelid = 'public.cost_history'::regclass) THEN
    ALTER TABLE public.cost_history ADD CONSTRAINT cost_history_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customers_business_id_fkey' AND conrelid = 'public.customers'::regclass) THEN
    ALTER TABLE public.customers ADD CONSTRAINT customers_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'doc_sequences_business_id_fkey' AND conrelid = 'public.doc_sequences'::regclass) THEN
    ALTER TABLE public.doc_sequences ADD CONSTRAINT doc_sequences_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employees_business_id_fkey' AND conrelid = 'public.employees'::regclass) THEN
    ALTER TABLE public.employees ADD CONSTRAINT employees_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_government_ids_business_id_fkey' AND conrelid = 'public.employee_government_ids'::regclass) THEN
    ALTER TABLE public.employee_government_ids ADD CONSTRAINT employee_government_ids_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_government_ids_employee_id_fkey' AND conrelid = 'public.employee_government_ids'::regclass) THEN
    ALTER TABLE public.employee_government_ids ADD CONSTRAINT employee_government_ids_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employments_business_id_fkey' AND conrelid = 'public.employments'::regclass) THEN
    ALTER TABLE public.employments ADD CONSTRAINT employments_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employments_employee_id_fkey' AND conrelid = 'public.employments'::regclass) THEN
    ALTER TABLE public.employments ADD CONSTRAINT employments_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employments_legal_entity_id_fkey' AND conrelid = 'public.employments'::regclass) THEN
    ALTER TABLE public.employments ADD CONSTRAINT employments_legal_entity_id_fkey FOREIGN KEY (legal_entity_id) REFERENCES public.legal_entities (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'expenses_business_id_fkey' AND conrelid = 'public.expenses'::regclass) THEN
    ALTER TABLE public.expenses ADD CONSTRAINT expenses_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'external_order_lines_business_id_fkey' AND conrelid = 'public.external_order_lines'::regclass) THEN
    ALTER TABLE public.external_order_lines ADD CONSTRAINT external_order_lines_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'external_orders_business_id_fkey' AND conrelid = 'public.external_orders'::regclass) THEN
    ALTER TABLE public.external_orders ADD CONSTRAINT external_orders_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'goods_receipt_items_business_id_fkey' AND conrelid = 'public.goods_receipt_items'::regclass) THEN
    ALTER TABLE public.goods_receipt_items ADD CONSTRAINT goods_receipt_items_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'goods_receipt_items_product_id_fkey' AND conrelid = 'public.goods_receipt_items'::regclass) THEN
    ALTER TABLE public.goods_receipt_items ADD CONSTRAINT goods_receipt_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'goods_receipt_items_purchase_order_item_id_fkey' AND conrelid = 'public.goods_receipt_items'::regclass) THEN
    ALTER TABLE public.goods_receipt_items ADD CONSTRAINT goods_receipt_items_purchase_order_item_id_fkey FOREIGN KEY (purchase_order_item_id) REFERENCES public.purchase_order_items (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'goods_receipt_items_receipt_id_fkey' AND conrelid = 'public.goods_receipt_items'::regclass) THEN
    ALTER TABLE public.goods_receipt_items ADD CONSTRAINT goods_receipt_items_receipt_id_fkey FOREIGN KEY (receipt_id) REFERENCES public.goods_receipts (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'goods_receipt_items_variant_id_fkey' AND conrelid = 'public.goods_receipt_items'::regclass) THEN
    ALTER TABLE public.goods_receipt_items ADD CONSTRAINT goods_receipt_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'goods_receipts_business_id_fkey' AND conrelid = 'public.goods_receipts'::regclass) THEN
    ALTER TABLE public.goods_receipts ADD CONSTRAINT goods_receipts_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'goods_receipts_purchase_order_id_fkey' AND conrelid = 'public.goods_receipts'::regclass) THEN
    ALTER TABLE public.goods_receipts ADD CONSTRAINT goods_receipts_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES public.purchase_orders (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'goods_receipts_supplier_id_fkey' AND conrelid = 'public.goods_receipts'::regclass) THEN
    ALTER TABLE public.goods_receipts ADD CONSTRAINT goods_receipts_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'goods_receipts_warehouse_id_fkey' AND conrelid = 'public.goods_receipts'::regclass) THEN
    ALTER TABLE public.goods_receipts ADD CONSTRAINT goods_receipts_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'held_orders_business_id_fkey' AND conrelid = 'public.held_orders'::regclass) THEN
    ALTER TABLE public.held_orders ADD CONSTRAINT held_orders_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'held_orders_customer_id_fkey' AND conrelid = 'public.held_orders'::regclass) THEN
    ALTER TABLE public.held_orders ADD CONSTRAINT held_orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'held_orders_location_id_fkey' AND conrelid = 'public.held_orders'::regclass) THEN
    ALTER TABLE public.held_orders ADD CONSTRAINT held_orders_location_id_fkey FOREIGN KEY (location_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'held_orders_register_id_fkey' AND conrelid = 'public.held_orders'::regclass) THEN
    ALTER TABLE public.held_orders ADD CONSTRAINT held_orders_register_id_fkey FOREIGN KEY (register_id) REFERENCES public.cash_registers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_balances_batch_id_fkey' AND conrelid = 'public.inventory_balances'::regclass) THEN
    ALTER TABLE public.inventory_balances ADD CONSTRAINT inventory_balances_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_balances_business_id_fkey' AND conrelid = 'public.inventory_balances'::regclass) THEN
    ALTER TABLE public.inventory_balances ADD CONSTRAINT inventory_balances_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_balances_product_id_fkey' AND conrelid = 'public.inventory_balances'::regclass) THEN
    ALTER TABLE public.inventory_balances ADD CONSTRAINT inventory_balances_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_balances_variant_id_fkey' AND conrelid = 'public.inventory_balances'::regclass) THEN
    ALTER TABLE public.inventory_balances ADD CONSTRAINT inventory_balances_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_balances_warehouse_id_fkey' AND conrelid = 'public.inventory_balances'::regclass) THEN
    ALTER TABLE public.inventory_balances ADD CONSTRAINT inventory_balances_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_cost_layers_business_id_fkey' AND conrelid = 'public.inventory_cost_layers'::regclass) THEN
    ALTER TABLE public.inventory_cost_layers ADD CONSTRAINT inventory_cost_layers_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_cost_layers_movement_id_fkey' AND conrelid = 'public.inventory_cost_layers'::regclass) THEN
    ALTER TABLE public.inventory_cost_layers ADD CONSTRAINT inventory_cost_layers_movement_id_fkey FOREIGN KEY (movement_id) REFERENCES public.inventory_movements (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_cost_layers_product_id_fkey' AND conrelid = 'public.inventory_cost_layers'::regclass) THEN
    ALTER TABLE public.inventory_cost_layers ADD CONSTRAINT inventory_cost_layers_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_cost_layers_variant_id_fkey' AND conrelid = 'public.inventory_cost_layers'::regclass) THEN
    ALTER TABLE public.inventory_cost_layers ADD CONSTRAINT inventory_cost_layers_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_cost_layers_warehouse_id_fkey' AND conrelid = 'public.inventory_cost_layers'::regclass) THEN
    ALTER TABLE public.inventory_cost_layers ADD CONSTRAINT inventory_cost_layers_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_movements_approved_by_fkey' AND conrelid = 'public.inventory_movements'::regclass) THEN
    ALTER TABLE public.inventory_movements ADD CONSTRAINT inventory_movements_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES public.profiles (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_movements_batch_id_fkey' AND conrelid = 'public.inventory_movements'::regclass) THEN
    ALTER TABLE public.inventory_movements ADD CONSTRAINT inventory_movements_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_movements_business_id_fkey' AND conrelid = 'public.inventory_movements'::regclass) THEN
    ALTER TABLE public.inventory_movements ADD CONSTRAINT inventory_movements_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_movements_product_id_fkey' AND conrelid = 'public.inventory_movements'::regclass) THEN
    ALTER TABLE public.inventory_movements ADD CONSTRAINT inventory_movements_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_movements_serial_id_fkey' AND conrelid = 'public.inventory_movements'::regclass) THEN
    ALTER TABLE public.inventory_movements ADD CONSTRAINT inventory_movements_serial_id_fkey FOREIGN KEY (serial_id) REFERENCES public.serial_numbers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_movements_to_warehouse_id_fkey' AND conrelid = 'public.inventory_movements'::regclass) THEN
    ALTER TABLE public.inventory_movements ADD CONSTRAINT inventory_movements_to_warehouse_id_fkey FOREIGN KEY (to_warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_movements_variant_id_fkey' AND conrelid = 'public.inventory_movements'::regclass) THEN
    ALTER TABLE public.inventory_movements ADD CONSTRAINT inventory_movements_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_movements_warehouse_id_fkey' AND conrelid = 'public.inventory_movements'::regclass) THEN
    ALTER TABLE public.inventory_movements ADD CONSTRAINT inventory_movements_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_reservations_business_id_fkey' AND conrelid = 'public.inventory_reservations'::regclass) THEN
    ALTER TABLE public.inventory_reservations ADD CONSTRAINT inventory_reservations_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_reservations_product_id_fkey' AND conrelid = 'public.inventory_reservations'::regclass) THEN
    ALTER TABLE public.inventory_reservations ADD CONSTRAINT inventory_reservations_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_reservations_sale_id_fkey' AND conrelid = 'public.inventory_reservations'::regclass) THEN
    ALTER TABLE public.inventory_reservations ADD CONSTRAINT inventory_reservations_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES public.sales (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_reservations_variant_id_fkey' AND conrelid = 'public.inventory_reservations'::regclass) THEN
    ALTER TABLE public.inventory_reservations ADD CONSTRAINT inventory_reservations_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_reservations_warehouse_id_fkey' AND conrelid = 'public.inventory_reservations'::regclass) THEN
    ALTER TABLE public.inventory_reservations ADD CONSTRAINT inventory_reservations_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_business_id_fkey' AND conrelid = 'public.invoices'::regclass) THEN
    ALTER TABLE public.invoices ADD CONSTRAINT invoices_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_customer_id_fkey' AND conrelid = 'public.invoices'::regclass) THEN
    ALTER TABLE public.invoices ADD CONSTRAINT invoices_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_parent_invoice_id_fkey' AND conrelid = 'public.invoices'::regclass) THEN
    ALTER TABLE public.invoices ADD CONSTRAINT invoices_parent_invoice_id_fkey FOREIGN KEY (parent_invoice_id) REFERENCES public.invoices (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_sale_id_fkey' AND conrelid = 'public.invoices'::regclass) THEN
    ALTER TABLE public.invoices ADD CONSTRAINT invoices_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES public.sales (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'kpis_business_id_fkey' AND conrelid = 'public.kpis'::regclass) THEN
    ALTER TABLE public.kpis ADD CONSTRAINT kpis_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'negative_stock_approvals_business_id_fkey' AND conrelid = 'public.negative_stock_approvals'::regclass) THEN
    ALTER TABLE public.negative_stock_approvals ADD CONSTRAINT negative_stock_approvals_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'negative_stock_approvals_sale_id_fkey' AND conrelid = 'public.negative_stock_approvals'::regclass) THEN
    ALTER TABLE public.negative_stock_approvals ADD CONSTRAINT negative_stock_approvals_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES public.sales (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'negative_stock_pin_attempts_business_id_fkey' AND conrelid = 'public.negative_stock_pin_attempts'::regclass) THEN
    ALTER TABLE public.negative_stock_pin_attempts ADD CONSTRAINT negative_stock_pin_attempts_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'negative_stock_pin_credentials_business_id_fkey' AND conrelid = 'public.negative_stock_pin_credentials'::regclass) THEN
    ALTER TABLE public.negative_stock_pin_credentials ADD CONSTRAINT negative_stock_pin_credentials_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_business_id_fkey' AND conrelid = 'public.notifications'::regclass) THEN
    ALTER TABLE public.notifications ADD CONSTRAINT notifications_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'legal_entities_business_id_fkey' AND conrelid = 'public.legal_entities'::regclass) THEN
    ALTER TABLE public.legal_entities ADD CONSTRAINT legal_entities_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payroll_business_id_fkey' AND conrelid = 'public.payroll'::regclass) THEN
    ALTER TABLE public.payroll ADD CONSTRAINT payroll_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payroll_employee_id_fkey' AND conrelid = 'public.payroll'::regclass) THEN
    ALTER TABLE public.payroll ADD CONSTRAINT payroll_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payroll_employment_id_fkey' AND conrelid = 'public.payroll'::regclass) THEN
    ALTER TABLE public.payroll ADD CONSTRAINT payroll_employment_id_fkey FOREIGN KEY (employment_id) REFERENCES public.employments (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payroll_legal_entity_id_fkey' AND conrelid = 'public.payroll'::regclass) THEN
    ALTER TABLE public.payroll ADD CONSTRAINT payroll_legal_entity_id_fkey FOREIGN KEY (legal_entity_id) REFERENCES public.legal_entities (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payroll_profiles_business_id_fkey' AND conrelid = 'public.payroll_profiles'::regclass) THEN
    ALTER TABLE public.payroll_profiles ADD CONSTRAINT payroll_profiles_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payroll_profiles_employment_id_fkey' AND conrelid = 'public.payroll_profiles'::regclass) THEN
    ALTER TABLE public.payroll_profiles ADD CONSTRAINT payroll_profiles_employment_id_fkey FOREIGN KEY (employment_id) REFERENCES public.employments (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payslip_lines_business_id_fkey' AND conrelid = 'public.payslip_lines'::regclass) THEN
    ALTER TABLE public.payslip_lines ADD CONSTRAINT payslip_lines_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payslip_lines_employment_id_fkey' AND conrelid = 'public.payslip_lines'::regclass) THEN
    ALTER TABLE public.payslip_lines ADD CONSTRAINT payslip_lines_employment_id_fkey FOREIGN KEY (employment_id) REFERENCES public.employments (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payslip_lines_payroll_id_fkey' AND conrelid = 'public.payslip_lines'::regclass) THEN
    ALTER TABLE public.payslip_lines ADD CONSTRAINT payslip_lines_payroll_id_fkey FOREIGN KEY (payroll_id) REFERENCES public.payroll (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payslip_lines_ruleset_id_fkey' AND conrelid = 'public.payslip_lines'::regclass) THEN
    ALTER TABLE public.payslip_lines ADD CONSTRAINT payslip_lines_ruleset_id_fkey FOREIGN KEY (ruleset_id) REFERENCES public.statutory_rulesets (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'statutory_rulesets_business_id_fkey' AND conrelid = 'public.statutory_rulesets'::regclass) THEN
    ALTER TABLE public.statutory_rulesets ADD CONSTRAINT statutory_rulesets_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'statutory_rulesets_legal_entity_id_fkey' AND conrelid = 'public.statutory_rulesets'::regclass) THEN
    ALTER TABLE public.statutory_rulesets ADD CONSTRAINT statutory_rulesets_legal_entity_id_fkey FOREIGN KEY (legal_entity_id) REFERENCES public.legal_entities (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plan_entitlements_plan_id_fkey' AND conrelid = 'public.plan_entitlements'::regclass) THEN
    ALTER TABLE public.plan_entitlements ADD CONSTRAINT plan_entitlements_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.subscription_plans (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pos_qrph_payments_business_id_fkey' AND conrelid = 'public.pos_qrph_payments'::regclass) THEN
    ALTER TABLE public.pos_qrph_payments ADD CONSTRAINT pos_qrph_payments_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pos_qrph_payments_sale_id_fkey' AND conrelid = 'public.pos_qrph_payments'::regclass) THEN
    ALTER TABLE public.pos_qrph_payments ADD CONSTRAINT pos_qrph_payments_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES public.sales (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'price_history_business_id_fkey' AND conrelid = 'public.price_history'::regclass) THEN
    ALTER TABLE public.price_history ADD CONSTRAINT price_history_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'price_history_product_id_fkey' AND conrelid = 'public.price_history'::regclass) THEN
    ALTER TABLE public.price_history ADD CONSTRAINT price_history_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'price_history_variant_id_fkey' AND conrelid = 'public.price_history'::regclass) THEN
    ALTER TABLE public.price_history ADD CONSTRAINT price_history_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'price_lists_business_id_fkey' AND conrelid = 'public.price_lists'::regclass) THEN
    ALTER TABLE public.price_lists ADD CONSTRAINT price_lists_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'price_lists_customer_id_fkey' AND conrelid = 'public.price_lists'::regclass) THEN
    ALTER TABLE public.price_lists ADD CONSTRAINT price_lists_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'price_lists_product_id_fkey' AND conrelid = 'public.price_lists'::regclass) THEN
    ALTER TABLE public.price_lists ADD CONSTRAINT price_lists_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'price_lists_variant_id_fkey' AND conrelid = 'public.price_lists'::regclass) THEN
    ALTER TABLE public.price_lists ADD CONSTRAINT price_lists_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_addon_groups_business_id_fkey' AND conrelid = 'public.product_addon_groups'::regclass) THEN
    ALTER TABLE public.product_addon_groups ADD CONSTRAINT product_addon_groups_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_addon_groups_group_id_fkey' AND conrelid = 'public.product_addon_groups'::regclass) THEN
    ALTER TABLE public.product_addon_groups ADD CONSTRAINT product_addon_groups_group_id_fkey FOREIGN KEY (group_id) REFERENCES public.addon_groups (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_addon_groups_product_id_fkey' AND conrelid = 'public.product_addon_groups'::regclass) THEN
    ALTER TABLE public.product_addon_groups ADD CONSTRAINT product_addon_groups_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_variants_business_id_fkey' AND conrelid = 'public.product_variants'::regclass) THEN
    ALTER TABLE public.product_variants ADD CONSTRAINT product_variants_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_variants_product_id_fkey' AND conrelid = 'public.product_variants'::regclass) THEN
    ALTER TABLE public.product_variants ADD CONSTRAINT product_variants_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'production_orders_bom_id_fkey' AND conrelid = 'public.production_orders'::regclass) THEN
    ALTER TABLE public.production_orders ADD CONSTRAINT production_orders_bom_id_fkey FOREIGN KEY (bom_id) REFERENCES public.bill_of_materials (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'production_orders_business_id_fkey' AND conrelid = 'public.production_orders'::regclass) THEN
    ALTER TABLE public.production_orders ADD CONSTRAINT production_orders_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'production_orders_product_id_fkey' AND conrelid = 'public.production_orders'::regclass) THEN
    ALTER TABLE public.production_orders ADD CONSTRAINT production_orders_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'production_orders_warehouse_id_fkey' AND conrelid = 'public.production_orders'::regclass) THEN
    ALTER TABLE public.production_orders ADD CONSTRAINT production_orders_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_assigned_employee_id_fkey' AND conrelid = 'public.products'::regclass) THEN
    ALTER TABLE public.products ADD CONSTRAINT products_assigned_employee_id_fkey FOREIGN KEY (assigned_employee_id) REFERENCES public.employees (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_business_id_fkey' AND conrelid = 'public.products'::regclass) THEN
    ALTER TABLE public.products ADD CONSTRAINT products_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_category_id_fkey' AND conrelid = 'public.products'::regclass) THEN
    ALTER TABLE public.products ADD CONSTRAINT products_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_default_location_id_fkey' AND conrelid = 'public.products'::regclass) THEN
    ALTER TABLE public.products ADD CONSTRAINT products_default_location_id_fkey FOREIGN KEY (default_location_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_subcategory_id_fkey' AND conrelid = 'public.products'::regclass) THEN
    ALTER TABLE public.products ADD CONSTRAINT products_subcategory_id_fkey FOREIGN KEY (subcategory_id) REFERENCES public.categories (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_supplier_id_fkey' AND conrelid = 'public.products'::regclass) THEN
    ALTER TABLE public.products ADD CONSTRAINT products_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promo_code_redemptions_business_id_fkey' AND conrelid = 'public.promo_code_redemptions'::regclass) THEN
    ALTER TABLE public.promo_code_redemptions ADD CONSTRAINT promo_code_redemptions_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promo_code_redemptions_plan_id_fkey' AND conrelid = 'public.promo_code_redemptions'::regclass) THEN
    ALTER TABLE public.promo_code_redemptions ADD CONSTRAINT promo_code_redemptions_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.subscription_plans (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promo_code_redemptions_promo_code_id_fkey' AND conrelid = 'public.promo_code_redemptions'::regclass) THEN
    ALTER TABLE public.promo_code_redemptions ADD CONSTRAINT promo_code_redemptions_promo_code_id_fkey FOREIGN KEY (promo_code_id) REFERENCES public.promo_codes (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promo_code_redemptions_subscription_id_fkey' AND conrelid = 'public.promo_code_redemptions'::regclass) THEN
    ALTER TABLE public.promo_code_redemptions ADD CONSTRAINT promo_code_redemptions_subscription_id_fkey FOREIGN KEY (subscription_id) REFERENCES public.subscriptions (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'promo_codes_affiliate_partner_id_fkey' AND conrelid = 'public.promo_codes'::regclass) THEN
    ALTER TABLE public.promo_codes ADD CONSTRAINT promo_codes_affiliate_partner_id_fkey FOREIGN KEY (affiliate_partner_id) REFERENCES public.affiliate_partners (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_order_items_business_id_fkey' AND conrelid = 'public.purchase_order_items'::regclass) THEN
    ALTER TABLE public.purchase_order_items ADD CONSTRAINT purchase_order_items_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_order_items_product_id_fkey' AND conrelid = 'public.purchase_order_items'::regclass) THEN
    ALTER TABLE public.purchase_order_items ADD CONSTRAINT purchase_order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_order_items_purchase_order_id_fkey' AND conrelid = 'public.purchase_order_items'::regclass) THEN
    ALTER TABLE public.purchase_order_items ADD CONSTRAINT purchase_order_items_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES public.purchase_orders (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_order_items_variant_id_fkey' AND conrelid = 'public.purchase_order_items'::regclass) THEN
    ALTER TABLE public.purchase_order_items ADD CONSTRAINT purchase_order_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_business_id_fkey' AND conrelid = 'public.purchase_orders'::regclass) THEN
    ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_supplier_id_fkey' AND conrelid = 'public.purchase_orders'::regclass) THEN
    ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_warehouse_id_fkey' AND conrelid = 'public.purchase_orders'::regclass) THEN
    ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_request_items_business_id_fkey' AND conrelid = 'public.purchase_request_items'::regclass) THEN
    ALTER TABLE public.purchase_request_items ADD CONSTRAINT purchase_request_items_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_request_items_product_id_fkey' AND conrelid = 'public.purchase_request_items'::regclass) THEN
    ALTER TABLE public.purchase_request_items ADD CONSTRAINT purchase_request_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_request_items_variant_id_fkey' AND conrelid = 'public.purchase_request_items'::regclass) THEN
    ALTER TABLE public.purchase_request_items ADD CONSTRAINT purchase_request_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_requests_business_id_fkey' AND conrelid = 'public.purchase_requests'::regclass) THEN
    ALTER TABLE public.purchase_requests ADD CONSTRAINT purchase_requests_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_requests_converted_po_id_fkey' AND conrelid = 'public.purchase_requests'::regclass) THEN
    ALTER TABLE public.purchase_requests ADD CONSTRAINT purchase_requests_converted_po_id_fkey FOREIGN KEY (converted_po_id) REFERENCES public.purchase_orders (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_requests_supplier_id_fkey' AND conrelid = 'public.purchase_requests'::regclass) THEN
    ALTER TABLE public.purchase_requests ADD CONSTRAINT purchase_requests_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_requests_warehouse_id_fkey' AND conrelid = 'public.purchase_requests'::regclass) THEN
    ALTER TABLE public.purchase_requests ADD CONSTRAINT purchase_requests_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_return_items_batch_id_fkey' AND conrelid = 'public.purchase_return_items'::regclass) THEN
    ALTER TABLE public.purchase_return_items ADD CONSTRAINT purchase_return_items_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_return_items_business_id_fkey' AND conrelid = 'public.purchase_return_items'::regclass) THEN
    ALTER TABLE public.purchase_return_items ADD CONSTRAINT purchase_return_items_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_return_items_product_id_fkey' AND conrelid = 'public.purchase_return_items'::regclass) THEN
    ALTER TABLE public.purchase_return_items ADD CONSTRAINT purchase_return_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_return_items_return_id_fkey' AND conrelid = 'public.purchase_return_items'::regclass) THEN
    ALTER TABLE public.purchase_return_items ADD CONSTRAINT purchase_return_items_return_id_fkey FOREIGN KEY (return_id) REFERENCES public.purchase_returns (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_return_items_variant_id_fkey' AND conrelid = 'public.purchase_return_items'::regclass) THEN
    ALTER TABLE public.purchase_return_items ADD CONSTRAINT purchase_return_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_returns_business_id_fkey' AND conrelid = 'public.purchase_returns'::regclass) THEN
    ALTER TABLE public.purchase_returns ADD CONSTRAINT purchase_returns_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_returns_goods_receipt_id_fkey' AND conrelid = 'public.purchase_returns'::regclass) THEN
    ALTER TABLE public.purchase_returns ADD CONSTRAINT purchase_returns_goods_receipt_id_fkey FOREIGN KEY (goods_receipt_id) REFERENCES public.goods_receipts (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_returns_purchase_order_id_fkey' AND conrelid = 'public.purchase_returns'::regclass) THEN
    ALTER TABLE public.purchase_returns ADD CONSTRAINT purchase_returns_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES public.purchase_orders (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_returns_supplier_id_fkey' AND conrelid = 'public.purchase_returns'::regclass) THEN
    ALTER TABLE public.purchase_returns ADD CONSTRAINT purchase_returns_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_returns_warehouse_id_fkey' AND conrelid = 'public.purchase_returns'::regclass) THEN
    ALTER TABLE public.purchase_returns ADD CONSTRAINT purchase_returns_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'qrph_payments_business_id_fkey' AND conrelid = 'public.qrph_payments'::regclass) THEN
    ALTER TABLE public.qrph_payments ADD CONSTRAINT qrph_payments_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'qrph_payments_invoice_id_fkey' AND conrelid = 'public.qrph_payments'::regclass) THEN
    ALTER TABLE public.qrph_payments ADD CONSTRAINT qrph_payments_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.invoices (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'register_movements_business_id_fkey' AND conrelid = 'public.register_movements'::regclass) THEN
    ALTER TABLE public.register_movements ADD CONSTRAINT register_movements_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'register_movements_register_id_fkey' AND conrelid = 'public.register_movements'::regclass) THEN
    ALTER TABLE public.register_movements ADD CONSTRAINT register_movements_register_id_fkey FOREIGN KEY (register_id) REFERENCES public.cash_registers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_item_addons_business_id_fkey' AND conrelid = 'public.sale_item_addons'::regclass) THEN
    ALTER TABLE public.sale_item_addons ADD CONSTRAINT sale_item_addons_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_item_addons_option_id_fkey' AND conrelid = 'public.sale_item_addons'::regclass) THEN
    ALTER TABLE public.sale_item_addons ADD CONSTRAINT sale_item_addons_option_id_fkey FOREIGN KEY (option_id) REFERENCES public.addon_options (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_item_addons_sale_item_id_fkey' AND conrelid = 'public.sale_item_addons'::regclass) THEN
    ALTER TABLE public.sale_item_addons ADD CONSTRAINT sale_item_addons_sale_item_id_fkey FOREIGN KEY (sale_item_id) REFERENCES public.sale_items (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_items_batch_id_fkey' AND conrelid = 'public.sale_items'::regclass) THEN
    ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_items_business_id_fkey' AND conrelid = 'public.sale_items'::regclass) THEN
    ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_items_product_id_fkey' AND conrelid = 'public.sale_items'::regclass) THEN
    ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_items_sale_id_fkey' AND conrelid = 'public.sale_items'::regclass) THEN
    ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES public.sales (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_items_variant_id_fkey' AND conrelid = 'public.sale_items'::regclass) THEN
    ALTER TABLE public.sale_items ADD CONSTRAINT sale_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_payments_business_id_fkey' AND conrelid = 'public.sale_payments'::regclass) THEN
    ALTER TABLE public.sale_payments ADD CONSTRAINT sale_payments_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_payments_register_id_fkey' AND conrelid = 'public.sale_payments'::regclass) THEN
    ALTER TABLE public.sale_payments ADD CONSTRAINT sale_payments_register_id_fkey FOREIGN KEY (register_id) REFERENCES public.cash_registers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sale_payments_sale_id_fkey' AND conrelid = 'public.sale_payments'::regclass) THEN
    ALTER TABLE public.sale_payments ADD CONSTRAINT sale_payments_sale_id_fkey FOREIGN KEY (sale_id) REFERENCES public.sales (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_business_id_fkey' AND conrelid = 'public.sales'::regclass) THEN
    ALTER TABLE public.sales ADD CONSTRAINT sales_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_customer_id_fkey' AND conrelid = 'public.sales'::regclass) THEN
    ALTER TABLE public.sales ADD CONSTRAINT sales_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES public.customers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_location_id_fkey' AND conrelid = 'public.sales'::regclass) THEN
    ALTER TABLE public.sales ADD CONSTRAINT sales_location_id_fkey FOREIGN KEY (location_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_original_sale_id_fkey' AND conrelid = 'public.sales'::regclass) THEN
    ALTER TABLE public.sales ADD CONSTRAINT sales_original_sale_id_fkey FOREIGN KEY (original_sale_id) REFERENCES public.sales (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_quote_id_fkey' AND conrelid = 'public.sales'::regclass) THEN
    ALTER TABLE public.sales ADD CONSTRAINT sales_quote_id_fkey FOREIGN KEY (quote_id) REFERENCES public.sales (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_sales_order_id_fkey' AND conrelid = 'public.sales'::regclass) THEN
    ALTER TABLE public.sales ADD CONSTRAINT sales_sales_order_id_fkey FOREIGN KEY (sales_order_id) REFERENCES public.sales (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'serial_numbers_business_id_fkey' AND conrelid = 'public.serial_numbers'::regclass) THEN
    ALTER TABLE public.serial_numbers ADD CONSTRAINT serial_numbers_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'serial_numbers_product_id_fkey' AND conrelid = 'public.serial_numbers'::regclass) THEN
    ALTER TABLE public.serial_numbers ADD CONSTRAINT serial_numbers_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'serial_numbers_supplier_id_fkey' AND conrelid = 'public.serial_numbers'::regclass) THEN
    ALTER TABLE public.serial_numbers ADD CONSTRAINT serial_numbers_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'serial_numbers_variant_id_fkey' AND conrelid = 'public.serial_numbers'::regclass) THEN
    ALTER TABLE public.serial_numbers ADD CONSTRAINT serial_numbers_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'serial_numbers_warehouse_id_fkey' AND conrelid = 'public.serial_numbers'::regclass) THEN
    ALTER TABLE public.serial_numbers ADD CONSTRAINT serial_numbers_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_pin_credentials_business_id_fkey' AND conrelid = 'public.staff_pin_credentials'::regclass) THEN
    ALTER TABLE public.staff_pin_credentials ADD CONSTRAINT staff_pin_credentials_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'staff_pin_credentials_employee_id_fkey' AND conrelid = 'public.staff_pin_credentials'::regclass) THEN
    ALTER TABLE public.staff_pin_credentials ADD CONSTRAINT staff_pin_credentials_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES public.employees (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_count_items_business_id_fkey' AND conrelid = 'public.stock_count_items'::regclass) THEN
    ALTER TABLE public.stock_count_items ADD CONSTRAINT stock_count_items_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_count_items_product_id_fkey' AND conrelid = 'public.stock_count_items'::regclass) THEN
    ALTER TABLE public.stock_count_items ADD CONSTRAINT stock_count_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_count_items_stock_count_id_fkey' AND conrelid = 'public.stock_count_items'::regclass) THEN
    ALTER TABLE public.stock_count_items ADD CONSTRAINT stock_count_items_stock_count_id_fkey FOREIGN KEY (stock_count_id) REFERENCES public.stock_counts (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_count_items_variant_id_fkey' AND conrelid = 'public.stock_count_items'::regclass) THEN
    ALTER TABLE public.stock_count_items ADD CONSTRAINT stock_count_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_counts_business_id_fkey' AND conrelid = 'public.stock_counts'::regclass) THEN
    ALTER TABLE public.stock_counts ADD CONSTRAINT stock_counts_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_counts_warehouse_id_fkey' AND conrelid = 'public.stock_counts'::regclass) THEN
    ALTER TABLE public.stock_counts ADD CONSTRAINT stock_counts_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_transfer_items_batch_id_fkey' AND conrelid = 'public.stock_transfer_items'::regclass) THEN
    ALTER TABLE public.stock_transfer_items ADD CONSTRAINT stock_transfer_items_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_transfer_items_dest_product_id_fkey' AND conrelid = 'public.stock_transfer_items'::regclass) THEN
    ALTER TABLE public.stock_transfer_items ADD CONSTRAINT stock_transfer_items_dest_product_id_fkey FOREIGN KEY (dest_product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_transfer_items_product_id_fkey' AND conrelid = 'public.stock_transfer_items'::regclass) THEN
    ALTER TABLE public.stock_transfer_items ADD CONSTRAINT stock_transfer_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_transfer_items_transfer_id_fkey' AND conrelid = 'public.stock_transfer_items'::regclass) THEN
    ALTER TABLE public.stock_transfer_items ADD CONSTRAINT stock_transfer_items_transfer_id_fkey FOREIGN KEY (transfer_id) REFERENCES public.stock_transfers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_transfer_items_variant_id_fkey' AND conrelid = 'public.stock_transfer_items'::regclass) THEN
    ALTER TABLE public.stock_transfer_items ADD CONSTRAINT stock_transfer_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_transfers_dest_business_id_fkey' AND conrelid = 'public.stock_transfers'::regclass) THEN
    ALTER TABLE public.stock_transfers ADD CONSTRAINT stock_transfers_dest_business_id_fkey FOREIGN KEY (dest_business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_transfers_dest_warehouse_id_fkey' AND conrelid = 'public.stock_transfers'::regclass) THEN
    ALTER TABLE public.stock_transfers ADD CONSTRAINT stock_transfers_dest_warehouse_id_fkey FOREIGN KEY (dest_warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_transfers_source_business_id_fkey' AND conrelid = 'public.stock_transfers'::regclass) THEN
    ALTER TABLE public.stock_transfers ADD CONSTRAINT stock_transfers_source_business_id_fkey FOREIGN KEY (source_business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_transfers_source_warehouse_id_fkey' AND conrelid = 'public.stock_transfers'::regclass) THEN
    ALTER TABLE public.stock_transfers ADD CONSTRAINT stock_transfers_source_warehouse_id_fkey FOREIGN KEY (source_warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscription_discounts_business_id_fkey' AND conrelid = 'public.subscription_discounts'::regclass) THEN
    ALTER TABLE public.subscription_discounts ADD CONSTRAINT subscription_discounts_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscription_discounts_promo_code_id_fkey' AND conrelid = 'public.subscription_discounts'::regclass) THEN
    ALTER TABLE public.subscription_discounts ADD CONSTRAINT subscription_discounts_promo_code_id_fkey FOREIGN KEY (promo_code_id) REFERENCES public.promo_codes (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscription_discounts_subscription_id_fkey' AND conrelid = 'public.subscription_discounts'::regclass) THEN
    ALTER TABLE public.subscription_discounts ADD CONSTRAINT subscription_discounts_subscription_id_fkey FOREIGN KEY (subscription_id) REFERENCES public.subscriptions (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscription_events_business_id_fkey' AND conrelid = 'public.subscription_events'::regclass) THEN
    ALTER TABLE public.subscription_events ADD CONSTRAINT subscription_events_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscription_events_subscription_id_fkey' AND conrelid = 'public.subscription_events'::regclass) THEN
    ALTER TABLE public.subscription_events ADD CONSTRAINT subscription_events_subscription_id_fkey FOREIGN KEY (subscription_id) REFERENCES public.subscriptions (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscription_payments_business_id_fkey' AND conrelid = 'public.subscription_payments'::regclass) THEN
    ALTER TABLE public.subscription_payments ADD CONSTRAINT subscription_payments_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscription_payments_invoice_id_fkey' AND conrelid = 'public.subscription_payments'::regclass) THEN
    ALTER TABLE public.subscription_payments ADD CONSTRAINT subscription_payments_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.billing_invoices (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscription_payments_subscription_id_fkey' AND conrelid = 'public.subscription_payments'::regclass) THEN
    ALTER TABLE public.subscription_payments ADD CONSTRAINT subscription_payments_subscription_id_fkey FOREIGN KEY (subscription_id) REFERENCES public.subscriptions (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscriptions_business_id_fkey' AND conrelid = 'public.subscriptions'::regclass) THEN
    ALTER TABLE public.subscriptions ADD CONSTRAINT subscriptions_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscriptions_pending_plan_id_fkey' AND conrelid = 'public.subscriptions'::regclass) THEN
    ALTER TABLE public.subscriptions ADD CONSTRAINT subscriptions_pending_plan_id_fkey FOREIGN KEY (pending_plan_id) REFERENCES public.subscription_plans (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscriptions_plan_id_fkey' AND conrelid = 'public.subscriptions'::regclass) THEN
    ALTER TABLE public.subscriptions ADD CONSTRAINT subscriptions_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.subscription_plans (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_credits_business_id_fkey' AND conrelid = 'public.supplier_credits'::regclass) THEN
    ALTER TABLE public.supplier_credits ADD CONSTRAINT supplier_credits_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_credits_purchase_return_id_fkey' AND conrelid = 'public.supplier_credits'::regclass) THEN
    ALTER TABLE public.supplier_credits ADD CONSTRAINT supplier_credits_purchase_return_id_fkey FOREIGN KEY (purchase_return_id) REFERENCES public.purchase_returns (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_credits_supplier_id_fkey' AND conrelid = 'public.supplier_credits'::regclass) THEN
    ALTER TABLE public.supplier_credits ADD CONSTRAINT supplier_credits_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_invoices_business_id_fkey' AND conrelid = 'public.supplier_invoices'::regclass) THEN
    ALTER TABLE public.supplier_invoices ADD CONSTRAINT supplier_invoices_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_invoices_goods_receipt_id_fkey' AND conrelid = 'public.supplier_invoices'::regclass) THEN
    ALTER TABLE public.supplier_invoices ADD CONSTRAINT supplier_invoices_goods_receipt_id_fkey FOREIGN KEY (goods_receipt_id) REFERENCES public.goods_receipts (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_invoices_purchase_order_id_fkey' AND conrelid = 'public.supplier_invoices'::regclass) THEN
    ALTER TABLE public.supplier_invoices ADD CONSTRAINT supplier_invoices_purchase_order_id_fkey FOREIGN KEY (purchase_order_id) REFERENCES public.purchase_orders (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_invoices_supplier_id_fkey' AND conrelid = 'public.supplier_invoices'::regclass) THEN
    ALTER TABLE public.supplier_invoices ADD CONSTRAINT supplier_invoices_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_price_history_business_id_fkey' AND conrelid = 'public.supplier_price_history'::regclass) THEN
    ALTER TABLE public.supplier_price_history ADD CONSTRAINT supplier_price_history_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_price_history_product_id_fkey' AND conrelid = 'public.supplier_price_history'::regclass) THEN
    ALTER TABLE public.supplier_price_history ADD CONSTRAINT supplier_price_history_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_price_history_supplier_id_fkey' AND conrelid = 'public.supplier_price_history'::regclass) THEN
    ALTER TABLE public.supplier_price_history ADD CONSTRAINT supplier_price_history_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_price_history_variant_id_fkey' AND conrelid = 'public.supplier_price_history'::regclass) THEN
    ALTER TABLE public.supplier_price_history ADD CONSTRAINT supplier_price_history_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_products_business_id_fkey' AND conrelid = 'public.supplier_products'::regclass) THEN
    ALTER TABLE public.supplier_products ADD CONSTRAINT supplier_products_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_products_product_id_fkey' AND conrelid = 'public.supplier_products'::regclass) THEN
    ALTER TABLE public.supplier_products ADD CONSTRAINT supplier_products_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'supplier_products_supplier_id_fkey' AND conrelid = 'public.supplier_products'::regclass) THEN
    ALTER TABLE public.supplier_products ADD CONSTRAINT supplier_products_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES public.suppliers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'suppliers_business_id_fkey' AND conrelid = 'public.suppliers'::regclass) THEN
    ALTER TABLE public.suppliers ADD CONSTRAINT suppliers_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tax_transactions_business_id_fkey' AND conrelid = 'public.tax_transactions'::regclass) THEN
    ALTER TABLE public.tax_transactions ADD CONSTRAINT tax_transactions_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'team_invitations_business_id_fkey' AND conrelid = 'public.team_invitations'::regclass) THEN
    ALTER TABLE public.team_invitations ADD CONSTRAINT team_invitations_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'unit_conversions_business_id_fkey' AND conrelid = 'public.unit_conversions'::regclass) THEN
    ALTER TABLE public.unit_conversions ADD CONSTRAINT unit_conversions_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'unit_conversions_product_id_fkey' AND conrelid = 'public.unit_conversions'::regclass) THEN
    ALTER TABLE public.unit_conversions ADD CONSTRAINT unit_conversions_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'unit_conversions_variant_id_fkey' AND conrelid = 'public.unit_conversions'::regclass) THEN
    ALTER TABLE public.unit_conversions ADD CONSTRAINT unit_conversions_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'units_of_measure_business_id_fkey' AND conrelid = 'public.units_of_measure'::regclass) THEN
    ALTER TABLE public.units_of_measure ADD CONSTRAINT units_of_measure_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_businesses_business_id_fkey' AND conrelid = 'public.user_businesses'::regclass) THEN
    ALTER TABLE public.user_businesses ADD CONSTRAINT user_businesses_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'warehouses_business_id_fkey' AND conrelid = 'public.warehouses'::regclass) THEN
    ALTER TABLE public.warehouses ADD CONSTRAINT warehouses_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'warehouses_parent_id_fkey' AND conrelid = 'public.warehouses'::regclass) THEN
    ALTER TABLE public.warehouses ADD CONSTRAINT warehouses_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wastage_entries_business_id_fkey' AND conrelid = 'public.wastage_entries'::regclass) THEN
    ALTER TABLE public.wastage_entries ADD CONSTRAINT wastage_entries_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wastage_entries_product_id_fkey' AND conrelid = 'public.wastage_entries'::regclass) THEN
    ALTER TABLE public.wastage_entries ADD CONSTRAINT wastage_entries_product_id_fkey FOREIGN KEY (product_id) REFERENCES public.products (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wastage_entries_variant_id_fkey' AND conrelid = 'public.wastage_entries'::regclass) THEN
    ALTER TABLE public.wastage_entries ADD CONSTRAINT wastage_entries_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES public.product_variants (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wastage_entries_warehouse_id_fkey' AND conrelid = 'public.wastage_entries'::regclass) THEN
    ALTER TABLE public.wastage_entries ADD CONSTRAINT wastage_entries_warehouse_id_fkey FOREIGN KEY (warehouse_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'withholding_certificates_business_id_fkey' AND conrelid = 'public.withholding_certificates'::regclass) THEN
    ALTER TABLE public.withholding_certificates ADD CONSTRAINT withholding_certificates_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'withholding_cwt_collections_business_id_fkey' AND conrelid = 'public.withholding_cwt_collections'::regclass) THEN
    ALTER TABLE public.withholding_cwt_collections ADD CONSTRAINT withholding_cwt_collections_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'z_readings_business_id_fkey' AND conrelid = 'public.z_readings'::regclass) THEN
    ALTER TABLE public.z_readings ADD CONSTRAINT z_readings_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'z_readings_location_id_fkey' AND conrelid = 'public.z_readings'::regclass) THEN
    ALTER TABLE public.z_readings ADD CONSTRAINT z_readings_location_id_fkey FOREIGN KEY (location_id) REFERENCES public.warehouses (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'z_readings_register_id_fkey' AND conrelid = 'public.z_readings'::regclass) THEN
    ALTER TABLE public.z_readings ADD CONSTRAINT z_readings_register_id_fkey FOREIGN KEY (register_id) REFERENCES public.cash_registers (id);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- Baseline RLS enablement on all 119 public tables (fail-closed by default until policies apply)
ALTER TABLE public.accounts_payable ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts_receivable ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addon_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addon_option_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addon_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_clicks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bill_of_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bom_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bundle_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_compliance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_onboarding ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_withholding_atcs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commerce_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commerce_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commerce_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commerce_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commerce_order_payloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commerce_sync_job_payloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commerce_sync_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commerce_webhook_inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commerce_webhook_payloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cost_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demo_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doc_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_government_ids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_order_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goods_receipt_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goods_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.held_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_cost_layers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kpis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.negative_stock_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.negative_stock_pin_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.negative_stock_pin_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_entities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payslip_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.statutory_rulesets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admin_allowlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admin_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admin_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_qrph_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_addon_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_code_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_request_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_return_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qrph_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.register_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_item_addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.serial_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_email_login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_pin_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_count_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transfer_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_credits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unit_conversions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.units_of_measure ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wastage_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.withholding_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.withholding_cwt_collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.z_readings ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';

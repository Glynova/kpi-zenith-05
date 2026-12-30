-- ============================================================================
-- Daraven ERP — Clean Baseline Schema (Reconstructed for New Supabase Project)
-- Generated from src/integrations/supabase/types.ts (119 tables, app_role enum).
-- Strictly independent of legacy Lovable Cloud production data.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM (
    'owner', 'admin', 'manager', 'accountant', 'cashier',
    'inventory_staff', 'warehouse_staff', 'employee', 'auditor', 'hr'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.accounts_payable (
  amount text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  due_date text,
  ewt_amount text,
  ewt_atc_code text,
  ewt_rate text,
  form_2307_issued_at text,
  form_2307_number text,
  id text PRIMARY KEY,
  input_vat_amount text,
  journal_entry_id text,
  net_payable_amount text,
  notes text,
  paid text,
  paid_at text,
  payment_method text,
  purchase_order_id text,
  status text,
  subject_to_ewt text,
  supplier_id text,
  tax_base_amount text,
  updated_at text DEFAULT now(),
  vendor_vat_registered text
);

CREATE TABLE IF NOT EXISTS public.accounts_receivable (
  amount text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  customer_id text,
  due_date text,
  id text PRIMARY KEY,
  notes text,
  paid text,
  sale_id text,
  status text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.addon_groups (
  archived text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  name text NOT NULL,
  rule text
);

CREATE TABLE IF NOT EXISTS public.addon_option_components (
  business_id text NOT NULL,
  component_product_id text NOT NULL,
  entered_quantity text,
  entered_unit text,
  id text PRIMARY KEY,
  option_id text NOT NULL,
  quantity text NOT NULL,
  variant_id text
);

CREATE TABLE IF NOT EXISTS public.addon_options (
  archived text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  extra_price text,
  group_id text NOT NULL,
  id text PRIMARY KEY,
  kitchen_note text,
  name text NOT NULL,
  sort text
);

CREATE TABLE IF NOT EXISTS public.affiliate_applications (
  audience text,
  company text,
  created_at text DEFAULT now(),
  email text NOT NULL,
  full_name text NOT NULL,
  id text PRIMARY KEY,
  motivation text,
  review_notes text,
  reviewed_at text,
  reviewed_by text,
  status text,
  updated_at text DEFAULT now(),
  user_id text NOT NULL,
  website text
);

CREATE TABLE IF NOT EXISTS public.affiliate_clicks (
  click_day text,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  landing_path text,
  partner_id text,
  referral_code text NOT NULL,
  referrer text,
  user_agent text,
  visitor_hash text
);

CREATE TABLE IF NOT EXISTS public.affiliate_commissions (
  business_id text,
  commission_amount text,
  commission_rate text,
  created_at text DEFAULT now(),
  currency text,
  cycle_key text,
  discount_amount text,
  entry_type text,
  external_reference text,
  gross_amount text,
  id text PRIMARY KEY,
  invoice_id text,
  net_amount text,
  note text,
  partner_id text NOT NULL,
  payment_id text,
  payout_id text,
  period_index text,
  referral_id text,
  reverses_id text,
  source_type text,
  status text,
  subscription_id text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.affiliate_partners (
  application_id text,
  approved_at text,
  commission_duration text,
  commission_rate text,
  company text,
  created_at text DEFAULT now(),
  display_name text NOT NULL,
  email text NOT NULL,
  id text PRIMARY KEY,
  notes text,
  payout_details text,
  payout_method text,
  referral_code text NOT NULL,
  status text,
  updated_at text DEFAULT now(),
  user_id text NOT NULL,
  website text
);

CREATE TABLE IF NOT EXISTS public.affiliate_payouts (
  amount text,
  created_at text DEFAULT now(),
  currency text,
  id text PRIMARY KEY,
  method text,
  notes text,
  paid_at text,
  partner_id text NOT NULL,
  period_end text,
  period_start text,
  reference text,
  status text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.affiliate_referrals (
  attribution_source text,
  business_id text,
  cancelled_at text,
  created_at text DEFAULT now(),
  first_paid_at text,
  id text PRIMARY KEY,
  partner_id text NOT NULL,
  promo_code_id text,
  referral_code text NOT NULL,
  signed_up_at text,
  status text,
  updated_at text DEFAULT now(),
  user_id text
);

CREATE TABLE IF NOT EXISTS public.attendance (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  employee_id text NOT NULL,
  id text PRIMARY KEY,
  late_minutes text,
  notes text,
  overtime_hours text,
  status text,
  time_in text,
  time_out text,
  undertime_minutes text,
  work_date text
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  action text NOT NULL,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  ip_address text,
  module text NOT NULL,
  new_value text,
  old_value text,
  record_id text,
  user_agent text,
  user_email text,
  user_id text
);

CREATE TABLE IF NOT EXISTS public.batches (
  batch_number text NOT NULL,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  expiry_date text,
  id text PRIMARY KEY,
  lot_number text,
  manufactured_date text,
  notes text,
  product_id text NOT NULL,
  quantity text,
  remaining_quantity text,
  status text,
  supplier_id text,
  unit_cost text,
  updated_at text DEFAULT now(),
  variant_id text,
  warehouse_id text
);

CREATE TABLE IF NOT EXISTS public.bill_of_materials (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  labor_cost text,
  name text NOT NULL,
  notes text,
  output_quantity text,
  overhead_cost text,
  product_id text NOT NULL,
  type text,
  updated_at text DEFAULT now(),
  variant_id text,
  waste_percent text
);

CREATE TABLE IF NOT EXISTS public.billing_checkouts (
  amount text NOT NULL,
  amount_centavos text,
  attempts text,
  business_id text NOT NULL,
  completed_at text,
  created_at text DEFAULT now(),
  created_by text NOT NULL,
  currency text,
  expires_at text,
  failure_code text,
  failure_reason text,
  id text PRIMARY KEY,
  next_action_url text,
  payment_method_type text,
  paymongo_customer_id text,
  paymongo_invoice_id text,
  paymongo_payment_id text,
  paymongo_payment_intent_id text,
  paymongo_payment_method_id text,
  paymongo_subscription_id text,
  plan_id text NOT NULL,
  promo_code text,
  promo_snapshot text,
  qr_image text,
  status text,
  test_mode text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.billing_invoices (
  amount text,
  attempt_count text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  currency text,
  description text,
  due_date text,
  external_invoice_id text,
  id text PRIMARY KEY,
  invoice_number text,
  next_retry_at text,
  paid_at text,
  payment_intent_id text,
  status text,
  subscription_id text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bom_items (
  bom_id text NOT NULL,
  business_id text NOT NULL,
  component_product_id text,
  created_at text DEFAULT now(),
  entered_quantity text,
  entered_unit text,
  id text PRIMARY KEY,
  quantity text,
  unit text,
  variant_id text,
  waste_percent text
);

CREATE TABLE IF NOT EXISTS public.bundle_components (
  bundle_product_id text NOT NULL,
  business_id text NOT NULL,
  component_product_id text NOT NULL,
  created_at text DEFAULT now(),
  entered_quantity text,
  entered_unit text,
  id text PRIMARY KEY,
  quantity text,
  unit_cost text,
  variant_id text,
  waste_percent text
);

CREATE TABLE IF NOT EXISTS public.business_compliance (
  acknowledgement_certificate_date text,
  acknowledgement_certificate_no text,
  base_currency text,
  business_address text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  invoice_title text,
  is_vat_registered text,
  jurisdiction text,
  last_grand_total text,
  legal_name text,
  machine_id_no text,
  pos_accreditation_no text,
  pos_ptu_no text,
  rdo_code text,
  statutory_discount_rules text,
  timezone text,
  tin text,
  tin_branch_code text,
  trade_name text,
  updated_at text DEFAULT now(),
  vat_registration_type text
);

CREATE TABLE IF NOT EXISTS public.business_onboarding (
  business_id text NOT NULL,
  completed text,
  completed_at text,
  created_at text DEFAULT now(),
  current_step text,
  draft text,
  id text PRIMARY KEY,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.business_settings (
  allow_negative_stock text,
  business_id text NOT NULL,
  costing_method text,
  created_at text DEFAULT now(),
  discount_limit_percent text,
  enable_alerts text,
  enable_assets text,
  enable_barcode text,
  enable_bom text,
  enable_cash_register text,
  enable_customer_credit text,
  enable_food_costing text,
  enable_low_stock_alerts text,
  enable_pos text,
  enable_production text,
  enable_projects text,
  enable_purchasing text,
  enable_quotes text,
  enable_returns text,
  enable_sales text,
  enable_sales_orders text,
  enable_services text,
  enable_shipping text,
  enable_stock_counts text,
  enable_stock_transfers text,
  enable_unit_conversion text,
  enable_waste text,
  expiry_alert_days text,
  extra text,
  id text PRIMARY KEY,
  low_stock_rule text,
  max_negative_qty text,
  negative_stock_allowed_roles text,
  negative_stock_requires_approval text,
  payment_methods text,
  po_approval_threshold text,
  production_mode text,
  sales_bom_mode text,
  sales_channels text,
  sales_inventory_timing text,
  tax_inclusive text,
  tax_name text,
  tax_rate text,
  track_batch text,
  track_cost text,
  track_expiry text,
  track_locations text,
  track_lot text,
  track_quantity text,
  track_serial text,
  track_variants text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.business_withholding_atcs (
  applies_to text,
  atc_code text NOT NULL,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  form_code text,
  id text PRIMARY KEY,
  is_active text,
  is_archived text,
  is_twa_only text,
  issuance_note text,
  name text NOT NULL,
  payee_type text,
  preset_category_id text,
  rate text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.businesses (
  address text,
  brand_color text,
  country text,
  created_at text DEFAULT now(),
  created_by text,
  currency text,
  email text,
  id text PRIMARY KEY,
  industry text,
  invoice_terms text,
  logo_url text,
  name text NOT NULL,
  phone text,
  slug text,
  tax_rate text,
  timezone text,
  type text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cash_registers (
  actual_cash text,
  assigned_user text,
  business_id text NOT NULL,
  closed_at text,
  created_at text DEFAULT now(),
  created_by text,
  expected_cash text,
  id text PRIMARY KEY,
  location_id text,
  name text NOT NULL,
  notes text,
  opened_at text,
  opening_cash text,
  status text,
  updated_at text DEFAULT now(),
  variance text,
  variance_reason text
);

CREATE TABLE IF NOT EXISTS public.cash_transactions (
  amount text,
  business_id text NOT NULL,
  category text,
  created_at text DEFAULT now(),
  created_by text,
  description text,
  id text PRIMARY KEY,
  reference text,
  transaction_date text,
  type text
);

CREATE TABLE IF NOT EXISTS public.categories (
  attribute_schema text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  description text,
  id text PRIMARY KEY,
  name text NOT NULL,
  parent_id text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.commerce_allocations (
  buffer_qty text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  listing_id text NOT NULL,
  max_publish_qty text,
  mode text,
  updated_at text DEFAULT now(),
  warehouse_id text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.commerce_connections (
  business_id text NOT NULL,
  connected_by text,
  created_at text DEFAULT now(),
  display_name text,
  external_store_id text NOT NULL,
  id text PRIMARY KEY,
  last_error text,
  provider text NOT NULL,
  scopes text,
  status text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.commerce_credentials (
  business_id text NOT NULL,
  connection_id text NOT NULL,
  created_at text DEFAULT now(),
  expires_at text,
  key_version text,
  revoked_at text,
  secret_ref text NOT NULL,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.commerce_listings (
  business_id text NOT NULL,
  connection_id text NOT NULL,
  created_at text DEFAULT now(),
  external_product_id text NOT NULL,
  external_sku text,
  external_variant_id text NOT NULL,
  id text PRIMARY KEY,
  product_id text,
  status text,
  updated_at text DEFAULT now(),
  variant_id text
);

CREATE TABLE IF NOT EXISTS public.commerce_order_payloads (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  customer_snapshot text,
  external_order_id text NOT NULL,
  raw_snapshot text NOT NULL,
  shipping_snapshot text
);

CREATE TABLE IF NOT EXISTS public.commerce_sync_job_payloads (
  business_id text NOT NULL,
  job_id text NOT NULL,
  payload text
);

CREATE TABLE IF NOT EXISTS public.commerce_sync_jobs (
  attempts text,
  business_id text NOT NULL,
  connection_id text NOT NULL,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  idempotency_key text NOT NULL,
  kind text NOT NULL,
  last_error text,
  max_attempts text,
  next_run_at text,
  status text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.commerce_webhook_inbox (
  attempts text,
  business_id text NOT NULL,
  connection_id text NOT NULL,
  id text PRIMARY KEY,
  last_error text,
  processed_at text,
  provider text NOT NULL,
  provider_event_id text NOT NULL,
  received_at text,
  signature_verified text,
  status text,
  topic text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.commerce_webhook_payloads (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  event_id text NOT NULL,
  payload text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.cost_history (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  id text PRIMARY KEY,
  method text,
  new_cost text NOT NULL,
  old_cost text,
  product_id text NOT NULL,
  reason text,
  variant_id text
);

CREATE TABLE IF NOT EXISTS public.customers (
  address text,
  balance text,
  business_id text NOT NULL,
  city text,
  code text,
  country text,
  created_at text DEFAULT now(),
  credit_limit text,
  currency text,
  default_cwt_atc text,
  email text,
  id text PRIMARY KEY,
  is_walk_in text,
  is_withholding_agent text,
  name text NOT NULL,
  notes text,
  payment_terms text,
  phone text,
  price_tier text,
  province text,
  status text,
  tax_id text,
  type text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.demo_requests (
  created_at text DEFAULT now(),
  email text NOT NULL,
  id text PRIMARY KEY,
  notes text,
  selected_plan_slug text,
  source_page text,
  status text,
  updated_at text DEFAULT now(),
  updated_by text
);

CREATE TABLE IF NOT EXISTS public.doc_sequences (
  business_id text NOT NULL,
  id text PRIMARY KEY,
  last_number text,
  prefix text NOT NULL,
  scope_id text,
  scope_key text,
  scope_type text,
  year text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.employees (
  address text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  department text,
  email text,
  emergency_contact text,
  emergency_phone text,
  employee_code text,
  full_name text NOT NULL,
  hire_date text,
  id text PRIMARY KEY,
  phone text,
  position text,
  rate_type text,
  salary text,
  status text,
  updated_at text DEFAULT now(),
  user_id text
);

CREATE TABLE IF NOT EXISTS public.employee_government_ids (
  business_id text NOT NULL,
  ciphertext text NOT NULL,
  country_code text NOT NULL,
  created_at text DEFAULT now(),
  employee_id text NOT NULL,
  id text PRIMARY KEY,
  id_type text NOT NULL,
  key_id text NOT NULL,
  masked_last4 text NOT NULL,
  updated_at text DEFAULT now(),
  updated_by text
);

CREATE TABLE IF NOT EXISTS public.employments (
  backfill_batch_id text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  created_by_backfill text,
  employee_id text NOT NULL,
  hire_date text,
  id text PRIMARY KEY,
  is_primary text,
  legal_entity_id text NOT NULL,
  pay_frequency text,
  tax_residency text,
  termination_date text,
  updated_at text DEFAULT now(),
  work_country text
);

CREATE TABLE IF NOT EXISTS public.expenses (
  amount text,
  attachment_url text,
  business_id text NOT NULL,
  category text,
  created_at text DEFAULT now(),
  created_by text,
  description text,
  ewt_amount text,
  ewt_atc_code text,
  ewt_rate text,
  expense_date text,
  form_2307_issued_at text,
  form_2307_number text,
  id text PRIMARY KEY,
  input_vat_amount text,
  is_recurring text,
  journal_entry_id text,
  net_payable_amount text,
  payment_method text,
  recurrence text,
  status text,
  subject_to_ewt text,
  supplier_id text,
  supplier_tin text,
  tax_base_amount text,
  updated_at text DEFAULT now(),
  vendor text,
  vendor_vat_registered text
);

CREATE TABLE IF NOT EXISTS public.external_order_lines (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  discount_type text,
  external_line_id text NOT NULL,
  external_order_id text NOT NULL,
  id text PRIMARY KEY,
  line_discount text,
  listing_id text,
  product_id text,
  quantity text NOT NULL,
  unit_price text NOT NULL,
  variant_id text,
  warehouse_id text
);

CREATE TABLE IF NOT EXISTS public.external_orders (
  business_id text NOT NULL,
  connection_id text NOT NULL,
  created_at text DEFAULT now(),
  currency text NOT NULL,
  customer_id text,
  discount_type text,
  exchange_rate text NOT NULL,
  external_discount text,
  external_order_id text NOT NULL,
  external_subtotal text NOT NULL,
  external_tax text,
  external_total text NOT NULL,
  hold_reason text,
  id text PRIMARY KEY,
  last_error text,
  payment_method text,
  payment_status text,
  reservation_expires_at text,
  sale_id text,
  shipping_amount text,
  status text,
  tax_inclusive text,
  updated_at text DEFAULT now(),
  warehouse_id text
);

CREATE TABLE IF NOT EXISTS public.goods_receipt_items (
  accepted_quantity text,
  batch_number text,
  business_id text NOT NULL,
  condition text,
  created_at text DEFAULT now(),
  damaged_quantity text,
  entered_damaged_quantity text,
  entered_received_quantity text,
  entered_rejected_quantity text,
  entered_unit text,
  expiry_date text,
  id text PRIMARY KEY,
  manufactured_date text,
  notes text,
  ordered_quantity text,
  product_id text NOT NULL,
  purchase_order_item_id text,
  receipt_id text NOT NULL,
  received_quantity text,
  rejected_quantity text,
  serial_numbers text,
  unit text,
  unit_cost text,
  variant_id text
);

CREATE TABLE IF NOT EXISTS public.goods_receipts (
  attachment_url text,
  business_id text NOT NULL,
  confirmed_at text,
  created_at text DEFAULT now(),
  created_by text,
  id text PRIMARY KEY,
  notes text,
  purchase_order_id text,
  receipt_date text,
  receipt_number text NOT NULL,
  received_by text,
  received_by_name text,
  reference text,
  status text,
  supplier_id text,
  updated_at text DEFAULT now(),
  warehouse_id text
);

CREATE TABLE IF NOT EXISTS public.held_orders (
  business_id text NOT NULL,
  cart text,
  created_at text DEFAULT now(),
  customer_id text,
  held_by text,
  id text PRIMARY KEY,
  label text,
  location_id text,
  meta text,
  register_id text,
  status text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.inventory_balances (
  average_cost text,
  batch_id text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  product_id text NOT NULL,
  quantity text,
  reserved_quantity text,
  updated_at text DEFAULT now(),
  variant_id text,
  warehouse_id text
);

CREATE TABLE IF NOT EXISTS public.inventory_cost_layers (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  movement_id text,
  product_id text NOT NULL,
  quantity text NOT NULL,
  remaining_quantity text NOT NULL,
  unit_cost text,
  variant_id text,
  warehouse_id text
);

CREATE TABLE IF NOT EXISTS public.inventory_movements (
  approved_by text,
  base_quantity text,
  batch_id text,
  batch_number text,
  business_id text NOT NULL,
  caused_negative_stock text,
  created_at text DEFAULT now(),
  created_by text,
  entered_quantity text,
  entered_unit text,
  id text PRIMARY KEY,
  movement_date text,
  notes text,
  product_id text NOT NULL,
  quantity text NOT NULL,
  reason text,
  reference text,
  reference_id text,
  reference_type text,
  serial_id text,
  to_warehouse_id text,
  total_cost text,
  type text NOT NULL,
  unit text,
  unit_cost text,
  variant_id text,
  warehouse_id text
);

CREATE TABLE IF NOT EXISTS public.inventory_reservations (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  id text PRIMARY KEY,
  product_id text NOT NULL,
  quantity text NOT NULL,
  sale_id text,
  status text,
  updated_at text DEFAULT now(),
  variant_id text,
  warehouse_id text
);

CREATE TABLE IF NOT EXISTS public.invoices (
  balance text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  customer_id text,
  customer_name_snapshot text,
  customer_tin_snapshot text,
  discount text,
  document_status text,
  due_date text,
  estimated_cwt_amount text,
  estimated_cwt_atc text,
  estimated_cwt_rate text,
  gross_amount text,
  id text PRIMARY KEY,
  invoice_number text NOT NULL,
  issue_date text,
  notes text,
  paid text,
  parent_invoice_id text,
  sale_id text,
  show_estimated_cwt text,
  status text,
  subtotal text,
  tax text,
  taxable_amount text,
  terms text,
  total text,
  updated_at text DEFAULT now(),
  vat_amount text,
  vat_exempt_amount text,
  vat_registered_snapshot text,
  void_reason text,
  voided_at text,
  zero_rated_amount text
);

CREATE TABLE IF NOT EXISTS public.kpis (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  formula text,
  id text PRIMARY KEY,
  name text NOT NULL,
  target text,
  unit text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.negative_stock_approvals (
  approved_at text,
  approved_by text NOT NULL,
  business_id text NOT NULL,
  sale_id text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.negative_stock_pin_attempts (
  attempted_by text NOT NULL,
  business_id text NOT NULL,
  failed_attempts text,
  locked_until text
);

CREATE TABLE IF NOT EXISTS public.negative_stock_pin_credentials (
  business_id text NOT NULL,
  pin_hash text NOT NULL,
  updated_at text DEFAULT now(),
  user_id text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.notifications (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  is_read text,
  link text,
  message text,
  title text NOT NULL,
  type text,
  user_id text
);

CREATE TABLE IF NOT EXISTS public.legal_entities (
  backfill_batch_id text,
  business_id text NOT NULL,
  code text,
  country_code text,
  created_at text DEFAULT now(),
  created_by_backfill text,
  currency_code text,
  fiscal_year_start_day text,
  fiscal_year_start_month text,
  id text PRIMARY KEY,
  is_default text,
  legal_name text NOT NULL,
  locale text,
  tax_id_encrypted text,
  tax_id_key_id text,
  tax_id_last4 text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payroll (
  allowances text,
  basic_pay text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  cross_border_warning text,
  currency_code text,
  deductions text,
  employee_id text NOT NULL,
  employment_id text,
  finalized_at text,
  holiday_pay text,
  id text PRIMARY KEY,
  is_legacy text,
  legal_entity_id text,
  loans text,
  net_pay text,
  overtime_pay text,
  period_end text NOT NULL,
  period_start text NOT NULL,
  status text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payroll_profiles (
  backfill_batch_id text,
  business_id text NOT NULL,
  component_flags text,
  country_pack_version text,
  created_at text DEFAULT now(),
  created_by_backfill text,
  employment_id text NOT NULL,
  id text PRIMARY KEY,
  labels text,
  legacy_source text,
  manual_overrides text,
  statutory_mode text,
  tax_status text,
  updated_at text DEFAULT now(),
  updated_by text
);

CREATE TABLE IF NOT EXISTS public.payslip_lines (
  amount_minor text NOT NULL,
  business_id text NOT NULL,
  component_code text NOT NULL,
  created_at text DEFAULT now(),
  currency_code text NOT NULL,
  currency_minor_unit text,
  employment_id text,
  id text PRIMARY KEY,
  is_finalized text,
  is_manual_override text,
  label text NOT NULL,
  metadata_json text,
  payroll_id text NOT NULL,
  ruleset_id text,
  side text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.statutory_rulesets (
  activated_at text,
  activated_by text,
  business_id text,
  code text NOT NULL,
  country_code text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  data_json text NOT NULL,
  effective_from text NOT NULL,
  effective_to text,
  id text PRIMARY KEY,
  is_active text,
  legal_entity_id text,
  retired_at text,
  retired_by text,
  status text,
  updated_at text DEFAULT now(),
  version text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.plan_entitlements (
  created_at text DEFAULT now(),
  enabled text,
  feature_key text NOT NULL,
  id text PRIMARY KEY,
  limit_value text,
  plan_id text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.platform_admin_allowlist (
  created_at text DEFAULT now(),
  email text NOT NULL,
  note text
);

CREATE TABLE IF NOT EXISTS public.platform_admin_audit (
  action text NOT NULL,
  created_at text DEFAULT now(),
  detail text,
  email text,
  id text PRIMARY KEY,
  ip_address text,
  success text,
  user_id text
);

CREATE TABLE IF NOT EXISTS public.platform_admin_invites (
  accepted_at text,
  accepted_by text,
  created_at text DEFAULT now(),
  email text NOT NULL,
  expires_at text NOT NULL,
  full_name text,
  id text PRIMARY KEY,
  invited_by text,
  role text NOT NULL,
  status text,
  token_hash text NOT NULL,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.platform_admins (
  created_at text DEFAULT now(),
  role text,
  status text,
  updated_at text DEFAULT now(),
  user_id text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.platform_settings (
  key text NOT NULL,
  updated_at text DEFAULT now(),
  updated_by text,
  value text
);

CREATE TABLE IF NOT EXISTS public.pos_qrph_payments (
  amount_centavos text NOT NULL,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  expires_at text NOT NULL,
  id text PRIMARY KEY,
  mode text NOT NULL,
  payment_intent_id text NOT NULL,
  paymongo_payment_id text,
  sale_id text,
  status text
);

CREATE TABLE IF NOT EXISTS public.price_history (
  business_id text NOT NULL,
  changed_by text,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  new_price text,
  old_price text,
  product_id text NOT NULL,
  reason text,
  variant_id text
);

CREATE TABLE IF NOT EXISTS public.price_lists (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  currency text,
  customer_id text,
  ends_on text,
  id text PRIMARY KEY,
  min_quantity text,
  price text NOT NULL,
  product_id text NOT NULL,
  starts_on text,
  tier text,
  updated_at text DEFAULT now(),
  variant_id text
);

CREATE TABLE IF NOT EXISTS public.product_addon_groups (
  business_id text NOT NULL,
  group_id text NOT NULL,
  id text PRIMARY KEY,
  product_id text NOT NULL,
  sort text
);

CREATE TABLE IF NOT EXISTS public.product_variants (
  attributes text,
  barcode text,
  bin_location text,
  business_id text NOT NULL,
  cost_price text,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  last_purchase_cost text,
  last_purchase_date text,
  max_stock text,
  min_stock text,
  name text NOT NULL,
  product_id text NOT NULL,
  registered_cost text,
  reorder_level text,
  reorder_quantity text,
  selling_price text,
  sku text,
  status text,
  stock text,
  supplier_item_code text,
  updated_at text DEFAULT now(),
  weight text,
  wholesale_price text
);

CREATE TABLE IF NOT EXISTS public.production_orders (
  bom_id text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  end_date text,
  id text PRIMARY KEY,
  labor_cost text,
  material_cost text,
  notes text,
  order_number text,
  overhead_cost text,
  produced_quantity text,
  product_id text NOT NULL,
  quantity text,
  start_date text,
  status text,
  total_cost text,
  updated_at text DEFAULT now(),
  warehouse_id text,
  waste_quantity text
);

CREATE TABLE IF NOT EXISTS public.products (
  assigned_employee_id text,
  average_cost text,
  barcode text,
  batch_number text,
  billing_unit text,
  bin_location text,
  brand text,
  bundle_fixed_price text,
  business_id text NOT NULL,
  category_attributes text,
  category_id text,
  commission_rate text,
  consumption_mode text,
  cost_price text,
  costing_method text,
  created_at text DEFAULT now(),
  default_location_id text,
  default_tax_type text,
  description text,
  dimensions text,
  expiration_date text,
  has_bom text,
  has_variants text,
  id text PRIMARY KEY,
  image_url text,
  image_urls text,
  income_account text,
  internal_ref text,
  inventory_model text,
  is_finished_good text,
  is_purchasable text,
  is_sellable text,
  item_subtype text,
  item_type text,
  labor_hours text,
  labor_rate text,
  last_purchase_cost text,
  last_purchase_date text,
  max_stock text,
  min_stock text,
  name text NOT NULL,
  negative_stock_mode text,
  output_quantity text,
  overhead_per_unit text,
  price_includes_tax text,
  product_type text,
  purchase_conversion text,
  purchase_unit text,
  registered_cost text,
  reorder_level text,
  reorder_quantity text,
  requires_booking text,
  reserved_stock text,
  selling_price text,
  serial_number text,
  service_duration_minutes text,
  sku text,
  standard_cost text,
  status text,
  stock text,
  subcategory_id text,
  supplier_id text,
  supplier_item_code text,
  tax_rate text,
  track_batch text,
  track_expiry text,
  track_serial text,
  track_stock text,
  track_warranty text,
  unit text,
  updated_at text DEFAULT now(),
  variant_options text,
  warranty_months text,
  weight text,
  wholesale_price text
);

CREATE TABLE IF NOT EXISTS public.profiles (
  avatar_url text,
  created_at text DEFAULT now(),
  email text,
  full_name text,
  id text PRIMARY KEY,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.promo_code_redemptions (
  business_id text NOT NULL,
  code text NOT NULL,
  created_at text DEFAULT now(),
  discount_amount text NOT NULL,
  final_amount text NOT NULL,
  id text PRIMARY KEY,
  original_amount text NOT NULL,
  plan_id text,
  promo_code_id text NOT NULL,
  redeemed_by text,
  subscription_id text
);

CREATE TABLE IF NOT EXISTS public.promo_codes (
  active text,
  affiliate_partner_id text,
  applicable_plans text,
  code text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  description text,
  discount_type text NOT NULL,
  discount_value text NOT NULL,
  duration text,
  ends_at text,
  id text PRIMARY KEY,
  max_per_business text,
  max_redemptions text,
  min_amount text,
  redemption_count text,
  starts_at text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.purchase_order_items (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  damaged_quantity text,
  discount text,
  entered_quantity text,
  entered_unit text,
  expected_date text,
  id text PRIMARY KEY,
  notes text,
  product_id text,
  purchase_order_id text NOT NULL,
  quantity text,
  received_quantity text,
  rejected_quantity text,
  supplier_sku text,
  tax text,
  total text,
  unit text,
  unit_cost text,
  variant_id text
);

CREATE TABLE IF NOT EXISTS public.purchase_orders (
  approved_at text,
  approved_by text,
  business_id text NOT NULL,
  cancel_reason text,
  cancelled_at text,
  cancelled_by text,
  closed_at text,
  created_at text DEFAULT now(),
  created_by text,
  currency text,
  discount text,
  exchange_rate text,
  expected_date text,
  id text PRIMARY KEY,
  landed_cost_method text,
  notes text,
  order_date text,
  other_charges text,
  paid text,
  payment_terms text,
  po_number text NOT NULL,
  request_id text,
  sent_at text,
  shipping_cost text,
  status text,
  subtotal text,
  supplier_id text,
  tax text,
  total text,
  updated_at text DEFAULT now(),
  warehouse_id text
);

CREATE TABLE IF NOT EXISTS public.purchase_request_items (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  estimated_cost text,
  id text PRIMARY KEY,
  notes text,
  product_id text,
  quantity text,
  request_id text NOT NULL,
  unit text,
  variant_id text
);

CREATE TABLE IF NOT EXISTS public.purchase_requests (
  business_id text NOT NULL,
  converted_po_id text,
  created_at text DEFAULT now(),
  created_by text,
  department text,
  id text PRIMARY KEY,
  notes text,
  reason text,
  request_date text,
  request_number text NOT NULL,
  requester_id text,
  requester_name text,
  required_date text,
  status text,
  supplier_id text,
  updated_at text DEFAULT now(),
  warehouse_id text
);

CREATE TABLE IF NOT EXISTS public.purchase_return_items (
  batch_id text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  product_id text NOT NULL,
  quantity text,
  reason text,
  return_id text NOT NULL,
  serial_ids text,
  total text,
  unit_cost text,
  variant_id text
);

CREATE TABLE IF NOT EXISTS public.purchase_returns (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  goods_receipt_id text,
  id text PRIMARY KEY,
  purchase_order_id text,
  reason text,
  return_date text,
  return_number text NOT NULL,
  status text,
  supplier_id text,
  total text,
  updated_at text DEFAULT now(),
  warehouse_id text
);

CREATE TABLE IF NOT EXISTS public.qrph_payments (
  amount_centavos text NOT NULL,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  expires_at text NOT NULL,
  id text PRIMARY KEY,
  invoice_id text NOT NULL,
  mode text,
  paid_at text,
  payment_intent_id text NOT NULL,
  paymongo_payment_id text,
  qr_image text NOT NULL,
  status text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.register_movements (
  amount text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  id text PRIMARY KEY,
  notes text,
  reference text,
  register_id text NOT NULL,
  type text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.sale_item_addons (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  extra_cost text,
  extra_price text,
  group_name text NOT NULL,
  id text PRIMARY KEY,
  option_id text,
  option_name text NOT NULL,
  sale_item_id text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.sale_items (
  batch_id text,
  business_id text NOT NULL,
  condition text,
  created_at text DEFAULT now(),
  discount text,
  discount_type text,
  fulfilled_quantity text,
  id text PRIMARY KEY,
  line_cogs text,
  notes text,
  product_id text,
  product_name text,
  quantity text,
  returned_quantity text,
  sale_id text NOT NULL,
  serial_ids text,
  sku text,
  tax text,
  tax_rate text,
  tax_type text,
  total text,
  unit text,
  unit_cost text,
  unit_price text,
  variant_id text,
  variant_label text
);

CREATE TABLE IF NOT EXISTS public.sale_payments (
  amount text NOT NULL,
  business_id text NOT NULL,
  change_given text,
  created_at text DEFAULT now(),
  created_by text,
  id text PRIMARY KEY,
  is_refund text,
  method text,
  notes text,
  paid_at text,
  reference text,
  register_id text,
  sale_id text NOT NULL,
  tendered text
);

CREATE TABLE IF NOT EXISTS public.sales (
  base_total text,
  billing_address text,
  business_id text NOT NULL,
  cancel_reason text,
  cancelled_at text,
  cancelled_by text,
  channel text,
  cost_total text,
  created_at text DEFAULT now(),
  created_by text,
  currency text,
  customer_id text,
  customer_name_snapshot text,
  customer_status text,
  customer_tin_snapshot text,
  delivery_status text,
  discount text,
  discount_type text,
  discount_value text,
  document_type text,
  due_date text,
  exchange_rate text,
  expected_date text,
  expires_on text,
  fulfillment_status text,
  grand_total_after text,
  grand_total_before text,
  id text PRIMARY KEY,
  inventory_posted text,
  location_id text,
  non_vat_amount text,
  notes text,
  original_sale_id text,
  other_charges text,
  paid text,
  payment_method text,
  payment_status text,
  payment_terms text,
  posted_at text,
  quote_id text,
  register_id text,
  return_reason text,
  sale_date text,
  sale_number text NOT NULL,
  sale_type text,
  sales_order_id text,
  salesperson_id text,
  shipping text,
  shipping_address text,
  shipping_method text,
  source text,
  status text,
  statutory_buyer_id text,
  statutory_buyer_name text,
  statutory_buyer_tin text,
  statutory_discount_amount text,
  statutory_discount_type text,
  statutory_eligibility_confirmed text,
  subtotal text,
  tax text,
  tax_inclusive text,
  total text,
  tracking_number text,
  updated_at text DEFAULT now(),
  vat_amount text,
  vat_exempt_amount text,
  vatable_amount text,
  void_reason text,
  voided_at text,
  voided_by text,
  zero_rated_amount text
);

CREATE TABLE IF NOT EXISTS public.serial_numbers (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  notes text,
  product_id text NOT NULL,
  purchase_date text,
  serial_number text NOT NULL,
  status text,
  supplier_id text,
  updated_at text DEFAULT now(),
  variant_id text,
  warehouse_id text,
  warranty_expiry text
);

CREATE TABLE IF NOT EXISTS public.staff_email_login_attempts (
  email_hash text NOT NULL,
  failed_attempts text,
  locked_until text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.staff_pin_credentials (
  business_id text NOT NULL,
  employee_id text NOT NULL,
  pin_digest text NOT NULL,
  pin_hash text NOT NULL,
  updated_at text DEFAULT now(),
  updated_by text
);

CREATE TABLE IF NOT EXISTS public.stock_count_items (
  business_id text NOT NULL,
  counted_quantity text,
  created_at text DEFAULT now(),
  entered_counted_quantity text,
  entered_unit text,
  expected_quantity text,
  id text PRIMARY KEY,
  product_id text NOT NULL,
  stock_count_id text NOT NULL,
  variant_id text
);

CREATE TABLE IF NOT EXISTS public.stock_counts (
  business_id text NOT NULL,
  confirmed_at text,
  counted_by text,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  notes text,
  reference text,
  status text,
  updated_at text DEFAULT now(),
  warehouse_id text
);

CREATE TABLE IF NOT EXISTS public.stock_transfer_items (
  batch_id text,
  created_at text DEFAULT now(),
  dest_product_id text,
  discrepancy_reason text,
  entered_quantity text,
  entered_unit text,
  id text PRIMARY KEY,
  product_barcode text,
  product_id text NOT NULL,
  product_name text,
  product_sku text,
  quantity text NOT NULL,
  received_quantity text,
  transfer_id text NOT NULL,
  unit text,
  unit_cost text,
  variant_id text
);

CREATE TABLE IF NOT EXISTS public.stock_transfers (
  created_at text DEFAULT now(),
  created_by text,
  dest_business_id text NOT NULL,
  dest_business_name text,
  dest_warehouse_id text,
  dest_warehouse_name text,
  id text PRIMARY KEY,
  is_cross_business text,
  notes text,
  receipt_reference text,
  received_at text,
  received_by text,
  reference text NOT NULL,
  rejected_at text,
  rejected_by text,
  rejection_reason text,
  source_business_id text NOT NULL,
  source_business_name text,
  source_warehouse_id text,
  source_warehouse_name text,
  status text,
  total_value text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subscription_discounts (
  active text,
  business_id text NOT NULL,
  code text NOT NULL,
  created_at text DEFAULT now(),
  discount_amount text NOT NULL,
  discount_type text NOT NULL,
  discount_value text NOT NULL,
  duration text,
  ends_at text,
  final_amount text NOT NULL,
  fulfilment_status text,
  id text PRIMARY KEY,
  original_amount text NOT NULL,
  promo_code_id text,
  provider_applied text,
  remaining_cycles text,
  starts_at text,
  subscription_id text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subscription_events (
  business_id text,
  created_at text DEFAULT now(),
  error text,
  event_type text NOT NULL,
  external_event_id text,
  id text PRIMARY KEY,
  livemode text,
  payload text,
  processed_at text,
  subscription_id text
);

CREATE TABLE IF NOT EXISTS public.subscription_payments (
  amount text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  currency text,
  description text,
  failure_reason text,
  id text PRIMARY KEY,
  invoice_id text,
  method_brand text,
  method_last4 text,
  paid_at text,
  payment_intent_id text,
  paymongo_payment_id text,
  refunded_amount text,
  status text,
  subscription_id text
);

CREATE TABLE IF NOT EXISTS public.subscription_plans (
  billing_interval text,
  created_at text DEFAULT now(),
  currency text,
  description text,
  id text PRIMARY KEY,
  name text NOT NULL,
  paymongo_plan_id text,
  paymongo_synced_at text,
  paymongo_synced_price text,
  paymongo_test_plan_id text,
  paymongo_test_synced_price text,
  price text,
  slug text NOT NULL,
  sort_order text,
  status text,
  trial_days text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  activated_at text,
  business_id text NOT NULL,
  cancel_at_period_end text,
  cancelled_at text,
  created_at text DEFAULT now(),
  current_period_end text,
  current_period_start text,
  ended_at text,
  id text PRIMARY KEY,
  last_synced_at text,
  latest_invoice_id text,
  latest_payment_intent_id text,
  payment_method_brand text,
  payment_method_last4 text,
  payment_method_type text,
  paymongo_customer_id text,
  paymongo_plan_id text,
  paymongo_subscription_id text,
  pending_plan_effective_at text,
  pending_plan_id text,
  plan_id text NOT NULL,
  start_date text,
  status text,
  test_mode text,
  trial_ends_at text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.supplier_credits (
  amount text,
  applied text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  currency text,
  id text PRIMARY KEY,
  notes text,
  purchase_return_id text,
  status text,
  supplier_id text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.supplier_invoices (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  currency text,
  due_date text,
  exchange_rate text,
  goods_receipt_id text,
  id text PRIMARY KEY,
  invoice_date text,
  invoice_number text NOT NULL,
  invoiced_quantity text,
  match_notes text,
  match_status text,
  notes text,
  purchase_order_id text,
  status text,
  subtotal text,
  supplier_id text,
  tax text,
  total text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.supplier_price_history (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  currency text,
  effective_date text,
  id text PRIMARY KEY,
  price text,
  product_id text,
  reference text,
  source text,
  supplier_id text,
  variant_id text
);

CREATE TABLE IF NOT EXISTS public.supplier_products (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  currency text,
  id text PRIMARY KEY,
  is_active text,
  is_preferred text,
  last_purchase_date text,
  last_purchase_price text,
  lead_time_days text,
  min_order_quantity text,
  notes text,
  product_id text NOT NULL,
  purchase_unit text,
  supplier_id text NOT NULL,
  supplier_product_name text,
  supplier_sku text,
  unit_cost text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.suppliers (
  address text,
  balance text,
  business_id text NOT NULL,
  city text,
  contact_person text,
  country text,
  created_at text DEFAULT now(),
  credit_limit text,
  currency text,
  default_ewt_atc text,
  email text,
  id text PRIMARY KEY,
  name text NOT NULL,
  notes text,
  payment_terms text,
  phone text,
  state text,
  status text,
  supplier_type text,
  tax_number text,
  taxpayer_classification text,
  updated_at text DEFAULT now(),
  vat_registered text,
  website text
);

CREATE TABLE IF NOT EXISTS public.tax_transactions (
  business_id text NOT NULL,
  counterparty_name text,
  counterparty_tin text,
  created_at text DEFAULT now(),
  created_by text,
  direction text,
  id text PRIMARY KEY,
  rate text,
  reference text,
  source_id text,
  source_type text NOT NULL,
  tax_amount text,
  tax_type text NOT NULL,
  taxable_amount text,
  txn_date text
);

CREATE TABLE IF NOT EXISTS public.team_invitations (
  accepted_at text,
  accepted_by text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  email text NOT NULL,
  expires_at text,
  id text PRIMARY KEY,
  invited_by text,
  role public.app_role,
  status text,
  token_hash text NOT NULL,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.unit_conversions (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  factor text,
  from_unit text NOT NULL,
  id text PRIMARY KEY,
  product_id text,
  to_unit text NOT NULL,
  updated_at text DEFAULT now(),
  variant_id text
);

CREATE TABLE IF NOT EXISTS public.units_of_measure (
  business_id text NOT NULL,
  category text,
  code text NOT NULL,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  is_base text,
  name text NOT NULL,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_businesses (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  role public.app_role,
  status text,
  user_id text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.warehouses (
  business_id text NOT NULL,
  code text,
  created_at text DEFAULT now(),
  id text PRIMARY KEY,
  is_active text,
  is_default text,
  location text,
  name text NOT NULL,
  parent_id text,
  type text,
  updated_at text DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wastage_entries (
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  id text PRIMARY KEY,
  note text,
  product_id text NOT NULL,
  quantity text NOT NULL,
  reason text NOT NULL,
  total_cost text,
  unit_cost text,
  variant_id text,
  warehouse_id text
);

CREATE TABLE IF NOT EXISTS public.withholding_certificates (
  atc text NOT NULL,
  business_id text NOT NULL,
  certificate_number text,
  created_at text DEFAULT now(),
  created_by text,
  direction text,
  form_code text,
  id text PRIMARY KEY,
  income_description text,
  payee_address text,
  payee_name text NOT NULL,
  payee_tin text,
  payer_address text,
  payer_name text NOT NULL,
  payer_tin text,
  period_from text NOT NULL,
  period_to text NOT NULL,
  rate text NOT NULL,
  reference text,
  reference_id text,
  reference_type text,
  status text,
  taxable_amount text NOT NULL,
  withholding_amount text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.withholding_cwt_collections (
  ar_id text,
  attachment_path text,
  business_id text NOT NULL,
  cash_collected text,
  certificate_status text,
  collection_date text,
  created_at text DEFAULT now(),
  created_by text,
  customer_id text,
  customer_name text NOT NULL,
  customer_tin text,
  cwt_amount text,
  cwt_atc_code text,
  cwt_rate text,
  document_number text,
  form_2307_ref text,
  gross_settled text,
  id text PRIMARY KEY,
  invoice_id text,
  journal_entry_id text,
  manila_created_at text,
  notes text,
  payment_method text,
  source_type text NOT NULL,
  tax_base_amount text
);

CREATE TABLE IF NOT EXISTS public.z_readings (
  beginning_grand_total text,
  beginning_invoice text,
  business_id text NOT NULL,
  created_at text DEFAULT now(),
  created_by text,
  discounts text,
  ending_grand_total text,
  ending_invoice text,
  gross_sales text,
  id text PRIMARY KEY,
  location_id text,
  net_sales text,
  non_vat_sales text,
  payment_totals text,
  reading_date text NOT NULL,
  refunds text,
  register_id text,
  statutory_discounts text,
  transaction_count text,
  vat_amount text,
  vat_exempt_sales text,
  vatable_sales text,
  void_count text,
  voids text,
  z_number text NOT NULL,
  zero_rated_sales text
);

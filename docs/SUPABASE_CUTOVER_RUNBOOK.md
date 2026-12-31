# Daraven ERP — Supabase Cutover Runbook (`pjbnnblwmwnijfhgqyeq`)

Repeatable checklist for moving Daraven ERP onto `https://pjbnnblwmwnijfhgqyeq.supabase.co` while **leaving all old user accounts, passwords, sessions, and OAuth tokens behind**.

> Never paste database passwords, connection strings, or API keys into chat. Run CLI commands locally using `.env` or deployment Secrets.

---

## 1. Check Current Live Readiness (Read-Only)

```bash
npm run db:readiness
```

Reports how many of the 121 expected tables (119 typed + `user_gmail_connections` + `manual_payment_requests`), core RPCs, and 2 storage buckets (`product-images`, `backups`) exist on `pjbnnblwmwnijfhgqyeq`. No rows are read and no secret values are printed.

---

## 2. Apply the Reconstructed Migration Suite

```bash
npx supabase link --project-ref pjbnnblwmwnijfhgqyeq
npx supabase db push
```

Migrations execute strictly in timestamp order:

1. `20261201000000_base_schema.sql` — `app_role` enum, all 119 base tables, core RLS helper functions, guarded foreign keys, and baseline RLS enabled on every table.
2. `20261201000100_user_gmail_connections.sql` — `service_role`-only Gmail OAuth token table.
3. `20261201000200_admin_and_compliance_foundation.sql` — admin portal tables (`platform_admin_allowlist` starts **empty** — old superadmin email excluded) and BIR/financial compliance tables & triggers.
4. `20261201001000_drizzle_core_0000_0050.sql` — production workflow SQL from Drizzle `0000`–`0050` (temporary QA harness runners `0028`, `0030`, `0037` excluded).
5. `20261201005100` – `20261201006000` — negative stock controls, tax guards, atomic POS sale, unit conversions, sale totals alignment, tenant hardening, security hardening, QR payment write lockdown, and trial/payment gap fixes.
6. `20261201006100` – `20261201006400` — commerce schema & ingest RPC (apply `006400` only after confirming `create_sale`, `complete_sale`, `next_doc_number`, `sale_line_totals`, and `inventory_reservations` exist).
7. `20261201009000_storage_buckets_rls_and_plans.sql` — private `product-images` (tenant `<business_id>/...` RLS) & `backups` (`service_role` only), sensitive table lockdown, Realtime publication on `qrph_payments`, and locked All-Access $20/mo plan catalog across all 7 terms + entitlements.

---

## 3. Add Your New Superadmin Email (No Old Users)

After creating your **new** account in `pjbnnblwmwnijfhgqyeq`, run in the Supabase SQL Editor:

```sql
INSERT INTO public.platform_admin_allowlist (email, note)
VALUES ('you@yourdomain.com', 'Primary Daraven platform superadmin')
ON CONFLICT (email) DO NOTHING;

INSERT INTO public.platform_admins (user_id, role, status)
SELECT u.id, 'superadmin', 'active'
FROM auth.users u
JOIN public.platform_admin_allowlist a ON lower(a.email) = lower(u.email)
ON CONFLICT (user_id) DO UPDATE SET status = 'active', role = 'superadmin';
```

---

## 4. Optional: Copy Non-User Rows from the Old Supabase Database

This workspace has no credentials for the old Supabase project. To copy non-user catalog/business data locally without importing old users, passwords, sessions, or tokens:

```bash
# Export data-only while excluding all auth tables, profiles, credentials, and old admin lists
pg_dump "$OLD_DB_URL" \
  --data-only \
  --no-owner \
  --no-privileges \
  --exclude-schema=auth \
  --exclude-schema=storage \
  --exclude-table=public.profiles \
  --exclude-table=public.user_gmail_connections \
  --exclude-table=public.commerce_credentials \
  --exclude-table=public.platform_admin_allowlist \
  --exclude-table=public.platform_admins \
  --exclude-table=public.platform_admin_invites \
  --exclude-table=public.staff_pin_credentials \
  --exclude-table=public.staff_email_login_attempts \
  --exclude-table=public.negative_stock_pin_credentials \
  --exclude-table=public.negative_stock_pin_attempts \
  --exclude-table=public.user_businesses \
  > non-user-data.sql

# Inspect non-user-data.sql, then restore into target pjbnnblwmwnijfhgqyeq
psql "$NEW_DB_URL" -v ON_ERROR_STOP=1 -f non-user-data.sql
```

For Storage backup JSON/CSV manifests, run the workspace sync engine in **skip-users** mode (dry-run by default):

```bash
# Preview changes (no writes, old users skipped)
npm run db:sync:skip-users

# Apply non-user repairs & missing buckets only
npm run db:sync:skip-users -- --apply
```

To copy binary files from the old `product-images` bucket, use your Supabase CLI or S3-compatible tool (such as `rclone` or a local Node script using old/new service keys from local env vars) targeting only `<business_id>/...` prefixes you are migrating. Do **not** copy old `backups` files containing user snapshots.

---

## 5. Historical RPC Bodies Absent from the Imported Repo

The following older migration groups are referenced by optional app features but their SQL bodies were not included in the imported GitHub snapshot:

- `20261220*` — Payroll statutory schema & backfill RPCs (`has_finalized_payslips_in_range`, `payroll_backfill_run`)
- `20261221*` — BIR CAS sales invoicing RPCs & tables (`save_sales_invoice_draft`, `issue_sales_invoice`, `record_document_payment`, `void_sales_document`, `log_document_reprint`, `finalize_pos_bir_document`)
- `20261222*` — ERP terminal & document sequence RPCs (`next_pos_receipt_number`, `pos_terminal_sequences`, `document_series`)
- `20261228*` — Payroll DB gov-ID encryption RPCs (`payroll_gov_id_db_crypto_ready`, `save_employee_gov_id_db_encrypted`, `reveal_employee_gov_id_db_encrypted`)

To recover their function bodies from your old database **without exporting any user data**:

```bash
pg_dump "$OLD_DB_URL" --schema-only --no-owner --no-privileges --schema=public > old-public-schema.sql
```

Extract only the needed `CREATE FUNCTION` / `CREATE TABLE` definitions, review them for RLS and `search_path = public`, and apply them as a new migration under `supabase/migrations/`.

---

## 6. Post-Cutover Verification

1. Run `npm run db:readiness` and confirm `CORE SCHEMA & STORAGE READY`.
2. Confirm `/admin/login` shows a healthy Supabase connection and accepts only your new allowlisted superadmin account.
3. Confirm `/billing` loads all 7 All-Access $20/mo terms and validates promo codes cleanly.
4. Confirm Realtime settlement updates on `qrph_payments` during a test checkout.
5. Confirm product image uploads write inside `<business_id>/...` and cross-tenant reads are blocked.

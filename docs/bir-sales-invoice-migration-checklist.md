# BIR Sales Invoice Migration Apply Checklist

Deployment gate for the Unified Sales, POS, and Invoicing (BIR EOPT / CAS-ready) SQL migration batch. All three migrations are verified locally on PostgreSQL via PGlite (`src/lib/unified-sales.test.ts`), and **must not** be marked live until executed and smoke-tested on the hosted Supabase project.

---

## 1. Pre-Flight Checks (Before Applying)

1. **Create a database snapshot / backup** in the hosted Supabase dashboard (Point-in-Time Recovery or manual `pg_dump`).
2. **Confirm target project ref and active CLI/SQL session** (never apply blindly across staging/production).
3. **Verify prerequisite tables and columns exist** on the live database:

```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'businesses',
    'customers',
    'products',
    'inventory_movements',
    'sales',
    'sale_items',
    'sale_payments',
    'chart_of_accounts',
    'journal_entries',
    'general_ledger_lines',
    'audit_logs'
  )
ORDER BY table_name;
```

Expected: **11 rows**.

4. **Check prerequisite helper functions exist**:

```sql
SELECT proname, pg_get_function_identity_arguments(oid) AS args
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('is_business_member', 'business_role', 'apply_inventory_movement');
```

5. **Inspect existing `sales` rows for unexpected duplicate `document_number` or `client_tx_id` columns** (before adding unique partial indexes):

```sql
SELECT column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'sales'
  AND column_name IN ('document_number', 'client_tx_id', 'document_status', 'channel');
```

6. **Verify no conflicting RPC overloads exist** before migration `20261221000400`:

```sql
SELECT proname, pg_get_function_identity_arguments(oid) AS args
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('finalize_pos_bir_document', 'void_sales_document');
```

---

## 2. Exact Forward Migration Order

Apply in a single clean batch in this exact sequence (do **not** reorder or skip):

1. `supabase/migrations/20261221000200_unified_sales_pos_invoicing_bir.sql`
   - Adds `document_series`, `payment_series`, unified views (`sales_documents`, `sales_document_items`, `payments`), immutability triggers (`guard_audit_logs_immutable`, `guard_sales_finalized_immutable`, `guard_sale_items_finalized_immutable`), and core RPCs (`complete_pos_sale`, `save_sales_invoice_draft`, `issue_sales_invoice`, `record_document_payment`, `void_sales_document`, `log_document_reprint`).
2. `supabase/migrations/20261221000300_pos_bir_finalization_and_void_reversal.sql`
   - Scopes default POS series prefixes per terminal (`POS-<ALNUM8>-SI-` vs `POS01-SI-`), adds idempotent `finalize_pos_bir_document`, and upgrades `void_sales_document` to reverse both invoice and linked payment / Form 2307 journal entries.
3. `supabase/migrations/20261221000400_bir_idempotency_and_void_guard.sql`
   - Adds `public.sales.client_tx_id` + unique partial index `sales_business_client_tx_id_uniq`.
   - Replaces 6-arg `finalize_pos_bir_document` with 7-arg overload accepting `_client_tx_id text DEFAULT NULL` (deduplicating retries on `client_tx_id` and `document_number`).
   - Replaces 2-arg `void_sales_document` with 3-arg overload accepting `_approved_by text DEFAULT NULL` (rejecting `VOID`, `DRAFT`, and unnumbered pending sales; recording `approved_by` inside immutable `audit_logs.payload_snapshot`).

---

## 3. Post-Apply Smoke Tests (SQL)

Run these read-only checks immediately after applying all three migrations:

```sql
-- 1. Confirm new column & unique partial index
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'sales'
  AND column_name = 'client_tx_id';

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname = 'sales_business_client_tx_id_uniq';

-- 2. Confirm exact RPC signatures (no leftover 6-arg / 2-arg overloads)
SELECT proname, pg_get_function_identity_arguments(oid) AS args
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN (
    'complete_pos_sale',
    'finalize_pos_bir_document',
    'save_sales_invoice_draft',
    'issue_sales_invoice',
    'record_document_payment',
    'void_sales_document',
    'log_document_reprint'
  )
ORDER BY proname, args;

-- 3. Confirm unified views are queryable
SELECT COUNT(*) AS unified_doc_count FROM public.sales_documents;
SELECT COUNT(*) AS series_count FROM public.document_series;

-- 4. Confirm RLS is enabled on new series tables
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN ('document_series', 'payment_series');

-- 5. Confirm General Ledger remains balanced across all posted entries
SELECT COALESCE(SUM(debit - credit), 0) AS gl_imbalance
FROM public.general_ledger_lines;
```

Expected:
- `client_tx_id` (`text`) and `sales_business_client_tx_id_uniq` exist.
- Exactly **one** `finalize_pos_bir_document` (7 args) and **one** `void_sales_document` (3 args) — no ambiguous PostgREST overloads.
- `document_series` and `payment_series` have `rowsecurity = true`.
- `gl_imbalance = 0.00`.

### Staging App Smoke Flow (Manual)

1. Complete a POS sale online (< ₱1,000 walk-in) → verify official `POS-*-SI-` number minted and printable on `58mm`/`80mm` preview.
2. Disconnect network, complete a POS sale → verify `Pending Invoice No.` shown in Sales History and **Cancel local order** removes it cleanly without consuming a BIR invoice number.
3. Reconnect network → verify queued sale syncs FIFO, retries pass `client_tx_id`, and network retry does not mint a duplicate official number.
4. Create B2B Invoice draft → confirm Share/Email and Void are disabled until issued.
5. Issue B2B Invoice → confirm Share/Email opens finalized HTML/plain payload (and works with Gmail compose link).
6. Void the issued invoice with written reason + Owner/Supervisor approver name → confirm inventory restored, GL net = `0.00`, `audit_logs` records `approved_by`, and row is locked against further void/edit.

---

## 4. Exact Reverse-Order Rollback Commands

If any critical issue occurs after applying, roll back in **strict reverse order**:

1. `supabase/migrations/rollbacks/20261221000400_bir_idempotency_and_void_guard.down.sql`
2. `supabase/migrations/rollbacks/20261221000300_pos_bir_finalization_and_void_reversal.down.sql`
3. `supabase/migrations/rollbacks/20261221000200_unified_sales_pos_invoicing_bir.down.sql`

> **Note:** After applying to hosted Supabase, regenerate Supabase TypeScript types (`supabase gen types typescript`) and run `npm run build` + `src/lib/unified-sales.test.ts` before promoting traffic.

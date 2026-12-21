# Multi-Country Payroll Staging Checklist

Run this checklist on **staging** before applying Phase 1 migrations to production. Do **not** execute `payroll_backfill_run(false)` directly against production before completing every section below.

> Note: Local PGlite verification (`src/lib/payroll-backfill.test.ts`) stubs Supabase auth and membership helpers. Passing PGlite does **not** replace running these checks on real staging Postgres.

## 1. Prerequisites & Extensions

- [ ] Confirm `btree_gist` is installed/available in staging Postgres:
  ```sql
  SELECT extname, extversion FROM pg_extension WHERE extname = 'btree_gist';
  ```
- [ ] Confirm `pgcrypto` / `gen_random_uuid()` is available (built in on Postgres 13+).
- [ ] Take a staging snapshot/backup (or verify point-in-time recovery window) before applying migrations.
- [ ] Confirm `drizzle/migrations/0057_harden_selected_tenant_access.sql` is untouched and neither Phase 1 table is modified in `drizzle/`.

## 2. Schema Migration & Role/Helper Cast Verification

Apply `supabase/migrations/20261220000100_multi_country_payroll_schema.sql` and `supabase/migrations/20261220000200_multi_country_payroll_backfill.sql`, then verify:

- [ ] Production role enum values match policy checks (`'owner'`, `'admin'`, `'manager'`, `'hr'`, `'accountant'`):
  ```sql
  SELECT enumlabel FROM pg_enum
  WHERE enumtypid = (
    SELECT t.oid FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname LIKE '%role%'
    LIMIT 1
  )
  ORDER BY enumsortorder;
  ```
  - Adjust policy role lists if production uses different names (e.g., `'staff'`/`'cashier'` must remain read-only or blocked from payroll writes).
- [ ] Helper function signatures and return casts match policies:
  ```sql
  SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args,
         pg_get_function_result(p.oid) AS returns
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN ('is_business_member', 'business_role', 'can_manage_sensitive');
  ```
- [ ] Verify default table privileges for `authenticated` and `service_role` on all 6 new tables (`legal_entities`, `employments`, `payroll_profiles`, `employee_government_ids`, `statutory_rulesets`, `payslip_lines`):
  ```sql
  SELECT table_name, grantee, privilege_type
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public'
    AND table_name IN (
      'legal_entities', 'employments', 'payroll_profiles',
      'employee_government_ids', 'statutory_rulesets', 'payslip_lines'
    )
    AND grantee IN ('anon', 'authenticated', 'service_role')
  ORDER BY table_name, grantee, privilege_type;
  ```
  - `anon` must have **no** privileges on these tables.
  - `authenticated` relies on RLS policies to restrict rows.
- [ ] Verify `public.payroll_backfill_run(boolean)` was **not** executed at migration time (`legal_entities`, `employments`, `payroll_profiles` are all 0 rows).
- [ ] Verify `public.payroll_backfill_run(boolean)` execute privileges are `service_role` only:
  ```sql
  SELECT grantee, privilege_type
  FROM information_schema.routine_privileges
  WHERE routine_schema = 'public' AND routine_name = 'payroll_backfill_run';
  ```
- [ ] Verify `public.payroll.is_legacy` marked pre-existing rows `true` and defaults to `false` for new rows.
- [ ] Verify `statutory_rulesets` seed row exists (`country_code = 'PH'`, `code = 'PH_STATUTORY'`, `version = '2025.1'`, `effective_from = '2025-01-01'`, `effective_to IS NULL`) and overlapping insert is rejected by `statutory_rulesets_no_overlap_excl`.

> **WARNING — Seed Comment `"verified unchanged for 2025 and 2026"` Is UNVERIFIED:**
> The comment at `supabase/migrations/20261220000100_multi_country_payroll_schema.sql:202` is **not a verification** and must not be treated as proof of statutory accuracy; it has **not** been independently verified against official government issuances in this workspace. Do **not** move any PH tenant to `PACK` until a Philippine accountant signs off on every row below (migration `20261220000100` intentionally left untouched):
>
> - [ ] **SSS** (cited: `RA 11199 / SSS Circular No. 2024-006`) — **unverified**: `employeeRate: 0.05` (5%), `employerRate: 0.10` (10%), `mscFloor: ₱5,000`, `mscCeiling: ₱35,000`, `mscStep: ₱500`; deferred EC (`₱10` if MSC < `₱15,000`, `₱30` if >= `₱15,000`) and WISP/MPF above `₱20,000`.
> - [ ] **PhilHealth** (cited: `RA 11223`) — **unverified**: `employeeRate: 0.025` (2.5%), `employerRate: 0.025` (2.5%), `salaryFloor: ₱10,000`, `salaryCeiling: ₱100,000`.
> - [ ] **Pag-IBIG** (cited: `HDMF Circular No. 460 effective Feb 2024`) — **unverified**: `lowIncomeThreshold: ₱1,500`, `employeeRateLow: 0.01` (1%), `employeeRateStandard: 0.02` (2%), `employerRate: 0.02` (2%), `mfsCeiling: ₱10,000`.
> - [ ] **BIR WHT Semi-Monthly** (cited: `RA 10963 / BIR RR No. 11-2018`) — **unverified**: `exemptTaxStatuses: ["MWE"]`, `exemptThreshold: ₱10,417`:
>   - Bracket 1: `> ₱10,417` to `<= ₱16,666` → base `₱0`, excess over `₱10,417`, rate `15%` (**unverified**)
>   - Bracket 2: `> ₱16,666` to `<= ₱33,332` → base `₱937.50`, excess over `₱16,667` *(quirk gap `16,666.01–16,666.99`)*, rate `20%` (**unverified**)
>   - Bracket 3: `> ₱33,332` to `<= ₱83,332` → base `₱4,270.70`, excess over `₱33,333`, rate `25%` (**unverified**)
>   - Bracket 4: `> ₱83,332` to `<= ₱333,332` → base `₱16,770.70`, excess over `₱83,333`, rate `30%` (**unverified**)
>   - Bracket 5: `> ₱333,332` (`maxInclusive: null`) → base `₱91,770.70`, excess over `₱333,333`, rate `35%` (**unverified**)
> - [ ] **Effective years** (`[2025, 2026]`, `effective_from: 2025-01-01`, `effective_to: null`) — **unverified**, needs accountant sign-off.

## 3. Backfill Dry-Run & Review (Service Role Only)

- [ ] Run dry-run as `service_role` (or postgres admin in SQL Editor):
  ```sql
  SELECT jsonb_pretty(public.payroll_backfill_run(true));
  ```
- [ ] Inspect `counts`:
  - `businesses_total` == `legal_entities_to_create` (on first run)
  - `employees_total` == `employments_to_create` == `payroll_profiles_to_create`
  - `profiles_auto + profiles_manual + profiles_off == payroll_profiles_to_create`
- [ ] Review **every** entry in `manual_review_flags`:
  - For `HIGH_PRIORITY` (missing country + existing `AUTO` configs): verify `applied_country` is `null` (never auto-set to `'PH'`). Record business IDs for Phase 4 `"Confirm payroll country"` banner follow-up.
  - For `REVIEW` (missing country, no `AUTO` configs): confirm `applied_country` is `null`.
- [ ] Run real backfill (`service_role`):
  ```sql
  SELECT jsonb_pretty(public.payroll_backfill_run(false));
  ```
- [ ] Re-run `public.payroll_backfill_run(false)` immediately and confirm idempotency (`*_to_create` counts are all `0`).
- [ ] Confirm `business_settings.extra -> 'staff_statutory_configs'` is still present untouched for dual-read transition.

## 4. Real-Tenant RLS & Immutability Checks

Using two real staging tenant accounts (Tenant A owner, Tenant B owner) and one non-payroll role (e.g. `cashier` / `staff` in Tenant A):

- [ ] **Cross-tenant isolation (all 6 tables):** Tenant A JWT cannot `SELECT`, `INSERT`, `UPDATE`, or `DELETE` Tenant B rows in `legal_entities`, `employments`, `payroll_profiles`, `employee_government_ids`, `statutory_rulesets` (tenant rows), or `payslip_lines`.
- [ ] **Non-payroll role write denial:** Tenant A `cashier`/`staff` JWT is rejected on writes to all 6 tables, and cannot read `employee_government_ids` or `payroll_profiles`.
- [ ] **Global rulesets read-only:** Tenant A owner JWT can `SELECT` `PH_STATUTORY` (`business_id IS NULL`), but `INSERT`, `UPDATE`, and `DELETE` on global rows fail RLS.
- [ ] **Reveal RPC protection:** `public.log_gov_id_reveal` fails for `anon`, non-members, and non-payroll roles; succeeds and logs for `owner`/`admin`/`hr`.
- [ ] **Finalized payslip immutability:** On a row with `is_finalized = true`, `UPDATE` (including `is_finalized = false`), `DELETE`, and parent `payroll` delete are blocked.
- [ ] **Audit log safety:** Insert/update a row in `employee_government_ids` and confirm `audit_logs.new_value` contains `masked_last4` and `key_id` only — **never** `ciphertext`.

## 5. Encryption Key Secrets & Runtime Verification

- [ ] Provision server-only environment variables in staging (never `VITE_*`, never exposed to browser bundle):
  - `PAYROLL_ID_ACTIVE_KEY_ID` (e.g., `v1`)
  - `PAYROLL_ID_ENCRYPTION_KEYS` (JSON object mapping `key_id` -> base64-encoded 32-byte AES-256 key, generated with `openssl rand -base64 32`)
- [ ] Confirm keys are stored in the secret manager / host env (and backed up securely; losing a key makes existing ciphertexts unrecoverable).
- [ ] Confirm key rotation procedure in `docs/payroll-encryption.md` is understood by ops.
- [ ] Verify build output contains no secret key values or `PAYROLL_ID_ENCRYPTION_KEYS` references in client JS chunks.

## 6. Rollback Drill (Staging Only)

- [ ] Verify `supabase/migrations/rollbacks/20261220000200_multi_country_payroll_backfill.down.sql` deletes **only** rows with `created_by_backfill = true` and leaves manually created rows intact.
- [ ] Verify `supabase/migrations/rollbacks/20261220000100_multi_country_payroll_schema.down.sql` reverses cleanly after backfill rollback (when no finalized `payslip_lines` block drop/delete).
- [ ] Record sign-off date, staging DB version, and reviewer name before scheduling production rollout.

## 7. Phase 3 Rollout & `SHADOW -> PACK` Exit Criteria

- [ ] **Emergency kill switch verified:** Confirm `PAYROLL_ENGINE_MAX_MODE` is configured server-side (read per request, never cached at boot). Flipping it to `LEGACY` immediately caps all tenants to `LEGACY` on the next request without restarting or redeploying.
- [ ] **Dual-write rollback & failure handling verified:**
  - Edit a test employee's statutory config in `PACK`, confirm both `public.payroll_profiles` and `business_settings.extra.staff_statutory_configs` updated, flip tenant mode back to `LEGACY`, and confirm calculation output matches pre-rollback output identically.
  - Simulate a partial write failure (either `payroll_profiles` succeeds / `legacy_json` fails, or reverse) and confirm a `PayrollDualWriteError` surfaces to the caller, a PII-free `[payroll:dual-write-failure]` event is logged, and `reconcilePayrollDualWrite({ sourceStore })` restores parity cleanly.
- [ ] **Shadow isolation confirmed:** Confirm `SHADOW` mode executes no DB writes other than optional telemetry logs (`logMismatch` / `logEvaluation`), and any pack/lookup/logger error or timeout leaves the served legacy output unchanged.
- [ ] **Exit gate (`SHADOW -> PACK`):** Run **at least 2 full pay cycles** in `SHADOW` per tenant. Generate the PII-free per-tenant report via internal server helper `buildServerShadowMismatchReport` (derives headcount directly from `public.employments` stored dates and `public.payroll_profiles.statutory_mode = 'AUTO'`, never client input; catches `RangeError` as `INVALID_HEADCOUNT`) and confirm:
  - `headcountKnown === true` (otherwise `HEADCOUNT_UNKNOWN`, never suppressed by explicit `minEvaluations` override).
  - `missingHireDateCount === 0` (otherwise `EMPLOYMENT_DATES_MISSING`; counts only, zero identities).
  - `evaluationsCounted >= requiredMinEvaluations` (otherwise `INSUFFICIENT_EVALUATIONS`): `clamp(sum of expected employees across counted cycles, 10, 20)`; explicit `minEvaluations` overrides threshold only and sets `minEvaluationsOverridden: true`.
  - Every counted cycle (`periodStart..periodEnd`) has `missingEmployeeCount === 0` in `distinctEmployeesByCycle` (otherwise `EMPLOYEE_COVERAGE_INCOMPLETE`; mid-cycle hires/terminations included when `hire_date <= periodEnd AND (termination_date IS NULL OR termination_date >= periodStart)`).
  - `totalMismatches` (unexplained value/tag diffs): **0** (`UNEXPLAINED_MISMATCHES`).
  - `errorCount` (`SHADOW_ERROR`): **0** (`SHADOW_ERRORS`).
  - `comparedCoveragePct >= 95%` (configurable `minComparedCoveragePct`, default **`95`**; otherwise `LOW_COMPARED_COVERAGE`, suppressed for pure `no_legacy_baseline` tenants).
  - `timeoutRatePct` (`SHADOW_TIMEOUT` / `totalEvaluations`): **strictly below `< 1.0%`** (`TIMEOUT_RATE_EXCEEDED`).
  - `meetsExitCriteria === true`, `exitBlockers` empty.
  - Every explained mismatch (if any) is documented with field, minor-unit delta, root cause, and **accountant sign-off** before advancing `payroll_engine_mode` to `PACK`.
  - **Required pre-`PACK` blocker:** Finalized-payslip correction/reversal workflow (see `roadmap.md`) and accountant sign-off on the PH statutory parameters above.
- [ ] **Warning visibility verified:** Confirm `CROSS_BORDER`, `COUNTRY_INFERRED`, `LEGACY_COUNTRY_UNCONFIRMED`, and `KNOWN_QUIRK_APPLIED` appear on the payroll run header, payslip UI rows, emailed payslips (HTML + plain text), and printable payslip HTML (and confirm `attachWarningsToPrintablePayslipsHtml` throws if slip-head markup changes).
- [ ] **Legacy JSON retained:** Do **not** remove `business_settings.extra.staff_statutory_configs` during Phase 3. Retiring legacy JSON is a separate, explicit post-cutover step.

## 8. Phase 4 Role Alignment & Verification Follow-Ups

- [ ] Apply forward migration `supabase/migrations/20261220000300_payroll_role_alignment.sql` (do not modify `20261220000100` or `20261220000200`) and verify rollback `supabase/migrations/rollbacks/20261220000300_payroll_role_alignment.down.sql` on staging:
  - `public.log_gov_id_reveal` must allow **`owner`, `admin`, and `hr` only** (rejecting `manager`, `accountant`, `cashier`, and `anon`), matching `public.employee_government_ids` RLS, server functions, and UI.
  - `public.legal_entities` writes (`legal_entities_write` RLS) must allow **`owner` and `admin` only**, matching `settings.tsx`, `ConfirmPayrollCountryBanner`, and `confirmLegalEntityCountryFn`.
- [ ] **Government ID 30s auto re-mask test coverage (known limitation):** The 30-second auto re-mask for revealed government IDs is currently verified **only by a timer-contract test** (`src/lib/payroll/phase4-contracts.test.ts`), not by mounting the React component. Adding full component tests for `EmployeeGovIdsSection` (covering reveal, hide, 30s auto re-mask, and immediate unmount cleanup) is a follow-up task once `jsdom` and React Testing Library are installed.

## 9. Phase 5 Generic Fallback Payroll Engine (`20261220000400`)

- [ ] Apply forward migration `supabase/migrations/20261220000400_generic_payroll_rulesets.sql` after `20261220000300` (do **not** edit `20261220000100`, `20261220000200`, or `20261220000300`):
  - Confirm `statutory_rulesets.status` backfills `is_active = true -> 'active'`, `false -> 'retired'`, and seeded `PH_STATUTORY` remains `'active'`.
  - Confirm `statutory_rulesets.is_active` is a stored generated column derived from `status = 'active'` and rejects direct writes.
  - Confirm `statutory_rulesets_no_overlap_excl` applies strictly `WHERE (status = 'active')` (overlapping drafts allowed; overlapping active rows rejected; global `PH_STATUTORY` protected).
  - Confirm `statutory_rulesets_select` hides `draft` rows from non-admin roles and `statutory_rulesets_write` allows `owner` and `admin` only (`accountant` dropped).
  - Confirm `audit_statutory_rulesets_safe` writes explicit columns + `payload_bytes` only and **never** logs `data_json`.
  - Confirm `payslip_lines.ruleset_id` foreign key remains `ON DELETE RESTRICT`.
- [ ] Verify rollback `supabase/migrations/rollbacks/20261220000400_generic_payroll_rulesets.down.sql` on staging (restores `000100` RLS policies **before** dropping `status`, converts `is_active` back to a writable boolean preserving active state, and rebuilds the `WHERE (is_active = true)` exclusion constraint).
- [ ] **Generic ruleset builder UI test coverage (known limitation):** `jsdom` and React Testing Library are not installed in this repository. UI visibility gating, warning link predicates, and deep-link URLs are verified via pure helper tests (`src/lib/payroll/packs/generic-pack.test.ts`), not mounted React component tests. Full interactive component tests for `GenericRulesetsPanel` and `LegalEntitiesPanel` are a follow-up once `jsdom` and React Testing Library are installed.
- [ ] **Non-PH `SHADOW -> PACK` exit rule (`no_legacy_baseline`, PH criteria in Section 7 unchanged):** Non-PH / `GenericPack` entities emit `shadowOutcome: "no_legacy_baseline"` (excluded from `totalMismatches` and `comparedCount`, tracked in `noLegacyBaselineCount`, and raising `NO_LEGACY_BASELINE` when `comparedCount === 0 && noLegacyBaselineCount > 0`). Before promoting a non-PH tenant from `SHADOW` to `PACK`, record:
  - Accountant sign-off on simulator output for representative sample employees (covering pay frequencies, bands, floors/caps, and taxability flags).
  - One side-by-side first payroll period reconciled against the accountant's manual calculation with zero unexplained variances.
- [ ] **Deferred items:** `employments.employment_type` (`NULL = unspecified`) and a second real country pack (chosen by customer demand) are tracked in `roadmap.md` and intentionally excluded from Phase 5.
- [ ] **Plan approval record (unconfirmed):** Prior user approval of the Phase 5 implementation plan before coding **cannot be confirmed** from available repository or conversation history; review and explicitly sign off before promoting Phase 5 to staging or production.

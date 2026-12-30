# Multi-Country Payroll Operations Runbook

> **Status:** Active documentation (Phase 6)
> **Related docs:** [Architecture Overview](./architecture-overview.md) · [Staging Checklist](../staging-checklist.md) · [Encryption Notes](../payroll-encryption.md) · [Known Limitations](./known-limitations.md)

Every command, RPC, table, and threshold below is verified against this workspace. **Nothing in `/app/applet` is backed up externally** — verify external backups in your hosting provider before running any migration or rollback against a hosted database.

---

## 1. Emergency Kill Switch (`PAYROLL_ENGINE_MAX_MODE`)

Defined in `readServerMaxPayrollEngineMode` (`src/lib/payroll/engine-flag.ts:52`) and enforced per request inside `computePayrollBatchCore` (`src/lib/payroll-orchestrator.server.ts:89`).

### How to Set
Set `PAYROLL_ENGINE_MAX_MODE` in the **server** runtime environment (never prefix with `VITE_`). Because `readServerMaxPayrollEngineMode()` reads `process.env.PAYROLL_ENGINE_MAX_MODE` dynamically on every call, no code rebuild or module-cache reset is needed once the server process sees the updated env var.

### Behavior by Value
| Value | Effect on `computePayrollBatchCore` |
| --- | --- |
| `LEGACY` | Caps **every** tenant to `LEGACY`, regardless of `business_settings.extra.payroll_engine_mode`. Neither `PHPack` nor `GenericPack` can be served. |
| `SHADOW` | Allows `LEGACY` and `SHADOW`; caps `PACK` tenants down to `SHADOW` (legacy output served, pack computed only for shadow comparison). |
| `PACK` | Allows tenants to run up to their configured mode (`LEGACY`, `SHADOW`, or `PACK`). |
| Unset / invalid | Returns `null` (no global cap; each tenant runs at its own DB setting, which defaults to `LEGACY`). |

### How to Confirm
- Invoke `computePayrollBatchFn` for a test payroll item and inspect `globalMaxEngineMode` in the returned `ComputePayrollBatchResult` (`src/lib/payroll-orchestrator.server.ts:36`).
- Check that each employee result returns `servedBy: "LEGACY"` when `PAYROLL_ENGINE_MAX_MODE=LEGACY`.

### Verified Coverage Gaps
- **`simulateGenericRulesetFn` / `simulateGenericRulesetCore`** (`src/lib/payroll-generic-rulesets.functions.ts:190`, `src/lib/payroll-generic-rulesets.server.ts:455`) does **not** read `PAYROLL_ENGINE_MAX_MODE`. Verified read-only and restricted:
  - **Owner/admin only:** Calls `assertRulesetAdmin` (`RULESET_ADMIN_ROLES = new Set(["owner", "admin"])`).
  - **Zero payroll writes:** Performs only a read-only `SELECT` on `legal_entities` (`loadAndAssertUnsupportedEntity`) and calls pure in-memory `buildGenericSimulationPreview` (`src/lib/payroll/packs/generic-pack.ts:660`). No `.insert()`, `.update()`, `.delete()`, `.upsert()`, or mutating `.rpc()` is called on any payroll table.
- **`attendance.tsx` client short-circuit:** The browser UI checks `state.payrollEngineMode === "LEGACY"` before calling `computePayrollBatchFn`, and no pack or `GenericPack` module is imported client-side.

---

## 2. Per-Tenant Rollout (`LEGACY -> SHADOW -> PACK`)

Per-tenant mode lives in `business_settings.extra.payroll_engine_mode`.

### PH Tenant Exit Rule (`SHADOW -> PACK`)
Source: `docs/adr/0001-multi-country-payroll-packs.md`, `docs/staging-checklist.md`, `buildShadowMismatchReport` (`src/lib/payroll/orchestrator.ts`), and internal server helpers `getShadowCycleHeadcountServer` / `buildServerShadowMismatchReport` (`src/lib/payroll-orchestrator.server.ts`, no client-callable endpoint).

- **Cycle key & eligibility rule:** Cycles are keyed by `periodStart..periodEnd` (falling back to `periodEnd` only when `periodStart` is absent, which fails closed with `HEADCOUNT_UNKNOWN`). Expected headcount is derived **exclusively server-side** from stored `public.employments` dates and `public.payroll_profiles.statutory_mode = 'AUTO'` (never current status, never client input):
  - `hire_date <= periodEnd AND (termination_date IS NULL OR termination_date >= periodStart)`.
  - Mid-cycle hires (hired on or before `periodEnd`) and mid-cycle terminations (terminated on or after `periodStart`) are **included** in both the scaling total and `EMPLOYEE_COVERAGE_INCOMPLETE`. Employees hired after `periodEnd` or terminated before `periodStart` are excluded. `OFF` and `MANUAL` profiles are excluded.
  - `AUTO` employments missing `hire_date` are counted in `missingHireDateCount` and trigger `EMPLOYMENT_DATES_MISSING` (counts only, zero identities).

| Criterion | Requirement | Enforced in code? |
| --- | --- | --- |
| Full pay cycles | `>= 2` distinct `periodEnd` values (`minPayCycles`, default `2`) | **Yes** (`INSUFFICIENT_PAY_CYCLES`) |
| Evaluation telemetry | `evalTotal > 0` present | **Yes** (`MISSING_EVALUATION_TELEMETRY`) |
| Known headcount | Server-derived per-cycle headcount present for every counted cycle; query errors log PII-free and fail closed (never suppressed by explicit `minEvaluations` override) | **Yes** (`HEADCOUNT_UNKNOWN`) |
| Legacy-only staff JSON | Zero employees present only in `business_settings.extra.staff_statutory_configs` without any `payroll_profiles` row (any `statutory_mode`). Count-only; never added to `expectedEmployeeCount`. JSON read or shape errors return `HEADCOUNT_UNKNOWN`. | **Yes** (`LEGACY_PROFILES_PRESENT`) |
| Employment start dates | Zero `AUTO` employments missing `hire_date` (`missingHireDateCount === 0`) | **Yes** (`EMPLOYMENT_DATES_MISSING`) |
| Minimum evaluation count | `evaluationsCounted >= requiredMinEvaluations`: explicit `minEvaluations` override (sets `minEvaluationsOverridden: true`; threshold only), else `clamp(sum of expected employees across counted cycles, 10, 20)`. **1-person tenant note:** under `MIN_SHADOW_EVALUATIONS_FLOOR = 10`, a 1-person tenant needs at least **10 evaluations (5 semi-monthly cycles)** to pass `INSUFFICIENT_EVALUATIONS`. | **Yes** (`INSUFFICIENT_EVALUATIONS`) |
| Per-cycle employee coverage | Every counted cycle must evaluate at least `expectedEmployeeCount` distinct active `AUTO` employees (counts only, zero PII) | **Yes** (`EMPLOYEE_COVERAGE_INCOMPLETE`) |
| Unexplained mismatches | `totalMismatches === 0` (or investigated, documented, accountant signed off) | **Yes** (`UNEXPLAINED_MISMATCHES`) |
| Shadow errors | `errorCount === 0` | **Yes** (`SHADOW_ERRORS`) |
| `comparedCoveragePct` | `>= 95%` (`minComparedCoveragePct`, default **`95`**; suppressed for pure `no_legacy_baseline` tenants) | **Yes** (`LOW_COMPARED_COVERAGE`) |
| Timeout rate | `timeoutRatePct < 1.0%` (`timeoutThresholdPct`, default **`1`**) | **Yes** (`TIMEOUT_RATE_EXCEEDED`) |
| Accountant sign-off | Recorded sign-off before flipping to `PACK` (manual, audited action — never automated) | **No — manual check** |

> **Error handling & verification default:** `buildServerShadowMismatchReport` catches `RangeError` from invalid headcounts (negative or non-safe-integer values) and returns `{ ok: false, status: "blocked", blocker: "INVALID_HEADCOUNT", error: ..., reports: [] }` with a PII-free log. `npm run payroll:verify` runs Vitest with `--pool=forks --maxWorkers=1` by default in `package.json` to prevent multi-worker PGlite hangs.

### Shadow Evaluation Storage & Accountant CSV Retrieval
- **Table:** `public.shadow_evaluations` (`supabase/migrations/20261220000500_shadow_evaluations.sql`) stores opaque UUIDs (`business_id`, `legal_entity_id`, `employment_id`), cycle key, outcome, mismatched field names, minor-unit deltas, and latency only — strictly no names, emails, salaries, or government IDs.
- **Access & Writes:** RLS restricts `SELECT` to `owner`/`admin` members of the business. Client `INSERT`/`UPDATE`/`DELETE` are revoked; writes execute exclusively server-side via `service_role` in `SHADOW` mode using fire-and-forget inserts with a timeout (`DEFAULT_SHADOW_WRITE_TIMEOUT_MS = 500ms`) and failure counting (`getGlobalShadowWriteMetrics` + PII-free `[payroll:shadow-write-failed]` warnings). Write failures never alter or delay served legacy results and perform zero other database writes.
- **Retrieval (Owner/Admin Only):** Call `getShadowEvaluationReportFn` (`src/lib/payroll-orchestrator.functions.ts`) with `{ businessId, legalEntityId, cycles?, dateFrom?, dateTo? }`. Returns `{ report, csv, summary }`, where `csv` is formula-neutralized via `csvCell()` for direct spreadsheet review by the accountant.
- **Retention:** Default retention is **180 days** (minimum enforced floor of **90 days** post-`PACK` cutover for audit evidence). Purge only as `service_role`:
  ```sql
  SELECT public.purge_expired_shadow_evaluations(180);
  ```

### Non-PH Tenant Exit Rule (`no_legacy_baseline`)
Source: [ADR 0002 Section 5](../adr/0002-generic-fallback-payroll-engine.md).

Because non-PH and `GenericPack` entities have no legacy PH statutory baseline, `SHADOW` emits `shadowOutcome: "no_legacy_baseline"` (excluded from `totalMismatches` and `comparedCount`, tracked in `noLegacyBaselineCount`). `buildShadowMismatchReport` pushes `NO_LEGACY_BASELINE` when `comparedCount === 0 && noLegacyBaselineCount > 0`.

To promote a non-PH tenant from `SHADOW` to `PACK`:
1. **Accountant sign-off on simulator output** for representative sample employees (covering pay frequencies, `applies_if` bands, floors/caps, and taxability flags).
2. **One side-by-side first payroll period** reconciled against the accountant's independent manual calculation with zero unexplained variances and recorded sign-off.

### Reading `buildShadowMismatchReport` Output
Each per-business entry (`ShadowMismatchTenantReport` in `src/lib/payroll/orchestrator.ts`) reports:
- `totalMismatches`: value/tag discrepancies across compared PH evaluations.
- `timeoutCount`, `errorCount`, `blockedCount`, `noLegacyBaselineCount`: isolated outcome counters (timeouts/errors/blocked are never silently merged into match counts).
- `evaluationsCounted` (alias `totalEvaluations`), `requiredMinEvaluations` (alias `minEvaluations`), `minEvaluationsOverridden`: threshold evaluation details showing whether an explicit `minEvaluations` override was used.
- `headcountKnown`, `missingHireDateCount`, `legacyOnlyEmployeeCount`: headcount resolution status, count of `AUTO` employments missing `hire_date`, and count of legacy JSON-only employees without a `payroll_profiles` row (counts only).
- `distinctEmployeesByCycle`: per-cycle array of `{ cycleKey, periodStart, periodEnd, expectedEmployeeCount, evaluatedEmployeeCount, missingEmployeeCount }` (counts only — never contains employee IDs, names, or salaries).
- `comparedCoveragePct`, `timeoutRatePct`: telemetry completeness and latency health.
- `byField`: per-field count, `minDeltaMinor`, `maxDeltaMinor`, `maxAbsDeltaMinor` in integer minor units.
- `exitBlockers`: empty array `[]` means all **code-checked** blockers passed (manual checks above still apply). All present blockers are emitted together.

---

## 3. Rollback (`PACK -> LEGACY`) & Dual-Write Repair

1. **Instant global rollback:** Set `PAYROLL_ENGINE_MAX_MODE=LEGACY` in the server environment (effective on the next request).
2. **Single-tenant rollback:** Set `business_settings.extra.payroll_engine_mode = 'LEGACY'` for the affected `business_id`.
3. **Why rollback is safe:** While running in `SHADOW` or `PACK`, config writes in `src/lib/payroll/profile-repository.ts` dual-write to **both** `public.payroll_profiles` and `business_settings.extra.staff_statutory_configs`. In `LEGACY`, reads prefer the legacy JSON mirror.
4. **Partial dual-write failures:** Failures are never swallowed — `savePayrollProfile` / `bulkSavePayrollProfiles` emit a PII-free `DualWriteFailureEvent` (`[payroll:dual-write-failure]`) and throw `PayrollDualWriteError` with `succeededStore`, `failedStore`, and `reconcileRequired`.
5. **Reconciling drift:** After fixing the underlying error, run `reconcilePayrollDualWrite` (`src/lib/payroll/profile-repository.ts`) specifying the authoritative `sourceStore`:
   - Tenant in `SHADOW` or `PACK`: copy `payroll_profiles -> legacy_json`.
   - Tenant in `LEGACY`: copy `legacy_json -> payroll_profiles`.

---

## 4. Database Migrations, Backfill & Rollbacks

> **Backup reminder:** Before applying or rolling back migrations on any hosted PostgreSQL/Supabase database, take and verify an external database backup/snapshot in your database provider. **No state outside `/app/applet` is persistent**, and this container has no backup or git history.

### Forward Apply Order
1. `supabase/migrations/20261220000100_multi_country_payroll_schema.sql`
2. `supabase/migrations/20261220000200_multi_country_payroll_backfill.sql` (defines `payroll_backfill_run(boolean)` only; does **not** execute it)
3. `supabase/migrations/20261220000300_payroll_role_alignment.sql`
4. `supabase/migrations/20261220000400_generic_payroll_rulesets.sql`
5. `supabase/migrations/20261220000500_shadow_evaluations.sql` (apply before enabling `SHADOW` on any hosted database)

### Reverse Rollback Order
1. `supabase/migrations/rollbacks/20261220000500_shadow_evaluations.down.sql`
2. `supabase/migrations/rollbacks/20261220000400_generic_payroll_rulesets.down.sql`
3. `supabase/migrations/rollbacks/20261220000300_payroll_role_alignment.down.sql`
4. `supabase/migrations/rollbacks/20261220000200_multi_country_payroll_backfill.down.sql`
5. `supabase/migrations/rollbacks/20261220000100_multi_country_payroll_schema.down.sql`

### Running the Backfill (`service_role` Only)
1. Always run a dry-run first as `service_role`:
   ```sql
   SELECT public.payroll_backfill_run(true);
   ```
2. Review any businesses flagged `HIGH_PRIORITY` (ambiguous configs, unconfirmed countries, or partial legacy rows).
3. Run the real backfill only after reviewing the dry-run report:
   ```sql
   SELECT public.payroll_backfill_run(false);
   ```
4. Have an `owner` or `admin` confirm each legal entity's payroll country in **Settings → Legal entities** (or via `confirmLegalEntityCountryFn`), which ends the `LEGACY_COUNTRY_UNCONFIRMED` exception.

> **Status:** All five migrations (`100`–`500`) and their `.down.sql` rollbacks have been verified locally on `@electric-sql/pglite` only — **none have been applied to a hosted database**.

---

## 5. Encryption & Audited Government ID Reveal

See also [docs/payroll-encryption.md](../payroll-encryption.md).

- **Environment variables (server-only):**
  - `PAYROLL_ID_ACTIVE_KEY_ID`: active key identifier used for new writes.
  - `PAYROLL_ID_ENCRYPTION_KEYS`: JSON/map of `{ keyId: base64(32 bytes) }` loaded via `loadPayrollKeyRingFromEnv` (`src/lib/payroll-crypto.server.ts`).
- **Cipher & binding:** AES-256-GCM with row-bound AAD (`buildGovernmentIdAad`). Values are masked (`maskGovernmentId`) in list responses.
- **Zero-downtime key rotation:**
  1. Add the new key to `PAYROLL_ID_ENCRYPTION_KEYS` while keeping the old key present.
  2. Switch `PAYROLL_ID_ACTIVE_KEY_ID` to the new key ID (new writes immediately encrypt under the new key; existing rows still decrypt using their stored `key_id`).
  3. Re-encrypt historical rows with `rotateGovernmentIdCiphertext` (`src/lib/payroll-crypto.server.ts`).
  4. Remove the old key from `PAYROLL_ID_ENCRYPTION_KEYS` only after zero rows reference the old `key_id`.
- **Audited reveal:** `revealEmployeeGovIdCore` (`src/lib/payroll-gov-ids.server.ts`) restricts access to `GOV_ID_AUTHORIZED_ROLES` (`owner`, `admin`, `hr`) and calls `public.log_gov_id_reveal` **before** decrypting the ciphertext. If audit logging fails, no plaintext is returned.
- **Auto re-mask (30s):** `EmployeeGovIdsSection` (`src/components/payroll/employee-gov-ids-section.tsx`) sets `DEFAULT_REVEAL_MASK_MS = 30_000` (`REVEAL_AUTO_MASK_MS = 30_000` in `payroll-gov-ids.server.ts`) and clears plaintext on unmount or employee switch. **Verification note:** Auto re-mask is currently verified by a timer-contract test (`src/lib/payroll/phase4-contracts.test.ts:415`), not a rendered `jsdom`/React Testing Library component test.

---

## 6. Incident Playbooks

Each playbook follows **Detect → Contain → Fix → Communicate → Record**.

### A. Wrong Deductions Reported
- **Detect:** Employee, HR, or accountant reports unexpected statutory line items or net pay.
- **Contain:** Set `PAYROLL_ENGINE_MAX_MODE=LEGACY` (global) or flip the tenant's `business_settings.extra.payroll_engine_mode` to `LEGACY`.
- **Fix:** Inspect the `rulesetId`, `rulesetVersion`, `servedBy`, and `warnings` (including `KNOWN_QUIRK_APPLIED` or `GENERIC_RULES_UNVERIFIED`). Reproduce with a minimal Vitest case (do not patch production without a failing test).
- **Communicate:** Notify affected tenant `owner`/`admin`/accountant of the period affected and whether recalculated preview values differ from finalized rows.
- **Record:** Log root cause, affected periods, and corrective decision (note: finalized rows cannot be overwritten; see Section 7).

### B. Shadow Mismatch Spike
- **Detect:** `buildShadowMismatchReport` shows `totalMismatches > 0`, `errorCount > 0`, or `timeoutRatePct >= 1.0%`.
- **Contain:** Halt any planned `SHADOW -> PACK` promotion. If latency impacts `/attendance`, set `PAYROLL_ENGINE_MAX_MODE=LEGACY`.
- **Fix:** Group mismatches by `field` and `maxDeltaMinor` (minor units). Distinguish expected rounding/quirk differences from ruleset drift or dual-write lag (`reconcilePayrollDualWrite`).
- **Communicate:** Share the PII-free summary report with engineering and the reviewing accountant.
- **Record:** Document explanation and accountant sign-off per mismatch category before resetting the 2-cycle `SHADOW` clock.

### C. `GenericPack` Ruleset Error
- **Detect:** Tenant reports wrong deductions, blocked runs (`INVALID_CONFIGURATION` / `MISSING_RULESET`), or schema error from a `GENERIC` ruleset.
- **Contain:** Flip the tenant to `LEGACY` or set `PAYROLL_ENGINE_MAX_MODE=LEGACY` if widespread. Remember `simulateGenericRulesetFn` does not read the kill switch.
- **Fix:** Because active rulesets are immutable (`guard_statutory_ruleset_lifecycle`), create a new **`draft`** ruleset with corrected parameters, validate in the simulator with sample employees, retire the flawed active row (only permitted when no finalized `payslip_lines` depend on the affected range), and activate the new row.
- **Communicate:** Notify the tenant `owner`/`admin` that `GENERIC` rules are customer-configured and unverified (`GENERIC_RULES_UNVERIFIED`).
- **Record:** Record the old/new ruleset IDs, effective dates, and verification sign-off.

### D. Encryption Key Compromise
- **Detect:** Suspected exposure of `PAYROLL_ID_ENCRYPTION_KEYS` or unauthorized `log_gov_id_reveal` entries.
- **Contain:** Immediately generate a new 32-byte key, add it to `PAYROLL_ID_ENCRYPTION_KEYS`, and switch `PAYROLL_ID_ACTIVE_KEY_ID` to the new key ID. Restrict compromised access credentials/sessions.
- **Fix:** Re-encrypt all rows in `employee_government_ids` using `rotateGovernmentIdCiphertext`. Once verified zero rows reference the compromised `key_id`, remove it from `PAYROLL_ID_ENCRYPTION_KEYS`.
- **Communicate:** Audit `public.log_gov_id_reveal` (and database access logs in your hosting provider) to determine scope; follow applicable breach-notification requirements with legal/security leadership.
- **Record:** Document rotation timestamp, key IDs retired, and audit findings.

---

## 7. Finalized Payslip Immutability & Manual Correction Procedure

- **Immutability:** `isPayrollRowImmutable` (`src/lib/payroll/payslip-snapshot.ts:32`) and PostgreSQL triggers prevent modifying or deleting `payslip_lines` once `is_finalized = true` and skip rows where `payroll.is_legacy = true`. Reversion of `is_finalized` (`true -> false`) is blocked.
- **No built-in correction/reversal workflow exists in code today.** Building a finalized-payslip correction/reversal workflow is **required before any tenant moves to `PACK`** (tracked in `roadmap.md`).

### Manual Correction Procedure (Interim — Until Built-In Workflow Ships)
When a finalized payslip contains an error, **never** attempt to `UPDATE`, `DELETE`, or un-finalize `payslip_lines` or `payroll` rows directly in SQL. Instead, apply a forward adjustment in the next open payroll period:

1. **Quantify the variance:** Have the accountant compute the exact minor-unit difference (`correctAmountMinor - finalizedAmountMinor`) per affected component (gross, employee deduction, tax, employer contribution).
2. **Confirm statutory & tax impact:** Verify with the accountant whether the variance requires a separate retroactive statutory remittance or amended government filing outside the app.
3. **Add an adjustment line in the next open period:** Record a clearly labeled one-time addition or deduction on the employee's next draft payslip (for example: `Payroll correction — ref <original_payroll_id> / period <YYYY-MM-DD>`). Do **not** alter the original finalized payslip.
4. **Reconcile bank / cash payout:** If net pay was underpaid and cannot wait for the next regular cycle, issue an off-cycle payment documented as a separate expense/payroll adjustment referencing the original finalized payslip, and ensure the next cycle does not double-pay it.
5. **Obtain dual sign-off & retain audit trail:** Record written approval from both `owner`/`admin` and the accountant including: original payslip ID, affected period, component-level deltas, root cause, adjustment period ID, and date applied.
6. **Prevent recurrence:** If the error came from a ruleset bug, follow Incident Playbook A or C above to create a corrected ruleset version before the next period runs.

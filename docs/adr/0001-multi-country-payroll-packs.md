# ADR 0001: Multi-Country Payroll Country-Pack Architecture

> **Status: Proposed (awaiting explicit acceptance)**
> **See also:** [ADR 0002: Generic Fallback Payroll Engine (`GenericPack`)](./0002-generic-fallback-payroll-engine.md) · [Architecture Overview](../payroll/architecture-overview.md) · [Operations Runbook](../payroll/operations-runbook.md)

## Context

Daraven ERP historically hardcoded Philippine statutory payroll rules (`SSS`, `PhilHealth`, `Pag-IBIG`, `BIR` TRAIN withholding tax) directly inside `src/lib/payroll-statutory.ts` and exposed an employee toggle labeled `Auto (PH)`. Because the ERP serves multi-tenant businesses across multiple countries, statutory calculations must resolve dynamically from the employee's employing legal entity / work country, with future packs (e.g. `SG`, `US`) and a tenant-configurable Generic fallback plugging in without altering core payroll logic.

## Decisions

### 1. Country-Pack Interface & Registry

- Every country statutory engine implements `CountryPayrollPack` (`countryCode`, `countryName`, `rulesetCode`, `currencyCode`, `version`, `parseRuleset`, optional `jurisdictionFor`, and `compute`).
- Naming mirrors `src/lib/tax/packs.ts` without modifying that file.
- `PackRegistry` holds registered packs keyed by normalized ISO-3166-1 alpha-2 country code.

### 2. Country Resolution, Cross-Border Warnings & Blocking

`resolvePack` follows a strict priority order:

1. Prefer `employment.work_country`.
2. If `work_country` is null, fall back to `legal_entity.country_code` and attach a `COUNTRY_INFERRED` warning.
3. If both `work_country` and `tax_residency` are set and differ, attach a `CROSS_BORDER` warning carrying `{ workCountry, taxResidency }`. Individual components expose `jurisdictionFor(componentCode): "work" | "residency"`.
4. If no country can be determined, return `{ pack: null, blockedReason: "MISSING_COUNTRY" }`.
5. If no pack is registered for the resolved country, return `{ pack: null, blockedReason: "UNSUPPORTED_COUNTRY_PACK" }`.

Phase 2 **never** silently defaults missing countries to `PH`.

### 3. Legacy Compatibility Rule (For Phase 3 Wiring)

When Phase 3 connects the payroll engine to `payroll_profiles`:

- **Exception (Legacy Migrated Profiles Only):** Profiles with `legacy_source = 'staff_statutory_configs'` belonging to a legal entity whose `country_code IS NULL` (unconfirmed) continue computing via `PHPack` **with a visible `"payroll country unconfirmed"` warning (`LEGACY_COUNTRY_UNCONFIRMED`) attached to both the payroll run and payslip**.
- This exception applies **only** to legacy-migrated profiles, ends immediately once an administrator confirms the legal entity's country, and **never** applies to newly created profiles.
- All other `AUTO`-without-pack cases remain blocked (`MISSING_COUNTRY` or `UNSUPPORTED_COUNTRY_PACK`).

### 4. Versioned Ruleset Repository & Inclusive `period_end` Selection

- `StatutoryRulesetRepository.resolveRuleset(query)` returns raw `{ ..., data: unknown }` records from `public.statutory_rulesets` (or an in-memory array in tests).
- Selection matches active rows using the pay period's **`period_end`** with inclusive bounds (`effective_from <= period_end <= effective_to`), matching the database `btree_gist` exclusion constraint `daterange(effective_from, effective_to, '[]')`.
- Precedence is strictly `legal_entity -> business -> global`.
- Zero matches return a typed `{ ok: false, reason: "NO_RULESET_MATCH" }` value rather than throwing.
- Each pack validates `data` with Zod (`parseRuleset`) and **fails loudly** on malformed payloads.
- Automated drift testing (`ph-seed-drift.test.ts`) reads the actual seed JSON from `supabase/migrations/20261220000100_multi_country_payroll_schema.sql` and fails loudly if the file or seed drifts.

### 5. Integer Minor Units & Dual Rounding Modes

- Monetary inputs are parsed once at the pack boundary via decimal-safe string parsing into integer minor units (never `value * 100` floats).
- Per-currency policy defines decimal exponent (`JPY: 0`, `USD: 2`, `PHP: 2`, `KWD: 3`) and default rounding mode.
- Components are rounded individually, then summed strictly as exact integers.
- Two rounding modes are supported:
  - **`HALF_UP_ORACLE`**: reproduces legacy `Math.round((v + Number.EPSILON) * 10 ** exp)` exclusively inside `PHPack` to guarantee exact centavo parity during migration.
  - **`HALF_UP`**: exact BigInt decimal half-up (ties away from zero), used by default for all new country packs.
- Binary-float half-unit differences (e.g. `35.855` → oracle `35.85` vs. decimal `35.86`) are documented and asserted in `src/lib/payroll/money.test.ts`.

### 6. Frozen Oracle & Differential Verification

- Pre-refactor `computePhStatutoryDeductions` is preserved verbatim in `src/lib/__oracle__/ph-oracle.frozen.ts` (test-only; never imported by production code).
- `ph-pack.differential.test.ts` runs 200,000+ deterministic seeded-random inputs (Mulberry32 seed `20261220`) against the frozen oracle and asserts **0-centavo deviation** across every output field, including the known BIR Bracket 2 fractional gap (`16,666.01–16,666.99`, emitting `KNOWN_QUIRK_APPLIED`).
- **Oracle-ordered taxable subtraction shim:** Inside `PHPack` (`src/lib/payroll/packs/ph-pack.ts`), `taxableDecimal` intentionally reproduces the legacy IEEE-754 float subtraction sequence (`grossDecimal - sssEeDecimal - phEeDecimal - pagIbigEeDecimal`) instead of subtracting integer minor units directly. At gross `66,835.10` (`factor = 0.5`), subtracting integer minor units feeds exact `64,610.1` into float tax math (`12,089.974999999999 → 12,089.97`), whereas the oracle float chain yields `64,610.100000000006` (`12,089.975000000002 → 12,089.98`, matching exact decimal `HALF_UP`).
- **`HALF_UP_ORACLE` retirement conditions:** `HALF_UP_ORACLE` is **PH-only** and may be retired (alongside the float-order subtraction shim) only after: (1) full PH tenant cutover to `PACK` with zero unresolved `SHADOW` discrepancies, (2) a dedicated diff report enumerating every centavo difference between `HALF_UP_ORACLE` and exact decimal `HALF_UP` / BigInt rational math, and (3) explicit accountant sign-off recorded in a new ruleset version.
- Standalone exhaustive/multi-million sweeps outside CI run via `scripts/payroll-exhaustive-sweep.ts`.
- Deliberate fixing of the BIR Bracket 2 quirk (`16,666.01–16,666.99`), retiring the oracle-ordered subtraction shim and `HALF_UP_ORACLE`, plus `SSS EC` / `WISP` and `13th-month pay`, remain separate future tasks requiring accountant sign-off. All PH statutory source citations in `supabase/migrations/20261220000100_multi_country_payroll_schema.sql` remain **unverified, needs accountant sign-off** until externally validated.

### 7. Phase 3 Rollout Safeguards, Rollback & Exit Criteria

- **Server-only orchestration boundary & kill switch:** Per-tenant mode (`LEGACY` | `SHADOW` | `PACK`) lives in `business_settings.extra.payroll_engine_mode` (default `LEGACY`). `src/routes/_authenticated/_shell/attendance.tsx` invokes the authenticated server function `computePayrollBatchFn` (`src/lib/payroll-orchestrator.functions.ts` → `computePayrollBatchCore` in `src/lib/payroll-orchestrator.server.ts`), which verifies `is_business_member` and `business_role` (`canViewTimeHistoryAndPayslips`: `owner`, `admin`, `manager`, `hr`, `accountant`), reads the tenant mode from the database, and reads `PAYROLL_ENGINE_MAX_MODE` dynamically **per request** (never cached at boot) via `readServerMaxPayrollEngineMode()` to cap effective mode to `min(tenantMode, PAYROLL_ENGINE_MAX_MODE)`. (Gap noted: admin simulator `simulateGenericRulesetCore` does not read `PAYROLL_ENGINE_MAX_MODE`.)
- **Dual-write & mode-aware read (rollback safety):** While any tenant operates in `SHADOW` or `PACK`, config writes **dual-write** both `public.payroll_profiles` and `business_settings.extra.staff_statutory_configs` JSON (`src/lib/payroll/profile-repository.ts`). Reads prefer `payroll_profiles` in `SHADOW`/`PACK` and prefer legacy JSON in `LEGACY`, guaranteeing instant rollback never reads stale config. Partial write failures in either direction are **never swallowed**: they emit a PII-free `DualWriteFailureEvent` (`[payroll:dual-write-failure]`, no names/emails/IDs/config payloads) and throw a typed `PayrollDualWriteError` identifying `succeededStore`, `failedStore`, and `reconcileRequired`. Drift is repaired explicitly via `reconcilePayrollDualWrite({ sourceStore })` (`payroll_profiles -> legacy_json` in `SHADOW`/`PACK`, `legacy_json -> payroll_profiles` in `LEGACY`). Retiring the legacy JSON mirror is a separate, explicit post-cutover step.
- **Shadow safety & telemetry:** `SHADOW` evaluation and mismatch logging are isolated behind error catching and a bounded timeout (`DEFAULT_SHADOW_TIMEOUT_MS = 250ms`) so failures or slow ruleset lookups cannot alter or delay the served legacy result. `SHADOW` performs zero DB writes other than optional telemetry logs. `logEvaluation` records PII-free per-evaluation outcomes (`compared_match`, `compared_mismatch`, `no_legacy_baseline`, `timeout`, `error`, `blocked`) so `buildShadowMismatchReport(entries, { evaluations })` counts `timeoutCount`, `errorCount`, `blockedCount`, `noLegacyBaselineCount`, and value/tag `totalMismatches` separately per tenant and reports `comparedCoveragePct` and `timeoutRatePct`. Non-PH and `GenericPack` evaluations emit `no_legacy_baseline` (excluded from `totalMismatches` and `comparedCount`, pushing `NO_LEGACY_BASELINE` when `comparedCount === 0 && noLegacyBaselineCount > 0`).
- **Warning visibility:** `CROSS_BORDER`, `COUNTRY_INFERRED`, `LEGACY_COUNTRY_UNCONFIRMED` (`"payroll country unconfirmed"`), `KNOWN_QUIRK_APPLIED`, and `GENERIC_RULES_UNVERIFIED` (`"Admin-configured rules, not an official statutory table"`) warnings surface on both the payroll run header and each affected payslip (UI row, email HTML/text, and printable HTML). `attachWarningsToPrintablePayslipsHtml` fails loudly (throws) if `<header class="slip-head">` anchor count changes or mismatches slip count.
- **`SHADOW -> PACK` exit rule (PH):** A PH tenant may advance from `SHADOW` to `PACK` only after **at least 2 full pay cycles** (`INSUFFICIENT_PAY_CYCLES`), **known server-derived per-cycle expected headcount** (`HEADCOUNT_UNKNOWN` — derived exclusively server-side via `getShadowCycleHeadcountServer` / `buildServerShadowMismatchReport` in `src/lib/payroll-orchestrator.server.ts`, never from client input; query errors log PII-free and fail closed; **never suppressed** by an explicit `minEvaluations` override), **complete employment start dates** (`EMPLOYMENT_DATES_MISSING` when any `AUTO` employment lacks `hire_date`, counts only), and **at least `requiredMinEvaluations` total evaluations** (`INSUFFICIENT_EVALUATIONS`) in `SHADOW` — where each cycle is keyed by `periodStart..periodEnd` (stored dates only, never mutable status: `hire_date <= period_end AND (termination_date IS NULL OR termination_date >= period_start)`, `payroll_profiles.statutory_mode = 'AUTO'` only), `requiredMinEvaluations = clamp(sum of expected employees across counted cycles, 10, 20)`, and an explicit `minEvaluations` override changes only the threshold (flagged `minEvaluationsOverridden: true`) without clearing `HEADCOUNT_UNKNOWN`, `EMPLOYMENT_DATES_MISSING`, or `EMPLOYEE_COVERAGE_INCOMPLETE` — plus **complete per-cycle employee coverage** (`EMPLOYEE_COVERAGE_INCOMPLETE`, PII-free counts only via `distinctEmployeesByCycle`), **zero unexplained mismatches**, **zero shadow errors (`errorCount === 0`)**, **compared-coverage `>= 95%` (`minComparedCoveragePct`, default `95`, `LOW_COMPARED_COVERAGE`)**, and **timeout rate strictly below `< 1.0%`** — all enforced in `buildShadowMismatchReport` (`src/lib/payroll/orchestrator.ts`) — plus recorded manual accountant sign-off. Invalid headcounts throwing `RangeError` are caught by `buildServerShadowMismatchReport` and returned as a blocked `INVALID_HEADCOUNT` report error state. Non-PH exit criteria are defined in [ADR 0002 Section 5](./0002-generic-fallback-payroll-engine.md).

## Consequences

- Adding `SG` or `US` payroll packs requires only implementing `CountryPayrollPack`, seeding a `statutory_rulesets` row, and registering the pack.
- Core payroll calculations become deterministic, auditable, and testable without live database access.
- Legacy PH payroll behavior remains provably unchanged across Phases 2–3, and rolling back to `LEGACY` at any point returns identical results.

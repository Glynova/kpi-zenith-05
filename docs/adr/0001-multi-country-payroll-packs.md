# ADR 0001: Multi-Country Payroll Country-Pack Architecture

> **Status: Draft, to be finalized in Phase 6**
> **See also:** [ADR 0002: Generic Fallback Payroll Engine (`GenericPack`)](./0002-generic-fallback-payroll-engine.md)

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
- **Oracle-ordered taxable subtraction shim:** Inside `PHPack`, `taxableDecimal` intentionally reproduces the legacy IEEE-754 float subtraction sequence (`grossDecimal - sssEeDecimal - phEeDecimal - pagIbigEeDecimal`) instead of subtracting integer minor units directly. At gross `66,835.10` (`factor = 0.5`), subtracting integer minor units feeds exact `64,610.1` into float tax math (`12,089.974999999999 → 12,089.97`), whereas the oracle float chain yields `64,610.100000000006` (`12,089.975000000002 → 12,089.98`, matching exact decimal `HALF_UP`). This shim must be retired deliberately alongside `HALF_UP_ORACLE` with accountant sign-off.
- Standalone exhaustive/multi-million sweeps outside CI run via `scripts/payroll-exhaustive-sweep.ts`.
- Deliberate fixing of the BIR Bracket 2 quirk, retiring the oracle-ordered subtraction shim, plus `SSS EC` / `WISP` and `13th-month pay`, remain separate future tasks requiring accountant sign-off.

### 7. Phase 3 Rollout Safeguards, Rollback & Exit Criteria

- **Feature flag & kill switch:** Per-tenant mode (`LEGACY` | `SHADOW` | `PACK`) lives in `business_settings.extra.payroll_engine_mode` (default `LEGACY`). Server-side `PAYROLL_ENGINE_MAX_MODE` is read dynamically **per request** (never cached at boot) as the emergency kill switch capping effective mode to `min(tenantMode, PAYROLL_ENGINE_MAX_MODE)`.
- **Dual-write & mode-aware read (rollback safety):** While any tenant operates in `SHADOW` or `PACK`, config writes **dual-write** both `public.payroll_profiles` and `business_settings.extra.staff_statutory_configs` JSON. Reads prefer `payroll_profiles` in `SHADOW`/`PACK` and prefer legacy JSON in `LEGACY`, guaranteeing instant rollback never reads stale config. Partial write failures in either direction are **never swallowed**: they emit a PII-free `DualWriteFailureEvent` (`[payroll:dual-write-failure]`, no names/emails/IDs/config payloads) and throw a typed `PayrollDualWriteError` identifying `succeededStore`, `failedStore`, and `reconcileRequired`. Drift is repaired explicitly via `reconcilePayrollDualWrite({ sourceStore })` (`payroll_profiles -> legacy_json` in `SHADOW`/`PACK`, `legacy_json -> payroll_profiles` in `LEGACY`). Retiring the legacy JSON mirror is a separate, explicit post-cutover step.
- **Shadow safety & telemetry:** `SHADOW` evaluation and mismatch logging are isolated behind error catching and a bounded timeout (`DEFAULT_SHADOW_TIMEOUT_MS = 250ms`) so failures or slow ruleset lookups cannot alter or delay the served legacy result. `SHADOW` performs zero DB writes other than optional telemetry logs. `logEvaluation` records PII-free per-evaluation outcomes (`compared_match`, `compared_mismatch`, `timeout`, `error`, `blocked`) so `buildShadowMismatchReport(entries, { evaluations })` counts `timeoutCount`, `errorCount`, `blockedCount`, and value/tag `totalMismatches` separately per tenant and reports `comparedCoveragePct` and `timeoutRatePct`.
- **Warning visibility:** `CROSS_BORDER`, `COUNTRY_INFERRED`, `LEGACY_COUNTRY_UNCONFIRMED` (`"payroll country unconfirmed"`), and `KNOWN_QUIRK_APPLIED` warnings surface on both the payroll run header and each affected payslip (UI row, email HTML/text, and printable HTML). `attachWarningsToPrintablePayslipsHtml` fails loudly (throws) if `<header class="slip-head">` anchor count changes or mismatches slip count.
- **`SHADOW -> PACK` exit rule:** A tenant may advance from `SHADOW` to `PACK` only after **at least 2 full pay cycles** in `SHADOW` with **zero unexplained mismatches**, **zero shadow errors (`errorCount === 0`)**, and **timeout rate strictly below the agreed threshold (proposed default: `< 1.0%`)**, with **compared-coverage percentage (`comparedCoveragePct`)** reported from `buildShadowMismatchReport(entries, { evaluations })`. Any explained mismatch must be investigated, documented, and signed off by an accountant before cutover.

## Consequences

- Adding `SG` or `US` payroll packs requires only implementing `CountryPayrollPack`, seeding a `statutory_rulesets` row, and registering the pack.
- Core payroll calculations become deterministic, auditable, and testable without live database access.
- Legacy PH payroll behavior remains provably unchanged across Phases 2–3, and rolling back to `LEGACY` at any point returns identical results.

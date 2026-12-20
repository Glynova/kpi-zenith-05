# ADR 0002: Generic Fallback Payroll Engine (`GenericPack`)

> **Status: Implemented in Phase 5 (Draft, to be finalized alongside ADR 0001 in Phase 6)**
> **Related:** [ADR 0001: Multi-Country Payroll Country-Pack Architecture](./0001-multi-country-payroll-packs.md)

## Context

Under ADR 0001, `AUTO` statutory payroll calculation is blocked (`UNSUPPORTED_COUNTRY_PACK`) for any legal entity whose payroll country does not have a dedicated built-in `CountryPayrollPack` (only `PHPack` exists today). Rather than prematurely building unrequested country packs, Phase 5 adds an owner/admin-configurable declarative fallback engine (`GenericPack`) backed by the same `statutory_rulesets` table, `PackRegistry`, orchestrator, `payslip_lines` snapshots, and warning pipeline.

## Decisions

### 1. Declarative Ruleset Schema (`GenericRulesetV1`)

- Stored in `public.statutory_rulesets` with `code = 'GENERIC'`, strictly scoped by `(business_id, legal_entity_id)`.
- Validated by strict Zod schema (`GenericRulesetV1Schema` `.strict()`): max **50 components**, max **25 brackets** per component, max **64 KB (`65,536` bytes)** serialized JSON payload (enforced in both Zod and PostgreSQL `CHECK`).
- Zero formula strings, `eval`, `Function()`, or executable expressions.
- Supported calculation methods: `flat`, `percent` (decimal string in `[0, 1]`), and `progressive_brackets` (strictly increasing `upTo`, optional final `upTo: null`, optional `fixed`).
- Evaluation order: `earning` → `employee_deduction` (default `reducesTaxableBase: true`) → `tax` and `employer_contribution`.
- Pure `BigInt` rational arithmetic with decimal **`HALF_UP`** rounding (ties away from zero), using per-currency minor-unit exponents from `src/lib/payroll/money.ts` (`JPY: 0`, `USD: 2`, `KWD: 3`). Never uses `HALF_UP_ORACLE` or floating-point math.

### 2. V1 `applies_if` Scope

- `GenericRulesetV1` supports **only** `min_base`, `max_base` (inclusive), and `pay_frequency` (`monthly | semi_monthly | bi_weekly | weekly`).
- Unknown condition keys — specifically `employment_type` and `tax_status` — are rejected by `.strict()` validation and reserved for a future V2 schema.
- Adding `employments.employment_type` (`NULL = unspecified`) is tracked separately in `roadmap.md`.

### 3. `statutory_rulesets.status` Lifecycle & Safety Guarantees

- Forward migration `supabase/migrations/20261220000400_generic_payroll_rulesets.sql` adds `status text CHECK (status IN ('draft','active','retired'))` and converts `is_active` to a stored generated column (`GENERATED ALWAYS AS (status = 'active') STORED`).
- `btree_gist` overlap exclusion constraint applies strictly `WHERE (status = 'active')`, allowing overlapping drafts while preventing conflicting active date ranges (preserving the global `PH_STATUTORY` row).
- Allowed transitions (enforced by `guard_statutory_ruleset_lifecycle`): `draft → active`, `active → retired`, `draft → DELETE`. `retired` is terminal. Direct authenticated `INSERT` must start in `'draft'`.
- Non-draft rows keep `data_json`, `effective_from`, `country_code`, `code`, `version`, `business_id`, and `legal_entity_id` immutable. Only closing an open `effective_to` (`NULL → date >= effective_from`) or retiring is permitted on an active row.
- Activating, retiring, or shortening `effective_to` across periods containing finalized `payslip_lines` (joined via `payroll.period_end`) is rejected. Deleting any non-draft row or any row referenced by `payslip_lines` (`ON DELETE RESTRICT`) is rejected.
- Explicit-column audit trigger `audit_statutory_rulesets_safe` logs lifecycle metadata and `payload_bytes` only — **never** `data_json`.

### 4. Real-Pack Precedence, RBAC & Warnings

- `GenericPack` is only considered when `resolvePack` returns `UNSUPPORTED_COUNTRY_PACK` for an identified legal entity with an active `GENERIC` ruleset. Built-in packs (e.g. `PH`) are never shadowed, and server functions reject creating/editing `GENERIC` rulesets for real-pack entities.
- Only `owner` and `admin` may view drafts or mutate rulesets (enforced in `src/lib/payroll-generic-rulesets.server.ts` and RLS; `accountant` write access is dropped).
- Every non-`OFF` `GenericPack` calculation emits `GENERIC_RULES_UNVERIFIED`: _"Admin-configured rules, not an official statutory table"_, propagated across Attendance, email HTML/plain text, and printable payslips.

### 5. Deferred Real Country Packs

- Implementing a second real country pack (`SG`, `US`, `MY`, etc.) is intentionally deferred until driven by customer demand.
- Both `PHPack` and `GenericPack` are verified by the shared contract suite `src/lib/payroll/packs/pack-contract.test.ts`.

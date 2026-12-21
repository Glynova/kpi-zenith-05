# Multi-Country Payroll Known Limitations & Doc/Code Mismatches

> **Status:** Active documentation (Phase 6)
> **Rule:** This document records verified gaps and mismatches transparently. Phase 6 is documentation-only — none of the code mismatches below were altered.

---

## 1. Unverified / Externally Pending Items

> **IMPORTANT — PH Statutory Seed Unverified:** The comment `"Seed global PH 2025/2026 statutory ruleset (verified unchanged for 2025 and 2026)"` at `supabase/migrations/20261220000100_multi_country_payroll_schema.sql:202` is **unverified, needs accountant sign-off**. The migration file has intentionally **not** been edited. Every parameter below must be independently verified and signed off by a Philippine accountant before any tenant moves to `PACK`.

1. **PH statutory parameters (all unverified, need accountant sign-off):**
   Exact values currently seeded in `supabase/migrations/20261220000100_multi_country_payroll_schema.sql` (lines 204–272), paired with the official issuance cited in the migration comments:

   | Agency / Component | Parameter | Seeded Value | Issuance Cited in Migration | Status |
   | --- | --- | --- | --- | --- |
   | **SSS** | Employee rate (`employeeRate`) | `0.05` (5%) | RA 11199 / SSS Circular No. 2024-006 | **Unverified** — needs accountant sign-off |
   | **SSS** | Employer rate (`employerRate`) | `0.10` (10%) | RA 11199 / SSS Circular No. 2024-006 | **Unverified** — needs accountant sign-off |
   | **SSS** | MSC floor / ceiling / step | `₱5,000` / `₱35,000` / `₱500` | RA 11199 / SSS Circular No. 2024-006 | **Unverified** — needs accountant sign-off |
   | **SSS** | EC & WISP/MPF | Deferred (`₱10` if MSC < `₱15,000`; `₱30` if >= `₱15,000`; WISP above `₱20,000`) | SSS Circular No. 2024-006 (notes only) | **Unverified / deferred** — needs accountant sign-off |
   | **PhilHealth** | Employee / employer rate | `0.025` (2.5%) / `0.025` (2.5%) (5.0% total) | RA 11223 | **Unverified** — needs accountant sign-off |
   | **PhilHealth** | Salary floor / ceiling | `₱10,000` / `₱100,000` | RA 11223 | **Unverified** — needs accountant sign-off |
   | **Pag-IBIG** | Low-income threshold | `₱1,500` | HDMF Circular No. 460 (effective Feb 2024) | **Unverified** — needs accountant sign-off |
   | **Pag-IBIG** | Employee rate (`<= ₱1,500` / `> ₱1,500`) | `0.01` (1%) / `0.02` (2%) | HDMF Circular No. 460 (effective Feb 2024) | **Unverified** — needs accountant sign-off |
   | **Pag-IBIG** | Employer rate / MFS ceiling | `0.02` (2%) / `₱10,000` | HDMF Circular No. 460 (effective Feb 2024) | **Unverified** — needs accountant sign-off |
   | **BIR WHT (semi-monthly)** | Exempt status & threshold | `["MWE"]`; `₱10,417` | RA 10963 / BIR RR No. 11-2018 | **Unverified** — needs accountant sign-off |
   | **BIR WHT Bracket 1** | `> ₱10,417` to `<= ₱16,666` | Base `₱0`, excess over `₱10,417`, rate `15%` | RA 10963 / BIR RR No. 11-2018 | **Unverified** — needs accountant sign-off |
   | **BIR WHT Bracket 2** | `> ₱16,666` to `<= ₱33,332` | Base `₱937.50`, excess over `₱16,667` *(quirk gap `16,666.01–16,666.99`)*, rate `20%` | RA 10963 / BIR RR No. 11-2018 | **Unverified** — needs accountant sign-off |
   | **BIR WHT Bracket 3** | `> ₱33,332` to `<= ₱83,332` | Base `₱4,270.70`, excess over `₱33,333`, rate `25%` | RA 10963 / BIR RR No. 11-2018 | **Unverified** — needs accountant sign-off |
   | **BIR WHT Bracket 4** | `> ₱83,332` to `<= ₱333,332` | Base `₱16,770.70`, excess over `₱83,333`, rate `30%` | RA 10963 / BIR RR No. 11-2018 | **Unverified** — needs accountant sign-off |
   | **BIR WHT Bracket 5** | `> ₱333,332` (`maxInclusive: null`) | Base `₱91,770.70`, excess over `₱333,333`, rate `35%` | RA 10963 / BIR RR No. 11-2018 | **Unverified** — needs accountant sign-off |
   | **Effective years** | `effectiveYears` | `[2025, 2026]` (`effective_from: 2025-01-01`, `effective_to: null`) | Seed comment only | **Unverified** — needs accountant sign-off |

2. **Nothing applied to a hosted database:**
   Migrations `20261220000100` through `20261220000500` and their `.down.sql` rollbacks have only been executed on local in-memory PostgreSQL (`@electric-sql/pglite`). Live staging/production behavior, extensions, and grants remain **unverified** on a hosted instance.

3. **RLS verified only with PGlite stubs:**
   Row-Level Security tests in `src/lib/payroll-backfill.test.ts`, `src/lib/payroll/generic-rulesets-db.test.ts`, `src/lib/payroll/phase5-acceptance.test.ts`, and `src/lib/payroll/shadow-headcount.test.ts` use PGlite with stubbed Supabase auth/helper functions (`auth.uid()`, `is_business_member`, `business_role`). Live Supabase Auth JWT claims and PostgREST behavior remain **unverified**.

4. **No UI component tests (`jsdom` / React Testing Library):**
   `EmployeeGovIdsSection` (`src/components/payroll/employee-gov-ids-section.tsx`, including the 30-second auto re-mask) and `GenericRulesetsPanel` (`src/components/payroll/generic-rulesets-panel.tsx`) do not have rendered component tests. Only contract/timer tests exist (`src/lib/payroll/phase4-contracts.test.ts:415`).

5. **No external backup / no persistent state outside `/app/applet`:**
   `/app/applet` is not a git repository (`git status` fails with `fatal: not a git repository`). No external backup exists from this environment; do not assume work here is backed up.

6. **No finalized-payslip correction or reversal workflow:**
   `payslip_lines` (`is_finalized = true`) and `payroll.is_legacy = true` rows are immutable by trigger and application guard (`isPayrollRowImmutable` in `src/lib/payroll/payslip-snapshot.ts:32`). There is **no** amendment, adjustment, or reversal workflow in the codebase today (tracked in `roadmap.md`).

7. **BIR Bracket 2 fractional gap & parity shim in `PHPack`:**
   - Taxable semi-monthly income `16,666.01–16,666.99` subtracts `16,667` to match legacy code (emits `KNOWN_QUIRK_APPLIED`).
   - `PHPack` (`src/lib/payroll/packs/ph-pack.ts:365-421`) retains an IEEE-754 float-ordered subtraction chain and `HALF_UP_ORACLE` rounding strictly for 0-centavo legacy parity.

8. **Salary columns not encrypted at rest:**
   Only `employee_government_ids` uses AES-256-GCM application encryption. Salary columns rely on database RLS and audit logs only.

9. **`GenericPack` V1 scope:**
   `applies_if` supports only `min_base`, `max_base`, and `pay_frequency`. `employments.employment_type` does not exist yet. Rulesets are customer-configured and unverified (`GENERIC_RULES_UNVERIFIED`).

10. **Unrelated pre-existing test failures:**
    Tracked in `docs/known-test-failures.md` (3 `node:test` files not collected by Vitest, `src/lib/new-user-flow.test.ts`, and `src/lib/schema-parity.test.ts`).

11. **Slow `payslip-snapshot` test suite (tracked for follow-up):**
    Listed in `roadmap.md` for future optimization.

12. **`shadow_evaluations` retention is unenforced (no automated scheduler):**
    `public.purge_expired_shadow_evaluations(p_retention_days)` exists in `supabase/migrations/20261220000500_shadow_evaluations.sql` (`service_role` only, default 180 days, minimum 90-day guard), but **nothing calls or schedules it yet** (no `pg_cron` job, edge function, or worker). Retention must be executed manually or wired to a scheduled job after hosted deployment.

13. **`shadow_evaluations` `legal_entity_id` scoping on write:**
    In `computePayrollBatchCore`, `business_id` is verified against `is_business_member` and `business_role`, and `resolveEmploymentIdBestEffort` filters `employments` by `(business_id, employee_id, legal_entity_id)`. However, if a caller supplies a valid UUID for `item.legalEntityId` belonging to a different tenant, the current single-column FK `legal_entity_id references public.legal_entities(id)` and insert path do not independently verify `legal_entities.business_id = business_id`. (Tracked honestly as a hardening follow-up — not altered during this audit.)

---

## 2. Doc/Code Mismatches Found During Phase 6 Audit

| Item | Document / Expectation | Actual Code Behavior | Phase 6 Action |
| --- | --- | --- | --- |
| `comparedCoveragePct >= 95%` & minimum evaluation count | Staging/rollout target expects `>= 95%` coverage and a minimum eval count | **Resolved:** `buildShadowMismatchReport` (`src/lib/payroll/orchestrator.ts`) now enforces `LOW_COMPARED_COVERAGE` (`minComparedCoveragePct`, default `95%`, suppressed for pure `no_legacy_baseline` tenants) and `INSUFFICIENT_EVALUATIONS` (`minEvaluations`, default `20`). | Implemented with unit tests in `orchestrator.test.ts` and `phase5-acceptance.test.ts`. |
| `PAYROLL_ENGINE_MAX_MODE` on generic simulator | Kill switch applies to payroll computation | Enforced per request in `computePayrollBatchCore` (`src/lib/payroll-orchestrator.server.ts:89`), **not** read in `simulateGenericRulesetCore` (`src/lib/payroll-generic-rulesets.server.ts:455`), which is confirmed `owner`/`admin`-only and performs zero writes to payroll tables. | Documented in `architecture-overview.md` and `operations-runbook.md`. |
| `roadmap.md` Phase 3 wording | Previously read `"dual-read / write-new-only payroll_profiles repository"` | `src/lib/payroll/profile-repository.ts` implements **dual-write** (`savePayrollProfile`, `bulkSavePayrollProfiles`, `dualWriteLegacyJsonConfigs`) with mode-aware reads (`SHADOW`/`PACK` prefer `payroll_profiles`, `LEGACY` prefers legacy JSON). | Corrected in `roadmap.md` (doc-only fix). |
| ADR 0001 status & Phase 5 additions | Previously marked `Draft`, omitted `no_legacy_baseline`, `GENERIC_RULES_UNVERIFIED`, and server-only `computePayrollBatchFn` | Implemented in Phases 3–5 (`orchestrator.ts`, `payroll-orchestrator.server.ts`, `payroll-orchestrator.functions.ts`). | Updated content and set status to **`Proposed`** pending user acceptance. |
| ADR 0002 status & limitations | Previously marked `Draft`, lacked a dedicated Limitations section | Implemented in Phase 5 (`generic-pack.ts`, `20261220000400_generic_payroll_rulesets.sql`). | Updated content, added Limitations, and set status to **`Proposed`** pending user acceptance. |
| `PH_STATUTORY` comment `"verified unchanged"` | Migration comment line 202 says `"verified unchanged for 2025 and 2026"` | Not independently verified against official government publications in this workspace. | Flagged with full parameter table above and in `docs/staging-checklist.md` as **unverified, needs accountant sign-off** (migration file untouched). |

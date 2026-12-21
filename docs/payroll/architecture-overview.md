# Multi-Country Payroll Architecture Overview

> **Status:** Active documentation (Phase 6)
> **Related ADRs:** [ADR 0001: Multi-Country Payroll Country-Pack Architecture](../adr/0001-multi-country-payroll-packs.md) · [ADR 0002: Generic Fallback Payroll Engine (`GenericPack`)](../adr/0002-generic-fallback-payroll-engine.md)

Every behavioral claim in this document is verified against the source files in this workspace. Anything not verified against a live hosted database or external regulatory publication is labeled **unverified**.

---

## 1. Data Model Hierarchy

The normalized multi-country payroll schema is defined in `supabase/migrations/20261220000100_multi_country_payroll_schema.sql` (extended by `20261220000300_payroll_role_alignment.sql` and `20261220000400_generic_payroll_rulesets.sql`):

```text
Tenant (business_id)
 └── Legal Entity (public.legal_entities)
      ├── country_code (nullable until confirmed by owner/admin)
      ├── currency_code / locale
      └── Statutory Rulesets (public.statutory_rulesets)
           ├── Global built-in rows (business_id IS NULL, legal_entity_id IS NULL, e.g. PH_STATUTORY)
           └── Tenant/entity Generic rows (code = 'GENERIC', scoped by business_id + legal_entity_id)
 └── Employment (public.employments)
      ├── Links employee to legal_entity_id
      ├── work_country (preferred country for pack resolution)
      └── tax_residency (compared against work_country for CROSS_BORDER warnings)
 └── Payroll Profile (public.payroll_profiles)
      ├── Statutory mode (OFF | AUTO | MANUAL), tax status, component flags, manual overrides
      ├── legacy_source (e.g. 'staff_statutory_configs' for migrated rows)
      └── Employee Government IDs (public.employee_government_ids — AES-256-GCM encrypted at rest)
 └── Payroll & Finalized Lines (public.payroll + public.payslip_lines)
      ├── payroll.is_legacy (protects historical rows)
      └── payslip_lines (integer minor units, currency_minor_unit, is_finalized immutability trigger)
```

> **Note:** `employments.employment_type` does not exist yet in the schema and is tracked as a deferred roadmap item.

---

## 2. Engine Modes & Server-Side Kill Switch

Mode parsing, precedence, and kill-switch resolution live in `src/lib/payroll/engine-flag.ts`.

| Mode | Behavior | Who receives pack output? |
| --- | --- | --- |
| `LEGACY` *(default)* | Runs legacy `computePhStatutoryDeductions` (`src/lib/payroll-statutory.ts`) only. Pack and `GenericPack` paths are never executed. | Nobody |
| `SHADOW` | Runs legacy **and** the pack engine (inside a bounded timeout, `DEFAULT_SHADOW_TIMEOUT_MS = 250ms`). Logs PII-free diffs/evaluations and **always** serves legacy output. | Nobody (legacy served) |
| `PACK` | Runs and serves the pack engine (`PHPack`, `GenericPack`, or future registered packs). | Tenant |

- **Per-tenant flag:** Stored in `business_settings.extra.payroll_engine_mode` and read server-side by `readTenantPayrollEngineModeFromExtra()` in `src/lib/payroll/engine-flag.ts`. Unset or invalid values default safely to `LEGACY`.
- **Global kill switch:** Environment variable `PAYROLL_ENGINE_MAX_MODE` (`LEGACY` | `SHADOW` | `PACK`). Read dynamically **on every request** (never cached at module load) by `readServerMaxPayrollEngineMode()` (`src/lib/payroll/engine-flag.ts:52`).
- **Effective mode:** `resolvePayrollEngineMode({ tenantMode, globalMaxMode })` computes `min(tenantMode, globalMaxMode)` using rank order `LEGACY (0) < SHADOW (1) < PACK (2)`.
- **Server boundary:** `src/routes/_authenticated/_shell/attendance.tsx` calls the authenticated server function `computePayrollBatchFn` (`src/lib/payroll-orchestrator.functions.ts`), which delegates to `computePayrollBatchCore` (`src/lib/payroll-orchestrator.server.ts`). That function:
  1. Verifies workspace membership via `is_business_member` RPC against the requested `businessId`.
  2. Verifies payroll role via `business_role` RPC using `canViewTimeHistoryAndPayslips` (`owner`, `admin`, `manager`, `hr`, `accountant` only; see `src/lib/permissions.ts`).
  3. Reads `business_settings.extra.payroll_engine_mode` from PostgreSQL (ignoring any client-supplied mode).
  4. Reads `PAYROLL_ENGINE_MAX_MODE` per request via `readServerMaxPayrollEngineMode()`.

> **Coverage gap (verified):** `PAYROLL_ENGINE_MAX_MODE` is enforced in `computePayrollBatchCore` (`src/lib/payroll-orchestrator.server.ts:89`), which covers `/attendance` payroll computation. It is **not** read by the admin preview simulator `simulateGenericRulesetCore` (`src/lib/payroll-generic-rulesets.server.ts:455`), which evaluates draft rulesets in memory without writing payroll rows.

---

## 3. Pack Resolution Order

Resolution runs in `PackRegistry.resolvePack` (`src/lib/payroll/registry.ts`) and `computeEmployeePayrollStatutory` (`src/lib/payroll/orchestrator.ts`):

1. **Country determination:**
   - Prefer `employment.work_country`.
   - If missing, fall back to `legal_entity.country_code` and emit `COUNTRY_INFERRED`.
   - If both `work_country` and `tax_residency` are present and differ, emit `CROSS_BORDER`.
2. **Legacy-compat exception (migrated PH profiles only):**
   - If `country_code` is unconfirmed (`null`) **and** `legacy_source === 'staff_statutory_configs'`, route to `PHPack` and emit `LEGACY_COUNTRY_UNCONFIRMED` (`"payroll country unconfirmed"`).
   - This exception ends as soon as an admin confirms the legal entity's country and never applies to newly created profiles.
3. **Real built-in pack match:**
   - Look up normalized ISO-3166-1 alpha-2 country code in `createDefaultPackRegistry()` (`src/lib/payroll/index.ts`). Today, the only built-in pack is `PHPack`.
   - Real packs **always** take precedence over `GENERIC` rulesets — even when a real pack has no active ruleset match for `period_end` (the call is blocked with `MISSING_RULESET`, never falling back to `GenericPack`).
4. **`GENERIC` fallback ruleset match:**
   - Only when `resolvePack` returns `UNSUPPORTED_COUNTRY_PACK` for an identified legal entity, query `StatutoryRulesetRepository.resolveRuleset` for `code = 'GENERIC'` scoped strictly to `(business_id, legal_entity_id)` with `status = 'active'` and inclusive `effective_from <= period_end <= effective_to`.
   - If found and valid under `GenericRulesetV1Schema` (`.strict()`), run `GenericPack` and emit `GENERIC_RULES_UNVERIFIED` for every non-`OFF` calculation.
5. **Fail-closed blocking:**
   - Otherwise return a blocked result with one of `BlockedReason` (`src/lib/payroll/types.ts:31`): `MISSING_COUNTRY`, `UNSUPPORTED_COUNTRY_PACK`, `MISSING_RULESET`, or `INVALID_CONFIGURATION`.

Ruleset selection in `StatutoryRulesetRepository.resolveRuleset` (`src/lib/payroll/ruleset-repository.ts`) uses inclusive `period_end` matching and strict precedence `legal_entity -> business -> global`. Malformed `data_json` fails loudly via each pack's Zod `parseRuleset`.

---

## 4. Request Sequence Diagram

```mermaid
sequenceDiagram
    actor User as Authorized User<br/>(owner/admin/manager/hr/accountant)
    participant UI as attendance.tsx
    participant Fn as computePayrollBatchFn<br/>(payroll-orchestrator.functions.ts)
    participant Core as computePayrollBatchCore<br/>(payroll-orchestrator.server.ts)
    participant DB as Supabase / PostgreSQL
    participant Orch as computeEmployeePayrollStatutory<br/>(orchestrator.ts)
    participant Reg as PackRegistry &<br/>RulesetRepository
    participant Pack as PHPack / GenericPack

    User->>UI: Load or compute payroll period
    UI->>Fn: Invoke with businessId & batch items
    Fn->>Core: Authenticated request (requireSupabaseAuth)
    Core->>DB: rpc(is_business_member) & rpc(business_role)
    DB-->>Core: Membership & role verified
    Core->>DB: SELECT extra FROM business_settings
    DB-->>Core: tenantEngineMode (default LEGACY)
    Note over Core: Read PAYROLL_ENGINE_MAX_MODE<br/>dynamically on every request
    Core->>Orch: Compute per employee with min(tenant, maxMode)
    alt effectiveMode == LEGACY
        Orch-->>Core: Legacy result (no pack / GenericPack path)
    else effectiveMode == SHADOW or PACK
        Orch->>Reg: resolvePack(work_country, tax_residency, legal_entity)
        Reg->>DB: resolveRuleset(period_end, entity -> business -> global)
        DB-->>Reg: Active ruleset (or NO_RULESET_MATCH)
        Reg-->>Orch: PHPack | GenericPack (if UNSUPPORTED) | blockedReason
        opt Pack resolved
            Orch->>Pack: parseRuleset + compute (integer minor units)
            Pack-->>Orch: StatutoryCalculationResult + warnings
        end
        opt effectiveMode == SHADOW
            Note over Orch: Run diffLegacyVsPack if PH non-Generic;<br/>else outcome = "no_legacy_baseline".<br/>Log PII-free telemetry; always serve legacy.
        end
        Orch-->>Core: OrchestratedPayrollResult + aggregated warnings
    end
    Core-->>Fn: ComputePayrollBatchResult
    Fn-->>UI: Results + warnings for run header & payslip views
```

---

## 5. Dual-Write & Mode-Aware Config Reads

Config persistence during migration lives in `src/lib/payroll/profile-repository.ts`:

- **Writes (dual-write):** `savePayrollProfile` and `bulkSavePayrollProfiles` write to **both** `public.payroll_profiles` and the legacy JSON mirror `business_settings.extra.staff_statutory_configs` (via `dualWriteLegacyJsonConfigs`).
- **Reads (mode-aware):** `loadBusinessPayrollContexts` and `mergeDualReadPayrollContexts` prefer `payroll_profiles` in `SHADOW`/`PACK` mode and prefer legacy JSON in `LEGACY` mode.
- **No silent partial failures:** If either store write fails, the repository emits a PII-free `DualWriteFailureEvent` (via `consoleDualWriteLogger`) and throws `PayrollDualWriteError` identifying `succeededStore`, `failedStore`, and `reconcileRequired`.
- **Explicit repair:** Drift after a partial failure is repaired using `reconcilePayrollDualWrite` (`payroll_profiles -> legacy_json` in `SHADOW`/`PACK`; `legacy_json -> payroll_profiles` in `LEGACY`).

> **Note:** Earlier roadmap text described Phase 3 as `"dual-read / write-new-only"`. The actual code implements **dual-write** with mode-aware reads (see [Known Limitations](./known-limitations.md)).

---

## 6. Warning Codes & Where They Surface

All warning codes are defined in `PayrollWarningCode` (`src/lib/payroll/types.ts:18-23`):

| Code | Trigger | Message / Meaning | Run Header | Payslip UI | Email (HTML/Text) | Printable HTML |
| --- | --- | --- | --- | --- | --- | --- |
| `COUNTRY_INFERRED` | `employment.work_country` is null; fell back to `legal_entity.country_code` | Country inferred from legal entity | Yes | Yes | Yes | Yes |
| `CROSS_BORDER` | `work_country` and `tax_residency` are both set and differ | Carries `{ workCountry, taxResidency }`; components declare `jurisdictionFor()` | Yes | Yes | Yes | Yes |
| `LEGACY_COUNTRY_UNCONFIRMED` | `legacy_source === 'staff_statutory_configs'` on an entity with `country_code IS NULL` | `"payroll country unconfirmed"` | Yes | Yes | Yes | Yes |
| `KNOWN_QUIRK_APPLIED` | `PHPack` hits BIR Bracket 2 gap (`16,666.01–16,666.99`) | Matches legacy offset quirk (`16,667`) pending accountant-approved fix | Yes | Yes | Yes | Yes |
| `GENERIC_RULES_UNVERIFIED` | Any non-`OFF` `GenericPack` calculation | `"Admin-configured rules, not an official statutory table"` | Yes | Yes | Yes | Yes |

- Email rendering: `buildGenericPayslipEmailHtml` and `buildGenericPayslipPlainText` in `src/lib/payroll/email-format.ts`.
- Print rendering: `attachWarningsToPrintablePayslipsHtml` in `src/lib/payroll/email-format.ts` (throws if `<header class="slip-head">` anchor count changes or mismatches the slip count).
- UI deep links: `PAYROLL_RULES_WARNING_LINK_CODES`, `shouldLinkWarningToPayrollRules`, and `buildPayrollRulesDeepLink` in `src/lib/payroll/ui-helpers.ts` route warnings to `/settings?tab=entities&entity=<id>#payroll-rules` when permitted.

---

## 7. Key Module Map

| Area | Files |
| --- | --- |
| Core types & contracts | `src/lib/payroll/types.ts`, `src/lib/payroll/money.ts`, `src/lib/payroll/index.ts` |
| Feature flag & kill switch | `src/lib/payroll/engine-flag.ts` |
| Registry & ruleset lookup | `src/lib/payroll/registry.ts`, `src/lib/payroll/ruleset-repository.ts` |
| Packs | `src/lib/payroll/packs/ph-pack.ts`, `src/lib/payroll/packs/ph-seed-loader.ts`, `src/lib/payroll/packs/generic-pack.ts` |
| Orchestrator & server boundary | `src/lib/payroll/orchestrator.ts`, `src/lib/payroll-orchestrator.server.ts`, `src/lib/payroll-orchestrator.functions.ts` |
| Dual-write & snapshots | `src/lib/payroll/profile-repository.ts`, `src/lib/payroll/payslip-snapshot.ts` |
| Templates, email & UI helpers | `src/lib/payroll/payslip-templates.ts`, `src/lib/payroll/email-format.ts`, `src/lib/payroll/ui-helpers.ts` |
| Generic rulesets admin | `src/lib/payroll-generic-rulesets.server.ts`, `src/lib/payroll-generic-rulesets.functions.ts`, `src/components/payroll/generic-rulesets-panel.tsx` |
| Gov IDs & encryption | `src/lib/payroll-crypto.server.ts`, `src/lib/payroll-gov-ids.server.ts`, `src/lib/payroll-gov-ids.functions.ts`, `src/components/payroll/employee-gov-ids-section.tsx` |
| Legal entity admin | `src/lib/payroll/legal-entity-service.ts`, `src/lib/payroll-legal-entities.server.ts`, `src/lib/payroll-legal-entities.functions.ts` |

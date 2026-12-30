# How to Add a Country Payroll Pack

> **Status:** Active documentation (Phase 6)
> **Related ADRs:** [ADR 0001](../adr/0001-multi-country-payroll-packs.md) · [ADR 0002](../adr/0002-generic-fallback-payroll-engine.md)

This guide defines the intake, implementation, and verification checklist for adding a dedicated built-in `CountryPayrollPack` (for example `SG`, `MY`, or `US`). All code samples below are documentation-only fenced blocks; do **not** create stub `.ts` files in `src/` until a real country pack is requested.

---

## 1. Step-by-Step Checklist

### 1. Intake & Statutory Sources
- Confirm customer demand for the target country (ISO-3166-1 alpha-2 code and ISO-4217 currency code).
- Document the exact official statutory source (law, circular, tax table edition, effective date range) for **every** rate, floor, ceiling, bracket, and exemption.
- If any parameter has not yet been externally verified against an official publication, label it explicitly as **`"unverified, needs accountant sign-off"`** in both the seed migration comments and the ruleset `sources` array.

### 2. Ruleset Schema & Zod Validation
- Define a strict Zod schema describing the JSON stored in `public.statutory_rulesets.data_json`.
- Validate all rates, bounds, currency code, `currencyMinorUnit`, and `selectionRule: "period_end"`.
- `parseRuleset(data: unknown)` must **throw loudly** on malformed or incomplete payloads — never coerce or fall back silently.
- Use decimal strings or validated finite numbers parsed once at the boundary into integer minor units (see `src/lib/payroll/money.ts`).

### 3. Forward Seed Migration & Rollback
- Author a **new forward migration** under `supabase/migrations/` (never edit an already-authored migration `100`–`400`).
- Insert the global ruleset row with `business_id = NULL`, `legal_entity_id = NULL`, `country_code = '<XX>'`, `code = '<XX>_STATUTORY'`, `status = 'draft'` or `'active'` per `20261220000400_generic_payroll_rulesets.sql`, `effective_from`, and `effective_to` (inclusive bounds).
- Provide a matching `.down.sql` rollback under `supabase/migrations/rollbacks/` that cleanly removes the seeded row (preserving unrelated tenants).

### 4. Implement `CountryPayrollPack`
Implement the contract in `src/lib/payroll/types.ts` (`CountryPayrollPack<TRuleset>`):
- Metadata: `countryCode`, `countryName`, optional compact `label`, `rulesetCode`, `currencyCode`, `version`.
- `parseRuleset(data: unknown): TRuleset`: validates `ruleset.data` with Zod.
- `compute(input, ruleset): StatutoryCalculationResult`:
  - Return zero lines and zero totals in `OFF` mode.
  - Use exact integer minor units (`Number.isSafeInteger`, `>= 0`).
  - Use exact decimal **`HALF_UP`** rounding (`roundRationalHalfUpToMinor` or BigInt rational helpers from `src/lib/payroll/money.ts`). **`HALF_UP_ORACLE` is PH-only** and must never be used in new packs.
  - Return `totalEmployeeStatutoryMinor` equal to the exact sum of `employee_deduction` + `tax` lines, and `totalEmployerStatutoryMinor` equal to the exact sum of `employer_contribution` lines.
  - Attach `PayrollWarning` entries when applicable (`COUNTRY_INFERRED`, `CROSS_BORDER`, `KNOWN_QUIRK_APPLIED`).
- `jurisdictionFor(componentCode): "work" | "residency"`: declare whether each component follows the work country or tax residency so cross-border runs label jurisdiction accurately.
- `employeeFields`: declare country-specific `PayrollEmployeeFieldDescriptor` entries (`idType`, `label`, optional `pattern`, `validationMessage`, `required`, `sensitive: true` for encrypted storage in `employee_government_ids`).
- `ui`: declare `PayrollPackUiMetadata` (`shortLabel`, `sectionTitle`, help texts, `taxStatusOptions`, `components` array of `PayrollComponentDescriptor`, and `payslipTemplateKey`).

### 5. Payslip Template & Reports
- Register a payslip template via `registerPayslipTemplate` in `src/lib/payroll/payslip-templates.ts` (or reuse `genericPayslipTemplate` if no jurisdiction-specific layout is required).
- Verify email rendering (`buildGenericPayslipEmailHtml` / `buildGenericPayslipPlainText` in `src/lib/payroll/email-format.ts`) and printable HTML warning attachment (`attachWarningsToPrintablePayslipsHtml`) display the pack's currency, minor unit exponent, labels, and warnings accurately.
- Confirm any country-specific statutory report exports neutralize formula-leading CSV text (per repository rules).

### 6. Registry Registration & Precedence
- Register the new pack instance in `createDefaultPackRegistry()` inside `src/lib/payroll/index.ts`.
- Once registered, the real pack automatically takes precedence over `GenericPack` for that country code — even when no active ruleset exists for a period (fail-closed `MISSING_RULESET`).

### 7. UI Strings & Roadmap
- Verify dialogs and settings consume `pack.ui` and `pack.employeeFields` dynamically rather than hardcoding country labels (`src/lib/payroll/ui-helpers.ts`).
- Update `roadmap.md` to record the new pack status and any deferred statutory components.

---

## 2. Test Requirements

Every new country pack must ship with:

1. **Shared pack-contract suite:** Add the pack to `CASES` in `src/lib/payroll/packs/pack-contract.test.ts`. That suite verifies:
   - Valid ISO `countryCode` (2 uppercase letters), `currencyCode` (3 uppercase letters), non-empty `rulesetCode` and `version`.
   - `parseRuleset` accepts valid seed data and throws loudly on malformed data.
   - `OFF` mode returns 0 lines and 0 totals.
   - `AUTO` mode is deterministic, produces safe non-negative integer minor units, and totals match summed lines.
2. **Hand-computed golden cases:** Independently calculate expected outputs by hand (or accountant spreadsheet) **before** running the code, and write the step-by-step arithmetic inside comments next to each test case.
3. **Boundary cases:** Test zero pay, minimum wage/floor, exact bracket edges, ceiling caps, negative/invalid input rejection, `MANUAL` overrides, `OFF` mode, and `period_end` transitions across ruleset versions.
4. **Currency & rounding tests:** Assert exponent handling (`JPY: 0`, `USD: 2`, `KWD: 3`, etc.) and exact decimal `HALF_UP` tie-breaking (away from zero). Never use `HALF_UP_ORACLE`.
5. **Property tests:** Seeded random inputs asserting determinism, non-negativity, `Number.isSafeInteger`, total == sum(lines), and monotonicity where the law requires it.
6. **Resolution tests:** Confirm the new pack cannot be shadowed by `GenericPack`, respects `work_country -> legal_entity.country_code` (`COUNTRY_INFERRED`), emits `CROSS_BORDER`, and blocks cleanly on `MISSING_RULESET`.
7. **PGlite migration tests:** Verify the forward migration, overlap exclusion constraint, immutability guards, and `.down.sql` rollback on real PostgreSQL via `@electric-sql/pglite`.
8. **Warning propagation tests:** Verify warnings surface in orchestrator output, email HTML/plain text, and printable HTML.

### Verification Strategy Without a Frozen Oracle
Unlike `PHPack` (which had a pre-refactor legacy implementation frozen in `src/lib/__oracle__/ph-oracle.frozen.ts`), new country packs have **no legacy oracle**. Instead, verify correctness via:
- Hand-computed golden cases with explicit arithmetic comments derived from the statutory text (or accountant worksheet).
- Independent accountant sign-off on representative sample payslips covering all brackets, exemptions, and pay frequencies.
- One side-by-side first pay period reconciled against the accountant's independent manual calculation before moving a tenant from `SHADOW` to `PACK` (see [Operations Runbook](./operations-runbook.md)).

---

## 3. Code Templates (Markdown Only — Copy When Building a Real Pack)

### Pack Skeleton

```ts
import { z } from "zod";
import { getCurrencyPolicy, parseDecimalToMinor, roundRationalHalfUpToMinor, sumMinor } from "../money";
import type {
  CountryPayrollPack,
  PayrollWarning,
  StatutoryCalculationInput,
  StatutoryCalculationResult,
  StatutoryLine,
  StatutoryRulesetRecord,
} from "../types";

export const ExampleRulesetSchema = z
  .object({
    currency: z.string().regex(/^[A-Z]{3}$/),
    currencyMinorUnit: z.number().int().min(0).max(4),
    selectionRule: z.literal("period_end"),
    // Replace with verified statutory parameters and mark any unverified ones explicitly.
    incomeTaxRate: z.string().regex(/^\d+(?:\.\d{1,10})?$/),
    sources: z.array(z.string()).min(1),
  })
  .strict();

export type ExampleRuleset = z.infer<typeof ExampleRulesetSchema>;

export class ExamplePack implements CountryPayrollPack<ExampleRuleset> {
  readonly countryCode = "XX";
  readonly countryName = "Example Country";
  readonly label = "XX";
  readonly rulesetCode = "XX_STATUTORY";
  readonly currencyCode = "USD";
  readonly version = "2026.1";

  readonly employeeFields = [
    {
      idType: "TAX_ID",
      label: "Tax Identification Number",
      sensitive: true,
    },
  ] as const;

  readonly ui = {
    shortLabel: "XX",
    sectionTitle: "Example statutory deductions",
    offModeHelpText: "Statutory deductions are disabled for this employee.",
    autoModeHelpText: "Calculated automatically using XX statutory rules.",
    manualModeHelpText: "Enter manual overrides for statutory amounts.",
    taxStatusOptions: [{ value: "Regular", label: "Regular" }],
    components: [
      {
        flagKey: "includeIncomeTax",
        manualKey: "manualIncomeTax",
        employeeLineCode: "INCOME_TAX",
        label: "Income Tax",
        isTax: true,
      },
    ],
    payslipTemplateKey: "GENERIC",
  } as const;

  parseRuleset(data: unknown): ExampleRuleset {
    return ExampleRulesetSchema.parse(data);
  }

  jurisdictionFor(componentCode: string): "work" | "residency" {
    return componentCode === "INCOME_TAX" ? "residency" : "work";
  }

  compute(
    input: StatutoryCalculationInput,
    ruleset: StatutoryRulesetRecord,
  ): StatutoryCalculationResult {
    const parsed = this.parseRuleset(ruleset.data);
    const currencyCode = input.currencyCode ?? parsed.currency;
    const policy = getCurrencyPolicy(currencyCode);
    const mode = input.config?.mode ?? "OFF";
    const warnings: PayrollWarning[] = [];

    if (mode === "OFF") {
      return {
        countryCode: this.countryCode,
        rulesetId: ruleset.id,
        rulesetCode: ruleset.code,
        rulesetVersion: ruleset.version,
        currencyCode: policy.code,
        currencyMinorUnit: policy.minorUnit,
        mode,
        taxStatus: input.config?.taxStatus ?? "Regular",
        lines: [],
        totalEmployeeStatutoryMinor: 0,
        totalEmployerStatutoryMinor: 0,
        activeTags: [],
        warnings,
      };
    }

    const grossMinor = parseDecimalToMinor(input.periodGrossPay, policy.minorUnit);
    // Replace with exact BigInt rational math + roundRationalHalfUpToMinor (never HALF_UP_ORACLE).
    const lines: StatutoryLine[] = [];
    void grossMinor;
    void roundRationalHalfUpToMinor;

    const totalEmployeeStatutoryMinor = sumMinor(
      lines
        .filter((l) => l.side === "employee_deduction" || l.side === "tax")
        .map((l) => l.amountMinor),
    );
    const totalEmployerStatutoryMinor = sumMinor(
      lines.filter((l) => l.side === "employer_contribution").map((l) => l.amountMinor),
    );

    return {
      countryCode: this.countryCode,
      rulesetId: ruleset.id,
      rulesetCode: ruleset.code,
      rulesetVersion: ruleset.version,
      currencyCode: policy.code,
      currencyMinorUnit: policy.minorUnit,
      mode,
      taxStatus: input.config?.taxStatus ?? "Regular",
      lines,
      totalEmployeeStatutoryMinor,
      totalEmployerStatutoryMinor,
      activeTags: [],
      warnings,
    };
  }
}
```

### Vitest Golden Test Template

```ts
import { describe, expect, it } from "vitest";
import type { StatutoryRulesetRecord } from "../types";
// import { ExamplePack } from "./example-pack";

describe("ExamplePack golden cases", () => {
  const sampleRuleset: StatutoryRulesetRecord = {
    id: "xx-2026-1",
    businessId: null,
    legalEntityId: null,
    countryCode: "XX",
    code: "XX_STATUTORY",
    version: "2026.1",
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    status: "active",
    data: {
      currency: "USD",
      currencyMinorUnit: 2,
      selectionRule: "period_end",
      incomeTaxRate: "0.10",
      sources: ["unverified, needs accountant sign-off"],
    },
  };

  it("case 1: hand-computed baseline", () => {
    // Arithmetic (hand-computed, NOT generated from code):
    // gross = 1000.00 (100000 minor units)
    // tax = 1000.00 * 0.10 = 100.00 (10000 minor units), decimal HALF_UP
    // totalEmployeeStatutoryMinor = 10000
    // totalEmployerStatutoryMinor = 0
    expect(sampleRuleset.status).toBe("active");
    // const pack = new ExamplePack();
    // const res = pack.compute(
    //   { periodGrossPay: "1000.00", periodFactor: 1, config: { mode: "AUTO" } },
    //   sampleRuleset,
    // );
    // expect(res.totalEmployeeStatutoryMinor).toBe(10000);
    // expect(res.totalEmployerStatutoryMinor).toBe(0);
  });
});
```

---

## 4. Definition of Done

Before merging a new country pack:
- [ ] All statutory sources documented or explicitly marked `"unverified, needs accountant sign-off"`.
- [ ] Pack passes `src/lib/payroll/packs/pack-contract.test.ts` and its own golden, boundary, rounding, property, resolution, and PGlite migration tests.
- [ ] Registered in `createDefaultPackRegistry()` (`src/lib/payroll/index.ts`) and payslip template registered if custom.
- [ ] New/changed files added to `docs/phase-manifest.sha256` and test suite added to `payroll:verify` in `package.json`.
- [ ] Fresh `npm run payroll:verify` passes with zero errors.
- [ ] Staging checklist (`docs/staging-checklist.md`) executed for the pack's migration and rollback.
- [ ] Accountant sign-off recorded before moving any tenant to `PACK`.

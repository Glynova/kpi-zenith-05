import { describe, expect, it } from "vitest";

import { createDefaultPackRegistry } from "./index";
import { PackRegistry } from "./registry";
import type { CountryPayrollPack } from "./types";
import {
  formatEntityCurrency,
  formatEntityMinor,
  GENERIC_TAX_STATUS_OPTIONS,
  getPackLabel,
  resolveStatutoryDialogMeta,
} from "./ui-helpers";

function createMockSgPack(): CountryPayrollPack {
  return {
    countryCode: "SG",
    countryName: "Singapore",
    label: "SG",
    version: "2026.1",
    currencyCode: "SGD",
    minorUnit: 2,
    ui: {
      shortLabel: "SG CPF",
      sectionTitle: "Singapore CPF Statutory Contributions",
      offModeHelpText: "CPF deductions are turned off for this employee.",
      autoModeHelpText: "Calculated automatically using 2026 Singapore CPF rates.",
      manualModeHelpText: "Enter exact employee CPF contribution amounts manually.",
      taxStatusOptions: [
        { value: "Citizen", label: "Citizen / PR (Year 3+)" },
        { value: "PR1", label: "PR (Year 1)" },
      ],
      components: [
        { key: "cpf_ee", label: "CPF Employee", fieldName: "cpfEmployee" },
        { key: "shg", label: "Self-Help Group", fieldName: "shg" },
      ],
    },
    employeeFields: [
      {
        idType: "NRIC",
        label: "NRIC / FIN",
        placeholder: "S1234567A",
        pattern: "^[STFGM]\\d{7}[A-Z]$",
        sensitive: true,
        required: false,
      },
    ],
    supportsPeriod: () => true,
    validateConfig: () => [],
    compute: () => ({ lines: [], warnings: [] }),
  };
}

describe("resolveStatutoryDialogMeta", () => {
  it("resolves Auto (PH) and PH metadata for a confirmed Philippines entity", () => {
    const registry = createDefaultPackRegistry();
    const meta = resolveStatutoryDialogMeta({
      registry,
      workCountry: "PH",
      legalEntityCountryCode: "PH",
    });

    expect(meta.autoDisabled).toBe(false);
    expect(meta.autoButtonLabel).toBe("Auto (PH)");
    expect(meta.resolvedCountryCode).toBe("PH");
    expect(meta.isLegacyUnconfirmedFallback).toBe(false);
    expect(meta.requiresCountryConfirmation).toBe(false);
    expect(meta.warnings).toHaveLength(0);

    const inferredMeta = resolveStatutoryDialogMeta({
      registry,
      legalEntityCountryCode: "PH",
    });
    expect(inferredMeta.warnings.some((w) => w.code === "COUNTRY_INFERRED")).toBe(true);
    expect(meta.employeeFields.map((f) => f.idType)).toEqual([
      "SSS",
      "PHILHEALTH",
      "PAGIBIG",
      "TIN",
    ]);
    expect(meta.components.length).toBeGreaterThanOrEqual(4);
    expect(meta.taxStatusOptions.length).toBeGreaterThanOrEqual(2);
  });

  it("disables Auto when legal entity country is missing (new profile, non-legacy source)", () => {
    const registry = createDefaultPackRegistry();
    const meta = resolveStatutoryDialogMeta({
      registry,
      legalEntityCountryCode: null,
      legacySource: null,
    });

    expect(meta.autoDisabled).toBe(true);
    expect(meta.autoButtonLabel).toBe("Auto (Unavailable)");
    expect(meta.autoButtonLabel).not.toContain("PH");
    expect(meta.blockedReason).toBe("MISSING_COUNTRY");
    expect(meta.requiresCountryConfirmation).toBe(true);
    expect(meta.isLegacyUnconfirmedFallback).toBe(false);
    expect(meta.autoDisabledReason).toMatch(/Settings → Legal entities/i);
    expect(meta.taxStatusOptions).toEqual(GENERIC_TAX_STATUS_OPTIONS);
    expect(meta.components).toEqual([]);
    expect(meta.employeeFields).toEqual([]);
  });

  it("disables Auto for an unsupported country code without falling back to PH", () => {
    const registry = createDefaultPackRegistry();
    const meta = resolveStatutoryDialogMeta({
      registry,
      legalEntityCountryCode: "XX",
      legacySource: "staff_statutory_configs",
    });

    expect(meta.autoDisabled).toBe(true);
    expect(meta.autoButtonLabel).toBe("Auto (Unavailable)");
    expect(meta.blockedReason).toBe("UNSUPPORTED_COUNTRY_PACK");
    expect(meta.requiresCountryConfirmation).toBe(false);
    expect(meta.sectionTitle).toBe("Statutory & Tax Deductions (XX)");
    expect(meta.autoDisabledReason).toContain("XX");
    expect(meta.isLegacyUnconfirmedFallback).toBe(false);
  });

  it("allows legacy PH fallback ONLY when legacySource === staff_statutory_configs and country is missing", () => {
    const registry = createDefaultPackRegistry();
    const meta = resolveStatutoryDialogMeta({
      registry,
      legalEntityCountryCode: null,
      legacySource: "staff_statutory_configs",
    });

    expect(meta.autoDisabled).toBe(false);
    expect(meta.autoButtonLabel).toBe("Auto (PH)");
    expect(meta.isLegacyUnconfirmedFallback).toBe(true);
    expect(meta.requiresCountryConfirmation).toBe(true);
    expect(meta.warnings.some((w) => w.code === "LEGACY_COUNTRY_UNCONFIRMED")).toBe(true);
  });

  it("drives labels, help text, tax statuses, components, and employeeFields from a registered custom pack", () => {
    const registry = new PackRegistry();
    registry.register(createMockSgPack());

    const meta = resolveStatutoryDialogMeta({
      registry,
      workCountry: "SG",
      legalEntityCountryCode: "SG",
    });

    expect(getPackLabel(meta.pack!)).toBe("SG CPF");
    expect(meta.autoDisabled).toBe(false);
    expect(meta.autoButtonLabel).toBe("Auto (SG CPF)");
    expect(meta.sectionTitle).toBe("Singapore CPF Statutory Contributions");
    expect(meta.offModeHelpText).toBe("CPF deductions are turned off for this employee.");
    expect(meta.autoModeHelpText).toBe("Calculated automatically using 2026 Singapore CPF rates.");
    expect(meta.manualModeHelpText).toBe("Enter exact employee CPF contribution amounts manually.");
    expect(meta.taxStatusOptions.map((t) => t.value)).toEqual(["Citizen", "PR1"]);
    expect(meta.components.map((c) => c.key)).toEqual(["cpf_ee", "shg"]);
    expect(meta.employeeFields.map((f) => f.idType)).toEqual(["NRIC"]);
  });

  it("flags CROSS_BORDER warning when work country and residency differ", () => {
    const registry = createDefaultPackRegistry();
    const meta = resolveStatutoryDialogMeta({
      registry,
      workCountry: "PH",
      taxResidency: "SG",
      legalEntityCountryCode: "PH",
    });

    expect(meta.warnings.some((w) => w.code === "CROSS_BORDER")).toBe(true);
  });

  it("uses sanitized business setup fallbackCountryCode when entity country is unset, rejecting XX", () => {
    const registry = createDefaultPackRegistry();
    const withSetupCountry = resolveStatutoryDialogMeta({
      registry,
      legalEntityCountryCode: null,
      fallbackCountryCode: "ph",
      legacySource: null,
    });
    expect(withSetupCountry.autoDisabled).toBe(false);
    expect(withSetupCountry.autoButtonLabel).toBe("Auto (PH)");
    expect(withSetupCountry.resolvedCountryCode).toBe("PH");
    expect(withSetupCountry.requiresCountryConfirmation).toBe(false);

    // Explicit legal entity country always wins over business setup fallback
    const explicitWins = resolveStatutoryDialogMeta({
      registry,
      legalEntityCountryCode: "SG",
      fallbackCountryCode: "PH",
      legacySource: null,
    });
    expect(explicitWins.resolvedCountryCode).toBe("SG");

    // Generic XX sentinel never bypasses country confirmation
    const xxFallback = resolveStatutoryDialogMeta({
      registry,
      legalEntityCountryCode: null,
      fallbackCountryCode: "XX",
      legacySource: null,
    });
    expect(xxFallback.autoDisabled).toBe(true);
    expect(xxFallback.blockedReason).toBe("MISSING_COUNTRY");
    expect(xxFallback.requiresCountryConfirmation).toBe(true);
  });
});

describe("entity currency and locale formatting", () => {
  it("formats 0-decimal (JPY), 2-decimal (PHP/USD), and 3-decimal (KWD) currencies properly", () => {
    const jpy = formatEntityCurrency(12345, "JPY", "PHP", "ja-JP");
    expect(jpy).toMatch(/12,345/);
    expect(jpy).not.toMatch(/\.00/);

    const php = formatEntityCurrency(1234.5, "PHP", "USD", "en-PH");
    expect(php).toMatch(/1,234\.50/);

    const kwd = formatEntityCurrency(12.345, "KWD", "USD", "en-KW");
    expect(kwd).toMatch(/12\.345/);

    const jpyMinor = formatEntityMinor(12345, "JPY", "PHP", "ja-JP");
    expect(jpyMinor).toMatch(/12,345/);

    const usdMinor = formatEntityMinor(123456, "USD", "PHP", "en-US");
    expect(usdMinor).toMatch(/1,234\.56/);

    const kwdMinor = formatEntityMinor(12345, "KWD", "USD", "en-KW");
    expect(kwdMinor).toMatch(/12\.345/);
  });

  it("falls back to business currency when entity currency is unset", () => {
    const formatted = formatEntityCurrency(500, null, "USD", "en-US");
    expect(formatted).toMatch(/500\.00/);
    expect(formatted).toContain("$");
  });
});

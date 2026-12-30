import { getCountryPack } from "./packs";
import type { BusinessTaxCode, BusinessTaxProfile, TaxOverride } from "./types";

export type TaxValidationResult = {
  valid: boolean;
  errors: string[];
  fieldErrors: Record<string, string>;
  warnings: string[];
  requiresConfirmation: boolean;
  confirmationPrompt?: string;
};

const PH_TIN_REGEX = /^\d{3}-?\d{3}-?\d{3}(-?\d{3,5})?$/;
const PH_BRANCH_REGEX = /^\d{3}$/;

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Config-aware guardrails enforcing legal, CAS, and country-pack integrity before saving:
 * - Required fields per country pack with field-keyed inline errors
 * - PH TIN format check & 3-digit branch code
 * - SG UEN + GST registration number required when GST-registered
 * - US EIN, Home state, and at least one permit when Collecting sales tax
 * - Other country jurisdiction, VAT/GST number when Registered, and valid rate table (0-100)
 * - Effective date cannot be in the past or fall inside a closed accounting period
 */
export function validateTaxProfileSave(
  next: BusinessTaxProfile,
  prev?: BusinessTaxProfile | null,
  latestClosedPeriodEnd?: string | null,
  todayIso: string = getTodayIsoDate(),
): TaxValidationResult {
  const fieldErrors: Record<string, string> = {};
  const warnings: string[] = [];
  const pack = getCountryPack(next.countryCode);

  const setErr = (key: string, msg: string) => {
    if (!fieldErrors[key]) fieldErrors[key] = msg;
  };

  if (!next.legalEntityName?.trim()) {
    setErr("legalEntityName", "Legal entity name is required.");
  }

  if (!next.registeredAddress?.trim()) {
    setErr("registeredAddress", "Registered business address is required.");
  }

  if (!next.statusEffectiveFrom) {
    setErr("statusEffectiveFrom", "Effective date is required.");
  } else if (next.statusEffectiveFrom < todayIso) {
    setErr("statusEffectiveFrom", "Effective date cannot be in the past.");
  } else if (latestClosedPeriodEnd && next.statusEffectiveFrom <= latestClosedPeriodEnd) {
    setErr(
      "statusEffectiveFrom",
      `Effective date cannot fall within or before closed accounting period ending ${latestClosedPeriodEnd}.`,
    );
  }

  if (!next.numberSeriesConfig?.salesInvoicePrefix?.trim()) {
    setErr("numberSeriesConfig.salesInvoicePrefix", "Sales prefix is required.");
  }

  if (pack.invoiceTitleMode === "text" && !next.invoiceTemplateConfig?.title?.trim()) {
    setErr("invoiceTemplateConfig.title", "Printed invoice title is required.");
  }

  if (pack.countryCode === "PH") {
    const tinTrimmed = (next.tin ?? "").trim();
    if (!tinTrimmed) {
      setErr("tin", "TIN is required (for example, 123-456-789).");
    } else if (!PH_TIN_REGEX.test(tinTrimmed)) {
      setErr("tin", "TIN must be 9 or 12 digits (for example, 123-456-789 or 123-456-789-000).");
    }

    const branchTrimmed = (next.tinBranchCode ?? "").trim();
    if (!PH_BRANCH_REGEX.test(branchTrimmed)) {
      setErr("tinBranchCode", "Branch code must be exactly 3 digits (for example, 000).");
    }

    if (next.eisConfig?.enabled && !next.eisConfig.hasPtiPermit) {
      setErr(
        "eisConfig",
        "Cannot enable live BIR EIS queue without a Permit to Issue (PTI) Electronic Invoice.",
      );
    }

    if (next.eisConfig?.hasPtiPermit && !next.eisConfig.ptiNumber?.trim()) {
      setErr("eisConfig.ptiNumber", "PTI number is required when Permit to Issue is enabled.");
    }

    const inv = next.invoiceTemplateConfig;
    if (
      inv?.posPtuDateIssued &&
      inv?.posPtuValidUntil &&
      inv.posPtuValidUntil < inv.posPtuDateIssued
    ) {
      setErr(
        "invoiceTemplateConfig.posPtuValidUntil",
        "PTU Valid Until date cannot be earlier than Date Issued.",
      );
    }
    if (
      inv?.posAccreditationDateIssued &&
      inv?.posAccreditationValidUntil &&
      inv.posAccreditationValidUntil < inv.posAccreditationDateIssued
    ) {
      setErr(
        "invoiceTemplateConfig.posAccreditationValidUntil",
        "Accreditation Valid Until date cannot be earlier than Date Issued.",
      );
    }
  } else if (pack.countryCode === "SG") {
    const uen = next.sg?.uen?.trim() ?? "";
    if (!uen) {
      setErr("sg.uen", "UEN is required for Singapore businesses.");
    }
    if (next.taxStatus === "gst_registered") {
      const gstNo = next.sg?.gstRegistrationNumber?.trim() ?? "";
      if (!gstNo) {
        setErr(
          "sg.gstRegistrationNumber",
          "GST registration number is required when GST-registered.",
        );
      }
    }
  } else if (pack.countryCode === "US") {
    const ein = next.us?.ein?.trim() ?? "";
    if (!ein) {
      setErr("us.ein", "EIN is required for United States businesses.");
    }
    const homeState = next.us?.homeState?.trim() ?? "";
    if (!homeState) {
      setErr("us.homeState", "Home state is required (2-letter state code, e.g. CA).");
    }
    if (next.taxStatus === "sales_tax_registered") {
      const permits = next.us?.permits ?? [];
      if (permits.length === 0) {
        setErr(
          "us.permits",
          "Add at least one sales tax permit when Collecting sales tax is selected.",
        );
      } else {
        const incomplete = permits.some(
          (p) => !p.state?.trim() || !p.permitNumber?.trim() || !p.effectiveDate?.trim(),
        );
        if (incomplete) {
          setErr(
            "us.permits",
            "Every sales tax permit requires a state, permit number, and effective date.",
          );
        }
      }
    }
  } else {
    // Other country (generic VAT/GST)
    const jurisdiction = next.other?.jurisdictionName?.trim() ?? "";
    if (!jurisdiction) {
      setErr("other.jurisdictionName", "Jurisdiction name is required.");
    }
    if (next.taxStatus === "vat_registered") {
      const vatNo = next.other?.vatGstNumber?.trim() ?? "";
      if (vatNo.length < 3) {
        setErr(
          "other.vatGstNumber",
          "VAT/GST number is required when Registered (at least 3 characters).",
        );
      }
    }
    const rt = next.other?.rateTable;
    if (rt) {
      for (const key of ["standard", "reduced", "zero", "exempt"] as const) {
        const val = Number(rt[key]);
        if (!Number.isFinite(val) || val < 0 || val > 100) {
          setErr("other.rateTable", "All rates in the rate table must be between 0% and 100%.");
          break;
        }
      }
    }
  }

  let requiresConfirmation = false;
  let confirmationPrompt: string | undefined;

  if (prev) {
    const materialChange =
      prev.taxStatus !== next.taxStatus ||
      prev.regimeId !== next.regimeId ||
      prev.priceIncludesTax !== next.priceIncludesTax ||
      prev.roundingMode !== next.roundingMode ||
      prev.countryCode !== next.countryCode;
    if (materialChange) {
      requiresConfirmation = true;
      confirmationPrompt = `This affects all new invoices dated on or after ${next.statusEffectiveFrom}. Existing posted invoices remain unchanged.`;
      warnings.push(confirmationPrompt);
    }
  }

  const errors = Object.values(fieldErrors);

  return {
    valid: errors.length === 0,
    errors,
    fieldErrors,
    warnings,
    requiresConfirmation,
    confirmationPrompt,
  };
}

export function validateBusinessTaxCodeSave(
  code: Partial<BusinessTaxCode>,
  existing?: BusinessTaxCode | null,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (existing?.presetRuleId && code.customRate != null) {
    errors.push("Country preset tax codes are locked. Create a custom tax code instead.");
  }
  if (!code.code?.trim()) errors.push("Tax code is required.");
  if (!code.name?.trim()) errors.push("Tax code description is required.");
  const rate = Number(code.customRate ?? code.rate ?? 0);
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    errors.push("Tax rate must be between 0% and 100%.");
  }
  if (code.validFrom && code.validTo && code.validTo < code.validFrom) {
    errors.push("End date cannot be earlier than effective start date.");
  }
  return { valid: errors.length === 0, errors };
}

export function validateTaxOverrideSave(override: Partial<TaxOverride>): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!override.targetType) errors.push("Override target type is required.");
  if (!override.targetId?.trim()) errors.push("Select an item, category, or customer target.");
  if (!override.taxCodeId?.trim()) errors.push("Select a replacement tax code.");
  if (!override.reason || override.reason.trim().length < 3) {
    errors.push("A reason is mandatory for every tax override.");
  }
  if (override.validFrom && override.validTo && override.validTo < override.validFrom) {
    errors.push("Valid-to date cannot precede valid-from date.");
  }
  if (
    override.targetType === "customer" &&
    override.exemptionCertificateExpiry &&
    override.validFrom &&
    override.exemptionCertificateExpiry < override.validFrom
  ) {
    errors.push("Customer exemption certificate is already expired as of the effective date.");
  }
  return { valid: errors.length === 0, errors };
}

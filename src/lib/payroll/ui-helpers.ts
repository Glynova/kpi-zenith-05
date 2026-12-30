import { sanitizeIsoCountryCode } from "@/lib/payroll-entity-autosync";

import { formatPayslipCurrencyLocale, formatPayslipMinorLocale } from "./email-format";
import { PackRegistry, resolvePack } from "./registry";
import type {
  BlockedReason,
  CountryPayrollPack,
  PayrollComponentDescriptor,
  PayrollEmployeeFieldDescriptor,
  PayrollTaxStatusOption,
  PayrollWarning,
} from "./types";

export const LEGAL_ENTITY_ADMIN_ROLES: ReadonlySet<string> = new Set(["owner", "admin"]);

export function canConfirmPayrollCountry(role?: string | null): boolean {
  return LEGAL_ENTITY_ADMIN_ROLES.has(
    String(role ?? "")
      .trim()
      .toLowerCase(),
  );
}

export const PAYROLL_RULES_WARNING_LINK_CODES: ReadonlySet<string> = new Set([
  "GENERIC_RULES_UNVERIFIED",
  "MISSING_RULESET",
  "UNSUPPORTED_COUNTRY_PACK",
]);

export function buildPayrollRulesDeepLink(entityId?: string | null): string {
  const cleanId = String(entityId ?? "").trim();
  if (!cleanId) return "/settings?tab=entities#payroll-rules";
  return `/settings?tab=entities&entity=${encodeURIComponent(cleanId)}#payroll-rules`;
}

export function shouldLinkWarningToPayrollRules(code?: string | null): boolean {
  return PAYROLL_RULES_WARNING_LINK_CODES.has(String(code ?? "").trim());
}

export type PayrollRulesSectionVisibility =
  "unconfirmed" | "built_in_pack" | "admin_builder" | "read_only_summary";

export function resolvePayrollRulesSectionVisibility(params: {
  countryCode?: string | null;
  hasRealPack: boolean;
  role?: string | null;
}): PayrollRulesSectionVisibility {
  const code = String(params.countryCode ?? "").trim();
  if (!code) return "unconfirmed";
  if (params.hasRealPack) return "built_in_pack";
  return canConfirmPayrollCountry(params.role) ? "admin_builder" : "read_only_summary";
}

export const GENERIC_TAX_STATUS_OPTIONS: readonly PayrollTaxStatusOption[] = [
  { value: "Regular", label: "Regular" },
  { value: "Exempt", label: "Exempt" },
];

export interface ResolvedStatutoryDialogMeta {
  pack: CountryPayrollPack | null;
  packLabel: string | null;
  resolvedCountryCode: string | null;
  autoButtonLabel: string;
  autoDisabled: boolean;
  autoDisabledReason: string | null;
  blockedReason: BlockedReason | null;
  requiresCountryConfirmation: boolean;
  isLegacyUnconfirmedFallback: boolean;
  sectionTitle: string;
  offModeHelpText: string;
  autoModeHelpText: string;
  manualModeHelpText: string;
  taxStatusOptions: readonly PayrollTaxStatusOption[];
  components: readonly PayrollComponentDescriptor[];
  employeeFields: readonly PayrollEmployeeFieldDescriptor[];
  warnings: PayrollWarning[];
}

export function getPackLabel(pack: CountryPayrollPack): string {
  return pack.ui?.shortLabel?.trim() || pack.label?.trim() || pack.countryCode;
}

/**
 * Resolves all labels, toggle enablement, help text, tax status choices, and editable
 * statutory components for the pay/deduction dialog purely from the active country pack.
 * Never hardcodes "Auto (PH)" for missing or unsupported countries.
 */
export function resolveStatutoryDialogMeta(params: {
  registry: PackRegistry;
  workCountry?: string | null;
  taxResidency?: string | null;
  legalEntityCountryCode?: string | null;
  fallbackCountryCode?: string | null;
  legacySource?: string | null;
}): ResolvedStatutoryDialogMeta {
  const effectiveEntityCountry =
    params.legalEntityCountryCode || sanitizeIsoCountryCode(params.fallbackCountryCode);
  const resolution = resolvePack(params.registry, {
    workCountry: params.workCountry,
    taxResidency: params.taxResidency,
    legalEntityCountryCode: effectiveEntityCountry,
  });

  const warnings: PayrollWarning[] = [...resolution.warnings];
  let activePack = resolution.pack;
  let resolvedCountryCode = resolution.resolvedCountryCode;
  let blockedReason: BlockedReason | null = resolution.blockedReason ?? null;
  let isLegacyUnconfirmedFallback = false;

  // Strictly mirrors Phase 3 legacy-compat rule: only migrated staff_statutory_configs
  // rows on an unconfirmed-country entity may display/use PH fallback with an explicit warning.
  if (
    !activePack &&
    blockedReason === "MISSING_COUNTRY" &&
    params.legacySource === "staff_statutory_configs"
  ) {
    const phPack = params.registry.get("PH");
    if (phPack) {
      activePack = phPack;
      resolvedCountryCode = "PH";
      blockedReason = null;
      isLegacyUnconfirmedFallback = true;
      warnings.push({
        code: "LEGACY_COUNTRY_UNCONFIRMED",
        message:
          "payroll country unconfirmed — using Philippine statutory rules for this legacy-migrated profile until an admin confirms the legal entity's country.",
      });
    }
  }

  if (!activePack) {
    const autoDisabledReason =
      blockedReason === "UNSUPPORTED_COUNTRY_PACK" && resolvedCountryCode
        ? `No statutory country pack is available for ${resolvedCountryCode} yet. Use Manual mode to enter exact amounts, or Off to disable automatic deductions.`
        : "Confirm this legal entity's payroll country in Settings → Legal entities to enable automatic statutory calculation.";

    return {
      pack: null,
      packLabel: null,
      resolvedCountryCode,
      autoButtonLabel: "Auto (Unavailable)",
      autoDisabled: true,
      autoDisabledReason,
      blockedReason: blockedReason ?? "MISSING_COUNTRY",
      requiresCountryConfirmation: blockedReason === "MISSING_COUNTRY",
      isLegacyUnconfirmedFallback: false,
      sectionTitle: resolvedCountryCode
        ? `Statutory & Tax Deductions (${resolvedCountryCode})`
        : "Statutory & Tax Deductions",
      offModeHelpText:
        "Automatic statutory deductions are disabled for this employee. Choose Manual to enter exact amounts, or confirm the employing legal entity's payroll country in Settings → Legal entities.",
      autoModeHelpText: autoDisabledReason,
      manualModeHelpText:
        "Enter exact employee deduction amounts manually. Automatic country-pack rules are currently unavailable.",
      taxStatusOptions: GENERIC_TAX_STATUS_OPTIONS,
      components: [],
      employeeFields: [],
      warnings,
    };
  }

  const packLabel = getPackLabel(activePack);
  const ui = activePack.ui;

  return {
    pack: activePack,
    packLabel,
    resolvedCountryCode,
    autoButtonLabel: `Auto (${packLabel})`,
    autoDisabled: false,
    autoDisabledReason: null,
    blockedReason: null,
    requiresCountryConfirmation: isLegacyUnconfirmedFallback,
    isLegacyUnconfirmedFallback,
    sectionTitle: ui?.sectionTitle ?? `${activePack.countryName} Statutory & Tax Deductions`,
    offModeHelpText:
      ui?.offModeHelpText ??
      `Automatic statutory deductions are disabled for this employee. Switch to Auto (${packLabel}) to calculate using ${activePack.countryName} rules, or Manual to enter exact amounts.`,
    autoModeHelpText:
      ui?.autoModeHelpText ??
      `Calculated automatically using the active ${activePack.countryName} (${activePack.version}) statutory ruleset.`,
    manualModeHelpText:
      ui?.manualModeHelpText ??
      `Manual mode uses the exact amounts entered below for ${activePack.countryName} statutory deductions.`,
    taxStatusOptions: ui?.taxStatusOptions ?? GENERIC_TAX_STATUS_OPTIONS,
    components: ui?.components ?? [],
    employeeFields: activePack.employeeFields ?? [],
    warnings,
  };
}

/**
 * Formats a decimal amount using the employing legal entity's currency and locale,
 * falling back to business currency only when entity currency is unset.
 */
export function formatEntityCurrency(
  amount: number,
  entityCurrency?: string | null,
  businessCurrency?: string | null,
  entityLocale?: string | null,
): string {
  const currency = (entityCurrency || businessCurrency || "USD").trim().toUpperCase();
  return formatPayslipCurrencyLocale(amount, currency, entityLocale ?? null);
}

/**
 * Formats an integer minor-unit amount using the employing legal entity's currency and locale.
 */
export function formatEntityMinor(
  amountMinor: number,
  entityCurrency?: string | null,
  businessCurrency?: string | null,
  entityLocale?: string | null,
): string {
  const currency = (entityCurrency || businessCurrency || "USD").trim().toUpperCase();
  return formatPayslipMinorLocale(amountMinor, currency, entityLocale ?? null);
}

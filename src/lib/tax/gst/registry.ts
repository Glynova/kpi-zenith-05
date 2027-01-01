import { australiaGstModule } from "./localizations/australia";
import { bangladeshGstModule } from "./localizations/bangladesh";
import { canadaGstModule } from "./localizations/canada";
import { indiaGstModule } from "./localizations/india";
import { newZealandGstModule } from "./localizations/new-zealand";
import { nonGstGuardrailModules } from "./localizations/non-gst-guardrails";
import { pakistanGstModule } from "./localizations/pakistan";
import { singaporeGstModule } from "./localizations/singapore";
import type {
  CountryRegimeDefinition,
  GstLocalizationModule,
  SupplyClassification,
  SupplyType,
  TaxRateVersion,
} from "./types";

const moduleMap = new Map<string, GstLocalizationModule>();

/** Registers or overrides a country tax localization module without modifying core engine code. */
export function registerTaxModule(mod: GstLocalizationModule): void {
  const code = mod.definition.countryCode.trim().toUpperCase();
  moduleMap.set(code, mod);
}

// Register all 7 full GST/indirect-tax localization modules
registerTaxModule(australiaGstModule);
registerTaxModule(canadaGstModule);
registerTaxModule(indiaGstModule);
registerTaxModule(newZealandGstModule);
registerTaxModule(singaporeGstModule);
registerTaxModule(pakistanGstModule);
registerTaxModule(bangladeshGstModule);

// Register 5 non-GST guardrail modules (UK, PH, AE, SA, MY)
for (const guardrail of nonGstGuardrailModules) {
  registerTaxModule(guardrail);
}

export function getTaxModule(countryCode: string): GstLocalizationModule | undefined {
  return moduleMap.get(countryCode.trim().toUpperCase());
}

export function listTaxModules(): GstLocalizationModule[] {
  return Array.from(moduleMap.values());
}

export function listTaxRegimes(): CountryRegimeDefinition[] {
  return listTaxModules().map((m) => m.definition);
}

export function listGstModules(): GstLocalizationModule[] {
  return listTaxModules().filter((m) => m.definition.isGstPrimary);
}

export function listNonGstGuardrailModules(): GstLocalizationModule[] {
  return listTaxModules().filter((m) => !m.definition.isGstPrimary);
}

export function isGstJurisdiction(countryCode: string): boolean {
  return getTaxModule(countryCode)?.definition.isGstPrimary ?? false;
}

export function listSeedRateVersions(countryCode?: string): TaxRateVersion[] {
  if (countryCode) {
    return getTaxModule(countryCode)?.definition.seedRates ?? [];
  }
  return listTaxModules().flatMap((m) => m.definition.seedRates);
}

function isDateInRange(date: string, from: string, to: string | null): boolean {
  if (date < from) return false;
  if (to !== null && date > to) return false;
  return true;
}

/**
 * Resolves the best effective approved TaxRateVersion for a given country,
 * jurisdiction, supply type, classification, transaction scope, and document date.
 * Never activates `draft`, `pending_review`, or `rejected` rate versions.
 */
export function getEffectiveRateVersion(params: {
  countryCode: string;
  jurisdictionCode: string;
  supplyType: SupplyType;
  classification: SupplyClassification;
  transactionScope?: "intra_state" | "inter_state" | "import" | "export";
  documentDate: string;
  customVersions?: TaxRateVersion[];
}): TaxRateVersion | null {
  const country = params.countryCode.trim().toUpperCase();
  const jurisdiction = params.jurisdictionCode.trim().toUpperCase();
  const pool = [...(params.customVersions ?? []), ...listSeedRateVersions(country)];

  const candidates = pool.filter((r) => {
    if (r.countryCode.toUpperCase() !== country) return false;
    // Allow historical `superseded` rates when querying their historical date window.
    if (r.approvalStatus !== "approved" && r.approvalStatus !== "superseded") return false;
    if (!isDateInRange(params.documentDate, r.effectiveFrom, r.effectiveTo)) return false;

    const rJur = r.jurisdictionCode.toUpperCase();
    const jurisdictionMatches = rJur === jurisdiction || rJur === country;
    if (!jurisdictionMatches) return false;

    const supplyMatches = r.supplyType === "all" || r.supplyType === params.supplyType;
    if (!supplyMatches) return false;

    if (r.classification !== params.classification) return false;

    if (r.transactionScope && r.transactionScope !== "all") {
      if (params.transactionScope && r.transactionScope !== params.transactionScope) {
        return false;
      }
    }

    return true;
  });

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    // 1. Exact jurisdiction over country-level fallback
    const aExactJur = a.jurisdictionCode.toUpperCase() === jurisdiction ? 1 : 0;
    const bExactJur = b.jurisdictionCode.toUpperCase() === jurisdiction ? 1 : 0;
    if (aExactJur !== bExactJur) return bExactJur - aExactJur;

    // 2. Exact supplyType over "all"
    const aExactSupply = a.supplyType === params.supplyType ? 1 : 0;
    const bExactSupply = b.supplyType === params.supplyType ? 1 : 0;
    if (aExactSupply !== bExactSupply) return bExactSupply - aExactSupply;

    // 3. Exact transactionScope over "all"/undefined
    const aExactScope = a.transactionScope && a.transactionScope !== "all" ? 1 : 0;
    const bExactScope = b.transactionScope && b.transactionScope !== "all" ? 1 : 0;
    if (aExactScope !== bExactScope) return bExactScope - aExactScope;

    // 4. Approved over superseded
    const aApproved = a.approvalStatus === "approved" ? 1 : 0;
    const bApproved = b.approvalStatus === "approved" ? 1 : 0;
    if (aApproved !== bApproved) return bApproved - aApproved;

    // 5. Latest effectiveFrom, then highest version
    if (a.effectiveFrom !== b.effectiveFrom) return b.effectiveFrom.localeCompare(a.effectiveFrom);
    return b.version - a.version;
  });

  return candidates[0] ?? null;
}

/** Validates a registration identifier (ABN, BN, QST, GSTIN, IRD, UEN, STRN, BIN, etc.). */
export function validateRegistrationIdentifier(
  countryCode: string,
  identifierKey: string,
  value: string,
): { valid: boolean; message?: string } {
  const mod = getTaxModule(countryCode);
  if (!mod) return { valid: false, message: `Unsupported country code: ${countryCode}` };

  const spec = mod.definition.registrationIdentifiers.find((r) => r.key === identifierKey);
  if (!spec) {
    return { valid: false, message: `Unknown identifier "${identifierKey}" for ${countryCode}` };
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return {
      valid: !spec.requiredForRegistered,
      message: spec.requiredForRegistered ? `${spec.label} is required.` : undefined,
    };
  }

  if (!spec.pattern) return { valid: true };
  const regex = new RegExp(spec.pattern);
  if (!regex.test(trimmed)) {
    return {
      valid: false,
      message: `Invalid ${spec.label} format. Expected: ${spec.patternHint ?? spec.placeholder}.`,
    };
  }
  return { valid: true };
}

import type {
  CountryPayrollPack,
  PackResolutionContext,
  PackResolutionResult,
  PayrollWarning,
} from "./types";

function normalizeCountryCode(raw?: string | null): string | null {
  const code = String(raw ?? "")
    .trim()
    .toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : null;
}

/**
 * Registry of country payroll statutory packs.
 * Naming mirrors `src/lib/tax/packs.ts` (`countryCode`, `countryName`, `currencyCode`, `version`).
 */
export class PackRegistry {
  private readonly packs = new Map<string, CountryPayrollPack>();

  constructor(initialPacks: readonly CountryPayrollPack[] = []) {
    for (const pack of initialPacks) {
      this.register(pack);
    }
  }

  register(pack: CountryPayrollPack): this {
    const code = normalizeCountryCode(pack.countryCode);
    if (!code) {
      throw new RangeError(`Invalid ISO-3166-1 alpha-2 countryCode: "${pack.countryCode}"`);
    }
    this.packs.set(code, pack);
    return this;
  }

  get(countryCode?: string | null): CountryPayrollPack | null {
    const code = normalizeCountryCode(countryCode);
    if (!code) return null;
    return this.packs.get(code) ?? null;
  }

  has(countryCode?: string | null): boolean {
    return this.get(countryCode) !== null;
  }

  list(): CountryPayrollPack[] {
    return [...this.packs.values()];
  }
}

/**
 * Resolves the statutory country pack for an employment / legal entity pair.
 *
 * Rules:
 * 1. Prefer `workCountry` when present.
 * 2. Fall back to `legalEntityCountryCode` and emit `COUNTRY_INFERRED` warning.
 * 3. Emit `CROSS_BORDER` warning when both `workCountry` and `taxResidency` are set and differ.
 * 4. If no country can be determined, return `{ pack: null, blockedReason: "MISSING_COUNTRY" }`.
 * 5. If no pack is registered for the resolved country, return
 *    `{ pack: null, blockedReason: "UNSUPPORTED_COUNTRY_PACK" }`.
 *
 * NOTE: Phase 2 NEVER silently defaults missing countries to PH. The legacy-compat
 * rule for migrated `legacy_source = 'staff_statutory_configs'` profiles belongs
 * strictly in Phase 3 engine orchestration (see ADR 0001).
 */
export function resolvePack(
  registry: PackRegistry,
  context: PackResolutionContext,
): PackResolutionResult {
  const workCountry = normalizeCountryCode(context.workCountry);
  const entityCountry = normalizeCountryCode(context.legalEntityCountryCode);
  const taxResidency = normalizeCountryCode(context.taxResidency);

  const warnings: PayrollWarning[] = [];
  let resolvedCountryCode: string | null = workCountry;

  if (!resolvedCountryCode && entityCountry) {
    resolvedCountryCode = entityCountry;
    warnings.push({
      code: "COUNTRY_INFERRED",
      message: `Work country is unset; inferred ${entityCountry} from employing legal entity.`,
      details: {
        inferredCountry: entityCountry,
        source: "legal_entity",
      },
    });
  }

  if (workCountry && taxResidency && workCountry !== taxResidency) {
    warnings.push({
      code: "CROSS_BORDER",
      message: `Work country (${workCountry}) differs from tax residency (${taxResidency}); review treaty and withholding obligations.`,
      details: {
        workCountry,
        taxResidency,
      },
    });
  }

  if (!resolvedCountryCode) {
    return {
      pack: null,
      resolvedCountryCode: null,
      warnings,
      blockedReason: "MISSING_COUNTRY",
    };
  }

  const pack = registry.get(resolvedCountryCode);
  if (!pack) {
    return {
      pack: null,
      resolvedCountryCode,
      warnings,
      blockedReason: "UNSUPPORTED_COUNTRY_PACK",
    };
  }

  return {
    pack,
    resolvedCountryCode,
    warnings,
  };
}

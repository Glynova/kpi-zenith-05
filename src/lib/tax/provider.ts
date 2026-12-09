import { buildTaxPostingArtifacts, calculateTax, determineTax } from "./engine";
import type {
  CountryCode,
  TaxCalculationContext,
  TaxCalculationLineInput,
  TaxCalculationResult,
  TaxDeterminationLine,
  TaxPostingArtifacts,
  TaxProvider,
} from "./types";

/**
 * Default data-driven TaxProvider using Daraven's Country Packs,
 * Business Tax Profiles, and 5-layer Overrides.
 */
export class BuiltInCountryPackTaxProvider implements TaxProvider {
  readonly id = "built_in_country_pack";
  readonly name = "Daraven Data-Driven Tax Engine";

  supportsCountry(_countryCode: CountryCode): boolean {
    return true;
  }

  determineTax(
    ctx: TaxCalculationContext,
    lines: TaxCalculationLineInput[],
  ): TaxDeterminationLine[] {
    return determineTax(ctx, lines);
  }

  calculateTax(ctx: TaxCalculationContext, lines: TaxCalculationLineInput[]): TaxCalculationResult {
    return calculateTax(ctx, lines);
  }

  postTax(ctx: TaxCalculationContext, calculation: TaxCalculationResult): TaxPostingArtifacts {
    return buildTaxPostingArtifacts(ctx, calculation);
  }
}

const providerRegistry = new Map<string, TaxProvider>();
const defaultProvider = new BuiltInCountryPackTaxProvider();

export function registerTaxProvider(countryCode: CountryCode, provider: TaxProvider) {
  providerRegistry.set(countryCode.toUpperCase(), provider);
}

export function unregisterTaxProvider(countryCode: CountryCode) {
  providerRegistry.delete(countryCode.toUpperCase());
}

export function getTaxProviderForCountry(countryCode: CountryCode): TaxProvider {
  const custom = providerRegistry.get(countryCode.toUpperCase());
  if (custom && custom.supportsCountry(countryCode)) return custom;
  return defaultProvider;
}

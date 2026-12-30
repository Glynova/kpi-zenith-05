import { beforeEach, describe, expect, it } from "vitest";
import {
  getAllCountryOptions,
  getAllCurrencyOptions,
  getAllTimezoneOptions,
  getCountryEntry,
  getCurrencySymbol,
  resolvePackCountryCode,
} from "./locale-catalog";
import {
  clearLocalPreviewTaxStorage,
  completeLocalPreviewOnboardingSetup,
  getCurrencySymbolForCode,
  loadLocalPreviewShop,
  loadLocalTaxWorkspace,
  saveLocalTaxProfile,
} from "./tax/local-fallback";
import { computeMonthlyTaxSummary, formatTaxCurrency } from "./tax/reporting";

describe("Global locale catalog & setup defaults", () => {
  beforeEach(() => {
    clearLocalPreviewTaxStorage();
  });

  it("provides global country options mapped to built-in or generic XX packs without hardcoding PH", () => {
    const countries = getAllCountryOptions();
    expect(countries.length).toBeGreaterThan(200);

    expect(resolvePackCountryCode("PH")).toBe("PH");
    expect(resolvePackCountryCode("SG")).toBe("SG");
    expect(resolvePackCountryCode("US")).toBe("US");
    expect(resolvePackCountryCode("GB")).toBe("XX");
    expect(resolvePackCountryCode("JP")).toBe("XX");

    const uk = getCountryEntry("GB");
    expect(uk).not.toBeNull();
    expect(uk?.packCountryCode).toBe("XX");
    expect(uk?.defaultCurrency).toBe("GBP");
    expect(uk?.defaultTimezone).toBe("Europe/London");

    const jp = getCountryEntry("JP");
    expect(jp).not.toBeNull();
    expect(jp?.packCountryCode).toBe("XX");
    expect(jp?.defaultCurrency).toBe("JPY");
    expect(jp?.defaultTimezone).toBe("Asia/Tokyo");
  });

  it("provides all currencies and timezones and never defaults unknown currencies to peso", () => {
    const currencies = getAllCurrencyOptions();
    const timezones = getAllTimezoneOptions();

    expect(currencies.length).toBeGreaterThan(100);
    expect(currencies.some((c) => c.code === "GBP")).toBe(true);
    expect(currencies.some((c) => c.code === "JPY")).toBe(true);
    expect(currencies.some((c) => c.code === "EUR")).toBe(true);
    expect(currencies.some((c) => c.code === "AED")).toBe(true);

    expect(timezones.length).toBeGreaterThan(100);
    expect(timezones.some((tz) => tz.id === "Europe/London")).toBe(true);
    expect(timezones.some((tz) => tz.id === "America/Los_Angeles")).toBe(true);
    expect(timezones.some((tz) => tz.id === "Asia/Tokyo")).toBe(true);
    expect(timezones.some((tz) => tz.id === "UTC")).toBe(true);

    expect(getCurrencySymbol("GBP")).toBe("£");
    expect(getCurrencySymbol("EUR")).toBe("€");
    expect(getCurrencySymbol("JPY")).toBe("¥");
    expect(getCurrencySymbol("SGD")).toBe("S$");
    expect(getCurrencySymbol("USD")).toBe("$");
    expect(getCurrencySymbol("PHP")).toBe("₱");
    expect(getCurrencySymbol("ZZZ")).toBe("ZZZ");
    expect(getCurrencySymbolForCode("GBP")).toBe("£");
    expect(formatTaxCurrency(1250, "GBP")).toBe("£1,250.00");
    expect(formatTaxCurrency(1250, "CHF")).toBe("CHF 1,250.00");
  });

  it("saves chosen non-PH country, tax rule, currency, and timezone as account defaults and preserves them", () => {
    const ukSetup = completeLocalPreviewOnboardingSetup({
      businessType: "Store or shop",
      shopName: "Camden Roasters Ltd",
      country: "GB",
      countryName: "United Kingdom",
      packCountryCode: "XX",
      taxStatus: "vat_registered",
      currencyCode: "GBP",
      timezone: "Europe/London",
      city: "London",
      createNew: true,
    });

    const shop = loadLocalPreviewShop();
    expect(shop.businessId).toBe(ukSetup.businessId);
    expect(shop.countryIso).toBe("GB");
    expect(shop.countryCode).toBe("XX");
    expect(shop.taxStatus).toBe("vat_registered");
    expect(shop.currencyCode).toBe("GBP");
    expect(shop.timezone).toBe("Europe/London");
    expect(shop.vatRegistered).toBe(false);
    expect(shop.sales).toEqual([]);

    const ws = loadLocalTaxWorkspace(ukSetup.businessId);
    expect(ws.profile.countryCode).toBe("XX");
    expect(ws.profile.taxStatus).toBe("vat_registered");
    expect(ws.profile.other?.jurisdictionName).toBe("United Kingdom");
    const activePack = ws.countryPacks.find((p) => p.countryCode === "XX");
    expect(activePack?.currencyCode).toBe("GBP");
    expect(activePack?.timezone).toBe("Europe/London");

    // Subsequent tax profile update keeps GBP & Europe/London instead of overwriting with XX defaults
    saveLocalTaxProfile(
      {
        ...ws.profile,
        other: {
          ...ws.profile.other!,
          vatGstNumber: "GB123456789",
        },
      },
      ws.profile,
      "owner@camden.uk",
    );
    const updatedShop = loadLocalPreviewShop();
    expect(updatedShop.currencyCode).toBe("GBP");
    expect(updatedShop.timezone).toBe("Europe/London");

    const summary = computeMonthlyTaxSummary({
      invoices: [],
      month: "2026-12",
      activeProfile: ws.profile,
      currencyCodeOverride: activePack?.currencyCode,
    });
    expect(summary.currencyCode).toBe("GBP");
  });

  it("supports custom currency and timezone overrides on built-in country packs", () => {
    const usSetup = completeLocalPreviewOnboardingSetup({
      businessType: "Online seller",
      shopName: "Pacific Goods LLC",
      country: "US",
      countryName: "United States",
      packCountryCode: "US",
      taxStatus: "sales_tax_registered",
      currencyCode: "CAD",
      timezone: "America/Los_Angeles",
      city: "Seattle",
      createNew: true,
    });

    const shop = loadLocalPreviewShop();
    expect(shop.countryIso).toBe("US");
    expect(shop.countryCode).toBe("US");
    expect(shop.taxStatus).toBe("sales_tax_registered");
    expect(shop.currencyCode).toBe("CAD");
    expect(shop.timezone).toBe("America/Los_Angeles");

    const ws = loadLocalTaxWorkspace(usSetup.businessId);
    const activePack = ws.countryPacks.find((p) => p.countryCode === "US");
    expect(activePack?.currencyCode).toBe("CAD");
    expect(activePack?.timezone).toBe("America/Los_Angeles");
  });
});

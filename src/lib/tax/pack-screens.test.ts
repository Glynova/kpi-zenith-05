import { describe, expect, it } from "vitest";
import {
  bookReportToCsv,
  bookReportToJson,
  bookReportToPrintableHtml,
  buildBookReport,
} from "./books";
import { generateCasDocumentationPack } from "./cas-docs";
import { buildTaxPostingArtifacts, calculateTax } from "./engine";
import {
  clearLocalPreviewTaxStorage,
  loadLocalTaxWorkspace,
  persistLocalPostedTaxArtifacts,
  saveLocalTaxProfile,
} from "./local-fallback";
import {
  buildPackTaxCodesForProfile,
  createDefaultBusinessTaxProfile,
  getCountryPack,
  resolveCountryPackVariant,
  SEEDED_REGIMES,
  SEEDED_RULES,
  SEEDED_WITHHOLDING_CATEGORIES,
} from "./packs";
import {
  aggregateSnapshotsToInvoices,
  analyzeSalesJournalProblems,
  computeMonthlyTaxSummary,
  formatRunningInvoiceNumber,
  formatTaxCurrency,
  resolveStatusChangeBanner,
} from "./reporting";
import type {
  BusinessTaxProfile,
  DocumentTaxSnapshot,
  TaxCalculationContext,
  TaxCalculationLineInput,
} from "./types";

describe("bookReportToCsv formula safety", () => {
  it("neutralizes untrusted text without converting negative numbers to text", () => {
    const csv = bookReportToCsv({
      key: "sales_journal",
      title: "Security check",
      columns: ["Customer", "Amount"],
      rows: [{ Customer: "=1+1", Amount: -2.5 }],
      totals: { Amount: -2.5 },
    });
    expect(csv).toContain('"\'=1+1",-2.50');
    expect(csv).toContain('"Totals",-2.50');
  });
});

function makeContext(
  profile: BusinessTaxProfile,
  documentDate = "2026-06-15",
  overrides: Partial<TaxCalculationContext> = {},
): TaxCalculationContext {
  const pack = getCountryPack(profile.countryCode);
  return {
    businessId: profile.businessId,
    documentType: "pos_sale",
    documentDate,
    scope: "sales",
    profile,
    countryPack: pack,
    regimes: SEEDED_REGIMES,
    rules: SEEDED_RULES,
    withholdingCategories: SEEDED_WITHHOLDING_CATEGORIES,
    businessTaxCodes: buildPackTaxCodesForProfile(profile, [], SEEDED_RULES, SEEDED_REGIMES),
    overrides: [],
    customerName: "Sample Customer",
    ...overrides,
  };
}

function buildSnapshots(
  profile: BusinessTaxProfile,
  documentId: string,
  documentNumber: string,
  documentDate: string,
  lines: TaxCalculationLineInput[],
  ctxOverrides: Partial<TaxCalculationContext> = {},
): DocumentTaxSnapshot[] {
  const ctx = makeContext(profile, documentDate, {
    documentId,
    documentNumber,
    ...ctxOverrides,
  });
  const res = calculateTax(ctx, lines);
  const artifacts = buildTaxPostingArtifacts(ctx, res);
  return artifacts.snapshots.map((s, idx) => ({
    ...s,
    id: `${documentId}-snap-${idx}`,
    computedAt: `${documentDate}T10:00:00.000Z`,
    isVoided: false,
  }));
}

describe("Pack-driven Receipts Hub, Tax Summary, and Sales Journal", () => {
  it("Check 1: Singapore pack hides BIR, RELIEF, CAS, EIS, and Senior/PWD items across Hub & outputs", () => {
    const sgProfile = createDefaultBusinessTaxProfile("b-sg", {
      countryCode: "SG",
      taxStatus: "gst_registered",
      legalEntityName: "Lion City Roasters Pte Ltd",
      registeredAddress: "100 Robinson Rd, Singapore",
      sg: {
        uen: "201912345A",
        gstRegistrationNumber: "M90123456X",
        invoiceNow: {
          providerName: "Storecove",
          peppolId: "0195:201912345A",
          startDate: "2026-01-01",
          status: "active",
        },
      },
    });

    const variant = resolveCountryPackVariant("SG", "gst_registered", sgProfile);
    expect(variant.hub.subtitleTemplate).toBe(
      "Daily close, tax summary and records for Singapore.",
    );
    expect(variant.hub.showSeniorPwdLog).toBe(false);
    expect(variant.hub.rightColumnTitle).toBe("GST filing and InvoiceNow");

    const tileTitles = variant.hub.rightTiles.map((t) => t.title);
    expect(tileTitles).toEqual([
      "Books of accounts",
      "GST return data",
      "InvoiceNow queue",
      "IRAS Audit File (IAF) export",
      "Records pack",
    ]);

    const visibleUiText = [
      variant.statusLabel,
      variant.hub.subtitleTemplate,
      variant.hub.leftColumnTitle,
      variant.hub.taxSummaryTileSubtitle,
      variant.hub.rightColumnTitle,
      variant.hub.accountantSummaryDescription,
      ...variant.hub.rightTiles.flatMap((t) => [t.title, t.subtitle]),
      ...Object.values(variant.hub.subViews).flatMap((v) => [v.title, v.subtitle]),
      variant.summary.subtitle,
      ...variant.summary.rows.map((r) => r.label),
      variant.salesJournal.title,
      variant.salesJournal.subtitle,
      ...variant.salesJournal.columns.map((c) => c.label),
    ].join(" | ");
    expect(visibleUiText).not.toMatch(/\bBIR\b|RELIEF|\bEIS\b|\bCAS\b|Senior and PWD/i);

    const report = buildBookReport("sales_journal", {
      sales: [],
      purchases: [],
      expenses: [],
      journals: [],
      profile: sgProfile,
      frozenInvoices: [],
    });
    const printHtml = bookReportToPrintableHtml(report, sgProfile);
    expect(printHtml).toContain("UEN 201912345A");
    expect(printHtml).not.toMatch(/\bBIR\b|RELIEF|\bEIS\b/);
  });

  it("Check 2: PH Non-VAT hides VATable sales, 12% VAT, RELIEF; 8% income tax option hides Percentage tax 3% and computes 0% PT", () => {
    const phNonVat = createDefaultBusinessTaxProfile("b-ph-nv", {
      countryCode: "PH",
      taxStatus: "non_vat",
      tin: "123-456-789",
      tinBranchCode: "000",
      legalEntityName: "Manila Kape",
      registeredAddress: "Makati City",
      statusEffectiveFrom: "2026-01-01",
      eightPercentIncomeTaxOption: false,
    });

    const variant3 = resolveCountryPackVariant("PH", "non_vat", phNonVat);
    expect(variant3.hub.rightColumnTitle).toBe("CAS books and BIR EIS");
    expect(variant3.hub.rightTiles.some((t) => t.targetView === "relief")).toBe(false);

    const snaps3 = buildSnapshots(phNonVat, "s-nv-1", "SI-000001", "2026-06-10", [
      { lineId: "l1", description: "Cold Brew", quantity: 1, unitPrice: 390 },
    ]);
    const invoices3 = aggregateSnapshotsToInvoices({
      snapshots: snaps3,
      activeProfile: phNonVat,
    });
    const summary3 = computeMonthlyTaxSummary({
      invoices: invoices3,
      month: "2026-06",
      activeProfile: phNonVat,
    });

    const labels3 = summary3.rows.map((r) => r.label);
    expect(labels3).toEqual([
      "Gross sales",
      "Percentage tax 3% (estimate)",
      "Senior and PWD sales included",
    ]);
    expect(labels3.some((l) => /VATable|12% VAT/i.test(l))).toBe(false);
    expect(summary3.rows.find((r) => r.key === "grossSales")?.amount).toBe(390);
    expect(summary3.rows.find((r) => r.key === "percentageTax3")?.amount).toBe(11.7);

    // Enable 8% income tax option
    const phEightPct: BusinessTaxProfile = {
      ...phNonVat,
      eightPercentIncomeTaxOption: true,
    };
    const snaps8 = buildSnapshots(phEightPct, "s-nv-8", "SI-000002", "2026-06-11", [
      { lineId: "l1", description: "Cold Brew", quantity: 1, unitPrice: 390 },
    ]);
    expect(snaps8[0].taxCode).toBe("NVEX");
    expect(snaps8[0].taxAmount).toBe(0);

    const invoices8 = aggregateSnapshotsToInvoices({
      snapshots: snaps8,
      activeProfile: phEightPct,
    });
    const summary8 = computeMonthlyTaxSummary({
      invoices: invoices8,
      month: "2026-06",
      activeProfile: phEightPct,
    });
    expect(summary8.rows.map((r) => r.label)).toEqual([
      "Gross sales",
      "Senior and PWD sales included",
    ]);

    const variant8 = resolveCountryPackVariant("PH", "non_vat", phEightPct);
    expect(variant8.salesJournal.columns.some((c) => c.label === "Percentage tax 3%")).toBe(false);

    const sj8 = buildBookReport("sales_journal", {
      sales: [],
      purchases: [],
      expenses: [],
      journals: [],
      profile: phEightPct,
      frozenInvoices: invoices8,
    });
    expect(sj8.columns).not.toContain("Percentage tax 3%");
    expect(bookReportToCsv(sj8)).not.toContain("Percentage tax 3%");
    expect(bookReportToPrintableHtml(sj8, phEightPct)).not.toContain("Percentage tax 3%");
  });

  it("Check 3: 390.00 sample sale produces exact pack figures for PH VAT, SG, US, and Other country", () => {
    // PH VAT: 331.00 inclusive 12% VAT + 59.00 VAT-exempt = 295.54 vatable + 35.46 VAT + 59.00 exempt
    const phVat = createDefaultBusinessTaxProfile("b-ph", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "111-222-333",
      tinBranchCode: "000",
      legalEntityName: "PH Roasters",
      registeredAddress: "Quezon City",
    });
    const phCodes = buildPackTaxCodesForProfile(phVat, [], SEEDED_RULES, SEEDED_REGIMES);
    const vatableCode = phCodes.find((c) => c.code === "VAT12")!;
    const exemptCode = phCodes.find((c) => c.code === "VATEX")!;

    const phSnaps = buildSnapshots(
      phVat,
      "s-ph-390",
      "SI-000010",
      "2026-06-12",
      [
        {
          lineId: "l1",
          description: "Latte & Pastry",
          quantity: 1,
          unitPrice: 331,
          transactionOverrideCodeId: vatableCode.id,
        },
        {
          lineId: "l2",
          description: "Bread (Exempt)",
          quantity: 1,
          unitPrice: 59,
          transactionOverrideCodeId: exemptCode.id,
        },
      ],
      { businessTaxCodes: phCodes },
    );
    const phInvoices = aggregateSnapshotsToInvoices({ snapshots: phSnaps, activeProfile: phVat });
    const phSummary = computeMonthlyTaxSummary({
      invoices: phInvoices,
      month: "2026-06",
      activeProfile: phVat,
    });
    expect(phSummary.totalSales).toBe(390);
    expect(phSummary.rows.find((r) => r.key === "vatableSales")?.amount).toBe(295.54);
    expect(phSummary.rows.find((r) => r.key === "outputTax")?.amount).toBe(35.46);
    expect(phSummary.rows.find((r) => r.key === "exemptSales")?.amount).toBe(59);

    // SG: 390.00 inclusive 9% GST -> 357.80 SR + 32.20 GST
    const sgProfile = createDefaultBusinessTaxProfile("b-sg-390", {
      countryCode: "SG",
      taxStatus: "gst_registered",
      sg: {
        uen: "202099999K",
        gstRegistrationNumber: "M90999999A",
        invoiceNow: { providerName: "", peppolId: "", startDate: "", status: "not_registered" },
      },
    });
    const sgSnaps = buildSnapshots(sgProfile, "s-sg-390", "INV-000010", "2026-06-12", [
      { lineId: "l1", description: "Laksa Set", quantity: 1, unitPrice: 390 },
    ]);
    const sgInvoices = aggregateSnapshotsToInvoices({
      snapshots: sgSnaps,
      activeProfile: sgProfile,
    });
    const sgSummary = computeMonthlyTaxSummary({
      invoices: sgInvoices,
      month: "2026-06",
      activeProfile: sgProfile,
    });
    expect(sgSummary.currencyCode).toBe("SGD");
    expect(sgSummary.totalSales).toBe(390);
    expect(sgSummary.rows.find((r) => r.key === "srExclGst")?.amount).toBe(357.8);
    expect(sgSummary.rows.find((r) => r.key === "gstCollected")?.amount).toBe(32.2);

    // US: 390.00 exclusive 8.25% (6.25% state + 2.0% local) -> 24.38 state + 7.80 local = 422.18 total
    const usProfile = createDefaultBusinessTaxProfile("b-us-390", {
      countryCode: "US",
      taxStatus: "sales_tax_registered",
      us: {
        ein: "12-3456789",
        homeState: "TX",
        permits: [],
        calculateTaxByShipTo: true,
        track1099Vendors: true,
      },
    });
    const usSnaps = buildSnapshots(usProfile, "s-us-390", "INV-000011", "2026-06-12", [
      { lineId: "l1", description: "Espresso Machine Part", quantity: 1, unitPrice: 390 },
    ]);
    const usInvoices = aggregateSnapshotsToInvoices({
      snapshots: usSnaps,
      activeProfile: usProfile,
    });
    const usSummary = computeMonthlyTaxSummary({
      invoices: usInvoices,
      month: "2026-06",
      activeProfile: usProfile,
    });
    expect(usSummary.currencyCode).toBe("USD");
    expect(usSummary.rows.find((r) => r.key === "taxableSales")?.amount).toBe(390);
    expect(usSummary.rows.find((r) => r.key === "stateTaxCollected")?.amount).toBe(24.38);
    expect(usSummary.rows.find((r) => r.key === "localTaxCollected")?.amount).toBe(7.8);
    expect(usSummary.totalSales).toBe(422.18);

    // Other (XX): 390.00 exclusive 10% -> 39.00 tax = 429.00 total
    const xxProfile = createDefaultBusinessTaxProfile("b-xx-390", {
      countryCode: "XX",
      taxStatus: "vat_registered",
      priceIncludesTax: false,
      other: {
        vatGstNumber: "AU123456789",
        jurisdictionName: "Australia",
        rateTable: { standard: 10, reduced: 5, zero: 0, exempt: 0 },
        reverseCharge: false,
        optionalEInvoiceId: "",
      },
    });
    const xxSnaps = buildSnapshots(xxProfile, "s-xx-390", "INV-000012", "2026-06-12", [
      { lineId: "l1", description: "Beans Bulk", quantity: 1, unitPrice: 390 },
    ]);
    const xxInvoices = aggregateSnapshotsToInvoices({
      snapshots: xxSnaps,
      activeProfile: xxProfile,
    });
    const xxSummary = computeMonthlyTaxSummary({
      invoices: xxInvoices,
      month: "2026-06",
      activeProfile: xxProfile,
    });
    expect(xxSummary.totalSales).toBe(429);
    expect(xxSummary.rows.find((r) => r.key === "netSales")?.amount).toBe(390);
    expect(xxSummary.rows.find((r) => r.key === "rate_10")?.label).toBe("Tax collected (10%)");
    expect(xxSummary.rows.find((r) => r.key === "rate_10")?.amount).toBe(39);
  });

  it("Check 4: Clean running invoice numbers replace hashes/UUIDs while preserving internal IDs", () => {
    expect(formatRunningInvoiceNumber("SI-", 124, "PH")).toBe("SI-000124");
    expect(formatRunningInvoiceNumber("INV-", 124, "SG")).toBe("INV-000124");

    const phProfile = createDefaultBusinessTaxProfile("b-num", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      numberSeriesConfig: {
        salesInvoicePrefix: "SI-",
        purchaseOrderPrefix: "PO-",
        returnPrefix: "RET-",
        nextSalesSequence: 124,
      },
    });

    const invoices = aggregateSnapshotsToInvoices({
      snapshots: [],
      sales: [
        {
          id: "sale-1",
          receiptNo: "#A1B2C3",
          createdAt: "2026-06-10T09:00:00.000Z",
          customerName: "Walk-in",
          method: "Cash",
          items: [{ itemId: "i1", name: "Coffee", qty: 1, price: 112 }],
          subtotal: 112,
          discountAmount: 0,
          total: 112,
          status: "Paid",
        },
        {
          id: "sale-2",
          receiptNo: "SALE-T11223344556677889900aabbccddeeff-2026-000124",
          createdAt: "2026-06-11T09:00:00.000Z",
          customerName: "Walk-in",
          method: "Cash",
          items: [{ itemId: "i1", name: "Coffee", qty: 1, price: 112 }],
          subtotal: 112,
          discountAmount: 0,
          total: 112,
          status: "Paid",
        },
      ],
      activeProfile: phProfile,
    });

    const numbers = invoices.map((i) => i.invoiceNo).sort();
    expect(numbers).toEqual(["SI-000001", "SI-000124"]);
    expect(invoices.some((i) => i.invoiceNo.includes("#A1B2C3"))).toBe(false);
    expect(invoices.some((i) => i.internalId === "#A1B2C3")).toBe(true);
  });

  it("Check 5: Sales Journal builds pack-specific columns, totals, CSV, JSON, and Print HTML (while other 7 books remain untouched)", () => {
    const usProfile = createDefaultBusinessTaxProfile("b-us-sj", {
      countryCode: "US",
      taxStatus: "sales_tax_registered",
      legalEntityName: "Austin Bean Co",
      registeredAddress: "Austin, TX",
      us: {
        ein: "99-1234567",
        homeState: "TX",
        permits: [],
        calculateTaxByShipTo: true,
        track1099Vendors: true,
      },
    });
    const snaps = buildSnapshots(
      usProfile,
      "s-us-sj",
      "INV-000001",
      "2026-06-15",
      [{ lineId: "l1", description: "Roaster", quantity: 1, unitPrice: 390 }],
      { customerName: "TX Cafe", shipToState: "TX" } as Partial<TaxCalculationContext>,
    );
    const invoices = aggregateSnapshotsToInvoices({ snapshots: snaps, activeProfile: usProfile });
    const sj = buildBookReport("sales_journal", {
      sales: [],
      purchases: [],
      expenses: [],
      journals: [],
      profile: usProfile,
      frozenInvoices: invoices,
    });

    expect(sj.columns).toEqual([
      "Date",
      "Invoice no.",
      "Channel",
      "Customer",
      "Ship-to state",
      "Taxable sales",
      "Exempt / resale",
      "State tax",
      "Local tax",
      "Total",
      "Status",
    ]);
    expect(sj.totals["Taxable sales"]).toBe(390);
    expect(sj.totals["State tax"]).toBe(24.38);
    expect(sj.totals["Local tax"]).toBe(7.8);
    expect(sj.totals["Total"]).toBe(422.18);

    const csv = bookReportToCsv(sj);
    expect(csv).toContain("Totals");
    expect(csv).toContain("422.18");

    const jsonParsed = JSON.parse(bookReportToJson(sj));
    expect(jsonParsed.totals.Total).toBe(422.18);

    const html = bookReportToPrintableHtml(sj, usProfile);
    expect(html).toContain("<tfoot>");
    expect(html).toContain("EIN 99-1234567");
    expect(formatTaxCurrency(422.18, "USD")).toBe("$422.18");
  });

  it("Check 6: Find problems detects zero-net invoices, gaps, duplicates, mixed formats, and missing tax IDs", () => {
    const phProfile = createDefaultBusinessTaxProfile("b-prob", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "",
      legalEntityName: "Test Shop",
      registeredAddress: "Manila",
    });

    const invoices = aggregateSnapshotsToInvoices({
      snapshots: [],
      sales: [
        {
          id: "p1",
          receiptNo: "SI-000001",
          createdAt: "2026-06-01T10:00:00Z",
          customerName: "Acme Corp",
          method: "Cash",
          items: [{ itemId: "i1", name: "Item", qty: 1, price: 0 }],
          subtotal: 0,
          discountAmount: 0,
          total: 0,
          status: "Paid",
        },
        {
          id: "p2",
          receiptNo: "SI-000001", // duplicate of #1
          createdAt: "2026-06-02T10:00:00Z",
          customerName: "Beta Corp",
          method: "Cash",
          items: [{ itemId: "i1", name: "Item", qty: 1, price: 1120 }],
          subtotal: 1120,
          discountAmount: 0,
          total: 1120,
          status: "Paid",
        },
        {
          id: "p3",
          receiptNo: "SI-000004", // gap (#2, #3 missing)
          createdAt: "2026-06-03T10:00:00Z",
          customerName: "Walk-in",
          method: "Cash",
          items: [{ itemId: "i1", name: "Item", qty: 1, price: 112 }],
          subtotal: 112,
          discountAmount: 0,
          total: 112,
          status: "Paid",
        },
        {
          id: "p4",
          receiptNo: "#BEEF99", // mixed format / hash
          createdAt: "2026-06-04T10:00:00Z",
          customerName: "Walk-in",
          method: "Cash",
          items: [{ itemId: "i1", name: "Item", qty: 1, price: 112 }],
          subtotal: 112,
          discountAmount: 0,
          total: 112,
          status: "Paid",
        },
      ],
      activeProfile: phProfile,
    });

    const problems = analyzeSalesJournalProblems({ invoices, profile: phProfile });
    const codes = problems.map((p) => p.code);
    expect(codes).toContain("ZERO_NET_AMOUNT");
    expect(codes).toContain("SEQUENCE_DUPLICATE");
    expect(codes).toContain("SEQUENCE_GAP");
    expect(codes).toContain("MIXED_NUMBER_FORMATS");
    expect(codes).toContain("MISSING_TAX_ID");
  });

  it("Check 7: Historical months retain frozen snapshot numbers and display exact status-change banner", () => {
    // May 2026 posted as Non-VAT
    const oldProfile = createDefaultBusinessTaxProfile("b-hist", {
      countryCode: "PH",
      taxStatus: "non_vat",
      tin: "123-456-789",
      tinBranchCode: "000",
      statusEffectiveFrom: "2026-01-01",
    });
    const maySnaps = buildSnapshots(oldProfile, "s-may-1", "SI-000001", "2026-05-15", [
      { lineId: "l1", description: "Service", quantity: 1, unitPrice: 1000 },
    ]);

    // Switched to VAT-registered effective 2026-06-01
    const newProfile = createDefaultBusinessTaxProfile("b-hist", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "123-456-789",
      tinBranchCode: "000",
      statusEffectiveFrom: "2026-06-01",
    });
    const juneSnaps = buildSnapshots(newProfile, "s-jun-1", "SI-000002", "2026-06-15", [
      { lineId: "l1", description: "Service", quantity: 1, unitPrice: 1120 },
    ]);

    const invoices = aggregateSnapshotsToInvoices({
      snapshots: [...maySnaps, ...juneSnaps],
      activeProfile: newProfile,
    });
    const banner = resolveStatusChangeBanner({
      profile: newProfile,
      auditLogs: [
        {
          id: "a1",
          businessId: "b-hist",
          actorUserId: null,
          actorEmail: "owner@example.com",
          entityName: "business_tax_profiles",
          entityId: "b-hist",
          fieldName: "taxStatus",
          oldValue: "non_vat",
          newValue: "vat_registered",
          effectiveDate: "2026-06-01",
          reason: "Exceeded VAT threshold",
          createdAt: "2026-06-01T00:00:00Z",
          manilaCreatedAt: "2026-06-01 08:00:00",
        },
      ],
      snapshots: [...maySnaps, ...juneSnaps],
    });

    expect(banner?.message).toBe("Before 2026-06-01 these figures use Non-VAT (percentage tax).");

    const maySummary = computeMonthlyTaxSummary({
      invoices,
      month: "2026-05",
      activeProfile: newProfile,
      statusChangeBanner: banner,
    });
    expect(maySummary.taxStatus).toBe("non_vat");
    expect(maySummary.rows.find((r) => r.key === "grossSales")?.amount).toBe(1000);
    expect(maySummary.rows.find((r) => r.key === "percentageTax3")?.amount).toBe(30);

    const juneSummary = computeMonthlyTaxSummary({
      invoices,
      month: "2026-06",
      activeProfile: newProfile,
      statusChangeBanner: banner,
    });
    expect(juneSummary.taxStatus).toBe("vat_registered");
    expect(juneSummary.rows.find((r) => r.key === "vatableSales")?.amount).toBe(1000);
    expect(juneSummary.rows.find((r) => r.key === "outputTax")?.amount).toBe(120);
  });

  it("Check 8: Non-collecting statuses reuse active pack layout with zero tax", () => {
    const cases: Array<{
      profile: BusinessTaxProfile;
      expectedTaxColLabel: string;
    }> = [
      {
        profile: createDefaultBusinessTaxProfile("b-sg-nc", {
          countryCode: "SG",
          taxStatus: "other",
          statusEffectiveFrom: "2026-01-01",
          sg: {
            uen: "202012345Z",
            gstRegistrationNumber: "",
            invoiceNow: { providerName: "", peppolId: "", startDate: "", status: "not_registered" },
          },
        }),
        expectedTaxColLabel: "GST 9%",
      },
      {
        profile: createDefaultBusinessTaxProfile("b-ph-ex", {
          countryCode: "PH",
          taxStatus: "exempt",
          statusEffectiveFrom: "2026-01-01",
          tin: "123-456-789",
          tinBranchCode: "000",
        }),
        expectedTaxColLabel: "Percentage tax 3%",
      },
      {
        profile: createDefaultBusinessTaxProfile("b-us-ex", {
          countryCode: "US",
          taxStatus: "exempt",
          statusEffectiveFrom: "2026-01-01",
          us: {
            ein: "12-3456789",
            homeState: "TX",
            permits: [],
            calculateTaxByShipTo: true,
            track1099Vendors: false,
          },
        }),
        expectedTaxColLabel: "State tax",
      },
      {
        profile: createDefaultBusinessTaxProfile("b-xx-nv", {
          countryCode: "XX",
          taxStatus: "non_vat",
          statusEffectiveFrom: "2026-01-01",
        }),
        expectedTaxColLabel: "Tax",
      },
    ];

    for (const { profile, expectedTaxColLabel } of cases) {
      const snaps = buildSnapshots(profile, `s-${profile.businessId}`, "INV-000001", "2026-06-15", [
        { lineId: "l1", description: "Sample", quantity: 1, unitPrice: 390 },
      ]);
      const invoices = aggregateSnapshotsToInvoices({ snapshots: snaps, activeProfile: profile });
      const summary = computeMonthlyTaxSummary({
        invoices,
        month: "2026-06",
        activeProfile: profile,
      });
      expect(summary.totalSales).toBe(390);

      const sj = buildBookReport("sales_journal", {
        sales: [],
        purchases: [],
        expenses: [],
        journals: [],
        profile,
        frozenInvoices: invoices,
      });
      expect(sj.columns).toContain(expectedTaxColLabel);
      expect(sj.totals[expectedTaxColLabel]).toBe(0);
    }
  });

  it("Check 9: Records documentation packs for SG, US, and XX exclude BIR, CAS, RELIEF, TIN, RDO, and EIS terminology", () => {
    const nonPhProfiles = [
      createDefaultBusinessTaxProfile("doc-sg", {
        countryCode: "SG",
        taxStatus: "gst_registered",
        legalEntityName: "Merlion Retail Pte Ltd",
        sg: {
          uen: "201912345A",
          gstRegistrationNumber: "M90123456X",
          invoiceNow: { providerName: "", peppolId: "", startDate: "", status: "not_registered" },
        },
      }),
      createDefaultBusinessTaxProfile("doc-us", {
        countryCode: "US",
        taxStatus: "sales_tax_registered",
        legalEntityName: "Lone Star Goods LLC",
        us: {
          ein: "99-1234567",
          homeState: "TX",
          permits: [],
          calculateTaxByShipTo: true,
          track1099Vendors: true,
        },
      }),
      createDefaultBusinessTaxProfile("doc-xx", {
        countryCode: "XX",
        taxStatus: "vat_registered",
        legalEntityName: "Southern Cross Imports Pty Ltd",
        other: {
          vatGstNumber: "AU987654321",
          jurisdictionName: "Australia",
          rateTable: { standard: 10, reduced: 5, zero: 0, exempt: 0 },
          reverseCharge: false,
          optionalEInvoiceId: "",
        },
      }),
    ];

    for (const profile of nonPhProfiles) {
      const docs = generateCasDocumentationPack(profile, getCountryPack(profile.countryCode));
      const allText = [
        docs.userManualMarkdown,
        docs.dataDictionaryMarkdown,
        docs.booksAndReportsMarkdown,
        docs.systemControlsAndReleaseLogMarkdown,
      ].join("\n");
      expect(allText).not.toMatch(/\bBIR\b|\bCAS\b|RELIEF|\bRDO\b|\bEIS\b|TIN:/i);
    }
  });

  it("Check 10: Local storage preview fallback persists tax status switches and preserves frozen snapshots", () => {
    clearLocalPreviewTaxStorage();
    const businessId = "local-test-biz";
    const initial = loadLocalTaxWorkspace(businessId);

    const nonVatProfile: BusinessTaxProfile = {
      ...initial.profile,
      countryCode: "PH",
      taxStatus: "non_vat",
      tin: "123-456-789",
      tinBranchCode: "000",
      statusEffectiveFrom: "2026-05-01",
    };
    saveLocalTaxProfile(nonVatProfile, initial.profile, "owner@daraven.local");

    const mayCtx = makeContext(nonVatProfile, "2026-05-20", {
      documentId: "loc-may-1",
      documentNumber: "SI-000001",
    });
    const mayLines: TaxCalculationLineInput[] = [
      { lineId: "l1", description: "Brew", quantity: 1, unitPrice: 1000 },
    ];
    const mayCalc = calculateTax(mayCtx, mayLines);
    persistLocalPostedTaxArtifacts({ ctx: mayCtx, lines: mayLines, calculation: mayCalc });

    const vatProfile: BusinessTaxProfile = {
      ...nonVatProfile,
      taxStatus: "vat_registered",
      statusEffectiveFrom: "2026-06-01",
    };
    saveLocalTaxProfile(vatProfile, nonVatProfile, "owner@daraven.local");

    const reloaded = loadLocalTaxWorkspace(businessId);
    const invoices = aggregateSnapshotsToInvoices({
      snapshots: reloaded.snapshots,
      activeProfile: reloaded.profile,
    });
    const banner = resolveStatusChangeBanner({
      profile: reloaded.profile,
      auditLogs: reloaded.auditLogs,
      snapshots: reloaded.snapshots,
    });
    expect(banner?.message).toBe("Before 2026-06-01 these figures use Non-VAT (percentage tax).");

    const maySummary = computeMonthlyTaxSummary({
      invoices,
      month: "2026-05",
      activeProfile: reloaded.profile,
      statusChangeBanner: banner,
    });
    expect(maySummary.taxStatus).toBe("non_vat");
    expect(maySummary.rows.find((r) => r.key === "grossSales")?.amount).toBe(1000);
    expect(maySummary.rows.find((r) => r.key === "percentageTax3")?.amount).toBe(30);

    clearLocalPreviewTaxStorage();
  });
});

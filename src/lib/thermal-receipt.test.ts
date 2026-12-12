import { describe, expect, it } from "vitest";

import {
  buildReceiptEmailHtml,
  buildReceiptEmailSubject,
  buildReceiptMailtoUrl,
} from "./receipt-email";
import {
  buildEscPosReceiptBytes,
  buildReceiptPlainText,
  buildThermalReceiptHtml,
  getReceiptColumns,
  sanitizeEscPosText,
  type ThermalReceiptPayload,
} from "./thermal-printer";
import { normalizeReceiptSettings } from "./receipt-settings";

const sampleReceipt: ThermalReceiptPayload = {
  receiptNo: "#ABC123",
  shopName: "Daraven Coffee <Main>",
  shopAddress: "123 Ayala Ave, Makati",
  shopPhone: "+63 917 555 0100",
  tin: "123-456-789-000",
  createdAt: "2026-12-07T09:00:00.000Z",
  timeLabel: "Today, 9:00 AM",
  cashierName: "Maria",
  customerName: "Juan Dela Cruz",
  paymentMethod: "Cash",
  items: [
    { name: "Iced Latte", qty: 2, price: 140, note: "Less ice" },
    { name: "Croissant", qty: 1, price: 95 },
  ],
  subtotal: 375,
  discountLabel: "Promo 10%",
  discountAmount: 38,
  total: 337,
  cashGiven: 500,
  changeGiven: 163,
  currencyCode: "PHP",
  showVat: true,
  footer: "Thank you for visiting!",
};

describe("thermal printer receipt builders", () => {
  it("maps paper roll widths to ESC/POS character column widths", () => {
    expect(getReceiptColumns(normalizeReceiptSettings({ paperWidth: "58mm" }))).toBe(32);
    expect(getReceiptColumns(normalizeReceiptSettings({ paperWidth: "80mm" }))).toBe(48);
  });

  it("sanitizes peso symbols and punctuation for ESC/POS compatibility", () => {
    expect(sanitizeEscPosText("₱337.00 · Cash — Paid", "PHP")).toBe("PHP 337.00 | Cash - Paid");
  });

  it("builds valid ESC/POS byte stream with init header, itemized text, and paper cut", () => {
    const bytes = buildEscPosReceiptBytes(sampleReceipt, { paperWidth: "58mm" });
    expect(bytes[0]).toBe(0x1b);
    expect(bytes[1]).toBe(0x40);
    // Partial cut GS V B 0 at tail
    expect(Array.from(bytes.slice(-4))).toEqual([0x1d, 0x56, 0x42, 0x00]);

    const decoded = new TextDecoder().decode(bytes);
    expect(decoded).toContain("Daraven Coffee <Main>");
    expect(decoded).toContain("#ABC123");
    expect(decoded).toContain("2x Iced Latte");
    expect(decoded).toContain("PHP 337.00");
    expect(decoded).toContain("Thank you for visiting!");
  });

  it("builds thermal HTML sized to the configured roll width with escaped content", async () => {
    const html = await buildThermalReceiptHtml(sampleReceipt, {
      paperWidth: "58mm",
      showBusinessLogo: false,
    });
    expect(html).toContain("@page { size: 58mm auto; margin: 0; }");
    expect(html).toContain("Daraven Coffee &lt;Main&gt;");
    expect(html).toContain("Cash given");
    expect(html).toContain("12% VAT");
  });

  it("builds clean plain text receipts for fallback sharing", () => {
    const text = buildReceiptPlainText(sampleReceipt);
    expect(text).toContain("Receipt: #ABC123");
    expect(text).toContain("2x Iced Latte");
    expect(text).toContain("TOTAL:");
    expect(text).toContain("Thank you for visiting!");
  });
});

import { buildTaxPostingArtifacts, calculateTax } from "./tax/engine";
import {
  buildPackTaxCodesForProfile,
  createDefaultBusinessTaxProfile,
  getCountryPack,
  SEEDED_REGIMES,
  SEEDED_RULES,
  SEEDED_WITHHOLDING_CATEGORIES,
} from "./tax/packs";
import {
  buildReceiptPresentationSnapshot,
  buildSampleSaleReceiptPayload,
  buildThermalReceiptPayloadFromSaleAndSnapshots,
  clampReceiptFooter,
  DEFAULT_RECEIPT_FOOTER_SUGGESTION,
  getMissingRequiredLegalFieldsForPack,
  migrateLegacyShopFieldsToTaxProfile,
  RECEIPT_FOOTER_MAX_LENGTH,
  resolveReceiptAddressLines,
} from "./tax/receipt-template";
import { aggregateSnapshotsToInvoices } from "./tax/reporting";

describe("receipt email helpers", () => {
  it("escapes untrusted HTML inside outbound email markup", () => {
    const html = buildReceiptEmailHtml({
      ...sampleReceipt,
      shopName: '<script>alert("xss")</script>Shop',
      customerName: "<img src=x onerror=alert(1)>",
    });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;Shop");
  });

  it("builds mailto fallback URLs with encoded subject and receipt body", () => {
    expect(buildReceiptEmailSubject("#ABC123", "My Cafe")).toBe(
      "Your receipt #ABC123 from My Cafe",
    );
    const href = buildReceiptMailtoUrl("buyer@example.com", sampleReceipt);
    expect(href.startsWith("mailto:buyer%40example.com?subject=")).toBe(true);
    expect(href).toContain(encodeURIComponent("#ABC123"));
  });
});

describe("country-pack receipt templates, migration, and frozen snapshots", () => {
  it("computes live 1120 sample-sale receipts across PH, SG, US, and XX packs", () => {
    const phVat = createDefaultBusinessTaxProfile("b-ph", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "123-456-789",
      tinBranchCode: "000",
      legalEntityName: "Manila Beans Corp.",
      registeredAddress: "123 Ayala Ave, Makati",
    });
    const phPreview = buildSampleSaleReceiptPayload({
      profile: phVat,
      displayName: "Manila Brew",
      useRegisteredAddress: true,
      footerMessage: DEFAULT_RECEIPT_FOOTER_SUGGESTION,
    });
    expect(phPreview.payload.invoiceTitle).toBe("SALES INVOICE");
    expect(phPreview.payload.taxStatusLabel).toBe("VAT-registered");
    expect(phPreview.payload.total).toBe(1120);
    expect(phPreview.payload.items[0]?.taxCode).toBe("VAT12");
    expect(phPreview.payload.taxBreakdown).toEqual([
      { label: "VATable sales", amount: 1000, taxCode: "VAT12" },
      { label: "12% VAT", amount: 120, taxCode: "VAT12" },
    ]);
    expect(phPreview.payload.taxIdLines?.[0]).toEqual({
      label: "VAT Reg TIN",
      value: "123-456-789-000",
    });

    const phNonVat = createDefaultBusinessTaxProfile("b-ph-nv", {
      countryCode: "PH",
      taxStatus: "non_vat",
      tin: "123-456-789",
      tinBranchCode: "000",
    });
    const phNvPreview = buildSampleSaleReceiptPayload({
      profile: phNonVat,
      displayName: "Tindahan",
      useRegisteredAddress: true,
    });
    expect(phNvPreview.payload.taxStatusLabel).toBe("Non-VAT (percentage tax)");
    expect(phNvPreview.payload.total).toBe(1120);
    expect(phNvPreview.payload.items[0]?.taxCode).toBe("PT3");
    expect(phNvPreview.payload.taxBreakdown).toEqual([
      { label: "Percentage tax (3%)", amount: 33.6, taxCode: "PT3" },
    ]);

    const sgGst = createDefaultBusinessTaxProfile("b-sg", {
      countryCode: "SG",
      taxStatus: "gst_registered",
      legalEntityName: "Lion Roasters Pte Ltd",
      registeredAddress: "88 Robinson Rd, Singapore",
      sg: {
        uen: "202012345K",
        gstRegistrationNumber: "M90123456A",
        invoiceNow: { providerName: "", peppolId: "", startDate: "", status: "not_registered" },
      },
    });
    const sgPreview = buildSampleSaleReceiptPayload({
      profile: sgGst,
      displayName: "Lion Coffee",
      useRegisteredAddress: true,
    });
    expect(sgPreview.payload.invoiceTitle).toBe("Tax invoice");
    expect(sgPreview.payload.taxStatusLabel).toBe("GST-registered");
    expect(sgPreview.payload.currencyCode).toBe("SGD");
    expect(sgPreview.payload.total).toBe(1120);
    expect(sgPreview.payload.items[0]?.taxCode).toBe("SR");
    expect(sgPreview.payload.taxBreakdown).toEqual([
      { label: "Standard-rated supplies", amount: 1027.52, taxCode: "SR" },
      { label: "9% GST", amount: 92.48, taxCode: "SR" },
    ]);

    const sgNonGst = createDefaultBusinessTaxProfile("b-sg-ng", {
      countryCode: "SG",
      taxStatus: "non_gst",
      sg: {
        uen: "202012345K",
        gstRegistrationNumber: "",
        invoiceNow: { providerName: "", peppolId: "", startDate: "", status: "not_registered" },
      },
    });
    const sgNgPreview = buildSampleSaleReceiptPayload({
      profile: sgNonGst,
      displayName: "Lion Coffee",
      useRegisteredAddress: true,
    });
    expect(sgNgPreview.payload.invoiceTitle).toBe("Invoice");
    expect(sgNgPreview.payload.taxStatusLabel).toBe("Non-GST");
    expect(sgNgPreview.payload.items[0]?.taxCode).toBe("OS");
    expect(sgNgPreview.payload.taxBreakdown).toEqual([
      { label: "GST (Not registered)", amount: 0, taxCode: "OS" },
    ]);

    const usSalesTax = createDefaultBusinessTaxProfile("b-us", {
      countryCode: "US",
      taxStatus: "sales_tax_registered",
      legalEntityName: "Austin Beans LLC",
      registeredAddress: "100 Congress Ave, Austin, TX",
      us: {
        ein: "99-1234567",
        homeState: "TX",
        permits: [],
        calculateTaxByShipTo: true,
        track1099Vendors: true,
      },
    });
    const usPreview = buildSampleSaleReceiptPayload({
      profile: usSalesTax,
      displayName: "Austin Coffee",
      useRegisteredAddress: true,
    });
    expect(usPreview.payload.taxStatusLabel).toBe("Collecting sales tax");
    expect(usPreview.payload.currencyCode).toBe("USD");
    expect(usPreview.payload.total).toBe(1212.4);
    expect(usPreview.payload.items[0]?.taxCode).toBe("US_SHIP_TO");
    expect(usPreview.payload.taxBreakdown).toEqual([
      { label: "State sales tax", amount: 70, taxCode: "US_SHIP_TO" },
      { label: "Local sales tax", amount: 22.4, taxCode: "US_SHIP_TO" },
    ]);

    const xxProfile = createDefaultBusinessTaxProfile("b-xx", {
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
    const xxPreview = buildSampleSaleReceiptPayload({
      profile: xxProfile,
      displayName: "Southern Coffee",
      useRegisteredAddress: true,
    });
    expect(xxPreview.payload.taxStatusLabel).toBe("Registered");
    expect(xxPreview.payload.total).toBe(1232);
    expect(xxPreview.payload.items[0]?.taxCode).toBe("STD");
    expect(xxPreview.payload.taxBreakdown).toEqual([
      { label: "Taxable sales", amount: 1120, taxCode: "STD" },
      { label: "VAT/GST (10%)", amount: 112, taxCode: "STD" },
    ]);
  });

  it("orders store address at top and registered address underneath when required", () => {
    expect(
      resolveReceiptAddressLines({
        useRegisteredAddress: true,
        storeAddress: "Branch 2, Mall",
        registeredAddress: "HQ Makati",
        countryCode: "PH",
      }),
    ).toEqual(["HQ Makati"]);

    expect(
      resolveReceiptAddressLines({
        useRegisteredAddress: false,
        storeAddress: "Branch 2, Mall",
        registeredAddress: "HQ Makati",
        countryCode: "PH",
      }),
    ).toEqual(["Branch 2, Mall", "Registered: HQ Makati"]);

    const optionalRegPack = {
      ...getCountryPack("US"),
      invoiceRequirements: {
        ...getCountryPack("US").invoiceRequirements,
        requiresRegisteredAddress: false,
      },
    };
    expect(
      resolveReceiptAddressLines({
        useRegisteredAddress: false,
        storeAddress: "Branch 2, Austin",
        registeredAddress: "HQ Austin",
        pack: optionalRegPack,
      }),
    ).toEqual(["Branch 2, Austin"]);
  });

  it("clamps receipt footer messages to 150 characters", () => {
    expect(RECEIPT_FOOTER_MAX_LENGTH).toBe(150);
    expect(DEFAULT_RECEIPT_FOOTER_SUGGESTION).toBe("Thank you, please order again!");
    const over = "a".repeat(210);
    expect(clampReceiptFooter(over)).toHaveLength(150);
  });

  it("reports missing required legal fields per pack without blocking POS tax posting", () => {
    const phMissing = createDefaultBusinessTaxProfile("b-miss-ph", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "",
      registeredAddress: "",
    });
    const phWarn = getMissingRequiredLegalFieldsForPack(phMissing);
    expect(phWarn.missingFields).toEqual(["TIN", "registered address"]);
    expect(phWarn.bannerMessage).toContain("Add your TIN and registered address in Tax settings");

    // POS calculation & posting stay unblocked
    const pack = getCountryPack("PH");
    const calc = calculateTax(
      {
        businessId: "b-miss-ph",
        documentType: "pos_sale",
        documentDate: "2026-06-15",
        scope: "sales",
        profile: phMissing,
        countryPack: pack,
        regimes: SEEDED_REGIMES,
        rules: SEEDED_RULES,
        withholdingCategories: SEEDED_WITHHOLDING_CATEGORIES,
        businessTaxCodes: buildPackTaxCodesForProfile(phMissing, [], SEEDED_RULES, SEEDED_REGIMES),
        overrides: [],
      },
      [{ lineId: "l1", description: "Coffee", quantity: 1, unitPrice: 112 }],
    );
    expect(calc.totals.total).toBe(112);

    const sgMissingGst = createDefaultBusinessTaxProfile("b-miss-sg", {
      countryCode: "SG",
      taxStatus: "gst_registered",
      sg: {
        uen: "",
        gstRegistrationNumber: "",
        invoiceNow: { providerName: "", peppolId: "", startDate: "", status: "not_registered" },
      },
      registeredAddress: "100 Robinson Rd",
    });
    expect(getMissingRequiredLegalFieldsForPack(sgMissingGst).missingFields).toEqual([
      "UEN",
      "GST number",
    ]);

    const usMissingEin = createDefaultBusinessTaxProfile("b-miss-us", {
      countryCode: "US",
      taxStatus: "sales_tax_registered",
      registeredAddress: "100 Congress Ave",
      us: {
        ein: "",
        homeState: "TX",
        permits: [],
        calculateTaxByShipTo: true,
        track1099Vendors: false,
      },
    });
    expect(getMissingRequiredLegalFieldsForPack(usMissingEin).missingFields).toEqual(["EIN"]);

    const xxMissingVat = createDefaultBusinessTaxProfile("b-miss-xx", {
      countryCode: "XX",
      taxStatus: "vat_registered",
      registeredAddress: "10 Downing St",
      other: {
        vatGstNumber: "",
        jurisdictionName: "UK",
        rateTable: { standard: 20, reduced: 5, zero: 0, exempt: 0 },
        reverseCharge: false,
        optionalEInvoiceId: "",
      },
    });
    expect(getMissingRequiredLegalFieldsForPack(xxMissingVat).missingFields).toEqual([
      "VAT/GST number",
    ]);
  });

  it("keeps historical receipt snapshots immutable after shop edits and country-pack switches", () => {
    const phProfile = createDefaultBusinessTaxProfile("b-snap", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "111-222-333",
      tinBranchCode: "000",
      legalEntityName: "Original PH Corp",
      registeredAddress: "100 Rizal Ave, Manila",
    });
    const calc = calculateTax(
      {
        businessId: "b-snap",
        documentType: "pos_sale",
        documentDate: "2026-06-15",
        scope: "sales",
        profile: phProfile,
        countryPack: getCountryPack("PH"),
        regimes: SEEDED_REGIMES,
        rules: SEEDED_RULES,
        withholdingCategories: SEEDED_WITHHOLDING_CATEGORIES,
        businessTaxCodes: buildPackTaxCodesForProfile(phProfile, [], SEEDED_RULES, SEEDED_REGIMES),
        overrides: [],
      },
      [{ lineId: "l1", description: "Brewed Coffee", quantity: 1, unitPrice: 1120 }],
    );
    const presentation = buildReceiptPresentationSnapshot({
      profile: phProfile,
      displayName: "Original Cafe",
      logoUrl: "storage:logo-a.png",
      useRegisteredAddress: true,
      footerMessage: "Footer A",
      currencyCode: "PHP",
      calculation: calc,
    });
    const artifacts = buildTaxPostingArtifacts(
      {
        businessId: "b-snap",
        documentId: "sale-snap-1",
        documentNumber: "SI-000001",
        documentType: "pos_sale",
        documentDate: "2026-06-15",
        scope: "sales",
        customerName: "Juan",
        profile: phProfile,
        countryPack: getCountryPack("PH"),
        regimes: SEEDED_REGIMES,
        rules: SEEDED_RULES,
        withholdingCategories: SEEDED_WITHHOLDING_CATEGORIES,
        businessTaxCodes: buildPackTaxCodesForProfile(phProfile, [], SEEDED_RULES, SEEDED_REGIMES),
        overrides: [],
        receiptPresentation: presentation as unknown as Record<string, unknown>,
      },
      calc,
    );

    // Later switch business to SG with totally different shop display name, logo, footer, address
    const sgProfile = createDefaultBusinessTaxProfile("b-snap", {
      countryCode: "SG",
      taxStatus: "gst_registered",
      legalEntityName: "Mutated SG Pte Ltd",
      registeredAddress: "99 Marina Bay, Singapore",
      sg: {
        uen: "202599999X",
        gstRegistrationNumber: "M90999999X",
        invoiceNow: { providerName: "", peppolId: "", startDate: "", status: "not_registered" },
      },
    });
    const invoices = aggregateSnapshotsToInvoices({
      snapshots: artifacts.snapshots.map((s, idx) => ({
        ...s,
        id: `snap-${idx}`,
        computedAt: "2026-06-15T10:00:00Z",
        isVoided: false,
      })),
      activeProfile: sgProfile,
    });
    expect(invoices).toHaveLength(1);

    const reprinted = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-snap-1",
        receiptNo: invoices[0].invoiceNo,
        createdAt: "2026-06-15T10:00:00Z",
        method: "Cash",
        customerName: "Juan",
        items: [{ name: "Brewed Coffee", qty: 1, price: 1120 }],
        subtotal: 1120,
        discountAmount: 0,
        total: 1120,
      },
      snapshot: invoices[0],
      activeProfile: sgProfile,
      shopFallback: {
        shopName: "Mutated Shop B",
        logoUrl: "storage:logo-b.png",
        address: "99 Marina Bay",
        footer: "Mutated Footer B",
        currencyCode: "SGD",
      },
    });

    expect(reprinted.shopName).toBe("Original Cafe");
    expect(reprinted.legalEntityName).toBe("Original PH Corp");
    expect(reprinted.logoUrl).toBe("storage:logo-a.png");
    expect(reprinted.footer).toBe("Footer A");
    expect(reprinted.invoiceTitle).toBe("SALES INVOICE");
    expect(reprinted.currencyCode).toBe("PHP");
    expect(reprinted.addressLines).toEqual(["100 Rizal Ave, Manila"]);
    expect(reprinted.taxIdLines).toEqual([{ label: "VAT Reg TIN", value: "111-222-333-000" }]);
  });

  it("migrates legacy shop TIN and address only when Tax profile fields are empty", () => {
    const emptyPh = createDefaultBusinessTaxProfile("b-mig-1", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "",
      registeredAddress: "",
    });
    const migrated = migrateLegacyShopFieldsToTaxProfile(emptyPh, {
      tin: "555-666-777-000",
      address: "456 Mabini St, Manila",
    });
    expect(migrated.migrated).toBe(true);
    expect(migrated.copiedTin).toBe(true);
    expect(migrated.copiedAddress).toBe(true);
    expect(migrated.nextProfile.tin).toBe("555-666-777-000");
    expect(migrated.nextProfile.registeredAddress).toBe("456 Mabini St, Manila");

    const populatedPh = createDefaultBusinessTaxProfile("b-mig-2", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "999-888-777",
      registeredAddress: "Existing Legal Address",
    });
    const untouched = migrateLegacyShopFieldsToTaxProfile(populatedPh, {
      tin: "111-111-111",
      address: "Old Shop Address",
    });
    expect(untouched.migrated).toBe(false);
    expect(untouched.nextProfile.tin).toBe("999-888-777");
    expect(untouched.nextProfile.registeredAddress).toBe("Existing Legal Address");
  });

  it("renders tax status and tax codes across plain text, thermal HTML, ESC/POS, and email HTML", async () => {
    const phVat = createDefaultBusinessTaxProfile("b-render", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "123-456-789",
      tinBranchCode: "000",
      legalEntityName: "Manila Beans Corp.",
      registeredAddress: "123 Ayala Ave, Makati",
    });
    const { payload } = buildSampleSaleReceiptPayload({
      profile: phVat,
      displayName: "Manila Brew",
      useRegisteredAddress: true,
    });

    const plain = buildReceiptPlainText(payload);
    expect(plain).toContain("Tax status: VAT-registered");
    expect(plain).toContain("[VAT12]");
    expect(plain).toContain("VATable sales (VAT12)");
    expect(plain).toContain("12% VAT (VAT12)");

    const escPosText = new TextDecoder().decode(buildEscPosReceiptBytes(payload));
    expect(escPosText).toContain("Tax status: VAT-registered");
    expect(escPosText).toContain("[VAT12]");
    expect(escPosText).toContain("VATable sales (VAT12)");

    const html = await buildThermalReceiptHtml(payload);
    expect(html).toContain("Tax status: VAT-registered");
    expect(html).toContain("[VAT12]");
    expect(html).toContain("VATable sales (VAT12)");
    expect(html).toContain("12% VAT (VAT12)");

    const emailHtml = buildReceiptEmailHtml(payload);
    expect(emailHtml).toContain("Tax status: VAT-registered");
    expect(emailHtml).toContain("VAT12");
    expect(emailHtml).toContain("VATable sales (VAT12)");
    expect(emailHtml).toContain("12% VAT (VAT12)");
  });
});

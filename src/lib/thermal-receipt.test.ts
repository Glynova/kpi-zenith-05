import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ReceiptPaperPreview } from "@/components/receipt/receipt-paper-preview";
import { renderReceiptHtml } from "./receipt";
import {
  buildReceiptEmailHtml,
  buildReceiptEmailSubject,
  buildReceiptMailtoUrl,
} from "./receipt-email";
import { formatExactReceiptDateTime } from "./format";
import {
  buildEscPosReceiptBytes,
  buildReceiptPlainText,
  buildThermalReceiptHtml,
  formatReceiptSerialSubline,
  getReceiptColumns,
  normalizeReceiptSerialNumbers,
  resolveReceiptDateTimeLabel,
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
    const html = await buildThermalReceiptHtml(
      { ...sampleReceipt, countryCode: "PH", taxStatus: "vat_registered" },
      {
        paperWidth: "58mm",
        showBusinessLogo: false,
      },
    );
    expect(html).toContain("@page { size: 58mm auto; margin: 0; }");
    expect(html).toContain("Daraven Coffee &lt;Main&gt;");
    expect(html).toContain("Cash given");
    expect(html).toContain("12% VAT");
  });

  it("never fabricates 12% VAT or VATable sales when taxStatus is missing or Non-VAT", async () => {
    const cases: ThermalReceiptPayload[] = [
      sampleReceipt,
      { ...sampleReceipt, countryCode: "PH", taxStatus: "non_vat", taxStatusLabel: "Non-VAT" },
      {
        ...sampleReceipt,
        countryCode: "PH",
        taxStatusLabel: "Non-VAT",
        isVatRegistered: false,
      },
      {
        ...sampleReceipt,
        countryCode: "PH",
        taxStatus: "vat_registered",
        taxIdLines: [{ label: "Non-VAT TIN", value: "123-456-789-000" }],
        isVatRegistered: false,
      },
    ];
    for (const receiptCase of cases) {
      const html = await buildThermalReceiptHtml(receiptCase, {
        paperWidth: "58mm",
        showBusinessLogo: false,
      });
      const text = buildReceiptPlainText(receiptCase);
      const emailHtml = buildReceiptEmailHtml(receiptCase);
      const esc = new TextDecoder().decode(buildEscPosReceiptBytes(receiptCase));
      for (const output of [html, text, emailHtml, esc]) {
        expect(output).not.toContain("12% VAT");
        expect(output).not.toContain("VATable sales");
      }
    }
  });

  it("builds clean plain text receipts for fallback sharing", () => {
    const text = buildReceiptPlainText(sampleReceipt);
    expect(text).toContain("Receipt: #ABC123");
    expect(text).toContain("2x Iced Latte");
    expect(text).toContain("TOTAL:");
    expect(text).toContain("Thank you for visiting!");
  });

  it("prints Card ref for single Card receipts and Reference for E-wallet receipts", async () => {
    const cardReceipt: ThermalReceiptPayload = {
      ...sampleReceipt,
      paymentMethod: "Card",
      cashGiven: undefined,
      changeGiven: undefined,
      gcashRef: "AUTH-774411",
    };
    const cardEsc = new TextDecoder().decode(buildEscPosReceiptBytes(cardReceipt));
    const cardHtml = await buildThermalReceiptHtml(cardReceipt, {
      paperWidth: "58mm",
      showBusinessLogo: false,
    });
    const cardText = buildReceiptPlainText(cardReceipt);
    const cardEmail = buildReceiptEmailHtml(cardReceipt);
    const cardPreview = renderToStaticMarkup(
      createElement(ReceiptPaperPreview, { payload: cardReceipt }),
    );

    expect(cardEsc).toContain("Card ref:");
    expect(cardEsc).toContain("AUTH-774411");
    expect(cardHtml).toContain("<span>Card ref</span>");
    expect(cardText).toContain("Card ref: AUTH-774411");
    expect(cardEmail).toContain("<td>Card ref</td>");
    expect(cardPreview).toContain("<span>Card ref</span>");

    const walletReceipt: ThermalReceiptPayload = {
      ...cardReceipt,
      paymentMethod: "GCash",
      gcashRef: "GC-901234",
    };
    const walletText = buildReceiptPlainText(walletReceipt);
    expect(walletText).toContain("Reference: GC-901234");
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
  buildPhPosComplianceFooterLines,
  buildReceiptPresentationSnapshot,
  buildSampleSaleReceiptPayload,
  buildThermalReceiptPayloadFromSaleAndSnapshots,
  clampReceiptFooter,
  DEFAULT_RECEIPT_FOOTER_SUGGESTION,
  getMissingRequiredLegalFieldsForPack,
  getPhPosComplianceAlert,
  migrateLegacyShopFieldsToTaxProfile,
  parseReceiptPresentationSnapshot,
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

  it("prints legal wording, buyer IDs, and honors Shop showVat: false breakdown toggle", async () => {
    const profile = createDefaultBusinessTaxProfile("b-compliance", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "222-333-444",
      tinBranchCode: "001",
      legalEntityName: "Compliance Roasters Inc.",
      registeredAddress: "77 Paseo de Roxas, Makati",
      invoiceTemplateConfig: {
        title: "SALES INVOICE",
        showVatBreakdown: true,
        legalWording: "THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.",
      },
    });
    const calc = calculateTax(
      {
        businessId: "b-compliance",
        documentType: "pos_sale",
        documentDate: "2026-12-12",
        scope: "sales",
        profile,
        countryPack: getCountryPack("PH"),
        regimes: SEEDED_REGIMES,
        rules: SEEDED_RULES,
        withholdingCategories: SEEDED_WITHHOLDING_CATEGORIES,
        businessTaxCodes: buildPackTaxCodesForProfile(profile, [], SEEDED_RULES, SEEDED_REGIMES),
        overrides: [],
        customerTaxId: "888-999-000",
        statutoryDiscountType: "senior_citizen",
        statutoryBuyerId: "SC-9001",
      },
      [
        {
          lineId: "l1",
          productId: "p1",
          description: "House Blend",
          quantity: 1,
          unitPrice: 112,
        },
      ],
    );

    const snapshot = buildReceiptPresentationSnapshot({
      profile,
      displayName: "Compliance Coffee",
      useRegisteredAddress: true,
      footerMessage: "See you soon!",
      currencyCode: "PHP",
      calculation: calc,
      showVat: false,
      buyerTaxId: "888-999-000",
      statutoryBuyerId: "SC-9001",
    });
    expect(snapshot.legalWording).toBe("THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.");
    expect(snapshot.buyerTaxId).toBe("888-999-000");
    expect(snapshot.statutoryBuyerId).toBe("SC-9001");
    expect(snapshot.showVat).toBe(false);

    const hiddenBreakdownPayload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-comp-1",
        receiptNo: "SI-000042",
        createdAt: "2026-12-12T10:00:00.000Z",
        customerName: "Lola Maria",
        cashierName: "Alex",
        method: "Cash",
        items: [{ name: "House Blend", qty: 1, price: 112, taxCode: "SCPWD_EX" }],
        subtotal: 112,
        discountLabel: "Senior Citizen",
        discountAmount: 32,
        total: 80,
        receiptSnapshot: snapshot,
      },
      activeProfile: profile,
      shopFallback: {
        shopName: "Compliance Coffee",
        useRegisteredAddress: true,
        showVat: true,
      },
    });

    const legacyHiddenPayload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-comp-legacy",
        receiptNo: "SI-000041",
        createdAt: "2026-12-12T09:00:00.000Z",
        customerName: "Walk-in",
        cashierName: "Alex",
        method: "Cash",
        items: [{ name: "House Blend", qty: 1, price: 112 }],
        subtotal: 112,
        discountAmount: 0,
        total: 112,
      },
      activeProfile: profile,
      shopFallback: {
        shopName: "Compliance Coffee",
        useRegisteredAddress: true,
        showVat: false,
      },
    });
    expect(legacyHiddenPayload.showVat).toBe(false);
    expect(legacyHiddenPayload.taxBreakdown).toEqual([]);

    expect(hiddenBreakdownPayload.showVat).toBe(false);
    expect(hiddenBreakdownPayload.buyerTaxId).toBe("888-999-000");
    expect(hiddenBreakdownPayload.discountIdNumber).toBe("SC-9001");
    expect(hiddenBreakdownPayload.legalWording).toBe(
      "THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.",
    );

    const plain = buildReceiptPlainText(hiddenBreakdownPayload);
    expect(plain).toContain("Buyer Tax ID: 888-999-000");
    expect(plain).toContain("Buyer ID No.: SC-9001");
    expect(plain).toContain("THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.");
    expect(plain).toContain("[SCPWD_EX]");
    expect(plain).not.toContain("VATable sales");
    expect(plain).not.toContain("VAT-exempt sales");
    expect(plain).not.toContain("12% VAT");

    const html = await buildThermalReceiptHtml(hiddenBreakdownPayload);
    expect(html).toContain("888-999-000");
    expect(html).toContain("SC-9001");
    expect(html).toContain("THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.");
    expect(html).not.toContain("VAT-exempt sales");

    const esc = new TextDecoder().decode(buildEscPosReceiptBytes(hiddenBreakdownPayload));
    expect(esc).toContain("Buyer Tax ID: 888-999-000");
    expect(esc).toContain("Buyer ID No.: SC-9001");
    expect(esc.replace(/\s+/g, " ")).toContain(
      "THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.",
    );
    expect(esc).not.toContain("VAT-exempt sales");

    const emailHtml = buildReceiptEmailHtml(hiddenBreakdownPayload);
    expect(emailHtml).toContain("888-999-000");
    expect(emailHtml).toContain("SC-9001");
    expect(emailHtml).toContain("THIS DOCUMENT IS NOT VALID FOR CLAIM OF INPUT TAX.");
    expect(emailHtml).not.toContain("VAT-exempt sales");
  });

  it("omits unconfigured PH BIR POS fields cleanly and flags missing or expired alerts in Tax settings", async () => {
    const emptyPh = createDefaultBusinessTaxProfile("b-ph-empty", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "123-456-789",
      tinBranchCode: "000",
      legalEntityName: "Manila Goods Inc.",
      registeredAddress: "100 Ayala Ave, Makati",
    });
    expect(buildPhPosComplianceFooterLines(emptyPh)).toEqual([]);

    const emptyPreview = buildSampleSaleReceiptPayload({
      profile: emptyPh,
      displayName: "Manila Goods",
      useRegisteredAddress: true,
    });
    expect(emptyPreview.presentation.complianceLines).toBeUndefined();
    const emptyPlain = buildReceiptPlainText(emptyPreview.payload);
    expect(emptyPlain).not.toContain("PTU No.:");
    expect(emptyPlain).not.toContain("MIN:");
    expect(emptyPlain).not.toContain("Accreditation No.:");
    expect(emptyPlain).not.toContain("POS Supplier:");

    const missingAlert = getPhPosComplianceAlert(emptyPh, "2026-12-12");
    expect(missingAlert.hasAlert).toBe(true);
    expect(missingAlert.missingFields).toContain("PTU Number");
    expect(missingAlert.missingFields).toContain("Machine Identification Number (MIN)");
    expect(missingAlert.missingFields).toContain("Accreditation Number");
    expect(missingAlert.bannerMessage).toContain("Empty fields are omitted cleanly");

    const partialPh = createDefaultBusinessTaxProfile("b-ph-partial", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "123-456-789",
      tinBranchCode: "000",
      legalEntityName: "Manila Goods Inc.",
      registeredAddress: "100 Ayala Ave, Makati",
      invoiceTemplateConfig: {
        title: "SALES INVOICE",
        showVatBreakdown: true,
        posPtuNo: "FP012026-044-0001234",
        machineIdNo: "2601234567890123",
      },
    });
    expect(buildPhPosComplianceFooterLines(partialPh)).toEqual([
      "PTU No.: FP012026-044-0001234",
      "MIN: 2601234567890123",
    ]);

    const sgProfile = createDefaultBusinessTaxProfile("b-sg-none", {
      countryCode: "SG",
      taxStatus: "gst_registered",
    });
    expect(getPhPosComplianceAlert(sgProfile, "2026-12-12").hasAlert).toBe(false);
    expect(buildPhPosComplianceFooterLines(sgProfile)).toEqual([]);
  });

  it("renders configured PH PTU, MIN, supplier details, Accreditation No., and validity dates into frozen snapshots, thermal print, and emails", async () => {
    const fullPh = createDefaultBusinessTaxProfile("b-ph-full", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "321-654-987",
      tinBranchCode: "000",
      legalEntityName: "Pasig Retail OPC",
      registeredAddress: "25 Ortigas Ave, Pasig",
      invoiceTemplateConfig: {
        title: "SALES INVOICE",
        showVatBreakdown: true,
        posSupplierName: "Bayan POS Systems Corp.",
        posSupplierAddress: "10 Shaw Blvd, Mandaluyong",
        posSupplierTin: "444-555-666-000",
        posAccreditationNo: "04400000000020260001",
        posAccreditationDateIssued: "2026-01-15",
        posAccreditationValidUntil: "2031-01-14",
        posPtuNo: "FP022026-044-0009999",
        posPtuDateIssued: "2026-02-01",
        posPtuValidUntil: "2031-01-31",
        machineIdNo: "MIN-2602-00088",
      },
    });

    expect(getPhPosComplianceAlert(fullPh, "2026-12-12").hasAlert).toBe(false);
    const expiredCheck = getPhPosComplianceAlert(fullPh, "2031-02-01");
    expect(expiredCheck.hasAlert).toBe(true);
    expect(expiredCheck.expiredWarnings).toHaveLength(2);

    const calc = calculateTax(
      {
        businessId: "b-ph-full",
        documentType: "pos_sale",
        documentDate: "2026-12-12",
        scope: "sales",
        profile: fullPh,
        countryPack: getCountryPack("PH"),
        regimes: SEEDED_REGIMES,
        rules: SEEDED_RULES,
        withholdingCategories: SEEDED_WITHHOLDING_CATEGORIES,
        businessTaxCodes: buildPackTaxCodesForProfile(fullPh, [], SEEDED_RULES, SEEDED_REGIMES),
        overrides: [],
      },
      [{ lineId: "l1", description: "Brewed Coffee", quantity: 1, unitPrice: 112 }],
    );

    const snapshot = buildReceiptPresentationSnapshot({
      profile: fullPh,
      displayName: "Pasig Brew",
      useRegisteredAddress: true,
      footerMessage: "Thanks!",
      currencyCode: "PHP",
      calculation: calc,
    });
    expect(snapshot.complianceLines).toEqual([
      "POS Supplier: Bayan POS Systems Corp.",
      "Supplier Address: 10 Shaw Blvd, Mandaluyong",
      "Supplier TIN: 444-555-666-000",
      "Accreditation No.: 04400000000020260001",
      "Accred. Date Issued: 2026-01-15",
      "Accred. Valid Until: 2031-01-14",
      "PTU No.: FP022026-044-0009999",
      "PTU Date Issued: 2026-02-01",
      "PTU Valid Until: 2031-01-31",
      "MIN: MIN-2602-00088",
    ]);

    const clearedProfile = createDefaultBusinessTaxProfile("b-ph-full", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "321-654-987",
    });

    const reprintedPayload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-ph-full",
        receiptNo: "SI-000100",
        createdAt: "2026-12-12T10:00:00.000Z",
        customerName: "Walk-in",
        method: "Cash",
        items: [{ name: "Brewed Coffee", qty: 1, price: 112, taxCode: "VAT12" }],
        subtotal: 112,
        discountAmount: 0,
        total: 112,
        receiptSnapshot: snapshot,
      },
      activeProfile: clearedProfile,
      shopFallback: { shopName: "Pasig Brew", useRegisteredAddress: true },
    });

    const plain = buildReceiptPlainText(reprintedPayload);
    expect(plain).toContain("POS Supplier: Bayan POS Systems Corp.");
    expect(plain).toContain("Supplier TIN: 444-555-666-000");
    expect(plain).toContain("Accreditation No.: 04400000000020260001");
    expect(plain).toContain("Accred. Valid Until: 2031-01-14");
    expect(plain).toContain("PTU No.: FP022026-044-0009999");
    expect(plain).toContain("PTU Valid Until: 2031-01-31");
    expect(plain).toContain("MIN: MIN-2602-00088");

    const html = await buildThermalReceiptHtml(reprintedPayload);
    expect(html).toContain("FP022026-044-0009999");
    expect(html).toContain("MIN-2602-00088");
    expect(html).toContain("04400000000020260001");

    const esc = new TextDecoder().decode(buildEscPosReceiptBytes(reprintedPayload));
    expect(esc.replace(/\s+/g, " ")).toContain("FP022026-044-0009999");
    expect(esc.replace(/\s+/g, " ")).toContain("MIN-2602-00088");
    expect(esc.replace(/\s+/g, " ")).toContain("04400000000020260001");

    const emailHtml = buildReceiptEmailHtml(reprintedPayload);
    expect(emailHtml).toContain("Bayan POS Systems Corp.");
    expect(emailHtml).toContain("FP022026-044-0009999");
    expect(emailHtml).toContain("MIN-2602-00088");
  });

  it("derives Non-VAT breakdown lines without snapshots and never shows 12% VAT during profile load", async () => {
    const nonVatPtProfile = createDefaultBusinessTaxProfile("b-nonvat-legacy", {
      countryCode: "PH",
      taxStatus: "non_vat",
      tin: "555-444-333",
      tinBranchCode: "000",
      eightPercentIncomeTaxOption: false,
    });
    const noRecordedTaxPayload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-nv-1",
        receiptNo: "SI-000010",
        createdAt: "2026-12-12T08:00:00Z",
        method: "Cash",
        items: [{ name: "Bottled Water", qty: 2, price: 25 }],
        subtotal: 50,
        discountAmount: 0,
        total: 50,
        nonVatAmount: 50,
        tax: 0,
      },
      activeProfile: nonVatPtProfile,
      shopFallback: {
        shopName: "Sari Shop",
        tin: "555-444-333-000",
        showVat: true,
        countryCode: "PH",
        taxStatus: "non_vat",
        vatRegistered: false,
      },
    });
    expect(noRecordedTaxPayload.taxStatus).toBe("non_vat");
    expect(noRecordedTaxPayload.isVatRegistered).toBe(false);
    expect(noRecordedTaxPayload.taxIdLines).toEqual([
      { label: "Non-VAT TIN", value: "555-444-333-000" },
    ]);
    expect(noRecordedTaxPayload.taxBreakdown).toEqual([{ label: "Non-VAT sales", amount: 50 }]);

    const recordedPtPayload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-nv-pt",
        receiptNo: "SI-000010B",
        createdAt: "2026-12-12T08:00:00Z",
        method: "Cash",
        items: [{ name: "Bottled Water", qty: 2, price: 25 }],
        subtotal: 50,
        discountAmount: 0,
        total: 50,
        nonVatAmount: 50,
        tax: 1.5,
      },
      activeProfile: nonVatPtProfile,
      shopFallback: {
        shopName: "Sari Shop",
        tin: "555-444-333-000",
        showVat: true,
        countryCode: "PH",
        taxStatus: "non_vat",
        vatRegistered: false,
      },
    });
    expect(recordedPtPayload.taxBreakdown).toEqual([
      { label: "Percentage tax (3%)", amount: 1.5, taxCode: "PT3" },
    ]);

    const opt8Profile = createDefaultBusinessTaxProfile("b-nonvat-8", {
      countryCode: "PH",
      taxStatus: "non_vat",
      tin: "555-444-333",
      tinBranchCode: "000",
      eightPercentIncomeTaxOption: true,
    });
    const opt8Payload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-nv-2",
        receiptNo: "SI-000011",
        createdAt: "2026-12-12T08:00:00Z",
        method: "Cash",
        items: [{ name: "Snack Pack", qty: 1, price: 100 }],
        subtotal: 100,
        discountAmount: 0,
        total: 100,
      },
      activeProfile: opt8Profile,
      shopFallback: {
        shopName: "Sari Shop",
        showVat: true,
      },
    });
    expect(opt8Payload.taxBreakdown).toEqual([
      { label: "Non-VAT sales (8% tax)", amount: 100, taxCode: "NVEX" },
    ]);

    const loadingFallbackPayload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-nv-loading",
        receiptNo: "SI-000012",
        createdAt: "2026-12-12T08:00:00Z",
        method: "Cash",
        items: [{ name: "Bottled Water", qty: 1, price: 100 }],
        subtotal: 100,
        discountAmount: 0,
        total: 100,
        nonVatAmount: 100,
      },
      activeProfile: null,
      shopFallback: {
        shopName: "Sari Shop",
        tin: "555-444-333-000",
        showVat: true,
        countryCode: "PH",
        vatRegistered: false,
      },
    });
    expect(loadingFallbackPayload.taxIdLines).toEqual([
      { label: "Non-VAT TIN", value: "555-444-333-000" },
    ]);
    expect(loadingFallbackPayload.taxBreakdown).toEqual([{ label: "Non-VAT sales", amount: 100 }]);
    const loadingHtml = await buildThermalReceiptHtml(loadingFallbackPayload);
    expect(loadingHtml).toContain("Non-VAT TIN");
    expect(loadingHtml).toContain("Non-VAT sales");
    expect(loadingHtml).not.toContain("12% VAT");
    expect(loadingHtml).not.toContain("VATable sales");

    const labelGuardedHtml = await buildThermalReceiptHtml({
      shopName: "Sari Shop",
      tin: "555-444-333-000",
      receiptNo: "SI-000013",
      createdAt: "2026-12-12 08:00",
      paymentMethod: "Cash",
      items: [{ name: "Snack", qty: 1, price: 100 }],
      subtotal: 100,
      discountAmount: 0,
      total: 100,
      countryCode: "PH",
      taxStatusLabel: "Non-VAT",
      showVat: true,
    });
    expect(labelGuardedHtml).toContain("Non-VAT TIN");
    expect(labelGuardedHtml).not.toContain("VAT Reg TIN");
    expect(labelGuardedHtml).not.toContain("12% VAT");
    expect(labelGuardedHtml).not.toContain("VATable sales");
  });

  it("renders split payment legs and optional E-wallet or Card references across all receipt outputs", async () => {
    const splitReceipt: ThermalReceiptPayload = {
      ...sampleReceipt,
      paymentMethod: "Split (E-wallet + Card)",
      cashGiven: undefined,
      changeGiven: undefined,
      paymentBreakdown: [
        { method: "GCash", amount: 150, reference: "QR-7788" },
        { method: "Card", amount: 187, reference: "AUTH-4455" },
      ],
    };

    const html = await buildThermalReceiptHtml(splitReceipt, {
      paperWidth: "80mm",
      showBusinessLogo: false,
    });
    const plain = buildReceiptPlainText(splitReceipt);
    const emailHtml = buildReceiptEmailHtml(splitReceipt);
    const esc = new TextDecoder().decode(buildEscPosReceiptBytes(splitReceipt));

    for (const out of [html, plain, emailHtml, esc]) {
      expect(out).toContain("Split (E-wallet + Card)");
      expect(out).toContain("E-wallet");
      expect(out).toContain("Card");
      expect(out).toContain("QR-7788");
      expect(out).toContain("AUTH-4455");
    }

    const namedWalletSplit: ThermalReceiptPayload = {
      ...splitReceipt,
      paymentMethod: "Split (E-wallet (Maya) + Card)",
      paymentBreakdown: [
        { method: "GCash", amount: 150, reference: "QR-7788", walletAccountName: "Maya" },
        { method: "Card", amount: 187, reference: "AUTH-4455" },
      ],
    };
    const namedHtml = await buildThermalReceiptHtml(namedWalletSplit, {
      paperWidth: "80mm",
      showBusinessLogo: false,
    });
    const namedPlain = buildReceiptPlainText(namedWalletSplit);
    const namedEmail = buildReceiptEmailHtml(namedWalletSplit);
    const namedEsc = new TextDecoder().decode(buildEscPosReceiptBytes(namedWalletSplit));
    const namedPreview = renderToStaticMarkup(
      createElement(ReceiptPaperPreview, { payload: namedWalletSplit }),
    );
    for (const out of [namedHtml, namedPlain, namedEmail, namedEsc, namedPreview]) {
      expect(out).toContain("E-wallet (Maya)");
    }
  });

  it("formats exact date with hours, minutes, and seconds in the shop timezone across all receipt outputs", async () => {
    const manilaExpected = "Dec 16, 2026, 9:08:15 PM";
    const laExpected = "Dec 16, 2026, 5:08:15 AM";
    const iso = "2026-12-16T13:08:15.000Z";

    expect(formatExactReceiptDateTime(iso, "Asia/Manila")).toBe(manilaExpected);
    expect(formatExactReceiptDateTime(iso, "America/Los_Angeles")).toBe(laExpected);
    // Date-only values stay on their calendar day even in negative UTC offsets.
    expect(formatExactReceiptDateTime("2026-12-12", "America/Los_Angeles")).toBe("Dec 12, 2026");
    // Unrecognized timezone strings never crash.
    expect(formatExactReceiptDateTime(iso, "Invalid/Timezone")).toContain("2026");

    const phProfile = createDefaultBusinessTaxProfile("b-tz", {
      countryCode: "PH",
      taxStatus: "non_vat",
      tin: "123-456-789",
    });

    const builtManila = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-tz-1",
        receiptNo: "SI-000888",
        createdAt: iso,
        timeLabel: "Today, 9:08 PM",
        method: "Cash",
        items: [{ name: "Brewed Coffee", qty: 1, price: 120 }],
        subtotal: 120,
        discountAmount: 0,
        total: 120,
      },
      activeProfile: phProfile,
      shopFallback: {
        shopName: "Manila Brew",
        timezone: "Asia/Manila",
        currencyCode: "PHP",
      },
    });

    expect(builtManila.timezone).toBe("Asia/Manila");
    expect(builtManila.timeLabel).toBe(manilaExpected);
    expect(resolveReceiptDateTimeLabel(builtManila)).toBe(manilaExpected);

    const html = await buildThermalReceiptHtml(builtManila, {
      paperWidth: "58mm",
      showBusinessLogo: false,
    });
    const plain = buildReceiptPlainText(builtManila);
    const emailHtml = buildReceiptEmailHtml(builtManila);
    const esc = new TextDecoder().decode(
      buildEscPosReceiptBytes(builtManila, { paperWidth: "58mm" }),
    );

    for (const output of [html, plain, emailHtml, esc]) {
      expect(output).toContain(manilaExpected);
      expect(output).not.toContain("Today, 9:08 PM");
    }

    const builtLa = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-tz-2",
        receiptNo: "SI-000889",
        createdAt: iso,
        timeLabel: "Dec 16",
        method: "Cash",
        items: [{ name: "Espresso", qty: 1, price: 5 }],
        subtotal: 5,
        discountAmount: 0,
        total: 5,
      },
      shopFallback: {
        shopName: "Coast Roasters",
        timezone: "America/Los_Angeles",
        currencyCode: "USD",
      },
    });

    expect(resolveReceiptDateTimeLabel(builtLa)).toBe(laExpected);
    expect(buildReceiptEmailHtml(builtLa)).toContain(laExpected);
    expect(buildReceiptPlainText(builtLa)).toContain(laExpected);
  });

  it("includes SN sub-line across preview, thermal HTML, ESC/POS, plain text, email, and compliance receipt only for serialized items", async () => {
    expect(normalizeReceiptSerialNumbers([" SN001 ", "SN002", "SN001", ""])).toEqual([
      "SN001",
      "SN002",
    ]);
    expect(formatReceiptSerialSubline(["SN001", "SN002"])).toBe("SN: SN001, SN002");
    expect(formatReceiptSerialSubline([])).toBeNull();

    const payload: ThermalReceiptPayload = {
      ...sampleReceipt,
      items: [
        {
          name: "Smartphone X <Pro>",
          qty: 2,
          price: 15000,
          serialNumbers: ["SN001", "SN002<test>"],
        },
        { name: "USB Cable", qty: 1, price: 250 },
      ],
      subtotal: 30250,
      discountAmount: 0,
      total: 30250,
    };

    const previewHtml = renderToStaticMarkup(createElement(ReceiptPaperPreview, { payload }));
    expect(previewHtml).toContain("SN: SN001, SN002&lt;test&gt;");

    const thermalHtml = await buildThermalReceiptHtml(payload, {
      paperWidth: "80mm",
      showBusinessLogo: false,
    });
    expect(thermalHtml).toContain("SN: SN001, SN002&lt;test&gt;");

    const emailHtml = buildReceiptEmailHtml(payload);
    expect(emailHtml).toContain("SN: SN001, SN002&lt;test&gt;");

    const plainText = buildReceiptPlainText(payload);
    expect(plainText).toContain("  SN: SN001, SN002<test>");
    expect(plainText.match(/SN:/g)?.length).toBe(1);

    const esc58 = new TextDecoder().decode(
      buildEscPosReceiptBytes(
        {
          ...payload,
          items: [
            {
              name: "Phone",
              qty: 3,
              price: 10000,
              serialNumbers: ["SN-10001", "SN-10002", "SN-10003", "SN-10004"],
            },
          ],
        },
        { paperWidth: "58mm" },
      ),
    );
    expect(esc58).toContain(" SN: SN-10001, SN-10002,");
    expect(esc58).toContain(" SN-10003, SN-10004");

    const complianceHtml = await renderReceiptHtml({
      business: { id: "biz-1", name: "Gadget Store" },
      sale: {
        id: "sale-1",
        sale_number: "SI-10",
        subtotal: 1050,
        total: 1050,
      },
      items: [
        {
          product_name: "Router",
          quantity: 2,
          unit_price: 500,
          discount: 0,
          total: 1000,
          tax_type: "NON_VAT",
          serial_ids: ["ser-1", "ser-2"],
        },
        {
          product_name: "Patch Cord",
          quantity: 1,
          unit_price: 50,
          discount: 0,
          total: 50,
          tax_type: "NON_VAT",
        },
      ],
      payments: [{ method: "cash", amount: 1050, tendered: 1050 }],
      currency: "PHP",
      receiptSettings: { showBusinessLogo: false },
      serialLookupById: new Map([
        ["ser-1", "SN-HIST-1"],
        ["ser-2", "SN-HIST-2"],
      ]),
    });
    expect(complianceHtml).toContain("SN: SN-HIST-1, SN-HIST-2");
    expect(complianceHtml.match(/SN:/g)?.length).toBe(1);
  });

  it("persists itemSerialNumbers in frozen snapshots and resolves serialIds on historical reprints", () => {
    const profile = createDefaultBusinessTaxProfile("b-serial", {
      countryCode: "PH",
      taxStatus: "non_vat",
      tin: "123-456-789-000",
    });
    const calc = calculateTax(
      {
        businessId: "b-serial",
        documentType: "pos_sale",
        documentDate: "2026-12-16",
        scope: "sales",
        profile,
        countryPack: getCountryPack("PH"),
        regimes: SEEDED_REGIMES,
        rules: SEEDED_RULES,
        withholdingCategories: SEEDED_WITHHOLDING_CATEGORIES,
        businessTaxCodes: buildPackTaxCodesForProfile(profile, [], SEEDED_RULES, SEEDED_REGIMES),
        overrides: [],
      },
      [
        { lineId: "l1", description: "Laptop", quantity: 1, unitPrice: 45000 },
        { lineId: "l2", description: "Mouse", quantity: 1, unitPrice: 500 },
      ],
    );

    const snapshot = buildReceiptPresentationSnapshot({
      profile,
      displayName: "Tech Depot",
      useRegisteredAddress: true,
      calculation: calc,
      itemSerialNumbers: [["SN-LAP-01"], undefined],
    });
    expect(snapshot.itemSerialNumbers).toEqual([["SN-LAP-01"], []]);

    const reparsed = parseReceiptPresentationSnapshot(snapshot);
    expect(reparsed?.itemSerialNumbers).toEqual([["SN-LAP-01"], []]);

    // Legacy snapshot without itemSerialNumbers still parses cleanly
    const legacyParsed = parseReceiptPresentationSnapshot({
      ...snapshot,
      itemSerialNumbers: undefined,
    });
    expect(legacyParsed?.itemSerialNumbers).toBeUndefined();

    // Historical reprint using frozen snapshot
    const frozenPayload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-frozen-sn",
        receiptNo: "SI-2001",
        createdAt: "2026-12-16T10:00:00.000Z",
        method: "Cash",
        items: [
          { name: "Laptop", qty: 1, price: 45000 },
          { name: "Mouse", qty: 1, price: 500 },
        ],
        subtotal: 45500,
        discountAmount: 0,
        total: 45500,
        receiptSnapshot: reparsed,
      },
      shopFallback: { shopName: "Tech Depot", currencyCode: "PHP" },
    });
    expect(frozenPayload.items[0]?.serialNumbers).toEqual(["SN-LAP-01"]);
    expect(frozenPayload.items[1]?.serialNumbers).toBeUndefined();

    // Historical reprint falling back to sale_items.serial_ids lookup
    const lookupPayload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-old-sn",
        receiptNo: "SI-1001",
        createdAt: "2026-12-10T10:00:00.000Z",
        method: "Cash",
        items: [
          { name: "Tablet", qty: 2, price: 12000, serialIds: ["uuid-1", "uuid-2"] },
          { name: "Case", qty: 1, price: 300 },
        ],
        subtotal: 24300,
        discountAmount: 0,
        total: 24300,
      },
      shopFallback: { shopName: "Tech Depot", currencyCode: "PHP" },
      serialLookupById: new Map([
        ["uuid-1", "SN-TAB-A"],
        ["uuid-2", "SN-TAB-B"],
      ]),
    });
    expect(lookupPayload.items[0]?.serialNumbers).toEqual(["SN-TAB-A", "SN-TAB-B"]);
    expect(lookupPayload.items[1]?.serialNumbers).toBeUndefined();
    expect(buildReceiptPlainText(lookupPayload)).toContain("  SN: SN-TAB-A, SN-TAB-B");
  });
});

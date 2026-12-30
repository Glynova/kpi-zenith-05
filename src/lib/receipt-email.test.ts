import { describe, expect, it } from "vitest";

import { buildReceiptEmailHtml, isReceiptEmailAuthorized } from "./receipt-email";
import {
  buildThermalReceiptPayloadFromSaleAndSnapshots,
  type ReceiptPresentationSnapshot,
} from "./tax/receipt-template";

describe("isReceiptEmailAuthorized", () => {
  it("preserves recorded tax amounts and legal identity for emailed receipts", () => {
    const frozen: ReceiptPresentationSnapshot = {
      countryCode: "PH",
      currencyCode: "PHP",
      invoiceTitle: "SALES INVOICE",
      logoUrl: null,
      displayName: "Original Shop",
      legalEntityName: "Original Legal Name",
      useRegisteredAddress: true,
      storeAddress: "",
      registeredAddress: "Original Address",
      addressLines: ["Original Address"],
      taxIdLines: [],
      footerMessage: "",
      showVat: true,
      taxBreakdown: [
        { label: "VATable sales", amount: 100.5 },
        { label: "12% VAT", amount: 12.06 },
      ],
    };
    const payload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-1",
        receiptNo: "SI-1",
        createdAt: "2026-12-12T00:00:00Z",
        method: "Cash",
        items: [{ name: "Item", qty: 1, price: 112.56 }],
        subtotal: 112.56,
        discountAmount: 0,
        total: 112.56,
        receiptSnapshot: frozen,
      },
      shopFallback: { shopName: "Renamed Shop", address: "New Address", showVat: false },
    });
    expect(payload.taxBreakdown).toEqual([
      { label: "VATable sales", amount: 100.5 },
      { label: "12% VAT", amount: 12.06 },
    ]);
    expect(payload.legalEntityName).toBe("Original Legal Name");
    expect(payload.shopAddress).toBe("Original Address");
  });
  it("allows a cashier to send a receipt to the customer's saved email", () => {
    expect(isReceiptEmailAuthorized("cashier", "buyer@example.com", " BUYER@example.com ")).toBe(
      true,
    );
  });

  it("rejects other recipients and roles without receipt access", () => {
    expect(isReceiptEmailAuthorized("cashier", "buyer@example.com", "other@example.com")).toBe(
      false,
    );
    expect(
      isReceiptEmailAuthorized("inventory_staff", "buyer@example.com", "buyer@example.com"),
    ).toBe(false);
  });

  it("renders Non-VAT TIN and Non-VAT sales without 12% VAT fallback on emailed receipts", () => {
    const payload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-nv-email",
        receiptNo: "SI-000099",
        createdAt: "2026-12-12T00:00:00Z",
        method: "Cash",
        items: [{ name: "Iced Coffee", qty: 1, price: 85 }],
        subtotal: 85,
        discountAmount: 0,
        total: 85,
        nonVatAmount: 85,
        tax: 0,
      },
      shopFallback: {
        shopName: "Kape Non-VAT",
        tin: "999-888-777-000",
        countryCode: "PH",
        taxStatus: "non_vat",
        vatRegistered: false,
        showVat: true,
      },
    });
    const html = buildReceiptEmailHtml(payload);
    expect(html).toContain("Non-VAT TIN");
    expect(html).toContain("Non-VAT sales");
    expect(html).not.toContain("VAT Reg TIN");
    expect(html).not.toContain("12% VAT");
    expect(html).not.toContain("VATable sales");
  });

  it("formats emailed receipt timestamps with seconds in the configured shop timezone", () => {
    const payload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-tz-email",
        receiptNo: "SI-000120",
        createdAt: "2026-12-16T13:08:15.000Z",
        method: "Cash",
        items: [{ name: "Matcha Latte", qty: 1, price: 150 }],
        subtotal: 150,
        discountAmount: 0,
        total: 150,
      },
      shopFallback: {
        shopName: "Manila Matcha",
        timezone: "Asia/Manila",
        currencyCode: "PHP",
        showVat: false,
      },
    });
    const html = buildReceiptEmailHtml(payload);
    expect(html).toContain("Date &amp; time");
    expect(html).toContain("Dec 16, 2026, 9:08:15 PM");
    expect(html).not.toContain("2026-12-16T13:08:15.000Z");
  });

  it("includes SN sub-line for serialized items in emailed receipts using saved serial IDs", () => {
    const payload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-serial-email",
        receiptNo: "SI-000125",
        createdAt: "2026-12-16T13:08:15.000Z",
        method: "Cash",
        items: [
          { name: "POS Printer", qty: 2, price: 3200, serialIds: ["sn-id-1", "sn-id-2"] },
          { name: "Thermal Paper Roll", qty: 5, price: 45 },
        ],
        subtotal: 6625,
        discountAmount: 0,
        total: 6625,
      },
      shopFallback: {
        shopName: "Manila Tech",
        timezone: "Asia/Manila",
        currencyCode: "PHP",
        showVat: false,
      },
      serialLookupById: new Map([
        ["sn-id-1", "SN001"],
        ["sn-id-2", "SN002"],
      ]),
    });
    const html = buildReceiptEmailHtml(payload);
    expect(html).toContain("SN: SN001, SN002");
    expect(html.match(/SN:/g)?.length).toBe(1);
  });
});

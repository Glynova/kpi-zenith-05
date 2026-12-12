import { describe, expect, it } from "vitest";

import { isReceiptEmailAuthorized } from "./receipt-email";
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
});

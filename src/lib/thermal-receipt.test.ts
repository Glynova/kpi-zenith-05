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

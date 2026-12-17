import { describe, expect, it } from "vitest";

import {
  computeInvoiceLineTotal,
  computeInvoiceSubtotal,
  decodeInvoiceTermsMeta,
  encodeInvoiceTermsMeta,
  getInvoiceStatusTone,
  mergeShopPaymentMethods,
  normalizePaymentMethodName,
  resolveInvoiceLifecycleStatus,
  summarizeInvoiceItems,
} from "./invoices";
import { renderPhSalesInvoiceHtml } from "./tax/withholding";

describe("invoices domain helpers", () => {
  it("merges preset and custom shop payment methods case-insensitively", () => {
    expect(normalizePaymentMethodName("  Maya   QR  ")).toBe("Maya QR");

    const methods = mergeShopPaymentMethods(["cash", "Maya", "Check"], ["maya", "BDO Transfer"]);
    expect(methods).toEqual(["Cash", "Bank", "GCash", "Card", "Maya", "Check", "BDO Transfer"]);
  });

  it("computes line totals, subtotals, and compact summaries accurately", () => {
    expect(computeInvoiceLineTotal(3, 199.99)).toBe(599.97);
    expect(
      computeInvoiceSubtotal([
        { qty: 2, price: 150.5 },
        { qty: 3, price: 99 },
      ]),
    ).toBe(598);

    expect(
      summarizeInvoiceItems([
        { name: "Arabica Beans 1kg", qty: 2 },
        { name: "Barista Service", qty: 1 },
      ]),
    ).toBe("Arabica Beans 1kg (x2), Barista Service");
  });

  it("round-trips encoded invoice metadata in terms and handles plain legacy terms", () => {
    const encoded = encodeInvoiceTermsMeta({
      v: 1,
      documentKind: "quotation",
      paymentMethod: "Maya",
      note: "Valid for 15 days",
      items: [
        {
          productId: "prod-1",
          name: "Espresso Blend",
          qty: 4,
          price: 450,
          unit: "bag",
          stockDeducted: false,
        },
      ],
    });

    const decoded = decodeInvoiceTermsMeta(encoded);
    expect(decoded?.documentKind).toBe("quotation");
    expect(decoded?.paymentMethod).toBe("Maya");
    expect(decoded?.items?.[0]?.productId).toBe("prod-1");

    const legacy = decodeInvoiceTermsMeta("Net 30 days");
    expect(legacy?.plainTerms).toBe("Net 30 days");
  });

  it("resolves lifecycle status precedence for Void, Quotation, Paid, Late, and Unpaid", () => {
    const nowMs = new Date("2026-12-17T10:00:00Z").getTime();

    expect(
      resolveInvoiceLifecycleStatus({
        rawStatus: "paid",
        documentStatus: "void",
        paid: 1000,
        total: 1000,
        nowMs,
      }),
    ).toBe("Void");

    expect(
      resolveInvoiceLifecycleStatus({
        rawStatus: "unpaid",
        meta: { v: 1, documentKind: "quotation" },
        dueDate: "2026-12-01",
        total: 500,
        paid: 0,
        nowMs,
      }),
    ).toBe("Quotation");

    expect(
      resolveInvoiceLifecycleStatus({
        rawStatus: "unpaid",
        paid: 1200,
        total: 1200,
        dueDate: "2026-12-01",
        nowMs,
      }),
    ).toBe("Paid");

    expect(
      resolveInvoiceLifecycleStatus({
        rawStatus: "unpaid",
        paid: 0,
        total: 1200,
        dueDate: "2026-12-10",
        nowMs,
      }),
    ).toBe("Late");

    expect(
      resolveInvoiceLifecycleStatus({
        rawStatus: "unpaid",
        paid: 0,
        total: 1200,
        dueDate: "2026-12-25",
        nowMs,
      }),
    ).toBe("Unpaid");

    expect(getInvoiceStatusTone("Quotation")).toBe("accent");
    expect(getInvoiceStatusTone("Void")).toBe("muted");
    expect(getInvoiceStatusTone("Paid")).toBe("nominal");
  });
});

describe("printable multi-line invoice & quotation HTML", () => {
  it("renders QUOTATION heading and itemized rows when items are provided", () => {
    const html = renderPhSalesInvoiceHtml({
      invoiceNumber: "QUO-0012",
      issueDate: "2026-12-17",
      dueDate: "2026-12-31",
      documentStatus: "Quotation",
      sellerName: "Kape Co.",
      sellerTin: "123-456-789-000",
      sellerAddress: "Makati City",
      isSellerVatRegistered: true,
      buyerName: "Cafe Uno",
      itemsDescription: "Arabica Beans",
      items: [
        { name: "Arabica Beans", qty: 2, price: 500, lineTotal: 1000, unit: "bag" },
        { name: "Setup Fee", qty: 1, price: 250, lineTotal: 250 },
      ],
      grossTotal: 1250,
      vatableSales: 1116.07,
      vatAmount: 133.93,
      showEstimatedCwt: false,
    });

    expect(html).toContain(">QUOTATION<");
    expect(html).toContain("QUOTATION · NO STOCK DEDUCTED");
    expect(html).toContain("Arabica Beans");
    expect(html).toContain("(bag)");
    expect(html).toContain("Setup Fee");
    expect(html).toContain("Quoted Total");
  });

  it("renders custom payment method on Paid invoices and escapes Void reason", () => {
    const paidHtml = renderPhSalesInvoiceHtml({
      invoiceNumber: "INV-0045",
      issueDate: "2026-12-17",
      documentStatus: "Paid",
      paymentMethod: "Maya Business",
      sellerName: "Kape Co.",
      sellerTin: "123456789000",
      sellerAddress: "Manila",
      isSellerVatRegistered: false,
      buyerName: "Walk-in",
      itemsDescription: "Filter Packs",
      grossTotal: 500,
      vatableSales: 500,
      vatAmount: 0,
      showEstimatedCwt: false,
    });

    expect(paidHtml).toContain("PAID · Maya Business");
    expect(paidHtml).toContain("Payment Method: <strong>Maya Business</strong>");

    const voidHtml = renderPhSalesInvoiceHtml({
      invoiceNumber: "INV-0046",
      issueDate: "2026-12-17",
      documentStatus: "Void",
      voidReason: "Duplicate <script>alert(1)</script>",
      sellerName: "Kape Co.",
      sellerTin: "123456789000",
      sellerAddress: "Manila",
      isSellerVatRegistered: false,
      buyerName: "Walk-in",
      itemsDescription: "Filter Packs",
      grossTotal: 500,
      vatableSales: 500,
      vatAmount: 0,
      showEstimatedCwt: false,
    });

    expect(voidHtml).toContain("INVOICE (VOID)");
    expect(voidHtml).toContain("Duplicate &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(voidHtml).not.toContain("<script>");
  });
});

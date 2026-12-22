import { describe, expect, it } from "vitest";

import {
  buildSalesLedgerCsv,
  buildSalesLedgerPrintHtml,
  buildUnifiedSalesLedgerRows,
  summarizeSalesLedger,
} from "./sales-ledger";
import type { ShopInvoice, ShopSale } from "./shop-store";
import { parseInvoiceNumberParts } from "./tax/reporting";

const sampleInvoices: ShopInvoice[] = [
  {
    id: "qt-1",
    invoiceNumber: "QT-2026-000001",
    customerId: "c1",
    customerName: "Quote Only Corp",
    issuedDate: "2026-12-20",
    rawIssuedDate: "2026-12-20",
    dueDate: "2026-12-30",
    amount: 99999,
    paid: 0,
    status: "Quotation",
    quotationStatus: "Sent",
    items: [{ name: "Estimate Item", qty: 1, price: 99999 }],
  },
  {
    id: "inv-1",
    invoiceNumber: "INV-2026-000001",
    customerId: "c2",
    customerName: "=Malicious Co",
    customerTin: "123456789",
    issuedDate: "2026-12-21",
    rawIssuedDate: "2026-12-21",
    dueDate: "2026-12-31",
    amount: 1120,
    paid: 500,
    status: "Partially Paid",
    sourceQuotationId: "qt-0",
    sourceQuotationNumber: "QT-2026-000000",
    paymentMethod: "Bank",
    vatRegisteredSnapshot: true,
    items: [{ name: "Wholesale Crate", qty: 1, price: 1120, stockDeducted: true }],
  },
  {
    id: "inv-2",
    invoiceNumber: "INV-2026-000002",
    customerId: "c3",
    customerName: "Voided Corp",
    issuedDate: "2026-12-21",
    rawIssuedDate: "2026-12-21",
    dueDate: "2026-12-31",
    amount: 500,
    paid: 0,
    status: "Void",
    items: [{ name: "Cancelled", qty: 1, price: 500 }],
  },
];

const sampleSales: ShopSale[] = [
  {
    id: "sale-1",
    receiptNo: "POS1-000001",
    createdAt: "2026-12-22T09:00:00.000Z",
    timeLabel: "Today, 9:00 AM",
    customerName: "Walk-in Buyer",
    cashierName: "Ana",
    method: "Cash",
    items: [{ itemId: "p1", name: "Coffee", qty: 2, price: 112 }],
    subtotal: 224,
    discountAmount: 0,
    total: 224,
    vatableAmount: 200,
    vatAmount: 24,
    status: "Paid",
  },
];

describe("unified sales ledger", () => {
  it("merges INV- and POS sales chronologically and strictly excludes QT- quotations", () => {
    const rows = buildUnifiedSalesLedgerRows({
      invoices: sampleInvoices,
      sales: sampleSales,
      isVatRegistered: true,
    });

    expect(rows.map((r) => r.docNumber)).toEqual([
      "POS1-000001",
      "INV-2026-000002",
      "INV-2026-000001",
    ]);
    expect(rows.some((r) => r.docNumber.startsWith("QT-"))).toBe(false);

    const posRow = rows[0];
    expect(posRow.channel).toBe("POS");
    expect(posRow.sourceReference).toBe("POS Terminal 1");
    expect(posRow.vatAmount).toBe(24);

    const invRow = rows[2];
    expect(invRow.channel).toBe("Invoice");
    expect(invRow.sourceReference).toBe("From QT-2026-000000");
    expect(invRow.customerTin).toBe("123-456-789-000");
    expect(invRow.vatableSales).toBe(1000);
    expect(invRow.vatAmount).toBe(120);
    expect(invRow.balanceDue).toBe(620);

    const totals = summarizeSalesLedger(rows);
    expect(totals.count).toBe(2); // active docs excluding void and QT-
    expect(totals.totalCount).toBe(3); // matches All Sales tab count (incl. void, excl. QT-)
    expect(totals.grossTotal).toBe(1344);
    expect(totals.vatAmount).toBe(144);
    expect(totals.balanceDueTotal).toBe(620);
  });

  it("neutralizes formula-leading text in CSV exports and escapes HTML in print output", () => {
    const rows = buildUnifiedSalesLedgerRows({
      invoices: sampleInvoices,
      sales: sampleSales,
      isVatRegistered: true,
    });

    const csv = buildSalesLedgerCsv(rows, "Test Shop");
    expect(csv).toContain(`"'=Malicious Co"`);
    expect(csv).not.toContain("QT-2026-000001");

    const html = buildSalesLedgerPrintHtml({
      rows,
      businessName: "Test <Shop>",
      currencyCode: "PHP",
      periodLabel: "December 2026",
    });
    expect(html).toContain("Test &lt;Shop&gt;");
    expect(html).toContain("Finalized Docs: <strong>3</strong>");
    expect(html).toContain("POS1-000001");
    expect(html).toContain("INV-2026-000001");
    expect(html).not.toContain("QT-2026-000001");
  });

  it("parses POS{TerminalID}- prefixes cleanly in tax reporting without rewriting them", () => {
    const parsed = parseInvoiceNumberParts("POS2-000042");
    expect(parsed.prefix).toBe("POS2-");
    expect(parsed.seq).toBe(42);
  });
});

import { describe, expect, it } from "vitest";

import {
  computeInvoiceLineTotal,
  computeInvoiceSubtotal,
  computeNextPosReceiptNumber,
  computeNextSequentialDocNumber,
  decodeInvoiceTermsMeta,
  detectLegacyQuotationContamination,
  encodeInvoiceTermsMeta,
  getInvoiceStatusTone,
  getQuotationActionState,
  isInvoiceOverdue,
  isPosReceiptNumber,
  isQuotationDocumentNumber,
  mergeShopPaymentMethods,
  normalizePaymentMethodName,
  parseMissingColumnName,
  resolveInvoiceCustomerDetails,
  resolveInvoiceLifecycleStatus,
  resolveQuotationApprovalStatus,
  runInvoiceWriteWithColumnRetry,
  summarizeInvoiceItems,
} from "./invoices";
import { extractErrorMessage } from "./setup-helpers";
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

  it("renders optional buyer phone and email safely and omits them when blank", () => {
    const withContact = renderPhSalesInvoiceHtml({
      invoiceNumber: "INV-0099",
      issueDate: "2026-12-21",
      documentStatus: "Unpaid",
      sellerName: "Kape Co.",
      sellerTin: "123456789000",
      sellerAddress: "Manila",
      isSellerVatRegistered: true,
      buyerName: "Maria Santos",
      buyerTin: "987654321000",
      buyerAddress: "42 Ayala Ave, Makati",
      buyerPhone: "+63 917 555 0100 <script>",
      buyerEmail: "maria@example.com",
      itemsDescription: "Espresso Machine",
      grossTotal: 15000,
      vatableSales: 13392.86,
      vatAmount: 1607.14,
      showEstimatedCwt: false,
    });

    expect(withContact).toContain("42 Ayala Ave, Makati");
    expect(withContact).toContain("Phone: +63 917 555 0100 &lt;script&gt;");
    expect(withContact).toContain("Email: maria@example.com");
    expect(withContact).not.toContain("<script>");

    const withoutContact = renderPhSalesInvoiceHtml({
      invoiceNumber: "INV-0100",
      issueDate: "2026-12-21",
      documentStatus: "Unpaid",
      sellerName: "Kape Co.",
      sellerTin: "123456789000",
      sellerAddress: "Manila",
      isSellerVatRegistered: false,
      buyerName: "Walk-in",
      buyerPhone: "   ",
      buyerEmail: "",
      itemsDescription: "Coffee",
      grossTotal: 150,
      vatableSales: 150,
      vatAmount: 0,
      showEstimatedCwt: false,
    });

    expect(withoutContact).not.toContain("Phone:");
    expect(withoutContact).not.toContain("Email:");
  });
});

describe("resolveInvoiceCustomerDetails", () => {
  it("keeps the saved invoice TIN snapshot while using the latest customer address, phone, and email", () => {
    const resolved = resolveInvoiceCustomerDetails(
      {
        customerName: "Old Corp Name",
        customerTin: "111-222-333-000",
        customerAddress: "Old Address",
      },
      {
        name: "New Corp Name",
        tin: "999-888-777-000",
        address: "  Unit 5B, BGC, Taguig  ",
        phone: "  0917-123-4567 ",
        email: "ap@newcorp.ph ",
      },
    );

    expect(resolved).toEqual({
      name: "Old Corp Name",
      tin: "111-222-333-000",
      address: "Unit 5B, BGC, Taguig",
      phone: "0917-123-4567",
      email: "ap@newcorp.ph",
    });
  });

  it("falls back to live customer TIN when no snapshot exists and omits blank fields", () => {
    const resolved = resolveInvoiceCustomerDetails(
      {
        customerName: "Juan Dela Cruz",
        customerTin: "   ",
        customerAddress: "",
      },
      {
        name: "Juan Dela Cruz",
        tin: "444-555-666-000",
        address: "  ",
        phone: "",
        email: null,
      },
    );

    expect(resolved).toEqual({
      name: "Juan Dela Cruz",
      tin: "444-555-666-000",
      address: undefined,
      phone: undefined,
      email: undefined,
    });
  });
});

describe("resilient invoice writes and error extraction", () => {
  it("parses missing column names from PostgREST PGRST204 and Postgres 42703 errors", () => {
    expect(
      parseMissingColumnName({
        code: "PGRST204",
        message:
          "Could not find the 'customer_name_snapshot' column of 'invoices' in the schema cache",
      }),
    ).toBe("customer_name_snapshot");

    expect(
      parseMissingColumnName({
        code: "42703",
        message: 'column "invoice_lines" of relation "invoices" does not exist',
      }),
    ).toBe("invoice_lines");

    expect(
      parseMissingColumnName({
        code: "42703",
        message: "column invoices.payment_method does not exist",
      }),
    ).toBe("payment_method");

    expect(
      parseMissingColumnName({
        code: "42501",
        message: 'new row violates row-level security policy for table "invoices"',
      }),
    ).toBeNull();
  });

  it("strips only missing optional columns while preserving all supported columns", async () => {
    const seenPayloads: Array<Record<string, unknown>> = [];
    const missing = new Set(["customer_name_snapshot", "show_estimated_cwt"]);

    const result = await runInvoiceWriteWithColumnRetry(
      {
        business_id: "biz-1",
        customer_id: "cust-1",
        customer_name_snapshot: "ACME",
        invoice_lines: [{ name: "Beans", qty: 1, price: 250 }],
        payment_method: "GCash",
        show_estimated_cwt: true,
        total: 250,
      },
      async (candidate) => {
        seenPayloads.push({ ...candidate });
        for (const col of missing) {
          if (col in candidate) {
            return {
              error: {
                code: "PGRST204",
                message: `Could not find the '${col}' column of 'invoices' in the schema cache`,
              },
            };
          }
        }
        return { error: null };
      },
    );

    expect(result.error).toBeNull();
    expect(result.strippedColumns).toEqual(["customer_name_snapshot", "show_estimated_cwt"]);
    const finalPayload = seenPayloads[seenPayloads.length - 1];
    expect(finalPayload).toMatchObject({
      business_id: "biz-1",
      customer_id: "cust-1",
      invoice_lines: [{ name: "Beans", qty: 1, price: 250 }],
      payment_method: "GCash",
      total: 250,
    });
    expect("customer_name_snapshot" in finalPayload).toBe(false);
    expect("show_estimated_cwt" in finalPayload).toBe(false);
  });

  it("refuses to strip core columns and stops immediately on non-schema errors", async () => {
    let attempts = 0;
    const coreRes = await runInvoiceWriteWithColumnRetry(
      { business_id: "biz-1", total: 100 },
      async () => {
        attempts += 1;
        return {
          error: {
            code: "42703",
            message: 'column "business_id" of relation "invoices" does not exist',
          },
        };
      },
    );
    expect(attempts).toBe(1);
    expect(coreRes.error).not.toBeNull();
    expect(coreRes.strippedColumns).toEqual([]);

    let rlsAttempts = 0;
    const rlsRes = await runInvoiceWriteWithColumnRetry(
      { business_id: "biz-1", total: 100, payment_method: "Cash" },
      async () => {
        rlsAttempts += 1;
        return {
          error: {
            code: "42501",
            message: "new row violates row-level security policy",
            details: "Check workspace permissions",
          },
        };
      },
    );
    expect(rlsAttempts).toBe(1);
    expect(extractErrorMessage(rlsRes.error, "Could not save invoice.")).toBe(
      "new row violates row-level security policy (Check workspace permissions)",
    );
  });

  it("keeps QT- and QUO- records strictly non-financial, detects legacy contamination, and generates sequential INV-/QT- numbers", () => {
    expect(isQuotationDocumentNumber("QT-2026-000001")).toBe(true);
    expect(isQuotationDocumentNumber("QUO-0004")).toBe(true);
    expect(isQuotationDocumentNumber("INV-2026-000001")).toBe(false);

    expect(
      resolveInvoiceLifecycleStatus({
        invoiceNumber: "QT-2026-000001",
        rawStatus: "paid",
        paid: 1500,
        total: 1500,
      }),
    ).toBe("Quotation");

    expect(
      resolveQuotationApprovalStatus({
        rawStatus: "quotation",
        meta: { v: 1, documentKind: "quotation", quotationStatus: "Accepted" },
      }),
    ).toBe("Accepted");
    expect(
      resolveQuotationApprovalStatus({
        rawStatus: "quotation",
        meta: {
          v: 1,
          documentKind: "quotation",
          quotationStatus: "Accepted",
          convertedInvoiceNumber: "INV-2026-000001",
        },
      }),
    ).toBe("Invoiced");

    // Backward-compatible decoding of legacy "Converted" status
    expect(
      resolveQuotationApprovalStatus({
        rawStatus: "converted",
        meta: { v: 1, documentKind: "quotation", quotationStatus: "Converted" },
      }),
    ).toBe("Invoiced");

    const contaminated = detectLegacyQuotationContamination({
      invoiceNumber: "QT-2026-000001",
      rawStatus: "paid",
      paid: 1500,
      paymentMethod: "Cash",
      meta: { v: 1, documentKind: "quotation", stockDeducted: true },
      items: [{ stockDeducted: true }],
    });
    expect(contaminated).toEqual({
      isContaminated: true,
      hasPayment: true,
      hasStockDeduction: true,
      legacyPaidAmount: 1500,
      legacyPaymentMethod: "Cash",
    });

    const convertedClean = detectLegacyQuotationContamination({
      invoiceNumber: "QT-2026-000001",
      rawStatus: "quotation",
      paid: 0,
      paymentMethod: null,
      meta: {
        v: 1,
        documentKind: "quotation",
        quotationStatus: "Converted",
        convertedInvoiceNumber: "INV-2026-000001",
      },
      items: [{ stockDeducted: false }],
    });
    expect(convertedClean.isContaminated).toBe(false);

    expect(computeNextSequentialDocNumber("INV", ["QT-2026-000005", "INV-2026-000002"], 2026)).toBe(
      "INV-2026-000003",
    );
    expect(computeNextSequentialDocNumber("INV", [], 2026)).toBe("INV-2026-000001");
    expect(computeNextSequentialDocNumber("QT", ["QUO-0004"], 2026)).toBe("QT-2026-000005");

    const qtHtml = renderPhSalesInvoiceHtml({
      invoiceNumber: "QT-2026-000001",
      issueDate: "2026-12-22",
      documentStatus: "PAID",
      quotationStatus: "Sent",
      paymentMethod: "Cash",
      sellerName: "Daraven Demo",
      sellerTin: "123-456-789-000",
      sellerAddress: "Makati City",
      isSellerVatRegistered: true,
      buyerName: "Acme Corp",
      itemsDescription: "Coffee Beans",
      grossTotal: 1500,
      vatableSales: 1339.29,
      vatAmount: 160.71,
      showEstimatedCwt: false,
    });
    expect(qtHtml).toContain("QUOTATION");
    expect(qtHtml).toContain("SENT");
    expect(qtHtml).not.toContain("Payment Method:");
    expect(qtHtml).not.toContain("PAID · Cash");

    const invHtml = renderPhSalesInvoiceHtml({
      invoiceNumber: "INV-2026-000001",
      issueDate: "2026-12-22",
      documentStatus: "Paid",
      sourceQuotationNumber: "QT-2026-000001",
      paymentMethod: "Cash",
      sellerName: "Daraven Demo",
      sellerTin: "123-456-789-000",
      sellerAddress: "Makati City",
      isSellerVatRegistered: true,
      buyerName: "Acme Corp",
      itemsDescription: "Coffee Beans",
      grossTotal: 1500,
      vatableSales: 1339.29,
      vatAmount: 160.71,
      showEstimatedCwt: false,
    });
    expect(invHtml).toContain("SALES INVOICE");
    expect(invHtml).toContain("Converted from QT-2026-000001");
    expect(invHtml).toContain("Payment Method:");
  });

  it("enforces strict Quotation action state machine, Partially Paid status, and per-register POS{N}- sequences", () => {
    expect(getQuotationActionState("Draft")).toMatchObject({
      canMarkSent: true,
      canMarkAccepted: false,
      canAcceptAndConvert: false,
      canConvert: false,
    });
    expect(getQuotationActionState("Sent")).toMatchObject({
      canMarkSent: false,
      canMarkAccepted: true,
      canAcceptAndConvert: true,
      canConvert: false,
    });
    expect(getQuotationActionState("Accepted")).toMatchObject({
      canMarkSent: false,
      canMarkAccepted: false,
      canAcceptAndConvert: false,
      canConvert: true,
    });
    for (const terminal of ["Declined", "Expired", "Invoiced"] as const) {
      expect(getQuotationActionState(terminal)).toMatchObject({
        canMarkSent: false,
        canMarkAccepted: false,
        canAcceptAndConvert: false,
        canConvert: false,
        isTerminal: true,
      });
    }
    expect(getQuotationActionState("Invoiced").showConvertedLink).toBe(true);

    // Partially Paid invoice lifecycle & overdue detection
    expect(
      resolveInvoiceLifecycleStatus({
        invoiceNumber: "INV-2026-000005",
        rawStatus: "unpaid",
        paid: 400,
        total: 1000,
        dueDate: "2020-01-01",
      }),
    ).toBe("Partially Paid");
    expect(
      isInvoiceOverdue({
        status: "Partially Paid",
        dueDate: "2020-01-01",
        amount: 1000,
        paid: 400,
      }),
    ).toBe(true);
    expect(getInvoiceStatusTone("Partially Paid")).toBe("accent");

    // Per-register POS{TerminalID}-{000000} sequencing
    expect(isPosReceiptNumber("POS1-000001")).toBe(true);
    expect(isPosReceiptNumber("INV-2026-000001")).toBe(false);
    expect(computeNextPosReceiptNumber(1, ["POS1-000001", "POS2-000009", "INV-2026-000050"])).toBe(
      "POS1-000002",
    );
    expect(computeNextPosReceiptNumber(2, ["POS1-000001", "POS2-000009"])).toBe("POS2-000010");
  });
});

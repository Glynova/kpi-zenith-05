import { describe, expect, it } from "vitest";

import { isMissingConversionRpcError, reconcileQuotationInvoiceLinks } from "./invoices";
import {
  buildBirReturnSummary,
  buildBookReport,
  bookReportToCsv,
  type BookSaleRecord,
} from "./tax/books";
import { createDefaultBusinessTaxProfile } from "./tax/packs";
import { aggregateSnapshotsToInvoices, analyzeSalesJournalProblems } from "./tax/reporting";

describe("Books of Accounts INV- alignment & Channel column", () => {
  const phVatProfile = {
    ...createDefaultBusinessTaxProfile("biz-1", { countryCode: "PH" }),
    taxStatus: "vat_registered" as const,
    tin: "123-456-789-000",
    legalEntityName: "Daraven Test Corp",
    registeredAddress: "Makati City",
    priceIncludesTax: true,
    numberSeriesConfig: { salesInvoicePrefix: "SI-" },
  };

  const posSales = [
    {
      id: "pos-1",
      receiptNo: "SI-000001",
      createdAt: "2026-12-20T09:00:00.000Z",
      customerName: "Walk-in",
      method: "Cash",
      items: [{ itemId: "p1", name: "Item A", qty: 1, price: 112 }],
      subtotal: 112,
      discountAmount: 0,
      total: 112,
      status: "Paid",
    },
  ];

  const billingInvoices = [
    {
      id: "qt-1",
      invoiceNumber: "QT-2026-000001",
      customerId: "c1",
      customerName: "Quote Only Corp",
      rawIssuedDate: "2026-12-20",
      amount: 50000,
      paid: 0,
      status: "Quotation",
      items: [{ name: "Non-financial estimate", qty: 1, price: 50000 }],
    },
    {
      id: "inv-16",
      invoiceNumber: "INV-2026-000016",
      customerId: "c2",
      customerName: "Acme Corp",
      customerTin: "222-333-444-000",
      rawIssuedDate: "2026-12-21",
      amount: 1120,
      paid: 500,
      status: "Partially Paid",
      paymentMethod: "Bank",
      vatRegisteredSnapshot: true,
      items: [{ name: "Wholesale Pack", qty: 1, price: 1120 }],
    },
    {
      id: "inv-17",
      invoiceNumber: "INV-2026-000017",
      customerId: "c3",
      customerName: "Beta Corp",
      customerTin: "555-666-777-000",
      rawIssuedDate: "2026-12-22",
      amount: 2240,
      paid: 0,
      status: "Unpaid",
      vatRegisteredSnapshot: true,
      items: [{ name: "Bulk Order", qty: 1, price: 2240 }],
    },
  ];

  it("merges finalized INV- invoices into frozenInvoices, excludes QT-, and tags Channel", () => {
    const frozen = aggregateSnapshotsToInvoices({
      snapshots: [],
      sales: posSales,
      billingInvoices,
      activeProfile: phVatProfile,
    });

    expect(frozen.map((f) => f.invoiceNo).sort()).toEqual([
      "INV-2026-000016",
      "INV-2026-000017",
      "SI-000001",
    ]);
    expect(frozen.some((f) => f.invoiceNo.startsWith("QT-"))).toBe(false);

    const sj = buildBookReport("sales_journal", {
      sales: [],
      purchases: [],
      expenses: [],
      journals: [],
      profile: phVatProfile,
      frozenInvoices: frozen,
    });

    expect(sj.columns).toContain("Channel");
    expect(sj.rows).toHaveLength(3);
    const byNo = new Map(sj.rows.map((r) => [String(r["Invoice no."]), r]));
    expect(byNo.get("SI-000001")?.Channel).toBe("POS");
    expect(byNo.get("INV-2026-000016")?.Channel).toBe("Invoice");
    expect(byNo.get("INV-2026-000017")?.Channel).toBe("Invoice");
    expect(sj.totals["VATable sales"]).toBe(3100);
    expect(sj.totals["Output VAT"]).toBe(372);

    const csv = bookReportToCsv(sj);
    expect(csv).toContain('"Channel"');
    expect(csv).toContain('"Invoice"');
    expect(csv).not.toContain("QT-2026-000001");
  });

  it("reflects partial and unpaid INV- balances accurately in Cash Receipts, AR Subsidiary, and returns", () => {
    const frozen = aggregateSnapshotsToInvoices({
      snapshots: [],
      sales: posSales,
      billingInvoices,
      activeProfile: phVatProfile,
    });
    const bookSales: BookSaleRecord[] = frozen.map((inv) => ({
      id: inv.id,
      receiptNo: inv.invoiceNo,
      date: inv.date,
      customerId: inv.customerId,
      customerName: inv.customerName,
      customerTin: inv.customerTaxId,
      method: inv.method,
      status: inv.status,
      vatableAmount: inv.vatableSales,
      vatAmount: inv.outputVat,
      vatExemptAmount: inv.vatExemptSales,
      zeroRatedAmount: inv.zeroRatedSales,
      statutoryDiscountAmount: inv.seniorPwdDiscount,
      total: inv.total,
      channel: inv.channel,
      paidAmount: inv.paidAmount,
    }));

    const cr = buildBookReport("cash_receipts", {
      sales: bookSales,
      purchases: [],
      expenses: [],
      journals: [],
      profile: phVatProfile,
    });
    // SI-000001 (112) + INV-2026-000016 partial payment (500) = 612; unpaid INV-2026-000017 excluded
    expect(cr.rows).toHaveLength(2);
    expect(cr.totals["Cash Debit"]).toBe(612);

    const ar = buildBookReport("ar_subsidiary", {
      sales: bookSales,
      purchases: [],
      expenses: [],
      journals: [],
      profile: phVatProfile,
    });
    const acme = ar.rows.find((r) => r.Customer === "Acme Corp");
    expect(acme?.["Total Billed"]).toBe(1120);
    expect(acme?.Collected).toBe(500);
    expect(acme?.["Open Receivable"]).toBe(620);

    const returns = buildBirReturnSummary("Dec 2026", phVatProfile, bookSales, [], []);
    expect(returns.vat2550Q.vatableSales).toBe(3100);
    expect(returns.vat2550Q.outputVat).toBe(372);
  });

  it("checks numbering patterns per series family without false mixed-format alerts", () => {
    const clean = aggregateSnapshotsToInvoices({
      snapshots: [],
      sales: posSales,
      billingInvoices,
      activeProfile: phVatProfile,
    });
    const problemsClean = analyzeSalesJournalProblems({
      invoices: clean,
      profile: phVatProfile,
    });
    expect(problemsClean.some((p) => p.code === "MIXED_NUMBER_FORMATS")).toBe(false);
    expect(problemsClean.some((p) => p.code === "SEQUENCE_GAP")).toBe(false);

    const gapped = aggregateSnapshotsToInvoices({
      snapshots: [],
      sales: posSales,
      billingInvoices: [
        billingInvoices[1],
        { ...billingInvoices[2], id: "inv-18", invoiceNumber: "INV-2026-000018" },
      ],
      activeProfile: phVatProfile,
    });
    const problemsGapped = analyzeSalesJournalProblems({
      invoices: gapped,
      profile: phVatProfile,
    });
    const gap = problemsGapped.find((p) => p.code === "SEQUENCE_GAP");
    expect(gap).toBeDefined();
    expect(gap?.invoiceNumbers).toContain("INV-2026-000017");
  });
});

describe("quotation-invoice link reconciliation & RPC error guard", () => {
  it("resolves stale quotation convertedInvoiceNumber from the authoritative linked invoice", () => {
    const records = [
      {
        id: "qt-1",
        invoiceNumber: "QT-2026-000001",
        status: "Quotation",
        quotationStatus: "Invoiced" as const,
        convertedInvoiceId: "inv-real",
        convertedInvoiceNumber: "INV-2026-000017",
      },
      {
        id: "inv-real",
        invoiceNumber: "INV-2026-000018",
        status: "Unpaid",
        sourceQuotationId: "qt-1",
        sourceQuotationNumber: "QT-2026-000001",
      },
    ];
    const reconciled = reconcileQuotationInvoiceLinks(records);
    expect(reconciled[0].convertedInvoiceNumber).toBe("INV-2026-000018");
    expect(reconciled[0].convertedInvoiceId).toBe("inv-real");
  });

  it("distinguishes missing RPC errors from real server errors", () => {
    expect(
      isMissingConversionRpcError({ code: "PGRST202", message: "Could not find the function" }),
    ).toBe(true);
    expect(isMissingConversionRpcError({ code: "42883", message: "function does not exist" })).toBe(
      true,
    );
    expect(isMissingConversionRpcError({ code: "23505", message: "duplicate key value" })).toBe(
      false,
    );
    expect(
      isMissingConversionRpcError({ code: "P0001", message: "Quotation already converted" }),
    ).toBe(false);
  });
});

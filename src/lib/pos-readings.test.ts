import { describe, expect, it } from "vitest";

import {
  buildEJournalCsvExport,
  buildEJournalEntries,
  buildEJournalTxtExport,
  buildReadingPreviewFromSales,
  computeAccumulatingGrandTotalSummary,
  computeExpectedDrawerCash,
  filterEJournalEntries,
  formatBirTin,
  formatReadingTapeLines,
  formatTenderLabel,
  getNextZReadingNumber,
  hasZReadingForDayAndRegister,
  isManualCashDrawerTransaction,
  saleToThermalReceiptPayload,
  type ReadingHeaderContext,
  type ReadingSaleInput,
  type XReadingRecord,
  type ZReadingRecord,
} from "@/lib/pos-readings";
import { formatCurrencyExact } from "@/lib/format";
import { buildReceiptPlainText } from "@/lib/thermal-printer";

const BASE_HEADER: ReadingHeaderContext = {
  shopName: "Manila Bakehouse",
  legalEntityName: "Manila Bakehouse Corp.",
  shopAddress: "123 Ayala Ave, Makati",
  tin: "123-456-789-000",
  taxStatusLabel: "VAT-Registered",
  complianceLines: ["PTU No.: FP012026-001-0001", "MIN: 26010100001"],
  currencyCode: "PHP",
  vatRegistered: true,
  timeZone: "UTC",
};

function makeSale(overrides: Partial<ReadingSaleInput> = {}): ReadingSaleInput {
  return {
    id: "sale-1",
    receiptNo: "SI-000001",
    createdAt: "2026-12-12T09:30:00.000Z",
    customerName: "Walk-in",
    cashierName: "Ana",
    method: "Cash",
    items: [{ name: "Sourdough Loaf", qty: 2, price: 280, taxCode: "V" }],
    subtotal: 560,
    discountAmount: 0,
    total: 560,
    status: "Paid",
    registerId: "reg-1",
    vatableAmount: 500,
    vatAmount: 60,
    vatExemptAmount: 0,
    zeroRatedAmount: 0,
    nonVatAmount: 0,
    ...overrides,
  };
}

describe("pos-readings", () => {
  describe("computeAccumulatingGrandTotalSummary", () => {
    it("accumulates running grand totals monotonically and keeps resetCounter at 0", () => {
      const sales: ReadingSaleInput[] = [
        makeSale({
          id: "s-prev",
          receiptNo: "SI-000009",
          createdAt: "2026-12-11T14:00:00.000Z",
          total: 1000,
          grandTotalBefore: 4000,
          grandTotalAfter: 5000,
        }),
        makeSale({
          id: "s-1",
          receiptNo: "SI-000010",
          createdAt: "2026-12-12T08:00:00.000Z",
          total: 560,
          grandTotalBefore: 5000,
          grandTotalAfter: 5560,
        }),
        makeSale({
          id: "s-2",
          receiptNo: "SI-000011",
          createdAt: "2026-12-12T10:15:00.000Z",
          total: 440,
          grandTotalBefore: 5560,
          grandTotalAfter: 6000,
        }),
        makeSale({
          id: "s-refund",
          receiptNo: "SI-000012",
          createdAt: "2026-12-12T11:00:00.000Z",
          total: 200,
          status: "Refunded",
        }),
      ];

      const summary = computeAccumulatingGrandTotalSummary({
        lastGrandTotal: 6000,
        sales,
        zReadings: [],
        businessDate: "2026-12-12",
        registerId: "reg-1",
        timeZone: "UTC",
      });

      expect(summary.resetCounter).toBe(0);
      expect(summary.dayOpeningGrandTotal).toBe(5000);
      expect(summary.dayMovement).toBe(1000);
      expect(summary.currentGrandTotal).toBe(6000);
      expect(summary.dayEndingGrandTotal).toBe(6000);
    });

    it("carries forward lastGrandTotal on a zero-sale day without resetting to 0", () => {
      const priorZ: ZReadingRecord = {
        id: "z-1",
        zNumber: 12,
        resetCounter: 0,
        readingDate: "2026-12-11",
        registerId: "reg-1",
        transactionCount: 15,
        beginningGrandTotal: 25000,
        endingGrandTotal: 32500,
        grossSales: 7500,
        vatableSales: 6696.43,
        vatAmount: 803.57,
        vatExemptSales: 0,
        zeroRatedSales: 0,
        nonVatSales: 0,
        discounts: 0,
        statutoryDiscounts: {},
        voids: 0,
        voidCount: 0,
        refunds: 0,
        netSales: 7500,
        paymentTotals: { Cash: 7500 },
        openingCash: 1000,
        expectedCash: 8500,
      };

      const summary = computeAccumulatingGrandTotalSummary({
        lastGrandTotal: 32500,
        sales: [],
        zReadings: [priorZ],
        businessDate: "2026-12-12",
        registerId: "reg-1",
        timeZone: "UTC",
      });

      expect(summary.currentGrandTotal).toBe(32500);
      expect(summary.dayOpeningGrandTotal).toBe(32500);
      expect(summary.dayMovement).toBe(0);
      expect(summary.dayEndingGrandTotal).toBe(32500);
      expect(summary.lastClosedZNumber).toBe(12);
    });
  });

  describe("hasZReadingForDayAndRegister", () => {
    const existing: Array<Pick<ZReadingRecord, "readingDate" | "registerId">> = [
      { readingDate: "2026-12-12", registerId: "reg-1" },
    ];

    it("blocks duplicate Z-Reading for the same date and register", () => {
      expect(hasZReadingForDayAndRegister(existing, "2026-12-12", "reg-1")).toBe(true);
    });

    it("allows Z-Reading for a different register on the same date or a new date", () => {
      expect(hasZReadingForDayAndRegister(existing, "2026-12-12", "reg-2")).toBe(false);
      expect(hasZReadingForDayAndRegister(existing, "2026-12-13", "reg-1")).toBe(false);
    });

    it("treats a business-wide null register Z-Reading as locking any register that day", () => {
      expect(
        hasZReadingForDayAndRegister(
          [{ readingDate: "2026-12-12", registerId: null }],
          "2026-12-12",
          "reg-1",
        ),
      ).toBe(true);
    });
  });

  describe("buildReadingPreviewFromSales", () => {
    it("computes tax splits, statutory discounts, tenders, refunds, and drawer cash", () => {
      const sales: ReadingSaleInput[] = [
        makeSale({
          id: "s-1",
          receiptNo: "SI-000101",
          subtotal: 560,
          discountAmount: 0,
          total: 560,
          method: "Cash",
          vatableAmount: 500,
          vatAmount: 60,
        }),
        makeSale({
          id: "s-2",
          receiptNo: "SI-000102",
          subtotal: 224,
          discountLabel: "Senior Citizen 20%",
          discountAmount: 40,
          total: 160,
          method: "GCash",
          vatableAmount: 0,
          vatAmount: 0,
          vatExemptAmount: 160,
        }),
        makeSale({
          id: "s-3",
          receiptNo: "SI-000103",
          subtotal: 100,
          discountAmount: 0,
          total: 100,
          method: "Cash",
          status: "Refunded",
        }),
        makeSale({
          id: "s-other-reg",
          receiptNo: "SI-999999",
          registerId: "reg-2",
          subtotal: 999,
          total: 999,
        }),
      ];

      const preview = buildReadingPreviewFromSales({
        kind: "z",
        readingDate: "2026-12-12",
        periodStart: "2026-12-12T00:00:00.000Z",
        periodEnd: "2026-12-12T23:59:59.000Z",
        nextCounter: 4,
        beginningGrandTotal: 10000,
        registerId: "reg-1",
        registerName: "Front Till",
        generatedBy: "Maria",
        sales,
        openingCash: 2000,
        cashAdded: 500,
        cashRemoved: 200,
        countedCash: 2800,
        vatRegistered: true,
      });

      expect(preview.resetCounter).toBe(0);
      expect(preview.counter).toBe(4);
      expect(preview.transactionCount).toBe(2);
      expect(preview.beginningInvoice).toBe("SI-000101");
      expect(preview.endingInvoice).toBe("SI-000103");
      expect(preview.grossSales).toBe(784);
      expect(preview.discounts).toBe(40);
      expect(preview.statutoryDiscounts["Senior Citizen 20%"]).toBe(40);
      expect(preview.vatableSales).toBe(500);
      expect(preview.vatAmount).toBe(60);
      expect(preview.vatExemptSales).toBe(160);
      expect(preview.refunds).toBe(100);
      expect(preview.voidCount).toBe(1);
      expect(preview.netSales).toBe(620);
      expect(preview.paymentTotals).toEqual({ Cash: 560, GCash: 160 });
      expect(preview.cashSales).toBe(560);
      expect(preview.cashRefunds).toBe(100);
      expect(preview.expectedCash).toBe(2760);
      expect(preview.countedCash).toBe(2800);
      expect(preview.cashVariance).toBe(40);
      expect(preview.beginningGrandTotal).toBe(10000);
      expect(preview.endingGrandTotal).toBe(10720);
    });
  });

  describe("formatReadingTapeLines", () => {
    it("formats Z-Reading with non-resettable counter and omits blank compliance lines", () => {
      const z: ZReadingRecord = {
        id: "z-1",
        zNumber: 5,
        resetCounter: 0,
        readingDate: "2026-12-12",
        registerId: "reg-1",
        registerName: "Main Till",
        beginningInvoice: "SI-000001",
        endingInvoice: "SI-000025",
        transactionCount: 25,
        beginningGrandTotal: 15000,
        endingGrandTotal: 22500,
        grossSales: 7500,
        vatableSales: 6696.43,
        vatAmount: 803.57,
        vatExemptSales: 0,
        zeroRatedSales: 0,
        nonVatSales: 0,
        discounts: 0,
        statutoryDiscounts: {},
        voids: 0,
        voidCount: 0,
        refunds: 0,
        netSales: 7500,
        paymentTotals: { Cash: 5000, Card: 2500 },
        openingCash: 1000,
        expectedCash: 6000,
        countedCash: 6000,
        cashVariance: 0,
        generatedByName: "Manager",
      };

      const lines = formatReadingTapeLines({
        kind: "z",
        reading: z,
        header: {
          ...BASE_HEADER,
          complianceLines: ["", "PTU No.: FP012026-001-0001"],
        },
      });
      const text = lines.join("\n");

      expect(text).toContain("Z-Reading No.: Z-0005");
      expect(text).toContain("Reset Counter: 0 (Non-Resettable)");
      expect(text).toContain("PTU No.: FP012026-001-0001");
      expect(text).toContain("Beginning Invoice: SI-000001");
      expect(text).toContain("Ending Invoice: SI-000025");
      expect(text).toContain("Beginning Grand Total:");
      expect(text).toContain("Ending Grand Total:");
    });
  });

  describe("E-Journal unification, filtering, and exports", () => {
    const xReading: XReadingRecord = {
      id: "x-1",
      xNumber: 2,
      readingDate: "2026-12-12",
      registerId: "reg-1",
      registerName: "Front Till",
      periodStart: "2026-12-12T08:00:00.000Z",
      periodEnd: "2026-12-12T12:00:00.000Z",
      beginningInvoice: "SI-000001",
      endingInvoice: "SI-000002",
      transactionCount: 1,
      beginningGrandTotal: 1000,
      endingGrandTotal: 1560,
      grossSales: 560,
      vatableSales: 500,
      vatAmount: 60,
      vatExemptSales: 0,
      zeroRatedSales: 0,
      nonVatSales: 0,
      discounts: 0,
      statutoryDiscounts: {},
      voids: 0,
      voidCount: 0,
      refunds: 0,
      netSales: 560,
      paymentTotals: { Cash: 560 },
      openingCash: 1000,
      cashAdded: 0,
      cashRemoved: 0,
      expectedCash: 1560,
      generatedByName: "Cashier 1",
      createdAt: "2026-12-12T12:00:00.000Z",
    };

    const zReading: ZReadingRecord = {
      id: "z-1",
      zNumber: 1,
      resetCounter: 0,
      readingDate: "2026-12-12",
      registerId: "reg-1",
      registerName: "Front Till",
      beginningInvoice: "SI-000001",
      endingInvoice: "SI-000002",
      transactionCount: 1,
      beginningGrandTotal: 1000,
      endingGrandTotal: 1560,
      grossSales: 560,
      vatableSales: 500,
      vatAmount: 60,
      vatExemptSales: 0,
      zeroRatedSales: 0,
      nonVatSales: 0,
      discounts: 0,
      statutoryDiscounts: {},
      voids: 0,
      voidCount: 0,
      refunds: 0,
      netSales: 560,
      paymentTotals: { Cash: 560 },
      openingCash: 1000,
      expectedCash: 1560,
      generatedByName: "Manager",
      createdAt: "2026-12-12T22:00:00.000Z",
    };

    it("unifies sales, refunds, X-Readings, and Z-Readings and filters cleanly", () => {
      const entries = buildEJournalEntries({
        sales: [
          makeSale({
            id: "s-1",
            receiptNo: "SI-000001",
            createdAt: "2026-12-12T09:00:00.000Z",
            customerName: "=SUM(A1:A5)",
            cashierName: "+CMD",
          }),
          makeSale({
            id: "s-2",
            receiptNo: "SI-000002",
            createdAt: "2026-12-12T10:00:00.000Z",
            status: "Refunded",
            total: 120,
          }),
        ],
        xReadings: [xReading],
        zReadings: [zReading],
        registerNamesById: new Map([["reg-1", "Front Till"]]),
        header: BASE_HEADER,
      });

      expect(entries.map((e) => e.entryType)).toEqual(["z_reading", "x_reading", "refund", "sale"]);

      expect(filterEJournalEntries(entries, { type: "x_reading" })).toHaveLength(1);
      expect(filterEJournalEntries(entries, { type: "refund" })[0]?.netAmount).toBe(-120);
      expect(filterEJournalEntries(entries, { query: "X-0002" })).toHaveLength(1);
      expect(
        filterEJournalEntries(entries, { fromDate: "2026-12-13", toDate: "2026-12-13" }),
      ).toHaveLength(0);

      const txt = buildEJournalTxtExport(entries, {
        shopName: BASE_HEADER.shopName,
        tin: BASE_HEADER.tin,
        currentGrandTotal: 1560,
        currencyCode: "PHP",
      });
      expect(txt).toContain("ELECTRONIC JOURNAL (E-JOURNAL) AUDIT TAPE");
      expect(txt).toContain("X-0002");
      expect(txt).toContain("Z-0001");
      expect(txt).toContain("REFUNDED / VOIDED");

      const csv = buildEJournalCsvExport(entries);
      expect(csv).toContain('"\'=SUM(A1:A5)"');
      expect(csv).toContain('"\'+CMD"');
    });

    it("keeps Non-VAT reprint payloads free of 12% VAT when snapshots are missing", () => {
      const nonVatHeader: ReadingHeaderContext = {
        ...BASE_HEADER,
        countryCode: "PH",
        taxStatus: "non_vat",
        taxStatusLabel: "Non-VAT",
        vatRegistered: false,
        showVat: true,
      };
      const nonVatSale = makeSale({
        id: "nv-1",
        receiptNo: "SI-000777",
        total: 100,
        subtotal: 100,
        vatableAmount: 0,
        vatAmount: 0,
        nonVatAmount: 100,
        tax: 0,
      });

      const payload = saleToThermalReceiptPayload(nonVatSale, nonVatHeader);
      expect(payload.taxStatus).toBe("non_vat");
      expect(payload.isVatRegistered).toBe(false);
      expect(payload.taxBreakdown).toEqual([{ label: "Non-VAT sales", amount: 100 }]);
      const plainText = buildReceiptPlainText(payload);
      expect(plainText).toContain("Non-VAT TIN: 123-456-789-000");
      expect(plainText).toContain("Non-VAT sales");
      expect(plainText).not.toContain("VAT Reg TIN");
      expect(plainText).not.toContain("12% VAT");
      expect(plainText).not.toContain("VATable sales");
    });

    it("allocates split paymentBreakdown legs to Cash, GCash, and Card tenders in reading previews", () => {
      const splitSale = makeSale({
        id: "s-split",
        receiptNo: "SI-000888",
        createdAt: "2026-12-12T10:00:00.000Z",
        method: "Split",
        paymentBreakdown: [
          { method: "Cash", amount: 180 },
          { method: "GCash", amount: 120, reference: "EW-991" },
        ],
        subtotal: 300,
        total: 300,
      });

      const preview = buildReadingPreviewFromSales({
        kind: "x",
        readingDate: "2026-12-12",
        periodStart: "2026-12-12T00:00:00.000Z",
        periodEnd: "2026-12-12T23:59:59.000Z",
        nextCounter: 1,
        beginningGrandTotal: 0,
        registerId: "reg-1",
        generatedBy: "Cashier",
        sales: [splitSale],
        openingCash: 1000,
        vatRegistered: true,
      });

      expect(preview.paymentTotals).toEqual({ Cash: 180, GCash: 120 });
      expect(preview.expectedCash).toBe(1180);

      const receipt = saleToThermalReceiptPayload(splitSale, BASE_HEADER);
      expect(receipt.paymentMethod).toBe("Split (Cash + E-wallet)");
      expect(receipt.paymentBreakdown).toEqual([
        { method: "Cash", amount: 180 },
        { method: "GCash", amount: 120, reference: "EW-991" },
      ]);
    });

    it("preserves serialized item SN lines in receipt payloads and E-Journal tapes", () => {
      const serialSale = makeSale({
        id: "sale-sn-journal",
        receiptNo: "SI-0099",
        items: [
          { name: "Handheld Scanner", qty: 2, price: 1500, serialNumbers: ["SN001", "SN002"] },
        ],
        subtotal: 3000,
        total: 3000,
      });

      const receipt = saleToThermalReceiptPayload(serialSale, BASE_HEADER);
      expect(receipt.items[0]?.serialNumbers).toEqual(["SN001", "SN002"]);

      const entries = buildEJournalEntries({
        sales: [serialSale],
        xReadings: [],
        zReadings: [],
        header: BASE_HEADER,
      });
      expect(entries[0]?.tapeText).toContain("  SN: SN001, SN002");
    });
  });

  describe("Daily Close reconciliation, sequential numbering, and BIR POS header", () => {
    it("matches expected cash between preview and Z-Reading tape to the exact centavo", () => {
      const preview = buildReadingPreviewFromSales({
        kind: "z",
        readingDate: "2026-12-21",
        periodStart: "2026-12-21T00:00:00.000Z",
        periodEnd: "2026-12-21T23:59:59.000Z",
        nextCounter: 1,
        beginningGrandTotal: 0,
        registerId: "reg-1",
        registerName: "Main till",
        generatedBy: "Manager",
        sales: [
          makeSale({
            id: "s-cash",
            receiptNo: "SALE-2026-000001",
            method: "cash",
            subtotal: 697.5,
            total: 697.5,
            vatableAmount: 622.77,
            vatAmount: 74.73,
          }),
          makeSale({
            id: "s-ewallet",
            receiptNo: "SALE-2026-000002",
            method: "digital_wallet",
            subtotal: 8322.5,
            total: 8322.5,
          }),
        ],
        openingCash: 0,
        cashAdded: 0,
        cashRemoved: 0,
        countedCash: 697.5,
      });

      expect(preview.expectedCash).toBe(697.5);
      expect(
        computeExpectedDrawerCash({
          openingCash: 0,
          cashSales: 697.5,
          cashAdded: 0,
          cashRemoved: 0,
          cashRefunds: 0,
        }),
      ).toBe(697.5);

      const tape = formatReadingTapeLines({
        kind: "z",
        reading: {
          ...preview,
          id: "z-test-1",
          zNumber: 1,
          generatedByName: "Manager",
        },
        header: {
          ...BASE_HEADER,
          tin: "123456789",
          tinBranchCode: "001",
          min: "26010100001-OVR",
          serialNumber: "SN-TERMINAL-01",
          ptuNo: "PTU-2026-001",
          complianceLines: ["PTU No.: OLD-PTU", "MIN: OLD-MIN"],
        },
      }).join("\n");

      expect(tape).toContain("TIN: 123-456-789-001");
      expect(tape).toContain("MIN: OLD-MIN");
      expect(tape).toContain("S/N: SN-TERMINAL-01");
      expect(tape).toContain("Digital Wallet: ₱8,322.50");
      expect(tape).toContain("Cash: ₱697.50");
      expect(tape).toContain("Cash Sales: ₱697.50");
      expect(tape).toContain("Cash Added (Pay-Ins): ₱0.00");
      expect(tape).toContain("Expected Cash: ₱697.50");
      expect(tape).toContain("Counted Cash: ₱697.50");
      expect(tape).toContain("Variance: ₱0.00");
      expect(tape).not.toContain("digital_wallet");
    });

    it("excludes automatic cash sale rows from manual pay-in totals", () => {
      expect(
        isManualCashDrawerTransaction({
          type: "in",
          category: "sales",
          description: "Cash from SALE-0001",
        }),
      ).toBe(false);
      expect(
        isManualCashDrawerTransaction({
          type: "in",
          category: null,
          description: "Cash from SALE-0002",
        }),
      ).toBe(false);
      expect(
        isManualCashDrawerTransaction({
          type: "cash_in",
          category: null,
          description: "Change coins",
        }),
      ).toBe(true);
      expect(
        isManualCashDrawerTransaction({
          type: "cash_out",
          category: null,
          description: "Safe drop",
        }),
      ).toBe(true);
    });

    it("increments Z-Reading numbers monotonically and blocks duplicate closes unless a new shift opened", () => {
      const legacyDupes = [
        {
          id: "z-a",
          zNumber: 1,
          readingDate: "2026-12-21",
          registerId: "reg-1",
          createdAt: "2026-12-21T10:00:00.000Z",
        },
        {
          id: "z-b",
          zNumber: 1,
          readingDate: "2026-12-21",
          registerId: "reg-1",
          createdAt: "2026-12-21T11:00:00.000Z",
        },
      ];

      expect(getNextZReadingNumber(legacyDupes, "reg-1")).toBe(2);
      expect(
        hasZReadingForDayAndRegister(legacyDupes, "2026-12-21", "reg-1", {
          id: "reg-1",
          status: "closed",
          openedAt: "2026-12-21T08:00:00.000Z",
        }),
      ).toBe(true);
      expect(
        hasZReadingForDayAndRegister(legacyDupes, "2026-12-21", "reg-1", {
          id: "reg-1",
          status: "open",
          openedAt: "2026-12-21T10:30:00.000Z",
        }),
      ).toBe(true);
      expect(
        hasZReadingForDayAndRegister(legacyDupes, "2026-12-21", "reg-1", {
          id: "reg-1",
          status: "open",
          openedAt: "2026-12-21T12:00:00.000Z",
        }),
      ).toBe(false);
    });

    it("formats exact 2-decimal currency amounts, TINs, and tender labels cleanly", () => {
      expect(formatCurrencyExact(697.5, "PHP")).toBe("₱697.50");
      expect(formatCurrencyExact(8322.5, "PHP")).toBe("₱8,322.50");
      expect(formatCurrencyExact(16976.5, "PHP")).toBe("₱16,976.50");
      expect(formatCurrencyExact(0, "PHP")).toBe("₱0.00");
      expect(formatBirTin("123456789")).toBe("123-456-789-000");
      expect(formatBirTin("123456789005")).toBe("123-456-789-005");
      expect(formatTenderLabel("digital_wallet")).toBe("Digital Wallet");
      expect(formatTenderLabel("cash")).toBe("Cash");
      expect(formatTenderLabel("card")).toBe("Card");
    });
  });
});

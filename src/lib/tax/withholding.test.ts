import { describe, expect, it } from "vitest";

import { COUNTRY_PACKS, SEEDED_WITHHOLDING_CATEGORIES } from "@/lib/tax/packs";
import type { BusinessWithholdingAtc, CwtCollectionRecord } from "@/lib/tax/types";
import {
  buildApEwtJournalLines,
  buildArCwtJournalLines,
  buildForm0619ECsv,
  buildForm0619ESummary,
  buildForm2307QuarterData,
  buildQapCsv,
  buildQapSchedule,
  buildSawtCsv,
  calculatePhWithholdingBreakdown,
  filterSawtCollectionsByQuarter,
  formatPhTin,
  getQuarterFromDate,
  getQuarterRange,
  isTwaLockedAtc,
  isTwaOnlyAtc,
  isValidPhTin,
  mergeEffectivePhAtcs,
  PH_GL_ACCOUNTS,
  renderForm2307Html,
  renderPhSalesInvoiceHtml,
  type WithholdingPayableDocument,
} from "@/lib/tax/withholding";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

describe("Philippine Withholding Tax (EWT & CWT) engine", () => {
  describe("calculatePhWithholdingBreakdown", () => {
    it("computes VAT-exclusive tax base for VAT-registered entities (12% VAT)", () => {
      const result = calculatePhWithholdingBreakdown({
        grossAmount: 11200,
        isVatRegistered: true,
        subjectToWithholding: true,
        atcCode: "WC160",
        atcName: "Purchase of Services / Contractors",
        atcRate: 2,
      });

      expect(result.taxBase).toBe(10000);
      expect(result.vatAmount).toBe(1200);
      expect(result.withholdingRate).toBe(2);
      expect(result.withholdingAmount).toBe(200);
      expect(result.netCashAmount).toBe(11000);
      expect(round2(result.netCashAmount + result.withholdingAmount)).toBe(result.grossAmount);
    });

    it("computes tax base on full gross for Non-VAT entities", () => {
      const result = calculatePhWithholdingBreakdown({
        grossAmount: 10000,
        isVatRegistered: false,
        subjectToWithholding: true,
        atcCode: "WC100",
        atcName: "Rentals (Real/Personal Property)",
        atcRate: 5,
      });

      expect(result.taxBase).toBe(10000);
      expect(result.vatAmount).toBe(0);
      expect(result.withholdingRate).toBe(5);
      expect(result.withholdingAmount).toBe(500);
      expect(result.netCashAmount).toBe(9500);
      expect(round2(result.netCashAmount + result.withholdingAmount)).toBe(result.grossAmount);
    });

    it("preserves netCashAmount + withholdingAmount === grossAmount across uneven centavo totals", () => {
      const amounts = [3333.33, 1234.56, 999.99, 15000.01];
      for (const grossAmount of amounts) {
        for (const isVatRegistered of [true, false]) {
          for (const atcRate of [1, 2, 5, 10, 15]) {
            const breakdown = calculatePhWithholdingBreakdown({
              grossAmount,
              isVatRegistered,
              subjectToWithholding: true,
              atcCode: "WI010",
              atcRate,
            });
            expect(round2(breakdown.netCashAmount + breakdown.withholdingAmount)).toBe(
              breakdown.grossAmount,
            );
            expect(round2(breakdown.taxBase + breakdown.vatAmount)).toBe(breakdown.grossAmount);
          }
        }
      }
    });

    it("returns zero withholding when subjectToWithholding is false", () => {
      const result = calculatePhWithholdingBreakdown({
        grossAmount: 11200,
        isVatRegistered: true,
        subjectToWithholding: false,
        atcCode: "WC160",
        atcRate: 2,
      });

      expect(result.taxBase).toBe(10000);
      expect(result.vatAmount).toBe(1200);
      expect(result.withholdingAmount).toBe(0);
      expect(result.netCashAmount).toBe(11200);
      expect(result.atcCode).toBeNull();
    });
  });

  describe("Top Withholding Agent (TWA) gating & BIR ATC master table", () => {
    it("locks WC158, WI158, WC160, WI160 unless TWA is enabled", () => {
      for (const code of ["WC158", "WI158", "WC160", "WI160"]) {
        expect(isTwaOnlyAtc(code)).toBe(true);
        expect(isTwaLockedAtc(code, false)).toBe(true);
        expect(isTwaLockedAtc(code, true)).toBe(false);
      }

      for (const nonTwaCode of ["WC100", "WI100", "WI010", "WI011", "WC010", "WC011"]) {
        expect(isTwaOnlyAtc(nonTwaCode)).toBe(false);
        expect(isTwaLockedAtc(nonTwaCode, false)).toBe(false);
        expect(isTwaLockedAtc(nonTwaCode, true)).toBe(false);
      }
    });

    it("merges seeded BIR ATCs with tenant overrides and custom codes", () => {
      const customAtcs: BusinessWithholdingAtc[] = [
        {
          id: "b-atc-1",
          businessId: "biz-ph",
          atcCode: "WC160",
          name: "Purchase of Services (Updated Label)",
          rate: 2,
          appliesTo: "services",
          payeeType: "corporate",
          formCode: "2307",
          isTwaOnly: true,
          isActive: true,
          isArchived: false,
          issuanceNote: "Custom note",
        },
        {
          id: "b-atc-2",
          businessId: "biz-ph",
          atcCode: "WC515",
          name: "Custom EWT Broker Commission",
          rate: 10,
          appliesTo: "professional",
          payeeType: "corporate",
          formCode: "2307",
          isTwaOnly: false,
          isActive: true,
          isArchived: false,
          issuanceNote: "Brokerage",
        },
      ];

      const merged = mergeEffectivePhAtcs(SEEDED_WITHHOLDING_CATEGORIES, customAtcs);
      const codes = merged.map((a) => a.atcCode);

      expect(codes).toContain("WC158");
      expect(codes).toContain("WI158");
      expect(codes).toContain("WC160");
      expect(codes).toContain("WI160");
      expect(codes).toContain("WC100");
      expect(codes).toContain("WI100");
      expect(codes).toContain("WI010");
      expect(codes).toContain("WI011");
      expect(codes).toContain("WC010");
      expect(codes).toContain("WC011");
      expect(codes).toContain("WC515");

      const wc160 = merged.find((a) => a.atcCode === "WC160");
      expect(wc160?.name).toBe("Purchase of Services (Updated Label)");
      const wc515 = merged.find((a) => a.atcCode === "WC515");
      expect(wc515?.isCustom).toBe(true);
    });
  });

  describe("Double-entry GL Journal Line generation", () => {
    it("balances debits and credits for VAT-registered AP bill with EWT", () => {
      const breakdown = calculatePhWithholdingBreakdown({
        grossAmount: 22400,
        isVatRegistered: true,
        subjectToWithholding: true,
        atcCode: "WC158",
        atcRate: 1,
      });

      const lines = buildApEwtJournalLines({
        breakdown,
        supplierId: "sup-1",
        supplierName: "Metro Packaging Corp.",
        settlementMode: "ap",
      });

      const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
      const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));

      expect(totalDebit).toBe(22400);
      expect(totalCredit).toBe(22400);
      expect(
        lines.find((l) => l.accountCode === PH_GL_ACCOUNTS.EXPENSE_OR_PURCHASES.code)?.debit,
      ).toBe(20000);
      expect(lines.find((l) => l.accountCode === PH_GL_ACCOUNTS.INPUT_VAT.code)?.debit).toBe(2400);
      expect(lines.find((l) => l.accountCode === PH_GL_ACCOUNTS.EWT_PAYABLE.code)?.credit).toBe(
        200,
      );
      expect(
        lines.find((l) => l.accountCode === PH_GL_ACCOUNTS.ACCOUNTS_PAYABLE.code)?.credit,
      ).toBe(22200);
    });

    it("balances debits and credits for Non-VAT cash expense with EWT", () => {
      const breakdown = calculatePhWithholdingBreakdown({
        grossAmount: 15000,
        isVatRegistered: false,
        subjectToWithholding: true,
        atcCode: "WI010",
        atcRate: 5,
      });

      const lines = buildApEwtJournalLines({
        breakdown,
        supplierName: "Atty. Santos",
        settlementMode: "cash",
      });

      const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
      const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));

      expect(totalDebit).toBe(15000);
      expect(totalCredit).toBe(15000);
      expect(lines.some((l) => l.accountCode === PH_GL_ACCOUNTS.INPUT_VAT.code)).toBe(false);
      expect(lines.find((l) => l.accountCode === PH_GL_ACCOUNTS.CASH_OR_BANK.code)?.credit).toBe(
        14250,
      );
    });

    it("balances debits and credits for AR / Invoice CWT collection (Dr Cash + Dr CWT Asset / Cr AR)", () => {
      const lines = buildArCwtJournalLines({
        grossSettled: 56000,
        cashCollected: 55000,
        cwtAmount: 1000,
        atcCode: "WC160",
        customerId: "cust-1",
        customerName: "Makati Retail Holdings Inc.",
      });

      const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
      const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));

      expect(totalDebit).toBe(56000);
      expect(totalCredit).toBe(56000);
      expect(lines.find((l) => l.accountCode === PH_GL_ACCOUNTS.CASH_OR_BANK.code)?.debit).toBe(
        55000,
      );
      expect(
        lines.find((l) => l.accountCode === PH_GL_ACCOUNTS.CWT_RECEIVABLE_ASSET.code)?.debit,
      ).toBe(1000);
      expect(
        lines.find((l) => l.accountCode === PH_GL_ACCOUNTS.ACCOUNTS_RECEIVABLE.code)?.credit,
      ).toBe(56000);
    });
  });

  describe("TIN validation & BIR Form 2307 / Sales Invoice HTML", () => {
    it("formats 9-digit and 12-digit Philippine TINs cleanly", () => {
      expect(formatPhTin("123456789")).toBe("123-456-789-000");
      expect(formatPhTin("123456789001")).toBe("123-456-789-001");
      expect(isValidPhTin("123-456-789")).toBe(true);
      expect(isValidPhTin("12345")).toBe(false);
    });

    it("allocates quarter months accurately in Form 2307 and escapes HTML entities", () => {
      expect(getQuarterFromDate("2026-05-18")).toEqual({ year: 2026, quarter: 2 });
      expect(getQuarterRange(2026, 2)).toEqual({
        periodFrom: "2026-04-01",
        periodTo: "2026-06-30",
        monthNumbers: [4, 5, 6],
      });

      const docs: WithholdingPayableDocument[] = [
        {
          id: "bill-1",
          reference: "BILL-101",
          date: "2026-04-12",
          payeeName: 'Acme <Supplies> & "Co"',
          payeeTin: "987654321000",
          payeeAddress: "Makati City",
          atcCode: "WC158",
          natureOfIncomePayment: "Purchase of Goods",
          taxBaseAmount: 10000,
          rate: 1,
          withholdingAmount: 100,
          grossAmount: 11200,
          vatAmount: 1200,
          netPayableAmount: 11100,
          sourceType: "ap_bill",
        },
        {
          id: "bill-2",
          reference: "BILL-102",
          date: "2026-06-20",
          payeeName: 'Acme <Supplies> & "Co"',
          payeeTin: "987654321000",
          payeeAddress: "Makati City",
          atcCode: "WC158",
          natureOfIncomePayment: "Purchase of Goods",
          taxBaseAmount: 5000,
          rate: 1,
          withholdingAmount: 50,
          grossAmount: 5600,
          vatAmount: 600,
          netPayableAmount: 5550,
          sourceType: "ap_bill",
        },
      ];

      const payload = buildForm2307QuarterData({
        certificateNumber: "2307-2026-0001",
        payorName: "Daraven Test Corp",
        payorTin: "123456789000",
        payorAddress: "BGC Taguig",
        payeeName: 'Acme <Supplies> & "Co"',
        payeeTin: "987654321000",
        payeeAddress: "Makati City",
        referenceDate: "2026-05-01",
        documents: docs,
      });

      expect(payload.quarter).toBe(2);
      expect(payload.rows).toHaveLength(1);
      expect(payload.rows[0].month1Amount).toBe(10000);
      expect(payload.rows[0].month2Amount).toBe(0);
      expect(payload.rows[0].month3Amount).toBe(5000);
      expect(payload.totalIncomeAmount).toBe(15000);
      expect(payload.totalTaxWithheld).toBe(150);

      const html = renderForm2307Html(payload);
      expect(html).toContain("BIR Form No. 2307");
      expect(html).toContain("2307-2026-0001");
      expect(html).toContain("Acme &lt;Supplies&gt; &amp; &quot;Co&quot;");
      expect(html).not.toContain("<Supplies>");
    });

    it("renders Sales Invoice HTML with optional Estimated Less: CWT disclosure", () => {
      const html = renderPhSalesInvoiceHtml({
        invoiceNumber: "SI-00012",
        issueDate: "2026-12-12",
        sellerName: "Daraven Services Inc.",
        sellerTin: "111222333000",
        sellerAddress: "Pasig City",
        isSellerVatRegistered: true,
        buyerName: "Top Agent Client Corp.",
        buyerTin: "444555666000",
        itemsDescription: "Annual Consulting Retainer",
        grossTotal: 11200,
        vatableSales: 10000,
        vatAmount: 1200,
        showEstimatedCwt: true,
        estimatedCwtAtc: "WC160",
        estimatedCwtRate: 2,
        estimatedCwtAmount: 200,
      });

      expect(html).toContain("SALES INVOICE");
      expect(html).toContain("SI-00012");
      expect(html).toContain("Estimated Less: Withholding Tax (WC160 2%)");
      expect(html).toContain("Estimated Net Collectible");
    });
  });

  describe("0619-E, 1601-EQ / QAP, SAWT summaries & CSV formula-injection neutralization", () => {
    const sampleDocs: WithholdingPayableDocument[] = [
      {
        id: "d-1",
        reference: "EXP-001",
        date: "2026-04-08",
        payeeName: "=SUM(1,2)",
        payeeTin: "111222333000",
        atcCode: "WC160",
        natureOfIncomePayment: "Purchase of Services",
        taxBaseAmount: 10000,
        rate: 2,
        withholdingAmount: 200,
        grossAmount: 11200,
        vatAmount: 1200,
        netPayableAmount: 11000,
        sourceType: "expense",
      },
      {
        id: "d-2",
        reference: "BILL-002",
        date: "2026-05-14",
        payeeName: "Legit Vendor Inc.",
        payeeTin: "222333444000",
        atcCode: "WC100",
        natureOfIncomePayment: "Rentals",
        taxBaseAmount: 20000,
        rate: 5,
        withholdingAmount: 1000,
        grossAmount: 20000,
        vatAmount: 0,
        netPayableAmount: 19000,
        sourceType: "ap_bill",
      },
    ];

    it("groups 0619-E monthly remittance & QAP quarterly payee schedule and escapes formula cells", () => {
      const mSummary = buildForm0619ESummary(sampleDocs, "2026-04");
      expect(mSummary.rows).toHaveLength(1);
      expect(mSummary.totalTaxWithheld).toBe(200);

      const mCsv = buildForm0619ECsv(mSummary.rows, "=CMD|evil", "2026-04");
      expect(mCsv).toContain("'=CMD|evil");

      const qap = buildQapSchedule(sampleDocs, 2026, 2);
      expect(qap.rows).toHaveLength(2);
      expect(qap.totalTaxBase).toBe(30000);
      expect(qap.totalTaxWithheld).toBe(1200);

      const qapCsv = buildQapCsv(qap.rows, "Safe Business", 2026, 2);
      expect(qapCsv).toContain("'=SUM(1,2)");
    });

    it("filters SAWT CWT collections by quarter and escapes spreadsheet formulas", () => {
      const collections: CwtCollectionRecord[] = [
        {
          id: "cwt-1",
          businessId: "biz-ph",
          sourceType: "invoice",
          customerName: "+MALICIOUS()",
          customerTin: "555666777000",
          documentNumber: "SI-009",
          collectionDate: "2026-05-22",
          paymentMethod: "Bank Transfer",
          grossSettled: 11200,
          cashCollected: 11000,
          taxBaseAmount: 10000,
          cwtAtcCode: "WC160",
          cwtRate: 2,
          cwtAmount: 200,
          form2307Ref: "2307-CLIENT-9",
          certificateStatus: "collected",
        },
        {
          id: "cwt-2",
          businessId: "biz-ph",
          sourceType: "ar_balance",
          customerName: "Q3 Customer",
          collectionDate: "2026-07-02",
          paymentMethod: "Cash",
          grossSettled: 5000,
          cashCollected: 4750,
          taxBaseAmount: 5000,
          cwtAtcCode: "WC100",
          cwtRate: 5,
          cwtAmount: 250,
          certificateStatus: "pending_2307",
        },
      ];

      const q2 = filterSawtCollectionsByQuarter(collections, 2026, 2);
      expect(q2).toHaveLength(1);
      expect(q2[0].id).toBe("cwt-1");

      const sawtCsv = buildSawtCsv(q2, "Daraven Corp", 2026, 2);
      expect(sawtCsv).toContain("'+MALICIOUS()");
      expect(sawtCsv).toContain("2307 Collected");
    });
  });

  describe("Country pack isolation (zero non-PH leakage)", () => {
    it("exposes withholding tile only in PH packs and never in SG, US, or XX", () => {
      expect(
        COUNTRY_PACKS.PH.variants.vat_registered.hub.rightTiles.some(
          (t) => t.targetView === "withholding",
        ),
      ).toBe(true);
      expect(
        COUNTRY_PACKS.PH.variants.non_vat.hub.rightTiles.some(
          (t) => t.targetView === "withholding",
        ),
      ).toBe(true);

      expect(
        COUNTRY_PACKS.SG.variants.gst_registered.hub.rightTiles.some(
          (t) => t.targetView === "withholding",
        ),
      ).toBe(false);
      expect(
        COUNTRY_PACKS.US.variants.sales_tax_registered.hub.rightTiles.some(
          (t) => t.targetView === "withholding",
        ),
      ).toBe(false);
      expect(
        COUNTRY_PACKS.XX.variants.vat_registered.hub.rightTiles.some(
          (t) => t.targetView === "withholding",
        ),
      ).toBe(false);
    });
  });
});

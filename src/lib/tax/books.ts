import { formatManilaTimestamp, round2 } from "./engine";
import { csvTextCell } from "@/lib/csv-escape";
import { getCountryPack, getTaxIdDisplayForProfile, resolveCountryPackVariant } from "./packs";
import type { FrozenSalesInvoice } from "./reporting";
import type {
  BusinessTaxProfile,
  DocumentTaxSnapshot,
  SalesJournalColumnDef,
  SalesJournalColumnKey,
} from "./types";

export type BookKey =
  | "sales_journal"
  | "purchase_journal"
  | "cash_receipts"
  | "cash_disbursements"
  | "general_journal"
  | "general_ledger"
  | "ar_subsidiary"
  | "ap_subsidiary";

export type BookSaleRecord = {
  id: string;
  receiptNo: string;
  date: string; // YYYY-MM-DD
  customerId?: string | null;
  customerName: string;
  customerTin?: string | null;
  method: string;
  status: string;
  vatableAmount: number;
  vatAmount: number;
  vatExemptAmount: number;
  zeroRatedAmount: number;
  statutoryDiscountAmount: number;
  withholdingAmount?: number;
  total: number;
  channel?: "POS" | "Invoice";
  paidAmount?: number;
};

export type BookPurchaseRecord = {
  id: string;
  reference: string;
  date: string;
  supplierId?: string | null;
  supplierName: string;
  supplierTin?: string | null;
  status: string;
  vatableAmount: number;
  inputVatAmount: number;
  exemptAmount: number;
  zeroRatedAmount: number;
  withholdingAmount: number;
  withholdingAtcCode?: string | null;
  total: number;
};

export type BookExpenseRecord = {
  id: string;
  date: string;
  reference: string;
  title: string;
  category: string;
  paidWith: string;
  amount: number;
  withholdingAmount?: number;
};

export type BookJournalRow = {
  entryNumber: string;
  entryDate: string;
  journalType: string;
  reference: string;
  memo: string;
  accountCode: string;
  accountName: string;
  counterpartyName?: string;
  debit: number;
  credit: number;
  isVoided?: boolean;
};

export type BookReportResult = {
  key: BookKey;
  title: string;
  currencyCode?: string;
  columns: string[];
  columnMeta?: SalesJournalColumnDef[];
  rows: Array<Record<string, string | number>>;
  rowMeta?: Array<{
    invoiceId: string;
    internalId: string;
    rawDocumentNumber: string;
    currencyCode?: string;
  }>;
  totals: Record<string, number>;
};

function readSalesJournalCell(
  colKey: SalesJournalColumnKey,
  row: {
    date: string;
    invoiceNo: string;
    channel?: "POS" | "Invoice";
    customerName: string;
    customerTaxId: string | null;
    shipToState: string | null;
    vatableSales: number;
    vatExemptSales: number;
    zeroRatedSales: number;
    outputVat: number;
    grossSales: number;
    seniorPwdDiscount: number;
    percentageTax3: number;
    stateTax: number;
    localTax: number;
    total: number;
    netSales: number;
    primaryRateLabel: string;
    status: string;
  },
): string | number {
  switch (colKey) {
    case "date":
      return row.date;
    case "invoiceNo":
      return row.invoiceNo;
    case "channel":
      return row.channel || (/^INV-/i.test(row.invoiceNo) ? "Invoice" : "POS");
    case "customer":
      return row.customerName;
    case "customerTaxId":
      return row.customerTaxId || "—";
    case "shipToState":
      return row.shipToState || "—";
    case "vatableSales":
    case "srSales":
    case "taxableSales":
      return round2(row.vatableSales);
    case "vatExemptSales":
    case "esSales":
      return round2(row.vatExemptSales);
    case "zeroRatedSales":
    case "zrSales":
      return round2(row.zeroRatedSales);
    case "outputVat":
    case "gst9":
    case "taxAmount":
      return round2(row.outputVat);
    case "grossSales":
      return round2(row.grossSales);
    case "seniorPwdDiscount":
      return round2(row.seniorPwdDiscount);
    case "percentageTax3":
      return round2(row.percentageTax3);
    case "exemptResaleSales":
      return round2(row.vatExemptSales + row.zeroRatedSales);
    case "stateTax":
      return round2(row.stateTax);
    case "localTax":
      return round2(row.localTax);
    case "netSales":
      return round2(row.netSales);
    case "rateLabel":
      return row.primaryRateLabel || "0%";
    case "total":
      return round2(row.total);
    case "status":
      return row.status;
    default:
      return "—";
  }
}

export function buildBookReport(
  key: BookKey,
  input: {
    sales: BookSaleRecord[];
    purchases: BookPurchaseRecord[];
    expenses: BookExpenseRecord[];
    journals: BookJournalRow[];
    profile?: BusinessTaxProfile;
    frozenInvoices?: FrozenSalesInvoice[];
  },
): BookReportResult {
  const { sales, purchases, expenses, journals, profile, frozenInvoices } = input;

  if (key === "sales_journal") {
    const activePack = profile ? getCountryPack(profile.countryCode) : getCountryPack("PH");
    const variant = profile
      ? resolveCountryPackVariant(profile.countryCode, profile.taxStatus, profile)
      : resolveCountryPackVariant("PH", "vat_registered");

    const sourceRows =
      frozenInvoices && frozenInvoices.length > 0
        ? frozenInvoices.map((inv) => ({
            invoiceId: inv.id,
            internalId: inv.internalId,
            rawDocumentNumber: inv.rawDocumentNumber,
            date: inv.date,
            invoiceNo: inv.invoiceNo,
            channel: inv.channel ?? (/^INV-/i.test(inv.invoiceNo) ? "Invoice" : "POS"),
            customerName: inv.customerName,
            customerTaxId: inv.customerTaxId,
            shipToState: inv.shipToState,
            vatableSales: inv.vatableSales,
            vatExemptSales: inv.vatExemptSales,
            zeroRatedSales: inv.zeroRatedSales,
            outputVat: inv.outputVat,
            grossSales: inv.grossSales,
            seniorPwdDiscount: inv.seniorPwdDiscount,
            percentageTax3: inv.percentageTax3,
            stateTax: inv.stateTax,
            localTax: inv.localTax,
            total: inv.total,
            netSales: inv.netSales,
            primaryRateLabel: inv.primaryRateLabel,
            status: inv.status,
            isVoided: inv.isVoided,
            currencyCode: inv.currencyCode,
          }))
        : sales.map((s) => ({
            invoiceId: s.id,
            internalId: s.id,
            rawDocumentNumber: s.receiptNo,
            date: s.date,
            invoiceNo: s.receiptNo,
            channel: s.channel ?? (/^INV-/i.test(s.receiptNo) ? "Invoice" : "POS"),
            customerName: s.customerName,
            customerTaxId: s.customerTin ?? null,
            shipToState: profile?.us?.homeState ?? null,
            vatableSales: s.vatableAmount,
            vatExemptSales: s.vatExemptAmount,
            zeroRatedSales: s.zeroRatedAmount,
            outputVat: s.vatAmount,
            grossSales: round2(s.vatableAmount + s.vatExemptAmount + s.zeroRatedAmount),
            seniorPwdDiscount: s.statutoryDiscountAmount,
            percentageTax3:
              profile?.countryCode === "PH" &&
              profile.taxStatus === "non_vat" &&
              !profile.eightPercentIncomeTaxOption
                ? round2((s.vatableAmount + s.vatExemptAmount) * 0.03)
                : 0,
            stateTax: 0,
            localTax: 0,
            total: s.total,
            netSales: round2(s.vatableAmount + s.vatExemptAmount + s.zeroRatedAmount),
            primaryRateLabel:
              s.vatableAmount > 0 && s.vatAmount > 0
                ? `${round2((s.vatAmount / s.vatableAmount) * 100)}%`
                : "0%",
            status: s.status,
            isVoided: s.status === "Refunded" || s.status === "Voided" || s.status === "Void",
          }));

    const colDefs = variant.salesJournal.columns;
    const columns = colDefs.map((c) => c.label);
    const rows = sourceRows.map((src) => {
      const record: Record<string, string | number> = {};
      for (const col of colDefs) {
        record[col.label] = readSalesJournalCell(col.key, src);
      }
      return record;
    });

    const totals: Record<string, number> = {};
    for (const col of colDefs) {
      if (!col.totalable) continue;
      totals[col.label] = round2(
        sourceRows
          .filter((r) => !r.isVoided)
          .reduce((sum, r) => {
            const cell = readSalesJournalCell(col.key, r);
            return sum + (typeof cell === "number" ? cell : 0);
          }, 0),
      );
    }

    return {
      key,
      title: variant.salesJournal.title,
      currencyCode: activePack.currencyCode,
      columns,
      columnMeta: colDefs,
      rows,
      rowMeta: sourceRows.map((r) => ({
        invoiceId: r.invoiceId,
        internalId: r.internalId,
        rawDocumentNumber: r.rawDocumentNumber,
        currencyCode:
          "currencyCode" in r && typeof r.currencyCode === "string"
            ? r.currencyCode
            : activePack.currencyCode,
      })),
      totals,
    };
  }

  if (key === "purchase_journal") {
    const rows = purchases.map((p) => ({
      Date: p.date,
      "PO / Bill No.": p.reference,
      "Supplier Name": p.supplierName,
      TIN: p.supplierTin || "—",
      Status: p.status,
      "Net Purchases": round2(p.vatableAmount),
      "Input VAT": round2(p.inputVatAmount),
      Exempt: round2(p.exemptAmount),
      "EWT Withheld": round2(p.withholdingAmount),
      "Gross Total": round2(p.total),
    }));
    return {
      key,
      title: "Purchase Journal",
      columns: [
        "Date",
        "PO / Bill No.",
        "Supplier Name",
        "TIN",
        "Status",
        "Net Purchases",
        "Input VAT",
        "Exempt",
        "EWT Withheld",
        "Gross Total",
      ],
      rows,
      totals: {
        "Net Purchases": round2(purchases.reduce((a, b) => a + b.vatableAmount, 0)),
        "Input VAT": round2(purchases.reduce((a, b) => a + b.inputVatAmount, 0)),
        "EWT Withheld": round2(purchases.reduce((a, b) => a + b.withholdingAmount, 0)),
        "Gross Total": round2(purchases.reduce((a, b) => a + b.total, 0)),
      },
    };
  }

  if (key === "cash_receipts") {
    const cashRows = sales
      .filter((s) => s.status !== "Voided" && s.status !== "Void" && s.status !== "Refunded")
      .map((s) => {
        const collected =
          s.paidAmount !== undefined
            ? round2(Math.min(s.total, Math.max(0, s.paidAmount)))
            : s.method === "Pay later" || s.status === "Unpaid" || s.status === "Late"
              ? 0
              : round2(s.total);
        if (collected <= 0) return null;
        const ratio = s.total > 0 ? collected / s.total : 1;
        return {
          date: s.date,
          receiptNo: s.receiptNo,
          customerName: s.customerName,
          method: s.method,
          cashDebit: collected,
          salesCredit: round2((s.vatableAmount + s.vatExemptAmount + s.zeroRatedAmount) * ratio),
          outputTax: round2(s.vatAmount * ratio),
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
    const rows = cashRows.map((s) => ({
      Date: s.date,
      "OR / Receipt No.": s.receiptNo,
      Payer: s.customerName,
      "Payment Method": s.method,
      "Cash Debit": s.cashDebit,
      "Sales Credit": s.salesCredit,
      "Output Tax": s.outputTax,
    }));
    return {
      key,
      title: "Cash Receipts Book",
      columns: [
        "Date",
        "OR / Receipt No.",
        "Payer",
        "Payment Method",
        "Cash Debit",
        "Sales Credit",
        "Output Tax",
      ],
      rows,
      totals: {
        "Cash Debit": round2(cashRows.reduce((a, b) => a + b.cashDebit, 0)),
        "Output Tax": round2(cashRows.reduce((a, b) => a + b.outputTax, 0)),
      },
    };
  }

  if (key === "cash_disbursements") {
    const rows = expenses.map((e) => ({
      Date: e.date,
      "Voucher / Ref": e.reference,
      "Payee / Particular": e.title,
      Category: e.category,
      "Paid Via": e.paidWith,
      "EWT Withheld": round2(e.withholdingAmount ?? 0),
      "Cash Credit": round2(e.amount),
    }));
    return {
      key,
      title: "Cash Disbursements Book",
      columns: [
        "Date",
        "Voucher / Ref",
        "Payee / Particular",
        "Category",
        "Paid Via",
        "EWT Withheld",
        "Cash Credit",
      ],
      rows,
      totals: {
        "EWT Withheld": round2(expenses.reduce((a, b) => a + (b.withholdingAmount ?? 0), 0)),
        "Cash Credit": round2(expenses.reduce((a, b) => a + b.amount, 0)),
      },
    };
  }

  if (key === "general_journal") {
    const rows = journals.map((j) => ({
      Date: j.entryDate,
      "Entry No.": j.entryNumber,
      Type: j.journalType,
      Reference: j.reference,
      "Account Code": j.accountCode,
      "Account Name": j.accountName,
      Memo: j.isVoided ? `[VOIDED] ${j.memo}` : j.memo,
      Debit: round2(j.debit),
      Credit: round2(j.credit),
    }));
    return {
      key,
      title: "General Journal",
      columns: [
        "Date",
        "Entry No.",
        "Type",
        "Reference",
        "Account Code",
        "Account Name",
        "Memo",
        "Debit",
        "Credit",
      ],
      rows,
      totals: {
        Debit: round2(journals.reduce((a, b) => a + b.debit, 0)),
        Credit: round2(journals.reduce((a, b) => a + b.credit, 0)),
      },
    };
  }

  if (key === "general_ledger") {
    const byAcct = new Map<string, { code: string; name: string; debit: number; credit: number }>();
    for (const j of journals) {
      if (j.isVoided) continue;
      const cur = byAcct.get(j.accountCode) ?? {
        code: j.accountCode,
        name: j.accountName,
        debit: 0,
        credit: 0,
      };
      cur.debit = round2(cur.debit + j.debit);
      cur.credit = round2(cur.credit + j.credit);
      byAcct.set(j.accountCode, cur);
    }
    const sorted = [...byAcct.values()].sort((a, b) => a.code.localeCompare(b.code));
    const rows = sorted.map((a) => ({
      "Account Code": a.code,
      "Account Name": a.name,
      "Total Debits": a.debit,
      "Total Credits": a.credit,
      "Net Balance (Dr - Cr)": round2(a.debit - a.credit),
    }));
    return {
      key,
      title: "General Ledger Summary",
      columns: [
        "Account Code",
        "Account Name",
        "Total Debits",
        "Total Credits",
        "Net Balance (Dr - Cr)",
      ],
      rows,
      totals: {
        "Total Debits": round2(sorted.reduce((s, r) => s + r.debit, 0)),
        "Total Credits": round2(sorted.reduce((s, r) => s + r.credit, 0)),
      },
    };
  }

  if (key === "ar_subsidiary") {
    const byCust = new Map<
      string,
      { name: string; tin: string; billed: number; paid: number; open: number }
    >();
    for (const s of sales) {
      if (s.status === "Voided" || s.status === "Void" || s.status === "Refunded") continue;
      const custKey = s.customerId || s.customerName;
      const cur = byCust.get(custKey) ?? {
        name: s.customerName,
        tin: s.customerTin || "—",
        billed: 0,
        paid: 0,
        open: 0,
      };
      cur.billed = round2(cur.billed + s.total);
      const collected =
        s.paidAmount !== undefined
          ? round2(Math.min(s.total, Math.max(0, s.paidAmount)))
          : s.status === "Paid" && s.method !== "Pay later"
            ? round2(s.total)
            : 0;
      cur.paid = round2(cur.paid + collected);
      cur.open = round2(cur.open + Math.max(0, s.total - collected));
      byCust.set(custKey, cur);
    }
    const list = [...byCust.values()];
    return {
      key,
      title: "Accounts Receivable Subsidiary Ledger",
      columns: ["Customer", "TIN", "Total Billed", "Collected", "Open Receivable"],
      rows: list.map((r) => ({
        Customer: r.name,
        TIN: r.tin,
        "Total Billed": r.billed,
        Collected: r.paid,
        "Open Receivable": r.open,
      })),
      totals: {
        "Total Billed": round2(list.reduce((s, r) => s + r.billed, 0)),
        "Open Receivable": round2(list.reduce((s, r) => s + r.open, 0)),
      },
    };
  }

  // ap_subsidiary
  const bySup = new Map<
    string,
    { name: string; tin: string; billed: number; withheld: number; netPayable: number }
  >();
  for (const p of purchases) {
    const supKey = p.supplierId || p.supplierName;
    const cur = bySup.get(supKey) ?? {
      name: p.supplierName,
      tin: p.supplierTin || "—",
      billed: 0,
      withheld: 0,
      netPayable: 0,
    };
    cur.billed = round2(cur.billed + p.total);
    cur.withheld = round2(cur.withheld + p.withholdingAmount);
    cur.netPayable = round2(cur.billed - cur.withheld);
    bySup.set(supKey, cur);
  }
  const supList = [...bySup.values()];
  return {
    key: "ap_subsidiary",
    title: "Accounts Payable Subsidiary Ledger",
    columns: ["Supplier", "TIN", "Gross Purchases", "EWT Withheld", "Net Payable"],
    rows: supList.map((r) => ({
      Supplier: r.name,
      TIN: r.tin,
      "Gross Purchases": r.billed,
      "EWT Withheld": r.withheld,
      "Net Payable": r.netPayable,
    })),
    totals: {
      "Gross Purchases": round2(supList.reduce((s, r) => s + r.billed, 0)),
      "EWT Withheld": round2(supList.reduce((s, r) => s + r.withheld, 0)),
    },
  };
}

export type BirReturnSummary = {
  periodLabel: string;
  taxStatus: BusinessTaxProfile["taxStatus"];
  vat2550Q: {
    vatableSales: number;
    outputVat: number;
    zeroRatedSales: number;
    exemptSales: number;
    inputVat: number;
    netVatPayable: number;
  };
  percentageTax2551Q: {
    taxableGrossReceipts: number;
    ratePercent: number;
    taxDue: number;
  };
  ewtRemittance: {
    totalIncomePayments: number;
    totalTaxWithheld: number;
    form2307Certificates: Array<{
      payeeName: string;
      payeeTin: string;
      atcCode: string;
      incomeBase: number;
      taxWithheld: number;
    }>;
  };
};

export function buildBirReturnSummary(
  periodLabel: string,
  profile: BusinessTaxProfile,
  sales: BookSaleRecord[],
  purchases: BookPurchaseRecord[],
  snapshots: DocumentTaxSnapshot[],
): BirReturnSummary {
  const activeSales = sales.filter(
    (s) => s.status !== "Refunded" && s.status !== "Voided" && s.status !== "Void",
  );
  const vatableSales = round2(activeSales.reduce((a, b) => a + b.vatableAmount, 0));
  const outputVat = round2(activeSales.reduce((a, b) => a + b.vatAmount, 0));
  const zeroRatedSales = round2(activeSales.reduce((a, b) => a + b.zeroRatedAmount, 0));
  const exemptSales = round2(activeSales.reduce((a, b) => a + b.vatExemptAmount, 0));
  const inputVat = round2(purchases.reduce((a, b) => a + b.inputVatAmount, 0));

  const ptRate =
    snapshots.find((s) => s.taxCode === "PT3")?.rate ?? (profile.taxStatus === "non_vat" ? 3 : 0);
  const ptBase = profile.taxStatus === "non_vat" ? round2(vatableSales + exemptSales) : 0;
  const ptDue = profile.taxStatus === "non_vat" ? round2((ptBase * ptRate) / 100) : 0;

  const certMap = new Map<
    string,
    {
      payeeName: string;
      payeeTin: string;
      atcCode: string;
      incomeBase: number;
      taxWithheld: number;
    }
  >();
  for (const p of purchases) {
    if (p.withholdingAmount <= 0) continue;
    const atc = p.withholdingAtcCode || "WC160";
    const key = `${p.supplierTin || p.supplierName}::${atc}`;
    const cur = certMap.get(key) ?? {
      payeeName: p.supplierName,
      payeeTin: p.supplierTin || "Not recorded",
      atcCode: atc,
      incomeBase: 0,
      taxWithheld: 0,
    };
    cur.incomeBase = round2(cur.incomeBase + p.vatableAmount + p.exemptAmount);
    cur.taxWithheld = round2(cur.taxWithheld + p.withholdingAmount);
    certMap.set(key, cur);
  }
  const certs = [...certMap.values()];

  return {
    periodLabel,
    taxStatus: profile.taxStatus,
    vat2550Q: {
      vatableSales,
      outputVat,
      zeroRatedSales,
      exemptSales,
      inputVat,
      netVatPayable: round2(outputVat - inputVat),
    },
    percentageTax2551Q: {
      taxableGrossReceipts: ptBase,
      ratePercent: ptRate,
      taxDue: ptDue,
    },
    ewtRemittance: {
      totalIncomePayments: round2(certs.reduce((a, b) => a + b.incomeBase, 0)),
      totalTaxWithheld: round2(certs.reduce((a, b) => a + b.taxWithheld, 0)),
      form2307Certificates: certs,
    },
  };
}

export function bookReportToCsv(report: BookReportResult): string {
  const header = report.columns.map(csvTextCell).join(",");
  const body = report.rows.map((row) =>
    report.columns
      .map((c) => {
        const val = row[c];
        return typeof val === "number" ? val.toFixed(2) : csvTextCell(val ?? "");
      })
      .join(","),
  );
  if (Object.keys(report.totals).length > 0 && report.columns.length > 0) {
    const totalsRow = report.columns
      .map((col, idx) => {
        if (col in report.totals) return report.totals[col].toFixed(2);
        if (idx === 0) return csvTextCell("Totals");
        return csvTextCell("");
      })
      .join(",");
    body.push(totalsRow);
  }
  return [header, ...body].join("\r\n") + "\r\n";
}

export function bookReportToJson(report: BookReportResult): string {
  return JSON.stringify(
    {
      key: report.key,
      title: report.title,
      currencyCode: report.currencyCode ?? "PHP",
      columns: report.columns,
      rows: report.rows,
      totals: report.totals,
    },
    null,
    2,
  );
}

export function bookReportToPrintableHtml(
  report: BookReportResult,
  profile: BusinessTaxProfile,
): string {
  const esc = (v: unknown) =>
    String(v ?? "").replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
    );
  const pack = getCountryPack(profile.countryCode);
  const taxId = getTaxIdDisplayForProfile(profile);
  const generatedStamp =
    pack.timezone === "Asia/Manila"
      ? formatManilaTimestamp()
      : new Intl.DateTimeFormat("en-CA", {
          timeZone: pack.timezone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        })
          .format(new Date())
          .replace(", ", " ");

  const ths = report.columns.map((c) => `<th>${esc(c)}</th>`).join("");
  const trs = report.rows
    .map(
      (r) =>
        `<tr>${report.columns
          .map((c) => {
            const val = r[c] ?? "";
            const isNum = typeof val === "number";
            return `<td class="${isNum ? "num" : ""}">${esc(isNum ? val.toFixed(2) : val)}</td>`;
          })
          .join("")}</tr>`,
    )
    .join("");
  const hasTotals = Object.keys(report.totals).length > 0;
  const tfootRow = hasTotals
    ? `<tfoot><tr style="background:#f2f4fa;font-weight:700">${report.columns
        .map((c, idx) => {
          if (c in report.totals) {
            return `<td class="num">${esc(report.totals[c].toFixed(2))}</td>`;
          }
          if (idx === 0) return `<td>Totals</td>`;
          return `<td></td>`;
        })
        .join("")}</tr></tfoot>`
    : "";
  const totSummary = Object.entries(report.totals)
    .map(([k, v]) => `<span><strong>${esc(k)}:</strong> ${v.toFixed(2)}</span>`)
    .join(" &nbsp;|&nbsp; ");
  return `<!doctype html><html><head><meta charset="utf-8" /><title>${esc(report.title)}</title>
  <style>
    body{font-family:'Plus Jakarta Sans','Montserrat',sans-serif;padding:20px;color:#0b1530;font-size:12px}
    h1{margin:0 0 4px;font-family:'Montserrat','Plus Jakarta Sans',sans-serif;font-size:18px;font-weight:700}
    .meta{color:#59627e;margin-bottom:14px}
    table{width:100%;border-collapse:collapse;margin-top:8px}
    th,td{border:1px solid #d7dceb;padding:6px 8px;text-align:left}
    th{background:#f2f4fa;font-weight:700}
    .num{text-align:right;font-variant-numeric:tabular-nums}
    .tot{margin-top:12px;padding:10px;background:#f4f6fb;border:1px solid #e4e8f2}
  </style></head><body>
  <h1>${esc(report.title)}</h1>
  <div class="meta">
    ${esc(profile.legalEntityName || "Business")} · ${esc(taxId.label)} ${esc(taxId.value || "Not set")} · ${esc(profile.registeredAddress || "")}<br/>
    Generated (${esc(pack.timezone)}): ${esc(generatedStamp)} · Software convenience report — verify against official filings.
  </div>
  <table><thead><tr>${ths}</tr></thead><tbody>${trs || `<tr><td colspan="${report.columns.length}">No records in period</td></tr>`}</tbody>${tfootRow}</table>
  ${totSummary ? `<div class="tot">${totSummary}</div>` : ""}
  </body></html>`;
}

import { csvTextCell } from "@/lib/csv-escape";
import { formatPhpAmount as formatPhp } from "@/lib/format";
import { SEEDED_WITHHOLDING_CATEGORIES } from "./packs";
import type {
  BusinessWithholdingAtc,
  CwtCollectionRecord,
  Form2307IncomeRow,
  Form2307Payload,
  JournalLineDraft,
  PhWithholdingBreakdown,
  WithholdingCategory,
} from "./types";

export const PH_TWA_ONLY_ATC_CODES = new Set(["WC158", "WI158", "WC160", "WI160"]);

export const PH_GL_ACCOUNTS = {
  CASH_OR_BANK: { code: "1010", name: "Cash / Bank" },
  ACCOUNTS_RECEIVABLE: { code: "1100", name: "Accounts Receivable" },
  CWT_RECEIVABLE_ASSET: { code: "1350", name: "Creditable Withholding Tax Receivable (CWT)" },
  INPUT_VAT: { code: "1400", name: "Input VAT (12%)" },
  ACCOUNTS_PAYABLE: { code: "2000", name: "Accounts Payable" },
  EWT_PAYABLE: { code: "2250", name: "Withholding Tax Payable - EWT" },
  EXPENSE_OR_PURCHASES: { code: "5000", name: "Operating Expense / Purchases" },
} as const;

export function round2(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function isTwaOnlyAtc(atcCode?: string | null): boolean {
  if (!atcCode) return false;
  return PH_TWA_ONLY_ATC_CODES.has(atcCode.trim().toUpperCase());
}

export function isTwaLockedAtc(atcCode?: string | null, isTwaEnabled?: boolean): boolean {
  return !isTwaEnabled && isTwaOnlyAtc(atcCode);
}

/**
 * Formats Philippine TIN into standard 000-000-000 or 000-000-000-000 format.
 * Preserves short inputs cleanly without breaking partial edits.
 */
export function formatPhTin(raw?: string | null, fallbackBranch = "000"): string {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length <= 9) {
    const p1 = digits.slice(0, 3);
    const p2 = digits.slice(3, 6);
    const p3 = digits.slice(6, 9);
    const base = [p1, p2, p3].filter(Boolean).join("-");
    if (digits.length === 9 && fallbackBranch) {
      return `${base}-${fallbackBranch.slice(0, 3).padStart(3, "0")}`;
    }
    return base;
  }
  const p1 = digits.slice(0, 3);
  const p2 = digits.slice(3, 6);
  const p3 = digits.slice(6, 9);
  const p4 = digits.slice(9, 12);
  return [p1, p2, p3, p4].filter(Boolean).join("-");
}

export function isValidPhTin(raw?: string | null): boolean {
  const digits = String(raw ?? "").replace(/\D/g, "");
  return digits.length >= 9 && digits.length <= 12;
}

/**
 * Merges seeded Layer-1 PH BIR ATCs with tenant-editable overrides and custom ATCs.
 */
export function mergeEffectivePhAtcs(
  seeded: WithholdingCategory[] = SEEDED_WITHHOLDING_CATEGORIES,
  businessAtcs: BusinessWithholdingAtc[] = [],
): WithholdingCategory[] {
  const byCode = new Map<string, WithholdingCategory>();

  for (const cat of seeded) {
    if (cat.countryCode !== "PH" || cat.isArchived) continue;
    const code = cat.atcCode.trim().toUpperCase();
    byCode.set(code, {
      ...cat,
      atcCode: code,
      isTwaOnly: cat.isTwaOnly ?? isTwaOnlyAtc(code),
      isActive: cat.isActive !== false,
      payeeType: cat.payeeType ?? (code.startsWith("WI") ? "individual" : "corporate"),
    });
  }

  for (const custom of businessAtcs) {
    if (custom.isArchived) continue;
    const code = custom.atcCode.trim().toUpperCase();
    if (!code) continue;
    const existing = byCode.get(code);
    byCode.set(code, {
      id: existing?.id ?? custom.id,
      presetCategoryId: custom.presetCategoryId ?? existing?.id ?? null,
      countryCode: "PH",
      atcCode: code,
      name: custom.name || existing?.name || code,
      rate: Number(custom.rate),
      appliesTo: custom.appliesTo ?? existing?.appliesTo ?? "services",
      payeeType: custom.payeeType ?? existing?.payeeType ?? "all",
      formCode: custom.formCode || "2307",
      validFrom: existing?.validFrom ?? "2024-01-01",
      validTo: existing?.validTo ?? null,
      version: existing?.version ?? 1,
      isLocked: false,
      isArchived: false,
      isTwaOnly: custom.isTwaOnly ?? existing?.isTwaOnly ?? isTwaOnlyAtc(code),
      isActive: custom.isActive !== false,
      isCustom: !existing,
      issuanceNote: custom.issuanceNote || existing?.issuanceNote || "Custom BIR ATC",
    });
  }

  return Array.from(byCode.values()).sort((a, b) => {
    if (a.rate !== b.rate) return a.rate - b.rate;
    return a.atcCode.localeCompare(b.atcCode);
  });
}

/**
 * Core BIR Withholding Tax Calculation Engine (EWT & CWT):
 * - Withholding tax is ALWAYS computed on Net-of-VAT (VAT-Exclusive) base.
 * - VAT-Registered: Tax Base = Gross / 1.12; Input/Output VAT = Gross - Tax Base.
 * - Non-VAT: Tax Base = Gross; VAT = 0.00.
 * - Strictly preserves invariant: Net Cash + Withholding Tax === Gross Amount.
 */
export function calculatePhWithholdingBreakdown(input: {
  grossAmount: number;
  isVatRegistered: boolean;
  subjectToWithholding: boolean;
  atcCode?: string | null;
  atcName?: string | null;
  atcRate: number;
  vatRatePercent?: number;
}): PhWithholdingBreakdown {
  const gross = Math.max(0, round2(input.grossAmount));
  const vatRate = Math.max(0, Number(input.vatRatePercent ?? 12));

  const taxBase =
    input.isVatRegistered && vatRate > 0 ? round2(gross / (1 + vatRate / 100)) : gross;
  const vatAmount = input.isVatRegistered && vatRate > 0 ? round2(gross - taxBase) : 0;

  const rate =
    input.subjectToWithholding && gross > 0
      ? Math.max(0, Math.min(100, Number(input.atcRate || 0)))
      : 0;

  const withholdingAmount =
    input.subjectToWithholding && rate > 0 && taxBase > 0 ? round2(taxBase * (rate / 100)) : 0;

  const netCashAmount = round2(Math.max(0, gross - withholdingAmount));

  return {
    grossAmount: gross,
    isVatRegistered: input.isVatRegistered,
    subjectToWithholding: input.subjectToWithholding && withholdingAmount >= 0 && rate > 0,
    atcCode: input.subjectToWithholding ? input.atcCode?.trim().toUpperCase() || null : null,
    atcName: input.subjectToWithholding ? input.atcName || null : null,
    withholdingRate: rate,
    taxBase,
    vatAmount,
    withholdingAmount,
    netCashAmount,
  };
}

/**
 * Builds balanced double-entry GL lines for an AP Supplier Bill or Expense with EWT:
 * - Debit: Expense / Asset Account (VAT-Ex Base)
 * - Debit: Input VAT (12% VAT Amount, if VAT-registered)
 * - Credit: Withholding Tax Payable - EWT (Withholding Amount)
 * - Credit: Cash / Bank / Accounts Payable (Net Amount Payable)
 */
export function buildApEwtJournalLines(input: {
  breakdown: PhWithholdingBreakdown;
  supplierId?: string | null;
  supplierName?: string | null;
  expenseAccountCode?: string;
  expenseAccountName?: string;
  settlementMode?: "cash" | "ap";
}): JournalLineDraft[] {
  const { breakdown } = input;
  if (breakdown.grossAmount <= 0) return [];

  const lines: JournalLineDraft[] = [
    {
      accountCode: input.expenseAccountCode || PH_GL_ACCOUNTS.EXPENSE_OR_PURCHASES.code,
      accountName: input.expenseAccountName || PH_GL_ACCOUNTS.EXPENSE_OR_PURCHASES.name,
      counterpartyType: "supplier",
      counterpartyId: input.supplierId ?? null,
      counterpartyName: input.supplierName ?? null,
      debit: round2(breakdown.taxBase),
      credit: 0,
    },
  ];

  if (breakdown.vatAmount > 0) {
    lines.push({
      accountCode: PH_GL_ACCOUNTS.INPUT_VAT.code,
      accountName: PH_GL_ACCOUNTS.INPUT_VAT.name,
      counterpartyType: "tax_authority",
      counterpartyName: "BIR — Input VAT",
      debit: round2(breakdown.vatAmount),
      credit: 0,
    });
  }

  if (breakdown.withholdingAmount > 0) {
    lines.push({
      accountCode: PH_GL_ACCOUNTS.EWT_PAYABLE.code,
      accountName: PH_GL_ACCOUNTS.EWT_PAYABLE.name,
      counterpartyType: "tax_authority",
      counterpartyName: `BIR — EWT Payable (${breakdown.atcCode || "WHT"})`,
      debit: 0,
      credit: round2(breakdown.withholdingAmount),
    });
  }

  const settleAccount =
    input.settlementMode === "ap" ? PH_GL_ACCOUNTS.ACCOUNTS_PAYABLE : PH_GL_ACCOUNTS.CASH_OR_BANK;

  lines.push({
    accountCode: settleAccount.code,
    accountName: settleAccount.name,
    counterpartyType: "supplier",
    counterpartyId: input.supplierId ?? null,
    counterpartyName: input.supplierName ?? null,
    debit: 0,
    credit: round2(breakdown.netCashAmount),
  });

  return lines;
}

/**
 * Builds balanced double-entry GL lines for an AR / Invoice Customer Collection with CWT:
 * - Debit: Cash / Bank (Net Cash Collected)
 * - Debit: Creditable Withholding Tax Receivable - CWT Asset (CWT Amount)
 * - Credit: Accounts Receivable (Full Gross Settled)
 */
export function buildArCwtJournalLines(input: {
  grossSettled: number;
  cashCollected: number;
  cwtAmount: number;
  atcCode?: string | null;
  customerId?: string | null;
  customerName?: string | null;
}): JournalLineDraft[] {
  const gross = Math.max(0, round2(input.grossSettled));
  if (gross <= 0) return [];
  const cwt = Math.max(0, round2(input.cwtAmount));
  const cash = round2(Math.max(0, gross - cwt));

  const lines: JournalLineDraft[] = [];
  if (cash > 0) {
    lines.push({
      accountCode: PH_GL_ACCOUNTS.CASH_OR_BANK.code,
      accountName: PH_GL_ACCOUNTS.CASH_OR_BANK.name,
      counterpartyType: "customer",
      counterpartyId: input.customerId ?? null,
      counterpartyName: input.customerName ?? null,
      debit: cash,
      credit: 0,
    });
  }

  if (cwt > 0) {
    lines.push({
      accountCode: PH_GL_ACCOUNTS.CWT_RECEIVABLE_ASSET.code,
      accountName: PH_GL_ACCOUNTS.CWT_RECEIVABLE_ASSET.name,
      counterpartyType: "tax_authority",
      counterpartyName: `BIR — Form 2307 CWT Asset (${input.atcCode || "CWT"})`,
      debit: cwt,
      credit: 0,
    });
  }

  lines.push({
    accountCode: PH_GL_ACCOUNTS.ACCOUNTS_RECEIVABLE.code,
    accountName: PH_GL_ACCOUNTS.ACCOUNTS_RECEIVABLE.name,
    counterpartyType: "customer",
    counterpartyId: input.customerId ?? null,
    counterpartyName: input.customerName ?? null,
    debit: 0,
    credit: gross,
  });

  return lines;
}

export function getQuarterFromDate(dateStr: string): { year: number; quarter: 1 | 2 | 3 | 4 } {
  const parsed = new Date(dateStr || new Date().toISOString().slice(0, 10));
  const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const month = safeDate.getUTCMonth() + 1;
  const year = safeDate.getUTCFullYear();
  const quarter = (Math.floor((month - 1) / 3) + 1) as 1 | 2 | 3 | 4;
  return { year, quarter };
}

export function getQuarterRange(
  year: number,
  quarter: 1 | 2 | 3 | 4,
): { periodFrom: string; periodTo: string; monthNumbers: [number, number, number] } {
  const startMonth = (quarter - 1) * 3 + 1;
  const endMonth = startMonth + 2;
  const endDay = new Date(Date.UTC(year, endMonth, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    periodFrom: `${year}-${pad(startMonth)}-01`,
    periodTo: `${year}-${pad(endMonth)}-${pad(endDay)}`,
    monthNumbers: [startMonth, startMonth + 1, startMonth + 2],
  };
}

export type WithholdingPayableDocument = {
  id: string;
  reference: string;
  date: string;
  supplierId?: string | null;
  payeeName: string;
  payeeTin?: string | null;
  payeeAddress?: string | null;
  atcCode: string;
  natureOfIncomePayment: string;
  taxBaseAmount: number;
  rate: number;
  withholdingAmount: number;
  grossAmount: number;
  vatAmount: number;
  netPayableAmount: number;
  form2307Number?: string | null;
  form2307IssuedAt?: string | null;
  sourceType: "ap_bill" | "expense";
};

export function buildForm2307QuarterData(input: {
  certificateNumber: string;
  payorName: string;
  payorTin: string;
  payorAddress: string;
  payeeName: string;
  payeeTin: string;
  payeeAddress: string;
  referenceDate: string;
  documents: WithholdingPayableDocument[];
}): Form2307Payload {
  const { year, quarter } = getQuarterFromDate(input.referenceDate);
  const { periodFrom, periodTo, monthNumbers } = getQuarterRange(year, quarter);
  const rowsMap = new Map<string, Form2307IncomeRow>();

  for (const doc of input.documents) {
    if (!doc.atcCode || doc.withholdingAmount <= 0) continue;
    const docDate = (doc.date || input.referenceDate).slice(0, 10);
    if (docDate < periodFrom || docDate > periodTo) continue;

    const monthNum = Number(docDate.slice(5, 7));
    const slotIdx = monthNumbers.indexOf(monthNum);
    const key = `${doc.atcCode}::${doc.rate}`;
    const existing = rowsMap.get(key) ?? {
      atcCode: doc.atcCode,
      natureOfIncomePayment: doc.natureOfIncomePayment || doc.atcCode,
      month1Amount: 0,
      month2Amount: 0,
      month3Amount: 0,
      totalIncomeAmount: 0,
      withholdingRate: doc.rate,
      taxWithheld: 0,
    };

    if (slotIdx === 0) existing.month1Amount = round2(existing.month1Amount + doc.taxBaseAmount);
    else if (slotIdx === 1)
      existing.month2Amount = round2(existing.month2Amount + doc.taxBaseAmount);
    else existing.month3Amount = round2(existing.month3Amount + doc.taxBaseAmount);

    existing.totalIncomeAmount = round2(
      existing.month1Amount + existing.month2Amount + existing.month3Amount,
    );
    existing.taxWithheld = round2(existing.taxWithheld + doc.withholdingAmount);
    rowsMap.set(key, existing);
  }

  const rows = Array.from(rowsMap.values());
  const totalIncomeAmount = round2(rows.reduce((s, r) => s + r.totalIncomeAmount, 0));
  const totalTaxWithheld = round2(rows.reduce((s, r) => s + r.taxWithheld, 0));

  return {
    certificateNumber: input.certificateNumber,
    quarter,
    year,
    periodFrom,
    periodTo,
    payorName: input.payorName,
    payorTin: formatPhTin(input.payorTin) || "000-000-000-000",
    payorAddress: input.payorAddress || "Philippines",
    payeeName: input.payeeName,
    payeeTin: formatPhTin(input.payeeTin) || "000-000-000-000",
    payeeAddress: input.payeeAddress || "Philippines",
    rows,
    totalIncomeAmount,
    totalTaxWithheld,
    issuedAt: new Date().toISOString().slice(0, 10),
    sourceReferences: input.documents.map((d) => d.reference),
  };
}

function escapeHtml(text: unknown): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderTinBoxesHtml(tin: string): string {
  const formatted = formatPhTin(tin) || "000-000-000-000";
  const parts = formatted.split("-");
  const boxes = parts
    .map((p) => `<span class="tin-seg">${escapeHtml(p)}</span>`)
    .join('<span class="tin-dash">-</span>');
  return `<div class="tin-row">${boxes}</div>`;
}

export function renderForm2307Html(payload: Form2307Payload): string {
  const monthHeaders =
    payload.quarter === 1
      ? ["January", "February", "March"]
      : payload.quarter === 2
        ? ["April", "May", "June"]
        : payload.quarter === 3
          ? ["July", "August", "September"]
          : ["October", "November", "December"];

  const rowsHtml =
    payload.rows.length > 0
      ? payload.rows
          .map(
            (r) => `
      <tr>
        <td>${escapeHtml(r.natureOfIncomePayment)}</td>
        <td class="mono center">${escapeHtml(r.atcCode)}</td>
        <td class="num">${formatPhp(r.month1Amount)}</td>
        <td class="num">${formatPhp(r.month2Amount)}</td>
        <td class="num">${formatPhp(r.month3Amount)}</td>
        <td class="num bold">${formatPhp(r.totalIncomeAmount)}</td>
        <td class="num">${r.withholdingRate}%</td>
        <td class="num bold">${formatPhp(r.taxWithheld)}</td>
      </tr>`,
          )
          .join("")
      : `<tr><td colspan="8" class="center">No withholding rows recorded for period</td></tr>`;

  const m1Total = round2(payload.rows.reduce((s, r) => s + r.month1Amount, 0));
  const m2Total = round2(payload.rows.reduce((s, r) => s + r.month2Amount, 0));
  const m3Total = round2(payload.rows.reduce((s, r) => s + r.month3Amount, 0));

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>BIR Form 2307 - ${escapeHtml(payload.certificateNumber)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Plus Jakarta Sans', 'Montserrat', sans-serif; color: #111827; font-size: 11px; line-height: 1.35; margin: 0; padding: 14px; }
    .form-wrap { border: 2px solid #111827; padding: 12px; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #111827; padding-bottom: 8px; margin-bottom: 10px; }
    .form-no { font-family: 'Montserrat', 'Plus Jakarta Sans', sans-serif; font-size: 18px; font-weight: 700; letter-spacing: 0.4px; }
    .agency { font-size: 10px; text-transform: uppercase; color: #374151; }
    .title { font-size: 14px; font-weight: 700; text-align: center; }
    .meta-right { text-align: right; font-size: 10px; }
    .period-bar { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; background: #f3f4f6; border: 1px solid #374151; padding: 6px 8px; margin-bottom: 10px; }
    .box { border: 1px solid #374151; padding: 8px; margin-bottom: 10px; }
    .box-title { font-size: 10px; font-weight: 700; text-transform: uppercase; background: #e5e7eb; padding: 3px 6px; margin: -8px -8px 8px; border-bottom: 1px solid #374151; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .field-label { font-size: 9px; text-transform: uppercase; color: #4b5563; margin-bottom: 2px; }
    .field-val { font-size: 11px; font-weight: 600; min-height: 16px; }
    .tin-row { display: inline-flex; align-items: center; gap: 3px; }
    .tin-seg { border: 1px solid #111827; padding: 2px 6px; font-family: monospace; font-weight: 700; background: #fff; }
    .tin-dash { font-weight: 700; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 10.5px; }
    th, td { border: 1px solid #374151; padding: 5px 6px; }
    th { background: #e5e7eb; font-weight: 700; text-align: left; }
    .num { text-align: right; font-variant-numeric: tabular-nums; font-family: monospace; }
    .center { text-align: center; }
    .mono { font-family: monospace; }
    .bold { font-weight: 700; }
    .totals-row td { background: #f3f4f6; font-weight: 700; }
    .sign-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 18px; }
    .sign-box { border-top: 1px solid #111827; padding-top: 4px; text-align: center; font-size: 10px; }
    .footnote { margin-top: 10px; font-size: 9px; color: #4b5563; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="form-wrap">
    <div class="header">
      <div>
        <div class="agency">Republic of the Philippines · Department of Finance</div>
        <div class="agency">Bureau of Internal Revenue</div>
        <div class="form-no">BIR Form No. 2307</div>
      </div>
      <div class="title">
        Certificate of Creditable Tax Withheld at Source
        <div style="font-size:10px;font-weight:400;margin-top:2px;">Q${payload.quarter} ${payload.year} · EWT Certificate</div>
      </div>
      <div class="meta-right">
        <div><strong>Cert No.:</strong> <span class="mono">${escapeHtml(payload.certificateNumber)}</span></div>
        <div><strong>Issued:</strong> <span class="mono">${escapeHtml(payload.issuedAt)}</span></div>
      </div>
    </div>

    <div class="period-bar">
      <div><span class="field-label">For the Period From</span><div class="field-val mono">${escapeHtml(payload.periodFrom)}</div></div>
      <div><span class="field-label">To</span><div class="field-val mono">${escapeHtml(payload.periodTo)}</div></div>
      <div><span class="field-label">Source Reference(s)</span><div class="field-val mono">${escapeHtml(payload.sourceReferences.join(", "))}</div></div>
    </div>

    <div class="grid-2">
      <div class="box">
        <div class="box-title">Part I — Payee Information (Supplier / Recipient)</div>
        <div class="field-label">1. Payee TIN</div>
        <div style="margin-bottom:6px;">${renderTinBoxesHtml(payload.payeeTin)}</div>
        <div class="field-label">2. Payee's Registered Name</div>
        <div class="field-val" style="margin-bottom:6px;">${escapeHtml(payload.payeeName)}</div>
        <div class="field-label">3. Registered Address</div>
        <div class="field-val">${escapeHtml(payload.payeeAddress)}</div>
      </div>

      <div class="box">
        <div class="box-title">Part II — Payor Information (Withholding Agent)</div>
        <div class="field-label">4. Payor TIN</div>
        <div style="margin-bottom:6px;">${renderTinBoxesHtml(payload.payorTin)}</div>
        <div class="field-label">5. Payor's Registered Name</div>
        <div class="field-val" style="margin-bottom:6px;">${escapeHtml(payload.payorName)}</div>
        <div class="field-label">6. Registered Address</div>
        <div class="field-val">${escapeHtml(payload.payorAddress)}</div>
      </div>
    </div>

    <div class="box">
      <div class="box-title">Part III — Details of Monthly Income Payments and Taxes Withheld</div>
      <table>
        <thead>
          <tr>
            <th>Income Payments Subject to Expanded Withholding Tax</th>
            <th class="center">ATC</th>
            <th class="num">1st Month (${monthHeaders[0]})</th>
            <th class="num">2nd Month (${monthHeaders[1]})</th>
            <th class="num">3rd Month (${monthHeaders[2]})</th>
            <th class="num">Total (Net of VAT)</th>
            <th class="num">Rate</th>
            <th class="num">Tax Withheld (₱)</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <tr class="totals-row">
            <td colspan="2">TOTAL</td>
            <td class="num">${formatPhp(m1Total)}</td>
            <td class="num">${formatPhp(m2Total)}</td>
            <td class="num">${formatPhp(m3Total)}</td>
            <td class="num">${formatPhp(payload.totalIncomeAmount)}</td>
            <td></td>
            <td class="num">₱ ${formatPhp(payload.totalTaxWithheld)}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div style="font-size:10px;margin-top:6px;">
      We declare, under the penalties of perjury, that this certificate has been made in good faith, verified by us, and to the best of our knowledge and belief, is true and correct, pursuant to the provisions of the National Internal Revenue Code, as amended, and the regulations issued under authority thereof.
    </div>

    <div class="sign-grid">
      <div>
        <div style="height:34px;"></div>
        <div class="sign-box">Signature over Printed Name of Payor / Authorized Representative</div>
      </div>
      <div>
        <div style="height:34px;"></div>
        <div class="sign-box">Conforme: Signature over Printed Name of Payee / Authorized Representative</div>
      </div>
    </div>

    <div class="footnote">
      <span>Note: Withholding tax base is computed strictly on Net-of-VAT income payment per BIR rules.</span>
      <span>Generated by Daraven ERP Tax Engine</span>
    </div>
  </div>
</body>
</html>`;
}

export function renderPhSalesInvoiceHtml(input: {
  invoiceNumber: string;
  issueDate: string;
  dueDate?: string;
  documentStatus?: string;
  quotationStatus?: string | null;
  sourceQuotationNumber?: string | null;
  convertedInvoiceNumber?: string | null;
  paymentMethod?: string | null;
  voidReason?: string | null;
  sellerName: string;
  sellerTin: string;
  sellerAddress: string;
  isSellerVatRegistered: boolean;
  buyerName: string;
  buyerTin?: string;
  buyerAddress?: string;
  buyerPhone?: string;
  buyerEmail?: string;
  itemsDescription: string;
  items?: Array<{
    name: string;
    qty: number;
    price: number;
    lineTotal?: number;
    unit?: string;
  }>;
  grossTotal: number;
  vatableSales: number;
  vatAmount: number;
  vatExemptAmount?: number;
  zeroRatedAmount?: number;
  showEstimatedCwt: boolean;
  estimatedCwtAtc?: string | null;
  estimatedCwtRate?: number;
  estimatedCwtAmount?: number;
  paidAmount?: number;
  notes?: string;
}): string {
  const cwtAmount = input.showEstimatedCwt ? round2(input.estimatedCwtAmount ?? 0) : 0;
  const netCollectible = round2(Math.max(0, input.grossTotal - cwtAmount));
  const statusUpper = String(input.documentStatus ?? "")
    .trim()
    .toUpperCase();
  const isQuotation = statusUpper === "QUOTATION" || /^(QT|QUO)-/i.test(input.invoiceNumber.trim());
  const isVoid = statusUpper === "VOID";
  const isPaid = !isQuotation && statusUpper === "PAID";

  const docHeading = isQuotation
    ? "QUOTATION"
    : isVoid
      ? `${input.isSellerVatRegistered ? "SALES INVOICE" : "INVOICE"} (VOID)`
      : input.isSellerVatRegistered
        ? "SALES INVOICE"
        : "INVOICE";

  const normalizedLines = Array.isArray(input.items)
    ? input.items.filter((line) => String(line.name ?? "").trim().length > 0)
    : [];

  const tableHeaderHtml =
    normalizedLines.length > 0
      ? `<tr>
        <th>Item / Description</th>
        <th class="num" style="width:72px;">Qty</th>
        <th class="num" style="width:120px;">Unit Price (₱)</th>
        <th class="num" style="width:130px;">Amount (₱)</th>
      </tr>`
      : `<tr>
        <th>Particulars / Description</th>
        <th class="num">Gross Amount (₱)</th>
      </tr>`;

  const tableRowsHtml =
    normalizedLines.length > 0
      ? normalizedLines
          .map((line) => {
            const qty = Number(line.qty || 0);
            const price = Number(line.price || 0);
            const lineTotal =
              line.lineTotal != null ? round2(Number(line.lineTotal)) : round2(qty * price);
            const unitSuffix = line.unit
              ? ` <span class="muted">(${escapeHtml(line.unit)})</span>`
              : "";
            return `<tr>
              <td>${escapeHtml(line.name)}${unitSuffix}</td>
              <td class="num">${escapeHtml(String(qty))}</td>
              <td class="num">₱ ${formatPhp(price)}</td>
              <td class="num">₱ ${formatPhp(lineTotal)}</td>
            </tr>`;
          })
          .join("")
      : `<tr>
          <td>${escapeHtml(input.itemsDescription || "Goods / Services billed")}</td>
          <td class="num">₱ ${formatPhp(input.grossTotal)}</td>
        </tr>`;

  const statusLineHtml = isVoid
    ? `<div style="margin-top:6px;display:inline-block;padding:3px 8px;border:1px solid #dc2626;color:#dc2626;font-weight:700;font-size:11px;border-radius:4px;">VOID${input.voidReason ? ` — ${escapeHtml(input.voidReason)}` : ""}</div>`
    : isPaid
      ? `<div style="margin-top:6px;display:inline-block;padding:3px 8px;border:1px solid #059669;color:#059669;font-weight:700;font-size:11px;border-radius:4px;">PAID${input.paymentMethod ? ` · ${escapeHtml(input.paymentMethod)}` : ""}</div>`
      : isQuotation
        ? `<div style="margin-top:6px;display:inline-block;padding:3px 8px;border:1px solid #2563eb;color:#1d4ed8;font-weight:700;font-size:11px;border-radius:4px;">${
            input.quotationStatus?.trim()
              ? `QUOTATION · ${escapeHtml(input.quotationStatus.trim().toUpperCase())} · NO STOCK DEDUCTED`
              : "QUOTATION · NO STOCK DEDUCTED"
          }</div>`
        : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(input.invoiceNumber)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    body { font-family: 'Plus Jakarta Sans', 'Montserrat', sans-serif; color: #111827; font-size: 12px; margin: 0; padding: 18px; }
    .top { display: flex; justify-content: space-between; border-bottom: 2px solid #1e293b; padding-bottom: 12px; margin-bottom: 14px; }
    .h1 { font-family: 'Montserrat', 'Plus Jakarta Sans', sans-serif; font-size: 20px; font-weight: 700; letter-spacing: 0.4px; }
    .muted { color: #475569; font-size: 11px; }
    .mono { font-family: monospace; }
    .cards { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 16px; }
    .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px; }
    th { background: #f8fafc; text-align: left; font-size: 11px; text-transform: uppercase; }
    .num { text-align: right; font-variant-numeric: tabular-nums; font-family: monospace; }
    .summary { width: 340px; margin-left: auto; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; }
    .s-row { display: flex; justify-content: space-between; padding: 4px 0; }
    .s-total { border-top: 2px solid #1e293b; margin-top: 6px; padding-top: 8px; font-weight: 700; font-size: 14px; }
    .cwt-row { color: #b45309; font-weight: 600; }
  </style>
</head>
<body>
  <div class="top">
    <div>
      <div style="font-size:16px;font-weight:700;">${escapeHtml(input.sellerName)}</div>
      <div class="muted">TIN: <span class="mono">${escapeHtml(formatPhTin(input.sellerTin) || "—")}</span> · ${input.isSellerVatRegistered ? "VAT Registered" : "Non-VAT Registered"}</div>
      <div class="muted">${escapeHtml(input.sellerAddress)}</div>
    </div>
    <div style="text-align:right;">
      <div class="h1">${docHeading}</div>
      <div class="mono" style="font-weight:700;">${escapeHtml(input.invoiceNumber)}</div>
      <div class="muted">Date: ${escapeHtml(input.issueDate)}${input.dueDate ? ` · ${isQuotation ? "Valid Until" : "Due"}: ${escapeHtml(input.dueDate)}` : ""}</div>
      ${!isQuotation && input.sourceQuotationNumber?.trim() ? `<div class="muted" style="margin-top:2px;">Converted from ${escapeHtml(input.sourceQuotationNumber.trim())}</div>` : ""}
      ${isQuotation && input.convertedInvoiceNumber?.trim() ? `<div class="muted" style="margin-top:2px;">Converted to ${escapeHtml(input.convertedInvoiceNumber.trim())}</div>` : ""}
      ${statusLineHtml}
    </div>
  </div>

  <div class="cards">
    <div class="card">
      <div class="muted" style="text-transform:uppercase;font-weight:700;">${isQuotation ? "Quoted To / Customer" : "Sold To / Customer"}</div>
      <div style="font-weight:700;margin-top:4px;">${escapeHtml(input.buyerName)}</div>
      <div class="muted">TIN: <span class="mono">${escapeHtml(formatPhTin(input.buyerTin) || "—")}</span></div>
      <div class="muted">${escapeHtml(input.buyerAddress || "Philippines")}</div>
      ${input.buyerPhone?.trim() ? `<div class="muted">Phone: ${escapeHtml(input.buyerPhone.trim())}</div>` : ""}
      ${input.buyerEmail?.trim() ? `<div class="muted">Email: ${escapeHtml(input.buyerEmail.trim())}</div>` : ""}
    </div>
    <div class="card">
      <div class="muted" style="text-transform:uppercase;font-weight:700;">${isQuotation ? "Tax &amp; Quotation Info" : "Tax &amp; Payment Info"}</div>
      <div style="margin-top:4px;">${input.isSellerVatRegistered ? "VAT-Registered Entity (12% Output VAT)" : "Non-VAT Entity"}</div>
      ${!isQuotation && input.paymentMethod ? `<div class="muted" style="margin-top:4px;">Payment Method: <strong>${escapeHtml(input.paymentMethod)}</strong></div>` : ""}
      ${isQuotation ? `<div class="muted" style="margin-top:4px;">Approval Status: <strong>${escapeHtml(input.quotationStatus || "Draft")}</strong></div>` : ""}
      ${input.notes ? `<div class="muted" style="margin-top:4px;">Notes: ${escapeHtml(input.notes)}</div>` : ""}
    </div>
  </div>

  <table>
    <thead>
      ${tableHeaderHtml}
    </thead>
    <tbody>
      ${tableRowsHtml}
    </tbody>
  </table>

  <div class="summary">
    ${
      input.isSellerVatRegistered
        ? `
      <div class="s-row"><span>VATable Sales (Net of VAT)</span><span class="num">₱ ${formatPhp(input.vatableSales)}</span></div>
      <div class="s-row"><span>VAT-Exempt Sales</span><span class="num">₱ ${formatPhp(input.vatExemptAmount ?? 0)}</span></div>
      <div class="s-row"><span>Zero-Rated Sales</span><span class="num">₱ ${formatPhp(input.zeroRatedAmount ?? 0)}</span></div>
      <div class="s-row"><span>Add: 12% Output VAT</span><span class="num">₱ ${formatPhp(input.vatAmount)}</span></div>
    `
        : `<div class="s-row"><span>Gross Sales (Non-VAT)</span><span class="num">₱ ${formatPhp(input.grossTotal)}</span></div>`
    }
    <div class="s-row" style="font-weight:700;border-top:1px solid #cbd5e1;margin-top:4px;padding-top:6px;">
      <span>${isQuotation ? "Total Quoted Amount" : "Total Invoice Amount"}</span><span class="num">₱ ${formatPhp(input.grossTotal)}</span>
    </div>
    ${
      cwtAmount > 0
        ? `
      <div class="s-row cwt-row">
        <span>Estimated Less: Withholding Tax (${escapeHtml(input.estimatedCwtAtc || "CWT")} ${input.estimatedCwtRate ?? 0}%)</span>
        <span class="num">(₱ ${formatPhp(cwtAmount)})</span>
      </div>
      <div class="s-row s-total">
        <span>Estimated Net Collectible</span><span class="num">₱ ${formatPhp(netCollectible)}</span>
      </div>
    `
        : `
      <div class="s-row s-total">
        <span>${isQuotation ? "Quoted Total" : "Total Amount Due"}</span><span class="num">₱ ${formatPhp(input.grossTotal)}</span>
      </div>
    `
    }
  </div>
</body>
</html>`;
}

export type Form0619ERow = {
  atcCode: string;
  natureOfIncomePayment: string;
  taxBaseTotal: number;
  rate: number;
  taxWithheldTotal: number;
  transactionCount: number;
};

export function buildForm0619ESummary(
  docs: WithholdingPayableDocument[],
  monthPrefix: string, // YYYY-MM
): { rows: Form0619ERow[]; totalTaxBase: number; totalTaxWithheld: number } {
  const byAtc = new Map<string, Form0619ERow>();
  for (const d of docs) {
    if (!d.atcCode || d.withholdingAmount <= 0) continue;
    if (monthPrefix && !d.date.startsWith(monthPrefix)) continue;
    const key = `${d.atcCode}::${d.rate}`;
    const row = byAtc.get(key) ?? {
      atcCode: d.atcCode,
      natureOfIncomePayment: d.natureOfIncomePayment || d.atcCode,
      taxBaseTotal: 0,
      rate: d.rate,
      taxWithheldTotal: 0,
      transactionCount: 0,
    };
    row.taxBaseTotal = round2(row.taxBaseTotal + d.taxBaseAmount);
    row.taxWithheldTotal = round2(row.taxWithheldTotal + d.withholdingAmount);
    row.transactionCount += 1;
    byAtc.set(key, row);
  }
  const rows = Array.from(byAtc.values()).sort((a, b) => a.atcCode.localeCompare(b.atcCode));
  return {
    rows,
    totalTaxBase: round2(rows.reduce((s, r) => s + r.taxBaseTotal, 0)),
    totalTaxWithheld: round2(rows.reduce((s, r) => s + r.taxWithheldTotal, 0)),
  };
}

export function buildForm0619ECsv(
  rows: Form0619ERow[],
  businessName: string,
  monthPrefix: string,
): string {
  const header = [
    csvTextCell("BIR Form 0619-E Monthly EWT Remittance Summary"),
    csvTextCell(businessName),
    csvTextCell(monthPrefix),
    "",
    "",
    "",
  ].join(",");
  const cols = [
    "ATC Code",
    "Nature of Income Payment",
    "Tax Base (Net of VAT)",
    "EWT Rate (%)",
    "Tax Withheld (PHP)",
    "Transactions",
  ]
    .map(csvTextCell)
    .join(",");
  const body = rows.map((r) =>
    [
      csvTextCell(r.atcCode),
      csvTextCell(r.natureOfIncomePayment),
      r.taxBaseTotal.toFixed(2),
      r.rate.toFixed(2),
      r.taxWithheldTotal.toFixed(2),
      String(r.transactionCount),
    ].join(","),
  );
  return `\uFEFF${[header, cols, ...body].join("\n")}`;
}

export type QapPayeeRow = {
  payeeTin: string;
  payeeName: string;
  atcCode: string;
  natureOfIncomePayment: string;
  taxBaseTotal: number;
  rate: number;
  taxWithheldTotal: number;
};

export function buildQapSchedule(
  docs: WithholdingPayableDocument[],
  year: number,
  quarter: 1 | 2 | 3 | 4,
): { rows: QapPayeeRow[]; totalTaxBase: number; totalTaxWithheld: number } {
  const { periodFrom, periodTo } = getQuarterRange(year, quarter);
  const byPayeeAtc = new Map<string, QapPayeeRow>();
  for (const d of docs) {
    if (!d.atcCode || d.withholdingAmount <= 0) continue;
    const date = d.date.slice(0, 10);
    if (date < periodFrom || date > periodTo) continue;
    const tin = formatPhTin(d.payeeTin) || "NO-TIN";
    const key = `${tin}::${d.payeeName}::${d.atcCode}::${d.rate}`;
    const row = byPayeeAtc.get(key) ?? {
      payeeTin: tin,
      payeeName: d.payeeName,
      atcCode: d.atcCode,
      natureOfIncomePayment: d.natureOfIncomePayment || d.atcCode,
      taxBaseTotal: 0,
      rate: d.rate,
      taxWithheldTotal: 0,
    };
    row.taxBaseTotal = round2(row.taxBaseTotal + d.taxBaseAmount);
    row.taxWithheldTotal = round2(row.taxWithheldTotal + d.withholdingAmount);
    byPayeeAtc.set(key, row);
  }
  const rows = Array.from(byPayeeAtc.values()).sort((a, b) =>
    a.payeeName.localeCompare(b.payeeName),
  );
  return {
    rows,
    totalTaxBase: round2(rows.reduce((s, r) => s + r.taxBaseTotal, 0)),
    totalTaxWithheld: round2(rows.reduce((s, r) => s + r.taxWithheldTotal, 0)),
  };
}

export function buildQapCsv(
  rows: QapPayeeRow[],
  businessName: string,
  year: number,
  quarter: 1 | 2 | 3 | 4,
): string {
  const title = [
    csvTextCell(`BIR 1601-EQ / QAP Alphalist (Q${quarter} ${year})`),
    csvTextCell(businessName),
  ].join(",");
  const cols = [
    "Payee TIN",
    "Registered Payee Name",
    "ATC Code",
    "Nature of Income Payment",
    "Income Tax Base (Net of VAT)",
    "Tax Rate (%)",
    "Tax Withheld (PHP)",
  ]
    .map(csvTextCell)
    .join(",");
  const body = rows.map((r) =>
    [
      csvTextCell(r.payeeTin),
      csvTextCell(r.payeeName),
      csvTextCell(r.atcCode),
      csvTextCell(r.natureOfIncomePayment),
      r.taxBaseTotal.toFixed(2),
      r.rate.toFixed(2),
      r.taxWithheldTotal.toFixed(2),
    ].join(","),
  );
  return `\uFEFF${[title, cols, ...body].join("\n")}`;
}

export function filterSawtCollectionsByQuarter(
  collections: CwtCollectionRecord[],
  year: number,
  quarter: 1 | 2 | 3 | 4,
): CwtCollectionRecord[] {
  const { periodFrom, periodTo } = getQuarterRange(year, quarter);
  return collections.filter((c) => {
    const d = (c.collectionDate || "").slice(0, 10);
    return c.cwtAmount > 0 && d >= periodFrom && d <= periodTo;
  });
}

export function buildSawtCsv(
  collections: CwtCollectionRecord[],
  businessName: string,
  year: number,
  quarter: 1 | 2 | 3 | 4,
): string {
  const title = [
    csvTextCell(`BIR SAWT — Summary Alphalist of Withholding Taxes (Q${quarter} ${year})`),
    csvTextCell(businessName),
  ].join(",");
  const cols = [
    "Customer / Payor TIN",
    "Customer / Payor Registered Name",
    "Document Ref",
    "Collection Date",
    "ATC Code",
    "Tax Base (Net of VAT)",
    "CWT Rate (%)",
    "Creditable Tax Withheld (PHP)",
    "Form 2307 Ref",
    "2307 Status",
  ]
    .map(csvTextCell)
    .join(",");
  const body = collections.map((c) =>
    [
      csvTextCell(formatPhTin(c.customerTin) || "NO-TIN"),
      csvTextCell(c.customerName),
      csvTextCell(c.documentNumber || c.id),
      csvTextCell(c.collectionDate),
      csvTextCell(c.cwtAtcCode || "—"),
      c.taxBaseAmount.toFixed(2),
      c.cwtRate.toFixed(2),
      c.cwtAmount.toFixed(2),
      csvTextCell(c.form2307Ref || "PENDING"),
      csvTextCell(c.certificateStatus === "collected" ? "2307 Collected" : "Pending 2307"),
    ].join(","),
  );
  return `\uFEFF${[title, cols, ...body].join("\n")}`;
}

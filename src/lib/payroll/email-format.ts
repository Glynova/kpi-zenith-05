import { formatDateRangeLabel } from "@/lib/payslip";

import { getCurrencyPolicy, minorToDecimal } from "./money";
import type { PayrollWarning, StatutoryComponentSide } from "./types";

export interface GenericPayslipEmailLine {
  componentCode: string;
  label: string;
  side: StatutoryComponentSide;
  amountMinor: number;
  currencyCode: string;
  currencyMinorUnit: number;
}

export interface GenericPayslipEmailPayload {
  name: string;
  role: string;
  employeeCode: string;
  taxStatus: string;
  refCode: string;
  regularPay: number;
  overtimePay: number;
  overtimeMinutes: number;
  effectiveBasePay: number;
  isBasePayOverridden: boolean;
  additionAmount: number;
  allowanceLabel: string;
  grossEarnings: number;
  otherDeductions: number;
  otherDeductionLabel: string;
  totalDeductions: number;
  netTakeHomePay: number;
  lines: readonly GenericPayslipEmailLine[];
  warnings?: readonly PayrollWarning[];
}

function escapeHtml(raw: string): string {
  return String(raw ?? "").replace(
    /[&<>"']/g,
    (ch) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[ch]!,
  );
}

/**
 * Formats a decimal amount using the employing legal entity's currency and locale,
 * honoring per-currency minor-unit exponent (e.g. `JPY` 0 decimals, `KWD` 3 decimals).
 */
export function formatPayslipCurrencyLocale(
  amount: number,
  currencyCode: string,
  locale?: string | null,
): string {
  const policy = getCurrencyPolicy(currencyCode);
  const safeLocale =
    locale && /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(locale.trim()) ? locale.trim() : "en-US";
  const safeAmount = Number.isFinite(amount) ? amount : 0;

  try {
    return new Intl.NumberFormat(safeLocale, {
      style: "currency",
      currency: policy.currencyCode,
      minimumFractionDigits: policy.exponent,
      maximumFractionDigits: policy.exponent,
    }).format(safeAmount);
  } catch {
    return `${policy.currencyCode} ${safeAmount.toFixed(policy.exponent)}`;
  }
}

/**
 * Formats an integer minor-unit amount for payslip email display using entity currency/locale.
 */
export function formatPayslipMinorLocale(
  amountMinor: number,
  currencyCode: string,
  locale?: string | null,
): string {
  return formatPayslipCurrencyLocale(
    minorToDecimal(amountMinor, currencyCode),
    currencyCode,
    locale,
  );
}

/**
 * Converts deprecated PH flat fields into generic `GenericPayslipEmailLine[]` when a legacy
 * caller invokes `sendPayslipEmail` without supplying `lines[]`.
 */
export function legacyPhFieldsToEmailLines(params: {
  currencyCode: string;
  sssEmployee?: number;
  philHealthEmployee?: number;
  pagIbigEmployee?: number;
  withholdingTax?: number;
}): GenericPayslipEmailLine[] {
  const policy = getCurrencyPolicy(params.currencyCode);
  const scale = 10 ** policy.exponent;
  const toMinor = (v?: number) =>
    typeof v === "number" && Number.isFinite(v) && v > 0
      ? Math.round((v + Number.EPSILON) * scale)
      : 0;

  const entries: ReadonlyArray<[string, string, StatutoryComponentSide, number]> = [
    ["SSS_EE", "SSS Contribution", "employee_deduction", toMinor(params.sssEmployee)],
    ["PHILHEALTH_EE", "PhilHealth", "employee_deduction", toMinor(params.philHealthEmployee)],
    ["PAGIBIG_EE", "Pag-IBIG Fund", "employee_deduction", toMinor(params.pagIbigEmployee)],
    ["BIR_WHT", "Withholding Tax (BIR)", "tax", toMinor(params.withholdingTax)],
  ];

  return entries
    .filter(([, , , minor]) => minor > 0)
    .map(([componentCode, label, side, amountMinor]) => ({
      componentCode,
      label,
      side,
      amountMinor,
      currencyCode: policy.currencyCode,
      currencyMinorUnit: policy.exponent,
    }));
}

/**
 * Builds country-agnostic payslip email HTML from generic `lines[]` using the legal entity's
 * currency and locale, displaying any run/payslip warnings prominently.
 */
export function buildGenericPayslipEmailHtml(params: {
  payload: GenericPayslipEmailPayload;
  businessName: string;
  businessAddress?: string | null;
  businessTaxId?: string | null;
  currencyCode: string;
  locale?: string | null;
  startDate: string;
  endDate: string;
}): string {
  const { payload, currencyCode, locale } = params;
  const periodLabel = formatDateRangeLabel(params.startDate, params.endDate);
  const fmt = (n: number) => escapeHtml(formatPayslipCurrencyLocale(n, currencyCode, locale));
  const fmtMinor = (minor: number, lineCurrency: string) =>
    escapeHtml(formatPayslipMinorLocale(minor, lineCurrency || currencyCode, locale));

  const basicPay = payload.isBasePayOverridden ? payload.effectiveBasePay : payload.regularPay;
  const otPay = payload.isBasePayOverridden ? 0 : payload.overtimePay;
  const otHrs = (payload.overtimeMinutes / 60).toFixed(1);

  const extraEarnings = payload.lines.filter((l) => l.side === "earning" && l.amountMinor > 0);
  const deductionLines = payload.lines.filter(
    (l) => (l.side === "employee_deduction" || l.side === "tax") && l.amountMinor > 0,
  );

  const earningsRows = [
    `<tr><td style="padding:8px 0;color:#475569;font-size:13px;">Basic Pay</td><td style="padding:8px 0;text-align:right;font-weight:600;color:#0F172A;font-size:13px;">${fmt(basicPay)}</td></tr>`,
    otPay > 0 || payload.overtimeMinutes > 0
      ? `<tr><td style="padding:8px 0;color:#475569;font-size:13px;">Overtime (${escapeHtml(otHrs)} hrs)</td><td style="padding:8px 0;text-align:right;font-weight:600;color:#0F172A;font-size:13px;">${fmt(otPay)}</td></tr>`
      : "",
    payload.additionAmount > 0
      ? `<tr><td style="padding:8px 0;color:#475569;font-size:13px;">${escapeHtml(payload.allowanceLabel)}</td><td style="padding:8px 0;text-align:right;font-weight:600;color:#0F172A;font-size:13px;">${fmt(payload.additionAmount)}</td></tr>`
      : "",
    ...extraEarnings.map(
      (line) =>
        `<tr><td style="padding:8px 0;color:#475569;font-size:13px;">${escapeHtml(line.label)}</td><td style="padding:8px 0;text-align:right;font-weight:600;color:#0F172A;font-size:13px;">${fmtMinor(line.amountMinor, line.currencyCode)}</td></tr>`,
    ),
  ]
    .filter(Boolean)
    .join("");

  const deductionRows = [
    ...deductionLines.map(
      (line) =>
        `<tr><td style="padding:7px 0;color:#475569;font-size:13px;">${escapeHtml(line.label)}</td><td style="padding:7px 0;text-align:right;color:#0F172A;font-size:13px;">${fmtMinor(line.amountMinor, line.currencyCode)}</td></tr>`,
    ),
    payload.otherDeductions > 0
      ? `<tr><td style="padding:7px 0;color:#475569;font-size:13px;">${escapeHtml(payload.otherDeductionLabel)}</td><td style="padding:7px 0;text-align:right;color:#0F172A;font-size:13px;">${fmt(payload.otherDeductions)}</td></tr>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  const warningBanner =
    payload.warnings && payload.warnings.length > 0
      ? `<div style="margin-bottom:14px;border:1px solid #F59E0B;background:#FFFBEB;color:#92400E;border-radius:10px;padding:10px 14px;font-size:12px;">
          ${payload.warnings.map((w) => `<div style="margin:2px 0;"><strong>${escapeHtml(w.code)}:</strong> ${escapeHtml(w.message)}</div>`).join("")}
        </div>`
      : "";

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Payslip — ${escapeHtml(payload.name)}</title></head>
<body style="margin:0;padding:24px;background:#F8FAFC;font-family:'Plus Jakarta Sans','Montserrat',sans-serif;color:#0F172A;">
  <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden;">
    <div style="padding:20px 24px;border-bottom:1px solid #E2E8F0;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;color:#64748B;text-transform:uppercase;">${escapeHtml(params.businessName || "Daraven")} · Payslip</div>
      <div style="margin-top:6px;font-family:'Montserrat','Plus Jakarta Sans',sans-serif;font-size:20px;font-weight:700;color:#0F172A;">${escapeHtml(payload.name)}</div>
      <div style="margin-top:2px;font-size:13px;color:#475569;">${escapeHtml(payload.role)} · ID: ${escapeHtml(payload.employeeCode || "—")} · Tax Status: ${escapeHtml(payload.taxStatus)}</div>
      <div style="margin-top:10px;font-size:12px;color:#334155;"><strong>Pay Period:</strong> ${escapeHtml(periodLabel)} · ${escapeHtml(payload.refCode)}</div>
    </div>
    <div style="padding:20px 24px;">
      ${warningBanner}
      <div style="border:1px solid #E2E8F0;border-radius:10px;padding:12px 16px;margin-bottom:14px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.05em;color:#64748B;text-transform:uppercase;margin-bottom:6px;">Earnings</div>
        <table style="width:100%;border-collapse:collapse;">${earningsRows}
          <tr style="border-top:1px solid #E2E8F0;"><td style="padding:10px 0 2px;font-weight:700;font-size:13px;color:#0F172A;">Total Gross Earnings</td><td style="padding:10px 0 2px;text-align:right;font-weight:700;font-size:14px;color:#0F172A;">${fmt(payload.grossEarnings)}</td></tr>
        </table>
      </div>
      <div style="border:1px solid #E2E8F0;border-radius:10px;padding:12px 16px;margin-bottom:16px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.05em;color:#64748B;text-transform:uppercase;margin-bottom:6px;">Statutory &amp; Tax Deductions</div>
        <table style="width:100%;border-collapse:collapse;">
          ${deductionRows || `<tr><td style="padding:7px 0;color:#64748B;font-size:13px;">No deductions applied</td><td style="padding:7px 0;text-align:right;color:#64748B;font-size:13px;">${fmt(0)}</td></tr>`}
          <tr style="border-top:1px solid #E2E8F0;"><td style="padding:10px 0 2px;font-weight:700;font-size:13px;color:#0F172A;">Total Deductions</td><td style="padding:10px 0 2px;text-align:right;font-weight:700;font-size:14px;color:#0F172A;">${fmt(payload.totalDeductions)}</td></tr>
        </table>
      </div>
      <div style="background:#0F172A;color:#FFFFFF;border-radius:10px;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">Net Take-Home Pay</span>
        <span style="font-size:20px;font-weight:700;margin-left:16px;">${fmt(payload.netTakeHomePay)}</span>
      </div>
      ${
        params.businessAddress || params.businessTaxId
          ? `<div style="margin-top:16px;font-size:11px;color:#64748B;">${escapeHtml(params.businessAddress || "")}${params.businessTaxId ? ` · Tax ID ${escapeHtml(params.businessTaxId)}` : ""}</div>`
          : ""
      }
    </div>
  </div>
</body>
</html>`;
}

/**
 * Builds country-agnostic payslip plain text from generic `lines[]` using the legal entity's
 * currency and locale.
 */
export function buildGenericPayslipPlainText(params: {
  payload: GenericPayslipEmailPayload;
  businessName: string;
  currencyCode: string;
  locale?: string | null;
  startDate: string;
  endDate: string;
}): string {
  const { payload, currencyCode, locale } = params;
  const fmt = (n: number) => formatPayslipCurrencyLocale(n, currencyCode, locale);
  const fmtMinor = (minor: number, lineCurrency: string) =>
    formatPayslipMinorLocale(minor, lineCurrency || currencyCode, locale);

  const basicPay = payload.isBasePayOverridden ? payload.effectiveBasePay : payload.regularPay;
  const otPay = payload.isBasePayOverridden ? 0 : payload.overtimePay;
  const extraEarnings = payload.lines.filter((l) => l.side === "earning" && l.amountMinor > 0);
  const deductionLines = payload.lines.filter(
    (l) => (l.side === "employee_deduction" || l.side === "tax") && l.amountMinor > 0,
  );

  const lines = [
    `${params.businessName || "Daraven"} — Employee Payslip`,
    `Period: ${formatDateRangeLabel(params.startDate, params.endDate)} (${payload.refCode})`,
    `Employee: ${payload.name} (${payload.role}${payload.employeeCode ? ` · ${payload.employeeCode}` : ""})`,
    `Tax Status: ${payload.taxStatus}`,
    ...(payload.warnings && payload.warnings.length > 0
      ? ["", "NOTICES", ...payload.warnings.map((w) => `  [${w.code}] ${w.message}`)]
      : []),
    "",
    "EARNINGS",
    `  Basic Pay: ${fmt(basicPay)}`,
    ...(otPay > 0
      ? [`  Overtime (${(payload.overtimeMinutes / 60).toFixed(1)} hrs): ${fmt(otPay)}`]
      : []),
    ...(payload.additionAmount > 0
      ? [`  ${payload.allowanceLabel}: ${fmt(payload.additionAmount)}`]
      : []),
    ...extraEarnings.map((l) => `  ${l.label}: ${fmtMinor(l.amountMinor, l.currencyCode)}`),
    `  Total Gross Earnings: ${fmt(payload.grossEarnings)}`,
    "",
    "DEDUCTIONS",
    ...deductionLines.map((l) => `  ${l.label}: ${fmtMinor(l.amountMinor, l.currencyCode)}`),
    ...(payload.otherDeductions > 0
      ? [`  ${payload.otherDeductionLabel}: ${fmt(payload.otherDeductions)}`]
      : []),
    `  Total Deductions: ${fmt(payload.totalDeductions)}`,
    "",
    `NET TAKE-HOME PAY: ${fmt(payload.netTakeHomePay)}`,
  ];
  return lines.join("\n");
}

/**
 * Attaches escaped statutory warning banners (`CROSS_BORDER`, `COUNTRY_INFERRED`,
 * `LEGACY_COUNTRY_UNCONFIRMED`, `KNOWN_QUIRK_APPLIED`, `GENERIC_RULES_UNVERIFIED`) to each `<section class="slip">`
 * inside printable payslip HTML without modifying frozen `src/lib/payroll-statutory.ts`.
 *
 * Fails loudly by throwing if printable markup changes or anchor count mismatches `warningsPerSlip.length`.
 */
export function attachWarningsToPrintablePayslipsHtml(
  printableHtml: string,
  warningsPerSlip: ReadonlyArray<readonly PayrollWarning[] | undefined>,
): string {
  const headerPattern = /<header class="slip-head">[\s\S]*?<\/header>/g;
  const matchedHeaders = printableHtml.match(headerPattern)?.length ?? 0;

  if (matchedHeaders !== warningsPerSlip.length) {
    throw new Error(
      `Cannot attach payslip warnings: expected ${warningsPerSlip.length} <header class="slip-head"> anchor(s) in printable HTML, found ${matchedHeaders}.`,
    );
  }

  let slipIndex = 0;
  return printableHtml.replace(headerPattern, (headerHtml) => {
    const warnings = warningsPerSlip[slipIndex];
    slipIndex += 1;
    if (!warnings || warnings.length === 0) return headerHtml;
    const items = warnings
      .map(
        (w) =>
          `<div style="margin:2px 0;"><strong>${escapeHtml(w.code)}:</strong> ${escapeHtml(w.message)}</div>`,
      )
      .join("");
    const banner = `<div class="slip-warnings" style="margin-top:12px;border:1px solid #f59e0b;background:#fffbeb;color:#92400e;border-radius:8px;padding:8px 12px;font-size:11px;line-height:1.4;">${items}</div>`;
    return `${headerHtml}${banner}`;
  });
}

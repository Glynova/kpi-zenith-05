import { formatDateRangeLabel } from "@/lib/payslip";

import { formatPayslipCurrencyLocale, formatPayslipMinorLocale } from "./email-format";
import type { PayrollWarning, StatutoryComponentSide, StatutoryLine } from "./types";

export interface PayslipTemplateEntityHeader {
  legalName: string;
  countryCode: string | null;
  address?: string | null;
  taxId?: string | null;
  currencyCode: string;
  locale?: string | null;
}

export interface PayslipTemplateSlipInput {
  name: string;
  role: string;
  employeeCode: string;
  taxStatus: string;
  refCode: string;
  startDate: string;
  endDate: string;
  basicPay: number;
  isBasePayOverridden: boolean;
  overtimePay: number;
  overtimeMinutes: number;
  allowanceLabel: string;
  allowanceAmount: number;
  grossEarnings: number;
  otherDeductionLabel: string;
  otherDeductions: number;
  totalDeductions: number;
  netTakeHomePay: number;
  lines: readonly StatutoryLine[];
  warnings?: readonly PayrollWarning[];
  entity: PayslipTemplateEntityHeader;
}

export interface PayslipTemplateRowItem {
  key: string;
  label: string;
  shortLabel?: string;
  amountFormatted: string;
  employerNote?: string;
  jurisdiction?: "work" | "residency";
  side: StatutoryComponentSide | "other_deduction";
}

export interface PayslipTemplateDescriptor {
  readonly key: string;
  readonly label: string;
  buildDeductionRows(input: PayslipTemplateSlipInput): PayslipTemplateRowItem[];
  buildEmployerContributionRows(input: PayslipTemplateSlipInput): PayslipTemplateRowItem[];
  renderSlipBodyHtml(input: PayslipTemplateSlipInput): string;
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

function fmtAmount(amount: number, entity: PayslipTemplateEntityHeader): string {
  return formatPayslipCurrencyLocale(amount, entity.currencyCode, entity.locale);
}

function fmtMinor(
  minor: number,
  lineCurrency: string | undefined,
  entity: PayslipTemplateEntityHeader,
): string {
  return formatPayslipMinorLocale(minor, lineCurrency || entity.currencyCode, entity.locale);
}

function findLine(lines: readonly StatutoryLine[], code: string): StatutoryLine | undefined {
  return lines.find((l) => l.componentCode === code);
}

function buildWarningBannerHtml(warnings?: readonly PayrollWarning[]): string {
  if (!warnings || warnings.length === 0) return "";
  const items = warnings
    .map(
      (w) =>
        `<div style="margin:2px 0;"><strong>${escapeHtml(w.code)}:</strong> ${escapeHtml(w.message)}</div>`,
    )
    .join("");
  return `<div class="slip-warnings" style="margin-top:12px;border:1px solid #f59e0b;background:#fffbeb;color:#92400e;border-radius:8px;padding:8px 12px;font-size:11px;line-height:1.4;">${items}</div>`;
}

function renderSharedSlipShell(params: {
  input: PayslipTemplateSlipInput;
  deductionRowsHtml: string;
  employerRowsHtml: string;
  templateBadgeLabel: string;
}): string {
  const { input, deductionRowsHtml, employerRowsHtml, templateBadgeLabel } = params;
  const { entity } = input;
  const periodLabel = formatDateRangeLabel(input.startDate, input.endDate);
  const otHours = (input.overtimeMinutes / 60).toFixed(1);
  const earningLines = input.lines.filter((l) => l.side === "earning" && l.amountMinor > 0);

  const earningsRows = [
    `<tr><td>Basic Pay${input.isBasePayOverridden ? " *" : ""}</td><td class="num">${escapeHtml(fmtAmount(input.basicPay, entity))}</td></tr>`,
    input.overtimePay > 0 || input.overtimeMinutes > 0
      ? `<tr><td>Overtime (${escapeHtml(otHours)} hrs)</td><td class="num">${escapeHtml(fmtAmount(input.overtimePay, entity))}</td></tr>`
      : "",
    input.allowanceAmount > 0
      ? `<tr><td>${escapeHtml(input.allowanceLabel)}</td><td class="num">${escapeHtml(fmtAmount(input.allowanceAmount, entity))}</td></tr>`
      : "",
    ...earningLines.map(
      (l) =>
        `<tr><td>${escapeHtml(l.label)}</td><td class="num">${escapeHtml(fmtMinor(l.amountMinor, l.currencyCode, entity))}</td></tr>`,
    ),
  ]
    .filter(Boolean)
    .join("");

  const metaParts = [
    input.role,
    input.employeeCode ? `ID: ${input.employeeCode}` : null,
    `Tax Status: ${input.taxStatus}`,
    entity.countryCode ? `Entity: ${entity.countryCode}` : null,
  ].filter(Boolean);

  return `<section class="slip">
  <header class="slip-head">
    <div class="slip-head-top">
      <div>
        <div class="eyebrow">${escapeHtml(entity.legalName)} · ${escapeHtml(templateBadgeLabel)}</div>
        <h1>${escapeHtml(input.name)}</h1>
        <p class="sub">${escapeHtml(metaParts.join(" · "))}</p>
      </div>
      <div class="ref">
        <strong>${escapeHtml(periodLabel)}</strong>
        <span>${escapeHtml(input.refCode)}</span>
      </div>
    </div>
  </header>
  ${buildWarningBannerHtml(input.warnings)}
  <div class="grid">
    <div class="card">
      <h2>Earnings</h2>
      <table>
        <tbody>${earningsRows}</tbody>
        <tfoot><tr><td>Total Gross Earnings</td><td class="num">${escapeHtml(fmtAmount(input.grossEarnings, entity))}</td></tr></tfoot>
      </table>
    </div>
    <div class="card">
      <h2>Statutory &amp; Tax Deductions</h2>
      <table>
        <tbody>${deductionRowsHtml}</tbody>
        <tfoot><tr><td>Total Deductions</td><td class="num">${escapeHtml(fmtAmount(input.totalDeductions, entity))}</td></tr></tfoot>
      </table>
    </div>
  </div>
  ${
    employerRowsHtml
      ? `<div class="card employer-card">
          <h2>Employer Contributions (Informational)</h2>
          <table><tbody>${employerRowsHtml}</tbody></table>
        </div>`
      : ""
  }
  <div class="net-bar">
    <span>Net Take-Home Pay</span>
    <strong>${escapeHtml(fmtAmount(input.netTakeHomePay, entity))}</strong>
  </div>
  ${
    entity.address || entity.taxId
      ? `<footer class="slip-foot">${escapeHtml(entity.address || "")}${entity.taxId ? ` · Tax ID ${escapeHtml(entity.taxId)}` : ""}</footer>`
      : ""
  }
</section>`;
}

/**
 * Philippine payslip template: preserves familiar SSS / PhilHealth / Pag-IBIG / BIR ordering
 * while reading all amounts strictly from generic `lines[]`.
 */
export const phPayslipTemplate: PayslipTemplateDescriptor = {
  key: "PH",
  label: "PH Statutory Payslip",
  buildDeductionRows(input) {
    const items: PayslipTemplateRowItem[] = [];
    const pairs: ReadonlyArray<[string, string, string, string?]> = [
      ["SSS_EE", "SSS Contribution", "SSS", "SSS_ER"],
      ["PHILHEALTH_EE", "PhilHealth", "PhilHealth", "PHILHEALTH_ER"],
      ["PAGIBIG_EE", "Pag-IBIG Fund", "Pag-IBIG", "PAGIBIG_ER"],
      ["BIR_WHT", "Withholding Tax (BIR)", "Tax (BIR)"],
    ];
    for (const [code, label, shortLabel, erCode] of pairs) {
      const ee = findLine(input.lines, code);
      const er = erCode ? findLine(input.lines, erCode) : undefined;
      items.push({
        key: code,
        label: ee?.label || label,
        shortLabel,
        amountFormatted: fmtMinor(ee?.amountMinor ?? 0, ee?.currencyCode, input.entity),
        employerNote:
          er && er.amountMinor > 0
            ? `ER ${fmtMinor(er.amountMinor, er.currencyCode, input.entity)}`
            : undefined,
        jurisdiction: ee?.jurisdiction ?? "work",
        side: ee?.side ?? (code === "BIR_WHT" ? "tax" : "employee_deduction"),
      });
    }
    if (input.otherDeductions > 0) {
      items.push({
        key: "OTHER_DED",
        label: input.otherDeductionLabel,
        amountFormatted: fmtAmount(input.otherDeductions, input.entity),
        side: "other_deduction",
      });
    }
    return items;
  },
  buildEmployerContributionRows(input) {
    return input.lines
      .filter((l) => l.side === "employer_contribution" && l.amountMinor > 0)
      .map((l) => ({
        key: l.componentCode,
        label: l.label,
        amountFormatted: fmtMinor(l.amountMinor, l.currencyCode, input.entity),
        jurisdiction: l.jurisdiction,
        side: l.side,
      }));
  },
  renderSlipBodyHtml(input) {
    const dedRows = this.buildDeductionRows(input)
      .map(
        (r) =>
          `<tr><td>${escapeHtml(r.label)}${r.employerNote ? ` <span class="muted">(${escapeHtml(r.employerNote)})</span>` : ""}</td><td class="num">${escapeHtml(r.amountFormatted)}</td></tr>`,
      )
      .join("");
    const erRows = this.buildEmployerContributionRows(input)
      .map(
        (r) =>
          `<tr><td>${escapeHtml(r.label)}</td><td class="num">${escapeHtml(r.amountFormatted)}</td></tr>`,
      )
      .join("");
    return renderSharedSlipShell({
      input,
      deductionRowsHtml: dedRows,
      employerRowsHtml: erRows,
      templateBadgeLabel: "Payslip (PH)",
    });
  },
};

/**
 * Generic fallback payslip template for any non-PH country pack or cross-border employee.
 * Renders arbitrary `lines[]`, employer contributions, and jurisdiction tags (`work`/`residency`).
 */
export const genericPayslipTemplate: PayslipTemplateDescriptor = {
  key: "GENERIC",
  label: "International Payslip",
  buildDeductionRows(input) {
    const items: PayslipTemplateRowItem[] = input.lines
      .filter((l) => (l.side === "employee_deduction" || l.side === "tax") && l.amountMinor > 0)
      .map((l) => ({
        key: l.componentCode,
        label: l.label,
        amountFormatted: fmtMinor(l.amountMinor, l.currencyCode, input.entity),
        jurisdiction: l.jurisdiction,
        side: l.side,
      }));
    if (input.otherDeductions > 0) {
      items.push({
        key: "OTHER_DED",
        label: input.otherDeductionLabel,
        amountFormatted: fmtAmount(input.otherDeductions, input.entity),
        side: "other_deduction",
      });
    }
    return items;
  },
  buildEmployerContributionRows(input) {
    return input.lines
      .filter((l) => l.side === "employer_contribution" && l.amountMinor > 0)
      .map((l) => ({
        key: l.componentCode,
        label: l.label,
        amountFormatted: fmtMinor(l.amountMinor, l.currencyCode, input.entity),
        jurisdiction: l.jurisdiction,
        side: l.side,
      }));
  },
  renderSlipBodyHtml(input) {
    const dedItems = this.buildDeductionRows(input);
    const dedRows =
      dedItems.length > 0
        ? dedItems
            .map(
              (r) =>
                `<tr><td>${escapeHtml(r.label)}${r.jurisdiction ? ` <span class="tag">${escapeHtml(r.jurisdiction)}</span>` : ""}</td><td class="num">${escapeHtml(r.amountFormatted)}</td></tr>`,
            )
            .join("")
        : `<tr><td class="muted">No deductions applied</td><td class="num">${escapeHtml(fmtAmount(0, input.entity))}</td></tr>`;
    const erRows = this.buildEmployerContributionRows(input)
      .map(
        (r) =>
          `<tr><td>${escapeHtml(r.label)} <span class="tag">${escapeHtml(r.jurisdiction || "work")}</span></td><td class="num">${escapeHtml(r.amountFormatted)}</td></tr>`,
      )
      .join("");
    return renderSharedSlipShell({
      input,
      deductionRowsHtml: dedRows,
      employerRowsHtml: erRows,
      templateBadgeLabel: input.entity.countryCode
        ? `Payslip (${input.entity.countryCode})`
        : "Payslip",
    });
  },
};

const TEMPLATE_REGISTRY = new Map<string, PayslipTemplateDescriptor>([
  ["PH", phPayslipTemplate],
  ["GENERIC", genericPayslipTemplate],
]);

export function registerPayslipTemplate(template: PayslipTemplateDescriptor): void {
  TEMPLATE_REGISTRY.set(template.key.trim().toUpperCase(), template);
}

export function getPayslipTemplate(countryCode?: string | null): PayslipTemplateDescriptor {
  const key = String(countryCode ?? "")
    .trim()
    .toUpperCase();
  if (key && TEMPLATE_REGISTRY.has(key)) {
    return TEMPLATE_REGISTRY.get(key)!;
  }
  return genericPayslipTemplate;
}

/**
 * Renders a full standalone printable HTML document for one or more payslips using the
 * country-keyed payslip template registry. Every slip preserves `<header class="slip-head">`.
 */
export function renderPayslipDocumentHtml(params: {
  slips: readonly PayslipTemplateSlipInput[];
  title?: string;
}): string {
  const body = params.slips
    .map((slip) => getPayslipTemplate(slip.entity.countryCode).renderSlipBodyHtml(slip))
    .join("\n");
  const title = escapeHtml(params.title || "Employee Payslips");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 20px; background: #f8fafc; color: #0f172a; font-family: 'Plus Jakarta Sans', 'Montserrat', sans-serif; font-size: 12px; }
    .slip { max-width: 720px; margin: 0 auto 24px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; page-break-after: always; }
    .slip:last-child { page-break-after: auto; }
    .slip-head-top { display: flex; justify-content: space-between; gap: 16px; border-bottom: 1px solid #e2e8f0; padding-bottom: 12px; }
    .eyebrow { font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #64748b; }
    h1 { margin: 4px 0 2px; font-family: 'Montserrat', 'Plus Jakarta Sans', sans-serif; font-size: 20px; font-weight: 700; }
    h2 { margin: 0 0 8px; font-family: 'Montserrat', 'Plus Jakarta Sans', sans-serif; font-size: 10px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: #64748b; }
    .sub { margin: 0; color: #475569; font-size: 12px; }
    .ref { text-align: right; font-size: 12px; color: #334155; }
    .ref span { display: block; color: #64748b; font-size: 11px; margin-top: 2px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 14px; }
    .card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; }
    .employer-card { margin-top: 12px; background: #f8fafc; }
    table { width: 100%; border-collapse: collapse; }
    td { padding: 4px 0; vertical-align: top; }
    td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    tfoot td { border-top: 1px solid #e2e8f0; padding-top: 6px; font-weight: 700; }
    .muted { color: #64748b; font-size: 11px; }
    .tag { display: inline-block; font-size: 9px; text-transform: uppercase; padding: 1px 5px; border-radius: 4px; background: #e2e8f0; color: #334155; margin-left: 4px; }
    .net-bar { margin-top: 14px; background: #0f172a; color: #ffffff; border-radius: 8px; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; }
    .net-bar span { font-size: 11px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; }
    .net-bar strong { font-size: 18px; font-variant-numeric: tabular-nums; }
    .slip-foot { margin-top: 12px; font-size: 11px; color: #64748b; }
    @media print { body { background: #fff; padding: 0; } .slip { border: none; margin: 0 auto; } }
  </style>
</head>
<body>${body}</body>
</html>`;
}

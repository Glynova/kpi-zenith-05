import { describe, expect, it } from "vitest";

import {
  genericPayslipTemplate,
  getPayslipTemplate,
  phPayslipTemplate,
  registerPayslipTemplate,
  renderPayslipDocumentHtml,
  type PayslipTemplateSlipInput,
} from "./payslip-templates";
import type { StatutoryLine } from "./types";

function makeBaseInput(
  overrides: Partial<PayslipTemplateSlipInput> = {},
): PayslipTemplateSlipInput {
  return {
    name: "Maria Santos",
    role: "Cashier",
    employeeCode: "EMP-001",
    taxStatus: "Regular",
    refCode: "PAY-2026-001",
    startDate: "2026-12-01",
    endDate: "2026-12-15",
    basicPay: 15000,
    isBasePayOverridden: false,
    overtimePay: 500,
    overtimeMinutes: 120,
    allowanceLabel: "Meal Allowance",
    allowanceAmount: 1000,
    grossEarnings: 16500,
    otherDeductionLabel: "Cash Advance",
    otherDeductions: 200,
    totalDeductions: 1700,
    netTakeHomePay: 14800,
    lines: [],
    warnings: [],
    entity: {
      legalName: "Manila Brew Inc.",
      countryCode: "PH",
      address: "123 Ayala Ave, Makati",
      taxId: "123-456-789-000",
      currencyCode: "PHP",
      locale: "en-PH",
    },
    ...overrides,
  };
}

describe("payslip templates", () => {
  it("selects PH template for PH and generic fallback for other/null countries", () => {
    expect(getPayslipTemplate("PH")).toBe(phPayslipTemplate);
    expect(getPayslipTemplate("ph")).toBe(phPayslipTemplate);
    expect(getPayslipTemplate("SG")).toBe(genericPayslipTemplate);
    expect(getPayslipTemplate(null)).toBe(genericPayslipTemplate);
  });

  it("renders PH template with ordered SSS, PhilHealth, Pag-IBIG, and BIR rows plus ER notes", () => {
    const lines: StatutoryLine[] = [
      {
        componentCode: "BIR_WHT",
        label: "BIR Withholding Tax",
        side: "tax",
        amountMinor: 50000,
        currencyCode: "PHP",
        currencyMinorUnit: 2,
        jurisdiction: "work",
      },
      {
        componentCode: "SSS_EE",
        label: "SSS Employee",
        side: "employee_deduction",
        amountMinor: 75000,
        currencyCode: "PHP",
        currencyMinorUnit: 2,
        jurisdiction: "work",
      },
      {
        componentCode: "SSS_ER",
        label: "SSS Employer",
        side: "employer_contribution",
        amountMinor: 150000,
        currencyCode: "PHP",
        currencyMinorUnit: 2,
        jurisdiction: "work",
      },
      {
        componentCode: "PHILHEALTH_EE",
        label: "PhilHealth Employee",
        side: "employee_deduction",
        amountMinor: 37500,
        currencyCode: "PHP",
        currencyMinorUnit: 2,
        jurisdiction: "work",
      },
      {
        componentCode: "PAGIBIG_EE",
        label: "Pag-IBIG Employee",
        side: "employee_deduction",
        amountMinor: 10000,
        currencyCode: "PHP",
        currencyMinorUnit: 2,
        jurisdiction: "work",
      },
    ];

    const rows = phPayslipTemplate.buildDeductionRows(makeBaseInput({ lines }));
    expect(rows.map((r) => r.key)).toEqual([
      "SSS_EE",
      "PHILHEALTH_EE",
      "PAGIBIG_EE",
      "BIR_WHT",
      "OTHER_DED",
    ]);
    expect(rows[0]!.employerNote).toMatch(/ER/i);

    const html = renderPayslipDocumentHtml({
      slips: [makeBaseInput({ lines })],
    });
    expect(html).toContain('<header class="slip-head">');
    expect(html).toContain("Payslip (PH)");
    expect(html).toContain("Employer Contributions");
    expect(html).toContain("SSS Employer");
  });

  it("renders GENERIC template with arbitrary lines, jurisdiction tags, and entity currency/locale", () => {
    const sgInput = makeBaseInput({
      basicPay: 5000,
      grossEarnings: 5000,
      otherDeductions: 0,
      totalDeductions: 1000,
      netTakeHomePay: 4000,
      entity: {
        legalName: "Lion City Roasters Pte Ltd",
        countryCode: "SG",
        currencyCode: "SGD",
        locale: "en-SG",
      },
      lines: [
        {
          componentCode: "CPF_EE",
          label: "CPF Employee",
          side: "employee_deduction",
          amountMinor: 100000,
          currencyCode: "SGD",
          currencyMinorUnit: 2,
          jurisdiction: "work",
        },
        {
          componentCode: "RES_TAX",
          label: "Residency Tax",
          side: "tax",
          amountMinor: 20000,
          currencyCode: "SGD",
          currencyMinorUnit: 2,
          jurisdiction: "residency",
        },
        {
          componentCode: "CPF_ER",
          label: "CPF Employer",
          side: "employer_contribution",
          amountMinor: 85000,
          currencyCode: "SGD",
          currencyMinorUnit: 2,
          jurisdiction: "work",
        },
      ],
    });

    const html = renderPayslipDocumentHtml({ slips: [sgInput] });
    expect(html).toContain('<header class="slip-head">');
    expect(html).toContain("Payslip (SG)");
    expect(html).toContain("Lion City Roasters Pte Ltd");
    expect(html).toContain("CPF Employee");
    expect(html).toContain('<span class="tag">work</span>');
    expect(html).toContain('<span class="tag">residency</span>');
    expect(html).toContain("CPF Employer");
    expect(html).toContain("1,000.00");
  });

  it("escapes untrusted text and renders all 4 payroll warning codes inside the slip", () => {
    const html = renderPayslipDocumentHtml({
      documentTitle: "<script>alert(1)</script>",
      slips: [
        makeBaseInput({
          name: '<b>Evil</b> & "Co"',
          entity: {
            legalName: "<img src=x onerror=alert(1)>",
            countryCode: "SG",
            currencyCode: "SGD",
            locale: "en-SG",
          },
          warnings: [
            { code: "CROSS_BORDER", message: "Work & <residency> differ" },
            { code: "COUNTRY_INFERRED", message: "Country inferred" },
            { code: "LEGACY_COUNTRY_UNCONFIRMED", message: "payroll country unconfirmed" },
            { code: "KNOWN_QUIRK_APPLIED", message: "Quirk active" },
          ],
        }),
      ],
    });

    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
    expect(html).not.toContain("<b>Evil</b>");
    expect(html).toContain("&lt;b&gt;Evil&lt;/b&gt; &amp; &quot;Co&quot;");
    expect(html).toContain("CROSS_BORDER");
    expect(html).toContain("COUNTRY_INFERRED");
    expect(html).toContain("LEGACY_COUNTRY_UNCONFIRMED");
    expect(html).toContain("KNOWN_QUIRK_APPLIED");
    expect(html).toContain("Work &amp; &lt;residency&gt; differ");
  });

  it("supports registering a custom template for a new country code", () => {
    const customTemplate = {
      ...genericPayslipTemplate,
      key: "ZZ",
      label: "Custom ZZ Slip",
    };
    registerPayslipTemplate(customTemplate);
    expect(getPayslipTemplate("zz")).toBe(customTemplate);
  });
});

import { describe, expect, it } from "vitest";

import { buildPrintablePayslipsHtml, enrichPayslipRow } from "@/lib/payroll-statutory";

import {
  attachWarningsToPrintablePayslipsHtml,
  buildGenericPayslipEmailHtml,
  buildGenericPayslipPlainText,
  formatPayslipCurrencyLocale,
  legacyPhFieldsToEmailLines,
} from "./email-format";

describe("generic payslip email formatting & legacy PH backward compatibility", () => {
  it("converts deprecated PH flat fields to generic lines[]", () => {
    const lines = legacyPhFieldsToEmailLines({
      currencyCode: "PHP",
      sssEmployee: 850,
      philHealthEmployee: 425,
      pagIbigEmployee: 100,
      withholdingTax: 781.2,
    });
    expect(lines).toHaveLength(4);
    expect(lines.map((l) => [l.componentCode, l.amountMinor])).toEqual([
      ["SSS_EE", 85000],
      ["PHILHEALTH_EE", 42500],
      ["PAGIBIG_EE", 10000],
      ["BIR_WHT", 78120],
    ]);
  });

  it("formats zero-decimal JPY and 3-decimal KWD using legal entity currency and locale", () => {
    const jpy = formatPayslipCurrencyLocale(250000, "JPY", "ja-JP");
    expect(jpy).toContain("250,000");
    expect(jpy).not.toContain(".00");

    const kwd = formatPayslipCurrencyLocale(1234.567, "KWD", "en-KW");
    expect(kwd).toContain("1,234.567");
  });

  it("renders arbitrary non-PH lines[], warnings, and escapes untrusted HTML", () => {
    const html = buildGenericPayslipEmailHtml({
      payload: {
        name: "Wei <script>alert(1)</script> Lin",
        role: "Engineer",
        employeeCode: "SG-01",
        taxStatus: "PR",
        refCode: "Draft #PAY-2026-06A",
        regularPay: 5000,
        overtimePay: 0,
        overtimeMinutes: 0,
        effectiveBasePay: 5000,
        isBasePayOverridden: false,
        additionAmount: 0,
        allowanceLabel: "Allowance",
        grossEarnings: 5000,
        otherDeductions: 0,
        otherDeductionLabel: "Other",
        totalDeductions: 1000,
        netTakeHomePay: 4000,
        lines: [
          {
            componentCode: "CPF_EE",
            label: "CPF Employee Contribution",
            side: "employee_deduction",
            amountMinor: 100000,
            currencyCode: "SGD",
            currencyMinorUnit: 2,
          },
        ],
        warnings: [
          {
            code: "CROSS_BORDER",
            message: "Work country (SG) differs from tax residency (PH).",
          },
        ],
      },
      businessName: "Daraven SG Pte Ltd",
      businessTaxId: "202500001K",
      currencyCode: "SGD",
      locale: "en-SG",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
    });

    expect(html).toContain("CPF Employee Contribution");
    expect(html).toContain("CROSS_BORDER");
    expect(html).toContain("Tax ID 202500001K");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");

    const text = buildGenericPayslipPlainText({
      payload: {
        name: "Wei Lin",
        role: "Engineer",
        employeeCode: "SG-01",
        taxStatus: "PR",
        refCode: "Draft #PAY-2026-06A",
        regularPay: 5000,
        overtimePay: 0,
        overtimeMinutes: 0,
        effectiveBasePay: 5000,
        isBasePayOverridden: false,
        additionAmount: 0,
        allowanceLabel: "Allowance",
        grossEarnings: 5000,
        otherDeductions: 0,
        otherDeductionLabel: "Other",
        totalDeductions: 1000,
        netTakeHomePay: 4000,
        lines: [
          {
            componentCode: "CPF_EE",
            label: "CPF Employee Contribution",
            side: "employee_deduction",
            amountMinor: 100000,
            currencyCode: "SGD",
            currencyMinorUnit: 2,
          },
        ],
        warnings: [
          {
            code: "LEGACY_COUNTRY_UNCONFIRMED",
            message: "payroll country unconfirmed",
          },
        ],
      },
      businessName: "Daraven SG Pte Ltd",
      currencyCode: "SGD",
      locale: "en-SG",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
    });

    expect(text).toContain("CPF Employee Contribution");
    expect(text).toContain("LEGACY_COUNTRY_UNCONFIRMED");
    expect(text).toContain("payroll country unconfirmed");
  });

  it("attaches all four statutory warnings to printable payslip HTML and escapes HTML", () => {
    const row = enrichPayslipRow({
      base: {
        staffId: "emp-1",
        name: "Ana Santos",
        employeeCode: "PH-01",
        role: "Cashier",
        dailyRate: 1250,
        hourlyRate: 156.25,
        perMinuteRate: 2.6,
        overtimeMode: "multiplier",
        overtimeMultiplier: 1.25,
        overtimeHourlyRate: 195.31,
        overtimePerMinuteRate: 3.26,
        workedMinutes: 4800,
        regularMinutes: 4800,
        overtimeMinutes: 0,
        durationLabel: "80h 00m",
        overtimeDurationLabel: "0h 00m",
        shiftCount: 10,
        workingDays: 10,
        openShiftCount: 0,
        regularPay: 17000,
        overtimePay: 0,
        calculatedPay: 17000,
        basePayOverride: null,
        effectiveBasePay: 17000,
        isBasePayOverridden: false,
        defaultAddition: 0,
        defaultDeduction: 0,
        periodAdditionOverride: 0,
        periodDeductionOverride: 0,
        additionAmount: 0,
        additionSource: "none",
        deductionAmount: 0,
        deductionSource: "none",
        adjustmentNote: "",
        netPayBeforeClamp: 17000,
        netPay: 17000,
        shifts: [],
      },
      email: "ana@example.com",
      phone: "09170000000",
      startDate: "2026-06-01",
      endDate: "2026-06-15",
      periodFactor: 0.5,
      hasPaidPayout: false,
      statutoryConfig: { mode: "auto", taxStatus: "Regular" },
    });

    const baseHtml = buildPrintablePayslipsHtml({
      rows: [row],
      businessName: "Daraven Test",
      currency: "PHP",
      startDate: "2026-06-01",
      endDate: "2026-06-15",
    });

    // Confirm real buildPrintablePayslipsHtml output contains the exact expected anchor.
    expect(baseHtml.match(/<header class="slip-head">[\s\S]*?<\/header>/g)).toHaveLength(1);

    const withWarnings = attachWarningsToPrintablePayslipsHtml(baseHtml, [
      [
        { code: "CROSS_BORDER", message: "Work country (PH) != residency (SG)." },
        {
          code: "COUNTRY_INFERRED",
          message: "Inferred from legal entity <script>alert(1)</script>.",
        },
        {
          code: "LEGACY_COUNTRY_UNCONFIRMED",
          message: "payroll country unconfirmed — confirm legal entity.",
        },
        { code: "KNOWN_QUIRK_APPLIED", message: "Legacy BIR Bracket 2 gap preserved." },
      ],
    ]);

    expect(withWarnings).toContain("slip-warnings");
    expect(withWarnings).toContain("CROSS_BORDER");
    expect(withWarnings).toContain("COUNTRY_INFERRED");
    expect(withWarnings).toContain("LEGACY_COUNTRY_UNCONFIRMED");
    expect(withWarnings).toContain("payroll country unconfirmed");
    expect(withWarnings).toContain("KNOWN_QUIRK_APPLIED");
    expect(withWarnings).not.toContain("<script>alert(1)</script>");
    expect(withWarnings).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");

    // Fail loudly if printable HTML markup changes its anchor element/class.
    const alteredMarkup = baseHtml.replace('class="slip-head"', 'class="slip-header-renamed"');
    expect(() =>
      attachWarningsToPrintablePayslipsHtml(alteredMarkup, [
        [{ code: "CROSS_BORDER", message: "Must not be silently dropped." }],
      ]),
    ).toThrow(/expected 1 <header class="slip-head"> anchor\(s\) in printable HTML, found 0/i);

    // Fail loudly if warning array length does not match number of printable slips.
    expect(() =>
      attachWarningsToPrintablePayslipsHtml(baseHtml, [
        [{ code: "CROSS_BORDER", message: "Slip 1" }],
        [{ code: "COUNTRY_INFERRED", message: "Slip 2 missing" }],
      ]),
    ).toThrow(/expected 2 <header class="slip-head"> anchor\(s\) in printable HTML, found 1/i);
  });
});

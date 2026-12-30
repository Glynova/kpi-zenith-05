import { describe, expect, it } from "vitest";

import type { StaffPayslipData } from "@/lib/payslip";
import {
  buildEmployeePayslipEmailHtml,
  buildEmployeePayslipPlainText,
  buildPayslipBankExportCsv,
  computePhStatutoryDeductions,
  enrichPayslipRow,
  type StaffStatutoryConfig,
} from "@/lib/payroll-statutory";

/**
 * Golden / characterization tests locking EXACT current PH statutory behavior
 * against unmodified `src/lib/payroll-statutory.ts` BEFORE Phase 2 refactoring.
 *
 * Every expected value here must continue to match to the exact centavo (0.01)
 * after moving PH formulas into `PHPack` with integer minor units.
 */

function makeBasePayslip(overrides: Partial<StaffPayslipData> = {}): StaffPayslipData {
  const effectiveBasePay = overrides.effectiveBasePay ?? 15000;
  const additionAmount = overrides.additionAmount ?? 1000;
  const deductionAmount = overrides.deductionAmount ?? 500;
  return {
    staffId: "emp-001",
    name: "Maria Santos",
    employeeCode: "EMP-0001",
    role: "Store Manager",
    dailyRate: 1250,
    hourlyRate: 156.25,
    perMinuteRate: 2.6,
    overtimeMode: "multiplier",
    overtimeMultiplier: 1.25,
    overtimeHourlyRate: 195.31,
    overtimePerMinuteRate: 3.26,
    workedMinutes: 5760,
    regularMinutes: 5280,
    overtimeMinutes: 480,
    durationLabel: "96h 00m",
    overtimeDurationLabel: "8h 00m",
    shiftCount: 12,
    workingDays: 12,
    openShiftCount: 0,
    regularPay: 13750,
    overtimePay: 1250,
    calculatedPay: 15000,
    basePayOverride: null,
    effectiveBasePay,
    isBasePayOverridden: false,
    defaultAddition: 0,
    defaultDeduction: 0,
    periodAdditionOverride: additionAmount,
    periodDeductionOverride: deductionAmount,
    additionAmount,
    additionSource: additionAmount > 0 ? "period" : "none",
    deductionAmount,
    deductionSource: deductionAmount > 0 ? "period" : "none",
    adjustmentNote: "Rice allowance; cash advance loan",
    netPayBeforeClamp: effectiveBasePay + additionAmount - deductionAmount,
    netPay: Math.max(0, effectiveBasePay + additionAmount - deductionAmount),
    shifts: [],
    ...overrides,
  };
}

describe("PH statutory golden characterization tests (26 core cases)", () => {
  const cases: ReadonlyArray<{
    id: number;
    label: string;
    gross: number;
    factor: number;
    config?: Partial<StaffStatutoryConfig>;
    expected: {
      sssEmployee: number;
      sssEmployer: number;
      philHealthEmployee: number;
      philHealthEmployer: number;
      pagIbigEmployee: number;
      pagIbigEmployer: number;
      withholdingTax: number;
      totalEmployeeStatutory: number;
      totalEmployerStatutory: number;
    };
  }> = [
    {
      id: 1,
      label: "Zero gross (semi-monthly)",
      gross: 0,
      factor: 0.5,
      expected: {
        sssEmployee: 0,
        sssEmployer: 0,
        philHealthEmployee: 0,
        philHealthEmployer: 0,
        pagIbigEmployee: 0,
        pagIbigEmployer: 0,
        withholdingTax: 0,
        totalEmployeeStatutory: 0,
        totalEmployerStatutory: 0,
      },
    },
    {
      id: 2,
      label: "Pag-IBIG 1% tier (monthly 1,500)",
      gross: 1500,
      factor: 1.0,
      expected: {
        sssEmployee: 250,
        sssEmployer: 500,
        philHealthEmployee: 250,
        philHealthEmployer: 250,
        pagIbigEmployee: 15,
        pagIbigEmployer: 30,
        withholdingTax: 0,
        totalEmployeeStatutory: 515,
        totalEmployerStatutory: 780,
      },
    },
    {
      id: 3,
      label: "Pag-IBIG 2% threshold (monthly 1,501)",
      gross: 1501,
      factor: 1.0,
      expected: {
        sssEmployee: 250,
        sssEmployer: 500,
        philHealthEmployee: 250,
        philHealthEmployer: 250,
        pagIbigEmployee: 30.02,
        pagIbigEmployer: 30.02,
        withholdingTax: 0,
        totalEmployeeStatutory: 530.02,
        totalEmployerStatutory: 780.02,
      },
    },
    {
      id: 4,
      label: "Below SSS & PhilHealth floors (SM 2,000 => 4,000/mo)",
      gross: 2000,
      factor: 0.5,
      expected: {
        sssEmployee: 125,
        sssEmployer: 250,
        philHealthEmployee: 125,
        philHealthEmployer: 125,
        pagIbigEmployee: 40,
        pagIbigEmployer: 40,
        withholdingTax: 0,
        totalEmployeeStatutory: 290,
        totalEmployerStatutory: 415,
      },
    },
    {
      id: 5,
      label: "At SSS floor / below PH floor (SM 2,500 => 5,000/mo)",
      gross: 2500,
      factor: 0.5,
      expected: {
        sssEmployee: 125,
        sssEmployer: 250,
        philHealthEmployee: 125,
        philHealthEmployer: 125,
        pagIbigEmployee: 50,
        pagIbigEmployer: 50,
        withholdingTax: 0,
        totalEmployeeStatutory: 300,
        totalEmployerStatutory: 425,
      },
    },
    {
      id: 6,
      label: "At PH floor / Pag-IBIG cap (SM 5,000 => 10,000/mo)",
      gross: 5000,
      factor: 0.5,
      expected: {
        sssEmployee: 250,
        sssEmployer: 500,
        philHealthEmployee: 125,
        philHealthEmployer: 125,
        pagIbigEmployee: 100,
        pagIbigEmployer: 100,
        withholdingTax: 0,
        totalEmployeeStatutory: 475,
        totalEmployerStatutory: 725,
      },
    },
    {
      id: 7,
      label: "Mid-salary taxable (SM 15,000 => 30,000/mo)",
      gross: 15000,
      factor: 0.5,
      expected: {
        sssEmployee: 750,
        sssEmployer: 1500,
        philHealthEmployee: 375,
        philHealthEmployer: 375,
        pagIbigEmployee: 100,
        pagIbigEmployer: 100,
        withholdingTax: 503.7,
        totalEmployeeStatutory: 1728.7,
        totalEmployerStatutory: 1975,
      },
    },
    {
      id: 8,
      label: "At SSS ceiling (SM 17,500 => 35,000/mo)",
      gross: 17500,
      factor: 0.5,
      expected: {
        sssEmployee: 875,
        sssEmployer: 1750,
        philHealthEmployee: 437.5,
        philHealthEmployer: 437.5,
        pagIbigEmployee: 100,
        pagIbigEmployer: 100,
        withholdingTax: 850.58,
        totalEmployeeStatutory: 2263.08,
        totalEmployerStatutory: 2287.5,
      },
    },
    {
      id: 9,
      label: "Above SSS cap, below PH cap (monthly 60,000)",
      gross: 60000,
      factor: 1.0,
      expected: {
        sssEmployee: 1750,
        sssEmployer: 3500,
        philHealthEmployee: 1500,
        philHealthEmployer: 1500,
        pagIbigEmployee: 200,
        pagIbigEmployer: 200,
        withholdingTax: 6518.2,
        totalEmployeeStatutory: 9968.2,
        totalEmployerStatutory: 5200,
      },
    },
    {
      id: 10,
      label: "At PhilHealth ceiling (monthly 100,000)",
      gross: 100000,
      factor: 1.0,
      expected: {
        sssEmployee: 1750,
        sssEmployer: 3500,
        philHealthEmployee: 2500,
        philHealthEmployer: 2500,
        pagIbigEmployee: 200,
        pagIbigEmployer: 200,
        withholdingTax: 15762.4,
        totalEmployeeStatutory: 20212.4,
        totalEmployerStatutory: 6200,
      },
    },
    {
      id: 11,
      label: "Above PhilHealth ceiling (SM 60,000 => 120,000/mo)",
      gross: 60000,
      factor: 0.5,
      expected: {
        sssEmployee: 875,
        sssEmployer: 1750,
        philHealthEmployee: 1250,
        philHealthEmployer: 1250,
        pagIbigEmployee: 100,
        pagIbigEmployer: 100,
        withholdingTax: 10381.2,
        totalEmployeeStatutory: 12606.2,
        totalEmployerStatutory: 3100,
      },
    },
    {
      id: 12,
      label: "Minimum Wage Earner (SM 12,000, taxStatus=MWE)",
      gross: 12000,
      factor: 0.5,
      config: { taxStatus: "MWE" },
      expected: {
        sssEmployee: 600,
        sssEmployer: 1200,
        philHealthEmployee: 300,
        philHealthEmployer: 300,
        pagIbigEmployee: 100,
        pagIbigEmployer: 100,
        withholdingTax: 0,
        totalEmployeeStatutory: 1000,
        totalEmployerStatutory: 1600,
      },
    },
    {
      id: 13,
      label: "BIR B1 upper boundary (taxable 16,666)",
      gross: 16666,
      factor: 0.5,
      config: { includeSss: false, includePhilHealth: false, includePagIbig: false },
      expected: {
        sssEmployee: 0,
        sssEmployer: 0,
        philHealthEmployee: 0,
        philHealthEmployer: 0,
        pagIbigEmployee: 0,
        pagIbigEmployer: 0,
        withholdingTax: 937.35,
        totalEmployeeStatutory: 937.35,
        totalEmployerStatutory: 0,
      },
    },
    {
      id: 14,
      label:
        "KNOWN QUIRK: BIR B2 fractional gap 16,666.01-16,666.99 under-taxed (taxable 16,666.50)",
      gross: 16666.5,
      factor: 0.5,
      config: { includeSss: false, includePhilHealth: false, includePagIbig: false },
      expected: {
        sssEmployee: 0,
        sssEmployer: 0,
        philHealthEmployee: 0,
        philHealthEmployer: 0,
        pagIbigEmployee: 0,
        pagIbigEmployer: 0,
        withholdingTax: 937.4, // KNOWN QUIRK: 937.5 + (16666.5 - 16667) * 0.2 = 937.40
        totalEmployeeStatutory: 937.4,
        totalEmployerStatutory: 0,
      },
    },
    {
      id: 15,
      label: "BIR B2 lower boundary (taxable 16,667)",
      gross: 16667,
      factor: 0.5,
      config: { includeSss: false, includePhilHealth: false, includePagIbig: false },
      expected: {
        sssEmployee: 0,
        sssEmployer: 0,
        philHealthEmployee: 0,
        philHealthEmployer: 0,
        pagIbigEmployee: 0,
        pagIbigEmployer: 0,
        withholdingTax: 937.5,
        totalEmployeeStatutory: 937.5,
        totalEmployerStatutory: 0,
      },
    },
    {
      id: 16,
      label: "BIR B2 upper boundary (taxable 33,332)",
      gross: 33332,
      factor: 0.5,
      config: { includeSss: false, includePhilHealth: false, includePagIbig: false },
      expected: {
        sssEmployee: 0,
        sssEmployer: 0,
        philHealthEmployee: 0,
        philHealthEmployer: 0,
        pagIbigEmployee: 0,
        pagIbigEmployer: 0,
        withholdingTax: 4270.5,
        totalEmployeeStatutory: 4270.5,
        totalEmployerStatutory: 0,
      },
    },
    {
      id: 17,
      label: "BIR B3 lower boundary (taxable 33,333)",
      gross: 33333,
      factor: 0.5,
      config: { includeSss: false, includePhilHealth: false, includePagIbig: false },
      expected: {
        sssEmployee: 0,
        sssEmployer: 0,
        philHealthEmployee: 0,
        philHealthEmployer: 0,
        pagIbigEmployee: 0,
        pagIbigEmployer: 0,
        withholdingTax: 4270.7,
        totalEmployeeStatutory: 4270.7,
        totalEmployerStatutory: 0,
      },
    },
    {
      id: 18,
      label: "BIR B3 upper boundary (taxable 83,332)",
      gross: 83332,
      factor: 0.5,
      config: { includeSss: false, includePhilHealth: false, includePagIbig: false },
      expected: {
        sssEmployee: 0,
        sssEmployer: 0,
        philHealthEmployee: 0,
        philHealthEmployer: 0,
        pagIbigEmployee: 0,
        pagIbigEmployer: 0,
        withholdingTax: 16770.45,
        totalEmployeeStatutory: 16770.45,
        totalEmployerStatutory: 0,
      },
    },
    {
      id: 19,
      label: "BIR B4 lower boundary (taxable 83,333)",
      gross: 83333,
      factor: 0.5,
      config: { includeSss: false, includePhilHealth: false, includePagIbig: false },
      expected: {
        sssEmployee: 0,
        sssEmployer: 0,
        philHealthEmployee: 0,
        philHealthEmployer: 0,
        pagIbigEmployee: 0,
        pagIbigEmployer: 0,
        withholdingTax: 16770.7,
        totalEmployeeStatutory: 16770.7,
        totalEmployerStatutory: 0,
      },
    },
    {
      id: 20,
      label: "BIR B4 upper boundary (taxable 333,332)",
      gross: 333332,
      factor: 0.5,
      config: { includeSss: false, includePhilHealth: false, includePagIbig: false },
      expected: {
        sssEmployee: 0,
        sssEmployer: 0,
        philHealthEmployee: 0,
        philHealthEmployer: 0,
        pagIbigEmployee: 0,
        pagIbigEmployer: 0,
        withholdingTax: 91770.4,
        totalEmployeeStatutory: 91770.4,
        totalEmployerStatutory: 0,
      },
    },
    {
      id: 21,
      label: "BIR B5 lower boundary (taxable 333,333)",
      gross: 333333,
      factor: 0.5,
      config: { includeSss: false, includePhilHealth: false, includePagIbig: false },
      expected: {
        sssEmployee: 0,
        sssEmployer: 0,
        philHealthEmployee: 0,
        philHealthEmployer: 0,
        pagIbigEmployee: 0,
        pagIbigEmployer: 0,
        withholdingTax: 91770.7,
        totalEmployeeStatutory: 91770.7,
        totalEmployerStatutory: 0,
      },
    },
    {
      id: 22,
      label: "BIR B5 above threshold (taxable 400,000)",
      gross: 400000,
      factor: 0.5,
      config: { includeSss: false, includePhilHealth: false, includePagIbig: false },
      expected: {
        sssEmployee: 0,
        sssEmployer: 0,
        philHealthEmployee: 0,
        philHealthEmployer: 0,
        pagIbigEmployee: 0,
        pagIbigEmployer: 0,
        withholdingTax: 115104.15,
        totalEmployeeStatutory: 115104.15,
        totalEmployerStatutory: 0,
      },
    },
    {
      id: 23,
      label: "Auto mode per-component overrides (SM 15,000)",
      gross: 15000,
      factor: 0.5,
      config: { manualSss: 500, manualWithholdingTax: 123.45 },
      expected: {
        sssEmployee: 500,
        sssEmployer: 1500,
        philHealthEmployee: 375,
        philHealthEmployer: 375,
        pagIbigEmployee: 100,
        pagIbigEmployer: 100,
        withholdingTax: 123.45,
        totalEmployeeStatutory: 1098.45,
        totalEmployerStatutory: 1975,
      },
    },
    {
      id: 24,
      label: "Manual mode (SM 15,000)",
      gross: 15000,
      factor: 0.5,
      config: {
        mode: "manual",
        manualSss: 400,
        manualPhilHealth: 250,
        manualPagIbig: 100,
        manualWithholdingTax: 0,
      },
      expected: {
        sssEmployee: 400,
        sssEmployer: 1500,
        philHealthEmployee: 250,
        philHealthEmployer: 375,
        pagIbigEmployee: 100,
        pagIbigEmployer: 100,
        withholdingTax: 0,
        totalEmployeeStatutory: 750,
        totalEmployerStatutory: 1975,
      },
    },
    {
      id: 25,
      label: "Off mode (SM 15,000)",
      gross: 15000,
      factor: 0.5,
      config: { mode: "off" },
      expected: {
        sssEmployee: 0,
        sssEmployer: 0,
        philHealthEmployee: 0,
        philHealthEmployer: 0,
        pagIbigEmployee: 0,
        pagIbigEmployer: 0,
        withholdingTax: 0,
        totalEmployeeStatutory: 0,
        totalEmployerStatutory: 0,
      },
    },
    {
      id: 26,
      label: "Custom 10-day period (factor=10/30)",
      gross: 10000,
      factor: 10 / 30,
      expected: {
        sssEmployee: 500,
        sssEmployer: 1000,
        philHealthEmployee: 250,
        philHealthEmployer: 250,
        pagIbigEmployee: 66.67,
        pagIbigEmployer: 66.67,
        withholdingTax: 335.8,
        totalEmployeeStatutory: 1152.47,
        totalEmployerStatutory: 1316.67,
      },
    },
  ];

  for (const tc of cases) {
    it(`#${tc.id} ${tc.label}`, () => {
      const actual = computePhStatutoryDeductions({
        periodGrossPay: tc.gross,
        periodFactor: tc.factor,
        config: { mode: "auto", ...tc.config },
      });
      expect({
        sssEmployee: actual.sssEmployee,
        sssEmployer: actual.sssEmployer,
        philHealthEmployee: actual.philHealthEmployee,
        philHealthEmployer: actual.philHealthEmployer,
        pagIbigEmployee: actual.pagIbigEmployee,
        pagIbigEmployer: actual.pagIbigEmployer,
        withholdingTax: actual.withholdingTax,
        totalEmployeeStatutory: actual.totalEmployeeStatutory,
        totalEmployerStatutory: actual.totalEmployerStatutory,
      }).toEqual(tc.expected);
    });
  }
});

describe("PH statutory edge cases (step boundaries, half-centavo, invalid inputs)", () => {
  it("SSS MSC step boundaries around 15,000 (14,749.99 / 14,750 / 15,249.99 / 15,250)", () => {
    const stepCases = [
      { gross: 14749.99, sssEe: 725, sssEr: 1450 },
      { gross: 14750, sssEe: 750, sssEr: 1500 },
      { gross: 15249.99, sssEe: 750, sssEr: 1500 },
      { gross: 15250, sssEe: 775, sssEr: 1550 },
    ];
    for (const sc of stepCases) {
      const res = computePhStatutoryDeductions({
        periodGrossPay: sc.gross,
        periodFactor: 1.0,
        config: { mode: "auto" },
      });
      expect(res.sssEmployee).toBe(sc.sssEe);
      expect(res.sssEmployer).toBe(sc.sssEr);
    }
  });

  it("half-centavo rounding matches current roundCents behavior (half-up)", () => {
    const phHalf = computePhStatutoryDeductions({
      periodGrossPay: 10000.2, // 2.5% = 250.005 -> 250.01
      periodFactor: 1.0,
      config: { mode: "auto" },
    });
    expect(phHalf.philHealthEmployee).toBe(250.01);
    expect(phHalf.philHealthEmployer).toBe(250.01);

    const birHalfA = computePhStatutoryDeductions({
      periodGrossPay: 10417.1, // (10417.1 - 10417) * 0.15 = 0.015 -> 0.02
      periodFactor: 0.5,
      config: {
        mode: "auto",
        includeSss: false,
        includePhilHealth: false,
        includePagIbig: false,
      },
    });
    expect(birHalfA.withholdingTax).toBe(0.02);

    const birHalfB = computePhStatutoryDeductions({
      periodGrossPay: 10417.5, // (10417.5 - 10417) * 0.15 = 0.075 -> 0.08
      periodFactor: 0.5,
      config: {
        mode: "auto",
        includeSss: false,
        includePhilHealth: false,
        includePagIbig: false,
      },
    });
    expect(birHalfB.withholdingTax).toBe(0.08);
  });

  it("handles negative, NaN, and Infinity gross and invalid factor safely", () => {
    for (const badGross of [
      -5000,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      const res = computePhStatutoryDeductions({
        periodGrossPay: badGross,
        periodFactor: 0.5,
        config: { mode: "auto" },
      });
      expect(res.totalEmployeeStatutory).toBe(0);
      expect(res.totalEmployerStatutory).toBe(0);
      expect(res.activeTags).toEqual([]);
    }

    const badFactor = computePhStatutoryDeductions({
      periodGrossPay: 15000,
      periodFactor: Number.NaN, // falls back to 0.5
      config: { mode: "auto" },
    });
    expect(badFactor.sssEmployee).toBe(750);
    expect(badFactor.withholdingTax).toBe(503.7);
    expect(badFactor.totalEmployeeStatutory).toBe(1728.7);
  });
});

describe("enrichPayslipRow, CSV export, and email builders golden snapshots", () => {
  const baseWithAllowancesAndLoan = makeBasePayslip({
    effectiveBasePay: 15000,
    additionAmount: 2000,
    deductionAmount: 500, // e.g., salary loan / other deduction
  });

  it("snapshots full enrichPayslipRow output with allowances, other deductions/loans, and PH auto mode", () => {
    const row = enrichPayslipRow({
      base: baseWithAllowancesAndLoan,
      email: "maria@example.ph",
      phone: "+639171234567",
      startDate: "2026-06-01",
      endDate: "2026-06-15",
      periodFactor: 0.5,
      hasPaidPayout: false,
      statutoryConfig: {
        mode: "auto",
        taxStatus: "Regular",
        allowanceLabel: "Rice & Transport",
        otherDeductionLabel: "Salary Loan",
      },
    });

    // Gross = 15,000 + 2,000 = 17,000 => monthly 34,000 => SSS MSC 34,000 => EE 850, ER 1,700
    // PhilHealth 34,000 * 0.025 * 0.5 = 425; Pag-IBIG = 100
    // Taxable = 17,000 - 850 - 425 - 100 = 15,625 => BIR = (15625 - 10417) * 0.15 = 781.20
    // Total EE statutory = 2,156.20; total deductions = 2,156.20 + 500 = 2,656.20; net = 14,343.80
    expect(row).toEqual({
      ...baseWithAllowancesAndLoan,
      email: "maria@example.ph",
      phone: "+639171234567",
      avatarUrl: null,
      defaultAvatar: "unspecified",
      grossEarnings: 17000,
      statutory: {
        mode: "auto",
        taxStatus: "Regular",
        sssEmployee: 850,
        sssEmployer: 1700,
        philHealthEmployee: 425,
        philHealthEmployer: 425,
        pagIbigEmployee: 100,
        pagIbigEmployer: 100,
        withholdingTax: 781.2,
        totalEmployeeStatutory: 2156.2,
        totalEmployerStatutory: 2225,
        activeTags: ["SSS", "PhilHealth", "Pag-IBIG", "W/H Tax"],
      },
      statutoryConfig: {
        mode: "auto",
        taxStatus: "Regular",
        includeSss: true,
        includePhilHealth: true,
        includePagIbig: true,
        includeWithholdingTax: true,
        manualSss: null,
        manualPhilHealth: null,
        manualPagIbig: null,
        manualWithholdingTax: null,
        allowanceLabel: "Rice & Transport",
        otherDeductionLabel: "Salary Loan",
      },
      otherDeductions: 500,
      totalDeductions: 2656.2,
      netTakeHomePay: 14343.8,
      status: "pending",
      hasPaidPayout: false,
      allowanceLabel: "Rice & Transport",
      otherDeductionLabel: "Salary Loan",
      refCode: "Draft #PAY-2026-06A",
    });
  });

  it("clamps netTakeHomePay to 0 when loans/deductions exceed gross earnings", () => {
    const row = enrichPayslipRow({
      base: makeBasePayslip({
        effectiveBasePay: 5000,
        additionAmount: 0,
        deductionAmount: 8000,
      }),
      email: "loan@example.ph",
      phone: "",
      startDate: "2026-06-01",
      endDate: "2026-06-15",
      periodFactor: 0.5,
      hasPaidPayout: false,
      statutoryConfig: { mode: "auto", otherDeductionLabel: "Company Loan" },
    });

    expect(row.grossEarnings).toBe(5000);
    expect(row.statutory.totalEmployeeStatutory).toBe(475);
    expect(row.otherDeductions).toBe(8000);
    expect(row.totalDeductions).toBe(8475);
    expect(row.netTakeHomePay).toBe(0);
    expect(row.status).toBe("pending");
  });

  it("snapshots buildPayslipBankExportCsv including formula-leading cell neutralization", () => {
    const row = enrichPayslipRow({
      base: baseWithAllowancesAndLoan,
      email: "maria@example.ph",
      phone: "+639171234567",
      startDate: "2026-06-01",
      endDate: "2026-06-15",
      periodFactor: 0.5,
      hasPaidPayout: true,
      statutoryConfig: {
        mode: "auto",
        taxStatus: "Regular",
        allowanceLabel: "Rice & Transport",
        otherDeductionLabel: "Salary Loan",
      },
    });

    const csv = buildPayslipBankExportCsv({
      rows: [row],
      startDate: "2026-06-01",
      endDate: "2026-06-15",
      businessName: "=CMD('bad')",
      currency: "PHP",
    });

    expect(csv).toMatchInlineSnapshot(`
      ""Business","Pay Period","Employee ID","Employee Name","Role","Email","Tax Status","Basic Pay","Overtime Pay","Allowance / Additions","Gross Earnings","SSS (EE)","PhilHealth (EE)","Pag-IBIG (EE)","Withholding Tax (BIR)","Other Deductions","Total Deductions","Net Take-Home Pay","Currency","Status"
      "'=CMD('bad')","Jun 1, 2026 – Jun 15, 2026","EMP-0001","Maria Santos","Store Manager","maria@example.ph","Regular",13750.00,1250.00,2000.00,17000.00,850.00,425.00,100.00,781.20,500.00,2656.20,14343.80,"PHP","RELEASED""
    `);
  });

  it("snapshots buildEmployeePayslipEmailHtml and buildEmployeePayslipPlainText", () => {
    const row = enrichPayslipRow({
      base: baseWithAllowancesAndLoan,
      email: "maria@example.ph",
      phone: "+639171234567",
      startDate: "2026-06-01",
      endDate: "2026-06-15",
      periodFactor: 0.5,
      hasPaidPayout: false,
      statutoryConfig: {
        mode: "auto",
        taxStatus: "Regular",
        allowanceLabel: "Rice & Transport",
        otherDeductionLabel: "Salary Loan",
      },
    });

    const html = buildEmployeePayslipEmailHtml({
      row,
      businessName: "Kape & Pan",
      businessAddress: "123 Ayala Ave, Makati",
      businessTin: "123-456-789-000",
      currency: "₱",
      startDate: "2026-06-01",
      endDate: "2026-06-15",
    });

    expect(html).toContain("Kape &amp; Pan · Payslip");
    expect(html).toContain("SSS Contribution");
    expect(html).toContain("PhilHealth");
    expect(html).toContain("Pag-IBIG Fund");
    expect(html).toContain("Withholding Tax (BIR)");
    expect(html).toContain("Rice &amp; Transport");
    expect(html).toContain("Salary Loan");
    expect(html).toContain("₱17,000.00");
    expect(html).toContain("₱850.00");
    expect(html).toContain("₱425.00");
    expect(html).toContain("₱100.00");
    expect(html).toContain("₱781.20");
    expect(html).toContain("₱2,656.20");
    expect(html).toContain("₱14,343.80");
    expect(html).toContain("TIN 123-456-789-000");
    expect(html).toMatchInlineSnapshot(`
      "<!doctype html>
      <html lang="en">
      <head><meta charset="utf-8" /><title>Payslip — Maria Santos</title></head>
      <body style="margin:0;padding:24px;background:#F8FAFC;font-family:'Plus Jakarta Sans','Montserrat',sans-serif;color:#0F172A;">
        <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden;">
          <div style="padding:20px 24px;border-bottom:1px solid #E2E8F0;">
            <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;color:#64748B;text-transform:uppercase;">Kape &amp; Pan · Payslip</div>
            <div style="margin-top:6px;font-family:'Montserrat','Plus Jakarta Sans',sans-serif;font-size:20px;font-weight:700;color:#0F172A;">Maria Santos</div>
            <div style="margin-top:2px;font-size:13px;color:#475569;">Store Manager · ID: EMP-0001 · Tax Status: Regular</div>
            <div style="margin-top:10px;font-size:12px;color:#334155;"><strong>Pay Period:</strong> Jun 1, 2026 – Jun 15, 2026 · Draft #PAY-2026-06A</div>
          </div>
          <div style="padding:20px 24px;">
            <div style="border:1px solid #E2E8F0;border-radius:10px;padding:12px 16px;margin-bottom:14px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.05em;color:#64748B;text-transform:uppercase;margin-bottom:6px;">Earnings</div>
              <table style="width:100%;border-collapse:collapse;"><tr><td style="padding:8px 0;color:#475569;font-size:13px;">Basic Pay</td><td style="padding:8px 0;text-align:right;font-weight:600;color:#0F172A;font-size:13px;">₱13,750.00</td></tr><tr><td style="padding:8px 0;color:#475569;font-size:13px;">Overtime (8.0 hrs)</td><td style="padding:8px 0;text-align:right;font-weight:600;color:#0F172A;font-size:13px;">₱1,250.00</td></tr><tr><td style="padding:8px 0;color:#475569;font-size:13px;">Rice &amp; Transport</td><td style="padding:8px 0;text-align:right;font-weight:600;color:#0F172A;font-size:13px;">₱2,000.00</td></tr>
                <tr style="border-top:1px solid #E2E8F0;"><td style="padding:10px 0 2px;font-weight:700;font-size:13px;color:#0F172A;">Total Gross Earnings</td><td style="padding:10px 0 2px;text-align:right;font-weight:700;font-size:14px;color:#0F172A;">₱17,000.00</td></tr>
              </table>
            </div>
            <div style="border:1px solid #E2E8F0;border-radius:10px;padding:12px 16px;margin-bottom:16px;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.05em;color:#64748B;text-transform:uppercase;margin-bottom:6px;">Statutory &amp; Tax Deductions</div>
              <table style="width:100%;border-collapse:collapse;">
                <tr><td style="padding:7px 0;color:#475569;font-size:13px;">SSS Contribution</td><td style="padding:7px 0;text-align:right;color:#0F172A;font-size:13px;">₱850.00</td></tr><tr><td style="padding:7px 0;color:#475569;font-size:13px;">PhilHealth</td><td style="padding:7px 0;text-align:right;color:#0F172A;font-size:13px;">₱425.00</td></tr><tr><td style="padding:7px 0;color:#475569;font-size:13px;">Pag-IBIG Fund</td><td style="padding:7px 0;text-align:right;color:#0F172A;font-size:13px;">₱100.00</td></tr><tr><td style="padding:7px 0;color:#475569;font-size:13px;">Withholding Tax (BIR)</td><td style="padding:7px 0;text-align:right;color:#0F172A;font-size:13px;">₱781.20</td></tr><tr><td style="padding:7px 0;color:#475569;font-size:13px;">Salary Loan</td><td style="padding:7px 0;text-align:right;color:#0F172A;font-size:13px;">₱500.00</td></tr>
                <tr style="border-top:1px solid #E2E8F0;"><td style="padding:10px 0 2px;font-weight:700;font-size:13px;color:#0F172A;">Total Deductions</td><td style="padding:10px 0 2px;text-align:right;font-weight:700;font-size:14px;color:#0F172A;">₱2,656.20</td></tr>
              </table>
            </div>
            <div style="background:#0F172A;color:#FFFFFF;border-radius:10px;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;">
              <span style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">Net Take-Home Pay</span>
              <span style="font-size:20px;font-weight:700;margin-left:16px;">₱14,343.80</span>
            </div>
            <div style="margin-top:16px;font-size:11px;color:#64748B;">123 Ayala Ave, Makati · TIN 123-456-789-000</div>
          </div>
        </div>
      </body>
      </html>"
    `);

    const plain = buildEmployeePayslipPlainText({
      row,
      businessName: "Kape & Pan",
      currency: "₱",
      startDate: "2026-06-01",
      endDate: "2026-06-15",
    });

    expect(plain).toMatchInlineSnapshot(`
      "Kape & Pan — Employee Payslip
      Period: Jun 1, 2026 – Jun 15, 2026 (Draft #PAY-2026-06A)
      Employee: Maria Santos (Store Manager · EMP-0001)
      Tax Status: Regular

      EARNINGS
        Basic Pay: ₱13,750.00
        Overtime (8.0 hrs): ₱1,250.00
        Rice & Transport: ₱2,000.00
        Total Gross Earnings: ₱17,000.00

      DEDUCTIONS
        SSS Contribution: ₱850.00
        PhilHealth: ₱425.00
        Pag-IBIG Fund: ₱100.00
        Withholding Tax (BIR): ₱781.20
        Salary Loan: ₱500.00
        Total Deductions: ₱2,656.20

      NET TAKE-HOME PAY: ₱14,343.80"
    `);
  });
});

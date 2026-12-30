import test from "node:test";
import assert from "node:assert/strict";

import {
  buildPayslipBankExportCsv,
  buildPayslipRefCode,
  computePhStatutoryDeductions,
  formatPeriodDeltaPercent,
  getPayPeriodPresets,
  getPreviousEquivalentPeriod,
  inferCadenceFromRange,
  resolvePayslipStatus,
  resolveStatutoryPeriodFactor,
} from "./payroll-statutory.ts";

test("getPayPeriodPresets defaults to current semi-monthly cycle", () => {
  const presetsFirst = getPayPeriodPresets(new Date(2026, 11, 10));
  assert.equal(presetsFirst[0]?.startDate, "2026-12-01");
  assert.equal(presetsFirst[0]?.endDate, "2026-12-15");
  assert.equal(presetsFirst[0]?.cadence, "semi_monthly");

  const presetsSecond = getPayPeriodPresets(new Date(2026, 11, 20));
  assert.equal(presetsSecond[0]?.startDate, "2026-12-16");
  assert.equal(presetsSecond[0]?.endDate, "2026-12-31");
});

test("getPreviousEquivalentPeriod resolves prior semi-monthly and monthly windows", () => {
  assert.deepEqual(getPreviousEquivalentPeriod("2026-12-01", "2026-12-15"), {
    startDate: "2026-11-16",
    endDate: "2026-11-30",
  });
  assert.deepEqual(getPreviousEquivalentPeriod("2026-12-16", "2026-12-31"), {
    startDate: "2026-12-01",
    endDate: "2026-12-15",
  });
  assert.deepEqual(getPreviousEquivalentPeriod("2026-12-01", "2026-12-31"), {
    startDate: "2026-11-01",
    endDate: "2026-11-30",
  });
});

test("computePhStatutoryDeductions calculates 2025/2026 PH contributions in auto mode", () => {
  // Semi-monthly gross ₱15,000 => monthly equiv ₱30,000
  const res = computePhStatutoryDeductions({
    periodGrossPay: 15000,
    periodFactor: 0.5,
    config: { mode: "auto", taxStatus: "Regular" },
  });
  // SSS: 30,000 MSC * 5% * 0.5 = 750
  assert.equal(res.sssEmployee, 750);
  // PhilHealth: 30,000 * 2.5% * 0.5 = 375
  assert.equal(res.philHealthEmployee, 375);
  // Pag-IBIG: capped at 10,000 * 2% * 0.5 = 100
  assert.equal(res.pagIbigEmployee, 100);
  // Taxable = 15,000 - 1,225 = 13,775 (semi-monthly) => (13,775 - 10,417) * 0.15 = 503.70
  assert.equal(res.withholdingTax, 503.7);
  assert.equal(res.totalEmployeeStatutory, 1728.7);
  assert.deepEqual(res.activeTags, ["SSS", "PhilHealth", "Pag-IBIG", "W/H Tax"]);
});

test("computePhStatutoryDeductions enforces PhilHealth floor, SSS ceiling, MWE exemption, and manual overrides", () => {
  const mwe = computePhStatutoryDeductions({
    periodGrossPay: 15000,
    periodFactor: 0.5,
    config: { mode: "auto", taxStatus: "MWE" },
  });
  assert.equal(mwe.withholdingTax, 0);

  const lowPay = computePhStatutoryDeductions({
    periodGrossPay: 2000,
    periodFactor: 0.5,
    config: { mode: "auto" },
  });
  // PhilHealth floor ₱10,000 => 250/mo => 125 semi-monthly
  assert.equal(lowPay.philHealthEmployee, 125);
  // SSS min MSC ₱5,000 => 250/mo => 125 semi-monthly
  assert.equal(lowPay.sssEmployee, 125);

  const manual = computePhStatutoryDeductions({
    periodGrossPay: 28500,
    periodFactor: 0.5,
    config: {
      mode: "manual",
      manualSss: 1350,
      manualPhilHealth: 625,
      manualPagIbig: 200,
      manualWithholdingTax: 1945,
    },
  });
  assert.equal(manual.totalEmployeeStatutory, 4120);

  const off = computePhStatutoryDeductions({
    periodGrossPay: 28500,
    periodFactor: 0.5,
    config: { mode: "off" },
  });
  assert.equal(off.totalEmployeeStatutory, 0);
  assert.deepEqual(off.activeTags, []);
});

test("resolvePayslipStatus and ref codes classify Draft, Pending, and Released cleanly", () => {
  assert.equal(
    resolvePayslipStatus({
      hasPaidPayout: true,
      grossEarnings: 5000,
      netTakeHomePay: 4500,
      shiftCount: 5,
    }),
    "released",
  );
  assert.equal(
    resolvePayslipStatus({
      hasPaidPayout: false,
      grossEarnings: 5000,
      netTakeHomePay: 4500,
      shiftCount: 5,
    }),
    "pending",
  );
  assert.equal(
    resolvePayslipStatus({
      hasPaidPayout: false,
      grossEarnings: 0,
      netTakeHomePay: 0,
      shiftCount: 0,
    }),
    "draft",
  );
  assert.equal(
    buildPayslipRefCode({ startDate: "2026-12-01", endDate: "2026-12-15", status: "draft" }),
    "Draft #PAY-2026-12A",
  );
  assert.equal(
    buildPayslipRefCode({ startDate: "2026-12-16", endDate: "2026-12-31", status: "released" }),
    "Released #PAY-2026-12B",
  );
});

test("cadence helpers, delta calculation, and formula-safe bank CSV export", () => {
  assert.equal(inferCadenceFromRange("2026-12-01", "2026-12-15").cadence, "semi_monthly");
  assert.equal(resolveStatutoryPeriodFactor("2026-12-01", "2026-12-31"), 1);
  assert.deepEqual(formatPeriodDeltaPercent(103.2, 100), {
    label: "+3.2% vs last period",
    isPositive: true,
    isNegative: false,
  });
  assert.equal(formatPeriodDeltaPercent(500, 0), null);

  const csv = buildPayslipBankExportCsv({
    businessName: "=SUM(1+1) Corp",
    currency: "₱",
    startDate: "2026-12-01",
    endDate: "2026-12-15",
    rows: [
      {
        staffId: "emp-1",
        name: "Sarah Jenkins",
        employeeCode: "QA-0104",
        role: "Manager",
        email: "sarah@example.com",
        phone: "",
        dailyRate: 1000,
        hourlyRate: 125,
        perMinuteRate: 2.08,
        overtimeMode: "multiplier",
        overtimeMultiplier: 1.25,
        overtimeHourlyRate: 156.25,
        overtimePerMinuteRate: 2.6,
        workedMinutes: 4800,
        regularMinutes: 4320,
        overtimeMinutes: 480,
        durationLabel: "80h",
        overtimeDurationLabel: "8h",
        shiftCount: 10,
        workingDays: 10,
        openShiftCount: 0,
        regularPay: 9000,
        overtimePay: 1250,
        calculatedPay: 10250,
        basePayOverride: null,
        effectiveBasePay: 10250,
        isBasePayOverridden: false,
        defaultAddition: 0,
        defaultDeduction: 0,
        periodAdditionOverride: null,
        periodDeductionOverride: null,
        additionAmount: 500,
        additionSource: "period",
        deductionAmount: 0,
        deductionSource: "none",
        adjustmentNote: null,
        netPayBeforeClamp: 10750,
        netPay: 10750,
        shifts: [],
        grossEarnings: 10750,
        statutory: computePhStatutoryDeductions({
          periodGrossPay: 10750,
          periodFactor: 0.5,
          config: { mode: "off" },
        }),
        statutoryConfig: {
          mode: "off",
          taxStatus: "Regular",
          includeSss: true,
          includePhilHealth: true,
          includePagIbig: true,
          includeWithholdingTax: true,
          manualSss: null,
          manualPhilHealth: null,
          manualPagIbig: null,
          manualWithholdingTax: null,
          allowanceLabel: null,
          otherDeductionLabel: null,
        },
        otherDeductions: 0,
        totalDeductions: 0,
        netTakeHomePay: 10750,
        status: "pending",
        hasPaidPayout: false,
        allowanceLabel: "Allowance",
        otherDeductionLabel: "Other Deductions",
        refCode: "Draft #PAY-2026-12A",
      },
    ],
  });
  assert.ok(csv.includes("'=SUM(1+1) Corp"));
  assert.ok(csv.includes("QA-0104"));
  assert.ok(csv.includes("10750.00"));
});

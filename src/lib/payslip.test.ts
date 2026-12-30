import { describe, expect, it } from "vitest";

import type { AttendanceShiftRecord } from "./employee-id";
import {
  buildBatchPayslipsHtml,
  buildCombinedPayrollSheetHtml,
  buildIndividualPayslipHtml,
  buildPayrollExpenseNote,
  buildPayrollExpenseTitle,
  buildStaffPayslipCsv,
  buildTimeHistoryCsv,
  buildTimeHistoryReport,
  findOverlappingPayrollPayouts,
  formatPayrollPaymentMethodLabel,
  getAttendanceDatePresets,
  getPayrollPaymentMethodChannel,
  normalizePayrollPaymentMethod,
  normalizePayrollPayoutRecord,
} from "./payslip";

describe("time history & payslip engine", () => {
  const staff = [
    {
      id: "emp-1",
      name: "Jose Abad",
      employeeCode: "EMP-0001",
      role: "Cashier",
      dailyRate: 600,
    },
    {
      id: "emp-2",
      name: "Maria Santos",
      employeeCode: "EMP-0002",
      role: "Manager",
      dailyRate: 800,
    },
  ];

  const logs: AttendanceShiftRecord[] = [
    {
      id: "att-1",
      employeeId: "emp-1",
      workDate: "2026-12-10",
      timeIn: "2026-12-10T08:00:00.000Z",
      timeOut: "2026-12-10T08:43:45.000Z", // 43m 45s -> 43 completed min -> 53.75
      status: "present",
      notes: "Morning shift",
    },
    {
      id: "att-2",
      employeeId: "emp-2",
      workDate: "2026-12-11",
      timeIn: "2026-12-11T09:00:00.000Z",
      timeOut: "2026-12-11T17:00:00.000Z", // 480 min -> 800.00
      status: "present",
      notes: null,
    },
    {
      id: "att-outside",
      employeeId: "emp-1",
      workDate: "2026-11-15",
      timeIn: "2026-11-15T08:00:00.000Z",
      timeOut: "2026-11-15T16:00:00.000Z",
      status: "present",
      notes: null,
    },
  ];

  it("filters attendance by custom date range and preserves exact centavo payslip totals", () => {
    const report = buildTimeHistoryReport({
      staff,
      attendanceLogs: logs,
      startDate: "2026-12-01",
      endDate: "2026-12-17",
      employeeId: "all",
      nowMs: Date.parse("2026-12-17T12:00:00.000Z"),
    });

    expect(report.staffCount).toBe(2);
    expect(report.totalShifts).toBe(2);
    expect(report.totalMinutes).toBe(523);
    expect(report.totalNetPay).toBe(853.75);

    const jose = report.payslips.find((p) => p.staffId === "emp-1");
    expect(jose).toBeDefined();
    expect(jose?.workedMinutes).toBe(43);
    expect(jose?.hourlyRate).toBe(75);
    expect(jose?.perMinuteRate).toBe(1.25);
    expect(jose?.netPay).toBe(53.75);
  });

  it("returns zero-shift payslip summary when filtering a single staff member with no shifts in range", () => {
    const report = buildTimeHistoryReport({
      staff,
      attendanceLogs: logs,
      startDate: "2026-12-12",
      endDate: "2026-12-17",
      employeeId: "emp-1",
      nowMs: Date.parse("2026-12-17T12:00:00.000Z"),
    });

    expect(report.staffCount).toBe(1);
    expect(report.totalShifts).toBe(0);
    expect(report.payslips[0]?.workedMinutes).toBe(0);
    expect(report.payslips[0]?.netPay).toBe(0);
  });

  it("renders individual, batch page-broken, and combined HTML payslips with escaped content and signatures", () => {
    const report = buildTimeHistoryReport({
      staff,
      attendanceLogs: logs,
      startDate: "2026-12-01",
      endDate: "2026-12-17",
      nowMs: Date.parse("2026-12-17T12:00:00.000Z"),
    });
    const business = {
      shopName: "Kape <script>alert(1)</script> Store",
      address: "123 Ayala Ave, Makati",
      tin: "123-456-789-000",
      currency: "₱",
      preparedByName: "Ana Reyes",
      preparedByRole: "Owner",
      generatedAtIso: "2026-12-17T01:00:00.000Z",
    };

    const jose = report.payslips.find((p) => p.staffId === "emp-1")!;
    const singleHtml = buildIndividualPayslipHtml({
      payslip: jose,
      business,
      startDate: "2026-12-01",
      endDate: "2026-12-17",
    });

    expect(singleHtml).not.toContain("<script>");
    expect(singleHtml).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(singleHtml).toContain("Employee Payslip");
    expect(singleHtml).toContain("₱53.75");
    expect(singleHtml).toContain("₱75.00");
    expect(singleHtml).toContain("₱1.25");
    expect(singleHtml).toContain("Prepared / Approved By");
    expect(singleHtml).toContain("Received By (Employee Signature &amp; Date)");

    const batchHtml = buildBatchPayslipsHtml({
      payslips: report.payslips,
      business,
      startDate: "2026-12-01",
      endDate: "2026-12-17",
    });
    expect(batchHtml).toContain('class="sheet page-break"');
    expect(batchHtml).toContain("Jose Abad");
    expect(batchHtml).toContain("Maria Santos");

    const combinedHtml = buildCombinedPayrollSheetHtml({
      report,
      business,
    });
    expect(combinedHtml).toContain("Combined Payroll Sheet");
    expect(combinedHtml).toContain("₱853.75");
    expect(combinedHtml).toContain("Approved By (Owner / Manager)");
  });

  it("neutralizes formula-leading values in CSV exports", () => {
    const evilStaff = [
      {
        id: "emp-evil",
        name: "=CMD('calc')",
        employeeCode: "+EMP-0099",
        role: "@Cashier",
        dailyRate: 600,
      },
    ];
    const evilLogs: AttendanceShiftRecord[] = [
      {
        id: "att-evil",
        employeeId: "emp-evil",
        workDate: "2026-12-10",
        timeIn: "2026-12-10T08:00:00.000Z",
        timeOut: "2026-12-10T08:43:00.000Z",
        status: "present",
        notes: "-malicious",
      },
    ];
    const report = buildTimeHistoryReport({
      staff: evilStaff,
      attendanceLogs: evilLogs,
      startDate: "2026-12-01",
      endDate: "2026-12-17",
    });

    const historyCsv = buildTimeHistoryCsv({ report, currency: "₱" });
    expect(historyCsv).toContain(`"'=CMD('calc')"`);
    expect(historyCsv).toContain(`"'+EMP-0099"`);
    expect(historyCsv).toContain(`"'@Cashier"`);
    expect(historyCsv).toContain(`"53.75"`);

    const payslipCsv = buildStaffPayslipCsv({
      payslip: report.payslips[0]!,
      businessName: "=EvilBiz",
      currency: "₱",
      startDate: "2026-12-01",
      endDate: "2026-12-17",
    });
    expect(payslipCsv).toContain(`"'=EvilBiz"`);
    expect(payslipCsv).toContain(`"'-malicious"`);
  });

  it("computes standard attendance date presets accurately", () => {
    const ref = new Date(2026, 11, 17); // Dec 17, 2026 local
    const presets = getAttendanceDatePresets(ref);
    expect(presets.find((p) => p.id === "today")).toMatchObject({
      startDate: "2026-12-17",
      endDate: "2026-12-17",
    });
    expect(presets.find((p) => p.id === "thisMonth")).toMatchObject({
      startDate: "2026-12-01",
      endDate: "2026-12-17",
    });
    expect(presets.find((p) => p.id === "lastMonth")).toMatchObject({
      startDate: "2026-11-01",
      endDate: "2026-11-30",
    });
  });

  it("computes regular and overtime pay in reports, printable HTML payslips, combined sheets, and CSVs", () => {
    const otStaff = [
      {
        id: "emp-ot-1",
        name: "Carlo Reyes",
        employeeCode: "EMP-0010",
        role: "Cashier",
        dailyRate: 800,
        overtimeMode: "multiplier" as const,
        overtimeMultiplier: 1.5,
      },
      {
        id: "emp-ot-2",
        name: "Liza Cruz",
        employeeCode: "EMP-0011",
        role: "Manager",
        dailyRate: 800,
        overtimeMode: "fixed_hourly" as const,
        overtimeHourlyRate: 200,
      },
    ];
    const otLogs: AttendanceShiftRecord[] = [
      {
        id: "ot-shift-1",
        employeeId: "emp-ot-1",
        workDate: "2026-12-12",
        timeIn: "2026-12-12T08:00:00.000Z",
        timeOut: "2026-12-12T18:00:00.000Z", // 600m -> 480 reg (800) + 120 OT @ 150/hr (300) = 1100
        status: "clocked_out",
      },
      {
        id: "ot-shift-2",
        employeeId: "emp-ot-2",
        workDate: "2026-12-12",
        timeIn: "2026-12-12T08:00:00.000Z",
        timeOut: "2026-12-12T17:00:00.000Z", // 540m, manual OT override 30m -> 510 reg (850) + 30 OT @ 200/hr (100) = 950
        status: "clocked_out",
        manualOvertimeMinutes: 30,
      },
    ];

    const report = buildTimeHistoryReport({
      staff: otStaff,
      attendanceLogs: otLogs,
      startDate: "2026-12-01",
      endDate: "2026-12-17",
      nowMs: Date.parse("2026-12-17T12:00:00.000Z"),
    });

    expect(report.totalMinutes).toBe(1140);
    expect(report.totalRegularMinutes).toBe(990);
    expect(report.totalOvertimeMinutes).toBe(150);
    expect(report.totalRegularPay).toBe(1650);
    expect(report.totalOvertimePay).toBe(400);
    expect(report.totalNetPay).toBe(2050);

    const carlo = report.payslips.find((p) => p.staffId === "emp-ot-1")!;
    expect(carlo.regularMinutes).toBe(480);
    expect(carlo.overtimeMinutes).toBe(120);
    expect(carlo.regularPay).toBe(800);
    expect(carlo.overtimePay).toBe(300);
    expect(carlo.netPay).toBe(1100);

    const liza = report.payslips.find((p) => p.staffId === "emp-ot-2")!;
    expect(liza.regularMinutes).toBe(510);
    expect(liza.overtimeMinutes).toBe(30);
    expect(liza.regularPay).toBe(850);
    expect(liza.overtimePay).toBe(100);
    expect(liza.netPay).toBe(950);

    const html = buildIndividualPayslipHtml({
      payslip: carlo,
      business: {
        shopName: "Daraven Cafe",
        currency: "₱",
        generatedAtIso: "2026-12-17T08:00:00.000Z",
      },
      startDate: "2026-12-01",
      endDate: "2026-12-17",
    });
    expect(html).toContain("Overtime Rate");
    expect(html).toContain("1.5×");
    expect(html).toContain("₱300.00");
    expect(html).toContain("2h 00m");
    expect(html).toContain("· Auto");

    const combinedHtml = buildCombinedPayrollSheetHtml({
      report,
      business: {
        shopName: "Daraven Cafe",
        currency: "₱",
        generatedAtIso: "2026-12-17T08:00:00.000Z",
      },
    });
    expect(combinedHtml).toContain("₱1,650.00");
    expect(combinedHtml).toContain("₱400.00");
    expect(combinedHtml).toContain("₱2,050.00");

    const historyCsv = buildTimeHistoryCsv({ report, currency: "₱" });
    expect(historyCsv).toContain(`"Overtime Minutes"`);
    expect(historyCsv).toContain(`"300.00"`);
    expect(historyCsv).toContain(`"manual"`);

    const payslipCsv = buildStaffPayslipCsv({
      payslip: liza,
      businessName: "Daraven Cafe",
      currency: "₱",
      startDate: "2026-12-01",
      endDate: "2026-12-17",
    });
    expect(payslipCsv).toContain(`"Fixed hourly"`);
    expect(payslipCsv).toContain(`"200.00"`);
    expect(payslipCsv).toContain(`"100.00"`);
  });

  it("applies base pay overrides, additions, and deductions across reports, HTML payslips, combined sheets, and CSVs", () => {
    const adjustedStaff = [
      {
        id: "emp-adj-1",
        name: "Ramon Diaz",
        employeeCode: "EMP-0021",
        role: "Accountant",
        dailyRate: 800,
        defaultAddition: 150,
        defaultDeduction: 50,
        defaultAdjustmentNote: "Recurring meal + tax",
      },
      {
        id: "emp-adj-2",
        name: "Nina Lopez",
        employeeCode: "EMP-0022",
        role: "Cashier",
        dailyRate: 600,
        defaultAddition: 100,
        defaultDeduction: 25,
        defaultAdjustmentNote: "Default bonus",
      },
    ];
    const adjLogs: AttendanceShiftRecord[] = [
      {
        id: "adj-shift-1",
        employeeId: "emp-adj-1",
        workDate: "2026-12-10",
        timeIn: "2026-12-10T08:00:00.000Z",
        timeOut: "2026-12-10T16:00:00.000Z", // 480m -> 800.00 calculated shift pay
        status: "clocked_out",
      },
    ];

    const report = buildTimeHistoryReport({
      staff: adjustedStaff,
      attendanceLogs: adjLogs,
      payslipAdjustments: {
        // Override calculated 800 -> 1000, keep recurring addition 150, waive deduction to 0
        "emp-adj-1::2026-12-01::2026-12-17": {
          overrideBasePay: 1000,
          addition: null,
          deduction: 0,
          note: "=Retainer override",
          updatedAt: "2026-12-17T08:00:00.000Z",
        },
        // Include Nina even with 0 shifts because she has a period adjustment
        "emp-adj-2::2026-12-01::2026-12-17": {
          overrideBasePay: 500,
          addition: 50,
          deduction: 100,
          note: "Period stipend",
          updatedAt: "2026-12-17T08:00:00.000Z",
        },
      },
      startDate: "2026-12-01",
      endDate: "2026-12-17",
      nowMs: Date.parse("2026-12-17T12:00:00.000Z"),
    });

    expect(report.staffCount).toBe(2);
    expect(report.totalCalculatedPay).toBe(800);
    expect(report.totalEffectiveBasePay).toBe(1500);
    expect(report.totalAdditions).toBe(200);
    expect(report.totalDeductions).toBe(100);
    expect(report.totalNetPay).toBe(1600);

    const ramon = report.payslips.find((p) => p.staffId === "emp-adj-1")!;
    expect(ramon).toMatchObject({
      calculatedPay: 800,
      basePayOverride: 1000,
      effectiveBasePay: 1000,
      isBasePayOverridden: true,
      additionAmount: 150,
      additionSource: "default",
      deductionAmount: 0,
      deductionSource: "period",
      adjustmentNote: "=Retainer override",
      netPay: 1150,
    });

    const nina = report.payslips.find((p) => p.staffId === "emp-adj-2")!;
    expect(nina).toMatchObject({
      shiftCount: 0,
      calculatedPay: 0,
      effectiveBasePay: 500,
      additionAmount: 50,
      deductionAmount: 100,
      netPay: 450,
    });

    const ramonHtml = buildIndividualPayslipHtml({
      payslip: ramon,
      business: {
        shopName: "Daraven Cafe",
        currency: "₱",
        generatedAtIso: "2026-12-17T08:00:00.000Z",
      },
      startDate: "2026-12-01",
      endDate: "2026-12-17",
    });
    expect(ramonHtml).toContain("Calculated Shift Pay");
    expect(ramonHtml).toContain("Base Pay Override");
    expect(ramonHtml).toContain("Addition / Increase");
    expect(ramonHtml).toContain("+₱150.00");
    expect(ramonHtml).toContain("₱1,150.00");
    expect(ramonHtml).toContain("Override Base ₱1,000.00 + ₱150.00 add");

    const combinedHtml = buildCombinedPayrollSheetHtml({
      report,
      business: {
        shopName: "Daraven Cafe",
        currency: "₱",
        generatedAtIso: "2026-12-17T08:00:00.000Z",
      },
    });
    expect(combinedHtml).toContain("Base Pay");
    expect(combinedHtml).toContain("Additions");
    expect(combinedHtml).toContain("Deductions");
    expect(combinedHtml).toContain("₱1,600.00");

    const payslipCsv = buildStaffPayslipCsv({
      payslip: ramon,
      businessName: "Daraven Cafe",
      currency: "₱",
      startDate: "2026-12-01",
      endDate: "2026-12-17",
    });
    expect(payslipCsv).toContain(`"Base Pay Override"`);
    expect(payslipCsv).toContain(`"1000.00"`);
    expect(payslipCsv).toContain(`"150.00"`);
    expect(payslipCsv).toContain(`"'=Retainer override"`);
    expect(payslipCsv).toContain(`"1150.00"`);

    const historyCsv = buildTimeHistoryCsv({ report, currency: "₱" });
    expect(historyCsv).toContain(`"Period Base Override"`);
    expect(historyCsv).toContain(`"'=Retainer override"`);
  });

  it("normalizes payroll payouts, detects overlapping periods, and formats cashflow entries", () => {
    expect(normalizePayrollPaymentMethod("digital_wallet")).toBe("GCash");
    expect(normalizePayrollPaymentMethod("bank_transfer")).toBe("Bank");
    expect(normalizePayrollPaymentMethod("Credit card")).toBe("Credit card");
    expect(normalizePayrollPaymentMethod("cash")).toBe("Cash");

    expect(getPayrollPaymentMethodChannel("Cash")).toBe("cash");
    expect(getPayrollPaymentMethodChannel("GCash")).toBe("ewallet");
    expect(getPayrollPaymentMethodChannel("Bank")).toBe("bank");
    expect(getPayrollPaymentMethodChannel("Credit card")).toBe("bank");

    const normalized = normalizePayrollPayoutRecord({
      id: "pay-1",
      startDate: "2026-12-01",
      endDate: "2026-12-15",
      payoutDate: "2026-12-16",
      paymentMethod: "GCash",
      entryMode: "combined",
      totalAmount: 1850,
      note: "Mid-month cutoff",
      expenseIds: ["exp-10"],
      createdAt: "2026-12-16T09:00:00.000Z",
      items: [
        {
          staffId: "emp-1",
          staffName: "Jose Abad",
          employeeCode: "EMP-0001",
          workedMinutes: 960,
          regularMinutes: 960,
          overtimeMinutes: 0,
          regularPay: 1200,
          overtimePay: 0,
          effectiveBasePay: 1200,
          additionAmount: 50,
          deductionAmount: 0,
          netPay: 1250,
        },
        {
          staffId: "emp-2",
          staffName: "Maria Santos",
          employeeCode: "EMP-0002",
          workedMinutes: 480,
          regularMinutes: 480,
          overtimeMinutes: 0,
          regularPay: 600,
          overtimePay: 0,
          effectiveBasePay: 600,
          additionAmount: 0,
          deductionAmount: 0,
          netPay: 600,
        },
      ],
    });
    expect(normalized).not.toBeNull();
    expect(normalized?.staffCount).toBe(2);

    // Exact match
    const exact = findOverlappingPayrollPayouts({
      payouts: [normalized!],
      staffId: "emp-1",
      startDate: "2026-12-01",
      endDate: "2026-12-15",
    });
    expect(exact).toHaveLength(1);
    expect(exact[0]?.isExactMatch).toBe(true);

    // Partial overlap
    const partial = findOverlappingPayrollPayouts({
      payouts: [normalized!],
      staffId: "emp-2",
      startDate: "2026-12-10",
      endDate: "2026-12-20",
    });
    expect(partial).toHaveLength(1);
    expect(partial[0]?.isExactMatch).toBe(false);

    // Disjoint range -> no overlap
    expect(
      findOverlappingPayrollPayouts({
        payouts: [normalized!],
        staffId: "emp-1",
        startDate: "2026-12-16",
        endDate: "2026-12-31",
      }),
    ).toHaveLength(0);

    expect(
      buildPayrollExpenseTitle({
        entryMode: "combined",
        startDate: "2026-12-01",
        endDate: "2026-12-15",
        staffCount: 2,
      }),
    ).toContain("· 2 staff");

    expect(
      buildPayrollExpenseTitle({
        entryMode: "per_staff",
        startDate: "2026-12-01",
        endDate: "2026-12-15",
        staffCount: 1,
        staffName: "Jose Abad",
      }),
    ).toContain("Payroll — Jose Abad");

    expect(
      buildPayrollExpenseNote({
        startDate: "2026-12-01",
        endDate: "2026-12-15",
        payoutDate: "2026-12-16",
        staffNames: ["Jose Abad", "Maria Santos"],
        userNote: "Ref 4401",
      }),
    ).toContain("Ref: Ref 4401");

    const cashWithDrawer = normalizePayrollPayoutRecord({
      id: "pay-cash-1",
      startDate: "2026-12-01",
      endDate: "2026-12-15",
      payoutDate: "2026-12-17",
      paymentMethod: "Cash",
      entryMode: "combined",
      totalAmount: 1850,
      staffCount: 2,
      expenseIds: ["exp-cash-1"],
      cashDrawerDeducted: true,
      items: [],
    });
    expect(cashWithDrawer?.cashDrawerDeducted).toBe(true);
    expect(cashWithDrawer?.cashDrawerAmount).toBe(1850);

    const gcashCannotDeductDrawer = normalizePayrollPayoutRecord({
      id: "pay-gcash-1",
      startDate: "2026-12-01",
      endDate: "2026-12-15",
      payoutDate: "2026-12-17",
      paymentMethod: "GCash",
      entryMode: "combined",
      totalAmount: 1850,
      staffCount: 2,
      expenseIds: ["exp-gcash-1"],
      cashDrawerDeducted: true,
      cashDrawerAmount: 1850,
      items: [],
    });
    expect(gcashCannotDeductDrawer?.cashDrawerDeducted).toBe(false);
    expect(gcashCannotDeductDrawer?.cashDrawerAmount).toBe(0);

    expect(formatPayrollPaymentMethodLabel("GCash")).toBe("E-wallet / GCash");
    expect(formatPayrollPaymentMethodLabel("GCash", "Maya")).toBe("E-wallet · Maya");
    expect(formatPayrollPaymentMethodLabel("Bank", "Maya")).toBe("Bank transfer");

    const gcashWithWallet = normalizePayrollPayoutRecord({
      id: "pay-gcash-wallet",
      startDate: "2026-12-01",
      endDate: "2026-12-15",
      payoutDate: "2026-12-17",
      paymentMethod: "GCash",
      walletAccountId: "wallet-maya",
      walletAccountName: "Maya",
      entryMode: "combined",
      totalAmount: 1850,
      staffCount: 2,
      expenseIds: ["exp-gcash-wallet"],
      items: [],
    });
    expect(gcashWithWallet?.walletAccountId).toBe("wallet-maya");
    expect(gcashWithWallet?.walletAccountName).toBe("Maya");

    const bankIgnoresWallet = normalizePayrollPayoutRecord({
      id: "pay-bank-wallet",
      startDate: "2026-12-01",
      endDate: "2026-12-15",
      payoutDate: "2026-12-17",
      paymentMethod: "Bank",
      walletAccountId: "wallet-maya",
      walletAccountName: "Maya",
      entryMode: "combined",
      totalAmount: 1850,
      staffCount: 2,
      expenseIds: ["exp-bank-wallet"],
      items: [],
    });
    expect(bankIgnoresWallet?.walletAccountId).toBeUndefined();
    expect(bankIgnoresWallet?.walletAccountName).toBeUndefined();

    expect(
      buildPayrollExpenseNote({
        startDate: "2026-12-01",
        endDate: "2026-12-15",
        payoutDate: "2026-12-17",
        staffNames: ["Jose Abad"],
        walletAccountName: "Maya",
        userNote: "Ref 4401",
      }),
    ).toContain("Account: Maya");
  });

  it("sums rounded per-shift pay with zero centavo drift and excludes unclosed shifts", () => {
    const testStaff = [
      {
        id: "emp-drift",
        name: "Luz Mendoza",
        employeeCode: "EMP-0100",
        role: "Barista",
        dailyRate: 500, // 500 / 480 = 1.041666.../min -> 20m = 20.8333 -> 20.83 per shift
      },
    ];
    const testLogs: AttendanceShiftRecord[] = [
      {
        id: "d1",
        employeeId: "emp-drift",
        workDate: "2026-12-15",
        timeIn: "2026-12-15T01:00:00.000Z",
        timeOut: "2026-12-15T01:20:00.000Z",
        status: "present",
      },
      {
        id: "d2",
        employeeId: "emp-drift",
        workDate: "2026-12-16",
        timeIn: "2026-12-16T01:00:00.000Z",
        timeOut: "2026-12-16T01:20:00.000Z",
        status: "present",
      },
      {
        id: "d3",
        employeeId: "emp-drift",
        workDate: "2026-12-17",
        timeIn: "2026-12-17T01:00:00.000Z",
        timeOut: "2026-12-17T01:20:00.000Z",
        status: "present",
      },
      // Missing prior-day clock-out -> flagged, ₱0.00
      {
        id: "d-missing",
        employeeId: "emp-drift",
        workDate: "2026-12-14",
        timeIn: "2026-12-14T01:00:00.000Z",
        timeOut: null,
        status: "present",
      },
      // Ongoing shift today -> excluded, ₱0.00
      {
        id: "d-open",
        employeeId: "emp-drift",
        workDate: "2026-12-18",
        timeIn: "2026-12-18T01:00:00.000Z",
        timeOut: null,
        status: "present",
      },
    ];

    const report = buildTimeHistoryReport({
      staff: testStaff,
      attendanceLogs: testLogs,
      startDate: "2026-12-14",
      endDate: "2026-12-18",
      nowMs: Date.parse("2026-12-18T03:00:00.000Z"),
      timeZone: "Asia/Manila",
    });
    const luz = report.payslips[0]!;
    // Each 20m shift rounds to 20.83; sum = 62.49 (NOT 62.50 from recomputing 60m)
    expect(luz.regularPay).toBe(62.49);
    expect(luz.calculatedPay).toBe(62.49);
    expect(luz.netPay).toBe(62.49);
    expect(luz.workedMinutes).toBe(60);
    expect(luz.openShiftCount).toBe(1);
    expect(luz.missingClockOutCount).toBe(1);
    expect(report.totalOpenShifts).toBe(1);
    expect(report.totalMissingClockOuts).toBe(1);

    const csv = buildTimeHistoryCsv({ report, currency: "₱" });
    expect(csv).toContain("Gross Minutes");
    expect(csv).toContain("Unpaid Break Minutes");
    expect(csv).toContain("Missing clock-out");

    const singleCsv = buildStaffPayslipCsv({
      payslip: luz,
      businessName: "Cafe",
      currency: "₱",
      startDate: "2026-12-14",
      endDate: "2026-12-18",
    });
    expect(singleCsv).toContain("Unpaid Break Minutes");

    const html = buildIndividualPayslipHtml({
      payslip: luz,
      business: { shopName: "Cafe", currency: "₱" },
      startDate: "2026-12-14",
      endDate: "2026-12-18",
    });
    expect(html).toContain("Missing clock-out");
    expect(html).toContain("Excluded Unclosed Shifts");
  });

  it("applies unpaid break policy before overtime and shows break minutes on payslip", () => {
    const report = buildTimeHistoryReport({
      staff: [{ id: "e1", name: "Ana", employeeCode: "E-1", role: "Cashier", dailyRate: 800 }],
      attendanceLogs: [
        {
          id: "s1",
          employeeId: "e1",
          workDate: "2026-12-18",
          timeIn: "2026-12-18T00:00:00.000Z",
          timeOut: "2026-12-18T09:00:00.000Z",
          status: "present",
        },
      ],
      startDate: "2026-12-18",
      endDate: "2026-12-18",
      nowMs: Date.parse("2026-12-18T12:00:00.000Z"),
      timeZone: "Asia/Manila",
      breakPolicy: { defaultBreakMinutes: 60, breakAppliesAfterMinutes: 300 },
    });
    const ana = report.payslips[0]!;
    expect(ana.totalBreakMinutes).toBe(60);
    expect(ana.workedMinutes).toBe(480);
    expect(ana.regularMinutes).toBe(480);
    expect(ana.overtimeMinutes).toBe(0);
    expect(ana.netPay).toBe(800);
    const html = buildIndividualPayslipHtml({
      payslip: ana,
      business: { shopName: "Cafe", currency: "₱" },
      startDate: "2026-12-18",
      endDate: "2026-12-18",
    });
    expect(html).toContain("60m unpaid break deducted");
  });
});

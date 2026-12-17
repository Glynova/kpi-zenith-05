import { describe, expect, it } from "vitest";

import type { AttendanceShiftRecord } from "./employee-id";
import {
  buildBatchPayslipsHtml,
  buildCombinedPayrollSheetHtml,
  buildIndividualPayslipHtml,
  buildStaffPayslipCsv,
  buildTimeHistoryCsv,
  buildTimeHistoryReport,
  getAttendanceDatePresets,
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
});

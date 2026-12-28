import { describe, expect, it } from "vitest";

import {
  buildPayslipAdjustmentKey,
  buildStaffBadgePrintHtml,
  canonicalEmployeeIdKey,
  computeOvertimeRates,
  computePayrollBreakdown,
  computePeriodHoursForEmployee,
  computePeriodMinutesForEmployee,
  computeShiftDurationMs,
  findStaffByEmployeeId,
  formatExactPayCurrency,
  formatOvertimeMultiplierLabel,
  formatShiftDuration,
  formatStaffOvertimeSummary,
  formatStaffPayAdjustmentSummary,
  getDateStringInTimezone,
  isPayslipPeriodAdjustmentEmpty,
  isShiftStaleOpen,
  isShiftToggleShortcutEvent,
  normalizeAttendanceBreakPolicy,
  normalizeEmployeeId,
  normalizePayslipPeriodAdjustment,
  normalizeStaffOvertimeConfig,
  normalizeStaffRecurringPayConfig,
  resolveAttendanceShiftMinutes,
  resolveCurrentStaffMember,
  resolveDailyShiftOvertimeAllocations,
  resolvePayslipPayAdjustments,
  resolveStaffRegularAndOvertimeMinutes,
  resolveStaffShiftSummary,
  resolveStaffWorkedMinutes,
  suggestNextEmployeeId,
  validateEmployeeId,
  type AttendanceShiftRecord,
} from "./employee-id";

describe("employee ID helpers", () => {
  it("normalizes whitespace and scanner carriage returns", () => {
    expect(normalizeEmployeeId("  EMP-0001\r\n\t ")).toBe("EMP-0001");
    expect(canonicalEmployeeIdKey(" emp-0001 \r\n")).toBe("emp-0001");
  });

  it("suggests sequential Employee IDs skipping taken values", () => {
    expect(suggestNextEmployeeId([])).toBe("EMP-0001");
    expect(suggestNextEmployeeId(["EMP-0001", "EMP-0009"])).toBe("EMP-0010");
    expect(suggestNextEmployeeId(["emp-0001", "STF-0002"])).toBe("EMP-0003");
  });

  it("validates length, Code 128 support, and case-insensitive uniqueness", () => {
    const existing = [
      { id: "staff-1", employeeCode: "EMP-0001" },
      { id: "staff-2", employeeCode: "CASH-12" },
    ];

    expect(validateEmployeeId("", existing)).toBeNull();
    expect(validateEmployeeId("emp-0001", existing, "staff-1")).toBeNull();
    expect(validateEmployeeId("emp-0001", existing, "staff-2")).toContain("already assigned");
    expect(validateEmployeeId("EMP-0003", existing, "staff-2")).toBeNull();
    expect(validateEmployeeId("A".repeat(33), existing)).toContain("32 characters");
    expect(validateEmployeeId("EMP-ñ-1", existing)).toBeTruthy();
  });

  it("finds staff case-insensitively and tolerates scanner suffixes", () => {
    const staff = [
      { id: "s1", name: "Ana", employeeCode: "EMP-0001" },
      { id: "s2", name: "Ben", employeeCode: "EMP-0002" },
    ];

    expect(findStaffByEmployeeId(staff, "emp-0002\r\n")?.id).toBe("s2");
    expect(findStaffByEmployeeId(staff, "EMP-9999")).toBeNull();
    expect(findStaffByEmployeeId(staff, "   ")).toBeNull();
  });

  it("computes shift durations, split shifts, open shifts, and legacy rows accurately", () => {
    const nowMs = Date.parse("2026-12-17T17:00:00.000Z");
    const todayStr = new Date(nowMs).toISOString().slice(0, 10);

    expect(
      computeShiftDurationMs("2026-12-17T08:00:00.000Z", "2026-12-17T12:30:00.000Z", nowMs),
    ).toBe(4.5 * 3_600_000);
    expect(formatShiftDuration(90 * 60_000)).toBe("1h 30m");
    expect(formatShiftDuration(25 * 60_000)).toBe("25m");

    const logs: AttendanceShiftRecord[] = [
      {
        id: "a1",
        employeeId: "s1",
        workDate: todayStr,
        timeIn: "2026-12-17T08:00:00.000Z",
        timeOut: "2026-12-17T12:00:00.000Z",
        status: "clocked_out",
      },
      {
        id: "a2",
        employeeId: "s1",
        workDate: todayStr,
        timeIn: "2026-12-17T13:00:00.000Z",
        timeOut: null,
        status: "present",
      },
      {
        id: "a3",
        employeeId: "s1",
        workDate: "2026-12-10",
        timeIn: "2026-12-10T09:00:00.000Z",
        timeOut: null,
        status: "present",
      },
      {
        id: "a4",
        employeeId: "s2",
        workDate: todayStr,
        timeIn: "2026-12-17T09:00:00.000Z",
        timeOut: "2026-12-17T10:30:00.000Z",
        status: "clocked_out",
      },
    ];

    // Only closed shift counts toward pay: 4h morning (ongoing afternoon & prior-day missing clock-out excluded)
    expect(computePeriodHoursForEmployee("s1", logs, nowMs)).toBe(4);
    expect(computePeriodHoursForEmployee("s2", logs, nowMs)).toBe(1.5);
  });

  it("renders escaped printable staff ID badge HTML with Code 128 SVG markup", () => {
    const html = buildStaffBadgePrintHtml({
      shopName: "Ana's <Cafe>",
      entries: [
        {
          name: 'Maria "M" Reyes',
          role: "cashier",
          employeeCode: "EMP-0001",
        },
      ],
    });

    expect(html).toContain("Ana's &lt;Cafe&gt;");
    expect(html).toContain("Maria &quot;M&quot; Reyes");
    expect(html).toContain("EMP-0001");
    expect(html).toContain("<svg");
  });

  it("resolves signed-in or active POS staff member and live shift summary", () => {
    const staff = [
      {
        id: "s1",
        userId: "auth-u1",
        email: "cashier1@shop.com",
        status: "Off today",
        clockedInAt: null,
      },
      {
        id: "s2",
        userId: "auth-u2",
        email: "cashier2@shop.com",
        status: "On shift",
        clockedInAt: "Today, 8:15 AM",
      },
    ];

    expect(
      resolveCurrentStaffMember({
        staff,
        activeCashierEmployeeId: "s2",
        userEmail: "cashier1@shop.com",
      })?.id,
    ).toBe("s2");

    expect(
      resolveCurrentStaffMember({
        staff,
        activeCashierEmployeeId: null,
        userId: "auth-u2",
        userEmail: "unrelated@shop.com",
      })?.id,
    ).toBe("s2");

    expect(
      resolveCurrentStaffMember({
        staff,
        activeCashierEmployeeId: null,
        userEmail: " CASHIER1@SHOP.COM ",
      })?.id,
    ).toBe("s1");

    expect(
      resolveCurrentStaffMember({
        staff,
        activeCashierEmployeeId: null,
        userEmail: "owner@shop.com",
      }),
    ).toBeNull();

    const logs: AttendanceShiftRecord[] = [
      {
        id: "att-1",
        employeeId: "s2",
        workDate: "2026-12-17",
        timeIn: "2026-12-17T08:15:00.000Z",
        timeOut: null,
        status: "present",
      },
    ];

    const evalOpts = { nowMs: Date.parse("2026-12-17T12:00:00.000Z"), timeZone: "UTC" };
    const onShift = resolveStaffShiftSummary(staff[1], logs, evalOpts);
    expect(onShift.isOnShift).toBe(true);
    expect(onShift.label).toBe("On shift");
    expect(onShift.shortLabel).toBe("On");
    expect(onShift.startedAtLabel).toBeTruthy();

    const offShift = resolveStaffShiftSummary(staff[0], logs, evalOpts);
    expect(offShift.isOnShift).toBe(false);
    expect(offShift.label).toBe("Off shift");
    expect(offShift.shortLabel).toBe("Off");
    expect(offShift.startedAtLabel).toBeNull();
  });

  it("matches Alt+T shortcut safely while ignoring inputs and unmodified barcode keys", () => {
    expect(
      isShiftToggleShortcutEvent({
        key: "t",
        code: "KeyT",
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        target: { tagName: "BODY" },
      }),
    ).toBe(true);

    // macOS Option+T reports code KeyT even if key is †
    expect(
      isShiftToggleShortcutEvent({
        key: "†",
        code: "KeyT",
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        target: { tagName: "DIV" },
      }),
    ).toBe(true);

    // Barcode scanner or plain typing must never trigger
    expect(
      isShiftToggleShortcutEvent({
        key: "T",
        code: "KeyT",
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        target: { tagName: "DIV" },
      }),
    ).toBe(false);

    // Focused inputs must ignore shortcut
    expect(
      isShiftToggleShortcutEvent({
        key: "t",
        code: "KeyT",
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        target: { tagName: "INPUT" },
      }),
    ).toBe(false);
  });

  it("computes exact 8-hour per-minute pay using completed whole minutes and preserves centavos", () => {
    const breakdown = computePayrollBreakdown({
      dailyRate: 600,
      workedMinutes: 43,
    });
    expect(breakdown.hourlyRate).toBe(75);
    expect(breakdown.perMinuteRate).toBe(1.25);
    expect(breakdown.pay).toBe(53.75);

    expect(formatExactPayCurrency(breakdown.hourlyRate, "₱")).toBe("₱75.00");
    expect(formatExactPayCurrency(breakdown.perMinuteRate, "₱")).toBe("₱1.25");
    expect(formatExactPayCurrency(breakdown.pay, "₱")).toBe("₱53.75");
    expect(formatExactPayCurrency(53.75, "USD")).toBe("USD 53.75");

    // 43m 45s completed shift counts as 43 whole minutes matching displayed 43m
    const nowMs = Date.parse("2026-12-17T09:00:00.000Z");
    const logs: AttendanceShiftRecord[] = [
      {
        id: "shift-43",
        employeeId: "emp-1",
        workDate: "2026-12-17",
        timeIn: "2026-12-17T08:00:00.000Z",
        timeOut: "2026-12-17T08:43:45.000Z",
        status: "clocked_out",
      },
    ];
    const workedMinutes = computePeriodMinutesForEmployee("emp-1", logs, nowMs);
    expect(workedMinutes).toBe(43);
    expect(
      computePayrollBreakdown({
        dailyRate: 600,
        workedMinutes,
      }).pay,
    ).toBe(53.75);

    // Fallback when no attendance logs exist uses hours * 60
    expect(
      resolveStaffWorkedMinutes({
        employeeId: "emp-2",
        attendanceLogs: logs,
        fallbackHours: 8,
        nowMs,
      }),
    ).toBe(480);
    expect(
      computePayrollBreakdown({
        dailyRate: 600,
        workedMinutes: 480,
      }).pay,
    ).toBe(600);
  });

  it("computes multiplier and fixed-hourly overtime rates and exact centavo breakdowns", () => {
    const defaultConfig = normalizeStaffOvertimeConfig();
    expect(defaultConfig).toEqual({
      overtimeMode: "multiplier",
      overtimeMultiplier: 1.25,
      overtimeHourlyRate: null,
    });
    expect(formatOvertimeMultiplierLabel(1.25)).toBe("1.25×");
    expect(formatOvertimeMultiplierLabel(1.5)).toBe("1.5×");
    expect(formatOvertimeMultiplierLabel(2)).toBe("2×");

    const multRates = computeOvertimeRates({
      dailyRate: 800,
      overtimeMode: "multiplier",
      overtimeMultiplier: 1.5,
    });
    expect(multRates.hourlyRate).toBe(100);
    expect(multRates.overtimeHourlyRate).toBe(150);
    expect(multRates.overtimePerMinuteRate).toBe(2.5);

    const fixedRates = computeOvertimeRates({
      dailyRate: 800,
      overtimeMode: "fixed_hourly",
      overtimeHourlyRate: 180,
    });
    expect(fixedRates.overtimeHourlyRate).toBe(180);
    expect(fixedRates.overtimePerMinuteRate).toBe(3);

    expect(
      formatStaffOvertimeSummary({
        dailyRate: 800,
        overtimeMode: "multiplier",
        overtimeMultiplier: 1.25,
      }),
    ).toBe("OT 1.25×");
    expect(
      formatStaffOvertimeSummary(
        { dailyRate: 800, overtimeMode: "fixed_hourly", overtimeHourlyRate: 180 },
        "₱",
      ),
    ).toBe("OT ₱180.00/hr");

    // 600/day -> 480 regular min (600.00) + 90 OT min @ 1.25x (140.63) = 740.63
    const multBreakdown = computePayrollBreakdown({
      dailyRate: 600,
      workedMinutes: 570,
      overtimeMinutes: 90,
      overtimeMode: "multiplier",
      overtimeMultiplier: 1.25,
    });
    expect(multBreakdown.regularMinutes).toBe(480);
    expect(multBreakdown.overtimeMinutes).toBe(90);
    expect(multBreakdown.regularPay).toBe(600);
    expect(multBreakdown.overtimePay).toBe(140.63);
    expect(multBreakdown.totalPay).toBe(740.63);
    expect(multBreakdown.pay).toBe(740.63);

    // Fixed hourly OT rate: 600/day -> 480 regular + 60 OT min @ 120/hr = 720.00
    const fixedBreakdown = computePayrollBreakdown({
      dailyRate: 600,
      workedMinutes: 540,
      overtimeMinutes: 60,
      overtimeMode: "fixed_hourly",
      overtimeHourlyRate: 120,
    });
    expect(fixedBreakdown.regularPay).toBe(600);
    expect(fixedBreakdown.overtimePay).toBe(120);
    expect(fixedBreakdown.totalPay).toBe(720);

    // Clamps overtimeMinutes to workedMinutes so minutes are never double-paid
    const clamped = computePayrollBreakdown({
      dailyRate: 600,
      workedMinutes: 120,
      overtimeMinutes: 300,
      overtimeMode: "fixed_hourly",
      overtimeHourlyRate: 100,
    });
    expect(clamped.overtimeMinutes).toBe(120);
    expect(clamped.regularMinutes).toBe(0);
    expect(clamped.regularPay).toBe(0);
    expect(clamped.overtimePay).toBe(200);
  });

  it("allocates automatic >8h/day overtime across split shifts and respects manual overrides & waivers", () => {
    const nowMs = Date.parse("2026-12-17T22:00:00.000Z");
    const logs: AttendanceShiftRecord[] = [
      // Split day for emp-1 on 2026-12-16: 5h morning + 4h afternoon = 9h total -> 1h auto OT on second shift
      {
        id: "s1-pm",
        employeeId: "emp-1",
        workDate: "2026-12-16",
        timeIn: "2026-12-16T14:00:00.000Z",
        timeOut: "2026-12-16T18:00:00.000Z", // 240m
        status: "clocked_out",
      },
      {
        id: "s1-am",
        employeeId: "emp-1",
        workDate: "2026-12-16",
        timeIn: "2026-12-16T08:00:00.000Z",
        timeOut: "2026-12-16T13:00:00.000Z", // 300m
        status: "clocked_out",
      },
      // Single long shift on 2026-12-17 with manual override waiving OT to 0m
      {
        id: "s2-waived",
        employeeId: "emp-2",
        workDate: "2026-12-17",
        timeIn: "2026-12-17T08:00:00.000Z",
        timeOut: "2026-12-17T18:00:00.000Z", // 600m
        status: "clocked_out",
        manualOvertimeMinutes: 0,
      },
      // Shift with explicit manual OT override of 45m on a 6h shift (clamped to workedMinutes if higher)
      {
        id: "s3-manual",
        employeeId: "emp-3",
        workDate: "2026-12-17",
        timeIn: "2026-12-17T08:00:00.000Z",
        timeOut: "2026-12-17T14:00:00.000Z", // 360m
        status: "clocked_out",
        manualOvertimeMinutes: 45,
      },
      // Legacy prior-date shift with no timeOut credits 480m regular, 0m OT
      {
        id: "s4-legacy",
        employeeId: "emp-4",
        workDate: "2026-12-10",
        timeIn: "2026-12-10T09:00:00.000Z",
        timeOut: null,
        status: "present",
      },
    ];

    const alloc = resolveDailyShiftOvertimeAllocations(logs, nowMs);

    // Chronological split on 2026-12-16 regardless of input order
    expect(alloc.get("s1-am")).toMatchObject({
      workedMinutes: 300,
      regularMinutes: 300,
      overtimeMinutes: 0,
      overtimeSource: "auto",
    });
    expect(alloc.get("s1-pm")).toMatchObject({
      workedMinutes: 240,
      regularMinutes: 180,
      overtimeMinutes: 60,
      overtimeSource: "auto",
    });

    // Waived OT sets 0m manual OT and all 600m regular
    expect(alloc.get("s2-waived")).toMatchObject({
      workedMinutes: 600,
      regularMinutes: 600,
      overtimeMinutes: 0,
      overtimeSource: "manual",
    });

    // Explicit manual override on <8h shift
    expect(alloc.get("s3-manual")).toMatchObject({
      workedMinutes: 360,
      regularMinutes: 315,
      overtimeMinutes: 45,
      overtimeSource: "manual",
    });

    // Prior-day unclosed row is flagged as missing clock-out (0 paid min, no auto-8h credit)
    expect(alloc.get("s4-legacy")).toMatchObject({
      workedMinutes: 0,
      regularMinutes: 0,
      overtimeMinutes: 0,
      overtimeSource: "auto",
      isMissingClockOut: true,
      isOpenShift: false,
      isLegacyCredit: false,
    });

    expect(
      resolveStaffRegularAndOvertimeMinutes({
        employeeId: "emp-1",
        attendanceLogs: logs,
        allocations: alloc,
        nowMs,
      }),
    ).toEqual({
      workedMinutes: 540,
      regularMinutes: 480,
      overtimeMinutes: 60,
    });
  });

  it("normalizes recurring defaults and resolves payslip overrides before additions and deductions", () => {
    expect(normalizeStaffRecurringPayConfig()).toEqual({
      defaultAddition: 0,
      defaultDeduction: 0,
      defaultAdjustmentNote: null,
    });
    expect(
      normalizeStaffRecurringPayConfig({
        defaultAddition: 250.555,
        defaultDeduction: -20,
        defaultAdjustmentNote: "  Meal allowance  ",
      }),
    ).toEqual({
      defaultAddition: 250.56,
      defaultDeduction: 0,
      defaultAdjustmentNote: "Meal allowance",
    });

    expect(
      formatStaffPayAdjustmentSummary({ defaultAddition: 300, defaultDeduction: 100 }, "₱"),
    ).toBe("+₱300.00 / -₱100.00 recurring");
    expect(formatStaffPayAdjustmentSummary({ defaultAddition: 0, defaultDeduction: 0 }, "₱")).toBe(
      null,
    );

    expect(
      buildPayslipAdjustmentKey({
        staffId: " emp-1 ",
        startDate: "2026-12-01",
        endDate: "2026-12-15",
      }),
    ).toBe("emp-1::2026-12-01::2026-12-15");

    const emptyPeriod = normalizePayslipPeriodAdjustment({
      overrideBasePay: null,
      addition: null,
      deduction: null,
      note: "   ",
    });
    expect(isPayslipPeriodAdjustmentEmpty(emptyPeriod)).toBe(true);

    // Recurring defaults apply when period fields are null
    const withDefaults = resolvePayslipPayAdjustments({
      regularPay: 800,
      overtimePay: 150,
      recurring: {
        defaultAddition: 200,
        defaultDeduction: 75,
        defaultAdjustmentNote: "Meal & SSS",
      },
    });
    expect(withDefaults).toMatchObject({
      calculatedPay: 950,
      basePayOverride: null,
      effectiveBasePay: 950,
      isBasePayOverridden: false,
      additionAmount: 200,
      additionSource: "default",
      deductionAmount: 75,
      deductionSource: "default",
      adjustmentNote: "Meal & SSS",
      netPay: 1075,
    });

    // Base pay override replaces calculated shift pay BEFORE additions and deductions,
    // and explicit period 0 waives recurring defaults
    const withOverrideAndWaiver = resolvePayslipPayAdjustments({
      regularPay: 800,
      overtimePay: 150,
      recurring: {
        defaultAddition: 200,
        defaultDeduction: 75,
        defaultAdjustmentNote: "Meal & SSS",
      },
      periodAdjustment: {
        overrideBasePay: 1000,
        addition: 300,
        deduction: 0,
        note: "Holiday flat guarantee, SSS waived",
      },
    });
    expect(withOverrideAndWaiver).toMatchObject({
      calculatedPay: 950,
      basePayOverride: 1000,
      effectiveBasePay: 1000,
      isBasePayOverridden: true,
      additionAmount: 300,
      additionSource: "period",
      deductionAmount: 0,
      deductionSource: "period",
      adjustmentNote: "Holiday flat guarantee, SSS waived",
      netPayBeforeClamp: 1300,
      netPay: 1300,
    });

    // Clamps net pay at 0 when deductions exceed base + additions
    const clamped = resolvePayslipPayAdjustments({
      regularPay: 300,
      overtimePay: 0,
      periodAdjustment: {
        overrideBasePay: 200,
        addition: 50,
        deduction: 500,
        note: "Cash advance recovery",
      },
    });
    expect(clamped.netPayBeforeClamp).toBe(-250);
    expect(clamped.netPay).toBe(0);
  });
  it("formats dates in the business timezone and detects stale unclosed shifts", () => {
    // 2026-12-17T23:30:00Z is already 2026-12-18 07:30 in Asia/Manila (UTC+8)
    const utcLateMs = Date.parse("2026-12-17T23:30:00.000Z");
    expect(getDateStringInTimezone(utcLateMs, "UTC")).toBe("2026-12-17");
    expect(getDateStringInTimezone(utcLateMs, "Asia/Manila")).toBe("2026-12-18");

    const priorDayOpen: AttendanceShiftRecord = {
      id: "stale-1",
      employeeId: "emp-1",
      workDate: "2026-12-17",
      timeIn: "2026-12-17T01:00:00.000Z",
      timeOut: null,
      status: "present",
    };
    expect(isShiftStaleOpen(priorDayOpen, utcLateMs, "Asia/Manila")).toBe(true);
    expect(
      resolveAttendanceShiftMinutes(priorDayOpen, utcLateMs, { timeZone: "Asia/Manila" }),
    ).toMatchObject({
      workedMinutes: 0,
      isOpenShift: false,
      isMissingClockOut: true,
      isLegacyCredit: false,
    });

    // Ongoing recent shift today is On shift, not stale, and contributes 0 paid minutes
    const recentOpen: AttendanceShiftRecord = {
      id: "open-1",
      employeeId: "emp-1",
      workDate: "2026-12-18",
      timeIn: "2026-12-17T21:00:00.000Z",
      timeOut: null,
      status: "present",
    };
    expect(isShiftStaleOpen(recentOpen, utcLateMs, "Asia/Manila")).toBe(false);
    expect(
      resolveAttendanceShiftMinutes(recentOpen, utcLateMs, { timeZone: "Asia/Manila" }),
    ).toMatchObject({
      workedMinutes: 0,
      grossMinutes: 150,
      isOpenShift: true,
      isMissingClockOut: false,
    });

    // Stale open log alone does not leave staff stuck as "On shift"
    expect(
      resolveStaffShiftSummary({ id: "emp-1", status: "On shift" }, [priorDayOpen], {
        nowMs: utcLateMs,
        timeZone: "Asia/Manila",
      }).isOnShift,
    ).toBe(false);
  });

  it("deducts unpaid breaks before splitting regular and overtime minutes", () => {
    const policy = normalizeAttendanceBreakPolicy({
      defaultBreakMinutes: 60,
      breakAppliesAfterMinutes: 300,
    });
    const logs: AttendanceShiftRecord[] = [
      // 9h elapsed with 60m auto break -> 8h paid (480m regular, 0m OT)
      {
        id: "brk-auto",
        employeeId: "emp-1",
        workDate: "2026-12-18",
        timeIn: "2026-12-18T00:00:00.000Z",
        timeOut: "2026-12-18T09:00:00.000Z",
        status: "present",
      },
      // 4h elapsed (< 5h threshold) -> 0m auto break -> 240m paid
      {
        id: "brk-short",
        employeeId: "emp-2",
        workDate: "2026-12-18",
        timeIn: "2026-12-18T00:00:00.000Z",
        timeOut: "2026-12-18T04:00:00.000Z",
        status: "present",
      },
      // 9h elapsed with explicit 0m break waiver -> 540m paid (480m regular + 60m OT)
      {
        id: "brk-waived",
        employeeId: "emp-3",
        workDate: "2026-12-18",
        timeIn: "2026-12-18T00:00:00.000Z",
        timeOut: "2026-12-18T09:00:00.000Z",
        status: "present",
        unpaidBreakMinutes: 0,
      },
    ];
    const alloc = resolveDailyShiftOvertimeAllocations(
      logs,
      Date.parse("2026-12-18T12:00:00.000Z"),
      { timeZone: "Asia/Manila", breakPolicy: policy },
    );
    expect(alloc.get("brk-auto")).toMatchObject({
      grossMinutes: 540,
      breakMinutes: 60,
      breakSource: "auto",
      workedMinutes: 480,
      regularMinutes: 480,
      overtimeMinutes: 0,
    });
    expect(alloc.get("brk-short")).toMatchObject({
      grossMinutes: 240,
      breakMinutes: 0,
      breakSource: "none",
      workedMinutes: 240,
      regularMinutes: 240,
      overtimeMinutes: 0,
    });
    expect(alloc.get("brk-waived")).toMatchObject({
      grossMinutes: 540,
      breakMinutes: 0,
      breakSource: "manual",
      workedMinutes: 540,
      regularMinutes: 480,
      overtimeMinutes: 60,
    });
  });
});

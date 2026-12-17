import { describe, expect, it } from "vitest";

import {
  buildStaffBadgePrintHtml,
  canonicalEmployeeIdKey,
  computePeriodHoursForEmployee,
  computeShiftDurationMs,
  findStaffByEmployeeId,
  formatShiftDuration,
  isShiftToggleShortcutEvent,
  normalizeEmployeeId,
  resolveCurrentStaffMember,
  resolveStaffShiftSummary,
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

    // 4h morning + 4h afternoon (13:00 -> 17:00) + 8h legacy prior-day unclosed row = 16h
    expect(computePeriodHoursForEmployee("s1", logs, nowMs)).toBe(16);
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
        email: "cashier1@shop.com",
        status: "Off today",
        clockedInAt: null,
      },
      {
        id: "s2",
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

    const onShift = resolveStaffShiftSummary(staff[1], logs);
    expect(onShift.isOnShift).toBe(true);
    expect(onShift.label).toBe("On shift");
    expect(onShift.shortLabel).toBe("On");
    expect(onShift.startedAtLabel).toBeTruthy();

    const offShift = resolveStaffShiftSummary(staff[0], logs);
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
});

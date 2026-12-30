import { buildBarcodeSvgMarkup, normalizeAndValidateBarcode } from "@/lib/barcode";

export type OvertimeRateMode = "multiplier" | "fixed_hourly";

export const DEFAULT_OVERTIME_MULTIPLIER = 1.25;
export const OVERTIME_MULTIPLIER_PRESETS = [1.25, 1.3, 1.5, 2] as const;

export type StaffOvertimeConfig = {
  overtimeMode?: OvertimeRateMode;
  overtimeMultiplier?: number;
  overtimeHourlyRate?: number | null;
};

export const STALE_SHIFT_THRESHOLD_MS = 16 * 3_600_000;

export type AttendanceBreakPolicy = {
  defaultBreakMinutes: number;
  breakAppliesAfterMinutes: number;
};

export const DEFAULT_ATTENDANCE_BREAK_POLICY: AttendanceBreakPolicy = {
  defaultBreakMinutes: 0,
  breakAppliesAfterMinutes: 300,
};

export function normalizeAttendanceBreakPolicy(
  input?: Partial<AttendanceBreakPolicy> | null,
): AttendanceBreakPolicy {
  const rawBreak = Number(input?.defaultBreakMinutes);
  const rawThreshold = Number(input?.breakAppliesAfterMinutes);
  const defaultBreakMinutes =
    Number.isFinite(rawBreak) && rawBreak >= 0
      ? Math.min(240, Math.floor(rawBreak))
      : DEFAULT_ATTENDANCE_BREAK_POLICY.defaultBreakMinutes;
  const breakAppliesAfterMinutes =
    Number.isFinite(rawThreshold) && rawThreshold >= 0
      ? Math.min(1440, Math.floor(rawThreshold))
      : DEFAULT_ATTENDANCE_BREAK_POLICY.breakAppliesAfterMinutes;
  return { defaultBreakMinutes, breakAppliesAfterMinutes };
}

export type AttendanceEvaluationOptions = {
  timeZone?: string | null;
  breakPolicy?: Partial<AttendanceBreakPolicy> | null;
};

export function getDateStringInTimezone(
  dateOrMs: Date | string | number = Date.now(),
  timeZone?: string | null,
): string {
  const dt = dateOrMs instanceof Date ? dateOrMs : new Date(dateOrMs);
  const safeDt = Number.isNaN(dt.getTime()) ? new Date() : dt;
  const cleanTz = typeof timeZone === "string" ? timeZone.trim() : "";
  if (cleanTz) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: cleanTz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(safeDt);
      const year = parts.find((p) => p.type === "year")?.value;
      const month = parts.find((p) => p.type === "month")?.value;
      const day = parts.find((p) => p.type === "day")?.value;
      if (year && month && day) {
        return `${year}-${month}-${day}`;
      }
    } catch {
      // Invalid IANA timezone string — fall back to local device date below
    }
  }
  const y = safeDt.getFullYear();
  const m = String(safeDt.getMonth() + 1).padStart(2, "0");
  const d = String(safeDt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export type AttendanceShiftRecord = {
  id: string;
  employeeId: string;
  workDate: string;
  timeIn: string | null;
  timeOut: string | null;
  status: string;
  notes?: string | null;
  overtimeHours?: number;
  manualOvertimeMinutes?: number | null;
  unpaidBreakMinutes?: number | null;
};

export function isShiftStaleOpen(
  row: Pick<AttendanceShiftRecord, "workDate" | "timeIn" | "timeOut">,
  nowMs = Date.now(),
  timeZone?: string | null,
): boolean {
  if (!row.timeIn || row.timeOut) return false;
  const todayStr = getDateStringInTimezone(nowMs, timeZone);
  if (row.workDate && row.workDate < todayStr) return true;
  const startMs = Date.parse(row.timeIn);
  if (Number.isFinite(startMs) && nowMs - startMs > STALE_SHIFT_THRESHOLD_MS) {
    return true;
  }
  return false;
}

export type ClockToggleOutcome = {
  action: "time_in" | "time_out";
  timestampIso: string;
  shiftId?: string;
  durationMs?: number;
  staleUnclosedShiftId?: string | null;
  staleUnclosedWorkDate?: string | null;
};

export type EmployeeIdClockOutcome<TStaff> = ClockToggleOutcome & {
  staff: TStaff;
};

export function normalizeEmployeeId(raw: string | null | undefined): string {
  return String(raw ?? "")
    .replace(/[\r\n\t]+/g, "")
    .trim();
}

export function canonicalEmployeeIdKey(raw: string | null | undefined): string {
  return normalizeEmployeeId(raw).toLowerCase();
}

export function suggestNextEmployeeId(
  existingCodes: Iterable<string | null | undefined>,
  prefix = "EMP-",
): string {
  const taken = new Set<string>();
  let maxNum = 0;

  for (const raw of existingCodes) {
    const clean = normalizeEmployeeId(raw);
    if (!clean) continue;
    taken.add(clean.toLowerCase());
    const match = clean.match(/(\d+)\s*$/);
    if (match) {
      const num = Number.parseInt(match[1], 10);
      if (Number.isFinite(num) && num > maxNum && num < 10_000_000) {
        maxNum = num;
      }
    }
  }

  let candidateNum = maxNum + 1;
  for (let i = 0; i < 500; i += 1) {
    const candidate = `${prefix}${String(candidateNum).padStart(4, "0")}`;
    if (!taken.has(candidate.toLowerCase())) {
      return candidate;
    }
    candidateNum += 1;
  }

  return `${prefix}${String(Date.now()).slice(-6)}`;
}

export function validateEmployeeId(
  raw: string | null | undefined,
  existingStaff: ReadonlyArray<{ id: string; employeeCode?: string | null }>,
  currentEmployeeId?: string | null,
): string | null {
  const clean = normalizeEmployeeId(raw);
  if (!clean) return null;

  if (clean.length > 32) {
    return "Keep Employee ID within 32 characters.";
  }

  const barcodeCheck = normalizeAndValidateBarcode("code128", clean);
  if (!barcodeCheck.valid) {
    return barcodeCheck.error || "Employee ID uses unsupported characters for barcode badges.";
  }

  const key = clean.toLowerCase();
  const conflict = existingStaff.find(
    (st) => st.id !== currentEmployeeId && canonicalEmployeeIdKey(st.employeeCode) === key,
  );
  if (conflict) {
    return `Employee ID "${clean}" is already assigned to another staff member.`;
  }

  return null;
}

export function findStaffByEmployeeId<T extends { id: string; employeeCode?: string | null }>(
  staff: readonly T[],
  rawInput: string | null | undefined,
): T | null {
  const key = canonicalEmployeeIdKey(rawInput);
  if (!key) return null;
  return staff.find((member) => canonicalEmployeeIdKey(member.employeeCode) === key) ?? null;
}

export function resolveCurrentStaffMember<
  T extends {
    id: string;
    userId?: string | null;
    email?: string | null;
    status?: string;
    clockedInAt?: string | null;
  },
>(params: {
  staff: readonly T[];
  activeCashierEmployeeId?: string | null;
  userEmail?: string | null;
  userId?: string | null;
}): T | null {
  if (params.activeCashierEmployeeId) {
    const byCashier = params.staff.find((member) => member.id === params.activeCashierEmployeeId);
    if (byCashier) return byCashier;
  }
  if (params.userId) {
    const byUserId = params.staff.find((member) => member.userId === params.userId);
    if (byUserId) return byUserId;
  }
  const emailKey = String(params.userEmail ?? "")
    .trim()
    .toLowerCase();
  if (emailKey) {
    const byEmail = params.staff.find(
      (member) =>
        String(member.email ?? "")
          .trim()
          .toLowerCase() === emailKey,
    );
    if (byEmail) return byEmail;
  }
  return null;
}

export type StaffShiftStatusSummary = {
  isOnShift: boolean;
  startedAtIso: string | null;
  startedAtLabel: string | null;
  label: "On shift" | "Off shift";
  shortLabel: "On" | "Off";
};

export function resolveStaffShiftSummary(
  member: { id: string; status?: string; clockedInAt?: string | null } | null | undefined,
  attendanceLogs: readonly AttendanceShiftRecord[],
  options?: { nowMs?: number; timeZone?: string | null },
): StaffShiftStatusSummary {
  if (!member) {
    return {
      isOnShift: false,
      startedAtIso: null,
      startedAtLabel: null,
      label: "Off shift",
      shortLabel: "Off",
    };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const timeZone = options?.timeZone;
  const openLogs = attendanceLogs.filter(
    (row) => row.employeeId === member.id && Boolean(row.timeIn) && !row.timeOut,
  );
  const activeOpenLog = openLogs.find((row) => !isShiftStaleOpen(row, nowMs, timeZone)) ?? null;
  const hasOnlyStaleOpen = openLogs.length > 0 && !activeOpenLog;
  const isOnShift = activeOpenLog ? true : hasOnlyStaleOpen ? false : member.status === "On shift";
  const startedAtIso = activeOpenLog?.timeIn ?? null;
  const fallbackClockLabel =
    member.clockedInAt && isOnShift
      ? member.clockedInAt.replace(/^Today,\s*/i, "").trim() || null
      : null;
  const startedAtLabel = startedAtIso ? formatShiftClockTime(startedAtIso) : fallbackClockLabel;

  return {
    isOnShift,
    startedAtIso,
    startedAtLabel,
    label: isOnShift ? "On shift" : "Off shift",
    shortLabel: isOnShift ? "On" : "Off",
  };
}

export function isShiftToggleShortcutEvent(event: {
  key?: string;
  code?: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  repeat?: boolean;
  target?: { tagName?: string; isContentEditable?: boolean } | null;
}): boolean {
  if (event.repeat) return false;
  if (!event.altKey || event.ctrlKey || event.metaKey) return false;
  const keyLower = String(event.key ?? "").toLowerCase();
  if (event.code !== "KeyT" && keyLower !== "t") return false;

  const target = event.target;
  if (target) {
    if (target.isContentEditable) return false;
    const tag = String(target.tagName ?? "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return false;
    }
  }
  return true;
}

export function computeShiftDurationMs(
  timeIn: string | null | undefined,
  timeOut: string | null | undefined,
  nowMs = Date.now(),
): number {
  if (!timeIn) return 0;
  const startMs = Date.parse(timeIn);
  if (!Number.isFinite(startMs)) return 0;
  const endMs = timeOut ? Date.parse(timeOut) : nowMs;
  if (!Number.isFinite(endMs)) return 0;
  return Math.max(0, endMs - startMs);
}

export function formatShiftDuration(ms: number): string {
  const safeMs = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const totalMinutes = Math.floor(safeMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) {
    return `${minutes}m`;
  }
  return `${hours}h ${String(minutes).padStart(2, "0")}m`;
}

export function formatShiftClockTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleTimeString("en-PH", {
    hour: "numeric",
    minute: "2-digit",
  });
}

export const STANDARD_WORKDAY_HOURS = 8;
export const MINUTES_PER_WORKDAY = STANDARD_WORKDAY_HOURS * 60;

export type NormalizedStaffOvertimeConfig = {
  overtimeMode: OvertimeRateMode;
  overtimeMultiplier: number;
  overtimeHourlyRate: number | null;
};

export function normalizeStaffOvertimeConfig(
  input?: StaffOvertimeConfig | null,
): NormalizedStaffOvertimeConfig {
  const overtimeMode: OvertimeRateMode =
    input?.overtimeMode === "fixed_hourly" ? "fixed_hourly" : "multiplier";
  const rawMult = Number(input?.overtimeMultiplier);
  const overtimeMultiplier =
    Number.isFinite(rawMult) && rawMult >= 0
      ? Math.round(rawMult * 1000) / 1000
      : DEFAULT_OVERTIME_MULTIPLIER;
  const rawHourly =
    input?.overtimeHourlyRate === null || input?.overtimeHourlyRate === undefined
      ? NaN
      : Number(input.overtimeHourlyRate);
  const overtimeHourlyRate =
    Number.isFinite(rawHourly) && rawHourly >= 0 ? Math.round(rawHourly * 100) / 100 : null;

  return {
    overtimeMode,
    overtimeMultiplier,
    overtimeHourlyRate,
  };
}

export function formatOvertimeMultiplierLabel(multiplier: number): string {
  const clean =
    Number.isFinite(multiplier) && multiplier >= 0 ? multiplier : DEFAULT_OVERTIME_MULTIPLIER;
  const fixed = Number(clean.toFixed(2));
  return `${fixed % 1 === 0 ? fixed.toFixed(0) : clean.toFixed(2).replace(/0$/, "")}×`;
}

export function computeOvertimeRates(
  params: {
    dailyRate: number;
  } & StaffOvertimeConfig,
): {
  hourlyRate: number;
  perMinuteRate: number;
  overtimeMode: OvertimeRateMode;
  overtimeMultiplier: number;
  overtimeHourlyRate: number;
  overtimePerMinuteRate: number;
} {
  const dailyRate =
    Number.isFinite(params.dailyRate) && params.dailyRate > 0 ? params.dailyRate : 0;
  const config = normalizeStaffOvertimeConfig(params);
  const hourlyRate = roundToCentavos(dailyRate / STANDARD_WORKDAY_HOURS);
  const perMinuteRate = roundToCentavos(dailyRate / MINUTES_PER_WORKDAY);

  if (config.overtimeMode === "fixed_hourly") {
    const fixedHourly =
      config.overtimeHourlyRate !== null && Number.isFinite(config.overtimeHourlyRate)
        ? Math.max(0, config.overtimeHourlyRate)
        : 0;
    return {
      hourlyRate,
      perMinuteRate,
      overtimeMode: "fixed_hourly",
      overtimeMultiplier: config.overtimeMultiplier,
      overtimeHourlyRate: roundToCentavos(fixedHourly),
      overtimePerMinuteRate: roundToCentavos(fixedHourly / 60),
    };
  }

  const rawOtHourly = (dailyRate / STANDARD_WORKDAY_HOURS) * config.overtimeMultiplier;
  const rawOtPerMin = (dailyRate * config.overtimeMultiplier) / MINUTES_PER_WORKDAY;
  return {
    hourlyRate,
    perMinuteRate,
    overtimeMode: "multiplier",
    overtimeMultiplier: config.overtimeMultiplier,
    overtimeHourlyRate: roundToCentavos(rawOtHourly),
    overtimePerMinuteRate: roundToCentavos(rawOtPerMin),
  };
}

export function formatStaffOvertimeSummary(
  member: { dailyRate: number } & StaffOvertimeConfig,
  currency = "₱",
): string {
  const rates = computeOvertimeRates(member);
  if (rates.overtimeMode === "fixed_hourly") {
    return `OT ${formatExactPayCurrency(rates.overtimeHourlyRate, currency)}/hr`;
  }
  return `OT ${formatOvertimeMultiplierLabel(rates.overtimeMultiplier)}`;
}

export type AttendanceRowMinutesResult = {
  workedMinutes: number;
  grossMinutes: number;
  breakMinutes: number;
  breakSource: "auto" | "manual" | "none";
  isOpenShift: boolean;
  isMissingClockOut: boolean;
  /** @deprecated Auto-8h legacy credits are no longer paid; always false. */
  isLegacyCredit: boolean;
};

export function resolveAttendanceShiftMinutes(
  row: AttendanceShiftRecord,
  nowMs = Date.now(),
  options?: AttendanceEvaluationOptions,
): AttendanceRowMinutesResult {
  if (!row.timeIn) {
    return {
      workedMinutes: 0,
      grossMinutes: 0,
      breakMinutes: 0,
      breakSource: "none",
      isOpenShift: false,
      isMissingClockOut: false,
      isLegacyCredit: false,
    };
  }
  if (row.timeOut) {
    const grossMinutes = Math.max(
      0,
      Math.floor(computeShiftDurationMs(row.timeIn, row.timeOut, nowMs) / 60_000),
    );
    const hasManualBreak =
      row.unpaidBreakMinutes !== null &&
      row.unpaidBreakMinutes !== undefined &&
      Number.isFinite(Number(row.unpaidBreakMinutes));
    const policy = normalizeAttendanceBreakPolicy(options?.breakPolicy);
    let breakMinutes = 0;
    let breakSource: "auto" | "manual" | "none" = "none";
    if (hasManualBreak) {
      breakMinutes = Math.min(
        grossMinutes,
        Math.max(0, Math.floor(Number(row.unpaidBreakMinutes))),
      );
      breakSource = "manual";
    } else if (policy.defaultBreakMinutes > 0 && grossMinutes >= policy.breakAppliesAfterMinutes) {
      breakMinutes = Math.min(grossMinutes, policy.defaultBreakMinutes);
      breakSource = "auto";
    }
    const workedMinutes = Math.max(0, grossMinutes - breakMinutes);
    return {
      workedMinutes,
      grossMinutes,
      breakMinutes,
      breakSource,
      isOpenShift: false,
      isMissingClockOut: false,
      isLegacyCredit: false,
    };
  }
  const elapsedMinutes = Math.max(
    0,
    Math.floor(computeShiftDurationMs(row.timeIn, null, nowMs) / 60_000),
  );
  if (isShiftStaleOpen(row, nowMs, options?.timeZone)) {
    return {
      workedMinutes: 0,
      grossMinutes: elapsedMinutes,
      breakMinutes: 0,
      breakSource: "none",
      isOpenShift: false,
      isMissingClockOut: true,
      isLegacyCredit: false,
    };
  }
  return {
    workedMinutes: 0,
    grossMinutes: elapsedMinutes,
    breakMinutes: 0,
    breakSource: "none",
    isOpenShift: true,
    isMissingClockOut: false,
    isLegacyCredit: false,
  };
}

export type ShiftOvertimeAllocation = {
  shiftId: string;
  workedMinutes: number;
  grossMinutes: number;
  breakMinutes: number;
  breakSource: "auto" | "manual" | "none";
  regularMinutes: number;
  overtimeMinutes: number;
  overtimeSource: "auto" | "manual";
  isOpenShift: boolean;
  isMissingClockOut: boolean;
  isLegacyCredit: boolean;
};

export function resolveDailyShiftOvertimeAllocations(
  attendanceLogs: readonly AttendanceShiftRecord[],
  nowMs = Date.now(),
  options?: AttendanceEvaluationOptions,
): Map<string, ShiftOvertimeAllocation> {
  const groups = new Map<string, AttendanceShiftRecord[]>();

  for (const row of attendanceLogs) {
    const dateKey = row.workDate ? row.workDate : `__row_${row.id}`;
    const groupKey = `${row.employeeId}::${dateKey}`;
    const existing = groups.get(groupKey);
    if (existing) {
      existing.push(row);
    } else {
      groups.set(groupKey, [row]);
    }
  }

  const allocations = new Map<string, ShiftOvertimeAllocation>();

  for (const dayShifts of groups.values()) {
    const chronological = [...dayShifts].sort((a, b) => {
      const byTimeIn = (a.timeIn ?? "").localeCompare(b.timeIn ?? "");
      if (byTimeIn !== 0) return byTimeIn;
      return a.id.localeCompare(b.id);
    });

    let regularUsed = 0;

    for (const shift of chronological) {
      const resolved = resolveAttendanceShiftMinutes(shift, nowMs, options);
      const {
        workedMinutes,
        grossMinutes,
        breakMinutes,
        breakSource,
        isOpenShift,
        isMissingClockOut,
        isLegacyCredit,
      } = resolved;

      if (isOpenShift || isMissingClockOut) {
        allocations.set(shift.id, {
          shiftId: shift.id,
          workedMinutes: 0,
          grossMinutes,
          breakMinutes: 0,
          breakSource: "none",
          regularMinutes: 0,
          overtimeMinutes: 0,
          overtimeSource: "auto",
          isOpenShift,
          isMissingClockOut,
          isLegacyCredit,
        });
        continue;
      }

      const hasManualOverride =
        shift.manualOvertimeMinutes !== null &&
        shift.manualOvertimeMinutes !== undefined &&
        Number.isFinite(shift.manualOvertimeMinutes);

      let overtimeMinutes = 0;
      let regularMinutes = workedMinutes;
      let overtimeSource: "auto" | "manual" = "auto";

      if (hasManualOverride) {
        overtimeMinutes = Math.max(
          0,
          Math.min(workedMinutes, Math.floor(Number(shift.manualOvertimeMinutes))),
        );
        regularMinutes = Math.max(0, workedMinutes - overtimeMinutes);
        overtimeSource = "manual";
      } else {
        const remainingRegular = Math.max(0, MINUTES_PER_WORKDAY - regularUsed);
        regularMinutes = Math.min(workedMinutes, remainingRegular);
        overtimeMinutes = Math.max(0, workedMinutes - regularMinutes);
        overtimeSource = "auto";
      }

      regularUsed += regularMinutes;

      allocations.set(shift.id, {
        shiftId: shift.id,
        workedMinutes,
        grossMinutes,
        breakMinutes,
        breakSource,
        regularMinutes,
        overtimeMinutes,
        overtimeSource,
        isOpenShift,
        isMissingClockOut,
        isLegacyCredit,
      });
    }
  }

  return allocations;
}

export function computePeriodMinutesForEmployee(
  employeeId: string,
  attendanceLogs: readonly AttendanceShiftRecord[],
  nowMs = Date.now(),
  options?: AttendanceEvaluationOptions,
): number {
  let totalMinutes = 0;
  for (const row of attendanceLogs) {
    if (row.employeeId !== employeeId) continue;
    totalMinutes += resolveAttendanceShiftMinutes(row, nowMs, options).workedMinutes;
  }
  return Math.max(0, totalMinutes);
}

export function computePeriodHoursForEmployee(
  employeeId: string,
  attendanceLogs: readonly AttendanceShiftRecord[],
  nowMs = Date.now(),
  options?: AttendanceEvaluationOptions,
): number {
  const totalMinutes = computePeriodMinutesForEmployee(employeeId, attendanceLogs, nowMs, options);
  return Math.round((totalMinutes / 60) * 100) / 100;
}

export function resolveStaffWorkedMinutes(params: {
  employeeId: string;
  attendanceLogs: readonly AttendanceShiftRecord[];
  fallbackHours?: number;
  nowMs?: number;
  timeZone?: string | null;
  breakPolicy?: Partial<AttendanceBreakPolicy> | null;
}): number {
  const hasLogs = params.attendanceLogs.some(
    (row) => row.employeeId === params.employeeId && Boolean(row.timeIn),
  );
  if (hasLogs) {
    return computePeriodMinutesForEmployee(params.employeeId, params.attendanceLogs, params.nowMs, {
      timeZone: params.timeZone,
      breakPolicy: params.breakPolicy,
    });
  }
  const safeHours =
    typeof params.fallbackHours === "number" && Number.isFinite(params.fallbackHours)
      ? Math.max(0, params.fallbackHours)
      : 0;
  return Math.round(safeHours * 60);
}

export function resolveStaffRegularAndOvertimeMinutes(params: {
  employeeId: string;
  attendanceLogs: readonly AttendanceShiftRecord[];
  allocations?: Map<string, ShiftOvertimeAllocation>;
  fallbackHours?: number;
  nowMs?: number;
  timeZone?: string | null;
  breakPolicy?: Partial<AttendanceBreakPolicy> | null;
}): {
  workedMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
} {
  const empLogs = params.attendanceLogs.filter(
    (row) => row.employeeId === params.employeeId && Boolean(row.timeIn),
  );
  if (empLogs.length === 0) {
    const workedMinutes = resolveStaffWorkedMinutes(params);
    return {
      workedMinutes,
      regularMinutes: workedMinutes,
      overtimeMinutes: 0,
    };
  }
  const evalOptions: AttendanceEvaluationOptions = {
    timeZone: params.timeZone,
    breakPolicy: params.breakPolicy,
  };
  const allocations =
    params.allocations ?? resolveDailyShiftOvertimeAllocations(empLogs, params.nowMs, evalOptions);
  let workedMinutes = 0;
  let regularMinutes = 0;
  let overtimeMinutes = 0;
  for (const row of empLogs) {
    const alloc = allocations.get(row.id);
    if (alloc) {
      workedMinutes += alloc.workedMinutes;
      regularMinutes += alloc.regularMinutes;
      overtimeMinutes += alloc.overtimeMinutes;
    } else {
      const { workedMinutes: mins } = resolveAttendanceShiftMinutes(row, params.nowMs, evalOptions);
      workedMinutes += mins;
      regularMinutes += mins;
    }
  }
  return { workedMinutes, regularMinutes, overtimeMinutes };
}

export type StaffPayrollBreakdown = {
  dailyRate: number;
  workedMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  hourlyRate: number;
  perMinuteRate: number;
  overtimeMode: OvertimeRateMode;
  overtimeMultiplier: number;
  overtimeHourlyRate: number;
  overtimePerMinuteRate: number;
  regularPay: number;
  overtimePay: number;
  pay: number;
  totalPay: number;
};

function roundToCentavos(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function computePayrollBreakdown(
  params: {
    dailyRate: number;
    workedMinutes: number;
    overtimeMinutes?: number;
  } & StaffOvertimeConfig,
): StaffPayrollBreakdown {
  const dailyRate =
    Number.isFinite(params.dailyRate) && params.dailyRate > 0 ? params.dailyRate : 0;
  const workedMinutes =
    Number.isFinite(params.workedMinutes) && params.workedMinutes > 0
      ? Math.floor(params.workedMinutes)
      : 0;
  const rawOt =
    typeof params.overtimeMinutes === "number" && Number.isFinite(params.overtimeMinutes)
      ? Math.floor(params.overtimeMinutes)
      : 0;
  const overtimeMinutes = Math.max(0, Math.min(workedMinutes, rawOt));
  const regularMinutes = Math.max(0, workedMinutes - overtimeMinutes);

  const rates = computeOvertimeRates({
    dailyRate,
    overtimeMode: params.overtimeMode,
    overtimeMultiplier: params.overtimeMultiplier,
    overtimeHourlyRate: params.overtimeHourlyRate,
  });

  const regularPay = roundToCentavos((dailyRate * regularMinutes) / MINUTES_PER_WORKDAY);
  const overtimePay =
    overtimeMinutes > 0
      ? rates.overtimeMode === "fixed_hourly"
        ? roundToCentavos((rates.overtimeHourlyRate * overtimeMinutes) / 60)
        : roundToCentavos(
            (dailyRate * rates.overtimeMultiplier * overtimeMinutes) / MINUTES_PER_WORKDAY,
          )
      : 0;
  const totalPay = roundToCentavos(regularPay + overtimePay);

  return {
    dailyRate,
    workedMinutes,
    regularMinutes,
    overtimeMinutes,
    hourlyRate: rates.hourlyRate,
    perMinuteRate: rates.perMinuteRate,
    overtimeMode: rates.overtimeMode,
    overtimeMultiplier: rates.overtimeMultiplier,
    overtimeHourlyRate: rates.overtimeHourlyRate,
    overtimePerMinuteRate: rates.overtimePerMinuteRate,
    regularPay,
    overtimePay,
    pay: totalPay,
    totalPay,
  };
}

export type StaffRecurringPayConfig = {
  defaultAddition?: number;
  defaultDeduction?: number;
  defaultAdjustmentNote?: string | null;
};

export type NormalizedStaffRecurringPayConfig = {
  defaultAddition: number;
  defaultDeduction: number;
  defaultAdjustmentNote: string | null;
};

export function normalizeStaffRecurringPayConfig(
  input?: StaffRecurringPayConfig | null,
): NormalizedStaffRecurringPayConfig {
  const rawAdd = Number(input?.defaultAddition);
  const rawDed = Number(input?.defaultDeduction);
  const defaultAddition = Number.isFinite(rawAdd) && rawAdd > 0 ? roundToCentavos(rawAdd) : 0;
  const defaultDeduction = Number.isFinite(rawDed) && rawDed > 0 ? roundToCentavos(rawDed) : 0;
  const rawNote =
    typeof input?.defaultAdjustmentNote === "string" ? input.defaultAdjustmentNote.trim() : "";
  return {
    defaultAddition,
    defaultDeduction,
    defaultAdjustmentNote: rawNote ? rawNote.slice(0, 200) : null,
  };
}

export function formatStaffPayAdjustmentSummary(
  member: StaffRecurringPayConfig,
  currency = "₱",
): string | null {
  const cfg = normalizeStaffRecurringPayConfig(member);
  if (cfg.defaultAddition <= 0 && cfg.defaultDeduction <= 0) return null;
  if (cfg.defaultAddition > 0 && cfg.defaultDeduction > 0) {
    return `+${formatExactPayCurrency(cfg.defaultAddition, currency)} / -${formatExactPayCurrency(cfg.defaultDeduction, currency)} recurring`;
  }
  if (cfg.defaultAddition > 0) {
    return `+${formatExactPayCurrency(cfg.defaultAddition, currency)} add recurring`;
  }
  return `-${formatExactPayCurrency(cfg.defaultDeduction, currency)} ded recurring`;
}

export type PayslipPeriodAdjustment = {
  overrideBasePay: number | null;
  addition: number | null;
  deduction: number | null;
  note: string | null;
  updatedAt?: string | null;
};

export function buildPayslipAdjustmentKey(params: {
  staffId: string;
  startDate: string;
  endDate: string;
}): string {
  return `${params.staffId.trim()}::${params.startDate.trim()}::${params.endDate.trim()}`;
}

export function normalizePayslipPeriodAdjustment(
  input?: Partial<PayslipPeriodAdjustment> | null,
): PayslipPeriodAdjustment {
  const rawOverride =
    input?.overrideBasePay === null || input?.overrideBasePay === undefined
      ? NaN
      : Number(input.overrideBasePay);
  const rawAdd =
    input?.addition === null || input?.addition === undefined ? NaN : Number(input.addition);
  const rawDed =
    input?.deduction === null || input?.deduction === undefined ? NaN : Number(input.deduction);

  const overrideBasePay =
    Number.isFinite(rawOverride) && rawOverride >= 0 ? roundToCentavos(rawOverride) : null;
  const addition = Number.isFinite(rawAdd) && rawAdd >= 0 ? roundToCentavos(rawAdd) : null;
  const deduction = Number.isFinite(rawDed) && rawDed >= 0 ? roundToCentavos(rawDed) : null;
  const rawNote = typeof input?.note === "string" ? input.note.trim() : "";

  return {
    overrideBasePay,
    addition,
    deduction,
    note: rawNote ? rawNote.slice(0, 200) : null,
    updatedAt: typeof input?.updatedAt === "string" && input.updatedAt ? input.updatedAt : null,
  };
}

export function isPayslipPeriodAdjustmentEmpty(
  adj: PayslipPeriodAdjustment | null | undefined,
): boolean {
  if (!adj) return true;
  return (
    adj.overrideBasePay === null && adj.addition === null && adj.deduction === null && !adj.note
  );
}

export type PayslipAdjustmentResolution = {
  calculatedPay: number;
  basePayOverride: number | null;
  effectiveBasePay: number;
  isBasePayOverridden: boolean;
  defaultAddition: number;
  defaultDeduction: number;
  periodAdditionOverride: number | null;
  periodDeductionOverride: number | null;
  additionAmount: number;
  additionSource: "period" | "default" | "none";
  deductionAmount: number;
  deductionSource: "period" | "default" | "none";
  adjustmentNote: string | null;
  netPayBeforeClamp: number;
  netPay: number;
};

export function resolvePayslipPayAdjustments(params: {
  regularPay: number;
  overtimePay: number;
  recurring?: StaffRecurringPayConfig | null;
  periodAdjustment?: PayslipPeriodAdjustment | null;
}): PayslipAdjustmentResolution {
  const calculatedPay = roundToCentavos(
    (Number.isFinite(params.regularPay) ? params.regularPay : 0) +
      (Number.isFinite(params.overtimePay) ? params.overtimePay : 0),
  );
  const recurring = normalizeStaffRecurringPayConfig(params.recurring);
  const period = params.periodAdjustment
    ? normalizePayslipPeriodAdjustment(params.periodAdjustment)
    : null;

  const basePayOverride = period?.overrideBasePay ?? null;
  const isBasePayOverridden = basePayOverride !== null;
  const effectiveBasePay = basePayOverride !== null ? basePayOverride : calculatedPay;

  const periodAdditionOverride = period?.addition ?? null;
  const additionAmount =
    periodAdditionOverride !== null ? periodAdditionOverride : recurring.defaultAddition;
  const additionSource: "period" | "default" | "none" =
    periodAdditionOverride !== null ? "period" : recurring.defaultAddition > 0 ? "default" : "none";

  const periodDeductionOverride = period?.deduction ?? null;
  const deductionAmount =
    periodDeductionOverride !== null ? periodDeductionOverride : recurring.defaultDeduction;
  const deductionSource: "period" | "default" | "none" =
    periodDeductionOverride !== null
      ? "period"
      : recurring.defaultDeduction > 0
        ? "default"
        : "none";

  const adjustmentNote = period?.note || recurring.defaultAdjustmentNote || null;
  const netPayBeforeClamp = roundToCentavos(effectiveBasePay + additionAmount - deductionAmount);
  const netPay = Math.max(0, netPayBeforeClamp);

  return {
    calculatedPay,
    basePayOverride,
    effectiveBasePay,
    isBasePayOverridden,
    defaultAddition: recurring.defaultAddition,
    defaultDeduction: recurring.defaultDeduction,
    periodAdditionOverride,
    periodDeductionOverride,
    additionAmount,
    additionSource,
    deductionAmount,
    deductionSource,
    adjustmentNote,
    netPayBeforeClamp,
    netPay,
  };
}

export function formatExactPayCurrency(amount: number, currency = "₱"): string {
  const safe = roundToCentavos(amount);
  const formatted = safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (!currency) return formatted;
  if (/^[A-Z]{2,}$/.test(currency)) return `${currency} ${formatted}`;
  return `${currency}${formatted}`;
}

export type StaffDefaultAvatar = "unspecified" | "male" | "female";

export type StaffProfileMedia = {
  avatarUrl: string | null;
  defaultAvatar: StaffDefaultAvatar;
};

export function normalizeStaffDefaultAvatar(value: unknown): StaffDefaultAvatar {
  const clean = String(value ?? "")
    .trim()
    .toLowerCase();
  if (clean === "male") return "male";
  if (clean === "female") return "female";
  return "unspecified";
}

export function normalizeStaffAvatarUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Allow relative storage paths, root-relative bundled URLs, http(s), blob, or safe data:image URLs.
  if (/^javascript:/i.test(trimmed) || /^data:(?!image\/(?:png|jpeg|jpg|webp);)/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function normalizeStaffProfileMedia(
  raw?: { avatarUrl?: unknown; defaultAvatar?: unknown } | null,
): StaffProfileMedia {
  return {
    avatarUrl: normalizeStaffAvatarUrl(raw?.avatarUrl),
    defaultAvatar: normalizeStaffDefaultAvatar(raw?.defaultAvatar),
  };
}

function getBadgeInitials(name: string): string {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function buildStaffBadgePrintHtml(params: {
  shopName: string;
  entries: ReadonlyArray<{
    name: string;
    role: string;
    employeeCode: string;
    avatarSrc?: string | null;
  }>;
}): string {
  const esc = (v: string) =>
    v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

  const cards = params.entries
    .map((entry) => {
      const cleanCode = normalizeEmployeeId(entry.employeeCode);
      const rendered = cleanCode
        ? buildBarcodeSvgMarkup({
            format: "code128",
            value: cleanCode,
            compact: false,
            includeText: true,
          })
        : null;
      const safeAvatar = normalizeStaffAvatarUrl(entry.avatarSrc);
      const isAllowedPrintableSrc =
        safeAvatar && /^(https?:\/\/|data:image\/(?:png|jpeg|jpg|webp);|\/)/i.test(safeAvatar);
      const avatarHtml = isAllowedPrintableSrc
        ? `<img class="badge-avatar" src="${esc(safeAvatar)}" alt="${esc(entry.name || "Staff member")}" />`
        : `<div class="badge-avatar-fallback">${esc(getBadgeInitials(entry.name))}</div>`;

      return `<div class="badge-card">
        <div class="badge-top">
          <div class="shop-name">${esc(params.shopName || "Daraven")}</div>
          <div class="badge-tag">STAFF ID</div>
        </div>
        <div class="badge-identity">
          ${avatarHtml}
          <div class="badge-meta">
            <div class="staff-name">${esc(entry.name || "Staff member")}</div>
            <div class="staff-role">${esc(entry.role || "Staff")} · <span class="staff-id">${esc(cleanCode)}</span></div>
          </div>
        </div>
        <div class="barcode-box">
          ${rendered ? rendered.svg : `<div class="fallback-code">${esc(cleanCode)}</div>`}
        </div>
      </div>`;
    })
    .join("");

  return `<!doctype html><html><head><meta charset="utf-8" />
    <title>Staff ID Badges</title>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;600;700&display=swap" />
    <style>
      *{box-sizing:border-box}
      body{font-family:'Plus Jakarta Sans',ui-sans-serif,system-ui,sans-serif;margin:18px;color:#0F172A;background:#FFFFFF}
      .grid{display:flex;flex-wrap:wrap;gap:14px}
      .badge-card{width:300px;border:1.5px solid #CBD5E1;border-radius:14px;padding:14px 16px;page-break-inside:avoid;background:#FFFFFF}
      .badge-top{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:8px;border-bottom:1px solid #E2E8F0}
      .shop-name{font-family:'Montserrat',ui-sans-serif,system-ui,sans-serif;font-size:11px;font-weight:700;color:#0B1437;text-transform:uppercase;letter-spacing:.05em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .badge-tag{font-size:10px;font-weight:700;color:#3446D4;letter-spacing:.06em;white-space:nowrap}
      .badge-identity{display:flex;align-items:center;gap:12px;margin-top:10px}
      .badge-avatar{width:46px;height:46px;border-radius:999px;object-fit:cover;object-position:50% 24%;border:1px solid #CBD5E1;flex-shrink:0;background:#F1F5F9}
      .badge-avatar-fallback{width:46px;height:46px;border-radius:999px;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;color:#1D4ED8;background:#DBEAFE;border:1px solid #BFDBFE;flex-shrink:0}
      .badge-meta{min-width:0;flex:1}
      .staff-name{font-family:'Montserrat',ui-sans-serif,system-ui,sans-serif;font-size:16px;font-weight:700;color:#0F172A;line-height:1.2}
      .staff-role{font-size:12px;font-weight:600;color:#475569;margin-top:2px}
      .staff-id{font-family:'Plus Jakarta Sans',ui-sans-serif,system-ui,sans-serif;font-variant-numeric:tabular-nums;font-weight:700;color:#0F172A}
      .barcode-box{margin-top:12px;padding:8px;border:1px solid #E2E8F0;border-radius:10px;background:#FFFFFF;display:flex;justify-content:center;align-items:center}
      .barcode-box svg{width:100%;height:74px;display:block}
      .fallback-code{font-family:'Plus Jakarta Sans',ui-sans-serif,system-ui,sans-serif;font-variant-numeric:tabular-nums;font-size:14px;font-weight:700;color:#0F172A;padding:12px 0}
      @media print{body{margin:8px}.badge-card{border-color:#94A3B8}}
    </style></head><body><div class="grid">${cards}</div></body></html>`;
}

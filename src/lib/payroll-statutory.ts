import { csvTextCell } from "@/lib/csv-escape";
import { formatExactPayCurrency } from "@/lib/employee-id";
import {
  formatDateRangeLabel,
  formatIsoDateDisplay,
  shiftLocalDate,
  toLocalIsoDate,
  type StaffPayslipData,
} from "@/lib/payslip";

export type StatutoryDeductionMode = "auto" | "manual" | "off";

export type StaffStatutoryConfig = {
  mode: StatutoryDeductionMode;
  taxStatus: string;
  includeSss: boolean;
  includePhilHealth: boolean;
  includePagIbig: boolean;
  includeWithholdingTax: boolean;
  manualSss: number | null;
  manualPhilHealth: number | null;
  manualPagIbig: number | null;
  manualWithholdingTax: number | null;
  allowanceLabel: string | null;
  otherDeductionLabel: string | null;
};

export const DEFAULT_TAX_STATUS_OPTIONS = ["Regular", "S-1", "ME", "S", "MWE"] as const;

export const DEFAULT_STAFF_STATUTORY_CONFIG: StaffStatutoryConfig = {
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
};

function roundCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function parseNullableNonNegative(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return roundCents(num);
}

export function normalizeStaffStatutoryConfig(
  raw?: Partial<StaffStatutoryConfig> | null,
): StaffStatutoryConfig {
  const mode: StatutoryDeductionMode =
    raw?.mode === "auto" || raw?.mode === "manual" || raw?.mode === "off" ? raw.mode : "off";
  const taxStatus =
    typeof raw?.taxStatus === "string" && raw.taxStatus.trim()
      ? raw.taxStatus.trim().slice(0, 24)
      : "Regular";
  const allowanceLabel =
    typeof raw?.allowanceLabel === "string" && raw.allowanceLabel.trim()
      ? raw.allowanceLabel.trim().slice(0, 60)
      : null;
  const otherDeductionLabel =
    typeof raw?.otherDeductionLabel === "string" && raw.otherDeductionLabel.trim()
      ? raw.otherDeductionLabel.trim().slice(0, 60)
      : null;

  return {
    mode,
    taxStatus,
    includeSss: raw?.includeSss !== false,
    includePhilHealth: raw?.includePhilHealth !== false,
    includePagIbig: raw?.includePagIbig !== false,
    includeWithholdingTax: raw?.includeWithholdingTax !== false,
    manualSss: parseNullableNonNegative(raw?.manualSss),
    manualPhilHealth: parseNullableNonNegative(raw?.manualPhilHealth),
    manualPagIbig: parseNullableNonNegative(raw?.manualPagIbig),
    manualWithholdingTax: parseNullableNonNegative(raw?.manualWithholdingTax),
    allowanceLabel,
    otherDeductionLabel,
  };
}

export type PayPeriodCadence = "semi_monthly" | "monthly" | "last14" | "custom";

export type PayPeriodPreset = {
  id: string;
  label: string;
  cadence: PayPeriodCadence;
  cadenceLabel: string;
  startDate: string;
  endDate: string;
};

export function getPayPeriodPresets(refDate = new Date()): PayPeriodPreset[] {
  const year = refDate.getFullYear();
  const month = refDate.getMonth();
  const day = refDate.getDate();

  const lastDayOfMonth = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
  const monthEnd = lastDayOfMonth(year, month);
  const prevMonthDate = new Date(year, month - 1, 1);
  const py = prevMonthDate.getFullYear();
  const pm = prevMonthDate.getMonth();
  const prevMonthEnd = lastDayOfMonth(py, pm);

  const curFirstHalf: PayPeriodPreset = {
    id: "cur_first_half",
    label: formatDateRangeLabel(
      toLocalIsoDate(new Date(year, month, 1)),
      toLocalIsoDate(new Date(year, month, 15)),
    ),
    cadence: "semi_monthly",
    cadenceLabel: "Semi-Monthly Payroll",
    startDate: toLocalIsoDate(new Date(year, month, 1)),
    endDate: toLocalIsoDate(new Date(year, month, 15)),
  };

  const curSecondHalf: PayPeriodPreset = {
    id: "cur_second_half",
    label: formatDateRangeLabel(
      toLocalIsoDate(new Date(year, month, 16)),
      toLocalIsoDate(new Date(year, month, monthEnd)),
    ),
    cadence: "semi_monthly",
    cadenceLabel: "Semi-Monthly Payroll",
    startDate: toLocalIsoDate(new Date(year, month, 16)),
    endDate: toLocalIsoDate(new Date(year, month, monthEnd)),
  };

  const prevSecondHalf: PayPeriodPreset = {
    id: "prev_second_half",
    label: formatDateRangeLabel(
      toLocalIsoDate(new Date(py, pm, 16)),
      toLocalIsoDate(new Date(py, pm, prevMonthEnd)),
    ),
    cadence: "semi_monthly",
    cadenceLabel: "Semi-Monthly Payroll",
    startDate: toLocalIsoDate(new Date(py, pm, 16)),
    endDate: toLocalIsoDate(new Date(py, pm, prevMonthEnd)),
  };

  const thisMonth: PayPeriodPreset = {
    id: "this_month",
    label: `This month (${formatDateRangeLabel(
      toLocalIsoDate(new Date(year, month, 1)),
      toLocalIsoDate(new Date(year, month, monthEnd)),
    )})`,
    cadence: "monthly",
    cadenceLabel: "Monthly Payroll",
    startDate: toLocalIsoDate(new Date(year, month, 1)),
    endDate: toLocalIsoDate(new Date(year, month, monthEnd)),
  };

  const lastMonth: PayPeriodPreset = {
    id: "last_month",
    label: `Last month (${formatDateRangeLabel(
      toLocalIsoDate(new Date(py, pm, 1)),
      toLocalIsoDate(new Date(py, pm, prevMonthEnd)),
    )})`,
    cadence: "monthly",
    cadenceLabel: "Monthly Payroll",
    startDate: toLocalIsoDate(new Date(py, pm, 1)),
    endDate: toLocalIsoDate(new Date(py, pm, prevMonthEnd)),
  };

  const today = toLocalIsoDate(refDate);
  const last14: PayPeriodPreset = {
    id: "last_14",
    label: `Last 14 days (${formatDateRangeLabel(toLocalIsoDate(shiftLocalDate(refDate, -13)), today)})`,
    cadence: "last14",
    cadenceLabel: "Bi-Weekly Period",
    startDate: toLocalIsoDate(shiftLocalDate(refDate, -13)),
    endDate: today,
  };

  if (day <= 15) {
    return [curFirstHalf, prevSecondHalf, thisMonth, lastMonth, last14];
  }
  return [curSecondHalf, curFirstHalf, thisMonth, lastMonth, last14];
}

export function inferCadenceFromRange(
  startDate: string,
  endDate: string,
): {
  cadence: PayPeriodCadence;
  label: string;
} {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return { cadence: "custom", label: "Custom Period" };
  }
  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const lastDay = new Date(ey!, em!, 0).getDate();

  if (sy === ey && sm === em) {
    if ((sd === 1 && ed === 15) || (sd === 16 && ed === lastDay)) {
      return { cadence: "semi_monthly", label: "Semi-Monthly Payroll" };
    }
    if (sd === 1 && ed === lastDay) {
      return { cadence: "monthly", label: "Monthly Payroll" };
    }
  }
  const days = countInclusiveDays(startDate, endDate);
  if (days === 14) {
    return { cadence: "last14", label: "Bi-Weekly Period" };
  }
  return { cadence: "custom", label: "Custom Period" };
}

export function countInclusiveDays(startDate: string, endDate: string): number {
  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const s = Date.UTC(sy!, sm! - 1, sd!);
  const e = Date.UTC(ey!, em! - 1, ed!);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 1;
  return Math.floor((e - s) / 86_400_000) + 1;
}

/**
 * Returns the ratio of a standard 30-day monthly statutory cycle represented by the pay period.
 * Semi-monthly = 0.5, Monthly = 1.0, Bi-weekly/14d = 0.5 (standard PH semi-monthly cutoff), Custom = clamped days/30.
 */
export function resolveStatutoryPeriodFactor(
  startDate: string,
  endDate: string,
  cadence?: PayPeriodCadence,
): number {
  const inferred = cadence ?? inferCadenceFromRange(startDate, endDate).cadence;
  if (inferred === "monthly") return 1;
  if (inferred === "semi_monthly" || inferred === "last14") return 0.5;
  const days = countInclusiveDays(startDate, endDate);
  if (days >= 28 && days <= 31) return 1;
  if (days >= 13 && days <= 16) return 0.5;
  return Math.max(1 / 30, Math.min(1, days / 30));
}

export function getPreviousEquivalentPeriod(
  startDate: string,
  endDate: string,
): { startDate: string; endDate: string } {
  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const lastDay = new Date(ey!, em!, 0).getDate();

  if (sy === ey && sm === em && sd === 1 && ed === 15) {
    const prevEnd = new Date(sy!, sm! - 1, 0);
    return {
      startDate: toLocalIsoDate(new Date(prevEnd.getFullYear(), prevEnd.getMonth(), 16)),
      endDate: toLocalIsoDate(prevEnd),
    };
  }
  if (sy === ey && sm === em && sd === 16 && ed === lastDay) {
    return {
      startDate: toLocalIsoDate(new Date(sy!, sm! - 1, 1)),
      endDate: toLocalIsoDate(new Date(sy!, sm! - 1, 15)),
    };
  }
  if (sy === ey && sm === em && sd === 1 && ed === lastDay) {
    const prevStart = new Date(sy!, sm! - 2, 1);
    const prevEnd = new Date(sy!, sm! - 1, 0);
    return {
      startDate: toLocalIsoDate(prevStart),
      endDate: toLocalIsoDate(prevEnd),
    };
  }
  const days = countInclusiveDays(startDate, endDate);
  const sDate = new Date(sy!, sm! - 1, sd!);
  const prevEnd = shiftLocalDate(sDate, -1);
  const prevStart = shiftLocalDate(prevEnd, -(days - 1));
  return {
    startDate: toLocalIsoDate(prevStart),
    endDate: toLocalIsoDate(prevEnd),
  };
}

export function buildPayslipRefCode(params: {
  startDate: string;
  endDate: string;
  status: PayslipStatus;
}): string {
  const prefix = params.status === "released" ? "Released" : "Draft";
  const [y, m, d] = params.startDate.split("-");
  const suffix =
    params.startDate.slice(8, 10) === "01" && params.endDate.slice(8, 10) === "15"
      ? "A"
      : Number(d) >= 16
        ? "B"
        : inferCadenceFromRange(params.startDate, params.endDate).cadence === "monthly"
          ? "M"
          : "C";
  return `${prefix} #PAY-${y || "2026"}-${m || "01"}${suffix}`;
}

export type PhStatutoryBreakdown = {
  mode: StatutoryDeductionMode;
  taxStatus: string;
  sssEmployee: number;
  sssEmployer: number;
  philHealthEmployee: number;
  philHealthEmployer: number;
  pagIbigEmployee: number;
  pagIbigEmployer: number;
  withholdingTax: number;
  totalEmployeeStatutory: number;
  totalEmployerStatutory: number;
  activeTags: string[];
};

/**
 * Computes 2025/2026 Philippine statutory employee/employer contributions:
 * - SSS: 15% MSC (5% EE / 10% ER), MSC range ₱5,000–₱35,000 (rounded to ₱500 steps).
 * - PhilHealth: 5.0% premium (2.5% EE / 2.5% ER), floor ₱10,000, ceiling ₱100,000.
 * - Pag-IBIG (HDMF): 1% EE if ≤ ₱1,500 else 2% EE capped at ₱10,000 MFS (max ₱200/mo EE).
 * - BIR TRAIN Law Withholding Tax: semi-monthly bracket table applied to taxable compensation.
 */
export function computePhStatutoryDeductions(params: {
  periodGrossPay: number;
  periodFactor: number;
  config?: Partial<StaffStatutoryConfig> | null;
}): PhStatutoryBreakdown {
  const cfg = normalizeStaffStatutoryConfig(params.config);
  const gross =
    Number.isFinite(params.periodGrossPay) && params.periodGrossPay > 0 ? params.periodGrossPay : 0;
  const factor =
    Number.isFinite(params.periodFactor) && params.periodFactor > 0 ? params.periodFactor : 0.5;

  if (cfg.mode === "off") {
    return {
      mode: "off",
      taxStatus: cfg.taxStatus,
      sssEmployee: 0,
      sssEmployer: 0,
      philHealthEmployee: 0,
      philHealthEmployer: 0,
      pagIbigEmployee: 0,
      pagIbigEmployer: 0,
      withholdingTax: 0,
      totalEmployeeStatutory: 0,
      totalEmployerStatutory: 0,
      activeTags: [],
    };
  }

  const monthlySalary = factor > 0 ? gross / factor : gross;

  // Auto computations
  let autoSssEe = 0;
  let autoSssEr = 0;
  let autoPhEe = 0;
  let autoPhEr = 0;
  let autoPagIbigEe = 0;
  let autoPagIbigEr = 0;

  if (monthlySalary > 0) {
    // SSS: 5% EE, 10% ER on MSC ₱5,000..₱35,000 rounded to nearest ₱500
    const rawMsc = Math.round(monthlySalary / 500) * 500;
    const msc = Math.max(5000, Math.min(35000, rawMsc));
    autoSssEe = roundCents(msc * 0.05 * factor);
    autoSssEr = roundCents(msc * 0.1 * factor);

    // PhilHealth: 2.5% EE, 2.5% ER, floor ₱10,000, ceiling ₱100,000
    const phBase = Math.max(10000, Math.min(100000, monthlySalary));
    autoPhEe = roundCents(phBase * 0.025 * factor);
    autoPhEr = roundCents(phBase * 0.025 * factor);

    // Pag-IBIG: 1% EE if <= ₱1,500 else 2% EE, capped at ₱10,000 MFS (max ₱200/mo EE)
    const mfs = Math.min(10000, monthlySalary);
    const eeRate = monthlySalary <= 1500 ? 0.01 : 0.02;
    autoPagIbigEe = roundCents(mfs * eeRate * factor);
    autoPagIbigEr = roundCents(mfs * 0.02 * factor);
  }

  const sssEmployee = !cfg.includeSss
    ? 0
    : cfg.mode === "manual"
      ? (cfg.manualSss ?? 0)
      : cfg.manualSss !== null
        ? cfg.manualSss
        : autoSssEe;
  const sssEmployer = cfg.includeSss ? autoSssEr : 0;

  const philHealthEmployee = !cfg.includePhilHealth
    ? 0
    : cfg.mode === "manual"
      ? (cfg.manualPhilHealth ?? 0)
      : cfg.manualPhilHealth !== null
        ? cfg.manualPhilHealth
        : autoPhEe;
  const philHealthEmployer = cfg.includePhilHealth ? autoPhEr : 0;

  const pagIbigEmployee = !cfg.includePagIbig
    ? 0
    : cfg.mode === "manual"
      ? (cfg.manualPagIbig ?? 0)
      : cfg.manualPagIbig !== null
        ? cfg.manualPagIbig
        : autoPagIbigEe;
  const pagIbigEmployer = cfg.includePagIbig ? autoPagIbigEr : 0;

  // BIR Withholding Tax (TRAIN Law semi-monthly table)
  const taxablePeriod = Math.max(0, gross - sssEmployee - philHealthEmployee - pagIbigEmployee);
  const semiMonthlyScale = factor / 0.5;
  const semiMonthlyTaxable =
    semiMonthlyScale > 0 ? taxablePeriod / semiMonthlyScale : taxablePeriod;

  let autoTaxSemiMonthly = 0;
  if (cfg.taxStatus.toUpperCase() !== "MWE" && semiMonthlyTaxable > 10417) {
    if (semiMonthlyTaxable <= 16666) {
      autoTaxSemiMonthly = (semiMonthlyTaxable - 10417) * 0.15;
    } else if (semiMonthlyTaxable <= 33332) {
      autoTaxSemiMonthly = 937.5 + (semiMonthlyTaxable - 16667) * 0.2;
    } else if (semiMonthlyTaxable <= 83332) {
      autoTaxSemiMonthly = 4270.7 + (semiMonthlyTaxable - 33333) * 0.25;
    } else if (semiMonthlyTaxable <= 333332) {
      autoTaxSemiMonthly = 16770.7 + (semiMonthlyTaxable - 83333) * 0.3;
    } else {
      autoTaxSemiMonthly = 91770.7 + (semiMonthlyTaxable - 333333) * 0.35;
    }
  }
  const autoWithholdingTax = roundCents(Math.max(0, autoTaxSemiMonthly * semiMonthlyScale));

  const withholdingTax = !cfg.includeWithholdingTax
    ? 0
    : cfg.mode === "manual"
      ? (cfg.manualWithholdingTax ?? 0)
      : cfg.manualWithholdingTax !== null
        ? cfg.manualWithholdingTax
        : autoWithholdingTax;

  const totalEmployeeStatutory = roundCents(
    sssEmployee + philHealthEmployee + pagIbigEmployee + withholdingTax,
  );
  const totalEmployerStatutory = roundCents(sssEmployer + philHealthEmployer + pagIbigEmployer);

  const activeTags: string[] = [];
  if (sssEmployee > 0) activeTags.push("SSS");
  if (philHealthEmployee > 0) activeTags.push("PhilHealth");
  if (pagIbigEmployee > 0) activeTags.push("Pag-IBIG");
  if (withholdingTax > 0) activeTags.push("W/H Tax");

  return {
    mode: cfg.mode,
    taxStatus: cfg.taxStatus,
    sssEmployee,
    sssEmployer,
    philHealthEmployee,
    philHealthEmployer,
    pagIbigEmployee,
    pagIbigEmployer,
    withholdingTax,
    totalEmployeeStatutory,
    totalEmployerStatutory,
    activeTags,
  };
}

export type PayslipStatus = "released" | "pending" | "draft";

export function resolvePayslipStatus(params: {
  hasPaidPayout: boolean;
  grossEarnings: number;
  netTakeHomePay: number;
  shiftCount: number;
}): PayslipStatus {
  if (params.hasPaidPayout) return "released";
  if (params.grossEarnings > 0 && params.netTakeHomePay > 0) return "pending";
  if (params.shiftCount > 0) return "pending";
  return "draft";
}

export type EnrichedPayslipRow = StaffPayslipData & {
  email: string;
  phone: string;
  avatarUrl?: string | null;
  defaultAvatar?: "unspecified" | "male" | "female";
  grossEarnings: number;
  statutory: PhStatutoryBreakdown;
  statutoryConfig: StaffStatutoryConfig;
  otherDeductions: number;
  totalDeductions: number;
  netTakeHomePay: number;
  status: PayslipStatus;
  hasPaidPayout: boolean;
  allowanceLabel: string;
  otherDeductionLabel: string;
  refCode: string;
};

export function enrichPayslipRow(params: {
  base: StaffPayslipData;
  email: string;
  phone: string;
  avatarUrl?: string | null;
  defaultAvatar?: "unspecified" | "male" | "female";
  startDate: string;
  endDate: string;
  periodFactor: number;
  hasPaidPayout: boolean;
  statutoryConfig?: Partial<StaffStatutoryConfig> | null;
}): EnrichedPayslipRow {
  const cfg = normalizeStaffStatutoryConfig(params.statutoryConfig);
  const grossEarnings = roundCents(params.base.effectiveBasePay + params.base.additionAmount);
  const statutory = computePhStatutoryDeductions({
    periodGrossPay: grossEarnings,
    periodFactor: params.periodFactor,
    config: cfg,
  });
  const otherDeductions = roundCents(params.base.deductionAmount);
  const totalDeductions = roundCents(statutory.totalEmployeeStatutory + otherDeductions);
  const netTakeHomePay = Math.max(0, roundCents(grossEarnings - totalDeductions));
  const status = resolvePayslipStatus({
    hasPaidPayout: params.hasPaidPayout,
    grossEarnings,
    netTakeHomePay,
    shiftCount: params.base.shiftCount,
  });
  const refCode = buildPayslipRefCode({
    startDate: params.startDate,
    endDate: params.endDate,
    status,
  });

  return {
    ...params.base,
    email: params.email,
    phone: params.phone,
    avatarUrl: params.avatarUrl ?? null,
    defaultAvatar: params.defaultAvatar ?? "unspecified",
    grossEarnings,
    statutory,
    statutoryConfig: cfg,
    otherDeductions,
    totalDeductions,
    netTakeHomePay,
    status,
    hasPaidPayout: params.hasPaidPayout,
    allowanceLabel: cfg.allowanceLabel || "Allowance / Additions",
    otherDeductionLabel: cfg.otherDeductionLabel || "Other Deductions",
    refCode,
  };
}

export function formatPeriodDeltaPercent(
  currentTotal: number,
  previousTotal: number,
): { label: string; isPositive: boolean; isNegative: boolean } | null {
  if (!Number.isFinite(currentTotal) || !Number.isFinite(previousTotal) || previousTotal <= 0) {
    return null;
  }
  const delta = ((currentTotal - previousTotal) / previousTotal) * 100;
  const rounded = Math.round(delta * 10) / 10;
  if (Math.abs(rounded) < 0.05) {
    return { label: "0.0% vs last period", isPositive: false, isNegative: false };
  }
  return {
    label: `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)}% vs last period`,
    isPositive: rounded > 0,
    isNegative: rounded < 0,
  };
}

export function getInitials(name: string): string {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

const AVATAR_TONES = [
  "bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300",
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
  "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  "bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300",
  "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
  "bg-cyan-100 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300",
] as const;

export function getAvatarToneClass(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length]!;
}

export function buildPayslipBankExportCsv(params: {
  rows: readonly EnrichedPayslipRow[];
  startDate: string;
  endDate: string;
  businessName: string;
  currency: string;
}): string {
  const header = [
    "Business",
    "Pay Period",
    "Employee ID",
    "Employee Name",
    "Role",
    "Email",
    "Tax Status",
    "Basic Pay",
    "Overtime Pay",
    "Allowance / Additions",
    "Gross Earnings",
    "SSS (EE)",
    "PhilHealth (EE)",
    "Pag-IBIG (EE)",
    "Withholding Tax (BIR)",
    "Other Deductions",
    "Total Deductions",
    "Net Take-Home Pay",
    "Currency",
    "Status",
  ];
  const periodLabel = formatDateRangeLabel(params.startDate, params.endDate);
  const lines = [header.map((h) => csvTextCell(h)).join(",")];

  for (const row of params.rows) {
    const basicPay = row.isBasePayOverridden ? row.effectiveBasePay : row.regularPay;
    const overtimePay = row.isBasePayOverridden ? 0 : row.overtimePay;
    lines.push(
      [
        csvTextCell(params.businessName || "Shop"),
        csvTextCell(periodLabel),
        csvTextCell(row.employeeCode || row.staffId.slice(0, 8)),
        csvTextCell(row.name),
        csvTextCell(row.role),
        csvTextCell(row.email || ""),
        csvTextCell(row.statutory.taxStatus),
        basicPay.toFixed(2),
        overtimePay.toFixed(2),
        row.additionAmount.toFixed(2),
        row.grossEarnings.toFixed(2),
        row.statutory.sssEmployee.toFixed(2),
        row.statutory.philHealthEmployee.toFixed(2),
        row.statutory.pagIbigEmployee.toFixed(2),
        row.statutory.withholdingTax.toFixed(2),
        row.otherDeductions.toFixed(2),
        row.totalDeductions.toFixed(2),
        row.netTakeHomePay.toFixed(2),
        csvTextCell(params.currency),
        csvTextCell(row.status.toUpperCase()),
      ].join(","),
    );
  }
  return lines.join("\n");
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

export function buildEmployeePayslipEmailHtml(params: {
  row: EnrichedPayslipRow;
  businessName: string;
  businessAddress?: string | null;
  businessTin?: string | null;
  currency: string;
  startDate: string;
  endDate: string;
}): string {
  const { row, currency } = params;
  const periodLabel = formatDateRangeLabel(params.startDate, params.endDate);
  const fmt = (n: number) => escapeHtml(formatExactPayCurrency(n, currency));
  const basicPay = row.isBasePayOverridden ? row.effectiveBasePay : row.regularPay;
  const otPay = row.isBasePayOverridden ? 0 : row.overtimePay;
  const otHrs = (row.overtimeMinutes / 60).toFixed(1);

  const earningsRows = [
    `<tr><td style="padding:8px 0;color:#475569;font-size:13px;">Basic Pay</td><td style="padding:8px 0;text-align:right;font-weight:600;color:#0F172A;font-size:13px;">${fmt(basicPay)}</td></tr>`,
    otPay > 0 || row.overtimeMinutes > 0
      ? `<tr><td style="padding:8px 0;color:#475569;font-size:13px;">Overtime (${escapeHtml(otHrs)} hrs)</td><td style="padding:8px 0;text-align:right;font-weight:600;color:#0F172A;font-size:13px;">${fmt(otPay)}</td></tr>`
      : "",
    row.additionAmount > 0
      ? `<tr><td style="padding:8px 0;color:#475569;font-size:13px;">${escapeHtml(row.allowanceLabel)}</td><td style="padding:8px 0;text-align:right;font-weight:600;color:#0F172A;font-size:13px;">${fmt(row.additionAmount)}</td></tr>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  const deductionRows = [
    row.statutory.sssEmployee > 0
      ? `<tr><td style="padding:7px 0;color:#475569;font-size:13px;">SSS Contribution</td><td style="padding:7px 0;text-align:right;color:#0F172A;font-size:13px;">${fmt(row.statutory.sssEmployee)}</td></tr>`
      : "",
    row.statutory.philHealthEmployee > 0
      ? `<tr><td style="padding:7px 0;color:#475569;font-size:13px;">PhilHealth</td><td style="padding:7px 0;text-align:right;color:#0F172A;font-size:13px;">${fmt(row.statutory.philHealthEmployee)}</td></tr>`
      : "",
    row.statutory.pagIbigEmployee > 0
      ? `<tr><td style="padding:7px 0;color:#475569;font-size:13px;">Pag-IBIG Fund</td><td style="padding:7px 0;text-align:right;color:#0F172A;font-size:13px;">${fmt(row.statutory.pagIbigEmployee)}</td></tr>`
      : "",
    row.statutory.withholdingTax > 0
      ? `<tr><td style="padding:7px 0;color:#475569;font-size:13px;">Withholding Tax (BIR)</td><td style="padding:7px 0;text-align:right;color:#0F172A;font-size:13px;">${fmt(row.statutory.withholdingTax)}</td></tr>`
      : "",
    row.otherDeductions > 0
      ? `<tr><td style="padding:7px 0;color:#475569;font-size:13px;">${escapeHtml(row.otherDeductionLabel)}</td><td style="padding:7px 0;text-align:right;color:#0F172A;font-size:13px;">${fmt(row.otherDeductions)}</td></tr>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Payslip — ${escapeHtml(row.name)}</title></head>
<body style="margin:0;padding:24px;background:#F8FAFC;font-family:'Plus Jakarta Sans','Montserrat',sans-serif;color:#0F172A;">
  <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden;">
    <div style="padding:20px 24px;border-bottom:1px solid #E2E8F0;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.06em;color:#64748B;text-transform:uppercase;">${escapeHtml(params.businessName || "Daraven")} · Payslip</div>
      <div style="margin-top:6px;font-family:'Montserrat','Plus Jakarta Sans',sans-serif;font-size:20px;font-weight:700;color:#0F172A;">${escapeHtml(row.name)}</div>
      <div style="margin-top:2px;font-size:13px;color:#475569;">${escapeHtml(row.role)} · ID: ${escapeHtml(row.employeeCode || "—")} · Tax Status: ${escapeHtml(row.statutory.taxStatus)}</div>
      <div style="margin-top:10px;font-size:12px;color:#334155;"><strong>Pay Period:</strong> ${escapeHtml(periodLabel)} · ${escapeHtml(row.refCode)}</div>
    </div>
    <div style="padding:20px 24px;">
      <div style="border:1px solid #E2E8F0;border-radius:10px;padding:12px 16px;margin-bottom:14px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.05em;color:#64748B;text-transform:uppercase;margin-bottom:6px;">Earnings</div>
        <table style="width:100%;border-collapse:collapse;">${earningsRows}
          <tr style="border-top:1px solid #E2E8F0;"><td style="padding:10px 0 2px;font-weight:700;font-size:13px;color:#0F172A;">Total Gross Earnings</td><td style="padding:10px 0 2px;text-align:right;font-weight:700;font-size:14px;color:#0F172A;">${fmt(row.grossEarnings)}</td></tr>
        </table>
      </div>
      <div style="border:1px solid #E2E8F0;border-radius:10px;padding:12px 16px;margin-bottom:16px;">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.05em;color:#64748B;text-transform:uppercase;margin-bottom:6px;">Statutory &amp; Tax Deductions</div>
        <table style="width:100%;border-collapse:collapse;">
          ${deductionRows || `<tr><td style="padding:7px 0;color:#64748B;font-size:13px;">No deductions applied</td><td style="padding:7px 0;text-align:right;color:#64748B;font-size:13px;">${fmt(0)}</td></tr>`}
          <tr style="border-top:1px solid #E2E8F0;"><td style="padding:10px 0 2px;font-weight:700;font-size:13px;color:#0F172A;">Total Deductions</td><td style="padding:10px 0 2px;text-align:right;font-weight:700;font-size:14px;color:#0F172A;">${fmt(row.totalDeductions)}</td></tr>
        </table>
      </div>
      <div style="background:#0F172A;color:#FFFFFF;border-radius:10px;padding:14px 18px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">Net Take-Home Pay</span>
        <span style="font-size:20px;font-weight:700;margin-left:16px;">${fmt(row.netTakeHomePay)}</span>
      </div>
      ${
        params.businessAddress || params.businessTin
          ? `<div style="margin-top:16px;font-size:11px;color:#64748B;">${escapeHtml(params.businessAddress || "")}${params.businessTin ? ` · TIN ${escapeHtml(params.businessTin)}` : ""}</div>`
          : ""
      }
    </div>
  </div>
</body>
</html>`;
}

export function buildEmployeePayslipPlainText(params: {
  row: EnrichedPayslipRow;
  businessName: string;
  currency: string;
  startDate: string;
  endDate: string;
}): string {
  const { row, currency } = params;
  const fmt = (n: number) => formatExactPayCurrency(n, currency);
  const basicPay = row.isBasePayOverridden ? row.effectiveBasePay : row.regularPay;
  const otPay = row.isBasePayOverridden ? 0 : row.overtimePay;
  const lines = [
    `${params.businessName || "Daraven"} — Employee Payslip`,
    `Period: ${formatDateRangeLabel(params.startDate, params.endDate)} (${row.refCode})`,
    `Employee: ${row.name} (${row.role}${row.employeeCode ? ` · ${row.employeeCode}` : ""})`,
    `Tax Status: ${row.statutory.taxStatus}`,
    "",
    "EARNINGS",
    `  Basic Pay: ${fmt(basicPay)}`,
    ...(otPay > 0
      ? [`  Overtime (${(row.overtimeMinutes / 60).toFixed(1)} hrs): ${fmt(otPay)}`]
      : []),
    ...(row.additionAmount > 0 ? [`  ${row.allowanceLabel}: ${fmt(row.additionAmount)}`] : []),
    `  Total Gross Earnings: ${fmt(row.grossEarnings)}`,
    "",
    "DEDUCTIONS",
    ...(row.statutory.sssEmployee > 0
      ? [`  SSS Contribution: ${fmt(row.statutory.sssEmployee)}`]
      : []),
    ...(row.statutory.philHealthEmployee > 0
      ? [`  PhilHealth: ${fmt(row.statutory.philHealthEmployee)}`]
      : []),
    ...(row.statutory.pagIbigEmployee > 0
      ? [`  Pag-IBIG Fund: ${fmt(row.statutory.pagIbigEmployee)}`]
      : []),
    ...(row.statutory.withholdingTax > 0
      ? [`  Withholding Tax (BIR): ${fmt(row.statutory.withholdingTax)}`]
      : []),
    ...(row.otherDeductions > 0
      ? [`  ${row.otherDeductionLabel}: ${fmt(row.otherDeductions)}`]
      : []),
    `  Total Deductions: ${fmt(row.totalDeductions)}`,
    "",
    `NET TAKE-HOME PAY: ${fmt(row.netTakeHomePay)}`,
  ];
  return lines.join("\n");
}

export function buildPrintablePayslipsHtml(params: {
  rows: readonly EnrichedPayslipRow[];
  businessName: string;
  businessAddress?: string | null;
  businessTin?: string | null;
  currency: string;
  startDate: string;
  endDate: string;
}): string {
  const pages = params.rows
    .map((row) => {
      const fmt = (n: number) => escapeHtml(formatExactPayCurrency(n, params.currency));
      const basicPay = row.isBasePayOverridden ? row.effectiveBasePay : row.regularPay;
      const otPay = row.isBasePayOverridden ? 0 : row.overtimePay;
      const otHrs = (row.overtimeMinutes / 60).toFixed(1);
      const periodLabel = formatDateRangeLabel(params.startDate, params.endDate);

      return `<section class="slip">
        <header class="slip-head">
          <div>
            <div class="kicker">${escapeHtml(params.businessName || "Daraven")} · Payroll &amp; HR</div>
            <h1>${escapeHtml(row.name)}</h1>
            <div class="meta">${escapeHtml(row.role)} · ID: ${escapeHtml(row.employeeCode || "—")} · Tax Status: ${escapeHtml(row.statutory.taxStatus)}</div>
          </div>
          <div class="ref-box">
            <div class="ref-badge">${escapeHtml(row.refCode)}</div>
            <div class="period">Pay Period: ${escapeHtml(periodLabel)}</div>
          </div>
        </header>
        <div class="grid">
          <div class="panel">
            <h2>Earnings</h2>
            <div class="line"><span>Basic Pay</span><span class="num">${fmt(basicPay)}</span></div>
            <div class="line"><span>Overtime (${escapeHtml(otHrs)} hrs)</span><span class="num">${fmt(otPay)}</span></div>
            ${row.additionAmount > 0 ? `<div class="line"><span>${escapeHtml(row.allowanceLabel)}</span><span class="num">${fmt(row.additionAmount)}</span></div>` : ""}
            <div class="line total"><span>Total Gross Earnings</span><span class="num">${fmt(row.grossEarnings)}</span></div>
          </div>
          <div class="panel">
            <h2>Statutory &amp; Tax Deductions</h2>
            <div class="line"><span>SSS Contribution</span><span class="num">${fmt(row.statutory.sssEmployee)}</span></div>
            <div class="line"><span>PhilHealth</span><span class="num">${fmt(row.statutory.philHealthEmployee)}</span></div>
            <div class="line"><span>Pag-IBIG Fund</span><span class="num">${fmt(row.statutory.pagIbigEmployee)}</span></div>
            <div class="line"><span>Withholding Tax (BIR)</span><span class="num">${fmt(row.statutory.withholdingTax)}</span></div>
            ${row.otherDeductions > 0 ? `<div class="line"><span>${escapeHtml(row.otherDeductionLabel)}</span><span class="num">${fmt(row.otherDeductions)}</span></div>` : ""}
            <div class="line total"><span>Total Deductions</span><span class="num">${fmt(row.totalDeductions)}</span></div>
          </div>
        </div>
        <div class="net-bar">
          <span>NET TAKE-HOME PAY</span>
          <strong class="num">${fmt(row.netTakeHomePay)}</strong>
        </div>
        <div class="sig-row">
          <div><div class="sig-line"></div><span>Prepared by · ${escapeHtml(params.businessName || "Employer")}</span></div>
          <div><div class="sig-line"></div><span>Employee signature · ${escapeHtml(row.name)}</span></div>
        </div>
        <footer class="foot">
          ${escapeHtml(params.businessAddress || "")}${params.businessTin ? ` · TIN ${escapeHtml(params.businessTin)}` : ""} · Printed ${escapeHtml(formatIsoDateDisplay(toLocalIsoDate()))}
        </footer>
      </section>`;
    })
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Payslips — ${escapeHtml(formatDateRangeLabel(params.startDate, params.endDate))}</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;padding:24px;background:#f8fafc;color:#0f172a;font-family:'Plus Jakarta Sans','Montserrat',sans-serif;}
  .slip{max-width:760px;margin:0 auto 24px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:28px;page-break-after:always;}
  .slip:last-child{page-break-after:auto;}
  .slip-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding-bottom:18px;border-bottom:1px solid #e2e8f0;}
  .kicker{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748b;}
  h1{margin:4px 0 4px;font-family:'Montserrat','Plus Jakarta Sans',sans-serif;font-size:22px;font-weight:700;}
  .meta{font-size:13px;color:#475569;}
  .ref-box{text-align:right;}
  .ref-badge{display:inline-block;padding:4px 10px;border-radius:999px;background:#f1f5f9;color:#334155;font-size:11px;font-weight:700;}
  .period{margin-top:6px;font-size:12px;color:#475569;}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:20px;}
  .panel{border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;}
  h2{margin:0 0 10px;font-family:'Montserrat','Plus Jakarta Sans',sans-serif;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#64748b;}
  .line{display:flex;justify-content:space-between;padding:5px 0;font-size:13px;color:#334155;}
  .line.total{margin-top:8px;padding-top:10px;border-top:1px solid #e2e8f0;font-weight:700;color:#0f172a;}
  .num{font-variant-numeric:tabular-nums;}
  .net-bar{margin-top:18px;display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-radius:10px;background:#0f172a;color:#fff;}
  .net-bar span{font-size:12px;font-weight:700;letter-spacing:.06em;}
  .net-bar strong{font-size:24px;font-weight:700;}
  .sig-row{display:grid;grid-template-columns:1fr 1fr;gap:32px;margin-top:34px;font-size:12px;color:#64748b;}
  .sig-line{border-bottom:1px solid #94a3b8;height:28px;margin-bottom:6px;}
  .foot{margin-top:20px;font-size:11px;color:#94a3b8;text-align:center;}
  @media print{
    body{background:#fff;padding:0;}
    .slip{border:none;margin:0;max-width:none;border-radius:0;padding:16px;}
  }
</style>
</head>
<body>${pages}<script>window.addEventListener('load',()=>setTimeout(()=>window.print(),150));</script></body>
</html>`;
}

export function openPrintablePayslips(html: string): boolean {
  if (typeof document === "undefined") return false;
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return false;
  }
  doc.open();
  doc.write(html);
  doc.close();
  window.setTimeout(() => {
    iframe.remove();
  }, 60_000);
  return true;
}

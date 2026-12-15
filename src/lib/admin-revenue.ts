import { addCalendarDays, dateInTimeZone, DEFAULT_BUSINESS_TIMEZONE } from "@/lib/date-range";
import { formatPHP, formatUSD } from "@/lib/billing";

export type AdminDatePreset = "today" | "last7" | "last30" | "month" | "all" | "custom";

export type AdminDateRangeInput = {
  preset?: AdminDatePreset;
  startDate?: string;
  endDate?: string;
};

export type ResolvedAdminDateBounds = {
  preset: AdminDatePreset;
  startDate: string;
  endDate: string;
  fromIso: string;
  toIso: string;
  label: string;
};

export type AdminPaidPaymentRow = {
  id: string;
  dedupeKey: string;
  businessId: string;
  businessName: string;
  businessLifecycle: "active" | "deactivated";
  ownerName: string | null;
  ownerEmail: string | null;
  planSlug: string | null;
  planName: string;
  gateway: "PayPal" | "QR Ph" | "PayMongo" | "Manual GCash" | "Payment";
  paidAt: string;
  currency: "USD" | "PHP";
  exactPaidAmount: number;
  originalAmount: number;
  promoCode: string | null;
  promoDiscountType: "percentage" | "fixed" | null;
  promoDiscountValue: number | null;
  promoDiscountAmount: number;
  promoRuleLabel: string | null;
  reference: string | null;
  testMode: boolean;
};

export type AdminRevenueSummary = {
  preset: AdminDatePreset;
  startDate: string;
  endDate: string;
  label: string;
  fxRate: number;
  usdTotal: number;
  phpTotal: number;
  combinedPhpEquivalent: number;
  paidPaymentsCount: number;
  payingShopsCount: number;
  promoRedemptionCount: number;
  totalDiscountUsd: number;
  totalDiscountPhp: number;
};

export type AdminSubscriptionRow = {
  id: string;
  business_id: string;
  business_name: string;
  business_lifecycle: "active" | "deactivated";
  owner_name: string | null;
  owner_email: string | null;
  plan_id: string;
  plan_slug: string | null;
  plan_name: string;
  plan_price: number;
  plan_currency: string;
  status: string;
  is_paid_subscriber: boolean;
  payment_count: number;
  lifetime_usd_paid: number;
  lifetime_php_paid: number;
  last_payment_at: string | null;
  last_paid_amount: number | null;
  last_paid_currency: "USD" | "PHP" | null;
  last_original_amount: number | null;
  last_gateway: string | null;
  last_promo_code: string | null;
  last_promo_discount_amount: number | null;
  last_promo_rule_label: string | null;
  trial_ends_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  created_at: string | null;
};

export const ADMIN_DATE_PRESETS: Array<{ id: Exclude<AdminDatePreset, "custom">; label: string }> =
  [
    { id: "today", label: "Today" },
    { id: "last7", label: "Last 7 days" },
    { id: "last30", label: "Last 30 days" },
    { id: "month", label: "This month" },
    { id: "all", label: "All time" },
  ];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoCalendarDate(value: string | null | undefined): value is string {
  if (!value || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d;
}

export function getAdminTodayDate(now: Date = new Date()): string {
  return dateInTimeZone(now, DEFAULT_BUSINESS_TIMEZONE);
}

export function getDefaultAdminDateSelection(now: Date = new Date()): {
  preset: AdminDatePreset;
  startDate: string;
  endDate: string;
} {
  const today = getAdminTodayDate(now);
  return {
    preset: "today",
    startDate: today,
    endDate: today,
  };
}

function formatRangeShortDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

export function resolveAdminDateBounds(
  input: AdminDateRangeInput = {},
  options: { now?: Date; earliestDate?: string } = {},
): ResolvedAdminDateBounds {
  const now = options.now ?? new Date();
  const today = getAdminTodayDate(now);
  const earliest = isValidIsoCalendarDate(options.earliestDate)
    ? options.earliestDate
    : "2020-01-01";
  const preset: AdminDatePreset =
    input.preset ?? (input.startDate || input.endDate ? "custom" : "today");

  let startDate = today;
  let endDate = today;

  if (preset === "today") {
    startDate = today;
    endDate = today;
  } else if (preset === "last7") {
    startDate = addCalendarDays(today, -6);
    endDate = today;
  } else if (preset === "last30") {
    startDate = addCalendarDays(today, -29);
    endDate = today;
  } else if (preset === "month") {
    startDate = `${today.slice(0, 7)}-01`;
    endDate = today;
  } else if (preset === "all") {
    startDate = earliest;
    endDate = today;
  } else {
    const rawStart = isValidIsoCalendarDate(input.startDate) ? input.startDate : today;
    const rawEnd = isValidIsoCalendarDate(input.endDate) ? input.endDate : rawStart;
    if (rawStart <= rawEnd) {
      startDate = rawStart;
      endDate = rawEnd;
    } else {
      startDate = rawEnd;
      endDate = rawStart;
    }
  }

  // Day boundaries anchored to Asia/Manila (+08:00) so Today's revenue matches business local day.
  const fromIso = new Date(`${startDate}T00:00:00.000+08:00`).toISOString();
  const toIso = new Date(`${endDate}T23:59:59.999+08:00`).toISOString();

  let label = "Today";
  if (preset === "last7") label = "Last 7 days";
  else if (preset === "last30") label = "Last 30 days";
  else if (preset === "month") label = "This month";
  else if (preset === "all") label = "All time";
  else if (startDate === today && endDate === today) label = "Today";
  else if (startDate === endDate) label = formatRangeShortDate(startDate);
  else label = `${formatRangeShortDate(startDate)} – ${formatRangeShortDate(endDate)}`;

  return {
    preset,
    startDate,
    endDate,
    fromIso,
    toIso,
    label,
  };
}

export function formatAdminExactMoney(amount: number, currency: "USD" | "PHP"): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currency === "USD") {
    return formatUSD(safe, { decimals: safe % 1 !== 0 || (safe > 0 && safe < 1) });
  }
  return formatPHP(safe);
}

export function formatAdminPromoRule(
  discountType: "percentage" | "fixed" | null | undefined,
  discountValue: number | null | undefined,
): string | null {
  if (!discountType || discountValue == null || !Number.isFinite(Number(discountValue))) {
    return null;
  }
  const val = Number(discountValue);
  if (val <= 0) return null;
  if (discountType === "percentage") {
    const pctText = Number.isInteger(val) ? String(val) : String(Math.round(val * 100) / 100);
    return `${pctText}% off`;
  }
  return `${formatPHP(val)} off`;
}

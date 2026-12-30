/**
 * Affiliate / referral + promo-code domain model (pure, client-safe).
 *
 * V1 rules:
 * - One level only: Affiliate Partner -> referred business -> subscription -> commission.
 * - Commission is earned on NET COLLECTED revenue (after any promo discount),
 *   and only once a payment is actually collected — never on a trial signup.
 * - Every commission movement is a ledger entry (earning / reversal / adjustment).
 */

export type PartnerStatus = "active" | "suspended" | "revoked";
export type ApplicationStatus = "pending" | "approved" | "rejected";
export type CommissionDuration = "lifetime" | "12_months" | "6_months" | "first_payment";
export type CommissionStatus = "pending" | "approved" | "reversed" | "paid" | "cancelled";
export type CommissionEntryType = "earning" | "reversal" | "adjustment";
export type PayoutStatus = "pending" | "processing" | "paid" | "failed" | "cancelled";
export type ReferralStatus =
  "clicked" | "signed_up" | "trialing" | "paid" | "active" | "past_due" | "cancelled";
export type DiscountType = "percentage" | "fixed";
export type PromoDuration = "first_payment" | "forever" | "12_months" | "6_months" | "3_months";

export const COMMISSION_DURATIONS: { value: CommissionDuration; label: string }[] = [
  { value: "lifetime", label: "Lifetime (every renewal)" },
  { value: "12_months", label: "First 12 months" },
  { value: "6_months", label: "First 6 months" },
  { value: "first_payment", label: "First payment only" },
];

export const PROMO_DURATIONS: { value: PromoDuration; label: string }[] = [
  { value: "first_payment", label: "First payment only" },
  { value: "3_months", label: "First 3 months" },
  { value: "6_months", label: "First 6 months" },
  { value: "12_months", label: "First 12 months" },
  { value: "forever", label: "Forever" },
];

export const REFERRAL_STATUS_LABEL: Record<ReferralStatus, string> = {
  clicked: "Clicked",
  signed_up: "Signed up",
  trialing: "Trial",
  paid: "Paid",
  active: "Active",
  past_due: "Past due",
  cancelled: "Cancelled",
};

export const COMMISSION_STATUS_LABEL: Record<CommissionStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  reversed: "Reversed",
  paid: "Paid",
  cancelled: "Cancelled",
};

export const STATUS_TONE: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  active: "default",
  paid: "default",
  approved: "default",
  pending: "secondary",
  processing: "secondary",
  trialing: "secondary",
  signed_up: "outline",
  clicked: "outline",
  reversed: "destructive",
  past_due: "destructive",
  failed: "destructive",
  cancelled: "outline",
  suspended: "destructive",
  revoked: "destructive",
  rejected: "destructive",
};

/** Number of billing cycles a duration covers. `null` = unlimited. */
export function durationCycles(duration: CommissionDuration): number | null {
  switch (duration) {
    case "lifetime":
      return null;
    case "12_months":
      return 12;
    case "6_months":
      return 6;
    case "first_payment":
      return 1;
  }
}

export function promoDurationCycles(duration: PromoDuration): number | null {
  switch (duration) {
    case "forever":
      return null;
    case "12_months":
      return 12;
    case "6_months":
      return 6;
    case "3_months":
      return 3;
    case "first_payment":
      return 1;
  }
}

export const MIN_SUBSCRIPTION_PAYABLE_PHP = 1;
export const MIN_SUBSCRIPTION_PAYABLE_USD = 0.01;

export function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Discount is clamped so a promo can never produce a negative total, and when
 * `minFinalAmount` is supplied (e.g., ₱1.00 PayMongo checkout floor), clamps
 * the final payable total to at least that floor when base > minFinalAmount.
 */
export function computeDiscount(
  amount: number,
  type: DiscountType,
  value: number,
  opts?: { minFinalAmount?: number },
): { discount: number; final: number; minimumApplied: boolean } {
  const base = Math.max(0, Number(amount) || 0);
  const minFinal =
    base > 0 && opts?.minFinalAmount != null ? Math.min(base, Math.max(0, opts.minFinalAmount)) : 0;
  const raw =
    type === "percentage"
      ? (base * Math.max(0, Number(value) || 0)) / 100
      : Math.max(0, Number(value) || 0);
  const unclampedFinal = round2(Math.max(0, base - raw));
  // Full 100% (or >= base) promos settle at ₱0 / $0 (free instant activation);
  // keep the gateway minimum floor only for tiny positive partial remainders.
  const minimumApplied = minFinal > 0 && unclampedFinal > 0 && unclampedFinal < minFinal;
  const final = minimumApplied ? round2(minFinal) : unclampedFinal;
  const discount = round2(Math.max(0, base - final));
  return { discount, final, minimumApplied };
}

/**
 * Computes the discounted USD total for USD checkouts (e.g. PayPal).
 * Percentage promos apply directly to the USD total; fixed-amount promos
 * (authored in PHP) convert to USD via the active FX rate, clamped to a $0.01 floor.
 */
export function computeUsdPromoDiscount(opts: {
  usdAmount: number;
  discountType: DiscountType;
  discountValue: number;
  fxRate: number;
  minFinalUsd?: number;
}): {
  originalUsd: number;
  discountUsd: number;
  finalUsd: number;
  minimumApplied: boolean;
} {
  const baseUsd = round2(Math.max(0, Number(opts.usdAmount) || 0));
  const minFinalUsd = opts.minFinalUsd ?? MIN_SUBSCRIPTION_PAYABLE_USD;
  if (opts.discountType === "percentage") {
    const res = computeDiscount(baseUsd, "percentage", opts.discountValue, {
      minFinalAmount: minFinalUsd,
    });
    return {
      originalUsd: baseUsd,
      discountUsd: res.discount,
      finalUsd: res.final,
      minimumApplied: res.minimumApplied,
    };
  }
  const safeRate = Number.isFinite(opts.fxRate) && opts.fxRate > 0 ? opts.fxRate : 0;
  const fixedUsd =
    safeRate > 0 ? round2(Math.max(0, Number(opts.discountValue) || 0) / safeRate) : 0;
  const res = computeDiscount(baseUsd, "fixed", fixedUsd, {
    minFinalAmount: minFinalUsd,
  });
  return {
    originalUsd: baseUsd,
    discountUsd: res.discount,
    finalUsd: res.final,
    minimumApplied: res.minimumApplied,
  };
}

/**
 * Checks whether a promo's `applicable_plans` list allows the target plan slug.
 * Empty arrays mean "all terms". Legacy rows scoped only to retired `pro`/`business`
 * tiers remain compatible with `all_access_*` slugs until migrated in SQL.
 */
export function isPromoEligibleForPlan(
  applicablePlans: string[] | null | undefined,
  planSlug: string,
): boolean {
  const plans = Array.isArray(applicablePlans) ? applicablePlans.filter(Boolean) : [];
  if (plans.length === 0) return true;
  if (plans.includes(planSlug)) return true;
  const isLegacyOnly =
    plans.some((p) => p === "pro" || p === "business") &&
    !plans.some((p) => p.startsWith("all_access_"));
  return isLegacyOnly && planSlug.startsWith("all_access_");
}

/** Commission on net collected revenue. */
export function computeCommission(netAmount: number, rate: number) {
  return round2((Math.max(0, netAmount) * Math.max(0, rate)) / 100);
}

/** Explicit partner vs. platform split breakdown for a net collected payment. */
export function computeCommissionSplit(netAmount: number, rate: number) {
  const safeNet = round2(Number(netAmount) || 0);
  const safeRate = Math.max(0, Math.min(100, Number(rate) || 0));
  const partnerShare =
    safeNet >= 0
      ? computeCommission(safeNet, safeRate)
      : -computeCommission(Math.abs(safeNet), safeRate);
  const platformShare = round2(safeNet - partnerShare);
  return {
    netAmount: safeNet,
    partnerRate: safeRate,
    platformRate: round2(100 - safeRate),
    partnerShare,
    platformShare,
  };
}

/** Is a partner still eligible for a commission on cycle `periodIndex` (1-based)? */
export function isCycleEligible(duration: CommissionDuration, periodIndex: number) {
  const cycles = durationCycles(duration);
  return cycles === null || periodIndex <= cycles;
}

export { buildPartnerReferralUrlFromParts as partnerReferralUrl } from "@/lib/affiliate-slug";

/** Legacy code-based referral URL, e.g. https://daraven.com/r/AB12CD34 */
export function referralUrl(origin: string, code: string) {
  return `${origin.replace(/\/$/, "")}/r/${code}`;
}

export type PromoValidationError =
  | "not_found"
  | "inactive"
  | "not_started"
  | "expired"
  | "plan_not_eligible"
  | "limit_reached"
  | "business_limit_reached"
  | "below_minimum";

export const PROMO_ERROR_MESSAGE: Record<PromoValidationError, string> = {
  not_found: "That promo code doesn't exist.",
  inactive: "That promo code is no longer active.",
  not_started: "That promo code isn't active yet.",
  expired: "That promo code has expired.",
  plan_not_eligible: "That promo code can't be used on this plan.",
  limit_reached: "That promo code has reached its usage limit.",
  business_limit_reached: "You've already used this promo code.",
  below_minimum: "Your plan amount is below this code's minimum.",
};

/* ------------------------------------------- multi-currency ledger helpers */

export type CommissionCurrency = "PHP" | "USD";

export type CurrencyBucket = {
  php: number;
  usd: number;
  phpEquivalent: number;
};

export type CommissionLedgerBreakdown = {
  usdToPhpRate: number;
  lifetime: CurrencyBucket;
  unpaid: CurrencyBucket;
  unbatched: CurrencyBucket;
  paid: CurrencyBucket;
  reversed: CurrencyBucket;
  thisMonth: CurrencyBucket;
  attributedRevenue: CurrencyBucket;
  platformRetained: CurrencyBucket;
};

export function normalizeCommissionCurrency(raw: unknown): CommissionCurrency {
  const code = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return code === "USD" ? "USD" : "PHP";
}

export function toPhpEquivalent(amount: number, currency: unknown, usdToPhpRate: number): number {
  const numeric = Number(amount) || 0;
  const safeRate = Number.isFinite(usdToPhpRate) && usdToPhpRate > 0 ? usdToPhpRate : 58;
  return normalizeCommissionCurrency(currency) === "USD"
    ? round2(numeric * safeRate)
    : round2(numeric);
}

export function formatCommissionMoney(
  amount: number,
  currency: unknown,
  opts?: { decimals?: boolean },
): string {
  const code = normalizeCommissionCurrency(currency);
  const value = Number(amount) || 0;
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  const decimals = opts?.decimals ?? (code === "USD" || !Number.isInteger(round2(abs)));
  if (code === "USD") {
    return `${sign}$${abs.toLocaleString("en-US", {
      minimumFractionDigits: decimals ? 2 : 0,
      maximumFractionDigits: decimals ? 2 : 0,
    })}`;
  }
  return `${sign}₱${abs.toLocaleString("en-PH", {
    minimumFractionDigits: decimals ? 2 : 0,
    maximumFractionDigits: decimals ? 2 : 0,
  })}`;
}

export function formatCurrencyBucket(
  bucket: CurrencyBucket,
  opts?: { roundedPhp?: boolean; includeEquivOnPurePhp?: boolean },
): { primary: string; detail: string | null } {
  const php = round2(bucket.php);
  const usd = round2(bucket.usd);
  const equiv = round2(bucket.phpEquivalent);
  const equivLabel = opts?.roundedPhp
    ? `₱${Math.round(equiv).toLocaleString("en-PH")}`
    : formatCommissionMoney(equiv, "PHP");

  if (Math.abs(usd) > 0 && Math.abs(php) > 0) {
    return {
      primary: equivLabel,
      detail: `${formatCommissionMoney(usd, "USD", { decimals: true })} + ${formatCommissionMoney(php, "PHP")}`,
    };
  }
  if (Math.abs(usd) > 0) {
    return {
      primary: formatCommissionMoney(usd, "USD", { decimals: true }),
      detail: `≈ ${equivLabel}`,
    };
  }
  return {
    primary: equivLabel,
    detail: opts?.includeEquivOnPurePhp ? "PHP native" : null,
  };
}

function emptyBucket(): CurrencyBucket {
  return { php: 0, usd: 0, phpEquivalent: 0 };
}

function addToBucket(
  bucket: CurrencyBucket,
  amount: number,
  currency: unknown,
  usdToPhpRate: number,
) {
  const numeric = Number(amount) || 0;
  const code = normalizeCommissionCurrency(currency);
  if (code === "USD") {
    bucket.usd = round2(bucket.usd + numeric);
  } else {
    bucket.php = round2(bucket.php + numeric);
  }
  bucket.phpEquivalent = round2(bucket.php + bucket.usd * usdToPhpRate);
}

export function summariseCommissionsByCurrency(
  rows: Array<{
    commission_amount?: number | string | null;
    net_amount?: number | string | null;
    currency?: string | null;
    status?: string | null;
    entry_type?: string | null;
    payout_id?: string | null;
    created_at?: string | null;
  }>,
  usdToPhpRate = 58,
  opts?: { now?: Date },
): CommissionLedgerBreakdown {
  const safeRate = Number.isFinite(usdToPhpRate) && usdToPhpRate > 0 ? usdToPhpRate : 58;
  const lifetime = emptyBucket();
  const unpaid = emptyBucket();
  const unbatched = emptyBucket();
  const paid = emptyBucket();
  const reversed = emptyBucket();
  const thisMonth = emptyBucket();
  const attributedRevenue = emptyBucket();
  const platformRetained = emptyBucket();

  const now = opts?.now ?? new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  for (const row of rows) {
    const status = String(row.status ?? "pending").toLowerCase();
    if (status === "cancelled") continue;

    const currency = normalizeCommissionCurrency(row.currency);
    const commission = Number(row.commission_amount ?? 0);
    const net = Number(row.net_amount ?? 0);
    const platformShare = round2(net - commission);
    const entryType = String(row.entry_type ?? "earning").toLowerCase();

    addToBucket(lifetime, commission, currency, safeRate);
    addToBucket(attributedRevenue, net, currency, safeRate);
    addToBucket(platformRetained, platformShare, currency, safeRate);

    if (row.created_at && new Date(row.created_at) >= monthStart) {
      addToBucket(thisMonth, commission, currency, safeRate);
    }

    if (status === "paid") {
      addToBucket(paid, commission, currency, safeRate);
    } else if (status === "reversed") {
      if (entryType === "reversal") {
        addToBucket(reversed, Math.abs(commission), currency, safeRate);
      }
    } else if (status === "pending" || status === "approved") {
      addToBucket(unpaid, commission, currency, safeRate);
      if (!row.payout_id) {
        addToBucket(unbatched, commission, currency, safeRate);
      }
    }
  }

  return {
    usdToPhpRate: safeRate,
    lifetime,
    unpaid,
    unbatched,
    paid,
    reversed,
    thisMonth,
    attributedRevenue,
    platformRetained,
  };
}

/* ------------------------------------------- structured bank payout details */

export const PAYOUT_METHODS = ["GCash", "Maya", "Bank transfer"] as const;

export const COMMON_PH_BANKS = [
  "BPI",
  "BDO Unibank",
  "UnionBank",
  "Metrobank",
  "LandBank",
  "Security Bank",
  "RCBC",
  "PNB",
  "Chinabank",
  "GoTyme Bank",
  "SeaBank",
  "CIMB Bank",
] as const;

export type PartnerBankDetails = {
  method: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
};

function cleanDetailText(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

export function extractPartnerBankDetails(partner: {
  payout_method?: unknown;
  payout_details?: unknown;
  display_name?: unknown;
}): PartnerBankDetails {
  const details =
    partner?.payout_details && typeof partner.payout_details === "object"
      ? (partner.payout_details as Record<string, unknown>)
      : {};
  const method = cleanDetailText(partner?.payout_method) || cleanDetailText(details["method"]);
  const rawBank = cleanDetailText(details["bank_name"]) || cleanDetailText(details["bankName"]);
  const bankName = rawBank || (method && method.toLowerCase() !== "bank transfer" ? method : "");
  const accountName =
    cleanDetailText(details["account_name"]) ||
    cleanDetailText(details["accountName"]) ||
    cleanDetailText(details["holder_name"]);
  const accountNumber =
    cleanDetailText(details["account_number"]) || cleanDetailText(details["accountNumber"]);
  return {
    method,
    bankName,
    accountName,
    accountNumber,
  };
}

export function hasCompletePartnerBankDetails(details: PartnerBankDetails): boolean {
  if (!details.method.trim() || !details.accountNumber.trim() || !details.accountName.trim()) {
    return false;
  }
  if (details.method.trim().toLowerCase() === "bank transfer" && !details.bankName.trim()) {
    return false;
  }
  return true;
}

export function formatPartnerBankSummary(details: PartnerBankDetails): string {
  if (!details.method && !details.accountNumber && !details.bankName && !details.accountName) {
    return "No payout bank details on file";
  }
  const methodLabel =
    details.method.toLowerCase() === "bank transfer" && details.bankName
      ? `Bank transfer (${details.bankName})`
      : details.bankName &&
          details.method &&
          details.bankName.toLowerCase() !== details.method.toLowerCase()
        ? `${details.method} (${details.bankName})`
        : details.method || details.bankName || "Payout";
  const parts = [methodLabel];
  if (details.accountName) parts.push(details.accountName);
  if (details.accountNumber) parts.push(details.accountNumber);
  return parts.join(" · ");
}

/**
 * Merges bank/e-wallet details into `payout_details` while strictly preserving
 * non-bank metadata such as `referral_slug`.
 */
export function sanitizePartnerPayoutDetailsForSave(
  existingDetails: Record<string, unknown> | null | undefined,
  incoming: {
    method?: string | null;
    bankName?: string | null;
    accountName?: string | null;
    accountNumber?: string | null;
  },
): Record<string, unknown> {
  const next: Record<string, unknown> = {
    ...(existingDetails && typeof existingDetails === "object" ? existingDetails : {}),
  };
  delete next["bankName"];
  delete next["accountName"];
  delete next["accountNumber"];
  delete next["holder_name"];

  const method = cleanDetailText(incoming.method);
  const rawBank = cleanDetailText(incoming.bankName);
  const resolvedBank =
    rawBank || (method && method.toLowerCase() !== "bank transfer" ? method : "");
  const accountName = cleanDetailText(incoming.accountName);
  const accountNumber = cleanDetailText(incoming.accountNumber);

  if (resolvedBank) next["bank_name"] = resolvedBank;
  else delete next["bank_name"];

  if (accountName) next["account_name"] = accountName;
  else delete next["account_name"];

  if (accountNumber) next["account_number"] = accountNumber;
  else delete next["account_number"];

  return next;
}

/* ------------------------------------------- defaults & payout schedule */

export const DEFAULT_COMMISSION_RATE = 20;
export const DEFAULT_COMMISSION_DURATION: CommissionDuration = "lifetime";
export const DEFAULT_MIN_PAYOUT_PHP = 500;

export type PayoutCadence = "monthly" | "semi_monthly" | "weekly" | "manual";

export const PAYOUT_CADENCES: { value: PayoutCadence; label: string; description: string }[] = [
  { value: "monthly", label: "Monthly", description: "Once a month on a fixed calendar day" },
  {
    value: "semi_monthly",
    label: "Twice a month (Semi-monthly)",
    description: "Two scheduled payout days every month (e.g. 15th & 30th)",
  },
  { value: "weekly", label: "Weekly", description: "Every week on a selected weekday" },
  {
    value: "manual",
    label: "On demand (Manual)",
    description: "Issued manually by platform admin",
  },
];

export const PAYOUT_WEEKDAYS: { value: number; label: string }[] = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
  { value: 0, label: "Sunday" },
];

export type AffiliatePayoutSchedule = {
  cadence: PayoutCadence;
  payoutDay: number;
  secondPayoutDay: number;
  weekday: number;
  minPayoutPhp: number;
  nextPayoutOverrideDate: string | null;
  scheduleNote: string | null;
};

export type AffiliateDefaultsConfig = {
  defaultCommissionRate: number;
  defaultCommissionDuration: CommissionDuration;
  payoutSchedule: AffiliatePayoutSchedule;
};

const VALID_CADENCES = new Set<PayoutCadence>(["monthly", "semi_monthly", "weekly", "manual"]);
const VALID_DURATIONS = new Set<CommissionDuration>([
  "lifetime",
  "12_months",
  "6_months",
  "first_payment",
]);

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Math.trunc(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function cleanIsoDate(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

export function parseAffiliateDefaultsConfig(
  raw?: Record<string, unknown> | null,
): AffiliateDefaultsConfig {
  const src = raw && typeof raw === "object" ? raw : {};
  const nested =
    src["payout_schedule"] && typeof src["payout_schedule"] === "object"
      ? (src["payout_schedule"] as Record<string, unknown>)
      : {};

  const rawRate = Number(src["default_commission_rate"] ?? DEFAULT_COMMISSION_RATE);
  const defaultCommissionRate = Number.isFinite(rawRate)
    ? Math.min(100, Math.max(0, round2(rawRate)))
    : DEFAULT_COMMISSION_RATE;

  const rawDuration = String(
    src["default_commission_duration"] ?? DEFAULT_COMMISSION_DURATION,
  ) as CommissionDuration;
  const defaultCommissionDuration = VALID_DURATIONS.has(rawDuration)
    ? rawDuration
    : DEFAULT_COMMISSION_DURATION;

  const rawCadence = String(
    src["payout_cadence"] ?? nested["cadence"] ?? "monthly",
  ) as PayoutCadence;
  const cadence = VALID_CADENCES.has(rawCadence) ? rawCadence : "monthly";

  const payoutDay = clampInt(src["payout_day"] ?? nested["payout_day"], 1, 31, 15);
  const secondPayoutDay = clampInt(
    src["second_payout_day"] ?? nested["second_payout_day"],
    1,
    31,
    30,
  );
  const weekday = clampInt(src["payout_weekday"] ?? nested["weekday"], 0, 6, 5);

  const rawMin = Number(
    src["min_payout_php"] ?? nested["min_payout_php"] ?? DEFAULT_MIN_PAYOUT_PHP,
  );
  const minPayoutPhp =
    Number.isFinite(rawMin) && rawMin >= 0 ? round2(rawMin) : DEFAULT_MIN_PAYOUT_PHP;

  const nextPayoutOverrideDate = cleanIsoDate(
    src["next_payout_override"] ?? nested["next_payout_override"],
  );
  const rawNote = src["payout_schedule_note"] ?? nested["schedule_note"];
  const scheduleNote =
    typeof rawNote === "string" && rawNote.trim() ? rawNote.trim().slice(0, 300) : null;

  return {
    defaultCommissionRate,
    defaultCommissionDuration,
    payoutSchedule: {
      cadence,
      payoutDay,
      secondPayoutDay,
      weekday,
      minPayoutPhp,
      nextPayoutOverrideDate,
      scheduleNote,
    },
  };
}

export function serializeAffiliateDefaultsConfig(
  config: AffiliateDefaultsConfig,
): Record<string, unknown> {
  return {
    default_commission_rate: config.defaultCommissionRate,
    default_commission_duration: config.defaultCommissionDuration,
    payout_cadence: config.payoutSchedule.cadence,
    payout_day: config.payoutSchedule.payoutDay,
    second_payout_day: config.payoutSchedule.secondPayoutDay,
    payout_weekday: config.payoutSchedule.weekday,
    min_payout_php: config.payoutSchedule.minPayoutPhp,
    next_payout_override: config.payoutSchedule.nextPayoutOverrideDate,
    payout_schedule_note: config.payoutSchedule.scheduleNote,
  };
}

function manilaTodayYmd(now = new Date()): string {
  const manilaMs = now.getTime() + 8 * 60 * 60 * 1000;
  return new Date(manilaMs).toISOString().slice(0, 10);
}

function daysInMonthUtc(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

function formatYmdUtc(year: number, monthIndex0: number, day: number): string {
  const m = String(monthIndex0 + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

export function computeNextPayoutDate(
  schedule: AffiliatePayoutSchedule,
  referenceYmd?: string,
): string | null {
  const todayYmd = cleanIsoDate(referenceYmd) ?? manilaTodayYmd();

  if (schedule.nextPayoutOverrideDate && schedule.nextPayoutOverrideDate >= todayYmd) {
    return schedule.nextPayoutOverrideDate;
  }
  if (schedule.cadence === "manual") {
    return null;
  }

  const [yStr, mStr, dStr] = todayYmd.split("-");
  const year = Number(yStr);
  const month0 = Number(mStr) - 1;
  const todayDay = Number(dStr);

  if (schedule.cadence === "weekly") {
    const todayDate = new Date(Date.UTC(year, month0, todayDay));
    const currentDow = todayDate.getUTCDay();
    const diff = (schedule.weekday - currentDow + 7) % 7;
    const nextDate = new Date(Date.UTC(year, month0, todayDay + diff));
    return nextDate.toISOString().slice(0, 10);
  }

  const candidateDays =
    schedule.cadence === "semi_monthly"
      ? Array.from(new Set([schedule.payoutDay, schedule.secondPayoutDay])).sort((a, b) => a - b)
      : [schedule.payoutDay];

  const maxThisMonth = daysInMonthUtc(year, month0);
  for (const target of candidateDays) {
    const clamped = Math.min(target, maxThisMonth);
    if (clamped >= todayDay) {
      return formatYmdUtc(year, month0, clamped);
    }
  }

  const nextMonthYear = month0 === 11 ? year + 1 : year;
  const nextMonth0 = (month0 + 1) % 12;
  const maxNextMonth = daysInMonthUtc(nextMonthYear, nextMonth0);
  return formatYmdUtc(nextMonthYear, nextMonth0, Math.min(candidateDays[0], maxNextMonth));
}

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export function formatScheduleDateLabel(ymd: string | null): string {
  if (!ymd) return "On demand";
  const parsed = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return ymd;
  return parsed.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatPayoutScheduleSummary(schedule: AffiliatePayoutSchedule): string {
  const minText = `Min ₱${Math.round(schedule.minPayoutPhp).toLocaleString("en-PH")}`;
  if (schedule.cadence === "manual") {
    return schedule.nextPayoutOverrideDate
      ? `Manual payout · Next batch ${formatScheduleDateLabel(schedule.nextPayoutOverrideDate)} · ${minText}`
      : `Manual payout schedule · ${minText}`;
  }
  if (schedule.cadence === "weekly") {
    const dayName = PAYOUT_WEEKDAYS.find((d) => d.value === schedule.weekday)?.label ?? "Friday";
    return `Weekly every ${dayName} · ${minText}`;
  }
  if (schedule.cadence === "semi_monthly") {
    const days = Array.from(new Set([schedule.payoutDay, schedule.secondPayoutDay])).sort(
      (a, b) => a - b,
    );
    const label = days.map((d) => ordinal(d)).join(" & ");
    return `Twice monthly (${label}) · ${minText}`;
  }
  return `Monthly on the ${ordinal(schedule.payoutDay)} · ${minText}`;
}

export function evaluatePayoutEligibility(opts: {
  unpaidPhpEquivalent: number;
  minPayoutPhp: number;
  bankComplete: boolean;
  partnerStatus: string;
}): {
  eligible: boolean;
  reason: "ok" | "inactive" | "missing_bank" | "below_minimum" | "zero_balance";
  shortfallPhp: number;
} {
  const balance = round2(opts.unpaidPhpEquivalent);
  const min = Math.max(0, round2(opts.minPayoutPhp));
  if (opts.partnerStatus !== "active") {
    return {
      eligible: false,
      reason: "inactive",
      shortfallPhp: Math.max(0, round2(min - balance)),
    };
  }
  if (balance <= 0) {
    return { eligible: false, reason: "zero_balance", shortfallPhp: min };
  }
  if (!opts.bankComplete) {
    return {
      eligible: false,
      reason: "missing_bank",
      shortfallPhp: Math.max(0, round2(min - balance)),
    };
  }
  if (balance < min) {
    return {
      eligible: false,
      reason: "below_minimum",
      shortfallPhp: round2(min - balance),
    };
  }
  return { eligible: true, reason: "ok", shortfallPhp: 0 };
}

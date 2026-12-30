/**
 * Subscription / entitlement model.
 *
 * ALL-ACCESS PER-BUSINESS MODEL ($20/month base across 7 prepaid/recurring terms)
 *   - 1 business per subscription (1 primary location per business)
 *   - 14-day All-Access free trial for every new business
 *   - Unlimited team members and products; all active ERP, POS, Commerce, Payroll & Tax modules
 *   - Plan prices authored in USD, converted to PHP at PayMongo / QR Ph checkout
 *
 * Role permissions answer "what may this *user* do".
 * Entitlements answer "does this *business* have the capability at all".
 * The two systems stay independent: a route is usable only when both allow it.
 */

export type SubscriptionStatus =
  "trialing" | "active" | "past_due" | "unpaid" | "cancelled" | "suspended" | "incomplete";

export const ALL_ACCESS_SLUGS = [
  "all_access_1m",
  "all_access_3m",
  "all_access_6m",
  "all_access_1y",
  "all_access_2y",
  "all_access_3y",
  "all_access_5y",
] as const;

export type AllAccessSlug = (typeof ALL_ACCESS_SLUGS)[number];
export type LegacyPlanSlug = "free" | "pro" | "business";
export type PlanSlug = AllAccessSlug | LegacyPlanSlug;

export const ALL_ACCESS_BASE_MONTHLY_USD = 20;
export const ALL_ACCESS_TRIAL_DAYS = 14;
export const DEFAULT_ALL_ACCESS_SLUG: AllAccessSlug = "all_access_1m";
export const DEFAULT_USD_TO_PHP_FALLBACK = 58;

export type AllAccessTermSpec = {
  slug: AllAccessSlug;
  name: string;
  label: string;
  shortLabel: string;
  months: number;
  discountPct: number;
  monthlyUsd: number;
  totalUsd: number;
  savingsUsd: number;
  billingInterval: string;
  sortOrder: number;
  trialDays: number;
  description: string;
};

export const ALL_ACCESS_TERMS: readonly AllAccessTermSpec[] = [
  {
    slug: "all_access_1m",
    name: "All-Access · 1 Month",
    label: "1 Month",
    shortLabel: "1 mo",
    months: 1,
    discountPct: 0,
    monthlyUsd: 20,
    totalUsd: 20,
    savingsUsd: 0,
    billingInterval: "1_month",
    sortOrder: 1,
    trialDays: ALL_ACCESS_TRIAL_DAYS,
    description:
      "1 business per subscription — POS, inventory, Commerce, payroll, and tax tools month-to-month.",
  },
  {
    slug: "all_access_3m",
    name: "All-Access · 3 Months",
    label: "3 Months",
    shortLabel: "3 mos",
    months: 3,
    discountPct: 0,
    monthlyUsd: 20,
    totalUsd: 60,
    savingsUsd: 0,
    billingInterval: "3_months",
    sortOrder: 2,
    trialDays: 0,
    description:
      "Quarterly All-Access pass for 1 business with every operational, Commerce, and tax module unlocked.",
  },
  {
    slug: "all_access_6m",
    name: "All-Access · 6 Months",
    label: "6 Months",
    shortLabel: "6 mos",
    months: 6,
    discountPct: 0,
    monthlyUsd: 20,
    totalUsd: 120,
    savingsUsd: 0,
    billingInterval: "6_months",
    sortOrder: 3,
    trialDays: 0,
    description:
      "Semi-annual All-Access pass covering 1 business with full POS, inventory, payroll, and tax compliance.",
  },
  {
    slug: "all_access_1y",
    name: "All-Access · 1 Year",
    label: "1 Year",
    shortLabel: "1 yr",
    months: 12,
    discountPct: 10,
    monthlyUsd: 18,
    totalUsd: 216,
    savingsUsd: 24,
    billingInterval: "1_year",
    sortOrder: 4,
    trialDays: 0,
    description:
      "Annual All-Access commitment for 1 business saving 10% ($24/yr) compared to monthly billing.",
  },
  {
    slug: "all_access_2y",
    name: "All-Access · 2 Years",
    label: "2 Years",
    shortLabel: "2 yrs",
    months: 24,
    discountPct: 10,
    monthlyUsd: 18,
    totalUsd: 432,
    savingsUsd: 48,
    billingInterval: "2_years",
    sortOrder: 5,
    trialDays: 0,
    description:
      "Two-year All-Access rate lock for 1 business saving $48 with every active module unlocked.",
  },
  {
    slug: "all_access_3y",
    name: "All-Access · 3 Years",
    label: "3 Years",
    shortLabel: "3 yrs",
    months: 36,
    discountPct: 15,
    monthlyUsd: 17,
    totalUsd: 612,
    savingsUsd: 108,
    billingInterval: "3_years",
    sortOrder: 6,
    trialDays: 0,
    description:
      "Three-year All-Access commitment for 1 business saving 15% ($108) with long-term rate lock.",
  },
  {
    slug: "all_access_5y",
    name: "All-Access · 5 Years",
    label: "5 Years",
    shortLabel: "5 yrs",
    months: 60,
    discountPct: 20,
    monthlyUsd: 16,
    totalUsd: 960,
    savingsUsd: 240,
    billingInterval: "5_years",
    sortOrder: 7,
    trialDays: 0,
    description:
      "Five-year All-Access best value for 1 business — 20% off ($16/mo effective) for long-term price protection.",
  },
] as const;

export const ALL_ACCESS_OTHER_TERMS: readonly AllAccessTermSpec[] = ALL_ACCESS_TERMS.filter(
  (t) => t.slug !== "all_access_1m",
);

export function formatAllAccessDropdownLabel(term: AllAccessTermSpec): string {
  const base = `${term.label} — ${formatUSD(term.totalUsd)} total · ${formatUSD(term.monthlyUsd)}/mo`;
  return term.discountPct > 0
    ? `${base} · Save ${term.discountPct}% (${formatUSD(term.savingsUsd)})`
    : `${base} · Standard rate`;
}

const TERM_BY_SLUG = new Map<string, AllAccessTermSpec>(ALL_ACCESS_TERMS.map((t) => [t.slug, t]));

export function isAllAccessSlug(slug: string | null | undefined): slug is AllAccessSlug {
  return typeof slug === "string" && TERM_BY_SLUG.has(slug);
}

export function termSpecForSlug(slug: string | null | undefined): AllAccessTermSpec | null {
  return typeof slug === "string" ? (TERM_BY_SLUG.get(slug) ?? null) : null;
}

export function termMonthsForPlan(
  planOrSlug:
    { slug?: string | null; billing_interval?: string | null } | string | null | undefined,
): number {
  if (!planOrSlug) return 1;
  const slug = typeof planOrSlug === "string" ? planOrSlug : planOrSlug.slug;
  const spec = termSpecForSlug(slug);
  if (spec) return spec.months;

  const interval =
    typeof planOrSlug === "object" && planOrSlug?.billing_interval
      ? planOrSlug.billing_interval.toLowerCase()
      : "";
  if (interval === "1_month" || interval === "month") return 1;
  if (interval === "3_months" || interval === "quarter") return 3;
  if (interval === "6_months") return 6;
  if (interval === "1_year" || interval === "year") return 12;
  if (interval === "2_years") return 24;
  if (interval === "3_years") return 36;
  if (interval === "5_years") return 60;
  return 1;
}

export function termLabelForPlan(
  planOrSlug:
    { slug?: string | null; billing_interval?: string | null } | string | null | undefined,
): string {
  const slug = typeof planOrSlug === "string" ? planOrSlug : planOrSlug?.slug;
  const spec = termSpecForSlug(slug);
  if (spec) return spec.label;
  const months = termMonthsForPlan(planOrSlug);
  if (months === 12) return "1 Year";
  if (months > 12 && months % 12 === 0) return `${months / 12} Years`;
  return months === 1 ? "1 Month" : `${months} Months`;
}

export type Plan = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  price: number;
  currency: string;
  billing_interval: string;
  trial_days: number;
  sort_order: number;
  paymongo_plan_id: string | null;
};

export type Entitlement = {
  plan_id: string;
  feature_key: string;
  enabled: boolean;
  limit_value: number | null;
};

export type Subscription = {
  id: string;
  business_id: string;
  plan_id: string;
  status: SubscriptionStatus;
  paymongo_subscription_id: string | null;
  start_date: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  trial_ends_at: string | null;
  cancel_at_period_end: boolean;
  cancelled_at: string | null;
  pending_plan_id: string | null;
  pending_plan_effective_at: string | null;
  payment_method_brand: string | null;
  payment_method_last4: string | null;
  test_mode: boolean;
};

/** Every capability the app can gate on (legacy keys retained for DB history). */
export const FEATURE_KEYS = [
  "dashboard",
  "products",
  "inventory",
  "customers",
  "suppliers",
  "sales",
  "expenses",
  "basic_reports",
  "purchase_orders",
  "bom",
  "invoices",
  "cash_flow",
  "ar_ap",
  "advanced_reports",
  "payroll",
  "analytics",
  "audit_logs",
  "advanced_inventory",
  "multi_warehouse",
  "multi_branch",
  "advanced_permissions",
  "consolidated_reports",
  "api_access",
  "priority_support",
  "commerce",
  "time_clock",
  "daily_close",
  "tax_compliance",
  "gmail_drafts",
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

/** Legacy feature keys retired from active All-Access plans (single-location model). */
export const RETIRED_FEATURE_KEYS: readonly FeatureKey[] = ["multi_warehouse"];

export const LIMIT_KEYS = [
  "max_businesses",
  "max_warehouses",
  "max_users",
  "max_products",
] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

/** Canonical All-Access quota limits: 1 business per subscription, 1 location per business, unlimited team & products. */
export const LIMIT_DEFAULT_VALUES: Record<LimitKey, number | null> = {
  max_businesses: 1,
  max_warehouses: 1,
  max_users: null,
  max_products: null,
};

export function formatLimitValue(key: LimitKey, value: number | null | undefined): string {
  if (value === null || value === undefined) return "Unlimited";
  if (key === "max_businesses" && value === 1) return "1 per subscription";
  if (key === "max_warehouses" && value === 1) return "1 per business";
  return String(value);
}

export const FEATURE_LABEL: Record<string, string> = {
  dashboard: "Dashboard & KPI overview",
  products: "Stock catalog, variants, units & bulk import",
  inventory: "Stock movements, FIFO/AVCO costing & wastage",
  customers: "Customers, promos, loyalty & gift cards",
  suppliers: "Suppliers & supplier returns",
  sales: "Offline PWA Point of Sale (IndexedDB sync)",
  expenses: "Expenses & operating spend",
  basic_reports: "Sales & daily summary reports",
  purchase_orders: "Purchase orders & cross-business Move Stock",
  bom: "Made-from recipes / BOM & add-on groups",
  invoices: "Invoices, quotations & sales returns",
  cash_flow: "Money summary & cash flow ledger",
  ar_ap: "Receivables (AR) & payables (AP) aging",
  advanced_reports: "Tax journals, RELIEF .DAT & accountant packs",
  payroll: "Employees, payslips & statutory payroll",
  analytics: "Analytics & business health score",
  audit_logs: "Append-only audit logs & backups",
  advanced_inventory: "Batch expiry, serial numbers & stock counts",
  multi_warehouse: "Multiple warehouses (retired)",
  multi_branch: "Separate business workspaces",
  advanced_permissions: "Role-based access & manager PIN approvals",
  consolidated_reports: "Consolidated reporting",
  api_access: "Barcode scanners, thermal printers & integrations",
  priority_support: "Support & frozen receipt email snapshots",
  commerce: "Sales Channels, Supplier Hub & Online Storefront",
  time_clock: "Time Clock (ID & barcode shift scanner)",
  daily_close: "Daily close, cash drawer, X/Z-Readings & E-Journal",
  tax_compliance: "Global tax packs (PH, SG, US, Generic) & EWT/CWT 2307",
  gmail_drafts: "Gmail OAuth & 1-click Draft in Gmail workflows",
  max_users: "Team members",
  max_businesses: "Businesses",
  max_products: "Products",
  max_warehouses: "Locations",
};

/** Structured active All-Access capabilities grouped by current Daraven workflow. */
export const ALL_ACCESS_CAPABILITY_GROUPS: readonly {
  title: string;
  subtitle?: string;
  items: readonly FeatureKey[];
}[] = [
  {
    title: "POS & Daily Sales",
    subtitle: "Dine-in tables, production overview, take-out, delivery & pick-up",
    items: ["dashboard", "sales", "invoices", "customers", "expenses", "basic_reports"],
  },
  {
    title: "Inventory & Supply Chain",
    subtitle: "Single-location balances with cross-business Move Stock",
    items: ["products", "inventory", "advanced_inventory", "bom", "suppliers", "purchase_orders"],
  },
  {
    title: "Commerce & Integrations",
    subtitle: "Marketplaces, dropshipping sourcing & your own storefront",
    items: ["commerce", "gmail_drafts", "api_access"],
  },
  {
    title: "Finance, Tax & Daily Close",
    subtitle: "PH BIR CAS, SG GST, US sales tax & generic VAT/GST presets",
    items: ["cash_flow", "ar_ap", "tax_compliance", "daily_close", "advanced_reports"],
  },
  {
    title: "People, Payroll & Controls",
    subtitle: "Database-enforced roles, seats, discounts & register lifecycles",
    items: [
      "payroll",
      "time_clock",
      "advanced_permissions",
      "analytics",
      "audit_logs",
      "priority_support",
    ],
  },
];

export const ACTIVE_CAPABILITY_COUNT: number = ALL_ACCESS_CAPABILITY_GROUPS.reduce(
  (total, group) => total + group.items.length,
  0,
);

/** Core subscription and operational rules shown on pricing and billing surfaces. */
export const SUBSCRIPTION_RULES: readonly { title: string; detail: string }[] = [
  {
    title: "1 business per subscription",
    detail:
      "Each active subscription covers one business workspace. Additional businesses need their own subscription.",
  },
  {
    title: "1 primary location per business",
    detail:
      "Each business runs one consolidated stock balance; move inventory between separate businesses with Move Stock.",
  },
  {
    title: "Unlimited team members & products",
    detail: "Add staff accounts, roles, registers, and SKUs with no per-user or per-register fees.",
  },
  {
    title: "14-day free trial, no card required",
    detail: "New businesses start with full All-Access entitlements for 14 days before paying.",
  },
  {
    title: "Read-only access on expiry",
    detail:
      "Historical records, exports, printing, and Billing stay open; creating or editing transactions pauses until renewed.",
  },
  {
    title: "Costing, tax & security rules",
    detail:
      "FIFO/AVCO costing locks while stock or open cost layers exist; seats, high discounts, returns, and register lifecycles are server-enforced.",
  },
  {
    title: "Checkout & regional promos",
    detail:
      "Pay in USD via PayPal or PHP via QR Ph (converted at checkout). Eligible Philippine businesses can also use the ₱1,000/yr manual GCash promo.",
  },
];

/** Which entitlement (if any) a route requires. Routes not listed are always available. */
export const ROUTE_FEATURE: Record<string, FeatureKey> = {
  "/purchase-orders": "purchase_orders",
  "/invoices": "invoices",
  "/cash-flow": "cash_flow",
  "/receivables": "ar_ap",
  "/payables": "ar_ap",
  "/ar-aging": "ar_ap",
  "/employees": "payroll",
  "/attendance": "payroll",
  "/payroll": "payroll",
  "/time-clock": "time_clock",
  "/daily-close": "daily_close",
  "/tax": "tax_compliance",
  "/commerce": "commerce",
  "/gmail": "gmail_drafts",
  "/analytics": "analytics",
  "/audit-logs": "audit_logs",
  "/batches": "advanced_inventory",
  "/serials": "advanced_inventory",
  "/variants": "advanced_inventory",
  "/stock-counts": "advanced_inventory",
};

export function routeFeature(pathname: string): FeatureKey | undefined {
  const clean = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  if (ROUTE_FEATURE[clean]) return ROUTE_FEATURE[clean];
  const base = Object.keys(ROUTE_FEATURE)
    .filter((r) => clean.startsWith(`${r}/`))
    .sort((a, b) => b.length - a.length)[0];
  return base ? ROUTE_FEATURE[base] : undefined;
}

/** Statuses where the business keeps the entitlements of its plan. */
export const ENTITLED_STATUSES: SubscriptionStatus[] = ["trialing", "active", "past_due"];

/** Statuses where new operational transactions are blocked (data is never removed). */
export const READ_ONLY_STATUSES: SubscriptionStatus[] = [
  "unpaid",
  "suspended",
  "cancelled",
  "incomplete",
];

export const STATUS_LABEL: Record<SubscriptionStatus, string> = {
  trialing: "All-Access trial",
  active: "Active",
  past_due: "Payment overdue",
  unpaid: "Unpaid",
  cancelled: "Cancelled",
  suspended: "Suspended",
  incomplete: "Inactive",
};

export const STATUS_TONE: Record<
  SubscriptionStatus,
  "default" | "secondary" | "destructive" | "outline"
> = {
  trialing: "secondary",
  active: "default",
  past_due: "destructive",
  unpaid: "destructive",
  cancelled: "outline",
  suspended: "destructive",
  incomplete: "outline",
};

export type BillingSnapshot = {
  plans: Plan[];
  entitlements: Entitlement[];
  subscription: Subscription | null;
};

export type ResolvedAccess = {
  status: SubscriptionStatus;
  /** True when the business currently holds an active trial or paid All-Access subscription. */
  hasActiveAccess: boolean;
  /** Plan the business pays for (or trials). */
  plan: Plan | null;
  /** Plan whose entitlements are actually being applied right now (null when unsubscribed/expired). */
  effectivePlan: Plan | null;
  trialDaysLeft: number | null;
  isTrialing: boolean;
  trialExpired: boolean;
  periodExpired: boolean;
  /** Expired trial, ended period, cancelled, unpaid, suspended, or missing -> view-only (writes blocked, data intact). */
  readOnly: boolean;
  pastDue: boolean;
  can: (key: FeatureKey) => boolean;
  limit: (key: LimitKey) => number | null;
  withinLimit: (key: LimitKey, current: number) => boolean;
};

function daysBetween(from: Date, to: Date) {
  return Math.ceil((to.getTime() - from.getTime()) / 86_400_000);
}

export function entitlementsFor(snapshot: BillingSnapshot, planId: string | undefined | null) {
  const map = new Map<string, Entitlement>();
  if (!planId) return map;
  for (const e of snapshot.entitlements) {
    if (e.plan_id === planId) map.set(e.feature_key, e);
  }
  return map;
}

export function planBySlug(plans: Plan[], slug: string) {
  return plans.find((p) => p.slug === slug) ?? null;
}

/**
 * Single source of truth for what a business may use right now.
 *
 * - trialing (within 14 days) / active / past_due (within term) -> the subscribed All-Access plan's entitlements.
 * - No subscription row, expired trial, ended fixed term, cancelled, unpaid, suspended, incomplete ->
 *   read-only mode: all business records, exports, printing, and Billing remain accessible while
 *   creating, editing, deleting, and processing transactions are disabled.
 */
export function resolveAccess(snapshot: BillingSnapshot, now: Date = new Date()): ResolvedAccess {
  const sub = snapshot.subscription;
  const plan = sub ? (snapshot.plans.find((p) => p.id === sub.plan_id) ?? null) : null;
  const status: SubscriptionStatus = sub?.status ?? "incomplete";

  const trialEnds = sub?.trial_ends_at ? new Date(sub.trial_ends_at) : null;
  const isTrialing =
    !!sub &&
    status === "trialing" &&
    !!trialEnds &&
    !Number.isNaN(trialEnds.getTime()) &&
    trialEnds > now;
  const trialExpired =
    !!sub &&
    status === "trialing" &&
    !!trialEnds &&
    !Number.isNaN(trialEnds.getTime()) &&
    trialEnds <= now;
  const trialDaysLeft = trialEnds && isTrialing ? Math.max(0, daysBetween(now, trialEnds)) : null;

  const periodEnds = sub?.current_period_end ? new Date(sub.current_period_end) : null;
  const periodExpired =
    !!sub &&
    status !== "trialing" &&
    !!periodEnds &&
    !Number.isNaN(periodEnds.getTime()) &&
    periodEnds <= now &&
    (Boolean(sub.cancel_at_period_end) || !sub.paymongo_subscription_id);

  const entitled = hasEntitledSubscriptionRow(sub, now);
  const effectivePlan = entitled ? plan : null;
  const effectivePlanId = entitled ? (plan?.id ?? sub?.plan_id ?? null) : null;
  const map = entitlementsFor(snapshot, effectivePlanId);

  const can = (key: FeatureKey) => (entitled ? (map.get(key)?.enabled ?? false) : false);
  const limit = (key: LimitKey) => {
    if (!entitled) return 0;
    const row = map.get(key);
    if (!row || !row.enabled) return 0;
    return row.limit_value ?? null; // null = unlimited
  };

  return {
    status,
    hasActiveAccess: entitled,
    plan,
    effectivePlan,
    trialDaysLeft,
    isTrialing,
    trialExpired,
    periodExpired,
    readOnly: !entitled,
    pastDue: !!sub && status === "past_due",
    can,
    limit,
    withinLimit: (key, current) => {
      const max = limit(key);
      return max === null ? true : current < max;
    },
  };
}

/** Local/offline fallback All-Access catalog matching the canonical 7-term schedule. */
export function buildPreviewAllAccessCatalog(): { plans: Plan[]; entitlements: Entitlement[] } {
  const plans: Plan[] = ALL_ACCESS_TERMS.map((term) => ({
    id: `preview-plan-${term.slug}`,
    name: term.name,
    slug: term.slug,
    description: term.description,
    price: term.totalUsd,
    currency: "USD",
    billing_interval: term.billingInterval,
    trial_days: term.trialDays,
    sort_order: term.sortOrder,
    paymongo_plan_id: null,
  }));

  const retiredSet = new Set<string>(RETIRED_FEATURE_KEYS);
  const entitlements: Entitlement[] = [];
  for (const plan of plans) {
    for (const key of FEATURE_KEYS) {
      entitlements.push({
        plan_id: plan.id,
        feature_key: key,
        enabled: !retiredSet.has(key),
        limit_value: null,
      });
    }
    for (const key of LIMIT_KEYS) {
      entitlements.push({
        plan_id: plan.id,
        feature_key: key,
        enabled: true,
        limit_value: LIMIT_DEFAULT_VALUES[key],
      });
    }
  }
  return { plans, entitlements };
}

export function convertUsdToPhp(usdAmount: number, rate: number): number {
  if (!Number.isFinite(usdAmount) || !Number.isFinite(rate) || rate <= 0) return 0;
  return Math.round(usdAmount * rate * 100) / 100;
}

export function resolvePlanPhpAmount(
  price: number | string,
  currency: string | null | undefined,
  rate: number,
): number {
  const numeric = Number(price ?? 0);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  if (String(currency ?? "").toUpperCase() === "PHP") {
    return Math.round(numeric * 100) / 100;
  }
  return convertUsdToPhp(numeric, rate);
}

export function resolvePlanUsdAmount(
  price: number | string,
  currency: string | null | undefined,
  rate: number,
): number {
  const numeric = Number(price ?? 0);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  if (String(currency ?? "").toUpperCase() === "USD") {
    return Math.round(numeric * 100) / 100;
  }
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  return Math.round((numeric / rate) * 100) / 100;
}

export function formatUSD(amount: number, opts?: { decimals?: boolean }) {
  const showDecimals = opts?.decimals ?? amount % 1 !== 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatPHP(amount: number) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatMoney(amount: number, currency = "USD") {
  if (currency.toUpperCase() === "USD") return formatUSD(amount);
  if (currency.toUpperCase() === "PHP") return formatPHP(amount);
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/**
 * PayMongo recurring plans have fixed provider-side pricing: there is no API
 * to charge a discounted amount for a subscription plan. Promo codes are
 * therefore validated and recorded, while one-time checkout sessions and QR Ph
 * checkouts apply promo discounts directly in PHP.
 */
export const PROVIDER_APPLIES_DISCOUNTS = false;

export const DISCOUNT_SETTLEMENT_NOTE = PROVIDER_APPLIES_DISCOUNTS
  ? "The payment provider will charge the discounted amount."
  : "PayMongo recurring plans bill at a fixed price, so recurring subscriptions record this discount as a credit while one-time PayMongo & QR Ph checkouts deduct it immediately.";

export type CheckoutPaymentMethod = "paypal" | "qrph" | "manual_gcash";

export const DEFAULT_CHECKOUT_PAYMENT_METHOD: CheckoutPaymentMethod = "paypal";

export function getCheckoutMethodHelperCopy(method: CheckoutPaymentMethod): string {
  if (method === "manual_gcash") {
    return "Philippines Early Adopter Promo: pay ₱1,000.00 via GCash QR and upload your receipt for 1 year of full All-Access.";
  }
  if (method === "qrph") {
    return "Scan the QR Ph code with GCash, Maya, or any participating Philippine bank or e-wallet app.";
  }
  return "Pay securely in USD using your PayPal balance, bank account, or debit/credit card.";
}

/**
 * Pure check on a raw subscription row (status + optional trial_ends_at / period end)
 * matching `resolveAccess` semantics for post-auth routing and write guards.
 */
export function hasEntitledSubscriptionRow(
  sub:
    | {
        status?: string | null;
        trial_ends_at?: string | null;
        current_period_end?: string | null;
        cancel_at_period_end?: boolean | null;
        paymongo_subscription_id?: string | null;
      }
    | null
    | undefined,
  now: Date = new Date(),
): boolean {
  if (!sub || !sub.status) return false;
  const status = sub.status as SubscriptionStatus;
  if (!ENTITLED_STATUSES.includes(status)) return false;
  if (status === "trialing" && sub.trial_ends_at) {
    const endsAt = new Date(sub.trial_ends_at);
    if (!Number.isNaN(endsAt.getTime()) && endsAt <= now) return false;
  }
  if (
    status !== "trialing" &&
    sub.current_period_end &&
    (Boolean(sub.cancel_at_period_end) || !sub.paymongo_subscription_id)
  ) {
    const periodEnds = new Date(sub.current_period_end);
    if (!Number.isNaN(periodEnds.getTime()) && periodEnds <= now) return false;
  }
  return true;
}

export const BILLING_ALLOWED_LOCKED_PATHS = ["/billing", "/upgrade", "/platform-billing"] as const;

export function isBillingRoutePath(pathname: string): boolean {
  const clean = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  return BILLING_ALLOWED_LOCKED_PATHS.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`),
  );
}

/**
 * Expired workspaces remain browsable in read-only mode rather than force-redirecting
 * users away from their data to Billing.
 */
export function shouldLockWorkspaceToBilling(_input: {
  businessId: string | null | undefined;
  loading: boolean;
  hasActiveAccess: boolean;
  pathname: string;
}): boolean {
  return false;
}

/**
 * True when an active business has finished loading its subscription and holds no
 * active trial or paid subscription — workspace enters read-only mode.
 */
export function isWorkspaceReadOnly(input: {
  businessId: string | null | undefined;
  loading: boolean;
  hasActiveAccess: boolean;
  error?: unknown;
}): boolean {
  if (!input.businessId || input.loading || input.error) return false;
  return !input.hasActiveAccess;
}

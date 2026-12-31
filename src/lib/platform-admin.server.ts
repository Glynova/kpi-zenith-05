/* eslint-disable @typescript-eslint/no-explicit-any */
import { readServerEnv } from "@/lib/env";
import { round2 } from "@/lib/affiliate";
import {
  formatAdminPromoRule,
  resolveAdminDateBounds,
  type AdminDateRangeInput,
  type AdminPaidPaymentRow,
  type AdminRevenueSummary,
  type AdminSubscriptionRow,
} from "@/lib/admin-revenue";
import { DEFAULT_USD_TO_PHP_FALLBACK, termLabelForPlan } from "@/lib/billing";
import { DEFAULT_SETTINGS, defaultsForType } from "@/lib/business-config";
import { getAdminDemoRequestCounts } from "@/lib/demo-requests.server";
import { getUsdToPhpRateInfo } from "@/lib/fx.server";
import {
  getAdminPendingManualPaymentCount,
  listManualPaymentsForAdmin,
} from "@/lib/manual-payments.server";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { ensureTrialSubscription, performServerShopSetup } from "@/lib/setup.server";
import type { CountryCode, TaxStatus } from "@/lib/tax/types";

type AdminClient = any;

export type BusinessLifecycleStatus = "active" | "deactivated";

export interface AdminUserSetupInput {
  mode: "full" | "starter";
  targetUserId: string;
  existingBusinessId?: string | null;
  shopName: string;
  dbType: string;
  country?: string;
  countryName?: string;
  packCountryCode?: CountryCode;
  taxStatus?: TaxStatus;
  currencyCode?: string;
  timezone?: string;
  city?: string;
  multiShop?: boolean;
}

export interface TransferOwnershipInput {
  businessId: string;
  newOwnerUserId: string;
  previousOwnerAction?: "demote" | "remove";
  previousOwnerUserId?: string;
}

export interface BlockingOwnedBusiness {
  id: string;
  name: string;
  members: number;
  status: string;
}

export interface UserDeletionInspection {
  user: {
    id: string;
    email: string | null;
    fullName: string | null;
  };
  isSelf: boolean;
  isActivePlatformAdmin: boolean;
  canDelete: boolean;
  blockingBusinesses: BlockingOwnedBusiness[];
  memberships: Array<{
    businessId: string;
    businessName: string;
    role: string;
    status: string;
    businessLifecycle: BusinessLifecycleStatus;
  }>;
  transferCandidates: Array<{
    id: string;
    email: string | null;
    fullName: string | null;
  }>;
}

function getCanonicalAppUrl(): string {
  return (
    readServerEnv("APP_URL") ||
    readServerEnv("VITE_PUBLIC_APP_URL") ||
    "https://daraven.com"
  ).replace(/\/$/, "");
}

function isMissingBusinessesLifecycleColumnError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const message = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    ((message.includes("does not exist") || message.includes("schema cache")) &&
      (message.includes("status") ||
        message.includes("deactivated_at") ||
        message.includes("deactivated_by")))
  );
}

function isMissingRelationOrColumnError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const message = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (
    code === "42P01" ||
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    message.includes("does not exist") ||
    message.includes("schema cache")
  );
}

export function resolveBusinessLifecycleStatus(
  businessRow: Record<string, any> | null | undefined,
  settingsExtra?: Record<string, any> | null,
): BusinessLifecycleStatus {
  if (businessRow?.status === "deactivated" || settingsExtra?.deactivation_snapshot) {
    return "deactivated";
  }
  return "active";
}

async function resolveProfileOrAuthUser(admin: AdminClient, userId: string) {
  const { data: profile, error: profErr } = await admin
    .from("profiles")
    .select("id, email, full_name")
    .eq("id", userId)
    .maybeSingle();
  if (profErr) throw new Error(profErr.message);
  if (profile?.id) {
    return {
      id: String(profile.id),
      email: (profile.email as string | null) ?? null,
      fullName: (profile.full_name as string | null) ?? null,
    };
  }

  const getUserById = admin.auth?.admin?.getUserById;
  if (typeof getUserById === "function") {
    const { data: authRes, error: authErr } = await getUserById.call(admin.auth.admin, userId);
    const authUser = authRes?.user;
    if (!authErr && authUser?.id) {
      const fullName =
        typeof authUser.user_metadata?.full_name === "string"
          ? authUser.user_metadata.full_name
          : null;
      try {
        await admin.from("profiles").upsert(
          {
            id: authUser.id,
            email: authUser.email ?? null,
            full_name: fullName,
          },
          { onConflict: "id", ignoreDuplicates: true },
        );
      } catch {
        // Non-fatal profile backfill
      }
      return {
        id: String(authUser.id),
        email: (authUser.email as string | null) ?? null,
        fullName,
      };
    }
  }

  return null;
}

async function safeAuditLog(
  admin: AdminClient,
  entry: {
    business_id?: string | null;
    user_id: string;
    action: string;
    entity_type: string;
    entity_id?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  if (!entry.business_id) return;
  try {
    await admin.from("audit_logs").insert({
      business_id: entry.business_id,
      user_id: entry.user_id,
      action: entry.action,
      entity_type: entry.entity_type,
      entity_id: entry.entity_id ?? null,
      metadata: entry.metadata ?? {},
    });
  } catch {
    // Audit write is best-effort and must not block admin operations if schema differs.
  }
}

async function safeAdminSelect<T = any>(
  promise: Promise<{ data: T[] | null; error: any }>,
): Promise<T[]> {
  try {
    const res = await promise;
    if (res.error) {
      if (isMissingRelationOrColumnError(res.error)) return [];
      throw new Error(res.error.message ?? "Database query failed.");
    }
    return (res.data ?? []) as T[];
  } catch (err) {
    if (isMissingRelationOrColumnError(err)) return [];
    throw err;
  }
}

async function safeAdminCount(
  promise: Promise<{ count: number | null; error: any }>,
): Promise<number> {
  try {
    const res = await promise;
    if (res.error) {
      if (isMissingRelationOrColumnError(res.error)) return 0;
      throw new Error(res.error.message ?? "Database count query failed.");
    }
    return Number(res.count ?? 0);
  } catch (err) {
    if (isMissingRelationOrColumnError(err)) return 0;
    throw err;
  }
}

function normalizeCurrency(raw: unknown): "USD" | "PHP" {
  return String(raw ?? "PHP")
    .trim()
    .toUpperCase() === "USD"
    ? "USD"
    : "PHP";
}

function parsePromoCodeFromDescription(desc: string | null | undefined): string | null {
  if (!desc) return null;
  const match = /\(Promo\s+([A-Za-z0-9_-]{2,40})\)/i.exec(desc);
  return match?.[1] ? match[1].toUpperCase() : null;
}

export type AdminRevenueDeps = {
  now?: Date;
  getFxRate?: () => Promise<{ rate: number }>;
};

export async function resolveAdminPaidRevenueLedger(
  admin: AdminClient,
  dateInput: AdminDateRangeInput = {},
  deps: AdminRevenueDeps = {},
) {
  const bounds = resolveAdminDateBounds(dateInput, { now: deps.now });

  const [
    businesses,
    settingsRows,
    members,
    profiles,
    subs,
    plans,
    checkouts,
    invoices,
    payments,
    redemptions,
    promoCodes,
    fxInfo,
  ] = await Promise.all([
    safeAdminSelect(admin.from("businesses").select("*").limit(2000)),
    safeAdminSelect(admin.from("business_settings").select("business_id, extra").limit(2000)),
    safeAdminSelect(admin.from("user_businesses").select("business_id, user_id, role, status")),
    safeAdminSelect(admin.from("profiles").select("id, full_name, email")),
    safeAdminSelect(
      admin.from("subscriptions").select("*").order("created_at", { ascending: false }),
    ),
    safeAdminSelect(admin.from("subscription_plans").select("*").order("sort_order")),
    safeAdminSelect(
      admin
        .from("billing_checkouts")
        .select("*")
        .eq("status", "succeeded")
        .order("completed_at", { ascending: false })
        .limit(2000),
    ),
    safeAdminSelect(
      admin
        .from("billing_invoices")
        .select("*")
        .eq("status", "paid")
        .order("paid_at", { ascending: false })
        .limit(2000),
    ),
    safeAdminSelect(
      admin
        .from("subscription_payments")
        .select("*")
        .eq("status", "paid")
        .order("paid_at", { ascending: false })
        .limit(2000),
    ),
    safeAdminSelect(
      admin
        .from("promo_code_redemptions")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(2000),
    ),
    safeAdminSelect(
      admin
        .from("promo_codes")
        .select("id, code, discount_type, discount_value, duration, description"),
    ),
    (deps.getFxRate ?? getUsdToPhpRateInfo)().catch(() => ({
      rate: DEFAULT_USD_TO_PHP_FALLBACK,
    })),
  ]);

  const fxRate =
    Number.isFinite(Number(fxInfo?.rate)) && Number(fxInfo?.rate) > 0
      ? Number(fxInfo.rate)
      : DEFAULT_USD_TO_PHP_FALLBACK;

  const extraByBiz = new Map<string, any>(
    settingsRows.map((row: any) => [String(row.business_id), row.extra ?? {}]),
  );
  const profileMap = new Map<string, any>(profiles.map((p: any) => [String(p.id), p]));
  const bizInfoMap = new Map<
    string,
    {
      name: string;
      lifecycle: BusinessLifecycleStatus;
      ownerName: string | null;
      ownerEmail: string | null;
    }
  >();
  const activeBusinessIds = new Set<string>();

  for (const b of businesses) {
    const id = String(b.id);
    const extra = extraByBiz.get(id);
    const lifecycle = resolveBusinessLifecycleStatus(b, extra);
    if (lifecycle === "active") activeBusinessIds.add(id);

    const bizMembers = members.filter((m: any) => String(m.business_id) === id);
    const ownerMember =
      bizMembers.find((m: any) => m.role === "owner" && m.status === "active") ??
      bizMembers.find((m: any) => m.role === "owner") ??
      null;
    const ownerUserId = (ownerMember?.user_id ?? b.created_by ?? null) as string | null;
    const ownerProf = ownerUserId ? profileMap.get(String(ownerUserId)) : null;

    bizInfoMap.set(id, {
      name: String(b.name ?? "—"),
      lifecycle,
      ownerName: (ownerProf?.full_name as string | null) ?? null,
      ownerEmail: (ownerProf?.email as string | null) ?? null,
    });
  }

  const planMap = new Map<string, any>(plans.map((p: any) => [String(p.id), p]));
  const subById = new Map<string, any>(subs.map((s: any) => [String(s.id), s]));
  const subByBiz = new Map<string, any>(subs.map((s: any) => [String(s.business_id), s]));

  const promoById = new Map<string, any>(promoCodes.map((p: any) => [String(p.id), p]));
  const promoByCode = new Map<string, any>(
    promoCodes
      .filter((p: any) => typeof p.code === "string" && p.code.trim())
      .map((p: any) => [String(p.code).trim().toUpperCase(), p]),
  );
  const redemptionByCheckoutId = new Map<string, any>();
  for (const r of redemptions) {
    if (r.checkout_id && !redemptionByCheckoutId.has(String(r.checkout_id))) {
      redemptionByCheckoutId.set(String(r.checkout_id), r);
    }
  }

  const byAlias = new Map<string, AdminPaidPaymentRow>();
  const canonicalRows: AdminPaidPaymentRow[] = [];

  const registerAliases = (row: AdminPaidPaymentRow, aliases: Array<string | null | undefined>) => {
    for (const raw of aliases) {
      const a = raw?.trim();
      if (a && !byAlias.has(a)) {
        byAlias.set(a, row);
      }
    }
  };

  const findExisting = (aliases: Array<string | null | undefined>): AdminPaidPaymentRow | null => {
    for (const raw of aliases) {
      const a = raw?.trim();
      if (a && byAlias.has(a)) return byAlias.get(a)!;
    }
    return null;
  };

  const resolvePromoDetails = (opts: {
    currency: "USD" | "PHP";
    exactPaid: number;
    promoCode?: string | null;
    promoSnap?: Record<string, any> | null;
    redemption?: any | null;
  }) => {
    const snap = opts.promoSnap && typeof opts.promoSnap === "object" ? opts.promoSnap : null;
    const red = opts.redemption ?? null;
    const codeRaw =
      opts.promoCode ??
      (typeof snap?.code === "string" ? snap.code : null) ??
      (typeof red?.code === "string" ? red.code : null);
    const promoCode = codeRaw ? String(codeRaw).trim().toUpperCase() : null;
    if (!promoCode) {
      return {
        promoCode: null,
        promoDiscountType: null as "percentage" | "fixed" | null,
        promoDiscountValue: null as number | null,
        promoDiscountAmount: 0,
        originalAmount: opts.exactPaid,
        promoRuleLabel: null as string | null,
      };
    }

    const promoMeta =
      (snap?.promoId ? promoById.get(String(snap.promoId)) : null) ??
      (red?.promo_code_id ? promoById.get(String(red.promo_code_id)) : null) ??
      promoByCode.get(promoCode) ??
      null;

    const discountType: "percentage" | "fixed" | null =
      snap?.discountType === "percentage" || snap?.discountType === "fixed"
        ? snap.discountType
        : promoMeta?.discount_type === "percentage" || promoMeta?.discount_type === "fixed"
          ? promoMeta.discount_type
          : null;

    const discountValueRaw = snap?.discountValue ?? promoMeta?.discount_value ?? null;
    const promoDiscountValue =
      discountValueRaw != null && Number.isFinite(Number(discountValueRaw))
        ? Number(discountValueRaw)
        : null;

    let originalAmount = opts.exactPaid;
    let promoDiscountAmount = 0;

    if (
      snap &&
      snap.originalAmount != null &&
      Number.isFinite(Number(snap.originalAmount)) &&
      Number(snap.originalAmount) >= opts.exactPaid
    ) {
      originalAmount = round2(Number(snap.originalAmount));
      promoDiscountAmount =
        snap.discountAmount != null && Number.isFinite(Number(snap.discountAmount))
          ? round2(Math.max(0, Number(snap.discountAmount)))
          : round2(Math.max(0, originalAmount - opts.exactPaid));
    } else if (
      red &&
      red.original_amount != null &&
      Number.isFinite(Number(red.original_amount)) &&
      Number(red.original_amount) >= opts.exactPaid
    ) {
      originalAmount = round2(Number(red.original_amount));
      promoDiscountAmount =
        red.discount_amount != null && Number.isFinite(Number(red.discount_amount))
          ? round2(Math.max(0, Number(red.discount_amount)))
          : round2(Math.max(0, originalAmount - opts.exactPaid));
    } else if (discountType === "percentage" && promoDiscountValue && promoDiscountValue < 100) {
      originalAmount = round2(opts.exactPaid / (1 - promoDiscountValue / 100));
      promoDiscountAmount = round2(Math.max(0, originalAmount - opts.exactPaid));
    } else if (discountType === "fixed" && promoDiscountValue && opts.currency === "PHP") {
      promoDiscountAmount = round2(promoDiscountValue);
      originalAmount = round2(opts.exactPaid + promoDiscountAmount);
    }

    return {
      promoCode,
      promoDiscountType: discountType,
      promoDiscountValue,
      promoDiscountAmount,
      originalAmount,
      promoRuleLabel: formatAdminPromoRule(discountType, promoDiscountValue),
    };
  };

  // 1. Completed checkouts (PayPal USD, QR Ph PHP, PayMongo hosted checkout sessions)
  for (const c of checkouts) {
    const bizId = String(c.business_id);
    const biz = bizInfoMap.get(bizId);
    const sub = subByBiz.get(bizId);
    const plan = planMap.get(String(c.plan_id ?? sub?.plan_id ?? "")) ?? null;
    const snap = (c.promo_snapshot ?? null) as Record<string, any> | null;
    const intentRef = c.paymongo_payment_intent_id ? String(c.paymongo_payment_intent_id) : null;
    const currency = normalizeCurrency(c.currency);

    const gateway: AdminPaidPaymentRow["gateway"] =
      snap?.gateway === "paypal" || intentRef?.startsWith("paypal:") || currency === "USD"
        ? "PayPal"
        : c.payment_method_type === "qrph"
          ? "QR Ph"
          : "PayMongo";

    const exactPaidAmount = round2(
      c.amount_centavos != null &&
        Number.isFinite(Number(c.amount_centavos)) &&
        Number(c.amount_centavos) > 0
        ? Number(c.amount_centavos) / 100
        : Number(c.amount ?? 0),
    );
    if (exactPaidAmount <= 0) continue;

    const redemption = redemptionByCheckoutId.get(String(c.id)) ?? null;
    const promo = resolvePromoDetails({
      currency,
      exactPaid: exactPaidAmount,
      promoCode: c.promo_code,
      promoSnap: snap,
      redemption,
    });

    const paidAt = String(
      c.completed_at ?? c.updated_at ?? c.created_at ?? new Date().toISOString(),
    );
    const dedupeKey = intentRef || `checkout:${c.id}`;

    const row: AdminPaidPaymentRow = {
      id: `checkout:${c.id}`,
      dedupeKey,
      businessId: bizId,
      businessName: biz?.name ?? "—",
      businessLifecycle: biz?.lifecycle ?? "active",
      ownerName: biz?.ownerName ?? null,
      ownerEmail: biz?.ownerEmail ?? null,
      planSlug: (plan?.slug as string | null) ?? null,
      planName: (plan?.name as string | null) ?? termLabelForPlan(plan),
      gateway,
      paidAt,
      currency,
      exactPaidAmount,
      originalAmount: promo.originalAmount,
      promoCode: promo.promoCode,
      promoDiscountType: promo.promoDiscountType,
      promoDiscountValue: promo.promoDiscountValue,
      promoDiscountAmount: promo.promoDiscountAmount,
      promoRuleLabel: promo.promoRuleLabel,
      reference: intentRef ?? String(c.id),
      testMode: Boolean(c.test_mode),
    };

    canonicalRows.push(row);
    const aliases = [
      `checkout:${c.id}`,
      intentRef ? `intent:${intentRef}` : null,
      intentRef ? `ext:${intentRef}` : null,
      c.paymongo_invoice_id ? `ext:${c.paymongo_invoice_id}` : null,
      c.paymongo_payment_id ? `pay:${c.paymongo_payment_id}` : null,
    ];
    if (c.payment_method_type === "qrph" && intentRef && !intentRef.startsWith("qrph:")) {
      aliases.push(`ext:qrph:${intentRef}`);
    }
    registerAliases(row, aliases);
  }

  // 2. Settled billing invoices (captures renewals and any invoice without a checkout row)
  for (const inv of invoices) {
    const extId = inv.external_invoice_id ? String(inv.external_invoice_id) : null;
    const strippedExt = extId ? extId.replace(/^(paypal|qrph):/, "") : null;
    const piRef = inv.payment_intent_id ? String(inv.payment_intent_id) : null;
    const aliases = [
      `invId:${inv.id}`,
      extId ? `ext:${extId}` : null,
      strippedExt ? `intent:${strippedExt}` : null,
      piRef ? `intent:${piRef}` : null,
      piRef ? `ext:qrph:${piRef}` : null,
    ];

    const existing = findExisting(aliases);
    const paidAt = String(inv.paid_at ?? inv.created_at ?? new Date().toISOString());
    if (existing) {
      if (inv.paid_at) existing.paidAt = String(inv.paid_at);
      if (inv.invoice_number) existing.reference = String(inv.invoice_number);
      registerAliases(existing, aliases);
      continue;
    }

    const exactPaidAmount = round2(Number(inv.amount ?? 0));
    if (exactPaidAmount <= 0) continue;

    const bizId = String(inv.business_id);
    const biz = bizInfoMap.get(bizId);
    const sub =
      (inv.subscription_id ? subById.get(String(inv.subscription_id)) : null) ??
      subByBiz.get(bizId);
    const plan = sub?.plan_id ? planMap.get(String(sub.plan_id)) : null;
    const currency = normalizeCurrency(inv.currency);

    const gateway: AdminPaidPaymentRow["gateway"] = extId?.startsWith("manual_gcash:")
      ? "Manual GCash"
      : extId?.startsWith("paypal:") || currency === "USD"
        ? "PayPal"
        : extId?.startsWith("qrph:")
          ? "QR Ph"
          : "PayMongo";

    const descPromoCode = parsePromoCodeFromDescription(inv.description);
    const matchedRedemption = descPromoCode
      ? (redemptions.find(
          (r: any) =>
            String(r.business_id) === bizId && String(r.code ?? "").toUpperCase() === descPromoCode,
        ) ?? null)
      : null;

    const promo = resolvePromoDetails({
      currency,
      exactPaid: exactPaidAmount,
      promoCode: descPromoCode,
      redemption: matchedRedemption,
    });

    const row: AdminPaidPaymentRow = {
      id: `invoice:${inv.id}`,
      dedupeKey: extId ?? `invoice:${inv.id}`,
      businessId: bizId,
      businessName: biz?.name ?? "—",
      businessLifecycle: biz?.lifecycle ?? "active",
      ownerName: biz?.ownerName ?? null,
      ownerEmail: biz?.ownerEmail ?? null,
      planSlug: (plan?.slug as string | null) ?? null,
      planName: (plan?.name as string | null) ?? (inv.description || "All-Access Subscription"),
      gateway,
      paidAt,
      currency,
      exactPaidAmount,
      originalAmount: promo.originalAmount,
      promoCode: promo.promoCode,
      promoDiscountType: promo.promoDiscountType,
      promoDiscountValue: promo.promoDiscountValue,
      promoDiscountAmount: promo.promoDiscountAmount,
      promoRuleLabel: promo.promoRuleLabel,
      reference: (inv.invoice_number as string | null) ?? extId ?? String(inv.id),
      testMode: Boolean(inv.test_mode ?? sub?.test_mode),
    };

    canonicalRows.push(row);
    registerAliases(row, aliases);
  }

  // 3. Direct PayMongo / Manual subscription payments (any charge not already attached to an invoice/checkout)
  for (const pay of payments) {
    const payExternalId = pay.paymongo_payment_id ? String(pay.paymongo_payment_id) : null;
    const aliases = [
      pay.invoice_id ? `invId:${pay.invoice_id}` : null,
      pay.payment_intent_id ? `intent:${pay.payment_intent_id}` : null,
      payExternalId ? `pay:${payExternalId}` : null,
      payExternalId ? `ext:${payExternalId}` : null,
    ];
    const existing = findExisting(aliases);
    if (existing) {
      registerAliases(existing, aliases);
      continue;
    }

    const exactPaidAmount = round2(Number(pay.amount ?? 0));
    if (exactPaidAmount <= 0) continue;

    const bizId = String(pay.business_id);
    const biz = bizInfoMap.get(bizId);
    const sub =
      (pay.subscription_id ? subById.get(String(pay.subscription_id)) : null) ??
      subByBiz.get(bizId);
    const plan = sub?.plan_id ? planMap.get(String(sub.plan_id)) : null;
    const currency = normalizeCurrency(pay.currency);
    const isManualGcash = Boolean(payExternalId?.startsWith("manual_gcash:"));

    const row: AdminPaidPaymentRow = {
      id: `payment:${pay.id}`,
      dedupeKey: String(pay.paymongo_payment_id ?? pay.id),
      businessId: bizId,
      businessName: biz?.name ?? "—",
      businessLifecycle: biz?.lifecycle ?? "active",
      ownerName: biz?.ownerName ?? null,
      ownerEmail: biz?.ownerEmail ?? null,
      planSlug: (plan?.slug as string | null) ?? null,
      planName: (plan?.name as string | null) ?? "All-Access Subscription",
      gateway: isManualGcash ? "Manual GCash" : currency === "USD" ? "PayPal" : "PayMongo",
      paidAt: String(pay.paid_at ?? pay.created_at ?? new Date().toISOString()),
      currency,
      exactPaidAmount,
      originalAmount: exactPaidAmount,
      promoCode: null,
      promoDiscountType: null,
      promoDiscountValue: null,
      promoDiscountAmount: 0,
      promoRuleLabel: null,
      reference: (pay.paymongo_payment_id as string | null) ?? String(pay.id),
      testMode: Boolean(pay.test_mode ?? sub?.test_mode),
    };

    canonicalRows.push(row);
    registerAliases(row, aliases);
  }

  canonicalRows.sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime());

  // Revenue totals and subscriber metrics focus on active (non-deactivated) shops and live (non-sandbox) payments.
  const activeShopPayments = canonicalRows.filter(
    (p) => p.businessLifecycle === "active" && !p.testMode,
  );
  const fromMs = new Date(bounds.fromIso).getTime();
  const toMs = new Date(bounds.toIso).getTime();

  const paymentsInRange = activeShopPayments.filter((p) => {
    const ms = new Date(p.paidAt).getTime();
    return Number.isFinite(ms) && ms >= fromMs && ms <= toMs;
  });

  const usdTotal = round2(
    paymentsInRange
      .filter((p) => p.currency === "USD")
      .reduce((sum, p) => sum + p.exactPaidAmount, 0),
  );
  const phpTotal = round2(
    paymentsInRange
      .filter((p) => p.currency === "PHP")
      .reduce((sum, p) => sum + p.exactPaidAmount, 0),
  );
  const combinedPhpEquivalent = round2(phpTotal + usdTotal * fxRate);
  const payingShopsInRange = new Set(paymentsInRange.map((p) => p.businessId));
  const promoPaymentsInRange = paymentsInRange.filter((p) => Boolean(p.promoCode));
  const totalDiscountUsd = round2(
    paymentsInRange
      .filter((p) => p.currency === "USD")
      .reduce((sum, p) => sum + p.promoDiscountAmount, 0),
  );
  const totalDiscountPhp = round2(
    paymentsInRange
      .filter((p) => p.currency === "PHP")
      .reduce((sum, p) => sum + p.promoDiscountAmount, 0),
  );

  const revenueSummary: AdminRevenueSummary = {
    preset: bounds.preset,
    startDate: bounds.startDate,
    endDate: bounds.endDate,
    label: bounds.label,
    fxRate: round2(fxRate),
    usdTotal,
    phpTotal,
    combinedPhpEquivalent,
    paidPaymentsCount: paymentsInRange.length,
    payingShopsCount: payingShopsInRange.size,
    promoRedemptionCount: promoPaymentsInRange.length,
    totalDiscountUsd,
    totalDiscountPhp,
  };

  // Group all-time active-shop payments per business to determine who really subscribed.
  const paymentsByBusiness = new Map<string, AdminPaidPaymentRow[]>();
  for (const p of activeShopPayments) {
    const list = paymentsByBusiness.get(p.businessId) ?? [];
    list.push(p);
    paymentsByBusiness.set(p.businessId, list);
  }

  return {
    businesses,
    activeBusinessIds,
    bizInfoMap,
    subs,
    plans,
    planMap,
    activeShopPayments,
    paymentsInRange,
    paymentsByBusiness,
    revenueSummary,
  };
}

export async function resolveAdminOverview(
  admin: AdminClient,
  dateInput: AdminDateRangeInput = {},
  deps: AdminRevenueDeps = {},
) {
  const [
    ledger,
    users,
    commissions,
    referrals,
    partners,
    pendingApplications,
    demoCounts,
    pendingManualPayments,
  ] = await Promise.all([
    resolveAdminPaidRevenueLedger(admin, dateInput, deps),
    safeAdminCount(admin.from("profiles").select("id", { count: "exact", head: true })),
    safeAdminSelect(
      admin
        .from("affiliate_commissions")
        .select("commission_amount, net_amount, currency, status, entry_type, business_id"),
    ),
    safeAdminSelect(admin.from("affiliate_referrals").select("business_id")),
    safeAdminCount(admin.from("affiliate_partners").select("id", { count: "exact", head: true })),
    safeAdminCount(
      admin
        .from("affiliate_applications")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
    ),
    getAdminDemoRequestCounts(admin),
    getAdminPendingManualPaymentCount(admin),
  ]);

  const paidSubscriberSubs = ledger.subs.filter((s: any) => {
    const bizId = String(s.business_id);
    if (!ledger.activeBusinessIds.has(bizId)) return false;
    if (s.status !== "active") return false;
    return (ledger.paymentsByBusiness.get(bizId)?.length ?? 0) > 0;
  });

  const priceOf = (s: any) => Number(ledger.planMap.get(String(s.plan_id))?.price ?? 0);
  const mrr = paidSubscriberSubs.reduce((sum: number, s: any) => sum + priceOf(s), 0);
  const referredIds = new Set(referrals.map((r: any) => r.business_id));
  const affiliateMrr = paidSubscriberSubs
    .filter((s: any) => referredIds.has(s.business_id))
    .reduce((sum: number, s: any) => sum + priceOf(s), 0);
  const { summariseCommissionsByCurrency } = await import("@/lib/affiliate");
  const commissionSummary = summariseCommissionsByCurrency(
    commissions,
    ledger.revenueSummary.fxRate,
  );
  const pendingCommissions = commissionSummary.unpaid.phpEquivalent;

  return {
    businesses: ledger.activeBusinessIds.size,
    totalBusinesses: ledger.businesses.length,
    users: users ?? 0,
    activeSubscriptions: paidSubscriberSubs.length,
    paidSubscribersCount: paidSubscriberSubs.length,
    trials: ledger.subs.filter(
      (s: any) => s.status === "trialing" && ledger.activeBusinessIds.has(String(s.business_id)),
    ).length,
    pastDue: ledger.subs.filter(
      (s: any) =>
        ["past_due", "unpaid"].includes(s.status) &&
        ledger.activeBusinessIds.has(String(s.business_id)),
    ).length,
    mrr: round2(mrr),
    affiliateMrr: round2(affiliateMrr),
    pendingCommissions: round2(pendingCommissions),
    pendingCommissionBreakdown: commissionSummary.unpaid,
    referredBusinesses: referredIds.size,
    partners: partners ?? 0,
    pendingApplications: pendingApplications ?? 0,
    demoRequestsTotal: demoCounts.total,
    demoRequestsNew: demoCounts.newCount,
    pendingManualPayments,
    revenueSummary: ledger.revenueSummary,
    paidPayments: ledger.paymentsInRange,
    allTimePaidPaymentsCount: ledger.activeShopPayments.length,
  };
}

export async function resolveAdminSubscriptions(
  admin: AdminClient,
  dateInput: AdminDateRangeInput = {},
  deps: AdminRevenueDeps = {},
) {
  const [ledger, manualPayments] = await Promise.all([
    resolveAdminPaidRevenueLedger(admin, dateInput, deps),
    listManualPaymentsForAdmin(admin).catch(() => ({
      items: [],
      counts: { total: 0, pending: 0, approved: 0, rejected: 0 },
    })),
  ]);

  const subscriptions: AdminSubscriptionRow[] = ledger.subs.map((s: any) => {
    const bizId = String(s.business_id);
    const biz = ledger.bizInfoMap.get(bizId);
    const plan = ledger.planMap.get(String(s.plan_id)) ?? null;
    const bizPayments = ledger.paymentsByBusiness.get(bizId) ?? [];
    const latestPayment = bizPayments[0] ?? null;
    const lifecycle = biz?.lifecycle ?? "active";
    const isPaidSubscriber =
      lifecycle === "active" && s.status === "active" && bizPayments.length > 0;

    return {
      id: String(s.id),
      business_id: bizId,
      business_name: biz?.name ?? "—",
      business_lifecycle: lifecycle,
      owner_name: biz?.ownerName ?? null,
      owner_email: biz?.ownerEmail ?? null,
      plan_id: String(s.plan_id ?? ""),
      plan_slug: (plan?.slug as string | null) ?? null,
      plan_name: (plan?.name as string | null) ?? "—",
      plan_price: Number(plan?.price ?? 0),
      plan_currency: String(plan?.currency ?? "USD"),
      status: String(s.status ?? "inactive"),
      is_paid_subscriber: isPaidSubscriber,
      payment_count: bizPayments.length,
      lifetime_usd_paid: round2(
        bizPayments
          .filter((p) => p.currency === "USD")
          .reduce((sum, p) => sum + p.exactPaidAmount, 0),
      ),
      lifetime_php_paid: round2(
        bizPayments
          .filter((p) => p.currency === "PHP")
          .reduce((sum, p) => sum + p.exactPaidAmount, 0),
      ),
      last_payment_at: latestPayment?.paidAt ?? null,
      last_paid_amount: latestPayment?.exactPaidAmount ?? null,
      last_paid_currency: latestPayment?.currency ?? null,
      last_original_amount: latestPayment?.originalAmount ?? null,
      last_gateway: latestPayment?.gateway ?? null,
      last_promo_code: latestPayment?.promoCode ?? null,
      last_promo_discount_amount: latestPayment?.promoDiscountAmount ?? null,
      last_promo_rule_label: latestPayment?.promoRuleLabel ?? null,
      trial_ends_at: (s.trial_ends_at as string | null) ?? null,
      current_period_start: (s.current_period_start as string | null) ?? null,
      current_period_end: (s.current_period_end as string | null) ?? null,
      created_at: (s.created_at as string | null) ?? null,
    };
  });

  return {
    subscriptions,
    plans: ledger.plans,
    revenueSummary: ledger.revenueSummary,
    paidPayments: ledger.paymentsInRange,
    allTimePaidPaymentsCount: ledger.activeShopPayments.length,
    manualPayments,
  };
}

export async function resolveAdminBusinessesList(admin: AdminClient) {
  const [businesses, subs, plans, members, settingsRows, onboardingRows, profiles] =
    await Promise.all([
      safeAdminSelect(
        admin.from("businesses").select("*").order("created_at", { ascending: false }).limit(500),
      ),
      safeAdminSelect(
        admin
          .from("subscriptions")
          .select("business_id, status, plan_id, trial_ends_at, current_period_end"),
      ),
      safeAdminSelect(admin.from("subscription_plans").select("id, name, slug, price")),
      safeAdminSelect(admin.from("user_businesses").select("business_id, user_id, role, status")),
      safeAdminSelect(admin.from("business_settings").select("business_id, extra")),
      safeAdminSelect(admin.from("business_onboarding").select("business_id, completed")),
      safeAdminSelect(admin.from("profiles").select("id, full_name, email")),
    ]);

  const planMap = new Map<string, any>((plans ?? []).map((p: any) => [p.id, p]));
  const subMap = new Map<string, any>((subs ?? []).map((s: any) => [s.business_id, s]));
  const extraMap = new Map<string, any>(
    (settingsRows ?? []).map((s: any) => [s.business_id, s.extra ?? {}]),
  );
  const onboardingMap = new Map<string, boolean>(
    (onboardingRows ?? []).map((o: any) => [o.business_id, Boolean(o.completed)]),
  );
  const profileMap = new Map<string, any>((profiles ?? []).map((p: any) => [p.id, p]));

  return {
    businesses: (businesses ?? []).map((b: any) => {
      const s = subMap.get(b.id);
      const extra = extraMap.get(b.id);
      const lifecycleStatus = resolveBusinessLifecycleStatus(b, extra);
      const bizMembers = (members ?? []).filter((m: any) => m.business_id === b.id);
      const ownerMember =
        bizMembers.find((m: any) => m.role === "owner" && m.status === "active") ??
        bizMembers.find((m: any) => m.role === "owner") ??
        null;
      const ownerUserId = (ownerMember?.user_id ?? b.created_by ?? null) as string | null;
      const ownerProfile = ownerUserId ? profileMap.get(ownerUserId) : null;
      const snapshotDeactivatedAt = extra?.deactivation_snapshot?.deactivatedAt ?? null;
      return {
        ...b,
        lifecycle_status: lifecycleStatus,
        deactivated_at: b.deactivated_at ?? snapshotDeactivatedAt ?? null,
        subscription_status: s?.status ?? "inactive",
        status: lifecycleStatus === "deactivated" ? "deactivated" : (s?.status ?? "inactive"),
        plan: planMap.get(s?.plan_id)?.name ?? "No active plan",
        price: Number(planMap.get(s?.plan_id)?.price ?? 0),
        trial_ends_at: s?.trial_ends_at ?? null,
        current_period_end: s?.current_period_end ?? null,
        members: bizMembers.length,
        onboarding_completed: onboardingMap.get(b.id) ?? false,
        owner_user_id: ownerUserId,
        owner_name: ownerProfile?.full_name ?? null,
        owner_email: ownerProfile?.email ?? null,
      };
    }),
  };
}

export async function resolveAdminUsersList(admin: AdminClient) {
  const [profiles, memberships, businesses, settingsRows, platformAdmins] = await Promise.all([
    safeAdminSelect(
      admin.from("profiles").select("*").order("created_at", { ascending: false }).limit(500),
    ),
    safeAdminSelect(admin.from("user_businesses").select("user_id, business_id, role, status")),
    safeAdminSelect(admin.from("businesses").select("*")),
    safeAdminSelect(admin.from("business_settings").select("business_id, extra")),
    safeAdminSelect(
      admin.from("platform_admins").select("user_id, role, status").eq("status", "active"),
    ),
  ]);

  const extraMap = new Map<string, any>(
    (settingsRows ?? []).map((s: any) => [s.business_id, s.extra ?? {}]),
  );
  const bizMap = new Map<string, { name: string; lifecycleStatus: BusinessLifecycleStatus }>(
    (businesses ?? []).map((b: any) => [
      b.id,
      {
        name: b.name,
        lifecycleStatus: resolveBusinessLifecycleStatus(b, extraMap.get(b.id)),
      },
    ]),
  );
  const activePlatformAdminRoles = new Map<string, string>(
    (platformAdmins ?? []).map((pa: any) => [String(pa.user_id), String(pa.role ?? "operations")]),
  );

  // Merge Auth users if any signed-up account lacks a synced profile row.
  const mergedProfiles = new Map<string, any>((profiles ?? []).map((p: any) => [String(p.id), p]));
  const listUsers = admin.auth?.admin?.listUsers;
  if (typeof listUsers === "function") {
    try {
      const { data: authData } = await listUsers.call(admin.auth.admin, { page: 1, perPage: 500 });
      for (const au of authData?.users ?? []) {
        if (!au?.id || mergedProfiles.has(String(au.id))) continue;
        mergedProfiles.set(String(au.id), {
          id: au.id,
          email: au.email ?? null,
          full_name:
            typeof au.user_metadata?.full_name === "string" ? au.user_metadata.full_name : null,
          created_at: au.created_at ?? new Date().toISOString(),
        });
      }
    } catch {
      // Non-fatal fallback to profiles only
    }
  }

  return {
    users: Array.from(mergedProfiles.values()).map((p: any) => ({
      ...p,
      is_platform_admin: activePlatformAdminRoles.has(String(p.id)),
      platform_admin_role: activePlatformAdminRoles.get(String(p.id)) ?? null,
      memberships: (memberships ?? [])
        .filter((m: any) => m.user_id === p.id)
        .map((m: any) => {
          const bizInfo = bizMap.get(m.business_id);
          return {
            ...m,
            business_name: bizInfo?.name ?? "—",
            business_status: bizInfo?.lifecycleStatus ?? "active",
          };
        }),
    })),
  };
}

export async function inspectUserDeletion(
  admin: AdminClient,
  callerUserId: string,
  targetUserId: string,
): Promise<UserDeletionInspection> {
  const targetUser = await resolveProfileOrAuthUser(admin, targetUserId);
  if (!targetUser) throw new Error("User account was not found.");

  const [
    { data: platformAdminRow },
    { data: allMemberships },
    { data: businesses },
    { data: settingsRows },
    { data: allProfiles },
  ] = await Promise.all([
    admin
      .from("platform_admins")
      .select("user_id, status")
      .eq("user_id", targetUserId)
      .eq("status", "active")
      .maybeSingle(),
    admin.from("user_businesses").select("id, user_id, business_id, role, status"),
    admin.from("businesses").select("*"),
    admin.from("business_settings").select("business_id, extra"),
    admin.from("profiles").select("id, email, full_name").order("full_name"),
  ]);

  const extraMap = new Map<string, any>(
    (settingsRows ?? []).map((s: any) => [String(s.business_id), s.extra ?? {}]),
  );
  const bizMap = new Map<string, any>((businesses ?? []).map((b: any) => [String(b.id), b]));

  const membersByBiz = new Map<string, any[]>();
  for (const m of allMemberships ?? []) {
    const key = String(m.business_id);
    const list = membersByBiz.get(key) ?? [];
    list.push(m);
    membersByBiz.set(key, list);
  }

  const userMemberships = (allMemberships ?? []).filter(
    (m: any) => String(m.user_id) === targetUserId,
  );
  const blockingBusinesses: BlockingOwnedBusiness[] = [];
  const blockingSeen = new Set<string>();

  for (const b of businesses ?? []) {
    const bizId = String(b.id);
    const lifecycle = resolveBusinessLifecycleStatus(b, extraMap.get(bizId));
    if (lifecycle === "deactivated") continue;

    const bizMembers = membersByBiz.get(bizId) ?? [];
    const activeOwners = bizMembers.filter((m: any) => m.role === "owner" && m.status === "active");
    const otherActiveOwners = activeOwners.filter((m: any) => String(m.user_id) !== targetUserId);
    const targetIsActiveOwner = activeOwners.some((m: any) => String(m.user_id) === targetUserId);
    const targetIsSoleCreatorWithoutOwner =
      activeOwners.length === 0 && String(b.created_by) === targetUserId;

    if (
      (targetIsActiveOwner && otherActiveOwners.length === 0) ||
      targetIsSoleCreatorWithoutOwner
    ) {
      if (!blockingSeen.has(bizId)) {
        blockingSeen.add(bizId);
        blockingBusinesses.push({
          id: bizId,
          name: String(b.name),
          members: bizMembers.length,
          status: lifecycle,
        });
      }
    }
  }

  const isSelf = targetUserId === callerUserId;
  const isActivePlatformAdmin = Boolean(platformAdminRow?.user_id);

  return {
    user: targetUser,
    isSelf,
    isActivePlatformAdmin,
    canDelete: !isSelf && !isActivePlatformAdmin && blockingBusinesses.length === 0,
    blockingBusinesses,
    memberships: userMemberships.map((m: any) => {
      const biz = bizMap.get(String(m.business_id));
      const lifecycle = resolveBusinessLifecycleStatus(biz, extraMap.get(String(m.business_id)));
      return {
        businessId: String(m.business_id),
        businessName: String(biz?.name ?? "—"),
        role: String(m.role),
        status: String(m.status),
        businessLifecycle: lifecycle,
      };
    }),
    transferCandidates: (allProfiles ?? [])
      .filter((p: any) => String(p.id) !== targetUserId)
      .map((p: any) => ({
        id: String(p.id),
        email: (p.email as string | null) ?? null,
        fullName: (p.full_name as string | null) ?? null,
      })),
  };
}

export async function transferBusinessOwnership(
  admin: AdminClient,
  adminUserId: string,
  input: TransferOwnershipInput,
) {
  const { businessId, newOwnerUserId } = input;
  const previousAction = input.previousOwnerAction ?? "demote";

  const [{ data: biz, error: bizErr }, newOwner] = await Promise.all([
    admin.from("businesses").select("id, name, created_by").eq("id", businessId).maybeSingle(),
    resolveProfileOrAuthUser(admin, newOwnerUserId),
  ]);
  if (bizErr) throw new Error(bizErr.message);
  if (!biz?.id) throw new Error("Business was not found.");
  if (!newOwner) throw new Error("Selected new owner account was not found.");

  const { data: existingOwners, error: ownReadErr } = await admin
    .from("user_businesses")
    .select("id, user_id, role, status")
    .eq("business_id", businessId)
    .eq("role", "owner");
  if (ownReadErr) throw new Error(ownReadErr.message);

  const { error: upsertErr } = await admin.from("user_businesses").upsert(
    {
      business_id: businessId,
      user_id: newOwnerUserId,
      role: "owner",
      status: "active",
    },
    { onConflict: "user_id,business_id" },
  );
  if (upsertErr) throw new Error(extractErrorMessage(upsertErr, "Could not assign new owner."));

  const targetsToAdjust = (existingOwners ?? []).filter((m: any) => {
    const uid = String(m.user_id);
    if (uid === newOwnerUserId) return false;
    if (input.previousOwnerUserId) return uid === input.previousOwnerUserId;
    return true;
  });

  if (targetsToAdjust.length > 0) {
    const ids = targetsToAdjust.map((m: any) => m.id);
    if (previousAction === "remove") {
      const { error: delErr } = await admin.from("user_businesses").delete().in("id", ids);
      if (delErr) {
        throw new Error(extractErrorMessage(delErr, "Could not remove previous owner."));
      }
    } else {
      const { error: demoteErr } = await admin
        .from("user_businesses")
        .update({ role: "admin" })
        .in("id", ids);
      if (demoteErr) {
        throw new Error(extractErrorMessage(demoteErr, "Could not update previous owner role."));
      }
    }
  }

  const { error: bizUpdErr } = await admin
    .from("businesses")
    .update({ created_by: newOwnerUserId })
    .eq("id", businessId);
  if (bizUpdErr) throw new Error(extractErrorMessage(bizUpdErr, "Could not update shop creator."));

  await safeAuditLog(admin, {
    business_id: businessId,
    user_id: adminUserId,
    action: "admin_transfer_ownership",
    entity_type: "businesses",
    entity_id: businessId,
    metadata: {
      newOwnerUserId,
      newOwnerEmail: newOwner.email,
      previousOwnerAction: previousAction,
      previousOwnerUserId: input.previousOwnerUserId ?? null,
    },
  });

  return { ok: true, businessId, newOwnerUserId };
}

export async function setBusinessLifecycle(
  admin: AdminClient,
  adminUserId: string,
  input: { businessId: string; action: "deactivate" | "restore"; reason?: string },
) {
  const { businessId, action } = input;
  const [{ data: biz, error: bizErr }, { data: settingsRow }, { data: memberRows }] =
    await Promise.all([
      admin.from("businesses").select("*").eq("id", businessId).maybeSingle(),
      admin
        .from("business_settings")
        .select("business_id, extra")
        .eq("business_id", businessId)
        .maybeSingle(),
      admin
        .from("user_businesses")
        .select("id, user_id, role, status")
        .eq("business_id", businessId),
    ]);

  if (bizErr) throw new Error(bizErr.message);
  if (!biz?.id) throw new Error("Business was not found.");

  const prevExtra =
    settingsRow?.extra && typeof settingsRow.extra === "object"
      ? (settingsRow.extra as Record<string, any>)
      : {};
  const currentLifecycle = resolveBusinessLifecycleStatus(biz, prevExtra);
  const nowIso = new Date().toISOString();

  if (action === "deactivate") {
    if (currentLifecycle === "deactivated") {
      return { ok: true, businessId, lifecycleStatus: "deactivated" as const };
    }

    const snapshot = {
      deactivatedAt: nowIso,
      deactivatedBy: adminUserId,
      reason: input.reason?.trim() || null,
      priorMembers: (memberRows ?? []).map((m: any) => ({
        id: m.id,
        user_id: m.user_id,
        role: m.role,
        status: m.status,
      })),
    };

    const nextExtra = {
      ...prevExtra,
      deactivation_snapshot: snapshot,
    };

    if (settingsRow) {
      const { error: setErr } = await admin
        .from("business_settings")
        .update({ extra: nextExtra })
        .eq("business_id", businessId);
      if (setErr) {
        throw new Error(extractErrorMessage(setErr, "Could not store deactivation snapshot."));
      }
    } else {
      const preset = defaultsForType(String(biz.type || "other"));
      const { error: setErr } = await admin.from("business_settings").upsert(
        {
          business_id: businessId,
          ...DEFAULT_SETTINGS,
          ...preset,
          extra: nextExtra,
        },
        { onConflict: "business_id" },
      );
      if (setErr) {
        throw new Error(extractErrorMessage(setErr, "Could not initialize deactivation state."));
      }
    }

    const activeMemberIds = (memberRows ?? [])
      .filter((m: any) => m.status !== "suspended")
      .map((m: any) => m.id);
    if (activeMemberIds.length > 0) {
      const { error: memErr } = await admin
        .from("user_businesses")
        .update({ status: "suspended" })
        .in("id", activeMemberIds);
      if (memErr) {
        throw new Error(extractErrorMessage(memErr, "Could not suspend business memberships."));
      }
    }

    const { error: bizUpdErr } = await admin
      .from("businesses")
      .update({
        status: "deactivated",
        deactivated_at: nowIso,
        deactivated_by: adminUserId,
      })
      .eq("id", businessId);
    if (bizUpdErr && !isMissingBusinessesLifecycleColumnError(bizUpdErr)) {
      throw new Error(extractErrorMessage(bizUpdErr, "Could not deactivate business."));
    }

    await safeAuditLog(admin, {
      business_id: businessId,
      user_id: adminUserId,
      action: "admin_deactivate_business",
      entity_type: "businesses",
      entity_id: businessId,
      metadata: { reason: input.reason?.trim() || null },
    });

    return { ok: true, businessId, lifecycleStatus: "deactivated" as const };
  }

  // Restore business
  if (currentLifecycle === "active") {
    return { ok: true, businessId, lifecycleStatus: "active" as const };
  }

  const snapshot = prevExtra.deactivation_snapshot as
    | {
        priorMembers?: Array<{ id?: string; user_id: string; status: string }>;
      }
    | undefined;

  const priorByUserId = new Map<string, string>(
    (snapshot?.priorMembers ?? []).map((m) => [String(m.user_id), String(m.status || "active")]),
  );

  for (const m of memberRows ?? []) {
    const targetStatus =
      priorByUserId.get(String(m.user_id)) ?? (m.status === "suspended" ? "active" : m.status);
    if (targetStatus !== m.status) {
      const { error: memRestoreErr } = await admin
        .from("user_businesses")
        .update({ status: targetStatus })
        .eq("id", m.id);
      if (memRestoreErr) {
        throw new Error(
          extractErrorMessage(memRestoreErr, "Could not restore business memberships."),
        );
      }
    }
  }

  const cleanedExtra = { ...prevExtra };
  delete cleanedExtra.deactivation_snapshot;

  if (settingsRow) {
    const { error: setErr } = await admin
      .from("business_settings")
      .update({ extra: cleanedExtra })
      .eq("business_id", businessId);
    if (setErr) {
      throw new Error(extractErrorMessage(setErr, "Could not clear deactivation snapshot."));
    }
  }

  const { error: bizUpdErr } = await admin
    .from("businesses")
    .update({
      status: "active",
      deactivated_at: null,
      deactivated_by: null,
    })
    .eq("id", businessId);
  if (bizUpdErr && !isMissingBusinessesLifecycleColumnError(bizUpdErr)) {
    throw new Error(extractErrorMessage(bizUpdErr, "Could not restore business."));
  }

  await safeAuditLog(admin, {
    business_id: businessId,
    user_id: adminUserId,
    action: "admin_restore_business",
    entity_type: "businesses",
    entity_id: businessId,
    metadata: {},
  });

  return { ok: true, businessId, lifecycleStatus: "active" as const };
}

export async function setUpUserBusinessByAdmin(
  admin: AdminClient,
  adminUserId: string,
  input: AdminUserSetupInput,
) {
  const cleanName = input.shopName.trim();
  if (!cleanName) throw new Error("Enter a shop name.");

  const targetUser = await resolveProfileOrAuthUser(admin, input.targetUserId);
  if (!targetUser) throw new Error("Selected owner user was not found.");

  let existingBizId = input.existingBusinessId ?? null;
  if (existingBizId) {
    const [{ data: existingBiz, error: readErr }, { data: settingsRow }] = await Promise.all([
      admin.from("businesses").select("*").eq("id", existingBizId).maybeSingle(),
      admin
        .from("business_settings")
        .select("extra")
        .eq("business_id", existingBizId)
        .maybeSingle(),
    ]);
    if (readErr) throw new Error(readErr.message);
    if (!existingBiz?.id) throw new Error("Target business was not found.");
    if (resolveBusinessLifecycleStatus(existingBiz, settingsRow?.extra) === "deactivated") {
      throw new Error("Restore this business before changing its setup.");
    }
  }

  const appUrl = getCanonicalAppUrl();

  if (input.mode === "full") {
    if (
      !input.country ||
      !input.countryName ||
      !input.packCountryCode ||
      !input.taxStatus ||
      !input.currencyCode ||
      !input.timezone
    ) {
      throw new Error("Country, tax status, currency, and timezone are required for full setup.");
    }

    const result = await performServerShopSetup(
      admin,
      targetUser.id,
      targetUser.email,
      {
        dbType: input.dbType,
        shopName: cleanName,
        country: input.country,
        countryName: input.countryName,
        packCountryCode: input.packCountryCode,
        taxStatus: input.taxStatus,
        currencyCode: input.currencyCode,
        timezone: input.timezone,
        city: input.city ?? "",
        multiShop: false,
        createNew: !existingBizId,
        businessId: existingBizId,
      },
      undefined,
      { allowAdminOverride: true },
    );

    if (existingBizId) {
      await admin.from("user_businesses").upsert(
        {
          business_id: result.businessId,
          user_id: targetUser.id,
          role: "owner",
          status: "active",
        },
        { onConflict: "user_id,business_id" },
      );
      await admin
        .from("businesses")
        .update({ created_by: targetUser.id })
        .eq("id", result.businessId);
    }

    await safeAuditLog(admin, {
      business_id: result.businessId,
      user_id: adminUserId,
      action: "admin_setup_business_full",
      entity_type: "businesses",
      entity_id: result.businessId,
      metadata: {
        targetUserId: targetUser.id,
        targetEmail: targetUser.email,
        createdNew: result.createdNew,
      },
    });

    return {
      ok: true,
      mode: "full" as const,
      businessId: result.businessId,
      createdNew: result.createdNew,
      onboardingUrl: `${appUrl}/dashboard`,
    };
  }

  // Starter Shell mode
  const cleanCountry = (input.country ?? "PH").trim().toUpperCase();
  const cleanCurrency = (input.currencyCode ?? "PHP").trim().toUpperCase();
  const cleanTimezone = (input.timezone ?? "Asia/Manila").trim();
  const cleanCity = (input.city ?? "").trim();

  let createdNew = false;
  if (existingBizId) {
    const { error: updErr } = await admin
      .from("businesses")
      .update({
        name: cleanName,
        type: input.dbType,
        country: cleanCountry,
        currency: cleanCurrency,
        timezone: cleanTimezone,
        address: cleanCity || null,
        created_by: targetUser.id,
      })
      .eq("id", existingBizId);
    if (updErr) throw new Error(extractErrorMessage(updErr, "Could not update starter shop."));
  } else {
    createdNew = true;
    const { data: inserted, error: insErr } = await admin
      .from("businesses")
      .insert({
        name: cleanName,
        type: input.dbType,
        country: cleanCountry,
        currency: cleanCurrency,
        timezone: cleanTimezone,
        address: cleanCity || null,
        created_by: targetUser.id,
      })
      .select("id")
      .single();
    if (insErr || !inserted?.id) {
      if (
        insErr &&
        String(insErr.code ?? "") === "23502" &&
        String(insErr.message ?? "").includes("user_id")
      ) {
        throw new Error(
          "Database trigger handle_new_business requires the latest SQL migration before admin shop creation.",
        );
      }
      throw new Error(extractErrorMessage(insErr, "Could not create starter shop."));
    }
    existingBizId = String(inserted.id);
  }

  const { error: memErr } = await admin.from("user_businesses").upsert(
    {
      business_id: existingBizId,
      user_id: targetUser.id,
      role: "owner",
      status: "active",
    },
    { onConflict: "user_id,business_id" },
  );
  if (memErr) throw new Error(extractErrorMessage(memErr, "Could not assign shop ownership."));

  try {
    await admin.rpc("seed_business_defaults", { _business_id: existingBizId });
  } catch {
    // Non-fatal; trial, warehouse, and onboarding state are guaranteed below.
  }

  await ensureTrialSubscription(admin, existingBizId).catch(() => null);

  const { data: whRows } = await admin
    .from("warehouses")
    .select("id")
    .eq("business_id", existingBizId)
    .limit(1);
  if (!whRows?.length) {
    try {
      await admin.from("warehouses").insert({
        business_id: existingBizId,
        name: cleanName,
        location: cleanCity || null,
        type: "store",
        is_default: true,
        is_active: true,
      });
    } catch {
      // Non-fatal default location creation
    }
  }

  const { error: onbErr } = await admin.from("business_onboarding").upsert(
    {
      business_id: existingBizId,
      completed: false,
      completed_at: null,
      current_step: 1,
    },
    { onConflict: "business_id" },
  );
  if (onbErr) throw new Error(extractErrorMessage(onbErr, "Could not initialize onboarding."));

  await safeAuditLog(admin, {
    business_id: existingBizId,
    user_id: adminUserId,
    action: "admin_setup_business_starter",
    entity_type: "businesses",
    entity_id: existingBizId,
    metadata: {
      targetUserId: targetUser.id,
      targetEmail: targetUser.email,
      createdNew,
    },
  });

  return {
    ok: true,
    mode: "starter" as const,
    businessId: existingBizId,
    createdNew,
    onboardingUrl: `${appUrl}/setup`,
  };
}

export async function deleteUserAccountByAdmin(
  admin: AdminClient,
  callerUserId: string,
  targetUserId: string,
) {
  const inspection = await inspectUserDeletion(admin, callerUserId, targetUserId);
  if (inspection.isSelf) {
    throw new Error("You cannot delete your own active admin account.");
  }
  if (inspection.isActivePlatformAdmin) {
    throw new Error("Suspend or remove platform admin access before deleting this user.");
  }
  if (inspection.blockingBusinesses.length > 0) {
    const names = inspection.blockingBusinesses.map((b) => b.name).join(", ");
    throw new Error(
      `Transfer ownership or deactivate these businesses before deleting this user: ${names}.`,
    );
  }

  // Decouple optional foreign-key references before deleting the Supabase Auth record.
  try {
    const { error: nsaErr } = await admin
      .from("negative_stock_approvals")
      .update({ approved_by: null })
      .eq("approved_by", targetUserId);
    if (nsaErr && !isMissingRelationOrColumnError(nsaErr)) {
      // If approved_by is still NOT NULL on an un-migrated DB, deleteUser will surface a clear error.
    }
  } catch {
    // Table may not exist yet on partially migrated databases.
  }

  try {
    await admin
      .from("platform_admins")
      .delete()
      .eq("user_id", targetUserId)
      .neq("status", "active");
  } catch {
    // Non-fatal cleanup
  }

  const { error: memDelErr } = await admin
    .from("user_businesses")
    .delete()
    .eq("user_id", targetUserId);
  if (memDelErr) {
    throw new Error(extractErrorMessage(memDelErr, "Could not clear user memberships."));
  }

  const deleteUserFn = admin.auth?.admin?.deleteUser;
  if (typeof deleteUserFn === "function") {
    const { error: authDelErr } = await deleteUserFn.call(admin.auth.admin, targetUserId);
    if (authDelErr && !/not found|user_not_found/i.test(String(authDelErr.message ?? ""))) {
      throw new Error(
        extractErrorMessage(
          authDelErr,
          "Could not delete the authentication record. Apply pending database migrations and try again.",
        ),
      );
    }
  }

  const { error: profDelErr } = await admin.from("profiles").delete().eq("id", targetUserId);
  if (profDelErr) {
    throw new Error(extractErrorMessage(profDelErr, "Could not delete user profile."));
  }

  return { ok: true, deletedUserId: targetUserId };
}

export async function inviteMemberByAdmin(
  admin: AdminClient,
  adminUserId: string,
  input: { email: string; fullName?: string; role: "administrator" | "support" | "user" },
) {
  const email = input.email.trim().toLowerCase();
  if (!email || !email.includes("@")) throw new Error("Enter a valid email address.");

  const { data: profile } = await admin
    .from("profiles")
    .select("id, email")
    .eq("email", email)
    .maybeSingle();

  let targetUserId = profile?.id;

  if (!targetUserId) {
    const inviteUserByEmail = admin.auth?.admin?.inviteUserByEmail;
    if (typeof inviteUserByEmail === "function") {
      const { data: inviteRes, error: invErr } = await inviteUserByEmail.call(
        admin.auth.admin,
        email,
        {
          data: { full_name: input.fullName ?? null },
        },
      );
      if (!invErr && inviteRes?.user?.id) {
        targetUserId = inviteRes.user.id;
      }
    }

    if (!targetUserId) {
      const { data: newProf, error: pErr } = await admin
        .from("profiles")
        .insert({
          email,
          full_name: input.fullName?.trim() || null,
        })
        .select("id")
        .single();
      if (pErr) throw new Error(extractErrorMessage(pErr, "Could not create user profile."));
      targetUserId = newProf.id;
    }
  }

  if (input.role === "administrator") {
    const { promoteUserToPlatformAdmin } = await import("@/lib/admin-team.server");
    await promoteUserToPlatformAdmin(admin, adminUserId, {
      targetUserId,
      role: "operations",
    });
  }

  await safeAuditLog(admin, {
    user_id: adminUserId,
    action: "admin_invite_member",
    entity_type: "profiles",
    entity_id: targetUserId,
    metadata: { email, role: input.role },
  });

  const inviteLink = `${getCanonicalAppUrl()}/auth?email=${encodeURIComponent(email)}`;
  return { ok: true, userId: targetUserId, email, inviteLink };
}

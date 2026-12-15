export const MANUAL_GCASH_PROMO_SLUG = "all_access_1y" as const;
export const MANUAL_GCASH_PLAN_NAME = "Early Adopter Promo · Philippines (1 Year Full Access)";
export const MANUAL_GCASH_PRICE_PHP = 1000;
export const MANUAL_GCASH_TERM_MONTHS = 12;
export const MANUAL_GCASH_QR_IMAGE_PATH =
  "/assets/aistudio/GCash-MyQR-15122026083208.PNG_5b1aa2e0.jpg";
export const MANUAL_GCASH_ACCOUNT_LABEL = "MA***N C.";
export const MANUAL_GCASH_MOBILE_MASK = "+63 963 016 ••••";
export const MANUAL_GCASH_USER_ID_MASK = "•••••••••••6PJKTS";

export const MANUAL_PAYMENT_STATUSES = ["pending", "approved", "rejected"] as const;
export type ManualPaymentStatus = (typeof MANUAL_PAYMENT_STATUSES)[number];

export type ManualPaymentRequestRecord = {
  id: string;
  businessId: string;
  businessName: string;
  submittedByUserId: string | null;
  submitterName: string | null;
  submitterEmail: string | null;
  planSlug: string;
  amountPhp: number;
  currency: "PHP";
  termMonths: number;
  referenceNumber: string;
  receiptPath: string;
  receiptPreviewUrl?: string | null;
  status: ManualPaymentStatus;
  rejectionReason: string | null;
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  activatedPeriodStart: string | null;
  activatedPeriodEnd: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ManualPaymentSummaryCounts = {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
};

const PREVIEW_MANUAL_PAYMENTS_KEY = "daraven:preview:manual_payment_requests";
const memoryPreviewManualPayments = new Map<string, string>();

const PH_COUNTRY_VALUES = new Set(["PH", "PHL", "PHILIPPINES", "REPUBLIC OF THE PHILIPPINES"]);

export function isPhilippinesBusinessCountry(country: string | null | undefined): boolean {
  if (typeof country !== "string") return false;
  const clean = country.trim().toUpperCase();
  if (!clean) return false;
  return PH_COUNTRY_VALUES.has(clean);
}

export function resolveEffectiveBusinessCountry(sources: {
  businessCountry?: string | null;
  taxProfileCountry?: string | null;
  complianceJurisdiction?: string | null;
}): string {
  const candidates = [
    sources.businessCountry,
    sources.taxProfileCountry,
    sources.complianceJurisdiction,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim().toUpperCase();
    }
  }
  return "";
}

export function normalizeGcashReference(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "";
  return raw
    .trim()
    .replace(/[\s-]+/g, "")
    .toUpperCase();
}

export function isValidGcashReference(raw: string | null | undefined): boolean {
  const normalized = normalizeGcashReference(raw);
  return /^[A-Z0-9]{6,40}$/.test(normalized);
}

export function isValidReceiptPathForBusiness(
  receiptPath: string | null | undefined,
  businessId: string,
  options: { allowPreviewDataUrl?: boolean } = {},
): boolean {
  if (typeof receiptPath !== "string" || !businessId) return false;
  const trimmed = receiptPath.trim();
  if (!trimmed || trimmed.length > 500) {
    if (
      options.allowPreviewDataUrl &&
      /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
    ) {
      return trimmed.length <= 2_800_000;
    }
    return false;
  }
  if (/[\0\\]/.test(trimmed) || trimmed.includes("..")) return false;
  if (/^(https?:|javascript:|blob:|file:|\/\/)/i.test(trimmed)) return false;

  if (
    options.allowPreviewDataUrl &&
    /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
  ) {
    return true;
  }

  const expectedPrefix = `${businessId}/`;
  if (!trimmed.startsWith(expectedPrefix)) return false;
  const suffix = trimmed.slice(expectedPrefix.length);
  return /^[A-Za-z0-9/_.-]+\.(png|jpg|jpeg|webp)$/i.test(suffix);
}

export function normalizeManualPaymentStatus(raw: unknown): ManualPaymentStatus {
  const s = String(raw ?? "pending")
    .trim()
    .toLowerCase();
  if (s === "approved" || s === "rejected") return s;
  return "pending";
}

export function sortManualPaymentsNewestFirst(
  items: ManualPaymentRequestRecord[],
): ManualPaymentRequestRecord[] {
  return [...items].sort((a, b) => {
    const aTime = new Date(a.createdAt).getTime();
    const bTime = new Date(b.createdAt).getTime();
    return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
  });
}

export function computeManualPaymentCounts(
  items: readonly ManualPaymentRequestRecord[],
): ManualPaymentSummaryCounts {
  let pending = 0;
  let approved = 0;
  let rejected = 0;
  for (const item of items) {
    if (item.status === "pending") pending += 1;
    else if (item.status === "approved") approved += 1;
    else if (item.status === "rejected") rejected += 1;
  }
  return {
    total: items.length,
    pending,
    approved,
    rejected,
  };
}

export function addMonthsClamped(base: Date, months: number): Date {
  const d = new Date(base.getTime());
  const originalDay = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  if (d.getUTCDate() < originalDay) {
    d.setUTCDate(0);
  }
  return d;
}

export function computeManualApprovalPeriod(
  now: Date,
  currentSub: { status?: string | null; current_period_end?: string | null } | null | undefined,
): { start: Date; end: Date } {
  const existingEnd =
    currentSub?.status === "active" && currentSub.current_period_end
      ? new Date(currentSub.current_period_end)
      : null;
  const start =
    existingEnd && !Number.isNaN(existingEnd.getTime()) && existingEnd > now ? existingEnd : now;
  const end = addMonthsClamped(start, MANUAL_GCASH_TERM_MONTHS);
  return { start, end };
}

function readPreviewStorage(key: string): string | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // Fallback to memory store
  }
  return memoryPreviewManualPayments.get(key) ?? null;
}

function writePreviewStorage(key: string, value: string): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(key, value);
      return;
    }
  } catch {
    // Fallback to memory store
  }
  memoryPreviewManualPayments.set(key, value);
}

export function listPreviewManualPayments(): ManualPaymentRequestRecord[] {
  const raw = readPreviewStorage(PREVIEW_MANUAL_PAYMENTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortManualPaymentsNewestFirst(
      parsed.filter((r) => r && typeof r.id === "string" && typeof r.businessId === "string"),
    );
  } catch {
    return [];
  }
}

export function getLatestPreviewManualPaymentForBusiness(
  businessId: string,
): ManualPaymentRequestRecord | null {
  return listPreviewManualPayments().find((r) => r.businessId === businessId) ?? null;
}

export function submitPreviewManualPayment(input: {
  businessId: string;
  businessName: string;
  country: string | null | undefined;
  submittedByUserId: string | null;
  submitterName: string | null;
  submitterEmail: string | null;
  referenceNumber: string;
  receiptPath: string;
}): ManualPaymentRequestRecord {
  if (!isPhilippinesBusinessCountry(input.country)) {
    throw new Error("Manual GCash Early Adopter Promo is only available for Philippines shops.");
  }
  const normalizedRef = normalizeGcashReference(input.referenceNumber);
  if (!isValidGcashReference(normalizedRef)) {
    throw new Error("Enter a valid GCash reference number (6–40 letters or digits).");
  }
  if (
    !isValidReceiptPathForBusiness(input.receiptPath, input.businessId, {
      allowPreviewDataUrl: true,
    })
  ) {
    throw new Error("Upload a valid receipt screenshot (PNG, JPG, or WEBP).");
  }

  const existing = listPreviewManualPayments();
  if (existing.some((r) => r.businessId === input.businessId && r.status === "pending")) {
    throw new Error("You already have a pending Manual GCash payment awaiting verification.");
  }
  if (
    existing.some(
      (r) =>
        normalizeGcashReference(r.referenceNumber) === normalizedRef &&
        (r.status === "pending" || r.status === "approved"),
    )
  ) {
    throw new Error("This GCash reference number has already been submitted.");
  }

  const nowIso = new Date().toISOString();
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `mgc-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

  const record: ManualPaymentRequestRecord = {
    id,
    businessId: input.businessId,
    businessName: input.businessName || "Preview Shop",
    submittedByUserId: input.submittedByUserId,
    submitterName: input.submitterName,
    submitterEmail: input.submitterEmail,
    planSlug: MANUAL_GCASH_PROMO_SLUG,
    amountPhp: MANUAL_GCASH_PRICE_PHP,
    currency: "PHP",
    termMonths: MANUAL_GCASH_TERM_MONTHS,
    referenceNumber: normalizedRef,
    receiptPath: input.receiptPath,
    receiptPreviewUrl: input.receiptPath.startsWith("data:image/") ? input.receiptPath : null,
    status: "pending",
    rejectionReason: null,
    reviewedByUserId: null,
    reviewedAt: null,
    activatedPeriodStart: null,
    activatedPeriodEnd: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  writePreviewStorage(
    PREVIEW_MANUAL_PAYMENTS_KEY,
    JSON.stringify(sortManualPaymentsNewestFirst([record, ...existing])),
  );
  return record;
}

export function reviewPreviewManualPayment(input: {
  requestId: string;
  decision: "approved" | "rejected";
  rejectionReason?: string;
  reviewerUserId?: string | null;
}): ManualPaymentRequestRecord {
  const existing = listPreviewManualPayments();
  const target = existing.find((r) => r.id === input.requestId);
  if (!target) throw new Error("Manual payment request not found.");
  if (target.status !== "pending") {
    throw new Error(`This payment request has already been ${target.status}.`);
  }

  const now = new Date();
  const nowIso = now.toISOString();

  if (input.decision === "rejected") {
    const cleanReason = (input.rejectionReason ?? "").trim();
    if (cleanReason.length < 3) {
      throw new Error("Enter a brief rejection reason for the shop owner.");
    }
    const updated: ManualPaymentRequestRecord = {
      ...target,
      status: "rejected",
      rejectionReason: cleanReason.slice(0, 500),
      reviewedByUserId: input.reviewerUserId ?? null,
      reviewedAt: nowIso,
      updatedAt: nowIso,
    };
    writePreviewStorage(
      PREVIEW_MANUAL_PAYMENTS_KEY,
      JSON.stringify(existing.map((r) => (r.id === input.requestId ? updated : r))),
    );
    return updated;
  }

  const period = computeManualApprovalPeriod(now, null);
  const updated: ManualPaymentRequestRecord = {
    ...target,
    status: "approved",
    rejectionReason: null,
    reviewedByUserId: input.reviewerUserId ?? null,
    reviewedAt: nowIso,
    activatedPeriodStart: period.start.toISOString(),
    activatedPeriodEnd: period.end.toISOString(),
    updatedAt: nowIso,
  };
  writePreviewStorage(
    PREVIEW_MANUAL_PAYMENTS_KEY,
    JSON.stringify(existing.map((r) => (r.id === input.requestId ? updated : r))),
  );
  return updated;
}

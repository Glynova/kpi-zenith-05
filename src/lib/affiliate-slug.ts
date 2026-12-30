/**
 * Pure partner referral username slug normalization, validation, and reserved-route checks.
 * Shared across client preview/validation, route guards, and server endpoints.
 */

export const REFERRAL_SLUG_MIN_LENGTH = 3;
export const REFERRAL_SLUG_MAX_LENGTH = 30;

/**
 * Top-level route segments, public assets, and system words that a partner
 * may never claim as their root `daraven.com/<username>` path.
 */
export const RESERVED_REFERRAL_SLUGS = new Set<string>([
  // Root & marketing routes
  "index",
  "website",
  "pricing",
  "terms",
  "privacy",
  "inventory-management-software-philippines",
  // Auth, onboarding & portal entries
  "auth",
  "login",
  "signin",
  "sign-in",
  "signup",
  "sign-up",
  "check-email",
  "forgot-password",
  "reset-password",
  "signed-out",
  "admin",
  "affiliate",
  "invite",
  "r",
  "api",
  "onboarding",
  "setup",
  "tour",
  // Authenticated ERP shell routes
  "analytics",
  "ar-aging",
  "attendance",
  "audit-logs",
  "backup",
  "batches",
  "billing",
  "bulk-edit",
  "cash-drawer",
  "cash-flow",
  "cashier-home",
  "categories",
  "commerce",
  "customer-statement",
  "customers",
  "daily-close",
  "dashboard",
  "employees",
  "expenses",
  "gift-cards",
  "help",
  "inventory",
  "invoices",
  "loyalty",
  "money",
  "more",
  "notifications",
  "offline-queue",
  "open-day",
  "payables",
  "payroll",
  "platform-billing",
  "pos",
  "print-labels",
  "products",
  "promos",
  "purchase-orders",
  "receivables",
  "recipes",
  "reports",
  "restock",
  "sales",
  "search",
  "serials",
  "settings",
  "stock",
  "stock-counts",
  "supplier-returns",
  "suppliers",
  "tables",
  "tax",
  "text-size",
  "transfers",
  "units",
  "upgrade",
  "variants",
  "wastage",
  // Static assets & common reserved system terms
  "assets",
  "static",
  "public",
  "robots.txt",
  "sitemap.xml",
  "site.webmanifest",
  "favicon.ico",
  "favicon.png",
  "apple-touch-icon.png",
  "manifest.json",
  "well-known",
  "app",
  "www",
  "daraven",
  "login",
  "logout",
  "signin",
  "sign-in",
  "signup",
  "sign-up",
  "register",
  "account",
  "accounts",
  "partner",
  "partners",
  "referral",
  "referrals",
  "support",
  "status",
  "health",
  "docs",
  "blog",
  "about",
  "contact",
  "home",
  "null",
  "undefined",
]);

/** Clean live draft input into lowercase `[a-z0-9-]` characters while typing. */
export function sanitizeReferralSlugDraft(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trimStart()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "")
    .slice(0, REFERRAL_SLUG_MAX_LENGTH);
}

export type ReferralSlugValidation = { ok: true; slug: string } | { ok: false; error: string };

/** Strict validation for user-submitted or server-received partner username slugs. */
export function validateReferralSlug(raw: string): ReferralSlugValidation {
  const cleaned = raw.trim().replace(/^@+/, "").toLowerCase();
  if (!cleaned) {
    return { ok: false, error: "Enter a username for your referral link." };
  }
  if (cleaned.length < REFERRAL_SLUG_MIN_LENGTH) {
    return {
      ok: false,
      error: `Username must be at least ${REFERRAL_SLUG_MIN_LENGTH} characters.`,
    };
  }
  if (cleaned.length > REFERRAL_SLUG_MAX_LENGTH) {
    return {
      ok: false,
      error: `Username must be ${REFERRAL_SLUG_MAX_LENGTH} characters or less.`,
    };
  }
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(cleaned) || cleaned.includes("--")) {
    return {
      ok: false,
      error: "Use lowercase letters, numbers, and single hyphens between words only.",
    };
  }
  if (RESERVED_REFERRAL_SLUGS.has(cleaned)) {
    return {
      ok: false,
      error: "That username is reserved. Please pick another one.",
    };
  }
  return { ok: true, slug: cleaned };
}

function clipSlug(slug: string, maxLen = REFERRAL_SLUG_MAX_LENGTH): string {
  return slug.slice(0, maxLen).replace(/-+$/g, "");
}

/**
 * Converts a partner's display name (e.g. "Maria Santos Café") into a clean,
 * non-reserved base username slug suitable for `daraven.com/<username>`.
 */
export function deriveBaseReferralSlug(name: string, fallbackSeed?: string): string {
  const normalizedName = sanitizeReferralSlugDraft(name).replace(/^-+|-+$/g, "");
  const normalizedFallback = sanitizeReferralSlugDraft(fallbackSeed ?? "").replace(/^-+|-+$/g, "");

  let candidate = normalizedName;
  if (candidate.length < REFERRAL_SLUG_MIN_LENGTH) {
    if (candidate && normalizedFallback) {
      candidate = `${candidate}-${normalizedFallback}`;
    } else if (candidate) {
      candidate = `${candidate}-partner`;
    } else if (normalizedFallback.length >= REFERRAL_SLUG_MIN_LENGTH) {
      candidate = normalizedFallback;
    } else {
      candidate = "daraven-partner";
    }
  }

  candidate = clipSlug(candidate, REFERRAL_SLUG_MAX_LENGTH);
  if (candidate.length < REFERRAL_SLUG_MIN_LENGTH) {
    candidate = "daraven-partner";
  }

  if (RESERVED_REFERRAL_SLUGS.has(candidate)) {
    const suffix = "-partner";
    candidate = `${clipSlug(candidate, REFERRAL_SLUG_MAX_LENGTH - suffix.length)}${suffix}`.replace(
      /^-+/,
      "",
    );
    if (RESERVED_REFERRAL_SLUGS.has(candidate) || candidate.length < REFERRAL_SLUG_MIN_LENGTH) {
      candidate = "daraven-partner";
    }
  }

  return candidate;
}

/** Ordered candidate slugs for deterministic collision resolution (`slug`, `slug-2`, ...). */
export function buildCandidateReferralSlugs(
  name: string,
  fallbackSeed?: string,
  attempts = 20,
): string[] {
  const base = deriveBaseReferralSlug(name, fallbackSeed);
  const out: string[] = [base];
  for (let i = 2; i <= attempts; i++) {
    const suffix = `-${i}`;
    const stem = clipSlug(base, REFERRAL_SLUG_MAX_LENGTH - suffix.length);
    const next = `${stem}${suffix}`;
    if (!RESERVED_REFERRAL_SLUGS.has(next) && !out.includes(next)) {
      out.push(next);
    }
  }
  return out;
}

export const DARAVEN_PRODUCTION_URL = "https://daraven.com";

export function isDaravenHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return host === "daraven.com" || host.endsWith(".daraven.com");
}

/**
 * Ensures partner referral links always use `https://daraven.com` (or an HTTPS
 * `*.daraven.com` subdomain), rejecting Supabase project URLs, localhost, and
 * preview origins even when misconfigured in `VITE_PUBLIC_APP_URL`.
 */
export function resolveDaravenReferralOrigin(candidate?: string | null): string {
  if (!candidate || typeof candidate !== "string") return DARAVEN_PRODUCTION_URL;
  const trimmed = candidate.trim();
  if (!trimmed) return DARAVEN_PRODUCTION_URL;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      !isDaravenHostname(parsed.hostname)
    ) {
      return DARAVEN_PRODUCTION_URL;
    }
    return parsed.origin;
  } catch {
    return DARAVEN_PRODUCTION_URL;
  }
}

/**
 * Builds the public partner referral URL under `https://daraven.com/<username>`,
 * falling back to `displayName` derivation when provided and to `/r/<code>` only
 * when neither slug nor display name is supplied.
 */
export function buildPartnerReferralUrlFromParts(
  origin: string,
  partner: {
    referralSlug?: string | null;
    referralCode?: string | null;
    displayName?: string | null;
  },
): string {
  const safeOrigin = resolveDaravenReferralOrigin(origin);
  const rawSlug = partner.referralSlug?.trim();
  if (rawSlug) {
    const check = validateReferralSlug(rawSlug);
    if (check.ok) {
      return `${safeOrigin}/${check.slug}`;
    }
  }
  const cleanName = partner.displayName?.trim();
  if (cleanName) {
    const derived = deriveBaseReferralSlug(cleanName, partner.referralCode ?? undefined);
    return `${safeOrigin}/${derived}`;
  }
  const code = (partner.referralCode ?? "").trim();
  return `${safeOrigin}/r/${code}`;
}

export function normalizeNewBusinessFlag(raw: unknown): "1" | undefined {
  return raw === "1" || raw === 1 || raw === '"1"' || raw === "true" || raw === true
    ? "1"
    : undefined;
}

export const SUPPORTED_OTP_TYPES = [
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
] as const;

export type SupportedOtpType = (typeof SUPPORTED_OTP_TYPES)[number];

export function parseCallbackOtpParams(search: string): {
  tokenHash: string;
  type: SupportedOtpType;
} | null {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const tokenHash = params.get("token_hash")?.trim();
  const rawType = params.get("type")?.trim().toLowerCase();
  if (!tokenHash || !rawType) return null;
  if (!(SUPPORTED_OTP_TYPES as readonly string[]).includes(rawType)) return null;
  return { tokenHash, type: rawType as SupportedOtpType };
}

export function isRecoveryCallbackUrl(search: string, hash = ""): boolean {
  const cleanSearch = search.startsWith("?") ? search.slice(1) : search;
  const searchParams = new URLSearchParams(cleanSearch);
  if (searchParams.get("type")?.trim().toLowerCase() === "recovery") return true;

  const cleanHash = hash.startsWith("#") ? hash.slice(1) : hash;
  if (!cleanHash) return false;
  const hashParams = new URLSearchParams(cleanHash);
  return hashParams.get("type")?.trim().toLowerCase() === "recovery";
}

export type CheckEmailSearch = {
  email?: string;
  purpose?: "signup" | "reset";
  ref?: string;
};

export function normalizeCheckEmailSearch(
  search: Record<string, unknown>,
  sanitizeRef: (val: string | null) => string | null,
): CheckEmailSearch {
  const out: CheckEmailSearch = {};
  if (typeof search.email === "string" && search.email.trim()) {
    out.email = search.email.trim();
  }
  if (search.purpose === "signup" || search.purpose === "reset") {
    out.purpose = search.purpose;
  }
  const cleanRef = sanitizeRef(typeof search.ref === "string" ? search.ref : null);
  if (cleanRef) {
    out.ref = cleanRef;
  }
  return out;
}

export type CanonicalAuthMode = "signin" | "signup";

export function normalizeAuthMode(raw: unknown): CanonicalAuthMode | undefined {
  if (typeof raw !== "string") return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "signup" || normalized === "sign-up") return "signup";
  if (normalized === "signin" || normalized === "sign-in" || normalized === "login") {
    return "signin";
  }
  return undefined;
}

export function buildAuthRedirectSearch(
  search: Record<string, unknown>,
  mode: CanonicalAuthMode,
  opts: {
    isValidPlan: (plan: string) => boolean;
    sanitizeRef: (val: string | null) => string | null;
  },
): { mode: CanonicalAuthMode; plan?: string; ref?: string } {
  const out: { mode: CanonicalAuthMode; plan?: string; ref?: string } = { mode };
  if (typeof search.plan === "string" && opts.isValidPlan(search.plan)) {
    out.plan = search.plan;
  }
  const cleanRef = opts.sanitizeRef(typeof search.ref === "string" ? search.ref : null);
  if (cleanRef) {
    out.ref = cleanRef;
  }
  return out;
}

export interface ParsedAdminRedirect {
  to: string;
  search?: Record<string, string>;
  hash?: string;
}

const INTERNAL_ORIGIN_BASE = "https://daraven.local";

export function parseSafeAdminRedirect(raw: unknown): ParsedAdminRedirect | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    !trimmed.startsWith("/admin") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    trimmed.includes("\0")
  ) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, INTERNAL_ORIGIN_BASE);
  } catch {
    return null;
  }

  if (parsed.origin !== INTERNAL_ORIGIN_BASE) return null;
  if (parsed.pathname !== "/admin" && !parsed.pathname.startsWith("/admin/")) return null;
  if (parsed.pathname === "/admin/login" || parsed.pathname.startsWith("/admin/login/")) {
    return null;
  }

  const search: Record<string, string> = {};
  parsed.searchParams.forEach((value, key) => {
    if (key) search[key] = value;
  });

  const hash = parsed.hash ? parsed.hash.slice(1) : "";
  return {
    to: parsed.pathname,
    ...(Object.keys(search).length > 0 ? { search } : {}),
    ...(hash ? { hash } : {}),
  };
}

export function sanitizeAdminRedirectParam(raw: unknown): string | undefined {
  const parsed = parseSafeAdminRedirect(raw);
  if (!parsed) return undefined;
  const params = new URLSearchParams(parsed.search ?? {});
  const qs = params.toString();
  return `${parsed.to}${qs ? `?${qs}` : ""}${parsed.hash ? `#${parsed.hash}` : ""}`;
}

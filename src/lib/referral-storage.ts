/**
 * Browser-side referral capture.
 *
 * The stored code is only a *hint*: real attribution is persisted server-side
 * against the business row the moment a workspace is created, so it never
 * depends solely on cookies or localStorage surviving across devices.
 */
const KEY = "daraven-referral";
const VISITOR_KEY = "daraven-visitor-id";

type StoredReferral = { code: string; at: number };

export function sanitizeReferralHint(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^@+/, "");
  if (cleaned.length < 2 || cleaned.length > 64) return null;
  return cleaned;
}

export function readReferralCookie(cookieHeader?: string): string | null {
  const rawCookie =
    cookieHeader ?? (typeof document !== "undefined" ? document.cookie : undefined) ?? "";
  if (!rawCookie) return null;
  for (const part of rawCookie.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name !== KEY) continue;
    const rawVal = part.slice(eqIdx + 1).trim();
    try {
      return sanitizeReferralHint(decodeURIComponent(rawVal));
    } catch {
      return sanitizeReferralHint(rawVal);
    }
  }
  return null;
}

export function storeReferralCode(code: string) {
  const clean = sanitizeReferralHint(code);
  if (!clean || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ code: clean, at: Date.now() } satisfies StoredReferral),
    );
  } catch {
    /* localStorage disabled — fall through to cookie */
  }
  try {
    // Mirrored as a cookie so browser reloads, OAuth redirects, and SSR also retain it.
    document.cookie = `${KEY}=${encodeURIComponent(clean)}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
  } catch {
    /* cookie writes unavailable */
  }
}

export function readReferralCode(maxAgeDays = 30): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredReferral;
      const clean = sanitizeReferralHint(parsed?.code);
      if (
        clean &&
        typeof parsed.at === "number" &&
        Date.now() - parsed.at <= maxAgeDays * 86_400_000
      ) {
        return clean;
      }
    }
  } catch {
    /* ignore malformed localStorage entry and fall back to cookie */
  }
  return readReferralCookie();
}

export function clearReferralCode() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
  try {
    document.cookie = `${KEY}=; path=/; max-age=0`;
  } catch {
    /* noop */
  }
}

export function getOrCreateReferralVisitorToken(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const existing = window.localStorage.getItem(VISITOR_KEY);
    if (existing && existing.length >= 8 && existing.length <= 128) {
      return existing;
    }
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(VISITOR_KEY, generated);
    return generated;
  } catch {
    return undefined;
  }
}

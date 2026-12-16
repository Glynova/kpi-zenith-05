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

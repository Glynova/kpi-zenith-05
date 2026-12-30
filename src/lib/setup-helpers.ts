/* eslint-disable @typescript-eslint/no-explicit-any */
import { getCountryPack } from "@/lib/tax/packs";
import type { CountryCode, TaxStatus } from "@/lib/tax/types";

export type ExtractedErrorDetails = {
  message: string;
  code?: string;
  details?: string;
  hint?: string;
};

function unwrapErrorFields(
  err: unknown,
  depth = 0,
  seen = new Set<unknown>(),
): {
  message?: string;
  details?: string;
  hint?: string;
  code?: string;
  status?: number;
  statusText?: string;
} {
  if (!err || depth > 4 || seen.has(err)) return {};
  seen.add(err);

  if (typeof err === "string") {
    const trimmed = err.trim();
    return trimmed ? { message: trimmed } : {};
  }

  if (typeof err !== "object") return {};

  const rec = err as Record<string, unknown>;
  const rawMessage =
    err instanceof Error
      ? err.message.trim()
      : typeof rec.message === "string"
        ? rec.message.trim()
        : "";
  const altMessage =
    typeof rec.error_description === "string"
      ? rec.error_description.trim()
      : typeof rec.msg === "string"
        ? rec.msg.trim()
        : typeof rec.error === "string"
          ? rec.error.trim()
          : "";
  const message = rawMessage || altMessage || undefined;
  const details =
    typeof rec.details === "string" && rec.details.trim() ? rec.details.trim() : undefined;
  const hint = typeof rec.hint === "string" && rec.hint.trim() ? rec.hint.trim() : undefined;
  const code =
    typeof rec.code === "string" && rec.code.trim()
      ? rec.code.trim()
      : typeof rec.code === "number"
        ? String(rec.code)
        : undefined;
  const status =
    typeof rec.status === "number" && Number.isFinite(rec.status)
      ? rec.status
      : typeof rec.statusCode === "number" && Number.isFinite(rec.statusCode)
        ? rec.statusCode
        : undefined;
  const statusText =
    typeof rec.statusText === "string" && rec.statusText.trim() ? rec.statusText.trim() : undefined;

  const nestedSources = [
    typeof rec.error === "object" ? rec.error : null,
    "cause" in rec ? rec.cause : null,
  ];
  for (const nested of nestedSources) {
    if (!nested) continue;
    const inner = unwrapErrorFields(nested, depth + 1, seen);
    return {
      message: message || inner.message,
      details: details || inner.details,
      hint: hint || inner.hint,
      code: code || inner.code,
      status: status ?? inner.status,
      statusText: statusText || inner.statusText,
    };
  }

  return { message, details, hint, code, status, statusText };
}

export function extractErrorDetails(
  err: unknown,
  fallback = "Something went wrong.",
): ExtractedErrorDetails {
  const parsed = unwrapErrorFields(err);
  let baseMsg = parsed.message || "";
  if (!baseMsg && parsed.details) baseMsg = parsed.details;
  if (!baseMsg && parsed.hint) baseMsg = parsed.hint;
  if (!baseMsg && parsed.statusText) {
    baseMsg = parsed.status ? `HTTP ${parsed.status} ${parsed.statusText}` : parsed.statusText;
  }
  if (!baseMsg && parsed.status) {
    baseMsg = `Request failed with HTTP ${parsed.status}`;
  }
  if (!baseMsg && parsed.code) {
    baseMsg = `Database or network error (${parsed.code})`;
  }

  const resolvedMessage = baseMsg || fallback;
  const withDetails =
    parsed.details && resolvedMessage && !resolvedMessage.includes(parsed.details)
      ? `${resolvedMessage} (${parsed.details})`
      : resolvedMessage;

  return {
    message: withDetails,
    ...(parsed.code ? { code: parsed.code } : {}),
    ...(parsed.details ? { details: parsed.details } : {}),
    ...(parsed.hint ? { hint: parsed.hint } : {}),
  };
}

export function extractErrorMessage(err: unknown, fallback = "Something went wrong."): string {
  return extractErrorDetails(err, fallback).message;
}

export function generateBusinessUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // RFC 4122 v4 fallback for environments without crypto.randomUUID
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function isServerSetupUnavailableError(err: unknown): boolean {
  const msg = extractErrorMessage(err, "").toLowerCase();
  const status =
    err && typeof err === "object" && "status" in err
      ? Number((err as Record<string, unknown>).status)
      : NaN;
  return (
    status === 500 ||
    msg.includes("missing supabase environment variable") ||
    msg.includes("supabase connection is not configured") ||
    msg.includes("connect supabase in lovable cloud") ||
    msg.includes("internal server error") ||
    msg.includes("http 500") ||
    msg.includes("status 500") ||
    msg.includes("failed to fetch") ||
    msg.includes("network request failed") ||
    msg.includes("networkerror") ||
    msg.includes("load failed") ||
    msg.includes("unauthorized: no authorization header") ||
    msg.includes("unauthorized: no request headers") ||
    msg.includes("unauthorized: invalid token")
  );
}

export function isTriggerNullUserIdError(err: unknown): boolean {
  const rec = (err && typeof err === "object" ? err : {}) as Record<string, unknown>;
  const code = String(rec.code ?? "");
  const msg = extractErrorMessage(err, "").toLowerCase();
  return (
    (code === "23502" && msg.includes("user_id")) ||
    (msg.includes('null value in column "user_id"') && msg.includes("user_businesses"))
  );
}

export function deriveOnboardingTaxSummary(
  packCountryCode: CountryCode,
  taxStatus: TaxStatus,
): {
  taxName: string;
  taxRate: number;
  taxInclusive: boolean;
  isPhVat: boolean;
  complianceVatType: "vat" | "vat_exempt" | "non_vat";
} {
  const pack = getCountryPack(packCountryCode);

  let taxName = "Tax";
  let taxRate = 0;
  let taxInclusive = false;

  if (packCountryCode === "PH" && taxStatus === "vat_registered") {
    taxName = "VAT";
    taxRate = 12;
    taxInclusive = true;
  } else if (packCountryCode === "SG" && taxStatus === "gst_registered") {
    taxName = "GST";
    taxRate = 9;
    taxInclusive = true;
  } else if (packCountryCode === "US" && taxStatus === "sales_tax_registered") {
    taxName = "Sales tax";
    taxRate = Number(pack.statutoryConfig.standardRate ?? 8.25);
    taxInclusive = false;
  } else if (packCountryCode === "XX" && taxStatus === "vat_registered") {
    taxName = "VAT / GST";
    taxRate = Number(pack.statutoryConfig.standardRate ?? 10);
    taxInclusive = true;
  }

  const isPhVat = packCountryCode === "PH" && taxStatus === "vat_registered";
  const complianceVatType: "vat" | "vat_exempt" | "non_vat" =
    packCountryCode === "PH"
      ? isPhVat
        ? "vat"
        : taxStatus === "exempt"
          ? "vat_exempt"
          : "non_vat"
      : taxStatus === "exempt"
        ? "vat_exempt"
        : "non_vat";

  return {
    taxName,
    taxRate,
    taxInclusive,
    isPhVat,
    complianceVatType,
  };
}

export async function insertBusinessMinimalWithMembership(
  client: {
    from: (table: string) => any;
  },
  userId: string,
  payload: {
    name: string;
    type: string;
    country: string;
    currency: string;
    timezone: string;
    address: string | null;
  },
): Promise<string> {
  const createdBizId = generateBusinessUuid();
  const { error: insertErr } = await client.from("businesses").insert({
    id: createdBizId,
    name: payload.name,
    type: payload.type,
    country: payload.country,
    currency: payload.currency,
    timezone: payload.timezone,
    address: payload.address,
    created_by: userId,
  });

  if (insertErr) {
    throw new Error(extractErrorMessage(insertErr, "Could not create shop."));
  }

  // Allow the AFTER INSERT handle_new_business_trg trigger to satisfy ownership first;
  // only insert membership explicitly if no row is present yet.
  const { data: existingMembership } = await client
    .from("user_businesses")
    .select("id")
    .eq("business_id", createdBizId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!existingMembership?.id) {
    const { error: memErr } = await client.from("user_businesses").insert({
      business_id: createdBizId,
      user_id: userId,
      role: "owner",
      status: "active",
    });
    const code = String((memErr as Record<string, unknown> | null | undefined)?.code ?? "");
    if (memErr && code !== "23505") {
      throw new Error(extractErrorMessage(memErr, "Could not assign shop ownership."));
    }
  }

  return createdBizId;
}

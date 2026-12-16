/* eslint-disable @typescript-eslint/no-explicit-any */
import { getCountryPack } from "@/lib/tax/packs";
import type { CountryCode, TaxStatus } from "@/lib/tax/types";

export function extractErrorMessage(err: unknown, fallback = "Something went wrong."): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  if (typeof err === "string" && err.trim()) {
    return err.trim();
  }
  if (err && typeof err === "object") {
    const rec = err as Record<string, unknown>;
    const msg = typeof rec.message === "string" ? rec.message.trim() : "";
    const details = typeof rec.details === "string" ? rec.details.trim() : "";
    const hint = typeof rec.hint === "string" ? rec.hint.trim() : "";
    if (msg) {
      if (details && !msg.includes(details)) return `${msg} (${details})`;
      return msg;
    }
    if (details) return details;
    if (hint) return hint;
  }
  return fallback;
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

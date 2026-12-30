import { z } from "zod";

export type PaymentReferenceKind = "ewallet" | "card";

export type PaymentReferenceSource = "qr_url" | "labeled_text" | "raw_code" | "ai_receipt";

export type PaymentReferenceExtraction = {
  referenceNumber: string | null;
  provider: string | null;
  source: PaymentReferenceSource | null;
};

export type ReceiptAiExtractionResult = {
  referenceNumber: string | null;
  provider: string | null;
  amountPhp: number | null;
  confidence: "high" | "medium" | "low";
  reason: string | null;
};

const PROVIDER_KEYWORDS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bvisa\b/i, label: "Visa" },
  { pattern: /\bmaster\s*card\b/i, label: "Mastercard" },
  { pattern: /\b(?:amex|american\s+express)\b/i, label: "Amex" },
  { pattern: /\bjcb\b/i, label: "JCB" },
  { pattern: /\bunion\s*pay\b/i, label: "UnionPay" },
  { pattern: /\bgcash\b/i, label: "GCash" },
  { pattern: /\b(?:maya|paymaya)\b/i, label: "Maya" },
  { pattern: /\binstapay\b/i, label: "InstaPay" },
  { pattern: /\bpesonet\b/i, label: "PESONet" },
  { pattern: /\bqr\s*ph\b/i, label: "QR Ph" },
  { pattern: /\bgotyme\b/i, label: "GoTyme" },
  { pattern: /\bseabank\b/i, label: "SeaBank" },
  { pattern: /\bbpi\b/i, label: "BPI" },
  { pattern: /\bbdo\b/i, label: "BDO" },
  { pattern: /\bunionbank\b/i, label: "UnionBank" },
  { pattern: /\bmetrobank\b/i, label: "Metrobank" },
  { pattern: /\blandbank\b/i, label: "LandBank" },
];

const QUERY_PARAM_KEYS = [
  "ref",
  "refno",
  "ref_no",
  "reference",
  "reference_no",
  "reference_number",
  "referencenumber",
  "referenceid",
  "reference_id",
  "referencecode",
  "reference_code",
  "txn",
  "txnid",
  "txn_id",
  "transaction_id",
  "transactionid",
  "trace",
  "traceno",
  "trace_no",
  "rrn",
  "approval_code",
  "auth_code",
];

const JSON_FIELD_KEYS = [
  "referenceNumber",
  "reference_number",
  "referenceNo",
  "reference_no",
  "referenceId",
  "reference_id",
  "refNo",
  "ref_no",
  "ref",
  "traceNo",
  "trace_no",
  "transactionId",
  "transaction_id",
  "approvalCode",
  "rrn",
];

const LABELED_REFERENCE_PATTERNS: RegExp[] = [
  /(?:gcash\s+|maya\s+|instapay\s+|pesonet\s+|bank\s+)?ref(?:erence)?\.?\s*(?:no\.?|number|id|code|#)?\s*[:#-]?\s*([A-Z0-9](?:[A-Z0-9 -]{4,40}[A-Z0-9]))/i,
  /(?:trace\s*(?:no\.?|number|#)?|rrn|approval\s*code|confirmation\s*(?:no\.?|code|id)|auth(?:orization)?\s*code)\s*[:#-]?\s*([A-Z0-9](?:[A-Z0-9 -]{4,40}[A-Z0-9]))/i,
  /(?:trans(?:action)?\s*(?:id|no\.?|number|code)|txn\s*(?:id|no\.?))\s*[:#-]?\s*([A-Z0-9](?:[A-Z0-9 -]{4,40}[A-Z0-9]))/i,
];

const CURRENCY_PREFIX_RE = /^(?:php|usd|eur|sgd|p)\s*[\d,.]+$/i;
const DECIMAL_MONEY_RE = /^\d+\.\d{2}$/;
const PURE_DATE_RE = /^(?:\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{4}[-/]\d{1,2}[-/]\d{1,2})$/;

export function detectPaymentProvider(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  for (const entry of PROVIDER_KEYWORDS) {
    if (entry.pattern.test(trimmed)) {
      return entry.label;
    }
  }
  return null;
}

/**
 * Normalizes extracted or pasted payment reference codes by collapsing internal
 * spacing inside digit groups (e.g., "9012 345 678901" -> "9012345678901")
 * while keeping hyphens in alphanumeric bank/trace codes intact.
 */
export function normalizePaymentReference(raw: string): string {
  const trimmed = raw
    .trim()
    .replace(/^["'`]+|["'`,.;:!?]+$/g, "")
    .replace(/\s+/g, " ");
  if (!trimmed) return "";

  // Remove internal whitespace when the token consists purely of grouped digits/alphanumerics
  // separated by spaces (common on GCash "Ref No. 9012 345 678901" receipts).
  const firstSegment = trimmed.split(/(?:\r?\n|\t)/)[0] ?? "";
  const compact = firstSegment.replace(/\s+/g, "");
  if (/^[A-Za-z0-9][A-Za-z0-9-]{3,47}$/.test(compact)) {
    return compact;
  }
  return firstSegment.trim();
}

export function isValidPaymentReferenceToken(candidate: string): boolean {
  const clean = normalizePaymentReference(candidate);
  if (clean.length < 5 || clean.length > 48) return false;
  if (!/[0-9]/.test(clean) && clean.length < 6) return false;
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(clean)) return false;
  if (CURRENCY_PREFIX_RE.test(clean) || DECIMAL_MONEY_RE.test(clean) || PURE_DATE_RE.test(clean)) {
    return false;
  }
  return true;
}

function stopAtTrailingLabelWords(rawCapture: string): string {
  // Trim off trailing words from next line/sentence like "9012 345 678901 Total" or "ABC12345 paid"
  const firstLine = rawCapture.split(/\r?\n/)[0] ?? rawCapture;
  const match = firstLine.match(/^([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*(?:\s+\d{2,6}){0,6})/);
  return match ? match[1] : firstLine;
}

function extractFromUrlPayload(input: string): string | null {
  try {
    const parsed = new URL(input);
    const allParams: Array<[string, string]> = [];
    parsed.searchParams.forEach((value, key) => {
      allParams.push([key.toLowerCase(), value]);
    });
    if (parsed.hash && parsed.hash.includes("=")) {
      const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ""));
      hashParams.forEach((value, key) => {
        allParams.push([key.toLowerCase(), value]);
      });
    }

    for (const wanted of QUERY_PARAM_KEYS) {
      const hit = allParams.find(([key]) => key === wanted);
      if (hit) {
        const normalized = normalizePaymentReference(hit[1]);
        if (isValidPaymentReferenceToken(normalized)) {
          return normalized;
        }
      }
    }

    // Fallback: check last non-empty path segment if it looks like a transaction code
    const segments = parsed.pathname.split("/").filter(Boolean);
    const tail = segments[segments.length - 1] ?? "";
    const normalizedTail = normalizePaymentReference(tail);
    if (/\d{4,}/.test(normalizedTail) && isValidPaymentReferenceToken(normalizedTail)) {
      return normalizedTail;
    }
  } catch {
    // Not a standard URL
  }
  return null;
}

function extractFromJsonPayload(input: string): {
  referenceNumber: string | null;
  provider: string | null;
} {
  try {
    const parsed: unknown = JSON.parse(input);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { referenceNumber: null, provider: null };
    }
    const obj = parsed as Record<string, unknown>;
    const providerRaw =
      typeof obj.provider === "string"
        ? obj.provider
        : typeof obj.wallet === "string"
          ? obj.wallet
          : typeof obj.channel === "string"
            ? obj.channel
            : null;
    for (const key of JSON_FIELD_KEYS) {
      const val = obj[key];
      if (typeof val === "string" || typeof val === "number") {
        const normalized = normalizePaymentReference(String(val));
        if (isValidPaymentReferenceToken(normalized)) {
          return {
            referenceNumber: normalized,
            provider: providerRaw?.trim() || null,
          };
        }
      }
    }
    return { referenceNumber: null, provider: providerRaw?.trim() || null };
  } catch {
    return { referenceNumber: null, provider: null };
  }
}

/**
 * Extracts a payment reference number from raw scanner strings, QR URLs,
 * JSON payloads, or customer e-wallet / bank SMS & receipt snippets.
 */
export function extractPaymentReferenceFromCodeOrText(
  rawInput: string,
): PaymentReferenceExtraction {
  const input = rawInput.trim();
  if (!input) {
    return { referenceNumber: null, provider: null, source: null };
  }

  const provider = detectPaymentProvider(input);

  // 1. JSON payload encoded in QR
  if (input.startsWith("{") && input.endsWith("}")) {
    const fromJson = extractFromJsonPayload(input);
    if (fromJson.referenceNumber) {
      return {
        referenceNumber: fromJson.referenceNumber,
        provider: fromJson.provider ?? provider,
        source: "qr_url",
      };
    }
  }

  // 2. URL payload encoded in QR (e.g., https://wallet.example/receipt?ref=9012345678901)
  if (/^https?:\/\//i.test(input)) {
    const fromUrl = extractFromUrlPayload(input);
    if (fromUrl) {
      return {
        referenceNumber: fromUrl,
        provider,
        source: "qr_url",
      };
    }
  }

  // 3. Key=value string without URL scheme (e.g., "ref=1002394857&amount=450")
  if (/(?:^|[&;\s])(?:ref|ref_no|refno|reference|reference_number|txn|trace)=/i.test(input)) {
    const params = new URLSearchParams(input.replace(/^[?]/, "").replace(/;\s*/g, "&"));
    for (const wanted of QUERY_PARAM_KEYS) {
      for (const [key, val] of params.entries()) {
        if (key.toLowerCase() === wanted) {
          const normalized = normalizePaymentReference(val);
          if (isValidPaymentReferenceToken(normalized)) {
            return {
              referenceNumber: normalized,
              provider,
              source: "qr_url",
            };
          }
        }
      }
    }
  }

  // 4. Explicit labeled receipt / SMS phrasing ("Ref. No. 9012 345 678901")
  for (const pattern of LABELED_REFERENCE_PATTERNS) {
    const match = input.match(pattern);
    if (match?.[1]) {
      const cropped = stopAtTrailingLabelWords(match[1]);
      const normalized = normalizePaymentReference(cropped);
      if (isValidPaymentReferenceToken(normalized)) {
        return {
          referenceNumber: normalized,
          provider,
          source: "labeled_text",
        };
      }
    }
  }

  // 5. Direct raw code (or grouped digits with no surrounding prose, e.g. "9012 345 678901")
  if (!input.includes("\n")) {
    const withoutSpaces = input.replace(/\s+/g, "");
    const hadOnlyDigitGroups = /^[\d\s-]+$/.test(input);
    const singleToken = !/\s/.test(input);
    if ((singleToken || hadOnlyDigitGroups) && isValidPaymentReferenceToken(withoutSpaces)) {
      return {
        referenceNumber: normalizePaymentReference(withoutSpaces),
        provider,
        source: "raw_code",
      };
    }
  }

  return {
    referenceNumber: null,
    provider,
    source: null,
  };
}

const GeminiReceiptJsonSchema = z.object({
  referenceNumber: z.string().optional().nullable(),
  provider: z.string().optional().nullable(),
  amountPhp: z.number().finite().optional().nullable(),
  confidence: z.enum(["high", "medium", "low"]).optional().nullable(),
  reason: z.string().optional().nullable(),
});

export function parseGeminiReceiptJson(rawOutputText: string): ReceiptAiExtractionResult {
  const cleanedText = rawOutputText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  if (!cleanedText) {
    return {
      referenceNumber: null,
      provider: null,
      amountPhp: null,
      confidence: "low",
      reason: "Receipt reader returned an empty response.",
    };
  }

  const parsedUnknown: unknown = JSON.parse(cleanedText);
  const parsed = GeminiReceiptJsonSchema.parse(parsedUnknown);

  const rawRef = (parsed.referenceNumber ?? "").trim();
  const normalizedRef = rawRef ? normalizePaymentReference(rawRef) : "";
  const validRef =
    normalizedRef && isValidPaymentReferenceToken(normalizedRef) ? normalizedRef : null;

  const provider = (parsed.provider ?? "").trim() || null;
  const amountPhp =
    typeof parsed.amountPhp === "number" &&
    Number.isFinite(parsed.amountPhp) &&
    parsed.amountPhp > 0
      ? Math.round(parsed.amountPhp * 100) / 100
      : null;

  const confidence = parsed.confidence ?? (validRef ? "medium" : "low");
  const reason = (parsed.reason ?? "").trim() || null;

  return {
    referenceNumber: validRef,
    provider,
    amountPhp,
    confidence,
    reason,
  };
}

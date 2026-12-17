import { GoogleGenAI } from "@google/genai";

import { parseGeminiReceiptJson, type ReceiptAiExtractionResult } from "@/lib/payment-reference";

export const ALLOWED_RECEIPT_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type AllowedReceiptMimeType = (typeof ALLOWED_RECEIPT_MIME_TYPES)[number];

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

function readGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY ?? "").trim();
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = readGeminiApiKey();
  if (!apiKey) {
    throw new Error(
      "Receipt image reading requires a configured GEMINI_API_KEY in server environment secrets.",
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function estimateBase64Bytes(base64: string): number {
  const clean = base64.replace(/\s+/g, "");
  return Math.floor((clean.length * 3) / 4);
}

function extractSafeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const lower = raw.toLowerCase();
  if (
    lower.includes("permission_denied") ||
    lower.includes("api_key_invalid") ||
    lower.includes("403")
  ) {
    return "Receipt image reader API key is invalid or unauthorized. Check GEMINI_API_KEY in Settings > Secrets.";
  }
  if (lower.includes("resource_exhausted") || lower.includes("429")) {
    return "Receipt reader quota temporarily reached. Please retry or type the reference number below.";
  }
  return raw.slice(0, 220).trim() || "Could not read receipt image right now.";
}

export async function extractReceiptReferenceWithGemini(input: {
  imageBase64: string;
  mimeType: AllowedReceiptMimeType;
  expectedAmountPhp?: number;
}): Promise<ReceiptAiExtractionResult> {
  const cleanBase64 = input.imageBase64.replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
  if (!cleanBase64 || estimateBase64Bytes(cleanBase64) > MAX_IMAGE_BYTES) {
    throw new Error("Receipt image must be non-empty and under 6 MB.");
  }

  const ai = getGeminiClient();

  const amountHint =
    typeof input.expectedAmountPhp === "number" && input.expectedAmountPhp > 0
      ? `The POS checkout total is PHP ${input.expectedAmountPhp.toFixed(2)}.`
      : "Extract the payment transfer amount if shown.";

  const systemInstruction =
    "You extract payment transaction reference numbers from photos or screenshots of mobile wallets and bank transfer receipts " +
    "(such as GCash, Maya, InstaPay, PESONet, QR Ph, GoTyme, SeaBank, BPI, BDO, UnionBank). " +
    "Always pick the transaction/reference/trace number (for example 'Ref. No.', 'Ref No', 'Reference ID', 'Trace No', 'RRN', 'Approval Code'). " +
    "NEVER return a mobile phone number (09xxxxxxxxx / +639...), merchant code, account ending digits, date/time, or currency amount as referenceNumber. " +
    "Strip internal spaces between digit groups inside referenceNumber (e.g. '9012 345 678901' becomes '9012345678901'). " +
    "If no payment reference number is legible or present in the image, return an empty string for referenceNumber and explain briefly in reason.";

  const promptText = `${amountHint} Read this payment confirmation image and extract the exact payment reference number, e-wallet/bank provider name, and amount paid in PHP.`;

  let rawOutputText = "";
  try {
    const interaction = await ai.interactions.create({
      model: "gemini-4-hydrogen",
      system_instruction: systemInstruction,
      generation_config: {
        thinking_level: "low",
      },
      input: [
        {
          type: "image",
          mime_type: input.mimeType,
          data: cleanBase64,
        },
        {
          type: "text",
          text: promptText,
        },
      ],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            referenceNumber: {
              type: "string",
              description:
                "Payment transaction reference or trace number with spaces removed, or empty string if not legible.",
            },
            provider: {
              type: "string",
              description:
                "Wallet or bank name (e.g. GCash, Maya, InstaPay, BPI), or empty string if unclear.",
            },
            amountPhp: {
              type: "number",
              description: "Transfer amount in PHP if visible, otherwise 0.",
            },
            confidence: {
              type: "string",
              enum: ["high", "medium", "low"],
              description: "Confidence level that referenceNumber is accurate.",
            },
            reason: {
              type: "string",
              description:
                "Brief note if blurry or missing a reference number, otherwise empty string.",
            },
          },
          required: ["referenceNumber", "provider", "amountPhp", "confidence", "reason"],
        },
      },
      store: false,
    });

    rawOutputText = interaction.output_text ?? "";
  } catch (err) {
    throw new Error(extractSafeErrorMessage(err));
  }

  try {
    return parseGeminiReceiptJson(rawOutputText);
  } catch {
    return {
      referenceNumber: null,
      provider: null,
      amountPhp: null,
      confidence: "low",
      reason: "Could not read a clear reference number from that image.",
    };
  }
}

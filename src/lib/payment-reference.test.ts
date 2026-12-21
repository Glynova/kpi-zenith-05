import { describe, expect, it } from "vitest";

import {
  detectPaymentProvider,
  extractPaymentReferenceFromCodeOrText,
  isValidPaymentReferenceToken,
  normalizePaymentReference,
  parseGeminiReceiptJson,
} from "./payment-reference";

describe("payment-reference", () => {
  it("normalizes spaced GCash reference digits while preserving hyphenated bank codes", () => {
    expect(normalizePaymentReference("  9012 345 678901  ")).toBe("9012345678901");
    expect(normalizePaymentReference("TXN-2026-88412.")).toBe("TXN-2026-88412");
    expect(normalizePaymentReference("   ")).toBe("");
  });

  it("extracts labeled reference numbers from GCash and bank confirmation snippets without grabbing phone numbers", () => {
    const sms =
      "You have paid PHP 450.00 to Juan Dela Cruz (09171234567) using GCash. Ref. No. 9012 345 678901 on Dec 16, 2026.";
    const res = extractPaymentReferenceFromCodeOrText(sms);
    expect(res).toEqual({
      referenceNumber: "9012345678901",
      provider: "GCash",
      source: "labeled_text",
    });

    const maya = "Maya payment confirmed. Reference ID: MYA-88412039 Amount: PHP 1,200.00";
    expect(extractPaymentReferenceFromCodeOrText(maya)).toEqual({
      referenceNumber: "MYA-88412039",
      provider: "Maya",
      source: "labeled_text",
    });

    const instapay = "InstaPay transfer complete. Trace No: IP2026121600981";
    expect(extractPaymentReferenceFromCodeOrText(instapay)).toEqual({
      referenceNumber: "IP2026121600981",
      provider: "InstaPay",
      source: "labeled_text",
    });
  });

  it("extracts reference codes from QR URLs, query strings, and JSON payloads", () => {
    const urlRes = extractPaymentReferenceFromCodeOrText(
      "https://receipt.gcash.example/verify?amount=450&ref_no=1002394857123",
    );
    expect(urlRes).toEqual({
      referenceNumber: "1002394857123",
      provider: "GCash",
      source: "qr_url",
    });

    const jsonRes = extractPaymentReferenceFromCodeOrText(
      JSON.stringify({ provider: "Maya", referenceNumber: "4455 6677 8899" }),
    );
    expect(jsonRes).toEqual({
      referenceNumber: "445566778899",
      provider: "Maya",
      source: "qr_url",
    });

    const kvRes = extractPaymentReferenceFromCodeOrText("txn=BPI88271029&amount=250");
    expect(kvRes.referenceNumber).toBe("BPI88271029");
    expect(kvRes.source).toBe("qr_url");
  });

  it("accepts clean direct reference codes and rejects currency/dates", () => {
    expect(extractPaymentReferenceFromCodeOrText("7018293049581")).toEqual({
      referenceNumber: "7018293049581",
      provider: null,
      source: "raw_code",
    });

    expect(isValidPaymentReferenceToken("450.00")).toBe(false);
    expect(isValidPaymentReferenceToken("2026-12-16")).toBe(false);
    expect(isValidPaymentReferenceToken("123")).toBe(false);
    expect(detectPaymentProvider("Paid via GoTyme Bank InstaPay")).toBe("InstaPay");
    expect(detectPaymentProvider("BDO TERMINAL VISA CONTACTLESS")).toBe("Visa");
    expect(detectPaymentProvider("MASTERCARD SALE APPR 123456")).toBe("Mastercard");
    expect(detectPaymentProvider("AMEX CHIP SALE")).toBe("Amex");
  });

  it("parses and normalizes structured Gemini receipt JSON cleanly", () => {
    const parsed = parseGeminiReceiptJson(`\`\`\`json
      {
        "referenceNumber": "6012 889 441203",
        "provider": "GCash",
        "amountPhp": 450,
        "confidence": "high",
        "reason": ""
      }
    \`\`\``);
    expect(parsed).toEqual({
      referenceNumber: "6012889441203",
      provider: "GCash",
      amountPhp: 450,
      confidence: "high",
      reason: null,
    });

    const unreadable = parseGeminiReceiptJson(
      JSON.stringify({
        referenceNumber: "",
        provider: "",
        amountPhp: 0,
        confidence: "low",
        reason: "Image is too blurry to read reference number.",
      }),
    );
    expect(unreadable.referenceNumber).toBeNull();
    expect(unreadable.reason).toContain("blurry");
  });
});

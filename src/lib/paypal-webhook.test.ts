import { describe, expect, it, vi } from "vitest";

import { verifyPayPalWebhookSignature } from "./paypal.server";

function buildValidHeaders(): Headers {
  return new Headers({
    "paypal-auth-algo": "SHA256withRSA",
    "paypal-cert-url": "https://api.paypal.com/v1/notifications/certs/CERT-123",
    "paypal-transmission-id": "trans-123",
    "paypal-transmission-sig": "sig-abc",
    "paypal-transmission-time": "2026-12-30T00:00:00Z",
  });
}

describe("verifyPayPalWebhookSignature", () => {
  it("fails closed with 503 when PAYPAL_WEBHOOK_ID is missing", async () => {
    const res = await verifyPayPalWebhookSignature(
      buildValidHeaders(),
      { event_type: "PAYMENT.CAPTURE.COMPLETED" },
      { webhookId: null },
    );
    expect(res).toEqual({
      valid: false,
      status: 503,
      reason: "PayPal webhook verification is not configured.",
    });
  });

  it("rejects requests missing required PayPal transmission headers with 401", async () => {
    const res = await verifyPayPalWebhookSignature(
      new Headers(),
      { event_type: "PAYMENT.CAPTURE.COMPLETED" },
      { webhookId: "WH-123" },
    );
    expect(res).toEqual({
      valid: false,
      status: 401,
      reason: "Missing PayPal signature headers.",
    });
  });

  it("rejects payloads when PayPal verification status is not SUCCESS", async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ verification_status: "FAILURE" }), { status: 200 }),
    );
    const res = await verifyPayPalWebhookSignature(
      buildValidHeaders(),
      { id: "WH-EVT-1", event_type: "PAYMENT.CAPTURE.COMPLETED" },
      {
        webhookId: "WH-123",
        fetchImpl: fetchMock as unknown as typeof fetch,
        getContext: async () => ({
          url: "https://api-m.sandbox.paypal.com",
          headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        }),
      },
    );
    expect(res).toEqual({
      valid: false,
      status: 401,
      reason: "Invalid PayPal webhook signature.",
    });
  });

  it("accepts payloads when PayPal returns verification_status SUCCESS", async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(String(url)).toBe(
        "https://api-m.sandbox.paypal.com/v1/notifications/verify-webhook-signature",
      );
      const body = JSON.parse(String(init?.body ?? "{}"));
      expect(body.webhook_id).toBe("WH-123");
      expect(body.transmission_id).toBe("trans-123");
      return new Response(JSON.stringify({ verification_status: "SUCCESS" }), { status: 200 });
    });

    const res = await verifyPayPalWebhookSignature(
      buildValidHeaders(),
      { id: "WH-EVT-2", event_type: "PAYMENT.CAPTURE.COMPLETED" },
      {
        webhookId: "WH-123",
        fetchImpl: fetchMock as unknown as typeof fetch,
        getContext: async () => ({
          url: "https://api-m.sandbox.paypal.com",
          headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        }),
      },
    );
    expect(res).toEqual({ valid: true });
  });
});

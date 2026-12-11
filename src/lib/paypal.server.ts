/**
 * PayPal REST API server client. Server-only: credentials are read from environment
 * variables and never exposed to the browser.
 */

import { readServerEnv } from "@/lib/env";

const LIVE_BASE = "https://api-m.paypal.com";
const SANDBOX_BASE = "https://api-m.sandbox.paypal.com";

function getBaseUrl(): string {
  const mode = (readServerEnv("PAYPAL_MODE") || "live").toLowerCase();
  return mode === "sandbox" ? SANDBOX_BASE : LIVE_BASE;
}

async function getAccessToken(): Promise<string> {
  const clientId = readServerEnv("PAYPAL_CLIENT_ID");
  const clientSecret = readServerEnv("PAYPAL_SECRET");
  if (!clientId || !clientSecret) {
    throw new Error("PayPal credentials (PAYPAL_CLIENT_ID and PAYPAL_SECRET) are not configured.");
  }

  const res = await fetch(`${getBaseUrl()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PayPal authentication failed (${res.status}): ${text}`);
  }

  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

export type PayPalOrderResult = {
  orderId: string;
  approvalUrl: string;
};

export async function createPayPalOrder(input: {
  amountUsd: number;
  returnUrl: string;
  cancelUrl: string;
  planName: string;
}): Promise<PayPalOrderResult> {
  const token = await getAccessToken();
  const res = await fetch(`${getBaseUrl()}/v2/checkout/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          amount: {
            currency_code: "USD",
            value: input.amountUsd.toFixed(2),
          },
          description: `Daraven All-Access Subscription - ${input.planName}`,
        },
      ],
      application_context: {
        return_url: input.returnUrl,
        cancel_url: input.cancelUrl,
        user_action: "PAY_NOW",
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to create PayPal order (${res.status}): ${text}`);
  }

  const data = (await res.json()) as {
    id: string;
    links: { href: string; rel: string }[];
  };

  const approvalLink = data.links.find((l) => l.rel === "approve");
  if (!approvalLink?.href) {
    throw new Error("PayPal did not return an approval URL.");
  }

  return {
    orderId: data.id,
    approvalUrl: approvalLink.href,
  };
}

export async function capturePayPalOrder(orderId: string): Promise<{ status: string; id: string }> {
  const token = await getAccessToken();
  const res = await fetch(`${getBaseUrl()}/v2/checkout/orders/${orderId}/capture`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to capture PayPal order (${res.status}): ${text}`);
  }

  const data = (await res.json()) as {
    id: string;
    status: string;
  };

  return {
    status: data.status,
    id: data.id,
  };
}

/**
 * PayPal REST API server client. Server-only: connector gateway or credentials
 * are read from environment variables and never exposed to the browser.
 */

import { readServerEnv } from "@/lib/env";

const LIVE_BASE = "https://api-m.paypal.com";
const SANDBOX_BASE = "https://api-m.sandbox.paypal.com";
const GATEWAY_BASE = "https://connector-gateway.lovable.dev/paypal";

function getBaseUrl(): string {
  const mode = (readServerEnv("PAYPAL_MODE") || "live").toLowerCase();
  return mode === "sandbox" ? SANDBOX_BASE : LIVE_BASE;
}

async function getAccessToken(): Promise<string> {
  const clientId = readServerEnv("PAYPAL_CLIENT_ID");
  const clientSecret = readServerEnv("PAYPAL_SECRET");
  if (!clientId || !clientSecret) {
    throw new Error(
      "PayPal credentials (PAYPAL_CLIENT_ID and PAYPAL_SECRET) or connector gateway keys are not configured.",
    );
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

async function getRequestContext(): Promise<{
  url: string;
  headers: Record<string, string>;
}> {
  const lovableApiKey = readServerEnv("LOVABLE_API_KEY");
  const paypalApiKey = readServerEnv("PAYPAL_API_KEY");

  if (lovableApiKey && paypalApiKey) {
    return {
      url: GATEWAY_BASE,
      headers: {
        Authorization: `Bearer ${lovableApiKey}`,
        "X-Connection-Api-Key": paypalApiKey,
        "Content-Type": "application/json",
      },
    };
  }

  // Fallback to direct client credentials
  const token = await getAccessToken();
  return {
    url: getBaseUrl(),
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  };
}

export type PayPalOrderResult = {
  orderId: string;
  approvalUrl: string;
};

function assertHttpUrl(raw: string, label: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid PayPal ${label} URL.`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Invalid PayPal ${label} protocol.`);
  }
  return parsed.toString();
}

function assertOrderId(orderId: string): string {
  const trimmed = orderId.trim();
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(trimmed)) {
    throw new Error("Invalid PayPal order reference.");
  }
  return trimmed;
}

export async function createPayPalOrder(input: {
  amountUsd: number;
  returnUrl: string;
  cancelUrl: string;
  planName: string;
}): Promise<PayPalOrderResult> {
  if (!Number.isFinite(input.amountUsd) || input.amountUsd <= 0) {
    throw new Error("Invalid PayPal order amount.");
  }
  const safeReturnUrl = assertHttpUrl(input.returnUrl, "return");
  const safeCancelUrl = assertHttpUrl(input.cancelUrl, "cancel");

  const ctx = await getRequestContext();
  const res = await fetch(`${ctx.url}/v2/checkout/orders`, {
    method: "POST",
    headers: ctx.headers,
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
        return_url: safeReturnUrl,
        cancel_url: safeCancelUrl,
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

export async function capturePayPalOrder(orderId: string): Promise<{
  status: string;
  id: string;
  captureId: string;
  capturedAmountUsd: number | null;
}> {
  const safeOrderId = assertOrderId(orderId);
  const ctx = await getRequestContext();
  const res = await fetch(
    `${ctx.url}/v2/checkout/orders/${encodeURIComponent(safeOrderId)}/capture`,
    {
      method: "POST",
      headers: ctx.headers,
    },
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to capture PayPal order (${res.status}): ${text}`);
  }

  const data = (await res.json()) as {
    id: string;
    status: string;
    purchase_units?: Array<{
      payments?: {
        captures?: Array<{
          id?: string;
          status?: string;
          amount?: { value?: string; currency_code?: string };
        }>;
      };
    }>;
  };

  const firstCapture = data.purchase_units?.[0]?.payments?.captures?.[0];
  const parsedAmount = firstCapture?.amount?.value ? Number(firstCapture.amount.value) : NaN;
  const capturedAmountUsd =
    Number.isFinite(parsedAmount) && parsedAmount > 0 ? Math.round(parsedAmount * 100) / 100 : null;

  return {
    status: data.status,
    id: data.id,
    captureId: firstCapture?.id || data.id,
    capturedAmountUsd,
  };
}

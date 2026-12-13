/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Shopify commerce integration server module: OAuth token exchange,
 * credential management, and webhook event processing.
 */

import { readServerEnv } from "@/lib/env";

export function getShopifyConfig() {
  return {
    clientId: readServerEnv("SHOPIFY_CLIENT_ID"),
    clientSecret: readServerEnv("SHOPIFY_CLIENT_SECRET"),
    redirectUri:
      readServerEnv("SHOPIFY_REDIRECT_URI") || "https://daraven.com/api/public/shopify/callback",
  };
}

export async function exchangeShopifyCodeForToken(shop: string, code: string): Promise<string> {
  const cfg = getShopifyConfig();
  if (!cfg.clientId || !cfg.clientSecret) {
    throw new Error(
      "Shopify API credentials (SHOPIFY_CLIENT_ID and SHOPIFY_CLIENT_SECRET) are not configured.",
    );
  }

  const cleanShop = shop.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const res = await fetch(`https://${cleanShop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Shopify OAuth token exchange failed (${res.status}): ${text}`);
  }

  const data = (await res.json()) as { access_token: string };
  if (!data.access_token) {
    throw new Error("Shopify did not return an access token.");
  }

  return data.access_token;
}

export async function processShopifyWebhook(
  admin: any,
  businessId: string,
  topic: string,
  payload: any,
) {
  // Process Shopify order or inventory webhook events
  if (topic === "orders/create" && payload?.id) {
    const orderId = String(payload.id);
    const lineItems = (payload.line_items || []).map((item: any) => ({
      externalVariantId: String(item.variant_id || item.id),
      quantity: Number(item.quantity || 1),
      unitPrice: Number(item.price || 0),
    }));

    await admin.from("commerce_external_orders").upsert(
      {
        business_id: businessId,
        provider: "shopify",
        external_order_id: orderId,
        status: "received",
        payload,
        lines: lineItems,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id,provider,external_order_id" },
    );
  }
}

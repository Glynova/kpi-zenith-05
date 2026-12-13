/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * CJDropshipping supplier integration server module: inventory synchronization
 * and order dispatch adapter.
 */

import { readServerEnv } from "@/lib/env";

export function getCjConfig() {
  return {
    apiKey: readServerEnv("CJ_DROPSHIPPING_API_KEY"),
    apiBase:
      readServerEnv("CJ_DROPSHIPPING_API_BASE") || "https://developers.cjdropshipping.com/api2/v1",
  };
}

export async function syncCjInventory(
  admin: any,
  businessId: string,
  sku: string,
): Promise<number> {
  const cfg = getCjConfig();
  if (!cfg.apiKey) {
    // Return mock or fallback inventory count when CJ API key is not configured
    return 0;
  }

  const res = await fetch(`${cfg.apiBase}/product/stock/query?sku=${encodeURIComponent(sku)}`, {
    headers: {
      "CJ-Access-Token": cfg.apiKey,
      "Content-Type": "application/json",
    },
  });

  if (!res.ok) {
    return 0;
  }

  const data = (await res.json()) as any;
  const stock = data?.data?.stock ?? data?.stock ?? 0;
  return Number(stock) || 0;
}

export async function dispatchCjOrder(
  admin: any,
  orderPayload: {
    orderId: string;
    shippingAddress: any;
    items: Array<{ sku: string; quantity: number }>;
  },
): Promise<{ success: boolean; cjOrderId?: string; error?: string }> {
  const cfg = getCjConfig();
  if (!cfg.apiKey) {
    return { success: false, error: "CJDropshipping API key is not configured." };
  }

  const res = await fetch(`${cfg.apiBase}/shopping/order/create`, {
    method: "POST",
    headers: {
      "CJ-Access-Token": cfg.apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(orderPayload),
  });

  if (!res.ok) {
    const errText = await res.text();
    return { success: false, error: errText };
  }

  const data = (await res.json()) as any;
  return {
    success: true,
    cjOrderId: data?.data?.orderId || data?.orderId,
  };
}

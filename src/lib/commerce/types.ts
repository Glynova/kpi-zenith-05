// Provider-neutral commerce types (client-safe; no secrets).
export const COMMERCE_PROVIDERS = ["shopify", "tiktok_shop", "shopee", "lazada", "cj", "storefront"] as const;
export type CommerceProvider = (typeof COMMERCE_PROVIDERS)[number];

export type ConnectionStatus = "pending" | "active" | "revoked" | "error";
export type SyncJobKind = "ingest_order" | "push_inventory" | "push_fulfillment" | "pull_listings";

export interface ListingMapping {
  connectionId: string;
  externalVariantId: string;
  productId: string | null;
  variantId: string | null;
  status: "unmapped" | "mapped" | "paused";
}

export interface ExternalOrderLine {
  externalVariantId: string;
  quantity: number;
  unitPrice: number;
}

export interface ExternalOrder {
  connectionId: string;
  externalOrderId: string;
  lines: ExternalOrderLine[];
}

export interface VerifiedWebhook {
  provider: CommerceProvider;
  externalStoreId: string;
  providerEventId: string;
  topic: string;
  payload: unknown;
}

/** Contract every provider adapter must implement (no implementations yet). */
export interface CommerceProviderAdapter {
  provider: CommerceProvider;
  verifyWebhook(rawBody: string, headers: Headers): Promise<VerifiedWebhook | null>;
  parseOrder(payload: unknown, connectionId: string): ExternalOrder;
  pushInventory(connectionId: string, externalVariantId: string, quantity: number): Promise<void>;
}

/** Credentials are resolved server-side from a secret reference; never returned to clients. */
export interface CredentialResolver {
  resolve(secretRef: string): Promise<string>;
}

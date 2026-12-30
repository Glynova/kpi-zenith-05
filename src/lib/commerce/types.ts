// Provider-neutral commerce types (client-safe; no secrets).
export const COMMERCE_PROVIDERS = [
  "shopify",
  "tiktok_shop",
  "shopee",
  "lazada",
  "cj",
  "storefront",
] as const;
export type CommerceProvider = (typeof COMMERCE_PROVIDERS)[number];

export type ConnectionStatus = "pending" | "active" | "revoked" | "error";
export type SyncJobKind = "ingest_order" | "push_inventory" | "push_fulfillment" | "pull_listings";
export const EXTERNAL_ORDER_STATUSES = [
  "received",
  "awaiting_mapping",
  "pending_payment",
  "payment_confirmed",
  "processing",
  "completed",
  "fulfilled",
  "cancelled",
  "payment_failed",
  "expired",
  "refund_pending",
  "partially_refunded",
  "refunded",
  "failed_reconciliation",
] as const;
export type ExternalOrderStatus = (typeof EXTERNAL_ORDER_STATUSES)[number];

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
  eventType: string;
  signatureAlgorithm: string;
  rawBodySha256: string;
  providerAccountId: string;
  verifiedAt: string;
  payload: unknown;
}

export type CommerceEventKind =
  | "order_created"
  | "payment_confirmed"
  | "cod_collected"
  | "fulfillment_updated"
  | "order_cancelled"
  | "refund_posted";

export type CommerceEventHandler =
  | "ingest_order"
  | "confirm_payment"
  | "confirm_cod"
  | "update_fulfillment"
  | "cancel_order"
  | "record_refund";

export type WebhookVerificationResult =
  { verified: false; reason: string } | { verified: true; webhook: VerifiedWebhook };

/** JSON-safe authoritative monetary value: decimal string plus explicit currency. */
export interface DecimalMoney {
  currency: string;
  decimal: string;
}

export interface MinorUnitMoney {
  currency: string;
  minorUnits: string;
}

export interface ExchangeRateDecimal {
  source: string;
  rate: string;
  observedAt: string;
}

export interface AccountingMinorUnitSnapshot {
  currency: string;
  subtotal: MinorUnitMoney;
  discount: MinorUnitMoney;
  shipping: MinorUnitMoney;
  tax: MinorUnitMoney;
  total: MinorUnitMoney;
}

export interface ExternalDecimalSnapshot {
  currency: string;
  subtotal: DecimalMoney;
  discount: DecimalMoney;
  discountType: "amount" | "percent";
  shipping: DecimalMoney;
  tax: DecimalMoney;
  total: DecimalMoney;
}

/** Contract every provider adapter must implement (no implementations yet). */
export interface CommerceProviderAdapter {
  provider: CommerceProvider;
  verifyWebhook(rawBody: string, headers: Headers): Promise<WebhookVerificationResult>;
  parseOrder(payload: unknown, connectionId: string): ExternalOrder;
  pushInventory(connectionId: string, externalVariantId: string, quantity: number): Promise<void>;
}

/** Credentials are resolved server-side from a secret reference; never returned to clients. */
export interface CredentialResolver {
  resolve(secretRef: string): Promise<string>;
}

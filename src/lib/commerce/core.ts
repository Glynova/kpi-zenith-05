import type {
  CommerceProvider,
  ExternalOrder,
  ExternalOrderStatus,
  ListingMapping,
  SyncJobKind,
} from "./types";

const ORDER_TRANSITIONS: Record<ExternalOrderStatus, readonly ExternalOrderStatus[]> = {
  received: ["awaiting_mapping", "pending_payment", "cancelled", "payment_failed", "expired", "failed_reconciliation"],
  awaiting_mapping: ["pending_payment", "cancelled", "payment_failed", "expired", "failed_reconciliation"],
  pending_payment: ["payment_confirmed", "cancelled", "payment_failed", "expired", "failed_reconciliation"],
  payment_confirmed: ["processing", "failed_reconciliation"],
  processing: ["completed", "fulfilled", "refund_pending", "failed_reconciliation"],
  completed: ["fulfilled", "refund_pending", "partially_refunded", "refunded"],
  fulfilled: ["refund_pending", "partially_refunded", "refunded"],
  cancelled: [],
  payment_failed: [],
  expired: [],
  refund_pending: ["completed", "fulfilled", "partially_refunded", "refunded", "failed_reconciliation"],
  partially_refunded: ["refund_pending", "partially_refunded", "refunded"],
  refunded: [],
  failed_reconciliation: ["awaiting_mapping", "pending_payment", "payment_confirmed", "cancelled", "payment_failed", "expired"],
};

export function canTransitionExternalOrder(
  from: ExternalOrderStatus,
  to: ExternalOrderStatus,
): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function webhookDedupeKey(provider: CommerceProvider, providerEventId: string): string {
  if (!providerEventId.trim()) throw new Error("Webhook event id is required");
  return `${provider}:${providerEventId.trim()}`;
}

export function syncJobKey(kind: SyncJobKind, connectionId: string, subject: string): string {
  if (!connectionId || !subject) throw new Error("Job key needs connection and subject");
  return `${kind}:${connectionId}:${subject}`;
}

export type OrderResolution =
  | { status: "held_unmapped"; unmapped: string[] }
  | { status: "ready"; lines: { productId: string; variantId: string | null; quantity: number; unitPrice: number }[] };

/** Unmapped or paused listings hold the whole order; no sale and no stock change. */
export function resolveOrderLines(order: ExternalOrder, mappings: ListingMapping[]): OrderResolution {
  const byVariant = new Map(
    mappings.filter((m) => m.connectionId === order.connectionId).map((m) => [m.externalVariantId, m]),
  );
  const unmapped: string[] = [];
  const lines = [];
  for (const line of order.lines) {
    const m = byVariant.get(line.externalVariantId);
    if (!m || m.status !== "mapped" || !m.productId) {
      unmapped.push(line.externalVariantId);
      continue;
    }
    if (!(line.quantity > 0)) throw new Error("Order line quantity must be positive");
    lines.push({ productId: m.productId, variantId: m.variantId, quantity: line.quantity, unitPrice: line.unitPrice });
  }
  if (unmapped.length || lines.length === 0) return { status: "held_unmapped", unmapped };
  return { status: "ready", lines };
}

/** Quantity published to a channel: balance − active reservations − buffer, capped, never negative. */
export function publishableQty(balance: number, reserved: number, buffer: number, maxPublish: number | null): number {
  const q = Math.max(0, Math.floor(balance - reserved - buffer));
  return maxPublish == null ? q : Math.min(q, maxPublish);
}

export function canReserveQty(
  onHand: number,
  activeReservations: number,
  buffer: number,
  requested: number,
): boolean {
  return [onHand, activeReservations, buffer, requested].every(Number.isFinite)
    && onHand >= 0
    && activeReservations >= 0
    && buffer >= 0
    && requested > 0
    && requested <= Math.max(onHand - activeReservations - buffer, 0);
}

export function nextRetryDelaySeconds(attempts: number): number {
  return Math.min(3600, 30 * 2 ** Math.max(0, attempts));
}

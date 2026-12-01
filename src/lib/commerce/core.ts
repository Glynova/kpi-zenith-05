import type { CommerceProvider, ExternalOrder, ListingMapping, SyncJobKind } from "./types";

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

export function nextRetryDelaySeconds(attempts: number): number {
  return Math.min(3600, 30 * 2 ** Math.max(0, attempts));
}

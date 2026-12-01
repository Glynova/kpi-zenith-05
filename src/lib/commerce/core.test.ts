import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  canReserveQty,
  canTransitionExternalOrder,
  nextRetryDelaySeconds,
  publishableQty,
  resolveOrderLines,
  syncJobKey,
  webhookDedupeKey,
} from "./core";

const sql = ["01_commerce_connections", "02_commerce_listings_allocations", "03_commerce_inbox_jobs_orders", "04_ingest_external_order"]
  .map((f) => readFileSync(new URL(`../../../drizzle/pending/${f}.sql`, import.meta.url), "utf8"))
  .join("\n");

const tables = [...sql.matchAll(/CREATE TABLE public\.(\w+)/g)].map((m) => m[1]!);
const serverOnlyTables = new Set([
  "commerce_credentials",
  "commerce_webhook_payloads",
  "commerce_sync_job_payloads",
  "commerce_order_payloads",
]);

describe("commerce schema", () => {
  it("enables RLS and grants on every table", () => {
    for (const t of tables) {
      expect(sql).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY`);
      expect(sql).toContain(`ON public.${t} TO service_role`);
    }
  });
  it("uses member read / writer write policies on business tables", () => {
    for (const t of tables.filter((t) => !serverOnlyTables.has(t))) {
      expect(sql).toMatch(new RegExp(
        `ON public\\.${t}\\s+FOR SELECT TO authenticated USING \\(public\\.is_business_member\\(business_id\\)\\)`,
      ));
    }
    expect(sql).not.toMatch(/FOR (INSERT|UPDATE|DELETE)[^;]*is_business_member/);
    for (const t of serverOnlyTables) {
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON public\\.${t} FROM PUBLIC, anon, authenticated`));
      expect(sql).not.toMatch(new RegExp(`ON public\\.${t} TO authenticated`));
    }
  });
  it("keeps credentials server-only", () => {
    expect(sql).toContain("REVOKE ALL ON public.commerce_credentials FROM PUBLIC, anon, authenticated");
    expect(sql).not.toMatch(/ON public\.commerce_credentials (FOR|TO authenticated)/);
    expect(sql).not.toMatch(/access_token|refresh_token/);
  });
  it("enforces idempotency uniques", () => {
    expect(sql).toContain("UNIQUE (provider, provider_event_id)");
    expect(sql).toContain("idempotency_key text NOT NULL UNIQUE");
    expect(sql).toContain("UNIQUE (connection_id, external_order_id)");
    expect(sql).toContain("'awaiting_mapping','pending_payment','payment_confirmed'");
    expect(sql).toContain("UNIQUE (connection_id, provider_refund_id)");
  });
  it("uses a conflict-safe server-only ingest RPC", () => {
    expect(sql).toContain("ON CONFLICT (connection_id, external_order_id) DO NOTHING");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.ingest_external_order");
    expect(sql).toContain("TO service_role");
    expect(sql).not.toContain("session_user");
    expect(sql).toContain("auth.role() IS DISTINCT FROM 'service_role'");
  });
  it("enforces tenant keys and atomically protects reserved inventory", () => {
    expect(sql).toContain("FOREIGN KEY (connection_id, business_id)");
    expect(sql).toContain("FOREIGN KEY (product_id, business_id)");
    expect(sql).toContain("FOREIGN KEY (warehouse_id, business_id)");
    expect(sql).toContain("guard_active_inventory_reservation_trg");
    expect(sql).toContain("guard_active_reservations_trg");
    expect(sql).toContain("pg_advisory_xact_lock(hashtextextended(");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("MAX(ca.buffer_qty)");
    expect(sql).toContain("max_publish_qty");
    expect(sql).toContain("allocation_count <> 1");
  });
  it("posts only after payment and uses the existing sale engine", () => {
    expect(sql).toContain("IF o.status <> 'pending_payment'");
    expect(sql).toContain("o.payment_status NOT IN ('pending','cod_pending')");
    expect(sql).toContain("public.create_sale(header_payload, item_payload, payment_payload)");
    expect(sql).toContain("PERFORM public.complete_sale(v_sale_id)");
    expect(sql).toContain("reservation_expires_at = NULL");
    expect(sql).toContain("payment_status = 'confirmed'");
  });
  it("records refunds against sale payments without restoring stock", () => {
    const refundSql = sql.match(/CREATE OR REPLACE FUNCTION public\.record_external_order_refund\(([\s\S]*?)\n\$\$;/)?.[1] ?? "";
    expect(refundSql).toContain("is_refund");
    expect(refundSql).toContain("external_order_refunds");
    expect(refundSql).not.toMatch(/INSERT INTO public\.inventory_movements/i);
  });
  it("is additive only", () => {
    expect(sql).not.toMatch(/^\s*(DROP|TRUNCATE|DELETE)\b/im);
    expect(sql).not.toMatch(/^\s*ALTER TABLE public\.(sales|products|inventory_movements|inventory_balances)\b/im);
  });
});

describe("commerce core logic", () => {
  const mapping = { connectionId: "c1", externalVariantId: "v1", productId: "p1", variantId: null, status: "mapped" as const };
  it("holds orders with an unmapped SKU", () => {
    const r = resolveOrderLines(
      { connectionId: "c1", externalOrderId: "o1", lines: [{ externalVariantId: "v1", quantity: 1, unitPrice: 10 }, { externalVariantId: "v9", quantity: 1, unitPrice: 5 }] },
      [mapping],
    );
    expect(r).toEqual({ status: "held_unmapped", unmapped: ["v9"] });
  });
  it("ignores mappings from another connection", () => {
    const r = resolveOrderLines({ connectionId: "c2", externalOrderId: "o1", lines: [{ externalVariantId: "v1", quantity: 1, unitPrice: 10 }] }, [mapping]);
    expect(r.status).toBe("held_unmapped");
  });
  it("resolves fully mapped orders", () => {
    const r = resolveOrderLines({ connectionId: "c1", externalOrderId: "o1", lines: [{ externalVariantId: "v1", quantity: 2, unitPrice: 10 }] }, [mapping]);
    expect(r).toEqual({ status: "ready", lines: [{ productId: "p1", variantId: null, quantity: 2, unitPrice: 10 }] });
  });
  it("dedupe keys are stable", () => {
    expect(webhookDedupeKey("shopify", " e1 ")).toBe(webhookDedupeKey("shopify", "e1"));
    expect(syncJobKey("ingest_order", "c1", "o1")).toBe("ingest_order:c1:o1");
    expect(() => webhookDedupeKey("shopify", "")).toThrow();
  });
  it("publishable qty subtracts reservations and buffer", () => {
    expect(publishableQty(10, 3, 2, null)).toBe(5);
    expect(publishableQty(2, 3, 2, null)).toBe(0);
    expect(publishableQty(100, 0, 0, 20)).toBe(20);
  });
  it("retry backoff is capped", () => {
    expect(nextRetryDelaySeconds(0)).toBe(30);
    expect(nextRetryDelaySeconds(20)).toBe(3600);
  });
  it("allows valid payment/refund transitions and rejects invalid lifecycle jumps", () => {
    expect(canTransitionExternalOrder("pending_payment", "payment_confirmed")).toBe(true);
    expect(canTransitionExternalOrder("payment_confirmed", "processing")).toBe(true);
    expect(canTransitionExternalOrder("fulfilled", "partially_refunded")).toBe(true);
    expect(canTransitionExternalOrder("cancelled", "payment_confirmed")).toBe(false);
    expect(canTransitionExternalOrder("pending_payment", "fulfilled")).toBe(false);
  });
  it("fails closed when reservations, buffers, or requested quantities exceed stock", () => {
    expect(canReserveQty(10, 2, 1, 7)).toBe(true);
    expect(canReserveQty(10, 2, 1, 8)).toBe(false);
    expect(canReserveQty(10, 2, 0, 0)).toBe(false);
    expect(canReserveQty(Number.NaN, 0, 0, 1)).toBe(false);
  });
});

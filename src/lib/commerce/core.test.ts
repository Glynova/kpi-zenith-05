import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nextRetryDelaySeconds, publishableQty, resolveOrderLines, syncJobKey, webhookDedupeKey } from "./core";

const sql = ["01_commerce_connections", "02_commerce_listings_allocations", "03_commerce_inbox_jobs_orders", "04_ingest_external_order"]
  .map((f) => readFileSync(new URL(`../../../drizzle/pending/${f}.sql`, import.meta.url), "utf8"))
  .join("\n");

const tables = [...sql.matchAll(/CREATE TABLE public\.(\w+)/g)].map((m) => m[1]!);

describe("commerce schema", () => {
  it("enables RLS and grants on every table", () => {
    for (const t of tables) {
      expect(sql).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY`);
      expect(sql).toContain(`ON public.${t} TO service_role`);
    }
  });
  it("uses member read / writer write policies on business tables", () => {
    for (const t of tables.filter((t) => t !== "commerce_credentials")) {
      expect(sql).toMatch(new RegExp(`ON public\\.${t} FOR SELECT TO authenticated USING \\(public\\.is_business_member\\(business_id\\)\\)`));
    }
    expect(sql).not.toMatch(/FOR (INSERT|UPDATE|DELETE)[^;]*is_business_member/);
  });
  it("keeps credentials server-only", () => {
    expect(sql).toContain("REVOKE ALL ON public.commerce_credentials FROM anon, authenticated");
    expect(sql).not.toMatch(/ON public\.commerce_credentials (FOR|TO authenticated)/);
    expect(sql).not.toMatch(/access_token|refresh_token/);
  });
  it("enforces idempotency uniques", () => {
    expect(sql).toContain("UNIQUE (provider, provider_event_id)");
    expect(sql).toContain("idempotency_key text NOT NULL UNIQUE");
    expect(sql).toContain("UNIQUE (connection_id, external_order_id)");
    expect(sql).toContain("CHECK (status <> 'held_unmapped' OR sale_id IS NULL)");
  });
  it("uses a conflict-safe server-only ingest RPC", () => {
    expect(sql).toContain("ON CONFLICT (connection_id, external_order_id) DO NOTHING");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.ingest_external_order");
    expect(sql).toContain("TO service_role");
  });
  it("is additive only", () => {
    expect(sql).not.toMatch(/^\s*(DROP|ALTER TABLE public\.(sales|products|inventory)|TRUNCATE|DELETE)/im);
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
});

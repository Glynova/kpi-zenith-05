import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  canReserveQty,
  canTransitionExternalOrder,
  calculateSourceCurrencyDiscount,
  createDecimalMoney,
  createMinorUnitMoney,
  convertExternalDecimalSnapshot,
  decimalStringToMinorUnitString,
  minorUnitStringToDecimalString,
  convertExternalMonetarySnapshot,
  isWebhookIdentityValid,
  isWebhookVerificationFresh,
  isCommerceEventAllowed,
  listingTargetIsValid,
  minorUnitsForCurrency,
  parseDecimalMoney,
  parseExternalDecimalSnapshot,
  parseMinorUnitMoney,
  quantizeCurrencyAmount,
  validateExactReservationSet,
  nextRetryDelaySeconds,
  publishableQty,
  reconcileExternalTotals,
  reconcileMinorUnitSnapshots,
  roundMoney,
  resolveOrderLines,
  syncJobKey,
  webhookDedupeKey,
} from "./core";

const sql = [
  "01_commerce_connections",
  "02_commerce_listings_allocations",
  "03_commerce_inbox_jobs_orders",
  "04_ingest_external_order",
]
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
      expect(sql).toMatch(
        new RegExp(
          `ON public\\.${t}\\s+FOR SELECT TO authenticated USING \\(public\\.is_business_member\\(business_id\\)\\)`,
        ),
      );
    }
    expect(sql).not.toMatch(/FOR (INSERT|UPDATE|DELETE)[^;]*is_business_member/);
    for (const t of serverOnlyTables) {
      expect(sql).toMatch(
        new RegExp(`REVOKE ALL ON public\\.${t} FROM PUBLIC, anon, authenticated`),
      );
      expect(sql).not.toMatch(new RegExp(`ON public\\.${t} TO authenticated`));
    }
  });
  it("keeps credentials server-only", () => {
    expect(sql).toContain(
      "REVOKE ALL ON public.commerce_credentials FROM PUBLIC, anon, authenticated",
    );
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
    expect(sql).not.toMatch(/record_commerce_webhook\([\s\S]*_signature_verified/s);
    expect(sql).toContain("_verification jsonb");
    expect(sql).toContain("raw_body_sha256");
  });
  it("enforces tenant keys and atomically protects reserved inventory", () => {
    expect(sql).toContain("FOREIGN KEY (connection_id, business_id)");
    expect(sql).toContain("FOREIGN KEY (product_id, business_id)");
    expect(sql).toContain("FOREIGN KEY (warehouse_id, business_id)");
    expect(sql).toContain("guard_active_inventory_reservation_trg");
    expect(sql).toContain("guard_active_reservations_trg");
    expect(sql).toContain("pg_advisory_xact_lock(hashtextextended(");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("SUM(COALESCE(b.quantity, 0)");
    expect(sql).toContain("reconcile_external_order_reservations");
    expect(sql).toContain("external_variant_id text NOT NULL");
    expect(sql).toContain("MAX(ca.buffer_qty)");
    expect(sql).toContain("max_publish_qty");
    expect(sql).toContain("allocation_count <> 1");
    expect(sql).toContain("SELECT count(*) FROM public.inventory_reservations r");
    expect(sql).toContain(") > 1");
  });
  it("posts only after payment and uses the existing sale engine", () => {
    expect(sql).toContain("IF o.status <> 'pending_payment'");
    expect(sql).toContain("o.payment_status NOT IN ('pending','cod_pending')");
    expect(sql).toContain("public.create_sale(header_payload, item_payload, payment_payload)");
    expect(sql).toContain("PERFORM public.complete_sale(v_sale_id)");
    expect(sql).toContain("reservation_expires_at = NULL");
    expect(sql).toContain("payment_status = 'confirmed'");
    expect(sql).toContain("Webhook event type cannot confirm payment");
    expect(sql).toContain("Webhook event type cannot record a refund");
    expect(sql).toContain("verificat"); // verification evidence is persisted
    expect(sql).toContain("Same-currency external orders require exchange rate exactly 1");
    expect(sql).toContain("commerce_reconciliation_tolerance");
    expect(sql).toContain("Fixed discount cannot exceed the source-currency subtotal");
  });
  it("records refunds against sale payments without restoring stock", () => {
    const refundSql =
      sql.match(
        /CREATE OR REPLACE FUNCTION public\.record_external_order_refund\(([\s\S]*?)\n\$\$;/,
      )?.[1] ?? "";
    expect(refundSql).toContain("is_refund");
    expect(refundSql).toContain("external_order_refunds");
    expect(refundSql).not.toMatch(/INSERT INTO public\.inventory_movements/i);
  });
  it("is additive only", () => {
    expect(sql).not.toMatch(/^\s*(DROP|TRUNCATE|DELETE)\b/im);
    expect(sql).not.toMatch(
      /^\s*ALTER TABLE public\.(sales|products|inventory_movements|inventory_balances)\b/im,
    );
  });
});

describe("commerce core logic", () => {
  const mapping = {
    connectionId: "c1",
    externalVariantId: "v1",
    productId: "p1",
    variantId: null,
    status: "mapped" as const,
  };
  it("holds orders with an unmapped SKU", () => {
    const r = resolveOrderLines(
      {
        connectionId: "c1",
        externalOrderId: "o1",
        lines: [
          { externalVariantId: "v1", quantity: 1, unitPrice: 10 },
          { externalVariantId: "v9", quantity: 1, unitPrice: 5 },
        ],
      },
      [mapping],
    );
    expect(r).toEqual({ status: "held_unmapped", unmapped: ["v9"] });
  });
  it("ignores mappings from another connection", () => {
    const r = resolveOrderLines(
      {
        connectionId: "c2",
        externalOrderId: "o1",
        lines: [{ externalVariantId: "v1", quantity: 1, unitPrice: 10 }],
      },
      [mapping],
    );
    expect(r.status).toBe("held_unmapped");
  });
  it("resolves fully mapped orders", () => {
    const r = resolveOrderLines(
      {
        connectionId: "c1",
        externalOrderId: "o1",
        lines: [{ externalVariantId: "v1", quantity: 2, unitPrice: 10 }],
      },
      [mapping],
    );
    expect(r).toEqual({
      status: "ready",
      lines: [{ productId: "p1", variantId: null, quantity: 2, unitPrice: 10 }],
    });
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
  it("requires exact variant identity when mapping a variant product", () => {
    expect(listingTargetIsValid(true, "variant-medium")).toBe(true);
    expect(listingTargetIsValid(true, null)).toBe(false);
    expect(listingTargetIsValid(true, "  ")).toBe(false);
    expect(listingTargetIsValid(false, null)).toBe(true);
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
  it("converts and reconciles external monetary snapshots without jurisdiction assumptions", () => {
    const accounting = convertExternalMonetarySnapshot(
      { currency: "USD", subtotal: 100, discount: 10, shipping: 5, tax: 10.8, total: 105.8 },
      "PHP",
      { source: "provider_quote", rate: 56.25, observedAt: "2026-12-01T09:00:00Z" },
    );
    expect(accounting.currency).toBe("PHP");
    expect(accounting.total).toBe(roundMoney(105.8 * 56.25));
    expect(reconcileExternalTotals(accounting, accounting)).toBe(true);
    expect(
      reconcileExternalTotals(accounting, { ...accounting, total: accounting.total + 0.02 }, 0.01),
    ).toBe(false);
  });
  it("rejects invalid exchange rates and monetary snapshots", () => {
    expect(() =>
      convertExternalMonetarySnapshot(
        { currency: "USD", subtotal: 100, discount: 0, shipping: 0, tax: 0, total: 100 },
        "PHP",
        { source: "provider_quote", rate: 0, observedAt: "2026-12-01T09:00:00Z" },
      ),
    ).toThrow();
  });
  it("requires unit exchange rate for same-currency and independent component reconciliation", () => {
    expect(() =>
      convertExternalMonetarySnapshot(
        { currency: "PHP", subtotal: 100, discount: 0, shipping: 0, tax: 12, total: 112 },
        "PHP",
        { source: "provider_quote", rate: 1.01, observedAt: "2026-12-01T09:00:00Z" },
      ),
    ).toThrow();
    const provider = {
      currency: "USD",
      subtotal: 100,
      discount: 10,
      shipping: 5,
      tax: 10,
      total: 105,
    };
    expect(reconcileExternalTotals(provider, { ...provider, shipping: 6 })).toBe(false);
  });
  it("rejects wrong provider accounts and event types", () => {
    expect(
      isWebhookIdentityValid({
        providerEventId: "evt-1",
        eventType: "orders/paid",
        providerAccountId: "shop-1",
        expectedProviderAccountId: "shop-1",
        allowedEventTypes: ["orders/create", "orders/paid"],
      }),
    ).toBe(true);
    expect(
      isWebhookIdentityValid({
        providerEventId: "evt-1",
        eventType: "orders/delete",
        providerAccountId: "shop-1",
        expectedProviderAccountId: "shop-1",
        allowedEventTypes: ["orders/create", "orders/paid"],
      }),
    ).toBe(false);
  });
  it("supports correct and incorrect commerce handler event topics", () => {
    expect(isCommerceEventAllowed("confirm_payment", "payment.confirmed")).toBe(true);
    expect(isCommerceEventAllowed("confirm_payment", "refund.posted")).toBe(false);
    expect(isCommerceEventAllowed("record_refund", "refund.completed")).toBe(true);
    expect(isCommerceEventAllowed("record_refund", "payment.succeeded")).toBe(false);
    expect(isCommerceEventAllowed("update_fulfillment", "fulfillment.updated")).toBe(true);
    expect(isCommerceEventAllowed("update_fulfillment", "order.cancelled")).toBe(false);
  });
  it("rejects stale and future webhook verification evidence", () => {
    expect(isWebhookVerificationFresh("2026-12-01T09:00:00Z", "2026-12-01T09:10:00Z")).toBe(true);
    expect(isWebhookVerificationFresh("2026-12-01T08:00:00Z", "2026-12-01T09:10:00Z")).toBe(false);
    expect(isWebhookVerificationFresh("2026-12-01T09:30:00Z", "2026-12-01T09:10:00Z")).toBe(false);
  });
  it("uses currency-specific minor-unit precision", () => {
    expect(minorUnitsForCurrency("PHP")).toBe(2);
    expect(minorUnitsForCurrency("USD")).toBe(2);
    expect(minorUnitsForCurrency("JPY")).toBe(0);
    expect(minorUnitsForCurrency("KWD")).toBe(3);
    expect(quantizeCurrencyAmount(123.456, "JPY")).toBe(123);
    expect(quantizeCurrencyAmount(123.456, "KWD")).toBe(123.456);
  });
  it("validates exact reservation sets and duplicate/mismatched recovery cases", () => {
    const line = {
      lineId: "line-1",
      businessId: "b1",
      orderId: "o1",
      productId: "p1",
      variantId: "v1",
      warehouseId: "w1",
      quantity: 2,
      tracked: true,
    };
    const exact = {
      lineId: "line-1",
      businessId: "b1",
      orderId: "o1",
      productId: "p1",
      variantId: "v1",
      warehouseId: "w1",
      quantity: 2,
      status: "active" as const,
    };
    expect(validateExactReservationSet([line], [exact]).valid).toBe(true);
    expect(validateExactReservationSet([line], []).missing).toEqual(["line-1"]);
    expect(validateExactReservationSet([line], [{ ...exact, quantity: 1 }]).mismatched).toEqual([
      "line-1",
    ]);
    expect(validateExactReservationSet([line], [exact, exact]).mismatched).toEqual(["line-1"]);
  });
  it("calculates percentage and fixed discounts in source currency", () => {
    expect(
      calculateSourceCurrencyDiscount({
        subtotal: 100,
        discount: 10,
        discountType: "percent",
        currency: "USD",
      }),
    ).toBe(10);
    expect(
      calculateSourceCurrencyDiscount({
        subtotal: 100,
        discount: 12.5,
        discountType: "percent",
        currency: "USD",
      }),
    ).toBe(12.5);
    expect(
      calculateSourceCurrencyDiscount({
        subtotal: 100,
        discount: 0,
        discountType: "percent",
        currency: "PHP",
      }),
    ).toBe(0);
    expect(
      calculateSourceCurrencyDiscount({
        subtotal: 100,
        discount: 25,
        discountType: "amount",
        currency: "USD",
      }),
    ).toBe(25);
  });
  it("rejects invalid percentage and unsupported currency discounts", () => {
    expect(() =>
      calculateSourceCurrencyDiscount({
        subtotal: 100,
        discount: -1,
        discountType: "percent",
        currency: "USD",
      }),
    ).toThrow();
    expect(() =>
      calculateSourceCurrencyDiscount({
        subtotal: 100,
        discount: 101,
        discountType: "percent",
        currency: "USD",
      }),
    ).toThrow();
    expect(() => minorUnitsForCurrency("ZZZ")).toThrow("Unsupported commerce currency");
  });
  it("supports zero, two, and three minor-unit currencies", () => {
    expect(minorUnitsForCurrency("JPY")).toBe(0);
    expect(minorUnitsForCurrency("KRW")).toBe(0);
    expect(minorUnitsForCurrency("USD")).toBe(2);
    expect(minorUnitsForCurrency("PHP")).toBe(2);
    expect(minorUnitsForCurrency("KWD")).toBe(3);
    expect(minorUnitsForCurrency("BHD")).toBe(3);
    expect(minorUnitsForCurrency("OMR")).toBe(3);
  });
  it("converts percentage discounts before applying foreign exchange", () => {
    const accounting = convertExternalMonetarySnapshot(
      {
        currency: "USD",
        subtotal: 100,
        discount: 10,
        discountType: "percent",
        shipping: 5,
        tax: 10.8,
        total: 105.8,
      },
      "PHP",
      { source: "provider_quote", rate: 56.25, observedAt: "2026-12-01T09:00:00Z" },
    );
    expect(accounting.discount).toBe(562.5);
  });
  it("rejects fixed discounts below zero or above the source subtotal", () => {
    expect(
      calculateSourceCurrencyDiscount({
        subtotal: 100,
        discount: 100,
        discountType: "amount",
        currency: "USD",
      }),
    ).toBe(100);
    expect(() =>
      calculateSourceCurrencyDiscount({
        subtotal: 100,
        discount: -0.01,
        discountType: "amount",
        currency: "USD",
      }),
    ).toThrow();
    expect(() =>
      calculateSourceCurrencyDiscount({
        subtotal: 100,
        discount: 100.01,
        discountType: "amount",
        currency: "USD",
      }),
    ).toThrow("Fixed discount cannot exceed");
  });
  it("uses decimal-string and minor-unit financial API values", () => {
    expect(decimalStringToMinorUnitString("12.345", "KWD")).toBe("12345");
    expect(createMinorUnitMoney("12.345", "KWD")).toEqual({
      currency: "KWD",
      minorUnits: "12345",
    });
    const converted = convertExternalDecimalSnapshot(
      {
        currency: "USD",
        subtotal: { currency: "USD", decimal: "100.00" },
        discount: { currency: "USD", decimal: "10.00" },
        discountType: "amount",
        shipping: { currency: "USD", decimal: "5.00" },
        tax: { currency: "USD", decimal: "10.80" },
        total: { currency: "USD", decimal: "105.80" },
      },
      "PHP",
      { source: "provider_quote", rate: "56.25", observedAt: "2026-12-01T09:00:00Z" },
    );
    expect(converted.currency).toBe("PHP");
    expect(converted.discount).toEqual({ currency: "PHP", minorUnits: "56250" });
  });
  it("handles percentage discounts in the strict decimal API", () => {
    const converted = convertExternalDecimalSnapshot(
      {
        currency: "USD",
        subtotal: { currency: "USD", decimal: "100.00" },
        discount: { currency: "USD", decimal: "10" },
        discountType: "percent",
        shipping: { currency: "USD", decimal: "0.00" },
        tax: { currency: "USD", decimal: "0.00" },
        total: { currency: "USD", decimal: "90.00" },
      },
      "USD",
      { source: "provider_quote", rate: "1", observedAt: "2026-12-01T09:00:00Z" },
    );
    expect(converted.discount).toEqual({ currency: "USD", minorUnits: "1000" });
  });
  it("bounds strict monetary values to the ERP numeric(14,2) integer capacity", () => {
    expect(decimalStringToMinorUnitString("999999999999.99", "USD")).toBe("99999999999999");
    expect(minorUnitStringToDecimalString("99999999999999", "USD")).toBe("999999999999.99");
    expect(decimalStringToMinorUnitString("999999999999.999", "KWD")).toBe("999999999999999");
    expect(() => decimalStringToMinorUnitString("1000000000000.00", "USD")).toThrow("supported");
    expect(() => decimalStringToMinorUnitString("1000000000000.000", "KWD")).toThrow("supported");
    expect(() => decimalStringToMinorUnitString("1.001", "USD")).toThrow("precision");
    expect(() => decimalStringToMinorUnitString("1.0000", "KWD")).toThrow("precision");
    expect(() => decimalStringToMinorUnitString("-0.01", "USD")).toThrow("non-negative");
    expect(() => decimalStringToMinorUnitString("1e3", "USD")).toThrow("decimal string");
    expect(() => decimalStringToMinorUnitString("NaN", "USD")).toThrow("decimal string");
    expect(() => decimalStringToMinorUnitString("1.1", "JPY")).toThrow("precision");
    expect(() => decimalStringToMinorUnitString("1", "toString")).toThrow(
      "Unsupported commerce currency",
    );
  });
  it("bounds FX rate representation and validates BigInt intermediates before persistence", () => {
    const zeroUsd = {
      currency: "USD",
      subtotal: { currency: "USD", decimal: "0.00" },
      discount: { currency: "USD", decimal: "0.00" },
      discountType: "amount" as const,
      shipping: { currency: "USD", decimal: "0.00" },
      tax: { currency: "USD", decimal: "0.00" },
      total: { currency: "USD", decimal: "0.00" },
    };
    expect(
      convertExternalDecimalSnapshot(zeroUsd, "PHP", {
        source: "provider_quote",
        rate: "999999999999.999999999999",
        observedAt: "2026-12-01T09:00:00Z",
      }).total.minorUnits,
    ).toBe("0");
    expect(() =>
      convertExternalDecimalSnapshot(zeroUsd, "PHP", {
        source: "provider_quote",
        rate: "1000000000000",
        observedAt: "2026-12-01T09:00:00Z",
      }),
    ).toThrow("precision");
    expect(() =>
      convertExternalDecimalSnapshot(zeroUsd, "PHP", {
        source: "provider_quote",
        rate: "1.0000000000001",
        observedAt: "2026-12-01T09:00:00Z",
      }),
    ).toThrow("precision");
    expect(() =>
      convertExternalDecimalSnapshot(
        {
          ...zeroUsd,
          subtotal: { currency: "USD", decimal: "999999999999.99" },
          total: { currency: "USD", decimal: "999999999999.99" },
        },
        "PHP",
        {
          source: "provider_quote",
          rate: "2",
          observedAt: "2026-12-01T09:00:00Z",
        },
      ),
    ).toThrow("supported");
  });
  it("serializes and validates strict monetary snapshots using JSON-safe strings", () => {
    const payload = {
      snapshot: {
        currency: "USD",
        subtotal: createDecimalMoney("123.40", "USD"),
        discount: createDecimalMoney("3.40", "USD"),
        discountType: "amount" as const,
        shipping: createDecimalMoney("0", "USD"),
        tax: createDecimalMoney("9.60", "USD"),
        total: createDecimalMoney("129.60", "USD"),
      },
      converted: {
        currency: "PHP",
        subtotal: createMinorUnitMoney("123.40", "PHP"),
        discount: createMinorUnitMoney("3.40", "PHP"),
        shipping: createMinorUnitMoney("0", "PHP"),
        tax: createMinorUnitMoney("9.60", "PHP"),
        total: createMinorUnitMoney("129.60", "PHP"),
      },
    };
    const json = JSON.stringify(payload);
    expect(json).toContain('"decimal":"123.40"');
    expect(json).toContain('"minorUnits":"12340"');
    const roundTrip: unknown = JSON.parse(json);
    expect(parseExternalDecimalSnapshot((roundTrip as { snapshot: unknown }).snapshot)).toEqual(
      payload.snapshot,
    );
    expect(
      parseMinorUnitMoney((roundTrip as { converted: { total: unknown } }).converted.total),
    ).toEqual({ currency: "PHP", minorUnits: "12960" });
    expect(typeof payload.converted.total.minorUnits).toBe("string");
    expect(() => JSON.stringify({ amount: 1n })).toThrow();
    expect(() => parseDecimalMoney({ currency: "USD", decimal: 1 })).toThrow("decimal string");
    expect(() => parseDecimalMoney({ currency: "USD", decimal: "1.00", extra: true })).toThrow(
      "payload shape",
    );
    expect(() => parseMinorUnitMoney({ currency: "USD", minorUnits: 1 })).toThrow(
      "must be strings",
    );
    expect(() => parseMinorUnitMoney({ currency: "USD", minorUnits: "-1" })).toThrow(
      "non-negative integer",
    );
    expect(() => minorUnitStringToDecimalString(1000 as unknown as string, "USD")).toThrow(
      "integer string",
    );
  });
  it("keeps strict FX rounding and reconciliation in integer minor units", () => {
    const converted = convertExternalDecimalSnapshot(
      {
        currency: "USD",
        subtotal: { currency: "USD", decimal: "1.00" },
        discount: { currency: "USD", decimal: "50.00" },
        discountType: "percent",
        shipping: { currency: "USD", decimal: "0.00" },
        tax: { currency: "USD", decimal: "0.00" },
        total: { currency: "USD", decimal: "1.00" },
      },
      "PHP",
      { source: "provider_quote", rate: "1.005", observedAt: "2026-12-01T09:00:00Z" },
    );
    expect(converted.subtotal.minorUnits).toBe("101");
    expect(converted.discount.minorUnits).toBe("50");
    const oneMinorUnitDifference = {
      ...converted,
      total: { currency: "PHP", minorUnits: "102" },
    };
    const twoMinorUnitDifference = {
      ...converted,
      total: { currency: "PHP", minorUnits: "103" },
    };
    expect(reconcileMinorUnitSnapshots(converted, oneMinorUnitDifference)).toBe(true);
    expect(reconcileMinorUnitSnapshots(converted, twoMinorUnitDifference)).toBe(false);
    expect(
      reconcileMinorUnitSnapshots(converted, twoMinorUnitDifference, {
        currency: "PHP",
        minorUnits: "2",
      }),
    ).toBe(true);
    expect(() =>
      reconcileMinorUnitSnapshots(converted, converted, {
        currency: "USD",
        minorUnits: "1",
      }),
    ).toThrow("currency");
    const sourceRounding = convertExternalDecimalSnapshot(
      {
        currency: "USD",
        subtotal: { currency: "USD", decimal: "0.01" },
        discount: { currency: "USD", decimal: "50" },
        discountType: "percent",
        shipping: { currency: "USD", decimal: "0" },
        tax: { currency: "USD", decimal: "0" },
        total: { currency: "USD", decimal: "0.01" },
      },
      "PHP",
      { source: "provider_quote", rate: "1.005", observedAt: "2026-12-01T09:00:00Z" },
    );
    expect(sourceRounding.discount.minorUnits).toBe("1");
  });
  it("validates strict fixed and percentage discount limits at currency precision", () => {
    const base = {
      currency: "USD",
      subtotal: { currency: "USD", decimal: "1.00" },
      discount: { currency: "USD", decimal: "1.00" },
      discountType: "amount" as const,
      shipping: { currency: "USD", decimal: "5.00" },
      tax: { currency: "USD", decimal: "2.00" },
      total: { currency: "USD", decimal: "7.00" },
    };
    expect(
      convertExternalDecimalSnapshot(base, "USD", {
        source: "provider_quote",
        rate: "1.000",
        observedAt: "2026-12-01T09:00:00Z",
      }).discount.minorUnits,
    ).toBe("100");
    expect(
      convertExternalDecimalSnapshot(
        {
          ...base,
          discount: { currency: "USD", decimal: "0.00" },
        },
        "USD",
        {
          source: "provider_quote",
          rate: "1",
          observedAt: "2026-12-01T09:00:00Z",
        },
      ).discount.minorUnits,
    ).toBe("0");
    expect(() =>
      convertExternalDecimalSnapshot(
        {
          ...base,
          discount: { currency: "USD", decimal: "1.01" },
        },
        "USD",
        {
          source: "provider_quote",
          rate: "1",
          observedAt: "2026-12-01T09:00:00Z",
        },
      ),
    ).toThrow("cannot exceed");
    expect(() =>
      convertExternalDecimalSnapshot(
        {
          ...base,
          discount: { currency: "USD", decimal: "-0.01" },
        },
        "USD",
        {
          source: "provider_quote",
          rate: "1",
          observedAt: "2026-12-01T09:00:00Z",
        },
      ),
    ).toThrow("non-negative");
    const fullPercentageDiscount = convertExternalDecimalSnapshot(
      {
        ...base,
        discount: { currency: "USD", decimal: "100.000000000000" },
        discountType: "percent",
      },
      "USD",
      {
        source: "provider_quote",
        rate: "1",
        observedAt: "2026-12-01T09:00:00Z",
      },
    );
    expect(fullPercentageDiscount.discount.minorUnits).toBe("100");
    expect(() =>
      convertExternalDecimalSnapshot(
        {
          ...base,
          discount: { currency: "USD", decimal: "100.000000000001" },
          discountType: "percent",
        },
        "USD",
        {
          source: "provider_quote",
          rate: "1",
          observedAt: "2026-12-01T09:00:00Z",
        },
      ),
    ).toThrow("cannot exceed");
    const retry = convertExternalDecimalSnapshot(base, "USD", {
      source: "provider_quote",
      rate: "1",
      observedAt: "2026-12-01T09:00:00Z",
    });
    expect(
      convertExternalDecimalSnapshot(base, "USD", {
        source: "provider_quote",
        rate: "1",
        observedAt: "2026-12-01T09:00:00Z",
      }),
    ).toEqual(retry);
    expect(
      convertExternalDecimalSnapshot(
        {
          ...base,
          currency: "KWD",
          subtotal: { currency: "KWD", decimal: "1.000" },
          discount: { currency: "KWD", decimal: "0.001" },
          shipping: { currency: "KWD", decimal: "0.000" },
          tax: { currency: "KWD", decimal: "0.000" },
          total: { currency: "KWD", decimal: "1.000" },
        },
        "KWD",
        {
          source: "provider_quote",
          rate: "1",
          observedAt: "2026-12-01T09:00:00Z",
        },
      ).discount.minorUnits,
    ).toBe("1");
  });
  it("does not expose a browser-verifiable webhook evidence constructor", () => {
    expect(sql).not.toMatch(/CREATE OR REPLACE FUNCTION public\.(verify|create).*webhook/i);
    expect(sql).toContain("_verification jsonb");
    expect(sql).toContain("auth.role() IS DISTINCT FROM 'service_role'");
  });
});

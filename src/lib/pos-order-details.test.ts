import { describe, expect, it } from "vitest";

import {
  ORDER_FULFILLMENT_OPTIONS,
  formatOrderFulfillmentSummary,
  formatSaleFulfillmentNotes,
  getOrderFulfillmentLabel,
  normalizeOrderFulfillmentType,
  parseSaleFulfillmentNotes,
} from "@/lib/pos-order-details";
import { buildReceiptEmailHtml } from "@/lib/receipt-email";
import { buildThermalReceiptPayloadFromSaleAndSnapshots } from "@/lib/tax/receipt-template";
import { buildReceiptPlainText, buildThermalReceiptHtml } from "@/lib/thermal-printer";

describe("pos-order-details", () => {
  it("exposes all four order fulfillment modes with labels", () => {
    expect(ORDER_FULFILLMENT_OPTIONS.map((opt) => opt.id)).toEqual([
      "dine_in",
      "take_out",
      "deliver",
      "pick_up",
    ]);
    expect(getOrderFulfillmentLabel("dine_in")).toBe("Dine-in");
    expect(getOrderFulfillmentLabel("take_out")).toBe("Take-out");
    expect(getOrderFulfillmentLabel("deliver")).toBe("Deliver");
    expect(getOrderFulfillmentLabel("pick_up")).toBe("Pick-up");
    expect(normalizeOrderFulfillmentType("Take-out")).toBe("take_out");
    expect(normalizeOrderFulfillmentType("Pick up")).toBe("pick_up");
  });

  it("roundtrips Dine-in with table number cleanly and drops irrelevant notes", () => {
    const encoded = formatSaleFulfillmentNotes({
      orderType: "dine_in",
      tableLabel: "Table 3",
      fulfillmentNote: "Should not persist for dine-in",
    });
    expect(encoded).toBe("[Fulfillment: Dine-in | Table: Table 3]");
    expect(parseSaleFulfillmentNotes(encoded)).toEqual({
      orderType: "dine_in",
      orderTypeLabel: "Dine-in",
      tableLabel: "Table 3",
      fulfillmentNote: undefined,
    });
  });

  it("roundtrips Take-out without table or fulfillment note", () => {
    const encoded = formatSaleFulfillmentNotes({
      orderType: "take_out",
      tableLabel: "Table 2",
      fulfillmentNote: "Ignored",
    });
    expect(encoded).toBe("[Fulfillment: Take-out]");
    expect(parseSaleFulfillmentNotes(encoded)).toEqual({
      orderType: "take_out",
      orderTypeLabel: "Take-out",
      tableLabel: undefined,
      fulfillmentNote: undefined,
    });
  });

  it("roundtrips Deliver and Pick-up with single-line normalized notes", () => {
    const deliverEncoded = formatSaleFulfillmentNotes({
      orderType: "deliver",
      tableLabel: "Table 1",
      fulfillmentNote: "123 Mabini St\nUnit 4B",
    });
    expect(deliverEncoded).toBe("[Fulfillment: Deliver]\nNote: 123 Mabini St Unit 4B");
    expect(parseSaleFulfillmentNotes(deliverEncoded)).toEqual({
      orderType: "deliver",
      orderTypeLabel: "Deliver",
      tableLabel: undefined,
      fulfillmentNote: "123 Mabini St Unit 4B",
    });

    const pickupEncoded = formatSaleFulfillmentNotes({
      orderType: "pick_up",
      fulfillmentNote: "Counter at 4:15 PM",
    });
    expect(parseSaleFulfillmentNotes(pickupEncoded)).toEqual({
      orderType: "pick_up",
      orderTypeLabel: "Pick-up",
      tableLabel: undefined,
      fulfillmentNote: "Counter at 4:15 PM",
    });
  });

  it("builds concise order fulfillment summaries", () => {
    expect(
      formatOrderFulfillmentSummary({
        orderType: "dine_in",
        tableLabel: "Table 5",
      }),
    ).toBe("Dine-in · Table 5");
    expect(
      formatOrderFulfillmentSummary({
        orderType: "deliver",
        tableLabel: "Table 5",
        fulfillmentNote: "Gate 2",
      }),
    ).toBe("Deliver · Gate 2");
  });

  it("carries customer, fulfillment mode, table, and note through thermal & email receipts", async () => {
    const payload = buildThermalReceiptPayloadFromSaleAndSnapshots({
      sale: {
        id: "sale-1",
        receiptNo: "SI-00012",
        createdAt: "2026-12-12T10:00:00.000Z",
        timeLabel: "Today, 6:00 PM",
        customerName: "Ana Cruz",
        orderType: "deliver",
        fulfillmentNote: "Unit 5B <Lobby>",
        method: "GCash",
        items: [{ name: "Iced Latte", qty: 2, price: 140 }],
        subtotal: 280,
        discountAmount: 0,
        total: 280,
      },
      shopFallback: {
        shopName: "Roastworks Cafe",
        currencyCode: "PHP",
        showVat: false,
      },
    });

    expect(payload.customerName).toBe("Ana Cruz");
    expect(payload.orderTypeLabel).toBe("Deliver");
    expect(payload.fulfillmentNote).toBe("Unit 5B <Lobby>");

    const plainText = buildReceiptPlainText(payload);
    expect(plainText).toContain("Customer: Ana Cruz");
    expect(plainText).toContain("Order: Deliver");
    expect(plainText).toContain("Order note: Unit 5B <Lobby>");

    const thermalHtml = await buildThermalReceiptHtml(payload);
    expect(thermalHtml).toContain("<span>Order:</span><span>Deliver</span>");
    expect(thermalHtml).toContain("Unit 5B &lt;Lobby&gt;");

    const emailHtml = buildReceiptEmailHtml(payload);
    expect(emailHtml).toContain("<td>Order</td>");
    expect(emailHtml).toContain("Deliver");
    expect(emailHtml).toContain("Unit 5B &lt;Lobby&gt;");
  });
});

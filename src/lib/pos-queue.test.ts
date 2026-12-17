import { beforeEach, describe, expect, it } from "vitest";
import {
  clearOfflineSalesForTest,
  enqueueOfflineSale,
  isManagerApprovalSyncError,
  listOfflineSales,
  removeOfflineSale,
  syncOfflineSalesQueue,
  type OfflineSalePayload,
} from "./pos-queue";

function makeSale(id: string, registerId: string | null = "reg-1"): OfflineSalePayload {
  return {
    id,
    businessId: "biz-1",
    customerId: "cust-1",
    customerName: "Walk-in",
    locationId: "loc-1",
    registerId,
    saleDate: "2026-11-29",
    orderDiscount: 0,
    orderDiscountType: "amount",
    statutoryDiscountType: null,
    statutoryBuyerName: null,
    statutoryBuyerId: null,
    statutoryBuyerTin: null,
    statutoryItemsEligible: false,
    lines: [
      {
        key: "p1",
        product_id: "p1",
        product_name: "Burger",
        quantity: 2,
        unit_price: 120,
        discount: 0,
        tax_rate: 12,
      },
    ],
    payments: [{ method: "cash", amount: 240, tendered: 250 }],
    total: 240,
  };
}

describe("offline POS queue", () => {
  beforeEach(async () => {
    await clearOfflineSalesForTest();
  });

  it("enqueues idempotently by sale UUID and isolates tills", async () => {
    await enqueueOfflineSale(makeSale("sale-a", "reg-1"));
    await enqueueOfflineSale(makeSale("sale-a", "reg-1"));
    await enqueueOfflineSale(makeSale("sale-b", "reg-2"));

    const all = await listOfflineSales("biz-1");
    expect(all).toHaveLength(2);

    const reg1 = await listOfflineSales("biz-1", { registerId: "reg-1" });
    expect(reg1.map((s) => s.id)).toEqual(["sale-a"]);
  });

  it("marks failures with error text and removes entries once synced idempotently", async () => {
    await enqueueOfflineSale(makeSale("sale-ok", "reg-1"));
    await enqueueOfflineSale(makeSale("sale-fail", "reg-1"));

    const seenIds: string[] = [];
    const firstPass = await syncOfflineSalesQueue({
      businessId: "biz-1",
      registerId: "reg-1",
      postSale: async (sale) => {
        seenIds.push(sale.id);
        if (sale.id === "sale-fail") {
          throw new Error("Manager approval required");
        }
      },
    });

    expect(firstPass.sent).toBe(1);
    expect(firstPass.failed).toBe(1);
    expect(seenIds).toEqual(["sale-ok", "sale-fail"]);
    expect(firstPass.remaining).toHaveLength(1);
    expect(firstPass.remaining[0]?.status).toBe("failed");
    expect(firstPass.remaining[0]?.attempts).toBe(1);
    expect(firstPass.remaining[0]?.lastError).toBe("Manager approval required");

    // Second retry preserves the exact sale UUID for idempotent RPC replay.
    const secondIds: string[] = [];
    const secondPass = await syncOfflineSalesQueue({
      businessId: "biz-1",
      registerId: "reg-1",
      postSale: async (sale) => {
        secondIds.push(sale.id);
      },
    });
    expect(secondIds).toEqual(["sale-fail"]);
    expect(secondPass.sent).toBe(1);
    expect(secondPass.remaining).toHaveLength(0);
  });

  it("allows discarding failed entries cleanly", async () => {
    await enqueueOfflineSale(makeSale("sale-discard", null));
    await removeOfflineSale("sale-discard");
    expect(await listOfflineSales("biz-1")).toHaveLength(0);
  });

  it("skips failed items on onlyQueued and skips approval errors during automatic reconnect", async () => {
    expect(
      isManagerApprovalSyncError("Manager approval required before completing this sale"),
    ).toBe(true);
    expect(isManagerApprovalSyncError("Discounts above 20% need manager approval")).toBe(true);
    expect(isManagerApprovalSyncError("Failed to fetch")).toBe(false);

    await enqueueOfflineSale(makeSale("sale-approval", "reg-1"));
    await enqueueOfflineSale(makeSale("sale-net", "reg-1"));

    // First auto-sync fails both and marks them status='failed'
    await syncOfflineSalesQueue({
      businessId: "biz-1",
      onlyQueued: true,
      postSale: async (sale) => {
        if (sale.id === "sale-approval") {
          throw new Error("Manager approval required before completing this sale");
        }
        throw new Error("Failed to fetch");
      },
    });

    // Subsequent background auto-sync (onlyQueued) must NOT re-attempt either failed sale
    const autoCalls: string[] = [];
    await syncOfflineSalesQueue({
      businessId: "biz-1",
      onlyQueued: true,
      postSale: async (sale) => {
        autoCalls.push(sale.id);
      },
    });
    expect(autoCalls).toEqual([]);

    // Reconnect pass skips manager-approval sales while recovering transient network errors
    const reconnectCalls: string[] = [];
    const reconnectRes = await syncOfflineSalesQueue({
      businessId: "biz-1",
      skipApprovalErrors: true,
      postSale: async (sale) => {
        reconnectCalls.push(sale.id);
      },
    });
    expect(reconnectCalls).toEqual(["sale-net"]);
    expect(reconnectRes.sent).toBe(1);
    expect(reconnectRes.remaining.map((s) => s.id)).toEqual(["sale-approval"]);
  });
});

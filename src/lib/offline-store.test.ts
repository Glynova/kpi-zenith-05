import { beforeEach, describe, expect, it } from "vitest";
import {
  applyOfflinePendingToShopState,
  clearOfflineAuthUser,
  clearOfflineStoreForTest,
  enqueueOfflineMutation,
  isLikelyOfflineError,
  listOfflineMutations,
  loadLatestOfflineSnapshotForUser,
  loadOfflineAuthUser,
  loadOfflineTaxWorkspace,
  loadOfflineWorkspaceSnapshot,
  patchOfflineWorkspaceSnapshot,
  saveOfflineAuthUser,
  saveOfflineTaxWorkspace,
  syncOfflineMutationsQueue,
  type OverlayCompatibleShopState,
} from "./offline-store";
import type { OfflineSaleRecord } from "./pos-queue";

describe("offline-store", () => {
  beforeEach(async () => {
    await clearOfflineStoreForTest();
  });

  it("persists offline auth user and workspace/tax snapshots across lookups", async () => {
    await saveOfflineAuthUser({
      id: "user-1",
      email: "cashier@shop.test",
      name: "Maria",
    });
    const auth = await loadOfflineAuthUser();
    expect(auth?.id).toBe("user-1");
    expect(auth?.email).toBe("cashier@shop.test");

    await patchOfflineWorkspaceSnapshot({
      userId: "user-1",
      businessId: "biz-1",
      shopState: { shopName: "Corner Store", items: [] },
      memberships: [{ business_id: "biz-1", role: "owner" }],
    });
    await patchOfflineWorkspaceSnapshot({
      userId: "user-1",
      businessId: "biz-1",
      settingsRow: { currency: "PHP" },
    });

    const snap = await loadOfflineWorkspaceSnapshot("user-1", "biz-1");
    expect(snap?.shopState).toEqual({ shopName: "Corner Store", items: [] });
    expect(snap?.memberships).toEqual([{ business_id: "biz-1", role: "owner" }]);
    expect(snap?.settingsRow).toEqual({ currency: "PHP" });

    const latest = await loadLatestOfflineSnapshotForUser("user-1");
    expect(latest?.businessId).toBe("biz-1");

    await saveOfflineTaxWorkspace("biz-1", { profile: { countryCode: "PH" } });
    const tax = await loadOfflineTaxWorkspace<{ profile: { countryCode: string } }>("biz-1");
    expect(tax?.profile.countryCode).toBe("PH");

    await clearOfflineAuthUser();
    expect(await loadOfflineAuthUser()).toBeNull();
  });

  it("applies offline sales and core mutations optimistically to cached shop state", () => {
    const baseState: OverlayCompatibleShopState = {
      userName: "Ana",
      lastGrandTotal: 1000,
      items: [
        { id: "item-1", name: "Iced Coffee", stock: 20, trackStock: true },
        { id: "item-2", name: "Sandwich", stock: 10, trackStock: true },
        { id: "item-3", name: "Service Fee", stock: 0, trackStock: false },
      ],
      customers: [
        {
          id: "cust-existing",
          name: "Old Client",
          phone: "09170000000",
          email: "",
          lastVisit: "Yesterday",
          balanceOwed: 500,
          daysOverdue: 2,
        },
      ],
      expenses: [],
      sales: [],
    };

    const mutations = [
      {
        id: "mut-cust",
        businessId: "biz-1",
        kind: "customer_create" as const,
        title: "New customer: Juan",
        summary: "09181112222",
        payload: {
          id: "cust-new",
          name: "Juan",
          phone: "09181112222",
          email: "",
        },
        createdAt: "2026-12-17T08:00:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "mut-collect",
        businessId: "biz-1",
        kind: "customer_collect" as const,
        title: "Collected from Old Client",
        summary: "PHP 200.00",
        payload: {
          customerId: "cust-existing",
          amount: 200,
        },
        createdAt: "2026-12-17T08:01:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "mut-exp",
        businessId: "biz-1",
        kind: "expense_create" as const,
        title: "Ice delivery",
        summary: "PHP 150.00",
        payload: {
          id: "exp-1",
          title: "Ice delivery",
          category: "Supplies",
          amount: 150,
          paidWith: "Cash",
        },
        createdAt: "2026-12-17T08:02:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "mut-count",
        businessId: "biz-1",
        kind: "stock_count" as const,
        title: "Stock count",
        summary: "1 item counted",
        payload: {
          counts: { "item-2": 15 },
        },
        createdAt: "2026-12-17T08:03:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "mut-waste",
        businessId: "biz-1",
        kind: "stock_wastage" as const,
        title: "Wastage: Sandwich",
        summary: "-2",
        payload: {
          itemId: "item-2",
          qty: 2,
          reason: "Expired",
        },
        createdAt: "2026-12-17T08:04:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
    ];

    const queuedSales: OfflineSaleRecord[] = [
      {
        id: "sale-offline-1",
        businessId: "biz-1",
        customerId: "cust-new",
        customerName: "Juan",
        locationId: "loc-1",
        registerId: "reg-1",
        saleDate: "2026-12-17",
        orderDiscount: 0,
        orderDiscountType: "amount",
        statutoryDiscountType: null,
        statutoryBuyerName: null,
        statutoryBuyerId: null,
        statutoryBuyerTin: null,
        statutoryItemsEligible: false,
        lines: [
          {
            key: "item-1",
            product_id: "item-1",
            product_name: "Iced Coffee",
            quantity: 3,
            unit_price: 100,
            discount: 0,
            tax_rate: 0,
          },
          {
            key: "item-3",
            product_id: "item-3",
            product_name: "Service Fee",
            quantity: 1,
            unit_price: 50,
            discount: 0,
            tax_rate: 0,
          },
        ],
        payments: [{ method: "credit", amount: 350 }],
        total: 350,
        offline: true,
        createdAt: "2026-12-17T08:05:00.000Z",
        attempts: 0,
        status: "queued",
        lastError: null,
      },
    ];

    const next = applyOfflinePendingToShopState(baseState, queuedSales, mutations);

    expect(next.items.find((i) => i.id === "item-1")?.stock).toBe(17);
    expect(next.items.find((i) => i.id === "item-2")?.stock).toBe(13);
    expect(next.items.find((i) => i.id === "item-3")?.stock).toBe(0);
    expect(next.customers.find((c) => c.id === "cust-existing")?.balanceOwed).toBe(300);
    expect(next.customers.find((c) => c.id === "cust-new")?.balanceOwed).toBe(350);
    expect(next.expenses).toHaveLength(1);
    expect(next.expenses[0]?.queuedOffline).toBe(true);
    expect(next.sales).toHaveLength(1);
    expect(next.sales[0]?.queuedOffline).toBe(true);
    expect(next.sales[0]?.status).toBe("Pay later");
    expect(next.lastGrandTotal).toBe(1350);
  });

  it("prioritizes customer_create during outbox replay and records errors before retry", async () => {
    await enqueueOfflineMutation({
      id: "mut-exp-first",
      businessId: "biz-1",
      kind: "expense_create",
      title: "Paper bags",
      summary: "PHP 90.00",
      payload: { id: "exp-1", amount: 90 },
    });
    await enqueueOfflineMutation({
      id: "mut-cust-second",
      businessId: "biz-1",
      kind: "customer_create",
      title: "Customer",
      summary: "0917",
      payload: { id: "cust-1", name: "Ramon" },
    });

    const order: string[] = [];
    const firstPass = await syncOfflineMutationsQueue({
      businessId: "biz-1",
      replay: async (rec, idMap) => {
        order.push(rec.id);
        if (rec.kind === "customer_create") {
          idMap.set("cust-1", "cust-1");
        } else {
          throw new Error("Temporary network error");
        }
      },
    });

    expect(order).toEqual(["mut-cust-second", "mut-exp-first"]);
    expect(firstPass.sent).toBe(1);
    expect(firstPass.failed).toBe(1);
    expect(firstPass.remaining[0]?.status).toBe("failed");
    expect(firstPass.remaining[0]?.attempts).toBe(1);
    expect(firstPass.remaining[0]?.lastError).toBe("Temporary network error");

    const retryPass = await syncOfflineMutationsQueue({
      businessId: "biz-1",
      replay: async () => {},
    });
    expect(retryPass.sent).toBe(1);
    expect(retryPass.failed).toBe(0);
    expect(await listOfflineMutations("biz-1")).toHaveLength(0);
  });

  it("detects transient network failure errors", () => {
    expect(isLikelyOfflineError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isLikelyOfflineError({ message: "ERR_INTERNET_DISCONNECTED" })).toBe(true);
    expect(isLikelyOfflineError(new Error("Invalid password"))).toBe(false);
  });
});

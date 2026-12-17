import { beforeEach, describe, expect, it } from "vitest";
import {
  applyOfflinePendingToShopState,
  clearOfflineAuthUser,
  clearOfflineStoreForTest,
  clearPersistedQueryCache,
  enqueueOfflineMutation,
  isLikelyOfflineError,
  listOfflineMutations,
  loadAllPersistedQueryRecords,
  loadLatestOfflineSnapshotForUser,
  loadOfflineAuthUser,
  loadOfflineTaxWorkspace,
  loadOfflineWorkspaceSnapshot,
  patchOfflineWorkspaceSnapshot,
  saveOfflineAuthUser,
  saveOfflineTaxWorkspace,
  savePersistedQueryRecord,
  shouldPersistQueryKey,
  syncOfflineMutationsQueue,
  withOfflineTimeout,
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

  it("detects transient network, abort, gateway, and timeout failure errors", async () => {
    expect(isLikelyOfflineError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isLikelyOfflineError({ message: "ERR_INTERNET_DISCONNECTED" })).toBe(true);
    expect(isLikelyOfflineError(new DOMException("Aborted", "AbortError"))).toBe(true);
    expect(isLikelyOfflineError({ name: "AuthRetryableFetchError", message: "Retry" })).toBe(true);
    expect(isLikelyOfflineError({ status: 0 })).toBe(true);
    expect(isLikelyOfflineError({ status: 502 })).toBe(true);
    expect(isLikelyOfflineError({ status: 503 })).toBe(true);
    expect(isLikelyOfflineError({ status: 504 })).toBe(true);
    expect(isLikelyOfflineError({ code: "PGRST000", message: "Database unreachable" })).toBe(true);
    expect(isLikelyOfflineError(new Error("Request timeout while connecting"))).toBe(true);
    expect(isLikelyOfflineError(new Error("Invalid password"))).toBe(false);

    await expect(
      withOfflineTimeout(new Promise(() => {}), 15, "Custom lie-fi timeout"),
    ).rejects.toThrow("Custom lie-fi timeout");
  });

  it("persists eligible queries, filters expired or sensitive keys, and clears cache on sign-out", async () => {
    expect(shouldPersistQueryKey(["shop-workspace", "u-1", "biz-1"])).toBe(true);
    expect(shouldPersistQueryKey(["finance-cards", "biz-1"])).toBe(true);
    expect(shouldPersistQueryKey(["admin-tenants"])).toBe(false);
    expect(shouldPersistQueryKey(["affiliate-status"])).toBe(false);
    expect(shouldPersistQueryKey(["paymongo-status"])).toBe(false);
    expect(shouldPersistQueryKey(["auth-session"])).toBe(false);

    const now = Date.now();
    await savePersistedQueryRecord({
      queryHash: '["shop-workspace","u-1","biz-1"]',
      queryKey: ["shop-workspace", "u-1", "biz-1"],
      data: { shopName: "Corner Store" },
      dataUpdatedAt: now,
    });
    await savePersistedQueryRecord({
      queryHash: '["stale-query","biz-1"]',
      queryKey: ["stale-query", "biz-1"],
      data: { stale: true },
      dataUpdatedAt: now - 15 * 24 * 60 * 60 * 1000,
    });
    await savePersistedQueryRecord({
      queryHash: '["admin-secret"]',
      queryKey: ["admin-secret"],
      data: { secret: true },
      dataUpdatedAt: now,
    });

    const records = await loadAllPersistedQueryRecords();
    expect(records).toHaveLength(1);
    expect(records[0]?.queryKey).toEqual(["shop-workspace", "u-1", "biz-1"]);
    expect(records[0]?.data).toEqual({ shopName: "Corner Store" });

    await clearOfflineAuthUser();
    expect(await loadAllPersistedQueryRecords()).toHaveLength(0);

    await savePersistedQueryRecord({
      queryHash: '["invoices","biz-1"]',
      queryKey: ["invoices", "biz-1"],
      data: [{ id: "inv-1" }],
      dataUpdatedAt: Date.now(),
    });
    await clearPersistedQueryCache();
    expect(await loadAllPersistedQueryRecords()).toHaveLength(0);
  });

  it("applies catalog, supplier, register, cash, X-reading, and delete mutations optimistically", () => {
    const baseState: OverlayCompatibleShopState = {
      userName: "Ana",
      lastGrandTotal: 0,
      items: [
        { id: "item-existing", name: "Bottled Water", stock: 12, price: 20, trackStock: true },
        { id: "item-remove", name: "Discontinued Mug", stock: 4, price: 99, trackStock: true },
      ],
      categories: [{ id: "cat-1", name: "Drinks", color: "blue", count: 1 }],
      suppliers: [],
      customers: [],
      expenses: [],
      sales: [],
      cashDrawerOpen: false,
      activeRegisterId: null,
      cashRegisters: [],
      openingCash: 0,
      cashAddedToday: 0,
      cashRemovedToday: 0,
      xReadings: [],
    };

    const mutations = [
      {
        id: "m-cat",
        businessId: "biz-1",
        kind: "category_create" as const,
        title: "Snacks",
        summary: "Category",
        payload: { id: "cat-2", name: "Snacks" },
        createdAt: "2026-12-17T08:00:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "m-sup",
        businessId: "biz-1",
        kind: "supplier_create" as const,
        title: "Metro Wholesale",
        summary: "0917",
        payload: { id: "sup-1", name: "Metro Wholesale", contact: "Joy", phone: "0917" },
        createdAt: "2026-12-17T08:01:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "m-item",
        businessId: "biz-1",
        kind: "item_create" as const,
        title: "Chips",
        summary: "PHP 35",
        payload: { id: "item-new", name: "Chips", categoryId: "cat-2", price: 35, stock: 24 },
        createdAt: "2026-12-17T08:02:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "m-bulk-item",
        businessId: "biz-1",
        kind: "item_bulk_create" as const,
        title: "Bulk import",
        summary: "1 item",
        payload: {
          items: [{ id: "item-bulk", name: "Crackers", categoryId: "cat-2", price: 15, stock: 30 }],
        },
        createdAt: "2026-12-17T08:03:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "m-upd",
        businessId: "biz-1",
        kind: "item_update" as const,
        title: "Edit water",
        summary: "Price update",
        payload: { itemId: "item-existing", patch: { price: 25, stock: 18 } },
        createdAt: "2026-12-17T08:04:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "m-bc",
        businessId: "biz-1",
        kind: "item_bulk_barcode" as const,
        title: "Barcodes",
        summary: "1 barcode",
        payload: { assignments: [{ itemId: "item-new", barcode: "4800001234567" }] },
        createdAt: "2026-12-17T08:05:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "m-del",
        businessId: "biz-1",
        kind: "item_delete" as const,
        title: "Delete mug",
        summary: "Removed",
        payload: { itemId: "item-remove" },
        createdAt: "2026-12-17T08:06:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "m-reg",
        businessId: "biz-1",
        kind: "register_open" as const,
        title: "Open register",
        summary: "PHP 1000",
        payload: { id: "reg-1", name: "Counter 1", openingCash: 1000 },
        createdAt: "2026-12-17T08:07:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "m-cash-in",
        businessId: "biz-1",
        kind: "cash_txn" as const,
        title: "Float added",
        summary: "PHP 500",
        payload: { type: "cash_in", amount: 500 },
        createdAt: "2026-12-17T08:08:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "m-cash-out",
        businessId: "biz-1",
        kind: "cash_txn" as const,
        title: "Petty cash",
        summary: "PHP 120",
        payload: { type: "cash_out", amount: 120 },
        createdAt: "2026-12-17T08:09:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
      {
        id: "m-x",
        businessId: "biz-1",
        kind: "x_reading_create" as const,
        title: "X-reading #1",
        summary: "Shift",
        payload: {
          record: {
            id: "x-1",
            xNumber: 1,
            readingDate: "2026-12-17",
            registerId: "reg-1",
            registerName: "Counter 1",
            periodStart: "2026-12-17T08:00:00.000Z",
            periodEnd: "2026-12-17T08:10:00.000Z",
            beginningInvoice: null,
            endingInvoice: null,
            transactionCount: 0,
            beginningGrandTotal: 0,
            endingGrandTotal: 0,
            grossSales: 0,
            vatableSales: 0,
            vatAmount: 0,
            vatExemptSales: 0,
            zeroRatedSales: 0,
            nonVatSales: 0,
            discounts: 0,
            statutoryDiscounts: {},
            voids: 0,
            voidCount: 0,
            refunds: 0,
            netSales: 0,
            paymentTotals: {},
            openingCash: 1000,
            cashAdded: 500,
            cashRemoved: 120,
            expectedCash: 1380,
            generatedByName: "Ana",
            createdAt: "2026-12-17T08:10:00.000Z",
          },
        },
        createdAt: "2026-12-17T08:10:00.000Z",
        attempts: 0,
        status: "queued" as const,
        lastError: null,
      },
    ];

    const next = applyOfflinePendingToShopState(baseState, [], mutations);

    expect(next.categories?.map((c) => c.name)).toEqual(["Drinks", "Snacks"]);
    expect(next.suppliers?.map((s) => s.name)).toEqual(["Metro Wholesale"]);
    expect(next.items.find((i) => i.id === "item-new")?.barcode).toBe("4800001234567");
    expect(next.items.find((i) => i.id === "item-bulk")?.category).toBe("Snacks");
    expect(next.items.find((i) => i.id === "item-existing")?.price).toBe(25);
    expect(next.items.find((i) => i.id === "item-existing")?.stock).toBe(18);
    expect(next.items.some((i) => i.id === "item-remove")).toBe(false);
    expect(next.cashDrawerOpen).toBe(true);
    expect(next.activeRegisterId).toBe("reg-1");
    expect(next.openingCash).toBe(1000);
    expect(next.cashAddedToday).toBe(500);
    expect(next.cashRemovedToday).toBe(120);
    expect(next.xReadings).toHaveLength(1);
    expect(next.xReadings?.[0]?.expectedCash).toBe(1380);
  });

  it("replays offline mutations in strict causal dependency order", async () => {
    const ops: Array<{ id: string; kind: Parameters<typeof enqueueOfflineMutation>[0]["kind"] }> = [
      { id: "m-del", kind: "item_delete" },
      { id: "m-x", kind: "x_reading_create" },
      { id: "m-cash", kind: "cash_txn" },
      { id: "m-reg", kind: "register_open" },
      { id: "m-upd", kind: "item_update" },
      { id: "m-item", kind: "item_create" },
      { id: "m-sup", kind: "supplier_create" },
      { id: "m-cat", kind: "category_create" },
    ];

    for (const op of ops) {
      await enqueueOfflineMutation({
        id: op.id,
        businessId: "biz-1",
        kind: op.kind,
        title: op.id,
        summary: "",
        payload: {},
      });
    }

    const replayOrder: string[] = [];
    const res = await syncOfflineMutationsQueue({
      businessId: "biz-1",
      replay: async (rec) => {
        replayOrder.push(rec.kind);
      },
    });

    expect(res.sent).toBe(8);
    expect(res.failed).toBe(0);
    expect(replayOrder).toEqual([
      "category_create",
      "supplier_create",
      "item_create",
      "item_update",
      "register_open",
      "cash_txn",
      "x_reading_create",
      "item_delete",
    ]);
  });
});

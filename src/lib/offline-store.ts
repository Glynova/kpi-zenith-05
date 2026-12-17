import type { OfflineSaleRecord } from "@/lib/pos-queue";

export const OFFLINE_QUEUE_CHANGED_EVENT = "daraven-offline-queue-changed";

export type OfflineAuthUser = {
  id: string;
  email: string;
  name: string;
  updatedAt: string;
};

export type OfflineMutationKind =
  "expense_create" | "stock_count" | "stock_wastage" | "customer_create" | "customer_collect";

export type OfflineMutationStatus = "queued" | "syncing" | "failed";

export type OfflineMutationRecord = {
  id: string;
  businessId: string;
  kind: OfflineMutationKind;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  createdAt: string;
  attempts: number;
  status: OfflineMutationStatus;
  lastError: string | null;
};

export type OfflineSnapshotRecord = {
  key: string;
  userId: string;
  businessId: string;
  shopState?: unknown;
  memberships?: unknown[];
  settingsRow?: unknown;
  onboardingRow?: unknown;
  syncedAt: string;
};

type OfflineTaxRecord = {
  businessId: string;
  taxWorkspace: unknown;
  syncedAt: string;
};

const DB_NAME = "daraven-offline-workspace-v1";
const DB_VERSION = 1;
const STORE_AUTH = "auth";
const STORE_SNAPSHOTS = "snapshots";
const STORE_OUTBOX = "outbox";
const STORE_TAX = "tax";

const memoryAuth = new Map<string, OfflineAuthUser>();
const memorySnapshots = new Map<string, OfflineSnapshotRecord>();
const memoryOutbox = new Map<string, OfflineMutationRecord>();
const memoryTax = new Map<string, OfflineTaxRecord>();

export function emitOfflineQueueChanged(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_CHANGED_EVENT));
  } catch {
    // ignore in non-DOM runtimes
  }
}

export function isNavigatorOnline(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.onLine !== "boolean") return true;
  return navigator.onLine;
}

export function isLikelyOfflineError(error: unknown): boolean {
  if (!isNavigatorOnline()) return true;
  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === "object" && "message" in error
        ? String((error as { message: unknown }).message)
        : typeof error === "string"
          ? error
          : "";
  return /Failed to fetch|NetworkError|Load failed|ERR_INTERNET_DISCONNECTED|ERR_NETWORK|fetch failed|network request failed|The Internet connection appears to be offline|timeout/i.test(
    message,
  );
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined";
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_AUTH)) {
        db.createObjectStore(STORE_AUTH, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        const snap = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: "key" });
        snap.createIndex("userId", "userId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
        const outbox = db.createObjectStore(STORE_OUTBOX, { keyPath: "id" });
        outbox.createIndex("businessId", "businessId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_TAX)) {
        db.createObjectStore(STORE_TAX, { keyPath: "businessId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error("Failed to open offline workspace IndexedDB"));
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openOfflineDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB get failed"));
    });
  } finally {
    db.close();
  }
}

async function idbPut(storeName: string, value: unknown): Promise<void> {
  const db = await openOfflineDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB put failed"));
    });
  } finally {
    db.close();
  }
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openOfflineDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB delete failed"));
    });
  } finally {
    db.close();
  }
}

async function idbGetAllByIndex<T>(
  storeName: string,
  indexName: string,
  value: string,
): Promise<T[]> {
  const db = await openOfflineDb();
  try {
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const index = tx.objectStore(storeName).index(indexName);
      const req = index.getAll(value);
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB index query failed"));
    });
  } finally {
    db.close();
  }
}

/* ---------------- Auth cache ---------------- */

export async function saveOfflineAuthUser(user: {
  id: string;
  email: string;
  name: string;
}): Promise<void> {
  const record: OfflineAuthUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    updatedAt: new Date().toISOString(),
  };
  memoryAuth.set("current", record);
  if (!hasIndexedDb()) return;
  try {
    await idbPut(STORE_AUTH, { key: "current", ...record });
  } catch {
    // ignore storage errors
  }
}

export async function loadOfflineAuthUser(): Promise<OfflineAuthUser | null> {
  if (!hasIndexedDb()) {
    return memoryAuth.get("current") ?? null;
  }
  try {
    const res = await idbGet<OfflineAuthUser & { key?: string }>(STORE_AUTH, "current");
    if (!res?.id) return memoryAuth.get("current") ?? null;
    return {
      id: res.id,
      email: res.email,
      name: res.name,
      updatedAt: res.updatedAt,
    };
  } catch {
    return memoryAuth.get("current") ?? null;
  }
}

export async function clearOfflineAuthUser(): Promise<void> {
  memoryAuth.delete("current");
  if (!hasIndexedDb()) return;
  try {
    await idbDelete(STORE_AUTH, "current");
  } catch {
    // ignore
  }
}

/* ---------------- Workspace snapshot cache ---------------- */

export function snapshotKey(userId: string, businessId: string): string {
  return `${userId}:${businessId}`;
}

export async function patchOfflineWorkspaceSnapshot(input: {
  userId: string;
  businessId: string;
  shopState?: unknown;
  memberships?: unknown[];
  settingsRow?: unknown;
  onboardingRow?: unknown;
}): Promise<void> {
  const key = snapshotKey(input.userId, input.businessId);
  const existing = await loadOfflineWorkspaceSnapshot(input.userId, input.businessId);
  const next: OfflineSnapshotRecord = {
    key,
    userId: input.userId,
    businessId: input.businessId,
    shopState: input.shopState !== undefined ? input.shopState : existing?.shopState,
    memberships: input.memberships !== undefined ? input.memberships : existing?.memberships,
    settingsRow: input.settingsRow !== undefined ? input.settingsRow : existing?.settingsRow,
    onboardingRow:
      input.onboardingRow !== undefined ? input.onboardingRow : existing?.onboardingRow,
    syncedAt: new Date().toISOString(),
  };
  memorySnapshots.set(key, next);
  if (!hasIndexedDb()) return;
  try {
    await idbPut(STORE_SNAPSHOTS, next);
  } catch {
    // ignore quota errors gracefully
  }
}

export async function loadOfflineWorkspaceSnapshot(
  userId: string,
  businessId: string | null | undefined,
): Promise<OfflineSnapshotRecord | null> {
  if (!userId) return null;
  if (businessId) {
    const key = snapshotKey(userId, businessId);
    if (!hasIndexedDb()) {
      return memorySnapshots.get(key) ?? null;
    }
    try {
      const exact = await idbGet<OfflineSnapshotRecord>(STORE_SNAPSHOTS, key);
      if (exact) return exact;
    } catch {
      return memorySnapshots.get(key) ?? null;
    }
  }
  return loadLatestOfflineSnapshotForUser(userId);
}

export async function loadLatestOfflineSnapshotForUser(
  userId: string,
): Promise<OfflineSnapshotRecord | null> {
  if (!userId) return null;
  if (!hasIndexedDb()) {
    const matches = [...memorySnapshots.values()].filter((s) => s.userId === userId);
    return matches.sort((a, b) => b.syncedAt.localeCompare(a.syncedAt))[0] ?? null;
  }
  try {
    const all = await idbGetAllByIndex<OfflineSnapshotRecord>(STORE_SNAPSHOTS, "userId", userId);
    return all.sort((a, b) => b.syncedAt.localeCompare(a.syncedAt))[0] ?? null;
  } catch {
    const matches = [...memorySnapshots.values()].filter((s) => s.userId === userId);
    return matches.sort((a, b) => b.syncedAt.localeCompare(a.syncedAt))[0] ?? null;
  }
}

/* ---------------- Tax workspace cache ---------------- */

export async function saveOfflineTaxWorkspace(
  businessId: string,
  taxWorkspace: unknown,
): Promise<void> {
  if (!businessId) return;
  const rec: OfflineTaxRecord = {
    businessId,
    taxWorkspace,
    syncedAt: new Date().toISOString(),
  };
  memoryTax.set(businessId, rec);
  if (!hasIndexedDb()) return;
  try {
    await idbPut(STORE_TAX, rec);
  } catch {
    // ignore
  }
}

export async function loadOfflineTaxWorkspace<T = unknown>(businessId: string): Promise<T | null> {
  if (!businessId) return null;
  if (!hasIndexedDb()) {
    return (memoryTax.get(businessId)?.taxWorkspace as T | undefined) ?? null;
  }
  try {
    const rec = await idbGet<OfflineTaxRecord>(STORE_TAX, businessId);
    return (rec?.taxWorkspace as T | undefined) ?? null;
  } catch {
    return (memoryTax.get(businessId)?.taxWorkspace as T | undefined) ?? null;
  }
}

/* ---------------- Core Shop Mutations Outbox ---------------- */

export async function enqueueOfflineMutation(input: {
  id?: string;
  businessId: string;
  kind: OfflineMutationKind;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
}): Promise<OfflineMutationRecord> {
  const id = input.id || crypto.randomUUID();
  const record: OfflineMutationRecord = {
    id,
    businessId: input.businessId,
    kind: input.kind,
    title: input.title,
    summary: input.summary,
    payload: input.payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
    status: "queued",
    lastError: null,
  };
  memoryOutbox.set(id, record);
  if (hasIndexedDb()) {
    await idbPut(STORE_OUTBOX, record);
  }
  emitOfflineQueueChanged();
  return record;
}

export async function listOfflineMutations(businessId: string): Promise<OfflineMutationRecord[]> {
  if (!businessId) return [];
  let items: OfflineMutationRecord[];
  if (!hasIndexedDb()) {
    items = [...memoryOutbox.values()].filter((m) => m.businessId === businessId);
  } else {
    try {
      items = await idbGetAllByIndex<OfflineMutationRecord>(STORE_OUTBOX, "businessId", businessId);
    } catch {
      items = [...memoryOutbox.values()].filter((m) => m.businessId === businessId);
    }
  }
  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function removeOfflineMutation(id: string): Promise<void> {
  memoryOutbox.delete(id);
  if (hasIndexedDb()) {
    await idbDelete(STORE_OUTBOX, id);
  }
  emitOfflineQueueChanged();
}

export async function updateOfflineMutationStatus(
  id: string,
  patch: Partial<Pick<OfflineMutationRecord, "status" | "attempts" | "lastError">>,
): Promise<void> {
  let existing = memoryOutbox.get(id);
  if (!existing && hasIndexedDb()) {
    existing = await idbGet<OfflineMutationRecord>(STORE_OUTBOX, id);
  }
  if (!existing) return;
  const updated = { ...existing, ...patch };
  memoryOutbox.set(id, updated);
  if (hasIndexedDb()) {
    await idbPut(STORE_OUTBOX, updated);
  }
  emitOfflineQueueChanged();
}

export async function clearOfflineStoreForTest(): Promise<void> {
  memoryAuth.clear();
  memorySnapshots.clear();
  memoryOutbox.clear();
  memoryTax.clear();
}

/* ---------------- Optimistic Workspace Overlay ---------------- */

type OverlayItem = {
  id: string;
  name: string;
  stock: number;
  trackStock?: boolean;
  sellBy?: string;
};

type OverlayCustomer = {
  id: string;
  name: string;
  phone: string;
  email: string;
  notes?: string;
  lastVisit: string;
  balanceOwed: number;
  daysOverdue: number;
  tin?: string;
  address?: string;
  isWithholdingAgent?: boolean;
  defaultCwtAtc?: string | null;
};

type OverlayExpense = {
  id: string;
  title: string;
  category: string;
  amount: number;
  paidWith: "Cash" | "GCash" | "Bank" | "Credit card";
  date: string;
  createdAt?: string;
  note?: string;
  supplierId?: string | null;
  supplierName?: string | null;
  supplierTin?: string | null;
  subjectToEwt?: boolean;
  vendorVatRegistered?: boolean;
  ewtAtcCode?: string | null;
  ewtRate?: number;
  taxBaseAmount?: number;
  inputVatAmount?: number;
  ewtAmount?: number;
  netPayableAmount?: number;
  journalEntryId?: string | null;
  queuedOffline?: boolean;
};

type OverlaySale = {
  id: string;
  receiptNo: string;
  createdAt: string;
  timeLabel: string;
  customerId?: string;
  customerName: string;
  cashierName: string;
  method: "Cash" | "GCash" | "Card" | "Split" | "Pay later";
  items: Array<{ itemId: string; name: string; qty: number; price: number; note?: string }>;
  subtotal: number;
  discountLabel?: string;
  discountAmount: number;
  discountIdNumber?: string;
  buyerTaxId?: string;
  total: number;
  cashGiven?: number;
  changeGiven?: number;
  status: "Paid" | "Pay later" | "Refunded";
  queuedOffline?: boolean;
  orderType?: string;
  tableLabel?: string;
  fulfillmentNote?: string;
  registerId?: string | null;
  receiptSnapshot?: unknown;
};

export type OverlayCompatibleShopState = {
  userName?: string;
  lastGrandTotal?: number;
  items: OverlayItem[];
  customers: OverlayCustomer[];
  expenses: OverlayExpense[];
  sales: OverlaySale[];
};

function mapOfflinePayMethodLabel(raw?: string | null): OverlaySale["method"] {
  const s = String(raw ?? "cash").toLowerCase();
  if (s === "digital_wallet" || s === "gcash" || s === "qrph") return "GCash";
  if (s === "card") return "Card";
  if (s === "credit" || s === "pay_later") return "Pay later";
  if (s === "split") return "Split";
  return "Cash";
}

export function applyOfflinePendingToShopState<T extends OverlayCompatibleShopState>(
  baseState: T,
  queuedSales: OfflineSaleRecord[],
  queuedMutations: OfflineMutationRecord[],
): T {
  if (queuedSales.length === 0 && queuedMutations.length === 0) {
    return baseState;
  }

  let items = baseState.items.map((it) => ({ ...it }));
  let customers = baseState.customers.map((c) => ({ ...c }));
  let expenses = [...baseState.expenses];
  let sales = [...baseState.sales];
  let lastGrandTotal = Number(baseState.lastGrandTotal ?? 0);

  const existingCustomerIds = new Set(customers.map((c) => c.id));
  const existingExpenseIds = new Set(expenses.map((e) => e.id));
  const existingSaleIds = new Set(sales.map((s) => s.id));

  for (const mut of [...queuedMutations].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const p = mut.payload;
    if (mut.kind === "customer_create") {
      const custId = String(p.id ?? mut.id);
      if (!existingCustomerIds.has(custId)) {
        existingCustomerIds.add(custId);
        customers.push({
          id: custId,
          name: String(p.name ?? "Customer"),
          phone: String(p.phone ?? ""),
          email: String(p.email ?? ""),
          notes: p.notes ? String(p.notes) : undefined,
          lastVisit: "Today",
          balanceOwed: 0,
          daysOverdue: 0,
          tin: p.tin ? String(p.tin) : undefined,
          address: p.address ? String(p.address) : undefined,
          isWithholdingAgent: !!p.isWithholdingAgent,
          defaultCwtAtc: p.defaultCwtAtc ? String(p.defaultCwtAtc) : null,
        });
        customers = customers.sort((a, b) => a.name.localeCompare(b.name));
      }
    } else if (mut.kind === "customer_collect") {
      const customerId = String(p.customerId ?? "");
      const amount = Number(p.amount ?? 0);
      customers = customers.map((c) =>
        c.id === customerId
          ? {
              ...c,
              balanceOwed: Math.max(0, Number(c.balanceOwed ?? 0) - amount),
              lastVisit: "Today",
            }
          : c,
      );
    } else if (mut.kind === "expense_create") {
      const expId = String(p.id ?? mut.id);
      if (!existingExpenseIds.has(expId)) {
        existingExpenseIds.add(expId);
        expenses = [
          {
            id: expId,
            title: String(p.title ?? mut.title),
            category: String(p.category ?? "General"),
            amount: Number(p.amount ?? 0),
            paidWith: (p.paidWith as OverlayExpense["paidWith"]) ?? "Cash",
            date: "Pending sync",
            createdAt: mut.createdAt,
            note: p.note ? String(p.note) : undefined,
            supplierId: p.supplierId ? String(p.supplierId) : null,
            supplierName: p.supplierName ? String(p.supplierName) : null,
            supplierTin: p.supplierTin ? String(p.supplierTin) : null,
            subjectToEwt: !!p.subjectToEwt,
            vendorVatRegistered: p.vendorVatRegistered !== false,
            ewtAtcCode: p.ewtAtcCode ? String(p.ewtAtcCode) : null,
            ewtRate: Number(p.ewtRate ?? 0),
            taxBaseAmount: Number(p.taxBaseAmount ?? 0),
            inputVatAmount: Number(p.inputVatAmount ?? 0),
            ewtAmount: Number(p.ewtAmount ?? 0),
            netPayableAmount: Number(p.netPayableAmount ?? p.amount ?? 0),
            journalEntryId: p.journalEntryId ? String(p.journalEntryId) : null,
            queuedOffline: true,
          },
          ...expenses,
        ];
      }
    } else if (mut.kind === "stock_count") {
      const counts = (p.counts as Record<string, number> | undefined) ?? {};
      items = items.map((it) =>
        counts[it.id] !== undefined ? { ...it, stock: Math.max(0, Number(counts[it.id])) } : it,
      );
    } else if (mut.kind === "stock_wastage") {
      const itemId = String(p.itemId ?? "");
      const qty = Math.max(0, Number(p.qty ?? 0));
      items = items.map((it) =>
        it.id === itemId && it.trackStock !== false
          ? { ...it, stock: Math.max(0, Number(it.stock ?? 0) - qty) }
          : it,
      );
    }
  }

  for (const q of queuedSales) {
    for (const line of q.lines ?? []) {
      const qty = Math.max(0, Number(line.quantity ?? 0));
      if (!line.product_id || qty <= 0) continue;
      items = items.map((it) =>
        it.id === line.product_id && it.trackStock !== false
          ? { ...it, stock: Math.max(0, Number(it.stock ?? 0) - qty) }
          : it,
      );
    }

    const isPayLater = q.payments.length === 0 || q.payments[0]?.method === "credit";
    if (isPayLater && q.customerId) {
      customers = customers.map((c) =>
        c.id === q.customerId
          ? { ...c, balanceOwed: Math.max(0, Number(c.balanceOwed ?? 0) + Number(q.total ?? 0)) }
          : c,
      );
    }

    if (!existingSaleIds.has(q.id)) {
      existingSaleIds.add(q.id);
      lastGrandTotal += Number(q.total ?? 0);
      const snap =
        q.receiptSnapshot && typeof q.receiptSnapshot === "object"
          ? (q.receiptSnapshot as Record<string, unknown>)
          : null;
      const queuedSaleEntry: OverlaySale = {
        id: q.id,
        receiptNo:
          (typeof snap?.documentNumber === "string" && snap.documentNumber) ||
          `OFFLINE-${q.id.slice(0, 6).toUpperCase()}`,
        createdAt: q.createdAt,
        timeLabel: "Queued offline",
        customerId: q.customerId ?? undefined,
        customerName: q.customerName ?? q.statutoryBuyerName ?? "Walk-in",
        cashierName: baseState.userName || "Cashier",
        method: q.payments[0] ? mapOfflinePayMethodLabel(q.payments[0].method) : "Pay later",
        items: (q.lines ?? []).map((l) => ({
          itemId: l.product_id,
          name: l.product_name,
          qty: Number(l.quantity ?? 1),
          price: Number(l.unit_price ?? 0),
        })),
        subtotal: Number(q.total ?? 0),
        discountLabel: q.statutoryDiscountType ?? undefined,
        discountAmount: Number(q.orderDiscount ?? 0),
        discountIdNumber: q.statutoryBuyerId ?? undefined,
        buyerTaxId: q.statutoryBuyerTin ?? undefined,
        total: Number(q.total ?? 0),
        cashGiven: q.payments[0]?.tendered ?? undefined,
        changeGiven:
          q.payments[0]?.tendered != null
            ? Math.max(0, Number(q.payments[0].tendered) - Number(q.total ?? 0))
            : undefined,
        status: isPayLater ? "Pay later" : "Paid",
        queuedOffline: true,
        orderType: q.orderType,
        tableLabel: q.tableLabel,
        fulfillmentNote: q.fulfillmentNote,
        registerId: q.registerId ?? null,
        receiptSnapshot: snap ?? undefined,
      };
      sales = [queuedSaleEntry, ...sales];
    }
  }

  return {
    ...baseState,
    items,
    customers,
    expenses,
    sales,
    lastGrandTotal,
  };
}

/* ---------------- Sequential Outbox Replay ---------------- */

export type SyncMutationsResult = {
  sent: number;
  failed: number;
  remaining: OfflineMutationRecord[];
  errors: Array<{ id: string; message: string }>;
  customerIdMap: Map<string, string>;
};

export async function syncOfflineMutationsQueue(input: {
  businessId: string;
  onlyIds?: string[];
  customerIdMap?: Map<string, string>;
  replay: (record: OfflineMutationRecord, customerIdMap: Map<string, string>) => Promise<void>;
  onProgress?: () => void;
}): Promise<SyncMutationsResult> {
  const all = await listOfflineMutations(input.businessId);
  const targets = input.onlyIds ? all.filter((m) => input.onlyIds!.includes(m.id)) : all;
  const customerIdMap = input.customerIdMap ?? new Map<string, string>();

  // Prioritize customer creations so downstream collections or sales resolve real IDs
  const ordered = [...targets].sort((a, b) => {
    if (a.kind === "customer_create" && b.kind !== "customer_create") return -1;
    if (a.kind !== "customer_create" && b.kind === "customer_create") return 1;
    return a.createdAt.localeCompare(b.createdAt);
  });

  let sent = 0;
  let failed = 0;
  const errors: Array<{ id: string; message: string }> = [];

  for (const record of ordered) {
    await updateOfflineMutationStatus(record.id, { status: "syncing" });
    input.onProgress?.();
    try {
      await input.replay(record, customerIdMap);
      await removeOfflineMutation(record.id);
      sent++;
    } catch (error) {
      const message =
        error && typeof error === "object" && "message" in error
          ? String((error as { message: unknown }).message)
          : String(error);
      await updateOfflineMutationStatus(record.id, {
        status: "failed",
        attempts: record.attempts + 1,
        lastError: message,
      });
      failed++;
      errors.push({ id: record.id, message });
    }
    input.onProgress?.();
  }

  const remaining = await listOfflineMutations(input.businessId);
  return { sent, failed, remaining, errors, customerIdMap };
}

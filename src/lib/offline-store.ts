import type { QueryClient } from "@tanstack/react-query";
import { dateInTimeZone, DEFAULT_BUSINESS_TIMEZONE, isoDateKey } from "@/lib/date-range";
import type { OfflineSaleRecord } from "@/lib/pos-queue";

export const OFFLINE_QUEUE_CHANGED_EVENT = "daraven-offline-queue-changed";

export type OfflineAuthUser = {
  id: string;
  email: string;
  name: string;
  updatedAt: string;
};

export type OfflineMutationKind =
  | "expense_create"
  | "stock_count"
  | "stock_wastage"
  | "customer_create"
  | "customer_collect"
  | "category_create"
  | "supplier_create"
  | "item_create"
  | "item_bulk_create"
  | "item_update"
  | "item_bulk_barcode"
  | "item_delete"
  | "register_open"
  | "cash_txn"
  | "x_reading_create";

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
  subscription?: unknown;
  syncedAt: string;
};

type OfflineTaxRecord = {
  businessId: string;
  taxWorkspace: unknown;
  syncedAt: string;
};

type PersistedQueryRecord = {
  queryHash: string;
  queryKey: unknown[];
  data: unknown;
  dataUpdatedAt: number;
  savedAt: string;
};

const DB_NAME = "daraven-offline-workspace-v1";
const DB_VERSION = 2;
const STORE_AUTH = "auth";
const STORE_SNAPSHOTS = "snapshots";
const STORE_OUTBOX = "outbox";
const STORE_TAX = "tax";
const STORE_QUERIES = "queries";

const memoryAuth = new Map<string, OfflineAuthUser>();
const memorySnapshots = new Map<string, OfflineSnapshotRecord>();
const memoryOutbox = new Map<string, OfflineMutationRecord>();
const memoryTax = new Map<string, OfflineTaxRecord>();
const memoryQueries = new Map<string, PersistedQueryRecord>();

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
  if (error instanceof DOMException && error.name === "AbortError") return true;
  if (error && typeof error === "object") {
    const obj = error as { name?: unknown; status?: unknown; code?: unknown };
    const name = typeof obj.name === "string" ? obj.name : "";
    const status = typeof obj.status === "number" ? obj.status : null;
    const code = typeof obj.code === "string" ? obj.code : "";
    if (/AbortError|AuthRetryableFetchError/i.test(name)) return true;
    if (status === 0 || status === 502 || status === 503 || status === 504) return true;
    if (code === "PGRST000" || code === "ECONNABORTED" || code === "ETIMEDOUT") return true;
  }
  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === "object" && "message" in error
        ? String((error as { message: unknown }).message)
        : typeof error === "string"
          ? error
          : "";
  return /Failed to fetch|NetworkError|Load failed|ERR_INTERNET_DISCONNECTED|ERR_NETWORK|fetch failed|network request failed|The Internet connection appears to be offline|timeout|timed out|AbortError|AuthRetryableFetchError|503 Service Unavailable|504 Gateway/i.test(
    message,
  );
}

/**
 * Bounds async network calls during "lie-fi" cellular/captive-portal conditions so offline UI
 * recovers immediately rather than hanging indefinitely on a stalled socket.
 */
export async function withOfflineTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 6500,
  label = "Request timed out",
): Promise<T> {
  if (!isNavigatorOnline()) {
    throw new Error("Offline mode active");
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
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
      if (!db.objectStoreNames.contains(STORE_QUERIES)) {
        db.createObjectStore(STORE_QUERIES, { keyPath: "queryHash" });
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
  await clearPersistedQueryCache();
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
  subscription?: unknown;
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
    subscription: input.subscription !== undefined ? input.subscription : existing?.subscription,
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
  memoryQueries.clear();
}

/* ---------------- Persistent TanStack Query Cache ---------------- */

const QUERY_CACHE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

export function shouldPersistQueryKey(queryKey: unknown): boolean {
  if (!Array.isArray(queryKey) || queryKey.length === 0) return false;
  const head = String(queryKey[0] ?? "");
  if (!head) return false;
  if (
    head === "admin" ||
    head === "platform-admin" ||
    head === "affiliate-status" ||
    head === "partner-dashboard" ||
    head.startsWith("admin-") ||
    head.startsWith("affiliate-") ||
    head.startsWith("paymongo") ||
    head.startsWith("paypal") ||
    head.startsWith("auth")
  ) {
    return false;
  }
  return true;
}

function cloneJsonSafe<T>(value: T): T | undefined {
  if (value === undefined) return undefined;
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return undefined;
  }
}

export async function savePersistedQueryRecord(input: {
  queryHash: string;
  queryKey: unknown[];
  data: unknown;
  dataUpdatedAt: number;
}): Promise<void> {
  if (!input.queryHash || !shouldPersistQueryKey(input.queryKey)) return;
  const clonedKey = cloneJsonSafe(input.queryKey);
  const clonedData = cloneJsonSafe(input.data);
  if (!clonedKey || clonedData === undefined) return;
  const record: PersistedQueryRecord = {
    queryHash: input.queryHash,
    queryKey: clonedKey,
    data: clonedData,
    dataUpdatedAt: Number(input.dataUpdatedAt) || Date.now(),
    savedAt: new Date().toISOString(),
  };
  memoryQueries.set(input.queryHash, record);
  if (!hasIndexedDb()) return;
  try {
    await idbPut(STORE_QUERIES, record);
  } catch {
    // ignore IndexedDB quota/serialization errors
  }
}

export async function loadAllPersistedQueryRecords(): Promise<PersistedQueryRecord[]> {
  const cutoff = Date.now() - QUERY_CACHE_MAX_AGE_MS;
  let records: PersistedQueryRecord[];
  if (!hasIndexedDb()) {
    records = [...memoryQueries.values()];
  } else {
    try {
      const db = await openOfflineDb();
      try {
        records = await new Promise<PersistedQueryRecord[]>((resolve, reject) => {
          const tx = db.transaction(STORE_QUERIES, "readonly");
          const req = tx.objectStore(STORE_QUERIES).getAll();
          req.onsuccess = () => resolve((req.result as PersistedQueryRecord[]) ?? []);
          req.onerror = () => reject(req.error ?? new Error("IndexedDB getAll failed"));
        });
      } finally {
        db.close();
      }
    } catch {
      records = [...memoryQueries.values()];
    }
  }
  return records.filter((r) => (Number(r.dataUpdatedAt) || 0) >= cutoff);
}

export async function clearPersistedQueryCache(): Promise<void> {
  memoryQueries.clear();
  if (!hasIndexedDb()) return;
  try {
    const db = await openOfflineDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_QUERIES, "readwrite");
        tx.objectStore(STORE_QUERIES).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB clear failed"));
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}

export async function hydrateQueryClientFromOfflineStore(
  queryClient: QueryClient,
): Promise<number> {
  const records = await loadAllPersistedQueryRecords();
  let hydrated = 0;
  for (const rec of records) {
    if (!shouldPersistQueryKey(rec.queryKey)) continue;
    const existing = queryClient.getQueryData(rec.queryKey);
    if (existing !== undefined) continue;
    queryClient.setQueryData(rec.queryKey, rec.data, { updatedAt: rec.dataUpdatedAt });
    hydrated += 1;
  }
  return hydrated;
}

export function subscribeQueryClientOfflinePersistence(queryClient: QueryClient): () => void {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated") return;
    if (event.action.type !== "success") return;
    const q = event.query;
    if (q.state.status !== "success" || q.state.data === undefined) return;
    if (!shouldPersistQueryKey(q.queryKey)) return;

    const hash = q.queryHash;
    const prevTimer = timers.get(hash);
    if (prevTimer) clearTimeout(prevTimer);
    timers.set(
      hash,
      setTimeout(() => {
        timers.delete(hash);
        void savePersistedQueryRecord({
          queryHash: hash,
          queryKey: [...q.queryKey],
          data: q.state.data,
          dataUpdatedAt: q.state.dataUpdatedAt,
        });
      }, 250),
    );
  });

  return () => {
    unsubscribe();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  };
}

/* ---------------- Optimistic Workspace Overlay ---------------- */

type OverlayItem = {
  id: string;
  name: string;
  category?: string;
  categoryId?: string | null;
  sellBy?: string;
  price?: number;
  cost?: number;
  stock: number;
  lowStockAlert?: number;
  barcode?: string;
  hasDedicatedBarcode?: boolean;
  sku?: string;
  imageUrl?: string | null;
  trackSerials?: boolean;
  trackStock?: boolean;
  isIngredientOnly?: boolean;
  sellOnline?: boolean;
  taxRate?: number | null;
  defaultTaxType?: string | null;
  tone?: "blue" | "amber" | "green" | "pink" | "violet";
};

type OverlayCategory = {
  id: string;
  name: string;
  color: string;
  count: number;
};

type OverlaySupplier = {
  id: string;
  name: string;
  contact: string;
  phone: string;
  email?: string;
  balanceOwed: number;
  lastOrder: string;
  tin?: string;
  address?: string;
  vatRegistered?: boolean;
  taxpayerClassification?: "individual" | "corporate";
  defaultEwtAtc?: string | null;
};

type OverlayRegister = {
  id: string;
  name: string;
  status: string;
  openingCash: number;
  openedAt?: string | null;
};

type OverlayXReading = {
  id: string;
  xNumber: number;
  readingDate: string;
  registerId?: string | null;
  registerName?: string;
  periodStart: string;
  periodEnd: string;
  beginningInvoice?: string | null;
  endingInvoice?: string | null;
  transactionCount: number;
  beginningGrandTotal: number;
  endingGrandTotal: number;
  grossSales: number;
  vatableSales: number;
  vatAmount: number;
  vatExemptSales: number;
  zeroRatedSales: number;
  nonVatSales: number;
  discounts: number;
  statutoryDiscounts: Record<string, number>;
  voids: number;
  voidCount: number;
  refunds: number;
  netSales: number;
  paymentTotals: Record<string, number>;
  openingCash: number;
  cashAdded: number;
  cashRemoved: number;
  expectedCash: number;
  generatedByName: string;
  createdAt: string;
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
  timezone?: string;
  lastGrandTotal?: number;
  items: OverlayItem[];
  categories?: OverlayCategory[];
  suppliers?: OverlaySupplier[];
  customers: OverlayCustomer[];
  expenses: OverlayExpense[];
  sales: OverlaySale[];
  cashDrawerOpen?: boolean;
  cashDrawerDate?: string;
  activeRegisterId?: string | null;
  cashRegisters?: OverlayRegister[];
  openingCash?: number;
  cashAddedToday?: number;
  cashRemovedToday?: number;
  xReadings?: OverlayXReading[];
};

const OVERLAY_CAT_COLORS = ["blue", "amber", "pink", "violet", "green"] as const;
const OVERLAY_ITEM_TONES = ["blue", "amber", "green", "pink", "violet"] as const;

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
  let categories = baseState.categories ? baseState.categories.map((c) => ({ ...c })) : undefined;
  let suppliers = baseState.suppliers ? baseState.suppliers.map((s) => ({ ...s })) : undefined;
  let customers = baseState.customers.map((c) => ({ ...c }));
  let expenses = [...baseState.expenses];
  let sales = [...baseState.sales];
  let lastGrandTotal = Number(baseState.lastGrandTotal ?? 0);
  let cashDrawerOpen = baseState.cashDrawerOpen;
  let activeRegisterId = baseState.activeRegisterId;
  let cashRegisters = baseState.cashRegisters ? [...baseState.cashRegisters] : undefined;
  let openingCash = baseState.openingCash;
  const activeTimeZone = baseState.timezone?.trim() || DEFAULT_BUSINESS_TIMEZONE;
  const todayBusinessDate = dateInTimeZone(new Date(), activeTimeZone);
  const sameCashDrawerDay =
    !baseState.cashDrawerDate || baseState.cashDrawerDate === todayBusinessDate;
  let cashAddedToday = sameCashDrawerDay ? Number(baseState.cashAddedToday ?? 0) : 0;
  let cashRemovedToday = sameCashDrawerDay ? Number(baseState.cashRemovedToday ?? 0) : 0;
  let xReadings = baseState.xReadings ? [...baseState.xReadings] : undefined;

  const existingCategoryIds = new Set((categories ?? []).map((c) => c.id));
  const existingSupplierIds = new Set((suppliers ?? []).map((s) => s.id));
  const existingItemIds = new Set(items.map((it) => it.id));
  const existingCustomerIds = new Set(customers.map((c) => c.id));
  const existingExpenseIds = new Set(expenses.map((e) => e.id));
  const existingSaleIds = new Set(sales.map((s) => s.id));
  const existingXIds = new Set((xReadings ?? []).map((x) => x.id));

  for (const mut of [...queuedMutations].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const p = mut.payload;
    if (mut.kind === "category_create") {
      const catId = String(p.id ?? mut.id);
      const catName = String(p.name ?? mut.title).trim();
      if (categories && catName && !existingCategoryIds.has(catId)) {
        existingCategoryIds.add(catId);
        categories.push({
          id: catId,
          name: catName,
          color: OVERLAY_CAT_COLORS[categories.length % OVERLAY_CAT_COLORS.length],
          count: 0,
        });
        categories = categories.sort((a, b) => a.name.localeCompare(b.name));
      }
    } else if (mut.kind === "supplier_create") {
      const supId = String(p.id ?? mut.id);
      if (suppliers && !existingSupplierIds.has(supId)) {
        existingSupplierIds.add(supId);
        suppliers.push({
          id: supId,
          name: String(p.name ?? mut.title),
          contact: String(p.contact ?? ""),
          phone: String(p.phone ?? ""),
          email: p.email ? String(p.email) : undefined,
          balanceOwed: 0,
          lastOrder: "No orders yet",
          tin: p.tin ? String(p.tin) : undefined,
          address: p.address ? String(p.address) : undefined,
          vatRegistered: p.vatRegistered !== false,
          taxpayerClassification:
            p.taxpayerClassification === "individual" ? "individual" : "corporate",
          defaultEwtAtc: p.defaultEwtAtc ? String(p.defaultEwtAtc) : null,
        });
        suppliers = suppliers.sort((a, b) => a.name.localeCompare(b.name));
      }
    } else if (mut.kind === "item_create") {
      const itemId = String(p.id ?? mut.id);
      if (!existingItemIds.has(itemId)) {
        existingItemIds.add(itemId);
        const categoryId = p.categoryId ? String(p.categoryId) : null;
        const categoryName =
          String(p.categoryName ?? "").trim() ||
          categories?.find((c) => c.id === categoryId)?.name ||
          "General";
        const barcode = String(p.barcode ?? "").trim();
        items.push({
          id: itemId,
          name: String(p.name ?? mut.title),
          category: categoryName,
          categoryId,
          sellBy: String(p.sellBy ?? "pc"),
          price: Math.max(0, Number(p.price ?? 0)),
          cost: Math.max(0, Number(p.cost ?? 0)),
          stock: Math.max(0, Number(p.stock ?? 0)),
          lowStockAlert: Math.max(0, Number(p.lowStockAlert ?? 0)),
          barcode,
          hasDedicatedBarcode: Boolean(barcode),
          sku: p.sku ? String(p.sku) : undefined,
          imageUrl: p.imageUrl ? String(p.imageUrl) : null,
          trackSerials: !!p.trackSerials,
          trackStock: true,
          isIngredientOnly: !!p.isIngredientOnly,
          sellOnline: p.sellOnline !== false,
          taxRate: p.taxRate !== undefined ? Number(p.taxRate) : undefined,
          defaultTaxType: p.defaultTaxType ? String(p.defaultTaxType) : undefined,
          tone: OVERLAY_ITEM_TONES[items.length % OVERLAY_ITEM_TONES.length],
        });
        items = items.sort((a, b) => a.name.localeCompare(b.name));
      }
    } else if (mut.kind === "item_bulk_create") {
      const bulkList = Array.isArray(p.items) ? (p.items as Record<string, unknown>[]) : [];
      for (const entry of bulkList) {
        const itemId = String(entry.id ?? "");
        if (!itemId || existingItemIds.has(itemId)) continue;
        existingItemIds.add(itemId);
        const categoryId = entry.categoryId ? String(entry.categoryId) : null;
        const categoryName =
          String(entry.categoryName ?? "").trim() ||
          categories?.find((c) => c.id === categoryId)?.name ||
          "General";
        const barcode = String(entry.barcode ?? "").trim();
        items.push({
          id: itemId,
          name: String(entry.name ?? "Item"),
          category: categoryName,
          categoryId,
          sellBy: String(entry.sellBy ?? "pc"),
          price: Math.max(0, Number(entry.price ?? 0)),
          cost: Math.max(0, Number(entry.cost ?? 0)),
          stock: Math.max(0, Number(entry.stock ?? 0)),
          lowStockAlert: Math.max(0, Number(entry.lowStockAlert ?? 0)),
          barcode,
          hasDedicatedBarcode: Boolean(barcode),
          sku: entry.sku ? String(entry.sku) : undefined,
          trackStock: true,
          sellOnline: true,
          taxRate: entry.taxRate !== undefined ? Number(entry.taxRate) : undefined,
          defaultTaxType: entry.defaultTaxType ? String(entry.defaultTaxType) : undefined,
          tone: OVERLAY_ITEM_TONES[items.length % OVERLAY_ITEM_TONES.length],
        });
      }
      items = items.sort((a, b) => a.name.localeCompare(b.name));
    } else if (mut.kind === "item_update") {
      const itemId = String(p.itemId ?? "");
      const patch = (p.patch as Record<string, unknown> | undefined) ?? {};
      items = items.map((it) => {
        if (it.id !== itemId) return it;
        const nextCatId =
          patch.categoryId !== undefined
            ? patch.categoryId
              ? String(patch.categoryId)
              : null
            : it.categoryId;
        const nextCatName =
          patch.categoryName !== undefined
            ? String(patch.categoryName)
            : patch.categoryId !== undefined
              ? (categories?.find((c) => c.id === nextCatId)?.name ?? it.category)
              : it.category;
        const nextBarcode =
          patch.barcode !== undefined ? String(patch.barcode ?? "").trim() : it.barcode;
        return {
          ...it,
          ...(patch.name !== undefined ? { name: String(patch.name) } : {}),
          ...(patch.price !== undefined ? { price: Math.max(0, Number(patch.price)) } : {}),
          ...(patch.cost !== undefined ? { cost: Math.max(0, Number(patch.cost)) } : {}),
          ...(patch.stock !== undefined ? { stock: Math.max(0, Number(patch.stock)) } : {}),
          ...(patch.lowStockAlert !== undefined
            ? { lowStockAlert: Math.max(0, Number(patch.lowStockAlert)) }
            : {}),
          ...(patch.sellBy !== undefined ? { sellBy: String(patch.sellBy) } : {}),
          ...(patch.sellOnline !== undefined ? { sellOnline: Boolean(patch.sellOnline) } : {}),
          ...(patch.trackSerials !== undefined
            ? { trackSerials: Boolean(patch.trackSerials) }
            : {}),
          ...(patch.categoryId !== undefined || patch.categoryName !== undefined
            ? { categoryId: nextCatId, category: nextCatName }
            : {}),
          ...(patch.barcode !== undefined
            ? { barcode: nextBarcode, hasDedicatedBarcode: Boolean(nextBarcode) }
            : {}),
        };
      });
    } else if (mut.kind === "item_bulk_barcode") {
      const assignments = Array.isArray(p.assignments)
        ? (p.assignments as Array<{ itemId?: unknown; barcode?: unknown }>)
        : [];
      const byId = new Map<string, string>();
      for (const a of assignments) {
        const iid = String(a.itemId ?? "");
        const bc = String(a.barcode ?? "").trim();
        if (iid && bc) byId.set(iid, bc);
      }
      if (byId.size > 0) {
        items = items.map((it) => {
          const assigned = byId.get(it.id);
          return assigned ? { ...it, barcode: assigned, hasDedicatedBarcode: true } : it;
        });
      }
    } else if (mut.kind === "item_delete") {
      const itemId = String(p.itemId ?? "");
      if (itemId) {
        items = items.filter((it) => it.id !== itemId);
        existingItemIds.delete(itemId);
      }
    } else if (mut.kind === "customer_create") {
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
    } else if (mut.kind === "register_open") {
      const regId = String(p.id ?? mut.id);
      const openCashVal = Math.max(0, Number(p.openingCash ?? 0));
      const regName = String(p.name ?? "Main till");
      const openedAt = String(p.openedAt ?? mut.createdAt);
      cashDrawerOpen = true;
      openingCash = openCashVal;
      activeRegisterId = regId;
      if (cashRegisters && !cashRegisters.some((r) => r.id === regId)) {
        cashRegisters = [
          {
            id: regId,
            name: regName,
            status: "open",
            openingCash: openCashVal,
            openedAt,
          },
          ...cashRegisters,
        ];
      }
    } else if (mut.kind === "cash_txn") {
      const txnDate =
        typeof p.transactionDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.transactionDate)
          ? p.transactionDate
          : isoDateKey(mut.createdAt, activeTimeZone);
      if (txnDate && txnDate !== todayBusinessDate) {
        continue;
      }
      const txnType = String(p.type ?? "cash_in");
      const amt = Math.max(0, Number(p.amount ?? 0));
      if (txnType === "cash_in") {
        cashAddedToday += amt;
      } else if (txnType === "cash_out") {
        cashRemovedToday += amt;
      }
    } else if (mut.kind === "x_reading_create") {
      const rec = p.record as OverlayXReading | undefined;
      if (xReadings && rec?.id && !existingXIds.has(rec.id)) {
        existingXIds.add(rec.id);
        xReadings = [rec, ...xReadings];
      }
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
    ...(categories !== undefined ? { categories } : {}),
    ...(suppliers !== undefined ? { suppliers } : {}),
    customers,
    expenses,
    sales,
    lastGrandTotal,
    ...(cashDrawerOpen !== undefined ? { cashDrawerOpen } : {}),
    ...(activeRegisterId !== undefined ? { activeRegisterId } : {}),
    ...(cashRegisters !== undefined ? { cashRegisters } : {}),
    ...(openingCash !== undefined ? { openingCash } : {}),
    ...(baseState.cashAddedToday !== undefined ? { cashAddedToday } : {}),
    ...(baseState.cashRemovedToday !== undefined ? { cashRemovedToday } : {}),
    ...(xReadings !== undefined ? { xReadings } : {}),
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

const MUTATION_SYNC_PRIORITY: Record<OfflineMutationKind, number> = {
  category_create: 0,
  supplier_create: 1,
  item_create: 2,
  item_bulk_create: 2,
  item_update: 3,
  item_bulk_barcode: 3,
  customer_create: 4,
  register_open: 4,
  stock_count: 5,
  stock_wastage: 5,
  expense_create: 5,
  customer_collect: 5,
  cash_txn: 5,
  x_reading_create: 6,
  item_delete: 7,
};

export async function syncOfflineMutationsQueue(input: {
  businessId: string;
  onlyIds?: string[];
  onlyQueued?: boolean;
  customerIdMap?: Map<string, string>;
  replay: (record: OfflineMutationRecord, idMap: Map<string, string>) => Promise<void>;
  onProgress?: () => void;
}): Promise<SyncMutationsResult> {
  const all = await listOfflineMutations(input.businessId);
  const targets = all.filter((m) => {
    if (input.onlyIds && !input.onlyIds.includes(m.id)) return false;
    if (input.onlyQueued && m.status === "failed") return false;
    return true;
  });
  const customerIdMap = input.customerIdMap ?? new Map<string, string>();

  // Causal ordering: categories -> suppliers -> items -> item edits -> customers/register -> stock/financials -> X-readings -> archives
  const ordered = [...targets].sort((a, b) => {
    const pDiff = (MUTATION_SYNC_PRIORITY[a.kind] ?? 99) - (MUTATION_SYNC_PRIORITY[b.kind] ?? 99);
    if (pDiff !== 0) return pDiff;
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

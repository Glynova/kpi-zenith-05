import type { OrderFulfillmentType } from "@/lib/pos-order-details";
import type { CartLine } from "@/lib/sales";
import { computeBirRetryBackoffMs } from "@/lib/unified-sales";

export type OfflineSaleStatus = "queued" | "syncing" | "failed";

export type OfflineSalePayload = {
  id: string;
  businessId: string;
  customerId: string | null;
  customerName?: string | null;
  orderType?: OrderFulfillmentType;
  tableLabel?: string;
  fulfillmentNote?: string;
  notes?: string | null;
  locationId: string | null;
  registerId: string | null;
  saleDate: string;
  orderDiscount: number;
  orderDiscountType: "amount" | "percent";
  statutoryDiscountType: string | null;
  statutoryBuyerName: string | null;
  statutoryBuyerId: string | null;
  statutoryBuyerTin: string | null;
  statutoryItemsEligible: boolean;
  taxInclusive?: boolean;
  receiptSnapshot?: Record<string, unknown> | null;
  lines: CartLine[];
  payments: Array<{
    method: string;
    amount: number;
    tendered?: number | null;
    reference?: string | null;
  }>;
  total: number;
  offline?: boolean;
  pendingInvoiceNumber?: boolean;
};

export type OfflineSaleRecord = OfflineSalePayload & {
  createdAt: string;
  attempts: number;
  lastError: string | null;
  status: OfflineSaleStatus;
};

const DB_NAME = "daraven-pos-offline-v1";
const DB_VERSION = 1;
const STORE_NAME = "sales";

function notifyOfflineSaleQueueChanged(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent("daraven-offline-queue-changed"));
  } catch {
    // ignore in test/non-DOM environments
  }
}

const memoryStore = new Map<string, OfflineSaleRecord>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined";
}

function legacyStorageKey(businessId: string): string {
  return `daraven-pos-queue-${businessId}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("businessId", "businessId", { unique: false });
        store.createIndex("registerId", "registerId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
  });
}

async function idbPut(record: OfflineSaleRecord): Promise<void> {
  if (!hasIndexedDb()) {
    memoryStore.set(record.id, { ...record });
    return;
  }
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
    });
  } finally {
    db.close();
  }
}

async function idbDelete(id: string): Promise<void> {
  if (!hasIndexedDb()) {
    memoryStore.delete(id);
    return;
  }
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB delete failed"));
    });
  } finally {
    db.close();
  }
}

async function idbGet(id: string): Promise<OfflineSaleRecord | undefined> {
  if (!hasIndexedDb()) {
    return memoryStore.get(id);
  }
  const db = await openDb();
  try {
    return await new Promise<OfflineSaleRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result as OfflineSaleRecord | undefined);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB read failed"));
    });
  } finally {
    db.close();
  }
}

async function idbGetByBusiness(businessId: string): Promise<OfflineSaleRecord[]> {
  if (!hasIndexedDb()) {
    return [...memoryStore.values()].filter((r) => r.businessId === businessId);
  }
  const db = await openDb();
  try {
    return await new Promise<OfflineSaleRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const index = tx.objectStore(STORE_NAME).index("businessId");
      const req = index.getAll(businessId);
      req.onsuccess = () => resolve((req.result as OfflineSaleRecord[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB query failed"));
    });
  } finally {
    db.close();
  }
}

/** One-time migration of legacy localStorage queues into IndexedDB. */
export async function migrateLegacyOfflineQueue(businessId: string): Promise<number> {
  if (typeof localStorage === "undefined") return 0;
  const key = legacyStorageKey(businessId);
  const raw = localStorage.getItem(key);
  if (!raw) return 0;
  try {
    const legacy = JSON.parse(raw) as Array<Partial<OfflineSalePayload> & { id?: string }>;
    if (!Array.isArray(legacy) || legacy.length === 0) {
      localStorage.removeItem(key);
      return 0;
    }
    let count = 0;
    for (const item of legacy) {
      if (!item?.id) continue;
      const existing = await idbGet(item.id);
      if (existing) continue;
      await idbPut({
        id: item.id,
        businessId,
        customerId: item.customerId ?? null,
        customerName: item.customerName ?? null,
        orderType: item.orderType,
        tableLabel: item.tableLabel,
        fulfillmentNote: item.fulfillmentNote,
        notes: item.notes ?? null,
        locationId: item.locationId ?? null,
        registerId: item.registerId ?? null,
        saleDate: item.saleDate ?? new Date().toISOString().slice(0, 10),
        orderDiscount: Number(item.orderDiscount ?? 0),
        orderDiscountType: item.orderDiscountType === "percent" ? "percent" : "amount",
        statutoryDiscountType: item.statutoryDiscountType ?? null,
        statutoryBuyerName: item.statutoryBuyerName ?? null,
        statutoryBuyerId: item.statutoryBuyerId ?? null,
        statutoryBuyerTin: item.statutoryBuyerTin ?? null,
        statutoryItemsEligible: !!item.statutoryItemsEligible,
        ...(item.taxInclusive !== undefined ? { taxInclusive: !!item.taxInclusive } : {}),
        ...(item.receiptSnapshot ? { receiptSnapshot: item.receiptSnapshot } : {}),
        lines: Array.isArray(item.lines) ? item.lines : [],
        payments: Array.isArray(item.payments) ? item.payments : [],
        total: Number(item.total ?? 0),
        offline: true,
        createdAt: new Date().toISOString(),
        attempts: 0,
        lastError: null,
        status: "queued",
      });
      count++;
    }
    localStorage.removeItem(key);
    return count;
  } catch {
    return 0;
  }
}

export async function enqueueOfflineSale(sale: OfflineSalePayload): Promise<OfflineSaleRecord> {
  const existing = await idbGet(sale.id);
  const record: OfflineSaleRecord = existing ?? {
    ...sale,
    offline: true,
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
    status: "queued",
  };
  await idbPut(record);
  notifyOfflineSaleQueueChanged();
  return record;
}

export async function listOfflineSales(
  businessId: string,
  opts?: { registerId?: string | null },
): Promise<OfflineSaleRecord[]> {
  await migrateLegacyOfflineQueue(businessId);
  const all = await idbGetByBusiness(businessId);
  const filtered =
    opts && opts.registerId !== undefined
      ? all.filter((item) => (item.registerId ?? null) === (opts.registerId ?? null))
      : all;
  return filtered.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function removeOfflineSale(id: string): Promise<void> {
  await idbDelete(id);
  notifyOfflineSaleQueueChanged();
}

export async function updateOfflineSaleStatus(
  id: string,
  patch: Partial<Pick<OfflineSaleRecord, "status" | "attempts" | "lastError">>,
): Promise<void> {
  const current = await idbGet(id);
  if (!current) return;
  await idbPut({ ...current, ...patch });
  notifyOfflineSaleQueueChanged();
}

export async function clearOfflineSalesForTest(): Promise<void> {
  memoryStore.clear();
}

export type SyncQueueResult = {
  sent: number;
  failed: number;
  remaining: OfflineSaleRecord[];
  errors: Array<{ id: string; message: string }>;
};

/**
 * Sends queued sales sequentially using the stored UUID `id` for idempotent completion.
 * When `registerId` is passed, only entries matching that till (or non-register entries if null)
 * are synced automatically so another cashier's closed till cannot mismatch.
 */
export async function syncOfflineSalesQueue(input: {
  businessId: string;
  registerId?: string | null;
  onlyIds?: string[];
  onlyQueued?: boolean;
  postSale: (record: OfflineSaleRecord) => Promise<unknown>;
  onProgress?: () => void;
}): Promise<SyncQueueResult> {
  const scoped = await listOfflineSales(
    input.businessId,
    input.registerId !== undefined ? { registerId: input.registerId } : undefined,
  );
  const targets = scoped.filter((item) => {
    if (input.onlyIds && !input.onlyIds.includes(item.id)) return false;
    if (input.onlyQueued && item.status === "failed") return false;
    return true;
  });

  let sent = 0;
  let failed = 0;
  const errors: Array<{ id: string; message: string }> = [];

  for (const record of targets) {
    await updateOfflineSaleStatus(record.id, { status: "syncing" });
    input.onProgress?.();
    try {
      await input.postSale({ ...record, offline: true });
      await removeOfflineSale(record.id);
      sent++;
    } catch (error) {
      const message =
        error && typeof error === "object" && "message" in error
          ? String(error.message)
          : String(error);
      await updateOfflineSaleStatus(record.id, {
        status: "failed",
        attempts: record.attempts + 1,
        lastError: message,
      });
      failed++;
      errors.push({ id: record.id, message });
    }
    input.onProgress?.();
  }

  const remaining = await listOfflineSales(input.businessId);
  return { sent, failed, remaining, errors };
}

// ---------------------------------------------------------------------------
// Pending BIR Invoice Number Retry Queue (strict FIFO + exponential backoff)
// ---------------------------------------------------------------------------
export interface PendingBirFinalizationRecord {
  saleId: string;
  businessId: string;
  clientTxId: string;
  terminalId?: string | null;
  customerRegisteredName?: string | null;
  customerTin?: string | null;
  customerAddress?: string | null;
  customerBusinessStyle?: string | null;
  createdAt: string;
  attempts: number;
  nextRetryAt: number;
  lastError: string | null;
}

const BIR_RETRY_STORAGE_PREFIX = "daraven-bir-finalization-retry-v1:";
const birRetryMemory = new Map<string, PendingBirFinalizationRecord[]>();

function readBirRetryStore(businessId: string): PendingBirFinalizationRecord[] {
  if (typeof localStorage === "undefined") {
    return [...(birRetryMemory.get(businessId) ?? [])];
  }
  try {
    const raw = localStorage.getItem(`${BIR_RETRY_STORAGE_PREFIX}${businessId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingBirFinalizationRecord[]) : [];
  } catch {
    return [];
  }
}

function writeBirRetryStore(businessId: string, rows: PendingBirFinalizationRecord[]): void {
  const sorted = [...rows].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (typeof localStorage === "undefined") {
    birRetryMemory.set(businessId, sorted);
    return;
  }
  try {
    if (sorted.length === 0) {
      localStorage.removeItem(`${BIR_RETRY_STORAGE_PREFIX}${businessId}`);
    } else {
      localStorage.setItem(`${BIR_RETRY_STORAGE_PREFIX}${businessId}`, JSON.stringify(sorted));
    }
  } catch {
    birRetryMemory.set(businessId, sorted);
  }
}

export function listPendingBirFinalizations(businessId: string): PendingBirFinalizationRecord[] {
  return readBirRetryStore(businessId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function enqueuePendingBirFinalization(input: {
  saleId: string;
  businessId: string;
  clientTxId?: string | null;
  terminalId?: string | null;
  customerRegisteredName?: string | null;
  customerTin?: string | null;
  customerAddress?: string | null;
  customerBusinessStyle?: string | null;
  lastError?: string | null;
  createdAt?: string;
}): PendingBirFinalizationRecord {
  const rows = readBirRetryStore(input.businessId);
  const existing = rows.find((r) => r.saleId === input.saleId);
  if (existing) {
    return existing;
  }
  const created: PendingBirFinalizationRecord = {
    saleId: input.saleId,
    businessId: input.businessId,
    clientTxId: input.clientTxId?.trim() || input.saleId,
    terminalId: input.terminalId ?? null,
    customerRegisteredName: input.customerRegisteredName ?? null,
    customerTin: input.customerTin ?? null,
    customerAddress: input.customerAddress ?? null,
    customerBusinessStyle: input.customerBusinessStyle ?? null,
    createdAt: input.createdAt ?? new Date().toISOString(),
    attempts: 0,
    nextRetryAt: 0,
    lastError: input.lastError ?? null,
  };
  writeBirRetryStore(input.businessId, [...rows, created]);
  notifyOfflineSaleQueueChanged();
  return created;
}

export function removePendingBirFinalization(businessId: string, saleId: string): void {
  const rows = readBirRetryStore(businessId);
  const next = rows.filter((r) => r.saleId !== saleId);
  if (next.length !== rows.length) {
    writeBirRetryStore(businessId, next);
    notifyOfflineSaleQueueChanged();
  }
}

export function clearPendingBirFinalizationsForTest(businessId?: string): void {
  if (businessId) {
    birRetryMemory.delete(businessId);
  } else {
    birRetryMemory.clear();
  }
}

/**
 * Drains pending BIR invoice-number finalizations strictly FIFO by createdAt.
 * Respects per-item exponential backoff unless `ignoreBackoff` is true.
 */
export async function drainPendingBirFinalizations(input: {
  businessId: string;
  nowMs?: number;
  ignoreBackoff?: boolean;
  finalize: (record: PendingBirFinalizationRecord) => Promise<{ document_number?: string } | void>;
}): Promise<{ finalized: number; skippedBackoff: number; failed: number }> {
  const now = input.nowMs ?? Date.now();
  const ordered = listPendingBirFinalizations(input.businessId);
  let finalized = 0;
  let skippedBackoff = 0;
  let failed = 0;
  let remaining = [...ordered];

  for (const rec of ordered) {
    if (!input.ignoreBackoff && rec.nextRetryAt > now) {
      skippedBackoff++;
      break;
    }
    try {
      await input.finalize(rec);
      remaining = remaining.filter((r) => r.saleId !== rec.saleId);
      writeBirRetryStore(input.businessId, remaining);
      finalized++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const nextAttempts = rec.attempts + 1;
      const nextRetryAt = now + computeBirRetryBackoffMs(nextAttempts - 1);
      remaining = remaining.map((r) =>
        r.saleId === rec.saleId ? { ...r, attempts: nextAttempts, nextRetryAt, lastError: msg } : r,
      );
      writeBirRetryStore(input.businessId, remaining);
      failed++;
      // Preserve strict FIFO ordering: stop processing later entries after a head-of-line failure.
      break;
    }
  }

  if (finalized > 0 || failed > 0) {
    notifyOfflineSaleQueueChanged();
  }
  return { finalized, skippedBackoff, failed };
}

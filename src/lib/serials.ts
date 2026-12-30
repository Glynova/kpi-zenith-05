import {
  computeDaysRemaining,
  formatExpiryDisplayDate,
  todayLocalIso,
  toIsoDateString,
} from "@/lib/expiration";

export type SerialStatus = "in_stock" | "sold" | "returned" | "defective";
export type SerialFilterId = "all" | SerialStatus;

export const SERIAL_STATUS_LABELS: Record<SerialStatus, string> = {
  in_stock: "In stock",
  sold: "Sold",
  returned: "Returned",
  defective: "Defective",
};

export const SERIAL_STATUS_TONES: Record<SerialStatus, "green" | "slate" | "amber" | "red"> = {
  in_stock: "green",
  sold: "slate",
  returned: "amber",
  defective: "red",
};

export type ShopSerialRecord = {
  id: string;
  productId: string;
  itemName: string;
  sellBy?: string;
  serialNumber: string;
  status: SerialStatus;
  statusLabel: string;
  supplierId?: string | null;
  supplierName?: string | null;
  purchaseDateIso?: string | null;
  warrantyExpiryIso?: string | null;
  notes?: string | null;
  warehouseId?: string | null;
  createdAtIso?: string | null;
};

export function normalizeSerialStatus(raw: string | null | undefined): SerialStatus {
  const clean = (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (clean === "sold") return "sold";
  if (clean === "returned" || clean === "return") return "returned";
  if (clean === "defective" || clean === "damaged" || clean === "faulty") return "defective";
  return "in_stock";
}

export function getSerialStatusInfo(raw: string | null | undefined): {
  status: SerialStatus;
  label: string;
  tone: "green" | "slate" | "amber" | "red";
} {
  const status = normalizeSerialStatus(raw);
  return {
    status,
    label: SERIAL_STATUS_LABELS[status],
    tone: SERIAL_STATUS_TONES[status],
  };
}

export function parseBulkSerialInput(
  rawText: string,
  existingSerials: string[] = [],
): {
  uniqueSerials: string[];
  duplicateInInput: string[];
  alreadyTracked: string[];
} {
  const existingSet = new Set(existingSerials.map((s) => s.trim().toLowerCase()).filter(Boolean));
  const seenInInput = new Set<string>();
  const uniqueSerials: string[] = [];
  const duplicateInInput: string[] = [];
  const alreadyTracked: string[] = [];

  const tokens = rawText
    .split(/[\r\n,;\t]+/)
    .map((token) => token.trim())
    .filter(Boolean);

  for (const token of tokens) {
    const key = token.toLowerCase();
    if (seenInInput.has(key)) {
      duplicateInInput.push(token);
      continue;
    }
    seenInInput.add(key);
    if (existingSet.has(key)) {
      alreadyTracked.push(token);
      continue;
    }
    uniqueSerials.push(token);
  }

  return { uniqueSerials, duplicateInInput, alreadyTracked };
}

export function getWarrantyStatus(
  warrantyExpiryIso: string | null | undefined,
  referenceIso = todayLocalIso(),
): {
  state: "none" | "expired" | "expiring" | "active";
  label: string;
  tone: "slate" | "red" | "amber" | "green";
  daysRemaining: number | null;
} {
  const cleanIso = toIsoDateString(warrantyExpiryIso);
  if (!cleanIso) {
    return { state: "none", label: "", tone: "slate", daysRemaining: null };
  }
  const daysRemaining = computeDaysRemaining(cleanIso, referenceIso);
  if (daysRemaining < 0) {
    return {
      state: "expired",
      label: `Warranty expired ${Math.abs(daysRemaining)}d ago`,
      tone: "red",
      daysRemaining,
    };
  }
  if (daysRemaining === 0) {
    return {
      state: "expiring",
      label: "Warranty ends today",
      tone: "amber",
      daysRemaining: 0,
    };
  }
  if (daysRemaining <= 30) {
    return {
      state: "expiring",
      label: `Warranty ${daysRemaining}d left`,
      tone: "amber",
      daysRemaining,
    };
  }
  return {
    state: "active",
    label: `Warranty until ${formatExpiryDisplayDate(cleanIso)}`,
    tone: "green",
    daysRemaining,
  };
}

export function summarizeSerialCounts(serials: Array<Pick<ShopSerialRecord, "status">>): {
  all: number;
  inStock: number;
  sold: number;
  returned: number;
  defective: number;
} {
  let inStock = 0;
  let sold = 0;
  let returned = 0;
  let defective = 0;

  for (const s of serials) {
    const status = normalizeSerialStatus(s.status);
    if (status === "sold") sold += 1;
    else if (status === "returned") returned += 1;
    else if (status === "defective") defective += 1;
    else inStock += 1;
  }

  return {
    all: serials.length,
    inStock,
    sold,
    returned,
    defective,
  };
}

export function matchesSerialSearch(serial: ShopSerialRecord, query: string): boolean {
  const clean = query.trim().toLowerCase();
  if (!clean) return true;
  return (
    serial.serialNumber.toLowerCase().includes(clean) ||
    serial.itemName.toLowerCase().includes(clean) ||
    (serial.supplierName ?? "").toLowerCase().includes(clean) ||
    (serial.notes ?? "").toLowerCase().includes(clean) ||
    serial.statusLabel.toLowerCase().includes(clean)
  );
}

/**
 * Computes the on-hand quantity adjustment required when a serial transitions between statuses.
 * Only `"in_stock"` counts toward sellable inventory; transitioning between non-in-stock states
 * (e.g. `"sold"` -> `"defective"`) returns 0 so inventory is never double-deducted.
 */
export function computeSerialStatusStockDelta(
  prevStatus: string | null | undefined,
  nextStatus: string | null | undefined,
): -1 | 0 | 1 {
  const prevInStock = normalizeSerialStatus(prevStatus) === "in_stock";
  const nextInStock = normalizeSerialStatus(nextStatus) === "in_stock";
  if (prevInStock === nextInStock) return 0;
  return nextInStock ? 1 : -1;
}

/**
 * Computes the inventory adjustment required when deleting a serial record.
 */
export function computeSerialDeleteStockDelta(status: string | null | undefined): -1 | 0 {
  return normalizeSerialStatus(status) === "in_stock" ? -1 : 0;
}

export type SaleSerialLineLike = {
  itemId: string;
  qty: number;
  serialIds?: string[];
  serialNumbers?: string[];
};

export type SerialAllocationCandidate = {
  id: string;
  productId: string;
  serialNumber: string;
  status: string;
  warehouseId?: string | null;
  createdAtIso?: string | null;
};

function compareSerialFifo(
  a: SerialAllocationCandidate,
  b: SerialAllocationCandidate,
  preferredWarehouseId?: string | null,
): number {
  if (preferredWarehouseId) {
    const rank = (wh?: string | null) => (wh === preferredWarehouseId ? 0 : !wh ? 1 : 2);
    const rDiff = rank(a.warehouseId) - rank(b.warehouseId);
    if (rDiff !== 0) return rDiff;
  }

  const timeA = a.createdAtIso ? Date.parse(a.createdAtIso) : Number.NaN;
  const timeB = b.createdAtIso ? Date.parse(b.createdAtIso) : Number.NaN;
  const validA = Number.isFinite(timeA);
  const validB = Number.isFinite(timeB);
  if (validA && validB && timeA !== timeB) return timeA - timeB;
  if (validA !== validB) return validA ? -1 : 1;

  const snDiff = a.serialNumber.localeCompare(b.serialNumber, undefined, { numeric: true });
  if (snDiff !== 0) return snDiff;
  return a.id.localeCompare(b.id);
}

/**
 * Ensures every serialized POS cart line has up to `qty` serial IDs allocated by keeping any
 * valid explicitly chosen serials first and auto-picking the oldest available `in_stock`
 * serials FIFO (preferring the target warehouse) for any remaining units.
 */
export function allocateSaleSerials<TLine extends SaleSerialLineLike>(input: {
  lines: readonly TLine[];
  items: ReadonlyArray<{ id: string; trackSerials?: boolean }>;
  serials: readonly SerialAllocationCandidate[];
  preferredWarehouseId?: string | null;
}): {
  lines: TLine[];
  allocatedSerialIds: string[];
  autoPickedCount: number;
} {
  const itemById = new Map(input.items.map((it) => [it.id, it]));
  const serialById = new Map(input.serials.map((s) => [s.id, s]));
  const consumedIds = new Set<string>();
  let autoPickedCount = 0;

  const updatedLines = input.lines.map((line) => {
    const item = itemById.get(line.itemId);
    const qtyUnits = Math.max(0, Math.round(Number(line.qty) || 0));

    const keptIds: string[] = [];
    const keptNumbers: string[] = [];
    (line.serialIds ?? []).forEach((id, idx) => {
      if (!id || consumedIds.has(id)) return;
      const existing = serialById.get(id);
      if (existing && existing.productId !== line.itemId) return;
      consumedIds.add(id);
      keptIds.push(id);
      keptNumbers.push(existing?.serialNumber ?? line.serialNumbers?.[idx] ?? id);
    });

    const needsSerialTracking = Boolean(item?.trackSerials) || keptIds.length > 0;
    if (!needsSerialTracking || qtyUnits <= 0) {
      return keptIds.length > 0
        ? { ...line, serialIds: keptIds, serialNumbers: keptNumbers }
        : line;
    }

    const remainingNeeded = Math.max(0, qtyUnits - keptIds.length);
    if (remainingNeeded > 0 && Boolean(item?.trackSerials)) {
      const candidates = input.serials
        .filter(
          (s) =>
            s.productId === line.itemId &&
            normalizeSerialStatus(s.status) === "in_stock" &&
            !consumedIds.has(s.id),
        )
        .sort((a, b) => compareSerialFifo(a, b, input.preferredWarehouseId));

      for (const candidate of candidates.slice(0, remainingNeeded)) {
        consumedIds.add(candidate.id);
        keptIds.push(candidate.id);
        keptNumbers.push(candidate.serialNumber);
        autoPickedCount += 1;
      }
    }

    return keptIds.length > 0
      ? { ...line, serialIds: keptIds, serialNumbers: keptNumbers }
      : { ...line, serialIds: undefined, serialNumbers: undefined };
  });

  const allocatedSerialIds = updatedLines.flatMap((l) => l.serialIds ?? []).filter(Boolean);
  return {
    lines: updatedLines,
    allocatedSerialIds,
    autoPickedCount,
  };
}

export type SerialMovementLike = {
  id?: string;
  itemId: string;
  rawType: string;
  quantity: number;
  signedQuantity?: number;
  reference?: string | null;
  referenceType?: string | null;
  reason?: string | null;
  warehouseId?: string | null;
  createdAt?: string | null;
};

export type SerializedStockDriftEntry = {
  productId: string;
  itemName: string;
  sellBy: string;
  unitCost: number;
  stockQty: number;
  inStockSerialCount: number;
  soldSerialCount: number;
  returnedSerialCount: number;
  defectiveSerialCount: number;
  totalSerialCount: number;
  unDeductedSoldCount: number;
  targetStock: number;
  delta: number;
  hasUndeductedSoldSerials: boolean;
};

function summarizeSerialSalesLedger(
  movements: ReadonlyArray<SerialMovementLike> | undefined,
  activeWarehouseId?: string | null,
): Map<
  string,
  {
    saleOutUnits: number;
    serialCancelInUnits: number;
    serialDeductedOutUnits: number;
    serialRestoredInUnits: number;
  }
> {
  const map = new Map<
    string,
    {
      saleOutUnits: number;
      serialCancelInUnits: number;
      serialDeductedOutUnits: number;
      serialRestoredInUnits: number;
    }
  >();
  if (!movements || movements.length === 0) return map;

  for (const m of movements) {
    if (!m.itemId) continue;
    if (activeWarehouseId && m.warehouseId && m.warehouseId !== activeWarehouseId) {
      continue;
    }
    const rawType = String(m.rawType ?? "")
      .trim()
      .toLowerCase();
    const absQty = Math.abs(Number(m.quantity ?? 0));
    if (!Number.isFinite(absQty) || absQty <= 0) continue;

    const ref = String(m.reference ?? "")
      .trim()
      .toLowerCase();
    const refType = String(m.referenceType ?? "")
      .trim()
      .toLowerCase();
    const reason = String(m.reason ?? "")
      .trim()
      .toLowerCase();

    const entry = map.get(m.itemId) ?? {
      saleOutUnits: 0,
      serialCancelInUnits: 0,
      serialDeductedOutUnits: 0,
      serialRestoredInUnits: 0,
    };

    if (rawType === "sale") {
      entry.saleOutUnits += absQty;
    } else if (rawType === "adjustment_in") {
      if (ref === "serial sync restore") {
        entry.serialRestoredInUnits += absQty;
      } else if (
        (ref === "serial sync" || ref === "pos serial sync") &&
        !reason.includes("restore")
      ) {
        // Legacy POS bug inserted an adjustment_in ("Serial sync") right before the sale,
        // canceling out the sale deduction. Track it so those sold units can still be deducted.
        entry.serialCancelInUnits += absQty;
      }
    } else if (rawType === "adjustment_out") {
      if (
        ref === "serial sync" ||
        ref === "serial status" ||
        ref === "serial deleted" ||
        refType === "serial"
      ) {
        entry.serialDeductedOutUnits += absQty;
      }
    }

    map.set(m.itemId, entry);
  }

  return map;
}

/**
 * Finds serialized items that need stock reconciliation:
 * 1) Physical on-hand stock is below the number of registered `in_stock` serials (increase to `in_stock`), OR
 * 2) There are genuinely un-deducted `sold` serials (`sold` > net sale/serial deductions), in which case
 *    only the un-deducted sold units are deducted so unregistered physical stock is preserved.
 */
export function computeSerializedStockDrift(input: {
  items: ReadonlyArray<{
    id: string;
    name: string;
    sellBy?: string;
    cost?: number;
    stock: number;
    trackStock?: boolean;
    trackSerials?: boolean;
  }>;
  serials: ReadonlyArray<Pick<ShopSerialRecord, "productId" | "status" | "warehouseId">>;
  movements?: ReadonlyArray<SerialMovementLike>;
  activeWarehouseId?: string | null;
}): SerializedStockDriftEntry[] {
  const byProduct = new Map<
    string,
    { inStock: number; sold: number; returned: number; defective: number; total: number }
  >();

  for (const s of input.serials) {
    if (input.activeWarehouseId && s.warehouseId && s.warehouseId !== input.activeWarehouseId) {
      continue;
    }
    const entry = byProduct.get(s.productId) ?? {
      inStock: 0,
      sold: 0,
      returned: 0,
      defective: 0,
      total: 0,
    };
    const st = normalizeSerialStatus(s.status);
    if (st === "sold") entry.sold += 1;
    else if (st === "returned") entry.returned += 1;
    else if (st === "defective") entry.defective += 1;
    else entry.inStock += 1;
    entry.total += 1;
    byProduct.set(s.productId, entry);
  }

  const ledgerByProduct = summarizeSerialSalesLedger(input.movements, input.activeWarehouseId);
  const hasLedger = input.movements !== undefined;

  const drifted: SerializedStockDriftEntry[] = [];
  for (const item of input.items) {
    if (item.trackStock === false) continue;
    const counts = byProduct.get(item.id);
    if (!counts || counts.total === 0) continue;

    const stockQty = Math.max(0, Number(item.stock ?? 0));
    const ledger = ledgerByProduct.get(item.id);
    const netSaleOut = ledger ? Math.max(0, ledger.saleOutUnits - ledger.serialCancelInUnits) : 0;
    const netSerialOut = ledger
      ? Math.max(0, ledger.serialDeductedOutUnits - ledger.serialRestoredInUnits)
      : 0;
    const alreadyAccountedOut = hasLedger ? netSaleOut + netSerialOut : 0;
    const unDeductedSoldCount = Math.max(0, counts.sold - alreadyAccountedOut);

    let targetStock = stockQty;
    if (counts.inStock > stockQty) {
      targetStock = counts.inStock;
    } else if (unDeductedSoldCount > 0 && stockQty > counts.inStock) {
      const safeDeduct = Math.min(unDeductedSoldCount, Math.max(0, stockQty - counts.inStock));
      targetStock = stockQty - safeDeduct;
    }

    const delta = targetStock - stockQty;
    if (delta === 0) continue;

    drifted.push({
      productId: item.id,
      itemName: item.name,
      sellBy: item.sellBy || "pc",
      unitCost: Math.max(0, Number(item.cost ?? 0)),
      stockQty,
      inStockSerialCount: counts.inStock,
      soldSerialCount: counts.sold,
      returnedSerialCount: counts.returned,
      defectiveSerialCount: counts.defective,
      totalSerialCount: counts.total,
      unDeductedSoldCount,
      targetStock,
      delta,
      hasUndeductedSoldSerials: delta < 0 && unDeductedSoldCount > 0,
    });
  }

  return drifted.sort((a, b) => {
    if (a.hasUndeductedSoldSerials !== b.hasUndeductedSoldSerials) {
      return a.hasUndeductedSoldSerials ? -1 : 1;
    }
    const diff = Math.abs(b.delta) - Math.abs(a.delta);
    if (diff !== 0) return diff;
    return a.itemName.localeCompare(b.itemName);
  });
}

export type ReversibleSerialSyncEntry = {
  productId: string;
  itemName: string;
  sellBy: string;
  currentStock: number;
  deductedQty: number;
  restoredTargetStock: number;
  inStockSerialCount: number;
  soldSerialCount: number;
  warehouseQuantities: Array<{ warehouseId: string | null; quantity: number }>;
  lastSyncAt?: string | null;
  lastSyncReason?: string | null;
};

/**
 * Finds serialized items that have an un-reverted `"Serial sync"` stock-out adjustment
 * (e.g. an earlier sync that dropped unregistered stock to 0), so the user can quickly
 * restore the previous stock or adjust the physical quantity.
 */
export function computeReversibleSerialSyncs(input: {
  items: ReadonlyArray<{
    id: string;
    name: string;
    sellBy?: string;
    stock: number;
    trackStock?: boolean;
  }>;
  serials: ReadonlyArray<Pick<ShopSerialRecord, "productId" | "status" | "warehouseId">>;
  movements: ReadonlyArray<SerialMovementLike>;
  activeWarehouseId?: string | null;
}): ReversibleSerialSyncEntry[] {
  const itemById = new Map(input.items.map((it) => [it.id, it]));
  const serialCounts = new Map<string, { inStock: number; sold: number }>();
  for (const s of input.serials) {
    if (input.activeWarehouseId && s.warehouseId && s.warehouseId !== input.activeWarehouseId) {
      continue;
    }
    const cur = serialCounts.get(s.productId) ?? { inStock: 0, sold: 0 };
    const st = normalizeSerialStatus(s.status);
    if (st === "in_stock") cur.inStock += 1;
    else if (st === "sold") cur.sold += 1;
    serialCounts.set(s.productId, cur);
  }

  const movesByProduct = new Map<string, SerialMovementLike[]>();
  for (const m of input.movements) {
    if (!m.itemId) continue;
    if (input.activeWarehouseId && m.warehouseId && m.warehouseId !== input.activeWarehouseId) {
      continue;
    }
    const list = movesByProduct.get(m.itemId) ?? [];
    list.push(m);
    movesByProduct.set(m.itemId, list);
  }

  const reversible: ReversibleSerialSyncEntry[] = [];
  for (const [productId, list] of movesByProduct.entries()) {
    const item = itemById.get(productId);
    if (!item || item.trackStock === false) continue;

    // Inspect newest-first so any `"Serial sync restore"` closes older `"Serial sync"` deductions.
    const sorted = [...list].sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
      const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
      return tb - ta;
    });

    let deductedQty = 0;
    let lastSyncAt: string | null = null;
    let lastSyncReason: string | null = null;
    const whMap = new Map<string, number>();

    for (const m of sorted) {
      const rawType = String(m.rawType ?? "")
        .trim()
        .toLowerCase();
      const ref = String(m.reference ?? "")
        .trim()
        .toLowerCase();
      if (ref === "serial sync restore") {
        break;
      }
      if (rawType === "adjustment_out" && ref === "serial sync") {
        const qty = Math.abs(Number(m.quantity ?? 0));
        if (!Number.isFinite(qty) || qty <= 0) continue;
        deductedQty += qty;
        if (!lastSyncAt) {
          lastSyncAt = m.createdAt ?? null;
          lastSyncReason = m.reason ?? null;
        }
        const whKey = m.warehouseId ?? "__null__";
        whMap.set(whKey, (whMap.get(whKey) ?? 0) + qty);
      }
    }

    if (deductedQty <= 0) continue;
    const currentStock = Math.max(0, Number(item.stock ?? 0));
    const counts = serialCounts.get(productId) ?? { inStock: 0, sold: 0 };

    reversible.push({
      productId,
      itemName: item.name,
      sellBy: item.sellBy || "pc",
      currentStock,
      deductedQty,
      restoredTargetStock: currentStock + deductedQty,
      inStockSerialCount: counts.inStock,
      soldSerialCount: counts.sold,
      warehouseQuantities: Array.from(whMap.entries()).map(([k, q]) => ({
        warehouseId: k === "__null__" ? null : k,
        quantity: q,
      })),
      lastSyncAt,
      lastSyncReason,
    });
  }

  return reversible.sort((a, b) => {
    if ((a.currentStock === 0) !== (b.currentStock === 0)) {
      return a.currentStock === 0 ? -1 : 1;
    }
    return a.itemName.localeCompare(b.itemName);
  });
}

export type ExpiryBucket = "expired" | "soon_7" | "soon_30" | "later";
export type ExpiryFilterId = "all" | "expired" | "soon_7" | "soon_30";
export type ExpiryTone = "red" | "amber" | "blue" | "slate";

export type ExpiryStatusInfo = {
  bucket: ExpiryBucket;
  tone: ExpiryTone;
  daysRemaining: number;
  label: string;
};

export type ShopBatch = {
  id: string;
  productId: string;
  productName: string;
  sellBy: string;
  category: string;
  warehouseId: string | null;
  batchNumber: string;
  expiryDateIso: string;
  quantity: number;
  remainingQuantity: number;
  status: string;
};

export type ExpirySourceItem = {
  id: string;
  name: string;
  category: string;
  sellBy: string;
  stock: number;
  ownExpiryDateIso?: string | null;
  isIngredientOnly?: boolean;
};

export type TrackedExpiryEntry = {
  key: string;
  source: "batch" | "item";
  itemId: string;
  batchId?: string;
  itemName: string;
  category: string;
  sellBy: string;
  batchNumber?: string;
  remainingQuantity: number;
  expiryDateIso: string;
  statusInfo: ExpiryStatusInfo;
};

const ISO_DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})/;

export function todayLocalIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysIso(baseIso: string, days: number): string {
  const match = ISO_DATE_PREFIX.exec(baseIso);
  if (!match) return todayLocalIso();
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function toIsoDateString(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const direct = ISO_DATE_PREFIX.exec(trimmed);
  if (direct) {
    const year = Number(direct[1]);
    const month = Number(direct[2]);
    const day = Number(direct[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function parseUtcDayMs(iso: string): number {
  const match = ISO_DATE_PREFIX.exec(iso);
  if (!match) return NaN;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function computeDaysRemaining(expiryIso: string, referenceIso = todayLocalIso()): number {
  const expMs = parseUtcDayMs(expiryIso);
  const refMs = parseUtcDayMs(referenceIso);
  if (!Number.isFinite(expMs) || !Number.isFinite(refMs)) return 0;
  return Math.round((expMs - refMs) / 86_400_000);
}

export function classifyExpiryStatus(
  expiryIso: string,
  referenceIso = todayLocalIso(),
): ExpiryStatusInfo {
  const daysRemaining = computeDaysRemaining(expiryIso, referenceIso);

  if (daysRemaining < 0) {
    const overdue = Math.abs(daysRemaining);
    return {
      bucket: "expired",
      tone: "red",
      daysRemaining,
      label: `${overdue}d overdue`,
    };
  }
  if (daysRemaining === 0) {
    return {
      bucket: "soon_7",
      tone: "red",
      daysRemaining: 0,
      label: "Today",
    };
  }
  if (daysRemaining <= 7) {
    return {
      bucket: "soon_7",
      tone: "amber",
      daysRemaining,
      label: `${daysRemaining}d left`,
    };
  }
  if (daysRemaining <= 30) {
    return {
      bucket: "soon_30",
      tone: "blue",
      daysRemaining,
      label: `${daysRemaining}d left`,
    };
  }
  return {
    bucket: "later",
    tone: "slate",
    daysRemaining,
    label: `${daysRemaining}d left`,
  };
}

export function formatExpiryDisplayDate(iso: string): string {
  const match = ISO_DATE_PREFIX.exec(iso);
  if (!match) return iso;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  return dt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function buildTrackedExpiryEntries(params: {
  items: ExpirySourceItem[];
  batches: ShopBatch[];
  referenceIso?: string;
}): TrackedExpiryEntry[] {
  const refIso = params.referenceIso ?? todayLocalIso();
  const entries: TrackedExpiryEntry[] = [];

  const itemById = new Map(params.items.map((item) => [item.id, item]));

  for (const batch of params.batches) {
    const normalizedStatus = batch.status.trim().toLowerCase();
    if (normalizedStatus === "cleared" || normalizedStatus === "depleted") continue;
    if (batch.remainingQuantity <= 0) continue;
    const expiryIso = toIsoDateString(batch.expiryDateIso);
    if (!expiryIso) continue;
    const linked = itemById.get(batch.productId);
    entries.push({
      key: `batch:${batch.id}`,
      source: "batch",
      itemId: batch.productId,
      batchId: batch.id,
      itemName: linked?.name ?? batch.productName,
      category: linked?.category ?? batch.category,
      sellBy: linked?.sellBy ?? batch.sellBy,
      batchNumber: batch.batchNumber,
      remainingQuantity: batch.remainingQuantity,
      expiryDateIso: expiryIso,
      statusInfo: classifyExpiryStatus(expiryIso, refIso),
    });
  }

  for (const item of params.items) {
    const ownIso = toIsoDateString(item.ownExpiryDateIso);
    if (!ownIso) continue;
    entries.push({
      key: `item:${item.id}`,
      source: "item",
      itemId: item.id,
      itemName: item.name,
      category: item.category,
      sellBy: item.sellBy,
      remainingQuantity: Math.max(0, Number(item.stock) || 0),
      expiryDateIso: ownIso,
      statusInfo: classifyExpiryStatus(ownIso, refIso),
    });
  }

  entries.sort((a, b) => {
    if (a.statusInfo.daysRemaining !== b.statusInfo.daysRemaining) {
      return a.statusInfo.daysRemaining - b.statusInfo.daysRemaining;
    }
    return a.itemName.localeCompare(b.itemName);
  });

  return entries;
}

export function matchesExpiryFilter(entry: TrackedExpiryEntry, filter: ExpiryFilterId): boolean {
  const days = entry.statusInfo.daysRemaining;
  if (filter === "expired") return days < 0;
  if (filter === "soon_7") return days >= 0 && days <= 7;
  if (filter === "soon_30") return days >= 0 && days <= 30;
  return true;
}

export function summarizeExpiryCounts(entries: TrackedExpiryEntry[]): {
  expired: number;
  soon7: number;
  soon30: number;
  all: number;
  unitsAtRisk: number;
} {
  let expired = 0;
  let soon7 = 0;
  let soon30 = 0;
  let unitsAtRisk = 0;

  for (const entry of entries) {
    const days = entry.statusInfo.daysRemaining;
    if (days < 0) {
      expired += 1;
      unitsAtRisk += entry.remainingQuantity;
    } else if (days <= 7) {
      soon7 += 1;
      soon30 += 1;
      unitsAtRisk += entry.remainingQuantity;
    } else if (days <= 30) {
      soon30 += 1;
    }
  }

  return {
    expired,
    soon7,
    soon30,
    all: entries.length,
    unitsAtRisk,
  };
}

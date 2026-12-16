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

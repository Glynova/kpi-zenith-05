export type OrderFulfillmentType = "dine_in" | "take_out" | "deliver" | "pick_up";

export const ORDER_FULFILLMENT_OPTIONS: ReadonlyArray<{
  id: OrderFulfillmentType;
  label: string;
}> = [
  { id: "dine_in", label: "Dine-in" },
  { id: "take_out", label: "Take-out" },
  { id: "deliver", label: "Deliver" },
  { id: "pick_up", label: "Pick-up" },
];

export function normalizeOrderFulfillmentType(raw: unknown): OrderFulfillmentType | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (cleaned === "dine_in" || cleaned === "dinein") return "dine_in";
  if (cleaned === "take_out" || cleaned === "takeout") return "take_out";
  if (cleaned === "deliver" || cleaned === "delivery") return "deliver";
  if (cleaned === "pick_up" || cleaned === "pickup") return "pick_up";
  return undefined;
}

export function getOrderFulfillmentLabel(type?: OrderFulfillmentType | null): string | undefined {
  if (!type) return undefined;
  return ORDER_FULFILLMENT_OPTIONS.find((opt) => opt.id === type)?.label;
}

export function formatSaleFulfillmentNotes(input: {
  orderType?: OrderFulfillmentType;
  tableLabel?: string | null;
  fulfillmentNote?: string | null;
}): string | null {
  const orderType = input.orderType ?? (input.tableLabel?.trim() ? "dine_in" : undefined);
  const label = getOrderFulfillmentLabel(orderType);
  const cleanTable = orderType === "dine_in" ? (input.tableLabel?.trim() ?? "") : "";
  const cleanNote =
    orderType === "deliver" || orderType === "pick_up"
      ? (input.fulfillmentNote ?? "").replace(/[\r\n]+/g, " ").trim()
      : "";

  const lines: string[] = [];
  if (label) {
    const headerParts = [`Fulfillment: ${label}`];
    if (cleanTable) headerParts.push(`Table: ${cleanTable}`);
    lines.push(`[${headerParts.join(" | ")}]`);
  }
  if (cleanNote) {
    lines.push(`Note: ${cleanNote}`);
  }
  return lines.length > 0 ? lines.join("\n") : null;
}

export function parseSaleFulfillmentNotes(notes?: string | null): {
  orderType?: OrderFulfillmentType;
  orderTypeLabel?: string;
  tableLabel?: string;
  fulfillmentNote?: string;
} {
  if (!notes || !notes.trim()) return {};
  const lines = notes
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let orderType: OrderFulfillmentType | undefined;
  let tableLabel: string | undefined;
  const noteParts: string[] = [];

  for (const line of lines) {
    const headerMatch = line.match(/^\[Fulfillment:\s*([^\]]+)\]$/i);
    if (headerMatch) {
      const segments = headerMatch[1].split("|").map((s) => s.trim());
      orderType = normalizeOrderFulfillmentType(segments[0]);
      for (const seg of segments.slice(1)) {
        const tblMatch = seg.match(/^Table:\s*(.+)$/i);
        if (tblMatch?.[1]?.trim()) {
          tableLabel = tblMatch[1].trim();
        }
      }
      continue;
    }

    const noteMatch = line.match(/^Note:\s*(.+)$/i);
    if (noteMatch?.[1]?.trim()) {
      noteParts.push(noteMatch[1].trim());
    }
  }

  return {
    orderType,
    orderTypeLabel: getOrderFulfillmentLabel(orderType),
    tableLabel: orderType === "dine_in" ? tableLabel : undefined,
    fulfillmentNote: noteParts.length > 0 ? noteParts.join(" ") : undefined,
  };
}

export function formatOrderFulfillmentSummary(input: {
  orderType?: OrderFulfillmentType;
  orderTypeLabel?: string;
  tableLabel?: string;
  fulfillmentNote?: string;
}): string | undefined {
  const label = input.orderTypeLabel ?? getOrderFulfillmentLabel(input.orderType);
  const parts: string[] = [];
  if (label) parts.push(label);
  if (input.tableLabel?.trim() && (!input.orderType || input.orderType === "dine_in")) {
    parts.push(input.tableLabel.trim());
  }
  if (input.fulfillmentNote?.trim()) {
    parts.push(input.fulfillmentNote.trim());
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

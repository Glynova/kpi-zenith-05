export type MoreGroupId = "customers" | "operations" | "team" | "settings";

export interface MoreLayoutGroup {
  id: MoreGroupId | string;
  items: readonly unknown[];
}

const TWO_COLUMN_ORDER: readonly MoreGroupId[][] = [
  ["customers", "settings"],
  ["operations", "team"],
];

const GROUP_HEADING_WEIGHT = 1.5;

/**
 * Distributes More directory groups into balanced vertical column stacks so
 * tablet and desktop screens avoid large empty gaps.
 */
export function packMoreGroupColumns<T extends MoreLayoutGroup>(
  groups: readonly T[],
  columns: 1 | 2,
  isFiltered = false,
): T[][] {
  if (groups.length === 0) return [];
  if (columns === 1 || groups.length === 1) return [[...groups]];

  if (!isFiltered) {
    const byId = new Map(groups.map((grp) => [grp.id, grp]));
    const assignedIds = new Set<string>();
    const packed = TWO_COLUMN_ORDER.map((ids) =>
      ids
        .map((id) => {
          const match = byId.get(id);
          if (match) assignedIds.add(id);
          return match;
        })
        .filter((grp): grp is T => Boolean(grp)),
    );

    const extras = groups.filter((grp) => !assignedIds.has(grp.id));
    if (extras.length === 0 && packed.every((col) => col.length > 0)) {
      return packed;
    }
  }

  const colCount = Math.min(columns, groups.length);
  const originalOrder = new Map(groups.map((grp, idx) => [grp.id, idx]));
  const buckets: { items: T[]; weight: number }[] = Array.from({ length: colCount }, () => ({
    items: [],
    weight: 0,
  }));

  const sorted = [...groups].sort((a, b) => b.items.length - a.items.length);
  for (const grp of sorted) {
    let shortest = buckets[0];
    for (let i = 1; i < buckets.length; i++) {
      if (buckets[i].weight < shortest.weight) {
        shortest = buckets[i];
      }
    }
    shortest.items.push(grp);
    shortest.weight += grp.items.length + GROUP_HEADING_WEIGHT;
  }

  return buckets
    .map((b) =>
      b.items.sort((a, b) => (originalOrder.get(a.id) ?? 0) - (originalOrder.get(b.id) ?? 0)),
    )
    .filter((col) => col.length > 0);
}

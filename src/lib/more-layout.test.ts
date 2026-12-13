import { describe, expect, it } from "vitest";
import { packMoreGroupColumns, type MoreGroupId } from "./more-layout";

function buildDeduplicatedGroups(settingsItemsCount: 3 | 4) {
  const specs: { id: MoreGroupId; count: number }[] = [
    { id: "customers", count: 5 },
    { id: "operations", count: 4 },
    { id: "team", count: 4 },
    { id: "settings", count: settingsItemsCount },
  ];

  return specs.map(({ id, count }) => ({
    id,
    items: Array.from({ length: count }, (_, idx) => `${id}-${idx}`),
  }));
}

function columnRowCounts(columns: { items: readonly unknown[] }[][]) {
  return columns.map((col) => col.reduce((sum, grp) => sum + grp.items.length, 0));
}

describe("packMoreGroupColumns", () => {
  it("preserves single logical workflow column on mobile", () => {
    const groups = buildDeduplicatedGroups(3);
    const packed = packMoreGroupColumns(groups, 1);

    expect(packed).toHaveLength(1);
    expect(packed[0].map((g) => g.id)).toEqual(["customers", "operations", "team", "settings"]);
  });

  it("balances 4 deduplicated groups evenly across 2 tablet and desktop columns (within 1 row)", () => {
    for (const settingsCount of [3, 4] as const) {
      const groups = buildDeduplicatedGroups(settingsCount);
      const packed = packMoreGroupColumns(groups, 2);
      const counts = columnRowCounts(packed);

      expect(packed).toHaveLength(2);
      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
      expect(
        packed
          .flat()
          .map((g) => g.id)
          .sort(),
      ).toEqual(groups.map((g) => g.id).sort());
    }
  });

  it("balances filtered subsets cleanly without empty columns", () => {
    const subset = buildDeduplicatedGroups(3).slice(0, 3);
    const packed = packMoreGroupColumns(subset, 2, true);

    expect(packed).toHaveLength(2);
    expect(packed.every((col) => col.length > 0)).toBe(true);
    expect(
      packed
        .flat()
        .map((g) => g.id)
        .sort(),
    ).toEqual(subset.map((g) => g.id).sort());
  });
});

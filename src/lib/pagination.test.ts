import { describe, expect, it } from "vitest";

import {
  DEFAULT_ROW_LIMIT,
  ROW_LIMIT_OPTIONS,
  fetchAllQueryRows,
  formatRowLimit,
  paginateRows,
  parseRowLimit,
} from "./pagination";

describe("table pagination utilities", () => {
  it("exposes the required row limits with 20 as default", () => {
    expect(ROW_LIMIT_OPTIONS).toEqual([20, 50, 100, 500, 1000, "all"]);
    expect(DEFAULT_ROW_LIMIT).toBe(20);
    expect(parseRowLimit("20")).toBe(20);
    expect(parseRowLimit("50")).toBe(50);
    expect(parseRowLimit("100")).toBe(100);
    expect(parseRowLimit("500")).toBe(500);
    expect(parseRowLimit("1000")).toBe(1000);
    expect(parseRowLimit("all")).toBe("all");
    expect(parseRowLimit("invalid")).toBe(20);
    expect(formatRowLimit("all")).toBe("All");
    expect(formatRowLimit(500)).toBe("500");
  });

  it("slices pages accurately, clamps out-of-range pages, and returns all rows for All", () => {
    const rows = Array.from({ length: 55 }, (_, i) => i + 1);

    const p0 = paginateRows(rows, 0, 20);
    expect(p0.items).toHaveLength(20);
    expect(p0.start).toBe(1);
    expect(p0.end).toBe(20);
    expect(p0.totalPages).toBe(3);

    const p2 = paginateRows(rows, 2, 20);
    expect(p2.items).toEqual(rows.slice(40, 55));
    expect(p2.start).toBe(41);
    expect(p2.end).toBe(55);

    const clamped = paginateRows(rows, 99, 50);
    expect(clamped.page).toBe(1);
    expect(clamped.items).toEqual(rows.slice(50, 55));

    const all = paginateRows(rows, 2, "all");
    expect(all.isAll).toBe(true);
    expect(all.page).toBe(0);
    expect(all.totalPages).toBe(1);
    expect(all.start).toBe(1);
    expect(all.end).toBe(55);
    expect(all.items).toHaveLength(55);
  });

  it("handles empty datasets cleanly", () => {
    const empty = paginateRows([], 0, 20);
    expect(empty.items).toEqual([]);
    expect(empty.start).toBe(0);
    expect(empty.end).toBe(0);
    expect(empty.totalPages).toBe(1);
  });

  it("fetches all chunks sequentially past single-query caps", async () => {
    const source = Array.from({ length: 2450 }, (_, i) => ({ id: i + 1 }));
    const ranges: [number, number][] = [];

    const collected = await fetchAllQueryRows(
      async (from, to) => {
        ranges.push([from, to]);
        return { data: source.slice(from, to + 1), error: null };
      },
      { chunkSize: 1000 },
    );

    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
    expect(collected).toHaveLength(2450);
    expect(collected[0].id).toBe(1);
    expect(collected[2449].id).toBe(2450);
  });
});
